'use strict';
// KI-Deutung neben den Regeln: /api/status meldet die KI, /api/deuten antwortet per Route
const { alleinLaufen, kiEintrag, TOKEN } = require('./harness.cjs');

const ERGEBNIS = '#sprach-wurzel .sprach-ergebnis';
const SPEICHERN = `${ERGEBNIS} .sprach-aktionen .btn-primaer`;
const KI = '#sprach-wurzel .ki-zeile';
const MIT_KI = { status: { ok: true, angemeldet: true, name: 'Testserver', version: 'test', sprache: false, ki: { verfuegbar: true, modell: 'Test-KI' } } };
const antwort = (eintraege, unklar = []) => ({ ok: true, modell: 'Test-KI', dauerMs: 50, eintraege, unklar });

// Eingetippt wie gesprochen gedeutet (die KI hängt nicht an der Erkennung)
async function befehl(s, text) {
  await s.page.locator('#mikro').click();
  await s.page.locator('#sprach-wurzel .sprach-blatt').waitFor();
  const feld = s.page.locator('#sprach-wurzel input[name="sprachbefehl"]');
  await feld.fill(text);
  await feld.press('Enter');
  await s.page.locator(`${ERGEBNIS} > *`).first().waitFor();
}

const kiZustand = (s) => s.page.locator(KI).getAttribute('data-zustand');
const kiFertig = (s, ms = 5000) => s.bis(async () => { const z = await kiZustand(s); return z && z !== 'laeuft' ? z : null; }, ms);

