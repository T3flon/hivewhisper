// Nachbearbeiten (js/nachbearbeiten.js): Diktate, die der Server im Hintergrund gedeutet hat – Vergleich mit dem
// Gespeicherten, Rückfragen, Übernehmen (mit Rückgängig) und Behalten. db.js im Speichermodus.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const warn = console.warn;
console.warn = () => {};
const db = await import('../imker-app/js/db.js');
await db.initDb();
console.warn = warn;
const nb = await import('../imker-app/js/nachbearbeiten.js');
const schema = JSON.parse(readFileSync(new URL('../imker-app/ki-schema.json', import.meta.url), 'utf8'));

const T = '2026-11-06';
const v = {};
for (const n of ['1', '2', '3', '4']) v[n] = (await db.speichere('voelker', { nummer: n, status: 'aktiv', standId: 's1' })).id;
await db.speichere('staende', { id: 's1', name: 'Lindenhof' });

const SATZ = 'Volk 1, 2, 3 und 4 sind jeweils nur eine Melbe in den letzten drei Tagen gefallen. Also drei Melben in den letzten drei Tagen.';

// Am Stand vier Notizen gespeichert, die KI deutet eine Varroa-Diagnose mit Rückfrage
async function diktatWie0611({ rueckfragen, ki = {} } = {}) {
  const ids = [];
  for (const n of ['1', '2', '3', '4']) ids.push((await db.speichere('eintraege', { typ: 'notiz', text: SATZ, volkId: v[n], datum: T, quelle: 'sprache', sprachtext: SATZ })).id);
  return db.speichere('diktate', {
    sprachtext: SATZ, datum: T, volkId: v['1'], status: 'gedeutet', eintragIds: ids,
    ki: { modell: 'Test', gruendlich: true, unklar: [],
      eintraege: [{ beleg: SATZ, typ: 'varroa', volkIds: [v['1'], v['2'], v['3'], v['4']], datum: null, felder: { methode: 'gemuell', milben: 1, tage: 3 } }],
      rueckfragen: rueckfragen ?? [{ frage: 'Wie viele Milben je Volk – 1 oder 3?', eintrag: 0, feld: 'milben', werte: [1, 3] }], ...ki },
  });
}

const lebendeEintraege = () => db.alle('eintraege');

test('Bewerten: Unterschiede zum Gespeicherten und Rückfrage', async () => {
  const d = await diktatWie0611();
  const b = nb.bewerten(d, schema);
  assert.equal(b.bestaetigt, false);
  assert.equal(b.fragen.length, 1);
  assert.deepEqual(b.fragen[0].werte, [1, 3]);
  assert.equal(b.fragen[0].pflicht, false);
  // Je Volk: Notiz nur gespeichert, Varroa nur von der KI
  assert.equal(b.vergleich.unterschiede.length, 8);
  assert.equal(nb.diktateZuPruefen().some((x) => x.id === d.id), true);
  await nb.behalten(d);
});

test('Übernehmen: Antwort auf die Rückfrage, Notizen werden zu Varroa-Diagnosen; Rückgängig stellt alles wieder her', async () => {
  const vorher = lebendeEintraege().length;
  const d = await diktatWie0611();
  const alt = d.eintragIds.slice();
  const rueck = await nb.uebernehmen(d, schema, [{ wert: 3 }]);
  const neu = db.hole('diktate', d.id);
  assert.equal(neu.status, 'erledigt');
  assert.equal(neu.ergebnis, 'uebernommen');
  assert.equal(neu.eintragIds.length, 4);
  for (const id of alt) assert.equal(db.hole('eintraege', id), null);
  const varroa = neu.eintragIds.map((id) => db.hole('eintraege', id));
  assert.deepEqual(varroa.map((e) => [e.typ, e.milben, e.tage, e.methode, e.deutung, e.datum]), Array(4).fill(['varroa', 3, 3, 'gemuell', 'ki', T]));
  assert.deepEqual(varroa.map((e) => e.volkId).sort(), Object.values(v).sort());
  assert.equal(varroa[0].sprachtext, SATZ);
  assert.equal(varroa[0].standName, 'Lindenhof');
  assert.equal(lebendeEintraege().length, vorher + 4);
  await rueck();
  for (const id of alt) assert.equal(db.hole('eintraege', id).typ, 'notiz');
  for (const id of neu.eintragIds) assert.equal(db.hole('eintraege', id), null);
  assert.equal(db.hole('diktate', d.id).status, 'gedeutet');
  await nb.behalten(db.hole('diktate', d.id));
});

