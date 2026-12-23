// Gewicht (Stockwaage): Sprachbefehle, Fachlogik, Prüfung von außen und Sicherung
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBefehl } from '../imker-app/js/sprachbefehle.js';
import { letzteWaegung, gewichtAenderungText, gewichtPlausibel, wiegenErledigt, WIEGEN_AUFGABE } from '../imker-app/js/logik.js';

const warn = console.warn;
console.warn = () => {};
const db = await import('../imker-app/js/db.js');
const ex = await import('../imker-app/js/export.js');
await db.initDb();
console.warn = warn;

const voelker = [
  { id: 'a', nummer: '1', status: 'aktiv' },
  { id: 'b', nummer: '2', status: 'aktiv' },
];
const p = (s, extra = {}) => parseBefehl(s, { voelker, heute: '2026-10-27', ...extra });

test('Gewicht per Sprache in allen üblichen Formen', () => {
  for (const [satz, kg] of [
    ['Volk 1 wiegt 32 Kilo', 32],
    ['Volk 1 Gewicht 32,5 kg', 32.5],
    ['Stockwaage Volk 2 32 kg', 32],
    ['Volk 2 ist 32 Kilo schwer', 32],
    ['Volk 1 wiegt zweiunddreißig Komma fünf Kilo', 32.5],
    ['Volk 2 wiegt jetzt etwa 28', 28],
  ]) {
    const r = p(satz);
    assert.equal(r.aktion, 'erfassen', satz);
    assert.equal(r.typ, 'gewicht', satz);
    assert.equal(r.felder.kg, kg, satz);
    assert.deepEqual(r.erkannt, [`${String(kg).replace('.', ',')} kg`], satz);
  }
  assert.deepEqual(p('Volk 2 wiegt 28 Kilo').volkIds, ['b']);
});

test('Kilo ohne Gewichts-Stichwort bleibt Fütterung bzw. Ernte', () => {
  assert.equal(p('Volk 1 5 Kilo Futterteig gefüttert').typ, 'fuetterung');
  assert.equal(p('Volk 1 mit 5 Liter Zuckerwasser gefüttert').typ, 'fuetterung');
  assert.equal(p('Ernte Volk 2, 14 Kilo Raps').typ, 'ernte');
  assert.equal(p('Ernte Volk 2, 14 Kilo Raps').felder.menge, 14);
  // „schwer“ allein ist kein Gewicht („schwer lenkbar“ ist der Schwarmtrieb)
  assert.equal(p('Volk 2 schwer lenkbar').typ, 'durchsicht');
  // „wiegen“ als Vorhaben ist eine Erinnerung, kein Messwert
  assert.equal(p('Erinnerung Volk 2 Futter wiegen am 20. November').aktion, 'aufgabe');
});

test('Diktat im Gewichtsformular: auch die bloße Zahl', () => {
  assert.equal(p('32,5', { formular: 'gewicht' }).felder.kg, 32.5);
  assert.equal(p('33 Kilo', { formular: 'gewicht' }).felder.kg, 33);
  assert.equal(p('Gewicht 31', { formular: 'gewicht' }).felder.kg, 31);
});

test('Letzte Wägung und Veränderung', () => {
  const ev = [
    { id: '1', typ: 'gewicht', volkId: 'a', datum: '2026-09-28', kg: 34, erstellt: 1 },
    { id: '2', typ: 'gewicht', volkId: 'a', datum: '2026-10-12', kg: 33.7, erstellt: 2 },
    { id: '3', typ: 'gewicht', volkId: 'a', datum: '2026-10-27', kg: 32.5, erstellt: 3 },
    { id: '4', typ: 'gewicht', volkId: 'b', datum: '2026-10-27', kg: 40, erstellt: 4 },
    { id: '5', typ: 'durchsicht', volkId: 'a', datum: '2026-10-27', erstellt: 5 },
  ];
  assert.equal(letzteWaegung(ev, 'a').id, '3');
  assert.equal(letzteWaegung(ev, 'a', { vor: ev[2] }).id, '2');
  assert.equal(letzteWaegung(ev, 'a', { vor: { datum: '2026-10-12' } }).id, '2');
  assert.equal(letzteWaegung(ev, 'a', { bis: '2026-10-01' }).id, '1');
  assert.equal(letzteWaegung(ev, 'b', { vor: ev[3] }), null);
  assert.equal(gewichtAenderungText(32.5 - 33.7, '2026-10-12', '2026-10-27'), '−1,2 kg seit 12.10.');
  assert.equal(gewichtAenderungText(0.8, '2026-09-03'), '+0,8 kg seit 3.9.');
  assert.equal(gewichtAenderungText(0.01, '2026-09-03'), 'unverändert seit 3.9.');
  assert.equal(gewichtAenderungText(-2, '2025-11-20', '2026-03-01'), '−2 kg seit 20.11.2025');
  assert.ok(gewichtPlausibel(1) && gewichtPlausibel(150) && gewichtPlausibel(32.5));
  assert.ok(!gewichtPlausibel(0.5) && !gewichtPlausibel(151) && !gewichtPlausibel('32') && !gewichtPlausibel(null));
});

