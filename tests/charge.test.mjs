// Charge später nachtragen: Aufgabe je Präparat und Tag, Abgleich, Prüfung und Sprachbefehl.
import test from 'node:test';
import assert from 'node:assert/strict';

const warn = console.warn;
console.warn = () => {};
const db = await import('../imker-app/js/db.js');
await db.initDb();
console.warn = warn;
const {
  chargeFehlt, chargeAufgabenPlanen, chargeAufgabeAbgleich, chargeAufgabeTitel, chargeFrage, chargeAusSprache, istChargeAufgabe, bestandsbuch, isoDatum,
} = await import('../imker-app/js/logik.js');
const { chargeAufgabenAnlegen, chargeAufgabenAbgleichen, chargeEintragen, offeneChargeAufgaben } = await import('../imker-app/js/charge.js');

const T = '2026-10-29';
const NR = { v1: '1', v2: '2', v3: '3', v4: '4', v10: '10' };
const nummer = (id) => NR[id] ?? null;
const oxu = (id, volkId, extra = {}) => ({ id, typ: 'behandlung', art: 'arzneimittel', mittel: 'Oxuvar 5,7 %', wirkstoff: 'Oxalsäure', datum: T, volkId, ...extra });
const nach = (liste) => { const m = new Map(liste.map((e) => [e.id, e])); return (id) => m.get(id); };

test('chargeFehlt: nur Tierarzneimittel ohne Charge', () => {
  assert.equal(chargeFehlt(oxu('e1', 'v1')), true);
  assert.equal(chargeFehlt(oxu('e1', 'v1', { charge: '  ' })), true);
  assert.equal(chargeFehlt(oxu('e1', 'v1', { charge: '4711' })), false);
  assert.equal(chargeFehlt({ typ: 'behandlung', art: 'biotechnisch', verfahren: 'drohnenbrut', datum: T }), false);
  assert.equal(chargeFehlt({ typ: 'varroa', datum: T }), false);
  assert.equal(chargeFehlt(oxu('e1', 'v1', { geloescht: true })), false);
  assert.equal(chargeFehlt(null), false);
});

test('Eine Aufgabe je Präparat und Tag: Volk 1–4 mit Oxuvar → eine Aufgabe', () => {
  const neu = ['v4', 'v2', 'v10', 'v1', 'v3'].map((v, i) => oxu(`e${i}`, v));
  const plan = chargeAufgabenPlanen(neu, [], nach(neu), nummer, T);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].titel, 'Charge nachtragen: Oxuvar 5,7 % vom 29.10. (Völker 1, 2, 3, 4, 10)');
  assert.deepEqual(plan[0].eintragIds, ['e0', 'e1', 'e2', 'e3', 'e4']);
  assert.deepEqual([plan[0].faellig, plan[0].erledigt, plan[0].quelle, plan[0].volkId], [T, false, 'charge', null]);
  assert.deepEqual(plan[0].volkIds, ['v1', 'v2', 'v3', 'v4', 'v10']);
  assert.equal(plan[0].id, undefined);
  assert.ok(istChargeAufgabe(plan[0]));
  assert.equal(chargeFrage(neu[0], T), 'Welche Charge hatte Oxuvar 5,7 % vom 29.10.?');
});

test('Getrennt nach Präparat und Datum; mit Charge oder biotechnisch keine Aufgabe', () => {
  const neu = [
    oxu('a', 'v1'), oxu('b', 'v2', { charge: '4711' }), oxu('c', 'v2', { datum: '2026-10-28' }),
    { id: 'd', typ: 'behandlung', art: 'arzneimittel', mittel: 'Apivar', datum: T, volkId: 'v3' },
    { id: 'f', typ: 'behandlung', art: 'biotechnisch', verfahren: 'drohnenbrut', datum: T, volkId: 'v4' },
    { id: 'g', typ: 'behandlung', art: 'arzneimittel', wirkstoff: 'Ameisensäure', datum: '2025-08-01', volkId: 'v4' },
  ];
  const plan = chargeAufgabenPlanen(neu, [], nach(neu), nummer, T);
  assert.deepEqual(plan.map((a) => a.titel), [
    'Charge nachtragen: Oxuvar 5,7 % vom 29.10. (Volk 1)',
    'Charge nachtragen: Oxuvar 5,7 % vom 28.10. (Volk 2)',
    'Charge nachtragen: Apivar vom 29.10. (Volk 3)',
    'Charge nachtragen: Ameisensäure vom 01.08.2025 (Volk 4)',
  ]);
  assert.deepEqual(plan.map((a) => [a.volkId, a.volkIds]), [['v1', null], ['v2', null], ['v3', null], ['v4', null]]);
  assert.deepEqual(chargeAufgabenPlanen([oxu('x', 'v1', { charge: '1' })], [], nach([]), nummer, T), []);
});