test('Übernehmen ohne Antwort: Rückfrage übersprungen, der Wert der KI gilt', async () => {
  const d = await diktatWie0611();
  await nb.uebernehmen(d, schema, [{ uebersprungen: true }]);
  const neu = db.hole('diktate', d.id);
  assert.deepEqual(neu.eintragIds.map((id) => db.hole('eintraege', id).milben), [1, 1, 1, 1]);
});

test('Fehlender Pflichtwert: die App fragt selbst nach und übernimmt erst mit Antwort', async () => {
  const d = await diktatWie0611({ rueckfragen: [], ki: {
    eintraege: [{ beleg: 'Volk 3 mit Futterteig gefüttert', typ: 'fuetterung', volkIds: [v['3']], datum: null, felder: { futterart: 'Futterteig' } }] } });
  const fragen = nb.rueckfragenZu(d, schema);
  assert.equal(fragen.length, 1);
  assert.equal(fragen[0].feld, 'menge');
  assert.equal(fragen[0].pflicht, true);
  await assert.rejects(nb.uebernehmen(d, schema, []), /rueckfragen/);
  await assert.rejects(nb.uebernehmen(d, schema, [{ uebersprungen: true }]), /rueckfragen/);
  await nb.uebernehmen(d, schema, [{ wert: 2.5 }]);
  const e = db.hole('eintraege', db.hole('diktate', d.id).eintragIds[0]);
  assert.deepEqual([e.typ, e.menge, e.futterart], ['fuetterung', 2.5, 'Futterteig']);
});

test('Faulbrut-Verdacht wird nie übernommen – nur über das Formular', async () => {
  const d = await diktatWie0611({ rueckfragen: [], ki: {
    eintraege: [{ beleg: 'Volk 2 Faulbrut-Verdacht', typ: 'durchsicht', volkIds: [v['2']], datum: null, felder: { krankheit: ['faulbrut_verdacht'] } }] } });
  assert.equal(nb.bewerten(d, schema).faulbrut, true);
  await assert.rejects(nb.uebernehmen(d, schema, []), /formular/);
  await nb.behalten(d);
});

test('Gleich verstanden: wird beim Öffnen leise abgeschlossen', async () => {
  const e = await db.speichere('eintraege', { typ: 'gewicht', kg: 32, volkId: v['1'], datum: T, quelle: 'sprache' });
  const d = await db.speichere('diktate', { sprachtext: 'Volk 1 wiegt 32 Kilo', datum: T, status: 'gedeutet', eintragIds: [e.id],
    ki: { eintraege: [{ beleg: 'Volk 1 wiegt 32 Kilo', typ: 'gewicht', volkIds: [v['1']], datum: null, felder: { kg: 32 } }], unklar: [], rueckfragen: [] } });
  assert.equal(nb.bewerten(d, schema).bestaetigt, true);
  assert.ok(await nb.bestaetigteAbschliessen(schema) >= 1);
  assert.deepEqual([db.hole('diktate', d.id).status, db.hole('diktate', d.id).ergebnis], ['erledigt', 'bestaetigt']);
  assert.equal(nb.diktateZuPruefen().length, 0);
});

test('Nicht Zugeordnetes wird beim Übernehmen eine Notiz beim Volk des Diktats', async () => {
  const d = await db.speichere('diktate', { sprachtext: 'Volk 1 wiegt 30 Kilo, Deckel wackelt', datum: T, volkId: v['1'], status: 'gedeutet',
    ki: { eintraege: [{ beleg: 'Volk 1 wiegt 30 Kilo', typ: 'gewicht', volkIds: [v['1']], datum: null, felder: { kg: 30 } }], unklar: ['Deckel wackelt'], rueckfragen: [] } });
  await nb.uebernehmen(d, schema, []);
  const neu = db.hole('diktate', d.id).eintragIds.map((id) => db.hole('eintraege', id));
  assert.deepEqual(neu.map((e) => e.typ).sort(), ['gewicht', 'notiz']);
  assert.equal(neu.find((e) => e.typ === 'notiz').text, 'Deckel wackelt');
});