test('Aufgaben wie „Futtervorrat wiegen“ bietet das Gewichtsformular an und erledigt die Wägung', () => {
  for (const t of ['Futtervorrat wiegen', 'Völker wiegen', 'Stockwaage ablesen', 'Gewicht prüfen']) assert.ok(WIEGEN_AUFGABE.test(t), t);
  for (const t of ['Mäusegitter anbringen', 'Varroa-Kontrolle Volk 3', 'Honig abfüllen']) assert.ok(!WIEGEN_AUFGABE.test(t), t);
  const aufgaben = [
    { id: 'x', titel: 'Futtervorrat wiegen', volkId: 'a', faellig: '2026-10-29', erledigt: false },
    { id: 'y', titel: 'Futtervorrat wiegen', volkId: 'a', faellig: '2026-11-04', erledigt: false },
    { id: 'v', titel: 'Futtervorrat wiegen', volkId: 'a', faellig: '2026-11-03', erledigt: false },
    { id: 'z', titel: 'Futtervorrat wiegen', volkId: 'b', faellig: '2026-10-27', erledigt: false },
    { id: 'w', titel: 'Mäusegitter anbringen', volkId: 'a', faellig: '2026-10-27', erledigt: false },
  ];
  assert.deepEqual(wiegenErledigt(aufgaben, 'a', '2026-10-27').map((a) => a.id), ['x', 'v']);
});

test('Gewicht und Sprachtext: geprüft von außen, in der Sicherung enthalten', async () => {
  const jetzt = Date.now();
  const gut = { id: 'g1', geaendert: jetzt, typ: 'gewicht', volkId: 'a', datum: '2026-10-27', kg: 32.5, sprachtext: 'Volk 1 wiegt 32,5 Kilo' };
  assert.equal(db.datensatzPruefen('eintraege', gut), null);
  assert.match(db.datensatzPruefen('eintraege', { ...gut, kg: 'schwer' }), /kg/);
  assert.match(db.datensatzPruefen('eintraege', { ...gut, kg: [32] }), /kg/);
  assert.match(db.datensatzPruefen('eintraege', { ...gut, sprachtext: 42 }), /sprachtext/);
  assert.match(db.datensatzPruefen('eintraege', { ...gut, sprachtext: 'x'.repeat(db.SPRACHTEXT_MAX + 1) }), /sprachtext/);
  assert.equal(db.datensatzPruefen('eintraege', { ...gut, sprachtext: 'x'.repeat(db.SPRACHTEXT_MAX) }), null);

  const e = await db.speichere('eintraege', { typ: 'gewicht', volkId: 'a', datum: '2026-10-27', kg: 31.8, sprachtext: 'Volk 1 wiegt 31,8 Kilo', quelle: 'sprache' });
  const sicherung = JSON.stringify(ex.sicherungErstellen());
  assert.equal(ex.sicherungPruefen(sicherung).ungueltig, 0);
  await db.loesche('eintraege', e.id);
  await ex.sicherungEinspielen(sicherung, 'wiederherstellen');
  const zurueck = db.hole('eintraege', e.id);
  assert.equal(zurueck.kg, 31.8);
  assert.equal(zurueck.sprachtext, 'Volk 1 wiegt 31,8 Kilo');
});