test('Offene Aufgabe für dasselbe Präparat am selben Tag wird ergänzt, verknüpfte Einträge nicht doppelt', () => {
  const e1 = oxu('e1', 'v1');
  const alt = { id: 'a1', titel: chargeAufgabeTitel([e1], nummer, T), faellig: T, erledigt: false, quelle: 'charge', eintragIds: ['e1'], volkId: 'v1', volkIds: null };
  const e2 = oxu('e2', 'v2');
  const plan = chargeAufgabenPlanen([e2], [alt], nach([e1, e2]), nummer, T);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].id, 'a1');
  assert.deepEqual(plan[0].eintragIds, ['e1', 'e2']);
  assert.equal(plan[0].titel, 'Charge nachtragen: Oxuvar 5,7 % vom 29.10. (Völker 1, 2)');
  assert.deepEqual([plan[0].volkId, plan[0].volkIds], [null, ['v1', 'v2']]);
  // Schon verknüpft (z. B. Eintrag bearbeitet, Charge weiter leer): keine zweite Aufgabe
  assert.deepEqual(chargeAufgabenPlanen([e1], [alt], nach([e1]), nummer, T), []);
  // Erledigte Aufgabe wird nicht ergänzt
  assert.equal(chargeAufgabenPlanen([e2], [{ ...alt, erledigt: true }], nach([e1, e2]), nummer, T)[0].id, undefined);
});

test('Abgleich: erledigt mit allen Chargen, gekürzt beim Löschen, entfernt ohne Einträge', () => {
  const a = { id: 'a1', titel: 'x', faellig: T, erledigt: false, quelle: 'charge', eintragIds: ['e1', 'e2'], volkIds: ['v1', 'v2'] };
  const e1 = oxu('e1', 'v1');
  const e2 = oxu('e2', 'v2');
  assert.equal(chargeAufgabeAbgleich(a, nach([e1, e2]), nummer, T), null);
  // Eine Charge eingetragen: bleibt offen
  assert.equal(chargeAufgabeAbgleich(a, nach([{ ...e1, charge: '4711' }, e2]), nummer, T), null);
  const fertig = chargeAufgabeAbgleich(a, nach([{ ...e1, charge: '4711' }, { ...e2, charge: '4711' }]), nummer, T);
  assert.deepEqual([fertig.erledigt, fertig.erledigtAm, fertig.eintragIds], [true, T, ['e1', 'e2']]);
  // Ein Eintrag gelöscht: Aufgabe nur noch für Volk 2
  const kurz = chargeAufgabeAbgleich(a, nach([{ ...e1, geloescht: true }, e2]), nummer, T);
  assert.deepEqual([kurz.erledigt, kurz.eintragIds, kurz.titel, kurz.volkId, kurz.volkIds], [false, ['e2'], 'Charge nachtragen: Oxuvar 5,7 % vom 29.10. (Volk 2)', 'v2', null]);
  // Gelöscht, Rest mit Charge: erledigt
  assert.equal(chargeAufgabeAbgleich(a, nach([{ ...e1, geloescht: true }, { ...e2, charge: '1' }]), nummer, T).erledigt, true);
  // Alle gelöscht: Aufgabe weg
  assert.deepEqual(chargeAufgabeAbgleich(a, nach([{ ...e1, geloescht: true }, { ...e2, geloescht: true }]), nummer, T), { loeschen: true });
  // Noch nicht abgeglichene Einträge halten die Aufgabe offen
  assert.equal(chargeAufgabeAbgleich(a, nach([{ ...e1, charge: '1' }]), nummer, T), null);
  // Keine Charge-Aufgabe oder schon erledigt: nichts zu tun
  assert.equal(chargeAufgabeAbgleich({ ...a, quelle: 'sprache' }, nach([]), nummer, T), null);
  assert.equal(chargeAufgabeAbgleich({ ...a, erledigt: true }, nach([]), nummer, T), null);
});