test('Diktate gehen durch die Prüfung von außen (Abgleich, Sicherung)', () => {
  const ok = { id: 'd9', geaendert: Date.now(), sprachtext: 'Volk 1', datum: T, status: 'gedeutet', eintragIds: ['a'], aufgabeIds: ['b'], ki: { eintraege: [] }, versuche: 2 };
  assert.equal(db.datensatzPruefen('diktate', ok), null);
  assert.match(db.datensatzPruefen('diktate', { ...ok, ki: 'x' }), /ki/);
  assert.match(db.datensatzPruefen('diktate', { ...ok, sprachtext: 'x'.repeat(2001) }), /sprachtext/);
  assert.match(db.datensatzPruefen('diktate', { ...ok, eintragIds: [] }), /eintragIds/);
});

test('Seit dem Stand geändert oder teils im Formular: Übernehmen gesperrt; nach Rückgängig wieder möglich', async () => {
  const d = await diktatWie0611();
  await new Promise((r) => setTimeout(r, 5));
  const e = db.hole('eintraege', d.eintragIds[0]);
  await db.speichere('eintraege', { ...e, text: `${e.text} (ergänzt)` });
  assert.equal(nb.bewerten(db.hole('diktate', d.id), schema).gesperrt, 'geaendert');
  await assert.rejects(nb.uebernehmen(db.hole('diktate', d.id), schema, [{ wert: 3 }]), /formular/);
  await nb.behalten(db.hole('diktate', d.id));
  const t = await diktatWie0611();
  await db.speichere('diktate', { ...t, formular: true });
  assert.equal(nb.bewerten(db.hole('diktate', t.id), schema).gesperrt, 'teils-formular');
  await nb.behalten(db.hole('diktate', t.id));
  const u = await diktatWie0611();
  const rueck = await nb.uebernehmen(u, schema, [{ wert: 3 }]);
  await rueck();
  assert.equal(nb.bewerten(db.hole('diktate', u.id), schema).gesperrt, null);
  await nb.uebernehmen(db.hole('diktate', u.id), schema, [{ wert: 3 }]);
});

test('Rückfragen nur zu gültigen Einträgen und mit gültigen Werten', async () => {
  const d = await diktatWie0611({ rueckfragen: [
    { frage: 'Milben?', eintrag: 0, feld: 'milben', werte: [1, 'x', { a: 1 }, -3, 3] },
    { frage: 'Gibt es nicht', eintrag: 7, feld: 'milben', werte: [1] },
    { frage: 'Faulbrut?', eintrag: 0, feld: 'krankheit', werte: ['faulbrut_verdacht'] },
    { frage: 'Methode?', eintrag: 0, feld: 'methode', werte: ['gemuell', 'quatsch'] },
  ] });
  const f = nb.rueckfragenZu(d, schema);
  assert.deepEqual(f.map((q) => [q.feld, q.werte]), [['milben', [1, 3]], ['methode', ['gemuell']]]);
  // Volk inzwischen gelöscht: keine Pflichtfrage zu einem Eintrag, der ohnehin wegfällt
  const g = await db.speichere('diktate', { sprachtext: 'Volk 9 gefüttert', datum: T, status: 'gedeutet',
    ki: { eintraege: [{ beleg: 'Volk 9 gefüttert', typ: 'fuetterung', volkIds: ['weg'], datum: null, felder: { futterart: 'Futterteig' } }], unklar: [], rueckfragen: [] } });
  assert.deepEqual(nb.rueckfragenZu(g, schema), []);
  await nb.behalten(d);
  await nb.behalten(g);
});