async function lauf(p) {
  await p.fall('Gleiches Ergebnis → „KI bestätigt“, Eintrag mit Deutung ki', { api: { ...MIT_KI, deuten: (a) => antwort([kiEintrag(a, 1, 'varroa', { milben: 12, tage: 3 }, 'Volk 1')]) } }, async (s) => {
    await s.appLaden({ sync: true });
    await befehl(s, 'Volk 1 Varroa 12 Milben in 3 Tagen');
    p.gleich(await kiFertig(s), 'bestaetigt', 'KI-Zeile: bestätigt');
    p.passt(await s.text(KI), /KI bestätigt/, '„KI bestätigt“ sichtbar');
    const an = s.anfragenAn('/api/deuten');
    p.gleich(an.length, 1, 'eine Anfrage an /api/deuten');
    p.ok(an[0] && an[0].auth === `Bearer ${TOKEN}` && /12 Milben/.test(an[0].daten.text), 'Anfrage mit Text und Schlüssel');
    await s.page.locator(SPEICHERN).click();
    const v1 = await s.volk(1);
    const e = await s.bis(async () => (await s.idb('eintraege')).find((x) => x.typ === 'varroa' && x.volkId === v1.id && x.milben === 12), 3000);
    p.ok(e && e.deutung === 'ki', 'gespeichert mit deutung „ki“', JSON.stringify(e && e.deutung));
  });

  await p.fall('Abweichung → Hinweis mit Umschalter „Regeln | KI“, Volk nur in der KI gefunden', {
    api: { ...MIT_KI, deuten: (a) => antwort([kiEintrag(a, 3, 'durchsicht', { koeniginGesehen: true }, 'Volk 3 Königin gesehen'), kiEintrag(a, 4, 'durchsicht', { futter: 'knapp' }, 'bei der Vier Futter knapp')]) },
  }, async (s) => {
    await s.appLaden({ sync: true });
    await befehl(s, 'Volk 3 Königin gesehen, bei der Vier Futter knapp. Volk 1 wiegt 32 Kilo');
    p.gleich(await kiFertig(s), 'unterschiede', 'KI-Zeile: Unterschiede');
    p.passt(await s.text(KI), /KI hat \S+ Unterschiede? gefunden/, 'Hinweis „KI hat … gefunden“');
    const wahl = s.page.locator(`${KI} [role=radiogroup]`);
    const radios = await wahl.locator('[role=radio]').allInnerTexts();
    p.gleich(radios.map((t) => t.trim()), ['Regeln', 'KI'], 'Umschalter Regeln | KI');
    const gruppen = () => s.page.locator('#sprach-wurzel section.sprach-gruppe').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    p.gleich(await wahl.locator('[role=radio][aria-checked=true]').innerText(), 'KI', 'KI-Ansicht von selbst gewählt (mehr gefunden)');
    p.ok((await gruppen()).includes('Volk 4 · Lotte'), 'KI-Ansicht zeigt Volk 4', JSON.stringify(await gruppen()));
    await wahl.locator('[role=radio]', { hasText: 'Regeln' }).click();
    p.ok(!(await gruppen()).includes('Volk 4 · Lotte'), 'Regeln-Ansicht ohne Volk 4');
    p.passt(await s.text(`${KI} .ki-angezeigt`), /Deutung der Regeln/, 'Text nennt die angezeigte Deutung');
    await wahl.locator('[role=radio]', { hasText: 'KI' }).click();
    p.ok((await gruppen()).includes('Volk 4 · Lotte'), 'zurück auf KI: Volk 4 wieder da');
  });

  await p.fall('KI-Notiz „Streichholzprobe positiv“ → nicht direkt speicherbar', {
    api: { ...MIT_KI, deuten: (a) => antwort([kiEintrag(a, 1, 'notiz', { text: 'Streichholzprobe positiv' }, 'Volk 1 Streichholzprobe positiv')]) },
  }, async (s) => {
    await s.appLaden({ sync: true });
    const vorher = (await s.idb('eintraege')).length;
    await befehl(s, 'Volk 1 Streichholzprobe positiv');
    const z = await kiFertig(s);
    p.ok(z === 'bestaetigt' || z === 'unterschiede', 'KI hat geantwortet', z);
    const ki = s.page.locator(`${KI} [role=radio]`, { hasText: 'KI' });
    if (await ki.count()) await ki.click();
    p.passt(await s.text(`${ERGEBNIS} [role=alert]`), /anzeigepflichtig/, 'Faulbrut-Warnung an der Karte');
    p.ok(await s.page.locator(SPEICHERN).isDisabled(), 'Speichern gesperrt');
    p.ok(await s.page.locator(`${ERGEBNIS} button`, { hasText: 'Im Formular prüfen' }).count() > 0, 'Weg ins Formular angeboten');
    p.gleich((await s.idb('eintraege')).length, vorher, 'nichts gespeichert');
  });

  for (const [titel, deuten, muster] of [
    ['KI beschäftigt (503)', { __status: 503, ok: false, fehler: 'ki-beschaeftigt' }, /beschäftigt – Regeln verwendet/],
    ['KI Zeitüberschreitung (504)', { __status: 504, ok: false }, /zu lange gebraucht – Regeln verwendet/],
    ['KI nicht erreichbar', 'abbrechen', /nicht erreichbar – Regeln verwendet/],
  ]) {
    await p.fall(`${titel} → leise Zeile, Regeln gelten`, { api: { ...MIT_KI, deuten }, erlaubt: [/Failed to load resource/] }, async (s) => {
      await s.appLaden({ sync: true });
      await befehl(s, 'Volk 2 Futter knapp');
      p.gleich(await kiFertig(s), 'leise', 'KI-Zeile: leise');
      p.passt(await s.text(KI), muster, 'Hinweis nennt den Grund');
      p.ok(await s.page.locator(SPEICHERN).isEnabled(), 'Ergebnis der Regeln speicherbar');
      p.passt(await s.text(ERGEBNIS), /Futter knapp/, 'Karte der Regeln bleibt');
    });
  }

  await p.fall('Speichern vor der KI-Antwort bricht die Anfrage ab', { api: { ...MIT_KI, deutenMs: 4000, deuten: (a) => antwort([kiEintrag(a, 2, 'durchsicht', { futter: 'reichlich' }, 'Volk 2')]) } }, async (s) => {
    await s.appLaden({ sync: true });
    await befehl(s, 'Volk 2 Futter knapp');
    p.gleich(await kiZustand(s), 'laeuft', '„KI prüft …“ läuft');
    await s.page.locator(SPEICHERN).click();
    const a = await s.bis(() => { const x = s.anfragenAn('/api/deuten')[0]; return x && x.abgebrochen ? x : null; }, 3000);
    p.ok(a, 'Anfrage an /api/deuten abgebrochen', a && a.abgebrochen);
    const v2 = await s.volk(2);
    const e = await s.bis(async () => (await s.idb('eintraege')).find((x) => x.typ === 'durchsicht' && x.volkId === v2.id && x.futter === 'knapp'), 3000);
    p.ok(e && e.deutung === 'regeln', 'gespeichert nach den Regeln', JSON.stringify(e && e.deutung));
    await s.ruhe(4200);
    p.ok(!(await s.page.locator('.ki-unterschiede').count()), 'später kein KI-Hinweis');
  });
}

module.exports = lauf;
if (require.main === module) alleinLaufen('ki', lauf);
