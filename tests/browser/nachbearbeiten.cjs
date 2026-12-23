'use strict';
// Diktate im Hintergrund (1.9.0): am Stand nur sprechen und speichern, zu Hause unter „Nachbearbeiten“ prüfen
const { alleinLaufen } = require('./harness.cjs');

const BLATT = '#sprach-wurzel .sprach-blatt';
const ERGEBNIS = '#sprach-wurzel .sprach-ergebnis';
const SPEICHERN = `${ERGEBNIS} .sprach-aktionen .btn-primaer`;
const HINTERGRUND = { status: { ok: true, angemeldet: true, name: 'Testserver', version: 'test', sprache: false, ki: { verfuegbar: true, modell: 'Test-KI', hintergrund: true, offen: 0 } } };

async function blattOeffnen(s) {
  await s.page.locator('#mikro').click();
  await s.page.locator(BLATT).waitFor();
  return s.bis(() => s.page.locator('#sprach-wurzel .sprach-status').getAttribute('data-zustand').then((z) => z === 'hoert'), 3000);
}

// Legt in der App ein Diktat an, wie es der Server gedeutet zurückschickt (mit den echten ids der App)
function gedeutetesDiktat(s, { milben = 1, rueckfragen = true } = {}) {
  return s.page.evaluate(async ({ milben, rueckfragen }) => {
    const db = await import(new URL('js/db.js', document.baseURI).href);
    const v = db.alle('voelker').filter((x) => ['1', '2'].includes(String(x.nummer))).sort((a, b) => a.nummer - b.nummer);
    const satz = 'Volk 1 und 2 jeweils eine Melbe in drei Tagen, also drei Melben';
    const ids = [];
    for (const x of v) ids.push((await db.speichere('eintraege', { typ: 'notiz', text: satz, volkId: x.id, datum: '2026-11-06', quelle: 'sprache', sprachtext: satz })).id);
    const d = await db.speichere('diktate', { sprachtext: satz, datum: '2026-11-06', status: 'gedeutet', eintragIds: ids,
      ki: { modell: 'Test-KI', gruendlich: true, unklar: [],
        eintraege: [{ beleg: satz, typ: 'varroa', volkIds: v.map((x) => x.id), datum: null, felder: { methode: 'gemuell', milben, tage: 3 } }],
        rueckfragen: rueckfragen ? [{ frage: 'Wie viele Milben je Volk – 1 oder 3?', eintrag: 0, feld: 'milben', werte: [1, 3] }] : [] } });
    return { diktat: d.id, notizen: ids, voelker: v.map((x) => x.id) };
  }, { milben, rueckfragen });
}

// Diktat mit Gespeichertem (gesp) und KI-Vorschlag (ki): je [typ, felder, Volknummern]
function diktatAnlegen(s, satz, gesp, ki, extra = {}) {
  return s.page.evaluate(async ({ satz, gesp, ki, extra }) => {
    const db = await import(new URL('js/db.js', document.baseURI).href);
    const id = (n) => db.alle('voelker').find((v) => String(v.nummer) === String(n)).id;
    const ids = [];
    for (const [typ, felder, nrn] of gesp) {
      for (const n of nrn) ids.push((await db.speichere('eintraege', { typ, ...felder, volkId: id(n), datum: '2026-11-08', quelle: 'sprache', sprachtext: satz, deutung: 'regeln' })).id);
    }
    const d = await db.speichere('diktate', { sprachtext: satz, datum: '2026-11-08', status: 'gedeutet', eintragIds: ids,
      ki: { modell: 'Test-KI', gruendlich: true, unklar: [], rueckfragen: [],
        eintraege: ki.map(([typ, felder, nrn]) => ({ beleg: satz, typ, volkIds: nrn.map(id), datum: null, felder })) }, ...extra });
    return { diktat: d.id, alt: ids };
  }, { satz, gesp, ki, extra });
}
const ZUCKER = 'Alle Völker heute mit 5 kg Zuckersirup gefüttert.';