test('Sprachbefehl „Charge 4711“ ohne weiteren Inhalt', () => {
  assert.equal(chargeAusSprache(' charge 4711 '), '4711');
  assert.equal(chargeAusSprache(' chargennummer 47 11 '), '4711');
  assert.equal(chargeAusSprache(' die charge ist as-2026-07 '), 'AS-2026-07');
  assert.equal(chargeAusSprache(' charge ab 12 '), 'AB-12');
  assert.equal(chargeAusSprache(' charge fehlt '), null);
  assert.equal(chargeAusSprache(' volk 1 mit oxuvar geträufelt charge 4711 '), null);
  assert.equal(chargeAusSprache(' oxuvar 30 ml '), null);
});

test('datensatzPruefen: eintragIds streng geprüft', () => {
  const a = { id: 'a1', geaendert: Date.now(), titel: 'Charge nachtragen', quelle: 'charge' };
  assert.equal(db.datensatzPruefen('aufgaben', { ...a, eintragIds: ['e1', 'e2'] }), null);
  assert.equal(db.datensatzPruefen('aufgaben', { ...a, eintragIds: null }), null);
  for (const falsch of ['e1', [], [1], [''], ['e1', 'e1'], ['x'.repeat(201)], Array.from({ length: 501 }, (_, i) => `e${i}`), { 0: 'e1' }]) {
    assert.equal(db.datensatzPruefen('aufgaben', { ...a, eintragIds: falsch }), 'Feld eintragIds hat einen falschen Typ', JSON.stringify(falsch).slice(0, 40));
  }
});

test('Speichern, Charge nachtragen, Rückgängig und Löschen mit der Datenbank', async () => {
  const t = isoDatum();
  await db.speichere('voelker', { id: 'v1', nummer: '1' });
  await db.speichere('voelker', { id: 'v2', nummer: '2' });
  const e1 = await db.speichere('eintraege', oxu('k1', 'v1', { datum: t }));
  const e2 = await db.speichere('eintraege', oxu('k2', 'v2', { datum: t }));
  const protokoll = { neu: [] };
  assert.equal(await chargeAufgabenAnlegen([e1, e2], protokoll), 2);
  const [a] = offeneChargeAufgaben();
  assert.equal(a.titel, `Charge nachtragen: Oxuvar 5,7 % vom ${t.slice(8)}.${t.slice(5, 7)}. (Völker 1, 2)`);
  assert.deepEqual(protokoll.neu, [['aufgaben', a.id]]);
  // Nochmal gespeichert: keine zweite Aufgabe
  await chargeAufgabenAnlegen([e1]);
  assert.equal(offeneChargeAufgaben().length, 1);
  // Im Bestandsbuch markiert
  assert.deepEqual(bestandsbuch(db.alle('eintraege'), db.alle('voelker'), [], t.slice(0, 4)).map((z) => [z.id, z.chargeFehlt]), [['k1', true], ['k2', true]]);
  // Nachtragen füllt beide und erledigt die Aufgabe; als Änderung zum Abgleich vorgemerkt
  const { anzahl, rueckgaengig } = await chargeEintragen([e1, e2], 'AB-4711', a);
  assert.equal(anzahl, 2);
  assert.deepEqual(['k1', 'k2'].map((id) => db.hole('eintraege', id).charge), ['AB-4711', 'AB-4711']);
  assert.equal(db.hole('aufgaben', a.id).erledigt, true);
  assert.ok(db.offeneAenderungen().some((o) => o.id === 'k1'));
  await rueckgaengig();
  assert.deepEqual(['k1', 'k2'].map((id) => db.hole('eintraege', id).charge), [undefined, undefined]);
  assert.equal(db.hole('aufgaben', a.id).erledigt, false);
  // Charge direkt in der Behandlung eingetragen: erledigt erst, wenn alle eine haben
  await db.speichere('eintraege', { ...db.hole('eintraege', 'k1'), charge: '1' });
  await chargeAufgabenAbgleichen();
  assert.equal(db.hole('aufgaben', a.id).erledigt, false);
  // Die andere Behandlung gelöscht: erledigt (die übrige hat eine Charge)
  await db.loesche('eintraege', 'k2');
  await chargeAufgabenAbgleichen();
  assert.equal(db.hole('aufgaben', a.id).erledigt, true);
  // Neue Behandlungen ohne Charge, dann alle gelöscht (z. B. Rückgängig): Aufgabe verschwindet
  const e3 = await db.speichere('eintraege', oxu('k3', 'v1', { datum: t, mittel: 'Apivar' }));
  await chargeAufgabenAnlegen([e3]);
  const b = offeneChargeAufgaben()[0];
  await db.loesche('eintraege', 'k3');
  await chargeAufgabenAbgleichen();
  assert.equal(db.hole('aufgaben', b.id), null);
});