test('Selbst berichtigen (1.10.0): sicherer Vorschlag ohne Nachfrage, Rückgängig später, danach nie wieder selbst', async () => {
  const satz = 'Alle Völker heute mit 5 kg Zuckersirup gefüttert.';
  const alt = [];
  for (const n of ['1', '2']) alt.push((await db.speichere('eintraege', { typ: 'fuetterung', menge: 5, notiz: 'Zuckersirup', volkId: v[n], datum: T, quelle: 'sprache', sprachtext: satz, deutung: 'regeln' })).id);
  const d = await db.speichere('diktate', { sprachtext: satz, datum: T, status: 'gedeutet', eintragIds: alt,
    ki: { modell: 'Test', gruendlich: true, unklar: [], rueckfragen: [],
      eintraege: [{ beleg: satz, typ: 'fuetterung', volkIds: [v['1'], v['2']], datum: null, felder: { menge: 5, futterart: 'Sirup (Invertzucker)' } }] } });
  assert.equal(nb.selbstMoeglich(d, nb.bewerten(d, schema)), true);
  const n = await nb.selbstBerichtigen(schema);
  assert.ok(n.berichtigt >= 1);
  const x = db.hole('diktate', d.id);
  assert.equal(x.ergebnis, 'selbst');
  assert.ok(x.eintragIds.every((id) => db.hole('eintraege', id).futterart === 'Sirup (Invertzucker)'));
  assert.ok(alt.every((id) => !db.hole('eintraege', id)), 'Einträge vom Stand ersetzt');
  assert.match(x.selbst.vorher.join(' '), /Notiz: „Zuckersirup“/);
  assert.ok(nb.selbstUngesehen().some((y) => y.id === d.id));
  await nb.selbstZuruecknehmen(x);
  assert.ok(alt.every((id) => db.hole('eintraege', id)), 'Einträge vom Stand zurück');
  assert.ok(x.eintragIds.every((id) => !db.hole('eintraege', id)), 'KI-Einträge weg');
  assert.equal(db.hole('diktate', d.id).ergebnis, 'behalten');
  // Neue Einträge seitdem geändert: Rücknahme verweigert, damit nichts verloren geht
  const alt2 = [];
  for (const n of ['1', '2']) alt2.push((await db.speichere('eintraege', { typ: 'fuetterung', menge: 5, notiz: 'Zuckersirup', volkId: v[n], datum: T, quelle: 'sprache', sprachtext: satz, deutung: 'regeln' })).id);
  const d2 = await db.speichere('diktate', { sprachtext: satz, datum: T, status: 'gedeutet', eintragIds: alt2, ki: d.ki });
  await nb.selbstBerichtigen(schema);
  const y = db.hole('diktate', d2.id);
  assert.equal(y.ergebnis, 'selbst');
  await new Promise((r) => setTimeout(r, 5));
  const e = db.hole('eintraege', y.eintragIds[0]);
  await db.speichere('eintraege', { ...e, menge: 6 });
  await assert.rejects(nb.selbstZuruecknehmen(y), /geaendert/);
});

test('Selbst berichtigen: manuelles Rückgängig sperrt es für dieses Diktat', async () => {
  const d = await diktatWie0611({ rueckfragen: [] });
  const rueck = await nb.uebernehmen(d, schema, []);
  await rueck();
  const x = db.hole('diktate', d.id);
  assert.equal(x.status, 'gedeutet');
  assert.equal(x.selbstNein, true);
  assert.equal(nb.selbstMoeglich(x, nb.bewerten(x, schema)), false);
  await nb.behalten(x);
});

test('Selbst berichtigen: nie aus der schnellen Deutung, nur aus der gründlichen', async () => {
  const mach = async (gruendlich) => {
    const e = await db.speichere('eintraege', { typ: 'fuetterung', menge: 5, futterart: 'Futterteig', volkId: v['1'], datum: T, quelle: 'sprache', sprachtext: 'x' });
    return db.speichere('diktate', { sprachtext: 'Volk 1 mit 5 Kilo Futterteig gefüttert', datum: T, status: 'gedeutet', eintragIds: [e.id],
      ki: { modell: 'Test', gruendlich, unklar: [], rueckfragen: [], eintraege: [
        { beleg: 'x', typ: 'fuetterung', volkIds: [v['1']], datum: null, felder: { menge: 5, futterart: 'Futterteig' } },
        { beleg: 'x', typ: 'durchsicht', volkIds: [v['1']], datum: null, felder: { koeniginGesehen: true } }] } });
  };
  const schnell = await mach(false);
  const lang = await mach(true);
  assert.equal(nb.selbstMoeglich(schnell, nb.bewerten(schnell, schema)), false);
  assert.equal(nb.selbstMoeglich(lang, nb.bewerten(lang, schema)), true);
  await nb.behalten(schnell);
  await nb.behalten(lang);
});
