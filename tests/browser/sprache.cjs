'use strict';
// Sprachnachricht im Sprach-Blatt (nachgestellte Browser-Erkennung, Pi-Whisper per Route)
const { alleinLaufen, TOKEN } = require('./harness.cjs');

const BLATT = '#sprach-wurzel .sprach-blatt';
const ERGEBNIS = '#sprach-wurzel .sprach-ergebnis';
const SPEICHERN = `${ERGEBNIS} .sprach-aktionen .btn-primaer`;

async function blattOeffnen(s) {
  await s.page.locator('#mikro').click();
  await s.page.locator(BLATT).waitFor();
  return s.bis(() => s.page.locator('#sprach-wurzel .sprach-status').getAttribute('data-zustand').then((z) => z === 'hoert'), 3000);
}

const neueEintraege = async (s, vorher) => (await s.idb('eintraege')).filter((e) => !vorher.has(e.id));
const ids = async (s, sammlung) => new Set((await s.idb(sammlung)).map((e) => e.id));

async function lauf(p) {
  await p.fall('Lange Nachricht mit Pausen → Karten je Volk → ein Speichern → ein Rückgängig', { sprache: { wortMs: 60 } }, async (s) => {
    await s.appLaden();
    const vorher = await ids(s, 'eintraege');
    p.ok(await blattOeffnen(s), 'Mikrofon-Tippen öffnet das Blatt und hört zu');
    await s.sprich('Volk 1 Königin gesehen acht Waben besetzt', { pause: 1500 }, 'Volk 2 Futter knapp');
    p.ok(await s.sichtbar('#sprach-wurzel .sprach-mitschrift-zwischen', 4000), 'Zwischenergebnis erscheint live in der Mitschrift');
    await s.bis(async () => /Futter knapp/.test(await s.text('#sprach-wurzel .sprach-mitschrift')), 4000);
    const mitschrift = await s.text('#sprach-wurzel .sprach-mitschrift');
    p.passt(mitschrift, /Volk 1 Königin gesehen acht Waben besetzt[\s\S]*Volk 2 Futter knapp/, 'Mitschrift zeigt beide Teile über die Pause hinweg');
    const st = await s.srStand();
    p.ok(st.starts >= 2, 'Erkennung nach Satzende/Pause neu gestartet', `starts ${st.starts}`);
    p.gleich(await s.page.locator(`${ERGEBNIS} > *`).count(), 0, 'vor „fertig“ noch keine Karten');
    await s.sprich({ pause: 1200 }, 'Volk 4 Varroa 12 Milben in 3 Tagen', { pause: 400 }, 'fertig');
    await s.page.locator('#sprach-wurzel .sprach-mehrere').waitFor();
    const gruppen = await s.page.locator('#sprach-wurzel section.sprach-gruppe').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    p.gleich(gruppen, ['Volk 1 · Frieda', 'Volk 2 · Berta', 'Volk 4 · Lotte'], 'je Volk eine Gruppe');
    const knopf = s.page.locator(SPEICHERN);
    p.passt(await knopf.innerText(), /3 Einträge speichern/, 'ein Knopf für alle drei Einträge');
    await knopf.click();
    p.passt(await s.toast(/gespeichert/), /3 Einträge für 3 Völker gespeichert/, 'Toast meldet 3 Einträge für 3 Völker');
    p.ok(await s.page.locator('#sprach-wurzel').isHidden(), 'Blatt geschlossen');
    p.gleich(await s.hash(), '#/voelker', 'weiter zur Völkerliste');
    const neu = await neueEintraege(s, vorher);
    p.gleich(neu.map((e) => e.typ).sort(), ['durchsicht', 'durchsicht', 'varroa'], 'drei Einträge in IndexedDB');
    const v1 = await s.volk(1);
    const d1 = neu.find((e) => e.volkId === v1.id);
    p.ok(neu.every((e) => e.sprachtext) && /Volk 1 Königin gesehen/.test(d1 && d1.sprachtext), 'Wortlaut je Eintrag gespeichert', JSON.stringify(neu.map((e) => e.sprachtext)));
    p.ok(d1 && d1.koeniginGesehen === true && d1.besetzteWaben === 8, 'Volk 1: Königin gesehen, 8 Waben', JSON.stringify(d1));
    p.ok(await s.page.locator('.sprach-schleier').count() === 0, 'kein Schleier mehr');
    await s.page.locator('#toast .toast-aktion', { hasText: 'Rückgängig' }).click();
    await s.bis(async () => (await neueEintraege(s, vorher)).length === 0, 3000);
    p.gleich((await neueEintraege(s, vorher)).length, 0, 'ein Rückgängig entfernt alle drei');
    p.passt(await s.toast(/Rückgängig/), /Rückgängig: 3 Einträge entfernt/, 'Toast bestätigt das Rückgängig');
  });

  await p.fall('„Volk 1 2 3 und 4 mit Oxuvar geträufelt“ ohne Charge → 4 Behandlungen, eine Aufgabe, Frage auf Heute', async (s) => {
    await s.appLaden();
    const vorher = await ids(s, 'eintraege');
    const vorherA = await ids(s, 'aufgaben');
    await blattOeffnen(s);
    await s.sprich('Volk 1 2 3 und 4 mit Oxuvar geträufelt', { pause: 300 }, 'fertig');
    await s.page.locator(SPEICHERN).waitFor();
    const karte = await s.text(ERGEBNIS);
    p.passt(karte, /Oxuvar/, 'Karte zeigt Oxuvar');
    p.passt(karte, /Charge fehlt/, 'Hinweis „Charge fehlt“');
    p.ok(await s.page.locator(SPEICHERN).isEnabled(), 'ohne Charge speicherbar');
    await s.page.locator(SPEICHERN).click();
    p.passt(await s.toast(/gespeichert/), /Charge fehlt/, 'Toast: Charge als Aufgabe gemerkt');
    const neu = await neueEintraege(s, vorher);
    const nummern = await Promise.all([1, 2, 3, 4].map((n) => s.volk(n).then((v) => v.id)));
    p.gleich(neu.length, 4, 'vier Einträge');
    p.ok(neu.every((e) => e.typ === 'behandlung' && /Oxuvar/.test(e.mittel) && !e.charge), 'alle: Behandlung mit Oxuvar, ohne Charge');
    p.gleich(neu.map((e) => e.volkId).sort(), nummern.sort(), 'je Volk 1–4 eine Behandlung');
    const aufgaben = (await s.idb('aufgaben')).filter((a) => !vorherA.has(a.id));
    const charge = aufgaben.filter((a) => /^Charge nachtragen/.test(a.titel));
    p.gleich(charge.length, 1, 'genau eine Aufgabe „Charge nachtragen“');
    p.ok(charge[0] && Array.isArray(charge[0].eintragIds) && charge[0].eintragIds.length === 4, 'Aufgabe verweist auf alle vier Behandlungen');
    await s.gehe('/heute');
    p.ok(await s.sichtbar('#inhalt .charge-fragen', 3000), 'Heute zeigt die Frage nach der Charge');
    p.passt(await s.text('#inhalt .charge-fragen'), /Oxuvar/, 'Frage-Karte nennt das Präparat');
  });

  await p.fall('Faulbrut „Volk 3 fadenziehend, Königin gesehen“ → nur über das Formular', async (s) => {
    await s.appLaden();
    const vorher = await ids(s, 'eintraege');
    await blattOeffnen(s);
    await s.sprich('Volk 3 fadenziehend, Königin gesehen', 'fertig');
    await s.page.locator(`${ERGEBNIS} [role=alert]`).first().waitFor();
    p.passt(await s.text(`${ERGEBNIS} [role=alert]`), /anzeigepflichtig/, 'Warnung: anzeigepflichtig');
    p.ok(await s.page.locator(SPEICHERN).isDisabled(), 'Speichern gesperrt');
    await s.page.locator(`${ERGEBNIS} button`, { hasText: /^Prüfen$/ }).click();
    await s.ruhe(100);
    p.passt(await s.hash(), /^#\/erfassen\/durchsicht\//, 'Prüfen öffnet das Durchsicht-Formular');
    p.passt(await s.text('#inhalt'), /Faulbrut/, 'Formular zeigt den Faulbrut-Verdacht');
    p.gleich((await neueEintraege(s, vorher)).length, 0, 'nichts gespeichert');
  });

  await p.fall('Behandlung ohne Präparat ist nicht speicherbar', async (s) => {
    await s.appLaden();
    await blattOeffnen(s);
    await s.sprich('Volk 2 behandelt 30 Milliliter', 'fertig');
    await s.page.locator(SPEICHERN).waitFor();
    p.passt(await s.text(ERGEBNIS), /fehlt noch das Arzneimittel/, 'Hinweis: Arzneimittel fehlt');
    p.ok(await s.page.locator(SPEICHERN).isDisabled(), 'Speichern gesperrt');
  });

  await p.fall('Doppeltipp auf Stopp verliert die Nachricht nicht', { sprache: { stopMs: 400 } }, async (s) => {
    await s.appLaden();
    await blattOeffnen(s);
    await s.sprich('Volk 1 Futter reichlich');
    await s.bis(async () => /Futter reichlich/.test(await s.text('#sprach-wurzel .sprach-mitschrift')), 3000);
    // Erst wenn die Erkennung nach dem Satz wieder zuhört (sonst endet sie schneller als der zweite Tipp)
    await s.ruhe(300);
    const vorher = await s.srStand();
    // force: der zweite Tipp trifft das Mikrofon, solange es „Verarbeite …“ zeigt (aria-disabled)
    await s.page.locator('#sprach-wurzel .sprach-mikro').dblclick({ force: true });
    p.passt(await s.text('#sprach-wurzel .sprach-tipp'), /Einen Moment/, 'zweiter Tipp wartet auf das Ende der Erkennung');
    await s.page.locator(SPEICHERN).waitFor();
    p.passt(await s.text(ERGEBNIS), /Futter reichlich/, 'Nachricht wird gedeutet');
    await s.ruhe(600);
    const nach = await s.srStand();
    p.gleich(nach.aktiv, 0, 'Erkennung ist aus');
    p.gleich(nach.starts, vorher.starts, 'kein neuer Hörer gestartet');
  });

  await p.fall('Schließen stoppt die Erkennung ohne Neustart', async (s) => {
    await s.appLaden();
    await blattOeffnen(s);
    await s.sprich('Volk 1 Futter knapp', { pause: 2500 });
    await s.bis(async () => /Futter knapp/.test(await s.text('#sprach-wurzel .sprach-mitschrift')), 3000);
    await s.page.locator('#sprach-wurzel .sprach-kopf button[aria-label="Schließen"]').click();
    const zu = await s.srStand();
    await s.ruhe(1500);
    const spaeter = await s.srStand();
    p.ok(await s.page.locator('#sprach-wurzel').isHidden(), 'Blatt geschlossen');
    p.gleich(spaeter.aktiv, 0, 'keine Erkennung aktiv');
    p.gleich(spaeter.starts, zu.starts, 'kein Neustart nach dem Schließen');
  });

  const geraetSetzen = (s, neu) => s.page.evaluate(async (x) => (await import(new URL('js/kern.js', document.baseURI).href)).geraetSpeichern(x), neu);
  const PI = { status: { ok: true, angemeldet: true, name: 'Testserver', version: 'test', sprache: true, ki: { verfuegbar: false } }, sprache: { ok: true, text: 'Volk 2 wiegt 30 Kilo' } };

  await p.fall('Pi-Whisper (Hintergrund aus): Aufnahme → /api/sprache → Karte', { api: PI }, async (s) => {
    await s.appLaden({ sync: true });
    await geraetSetzen(s, { sprachHintergrund: false });
    await s.page.locator('#mikro').click();
    await s.page.locator(BLATT).waitFor();
    p.ok(await s.bis(async () => /Server/.test(await s.text('#sprach-wurzel .sprach-tipp')), 3000), 'Aufnahme läuft über den Server');
    await s.ruhe(400);
    await s.page.locator('#sprach-wurzel .sprach-mikro').click();
    await s.page.locator(SPEICHERN).waitFor();
    const an = s.anfragenAn('/api/sprache');
    p.gleich(an.length, 1, 'eine Anfrage an /api/sprache');
    p.gleich(an[0] && an[0].auth, `Bearer ${TOKEN}`, 'mit Zugangsschlüssel');
    p.passt(await s.text(ERGEBNIS), /30/, 'Karte aus dem erkannten Text');
    const spuren = await s.medienSpuren();
    p.ok(spuren.length && spuren.every((t) => t.zustand === 'ended'), 'Mikrofon wieder aus', JSON.stringify(spuren));
    await s.page.locator(SPEICHERN).click();
    const v2 = await s.volk(2);
    const e = await s.bis(async () => (await s.idb('eintraege')).find((x) => x.typ === 'gewicht' && x.volkId === v2.id && x.kg === 30), 3000);
    p.ok(e, 'Gewicht 30 kg für Volk 2 gespeichert');
  });
  await p.fall('Hintergrund: Stopp → Fenster gleich frei, „Jetzt senden“ bricht die Erkennung nicht ab → unter Aufgaben bearbeiten', { api: { ...PI, spracheMs: 1500 } }, async (s) => {
    await s.appLaden({ sync: true });
    await s.page.locator('#mikro').click();
    await s.page.locator(BLATT).waitFor();
    p.ok(await s.bis(async () => /blauen Pfeil/.test(await s.text('#sprach-wurzel .sprach-tipp')), 3000), 'Aufnahme läuft, Hinweis auf den Pfeil');
    await s.ruhe(400);
    await s.page.locator('#sprach-wurzel .sprach-mikro').click();
    p.ok(await s.bis(async () => /Abgeschickt/.test(await s.text('#sprach-wurzel .sprach-tipp')), 3000), 'Hinweis: abgeschickt');
    p.gleich(await s.text('#sprach-wurzel .sprach-status'), 'Tippen zum Sprechen', 'Fenster sofort wieder bereit (Server rechnet noch)');
    p.ok(await s.bis(async () => /Wird erkannt/.test(await s.text('#sprach-wurzel .sprach-warte')), 4000), 'Nachricht wird erkannt');
    await s.page.locator('#sprach-wurzel .sprach-warte button', { hasText: /Jetzt senden/ }).click();
    await s.page.locator('#sprach-wurzel .sprach-warte button', { hasText: /^Bearbeiten$/ }).waitFor({ timeout: 6000 });
    p.gleich(s.anfragenAn('/api/sprache').length, 1, '„Jetzt senden“ hat die laufende Erkennung nicht abgebrochen');
    p.passt(await s.text('#sprach-wurzel .sprach-warte'), /Volk 2 wiegt 30 Kilo/, 'erkannter Text in der Liste');
    await s.page.locator('#sprach-wurzel .sprach-kopf button[aria-label="Schließen"]').click();
    await s.gehe('/aufgaben');
    const abschnittSN = s.page.locator('#inhalt .abschnitt', { hasText: 'Sprachnachrichten' });
    await abschnittSN.waitFor();
    p.passt(await abschnittSN.innerText(), /Volk 2 wiegt 30 Kilo/, 'unter Aufgaben: Sprachnachricht mit Text');
    // Bearbeiten und ohne Speichern schließen: die Nachricht kommt zurück
    await abschnittSN.locator('button', { hasText: /^Bearbeiten$/ }).click();
    await s.page.locator(SPEICHERN).waitFor();
    await s.page.locator('#sprach-wurzel .sprach-kopf button[aria-label="Schließen"]').click();
    await s.toast(/Nicht gespeichert/);
    await abschnittSN.locator('button', { hasText: /^Bearbeiten$/ }).waitFor();
    p.ok(true, 'ohne Speichern geschlossen: Sprachnachricht wieder unter Aufgaben');
    await abschnittSN.locator('button', { hasText: /^Bearbeiten$/ }).click();
    await s.page.locator(SPEICHERN).waitFor();
    p.passt(await s.text(ERGEBNIS), /30/, 'Karte aus dem erkannten Text');
    p.ok(await s.page.locator('#sprach-wurzel .sprach-warte').isHidden(), 'im Fenster nicht doppelt gelistet');
    await s.page.locator(SPEICHERN).click();
    const v2 = await s.volk(2);
    const e = await s.bis(async () => (await s.idb('eintraege')).find((x) => x.typ === 'gewicht' && x.volkId === v2.id && x.kg === 30), 3000);
    p.ok(e && /30 Kilo/.test(e.sprachtext || ''), 'Gewicht gespeichert, mit Wortlaut', JSON.stringify(e && e.sprachtext));
    // Nach dem Speichern schließt sich das Fenster von selbst (sonst hier schließen)
    if (await s.page.locator('#sprach-wurzel').isVisible()) await s.page.locator('#sprach-wurzel .sprach-kopf button[aria-label="Schließen"]').click();
    p.ok(await s.bis(async () => !(await s.page.locator('#inhalt .abschnitt', { hasText: 'Sprachnachrichten' }).count()), 3000), 'gespeichert: Sprachnachricht erledigt');
  });

  await p.fall('Hintergrund mit Server-Auftrag: kurz hochladen, Ergebnis abfragen, danach „fertig“ melden', { api: { ...PI, status: { ...PI.status, sprachauftrag: true }, auftrag: true, auftragNach: 2 } }, async (s) => {
    await s.appLaden({ sync: true });
    await s.page.locator('#mikro').click();
    await s.page.locator(BLATT).waitFor();
    p.ok(await s.bis(async () => /blauen Pfeil/.test(await s.text('#sprach-wurzel .sprach-tipp')), 3000), 'Aufnahme läuft');
    await s.ruhe(400);
    await s.page.locator('#sprach-wurzel .sprach-mikro').click();
    await s.page.locator('#sprach-wurzel .sprach-warte button', { hasText: /^Bearbeiten$/ }).waitFor({ timeout: 12000 });
    const auftrag = s.anfragen.filter((x) => x.pfad.startsWith('/api/sprache/auftrag/'));
    p.ok(auftrag.some((x) => x.methode === 'POST' && !x.pfad.endsWith('/fertig')), 'Aufnahme als Auftrag hochgeladen');
    p.ok(auftrag.filter((x) => x.methode === 'GET').length >= 2, 'Stand abgefragt, bis fertig');
    p.ok(await s.bis(() => s.anfragen.some((x) => x.pfad.endsWith('/fertig')), 3000), '„fertig“ gemeldet');
    p.gleich(s.anfragenAn('/api/sprache').length, 0, 'keine lange Verbindung über /api/sprache');
    p.passt(await s.text('#sprach-wurzel .sprach-warte'), /Volk 2 wiegt 30 Kilo/, 'erkannter Text');
  });

  await p.fall('Hintergrund: blauer Pfeil während der Aufnahme → Fenster zu, im Hintergrund erkannt, Meldung, unter Aufgaben', { api: { ...PI, spracheMs: 800 } }, async (s) => {
    await s.appLaden({ sync: true });
    await s.page.locator('#mikro').click();
    await s.page.locator(BLATT).waitFor();
    p.ok(await s.bis(async () => /blauen Pfeil/.test(await s.text('#sprach-wurzel .sprach-tipp')), 3000), 'Aufnahme läuft');
    await s.ruhe(400);
    await s.page.locator('#sprach-wurzel .tipp-zeile button[type="submit"]').click();
    p.ok(await s.bis(() => s.page.locator('#sprach-wurzel').isHidden(), 3000), 'Fenster geschlossen');
    await s.toast(/Abgeschickt/);
    await s.toast(/Sprachnachricht erkannt/);
    p.ok(true, 'Meldung, sobald erkannt');
    await s.gehe('/aufgaben');
    await s.page.locator('#inhalt .abschnitt', { hasText: 'Sprachnachrichten' }).locator('button', { hasText: /^Bearbeiten$/ }).waitFor();
    p.ok(true, 'unter Aufgaben zum Bearbeiten');
  });

  await p.fall('Hintergrund ohne Netz: Aufnahme wartet, „Jetzt senden“ erkennt sie später; unter Aufgaben, zählt dort mit', { api: { ...PI, sprache: 'abbrechen' }, erlaubt: [/ERR_CONNECTION_FAILED/] }, async (s) => {
    await s.appLaden({ sync: true });
    await s.page.locator('#mikro').click();
    await s.page.locator(BLATT).waitFor();
    p.ok(await s.bis(async () => /Server/.test(await s.text('#sprach-wurzel .sprach-tipp')), 3000), 'Aufnahme läuft');
    await s.ruhe(400);
    await s.page.locator('#sprach-wurzel .sprach-mikro').click();
    p.ok(await s.bis(async () => /Wartet auf den Server/.test(await s.text('#sprach-wurzel .sprach-warte')), 4000), 'Aufnahme wartet');
    p.passt(await s.text('#sprach-wurzel .sprach-warte'), /nicht erreichbar/, 'Grund steht dabei');
    s.api.sprache = { ok: true, text: 'Volk 2 wiegt 30 Kilo' };
    // Der Pfeil der Eingabezeile (leeres Feld) schickt wartende Nachrichten ab und schließt das Fenster
    await s.page.locator('#sprach-wurzel .tipp-zeile button[type="submit"]').click();
    p.ok(await s.bis(() => s.page.locator('#sprach-wurzel').isHidden(), 3000), 'Fenster nach dem Pfeil zu');
    await s.toast(/Sprachnachricht erkannt/, 8000);
    const zahl = async () => Number(await s.text('#tab-zahl-aufgaben')) || 0;
    // Bleibt nach einem Neustart der App erhalten und steht unter Aufgaben
    await s.page.reload();
    await s.gehe('/aufgaben');
    const abschnittSN = s.page.locator('#inhalt .abschnitt', { hasText: 'Sprachnachrichten' });
    await abschnittSN.waitFor();
    p.ok(true, 'nach dem Neuladen unter Aufgaben');
    const mit = await zahl();
    await abschnittSN.locator('button', { hasText: /^Löschen$/ }).click();
    await s.page.locator('#dialog-wurzel button', { hasText: /^Löschen$/ }).click();
    p.ok(await s.bis(async () => (await zahl()) === mit - 1, 3000), 'zählt bei den Aufgaben mit (nach Löschen eine weniger)');
    p.ok(await s.bis(async () => !(await s.page.locator('#inhalt .abschnitt', { hasText: 'Sprachnachrichten' }).count()), 3000), 'Abschnitt weg nach Löschen');
  });

  await p.fall('„Neues Volk 9 am Hausgarten …“ → sofort angelegt, Rückgängig entfernt es wieder', async (s) => {
    await s.appLaden();
    await blattOeffnen(s);
    await s.sprich('Neues Volk 9 am Hausgarten, Kunstschwarm, Zander, blaue Beute. Die Königin ist von 2025, Carnica, gezeichnet', 'fertig');
    await s.page.locator(ERGEBNIS, { hasText: 'Volk 9 angelegt' }).waitFor();
    await s.foto('sprache-neues-volk');
    const v = await s.bis(() => s.volk(9), 3000);
    p.ok(v, 'Volk 9 gespeichert');
    const garten = (await s.idb('staende')).find((x) => x.name === 'Hausgarten');
    p.gleich(v && [v.standId, v.herkunft, v.beute, v.farbe, v.status].join('|'), `${garten.id}|Kunstschwarm|Zander|blau|aktiv`, 'Stand, Herkunft, Beute, Farbe');
    p.gleich(v && JSON.stringify(v.koenigin), JSON.stringify({ jahr: 2025, rasse: 'Carnica', gezeichnet: true }), 'Königin');
    p.passt(await s.text(ERGEBNIS), /Königin 2025 \(blau\)/, 'Karte zeigt die Königin mit Zeichenfarbe');
    p.gleich((await s.idb('eintraege')).filter((e) => e.volkId === (v && v.id)).length, 0, 'kein Eintrag dazu');
    await s.page.locator(`${ERGEBNIS} button`, { hasText: /^Rückgängig$/ }).click();
    p.ok(await s.bis(async () => !(await s.volk(9)), 3000), 'Rückgängig: Volk 9 wieder weg');
  });

  await p.fall('„Neues Volk 3“: Nummer vergeben → nichts angelegt', async (s) => {
    await s.appLaden();
    const vorher = (await s.idb('voelker')).length;
    await blattOeffnen(s);
    await s.sprich('Neues Volk 3', 'fertig');
    await s.page.locator(ERGEBNIS, { hasText: 'gibt es schon' }).waitFor();
    p.gleich((await s.idb('voelker')).length, vorher, 'kein weiteres Volk');
  });

  await p.fall('„Volk 9 wiegt 30 Kilo“ ohne Volk 9 → Knopf „Volk 9 anlegen“ → Gewicht für das neue Volk', async (s) => {
    await s.appLaden();
    await blattOeffnen(s);
    await s.sprich('Volk 9 wiegt 30 Kilo', 'fertig');
    const knopfAnlegen = s.page.locator(`${ERGEBNIS} button`, { hasText: /^Volk 9 anlegen$/ });
    await knopfAnlegen.waitFor();
    await knopfAnlegen.click();
    const v = await s.bis(() => s.volk(9), 3000);
    p.ok(v && v.status === 'aktiv', 'Volk 9 angelegt');
    await s.page.locator(SPEICHERN).waitFor();
    await s.page.locator(SPEICHERN).click();
    const e = await s.bis(async () => (await s.idb('eintraege')).find((x) => x.typ === 'gewicht' && x.volkId === v.id && x.kg === 30), 3000);
    p.ok(e, 'Gewicht 30 kg für das neue Volk 9 gespeichert');
  });
  await p.fall('Mehrteilige Nachricht mit unbekanntem Volk → Knopf „Volk 14 anlegen“ → beide Gewichte speicherbar', async (s) => {
    await s.appLaden();
    await blattOeffnen(s);
    await s.sprich('Volk 1 wiegt 25 Kilo. Volk 14 wiegt 30 Kilo.', 'fertig');
    const knopfAnlegen = s.page.locator(`${ERGEBNIS} button`, { hasText: /^Volk 14 anlegen$/ });
    await knopfAnlegen.waitFor();
    p.ok(true, 'Knopf „Volk 14 anlegen“ auch bei mehreren Teilen');
    await knopfAnlegen.click();
    const v = await s.bis(() => s.volk(14), 3000);
    p.ok(v && v.status === 'aktiv', 'Volk 14 angelegt');
    await s.page.locator(SPEICHERN).click();
    const e = await s.bis(async () => (await s.idb('eintraege')).find((x) => x.typ === 'gewicht' && v && x.volkId === v.id && x.kg === 30), 3000);
    p.ok(e, 'Gewicht 30 kg für das neue Volk 14 gespeichert');
  });
  await p.fall('Diktat aus der Praxis: Behandlung für eine Komma-Liste, „sind Ableger …, Backfast“ in die Volkdaten', async (s) => {
    await s.appLaden();
    const vorher = await ids(s, 'eintraege');
    await blattOeffnen(s);
    await s.sprich('Volk 3, 4, 5 mit Oxuvar geträufelt, 30 Milliliter, Charge 12345. Volk 4 und 5 sind alles Ableger von diesem Jahr, alles sind Backfast', 'fertig');
    await s.page.locator(`${ERGEBNIS} .sprach-volkdaten`).waitFor();
    p.passt(await s.text(`${ERGEBNIS} .sprach-volkdaten`), /Völker 4, 5: Ableger, Königin \d{4}, Buckfast/, 'Zeile „Volkdaten“');
    await s.foto('sprache-volkdaten');
    await s.page.locator(SPEICHERN).click();
    const neu = await s.bis(async () => { const l = (await neueEintraege(s, vorher)).filter((e) => e.typ === 'behandlung'); return l.length === 3 ? l : null; }, 3000);
    p.ok(neu, '3 Behandlungen (Volk 3, 4, 5)');
    p.ok(neu && neu.every((e) => !e.notiz), 'keine Notiz-Bruchstücke');
    const v4 = await s.volk(4);
    const v5 = await s.volk(5);
    const jahr = new Date().getFullYear();
    p.gleich([v4.herkunft, v4.koenigin.rasse, v4.koenigin.jahr, v5.koenigin.rasse].join('|'), `Ableger|Buckfast|${jahr}|Buckfast`, 'Volk 4 und 5: Ableger, Buckfast, Königin von diesem Jahr');
    p.gleich((await s.volk(3)).koenigin.rasse, 'Buckfast', 'Volk 3 unverändert (war schon Buckfast)');
    p.gleich((await s.volk(3)).herkunft, 'Zugekauft', 'Volk 3: Herkunft unverändert');
  });
}

module.exports = lauf;
if (require.main === module) alleinLaufen('sprache', lauf);