async function lauf(p) {
  await p.fall('Am Stand: Speichern legt ein Diktat an, keine KI-Prüfung im Sprach-Fenster', { api: HINTERGRUND, sprache: { wortMs: 40 } }, async (s) => {
    await s.appLaden({ sync: true });
    p.ok(await blattOeffnen(s), 'Blatt hört zu');
    await s.sprich('Volk 1 wiegt 32 Kilo', { pause: 300 }, 'fertig');
    await s.page.locator(SPEICHERN).waitFor();
    p.gleich(await s.page.locator('#sprach-wurzel .ki-zeile:not([hidden])').count(), 0, 'keine KI-Zeile am Stand');
    await s.page.locator(SPEICHERN).click();
    await s.toast(/gespeichert/);
    const d = await s.bis(async () => (await s.idb('diktate'))[0], 3000);
    p.ok(d && d.status === 'offen' && /32 Kilo/.test(d.sprachtext), 'Diktat „offen“ mit Wortlaut', JSON.stringify(d && { status: d.status, text: d.sprachtext }));
    const e = d && (await s.idb('eintraege')).find((x) => x.id === (d.eintragIds || [])[0]);
    p.ok(e && e.typ === 'gewicht' && e.kg === 32, 'Diktat verweist auf den gespeicherten Eintrag');
    p.gleich(s.anfragenAn('/api/deuten').length, 0, 'keine Anfrage an /api/deuten');
    await s.bis(() => s.anfragenAn('/api/sync').some((a) => (a.daten.aenderungen || []).some((x) => x.sammlung === 'diktate')), 4000);
    p.ok(s.anfragenAn('/api/sync').some((a) => (a.daten.aenderungen || []).some((x) => x.sammlung === 'diktate')), 'Diktat geht mit dem Abgleich an den Server');
  });

  // Fall aus der Praxis: Nach langer Pause antwortete die KI beim Öffnen der App zu langsam („nicht verfügbar“) –
  // das Diktat fehlte dann. Der Server deutet, sobald sie wieder bereit ist; nur ein ausgeschaltetes „KI“ zählt.
  const KI_SCHLAEFT = { status: { ...HINTERGRUND.status, ki: { ...HINTERGRUND.status.ki, verfuegbar: false } } };
  await p.fall('Am Stand: KI kurz nicht verfügbar – das Diktat wird trotzdem angelegt', { api: KI_SCHLAEFT, sprache: { wortMs: 40 } }, async (s) => {
    await s.appLaden({ sync: true });
    p.ok(await blattOeffnen(s), 'Blatt hört zu');
    await s.sprich('Heute Kontrolle bei den Völkern gemacht. Alle Völker haben gutes Gewicht, Milbenfall nicht kontrolliert.', { pause: 300 }, 'fertig');
    await s.page.locator(SPEICHERN).waitFor();
    await s.page.locator(SPEICHERN).click();
    await s.toast(/gespeichert/);
    const d = await s.bis(async () => (await s.idb('diktate'))[0], 3000);
    p.ok(d && d.status === 'offen' && /Milbenfall nicht kontrolliert/.test(d.sprachtext), 'Diktat „offen“ trotz „nicht verfügbar“');
    const e = (await s.idb('eintraege')).find((x) => x.typ === 'durchsicht' && x.quelle === 'sprache');
    p.gleich(e && e.notiz, 'Heute Kontrolle bei den Völkern gemacht. Alle Völker haben gutes Gewicht, Milbenfall nicht kontrolliert', 'ganzer Wortlaut als Notiz');
    p.gleich(s.anfragenAn('/api/deuten').length, 0, 'keine Anfrage an /api/deuten');
  });

  await p.fall('Zu Hause: Hinweis, Rückfrage beantworten, Vorschlag übernehmen, Rückgängig', { api: HINTERGRUND }, async (s) => {
    await s.appLaden({ sync: true });
    const x = await gedeutetesDiktat(s);
    await s.gehe('/heute');
    p.passt(await s.text('main'), /Ein Diktat nachbearbeiten/, 'Hinweis auf Heute');
    await s.page.getByRole('button', { name: 'Nachbearbeiten' }).first().click();
    await s.page.locator('main .karte').first().waitFor();
    const karte = s.page.locator('main .karte').first();
    p.passt(await karte.innerText(), /Gespeichert am Stand[\s\S]*Notiz[\s\S]*Vorschlag der KI \(gründlich\)[\s\S]*Varroa-Diagnose/, 'Gespeichertes und Vorschlag nebeneinander');
    p.passt(await karte.innerText(), /Wie viele Milben je Volk – 1 oder 3\?/, 'Rückfrage sichtbar');
    await s.foto('nachbearbeiten');
    const knopf = karte.getByRole('button', { name: /Rückfrage beantworten|Vorschlag übernehmen/ });
    p.ok(await knopf.isDisabled(), 'Übernehmen erst nach der Antwort');
    await karte.getByRole('button', { name: /^3\s*Milben$/ }).click();
    const karte2 = s.page.locator('main .karte').first();
    p.passt(await karte2.innerText(), /Antwort: 3\s*Milben/, 'Antwort steht als Text da (nicht nur farbig)');
    await karte2.getByRole('button', { name: 'Vorschlag übernehmen' }).click();
    await s.toast(/übernommen/);
    const varroa = await s.bis(async () => { const l = (await s.idb('eintraege')).filter((e) => e.typ === 'varroa' && e.milben === 3 && e.deutung === 'ki'); return l.length === 2 ? l : null; }, 3000);
    p.ok(varroa, 'zwei Varroa-Diagnosen mit 3 Milben');
    const ids = new Set((await s.idb('eintraege')).map((e) => e.id));
    p.ok(x.notizen.every((id) => !ids.has(id)), 'Notizen ersetzt');
    p.gleich((await s.idb('diktate')).find((d) => d.id === x.diktat).status, 'erledigt', 'Diktat erledigt');
    await s.page.locator('.toast button', { hasText: 'Rückgängig' }).click();
    const zurueck = await s.bis(async () => { const n = new Set((await s.idb('eintraege')).map((e) => e.id)); return x.notizen.every((id) => n.has(id)) ? n : null; }, 3000);
    p.ok(zurueck, 'Rückgängig holt die Notizen zurück');
    p.gleich((await s.idb('eintraege')).filter((e) => e.typ === 'varroa' && e.milben === 3 && e.deutung === 'ki').length, 0, 'und entfernt die Varroa-Diagnosen');
  });

  await p.fall('Zu Hause: Gespeichertes behalten', { api: HINTERGRUND }, async (s) => {
    await s.appLaden({ sync: true });
    // Mit Rückfrage: ohne berichtigt die App es selbst (eigener Fall unten)
    const x = await gedeutetesDiktat(s);
    await s.gehe('/nachbearbeiten');
    await s.page.locator('main .karte').first().waitFor();
    await s.page.locator('main .karte').first().getByRole('button', { name: 'Gespeichertes behalten' }).click();
    await s.bis(async () => (await s.idb('diktate')).find((d) => d.id === x.diktat).status === 'erledigt', 3000);
    p.gleich((await s.idb('diktate')).find((d) => d.id === x.diktat).ergebnis, 'behalten', 'Behalten gemerkt');
    const da = new Set((await s.idb('eintraege')).map((e) => e.id));
    p.ok(x.notizen.every((id) => da.has(id)), 'Notizen bleiben');
    p.passt(await s.text('main'), /Alles nachbearbeitet/, 'nichts mehr offen');
  });

  await p.fall('Selbst berichtigt: Diktat aus der Praxis (Zuckersirup) – beim Start übernommen, Hinweis, Rückgängig', { api: HINTERGRUND }, async (s) => {
    await s.appLaden({ sync: true });
    const x = await diktatAnlegen(s, ZUCKER, [['fuetterung', { menge: 5, notiz: 'Zuckersirup' }, [1, 2]]],
      [['fuetterung', { menge: 5, futterart: 'Sirup (Invertzucker)' }, [1, 2]]]);
    await s.page.reload();
    const d = await s.bis(async () => { const y = (await s.idb('diktate')).find((z) => z.id === x.diktat); return y && y.ergebnis === 'selbst' ? y : null; }, 8000);
    p.ok(d, 'beim Start selbst berichtigt', JSON.stringify(d && { status: d.status, ergebnis: d.ergebnis }));
    const neu = (await s.idb('eintraege')).filter((e) => !e.geloescht && e.typ === 'fuetterung' && e.deutung === 'ki');
    p.gleich(neu.length, 2, 'zwei Fütterungen der KI');
    p.ok(neu.every((e) => e.futterart === 'Sirup (Invertzucker)' && e.menge === 5 && e.sprachtext === ZUCKER), 'mit Futterart, Menge und Wortlaut');
    const lebt = new Set((await s.idb('eintraege')).filter((e) => !e.geloescht).map((e) => e.id));
    p.ok(x.alt.every((id) => !lebt.has(id)), 'die Einträge vom Stand sind ersetzt');
    await s.gehe('/heute');
    p.passt(await s.text('main'), /Ein Diktat hat die KI berichtigt/, 'Hinweis auf Heute');
    p.ok(!/nachbearbeiten\./.test(await s.text('main')), 'kein „nachbearbeiten“-Hinweis');
    await s.page.getByRole('button', { name: 'Ansehen', exact: true }).click();
    const karte = s.page.locator(`main [data-selbst="${x.diktat}"]`);
    await karte.waitFor();
    p.passt(await karte.innerText(), /Vorher[\s\S]*Notiz[\s\S]*Jetzt \(von der KI berichtigt\)[\s\S]*Sirup/, 'vorher und jetzt als Text');
    await s.foto('selbst-berichtigt');
    await s.gehe('/heute');
    p.ok(!/hat die KI berichtigt/.test(await s.text('main')), 'Hinweis nach dem Ansehen weg');
    await s.gehe('/nachbearbeiten');
    await karte.waitFor();
    await karte.getByRole('button', { name: 'Rückgängig' }).click();
    await s.toast(/Zurückgenommen/);
    const zurueck = await s.bis(async () => { const l = new Set((await s.idb('eintraege')).filter((e) => !e.geloescht).map((e) => e.id)); return x.alt.every((id) => l.has(id)) ? l : null; }, 3000);
    p.ok(zurueck, 'Einträge vom Stand wieder da');
    p.gleich((await s.idb('eintraege')).filter((e) => !e.geloescht && e.deutung === 'ki').length, 0, 'KI-Einträge entfernt');
    const nachher = (await s.idb('diktate')).find((z) => z.id === x.diktat);
    p.gleich(nachher.ergebnis, 'behalten', 'Diktat: behalten');
    await s.page.reload();
    await s.page.waitForTimeout(4500);
    p.gleich((await s.idb('eintraege')).filter((e) => !e.geloescht && e.deutung === 'ki').length, 0, 'nach dem Neustart nicht erneut berichtigt');
  });

  await p.fall('Selbst berichtigt nur, wenn sicher: anderes Volk, Behandlung, Verlust und Faulbrut bleiben zum Prüfen', { api: HINTERGRUND }, async (s) => {
    await s.appLaden({ sync: true });
    const voelker = await diktatAnlegen(s, 'Alle Völker am Hausgarten 3 Kilo Futterteig', [['fuetterung', { menge: 3, futterart: 'Futterteig' }, [1, 2]]],
      [['fuetterung', { menge: 3, futterart: 'Futterteig', zweck: 'Notfütterung' }, [1, 2, 3]]]);
    const behandlung = await diktatAnlegen(s, 'Volk 1 Oxalsäure sublimiert 2 Gramm', [['behandlung', { art: 'arzneimittel', mittel: 'Api-Bioxal', wirkstoff: 'Oxalsäure', anwendung: 'Verdampfen', menge: 2, einheit: 'g' }, [1]]],
      [['behandlung', { art: 'arzneimittel', mittel: 'Api-Bioxal', wirkstoff: 'Oxalsäure', anwendung: 'Verdampfen', menge: 2.5, einheit: 'g' }, [1]]]);
    const verlust = await diktatAnlegen(s, 'Volk 2 Königin gesehen, sanft', [['durchsicht', { koeniginGesehen: true, sanftmut: 4 }, [2]]],
      [['durchsicht', { sanftmut: 4 }, [2]]]);
    const fb = await diktatAnlegen(s, 'Volk 1 Streichholzprobe positiv', [['notiz', { text: 'Streichholzprobe positiv' }, [1]]],
      [['durchsicht', { krankheit: ['faulbrut_verdacht'] }, [1]]]);
    await s.page.reload();
    await s.page.waitForTimeout(4500);
    const ds = await s.idb('diktate');
    for (const [name, x] of [['Volk mehr', voelker], ['Behandlung', behandlung], ['Verlust', verlust], ['Faulbrut', fb]]) {
      p.gleich((ds.find((d) => d.id === x.diktat) || {}).status, 'gedeutet', `${name}: bleibt zum Prüfen`);
    }
    p.gleich((await s.idb('eintraege')).filter((e) => !e.geloescht && e.deutung === 'ki').length, 0, 'nichts selbst geändert');
  });
}

module.exports = lauf;
if (require.main === module) alleinLaufen('nachbearbeiten', lauf);
