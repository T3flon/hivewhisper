import test from 'node:test';
import assert from 'node:assert/strict';
import { wanderungPlanen, aktuellerStand, zeugnisFehler } from '../imker-app/js/wanderung.js';
import { VOLK_AKTIONEN, volkAktion, aufgabenNachAbgang } from '../imker-app/js/volkaktionen.js';

const staende = [{ id: 'A', name: 'Hausgarten' }, { id: 'B', name: 'Obstwiese' }];

test('Wanderung planen: je Volk ein Eintrag mit Ausgangsstand am Wanderungstag', () => {
  const voelker = [{ id: 'v1', standId: 'A' }, { id: 'v2', standId: 'A', beispiel: true }, { id: 'v3', standId: 'B' }];
  const plan = wanderungPlanen({ voelker, datum: '2026-04-20', nachStandId: 'B', staende, anlass: 'Raps', gesundheitszeugnisBis: '2026-12-31' });
  assert.deepEqual(plan.eintraege.map((e) => [e.volkId, e.vonStandId, e.vonStandName, e.nachStandId, e.nachStandName]),
    [['v1', 'A', 'Hausgarten', 'B', 'Obstwiese'], ['v2', 'A', 'Hausgarten', 'B', 'Obstwiese']]);
  assert.equal(plan.eintraege[0].typ, 'wanderung');
  assert.equal(plan.eintraege[0].anlass, 'Raps');
  assert.equal(plan.eintraege[0].gesundheitszeugnisBis, '2026-12-31');
  assert.equal(plan.eintraege[0].beispiel, undefined);
  assert.equal(plan.eintraege[1].beispiel, true);
  // Volk 3 steht schon dort
  assert.deepEqual(plan.ueberspringen.map((v) => v.id), ['v3']);
});

test('Nachgetragene Wanderung: Ausgangsstand aus den Wanderungen, Volk bleibt am letzten Stand', () => {
  const v1 = { id: 'v1', standId: 'B' };
  const eintraege = [{ typ: 'wanderung', volkId: 'v1', datum: '2026-07-15', vonStandId: 'A', nachStandId: 'B' }];
  // Vor der Wanderung im Juli stand das Volk am Hausgarten
  const plan = wanderungPlanen({ voelker: [v1], eintraege, datum: '2026-05-01', nachStandId: 'B', staende });
  assert.equal(plan.eintraege[0].vonStandId, 'A');
  assert.equal(aktuellerStand(v1, [...eintraege, ...plan.eintraege], '2026-08-01'), 'B');
  // Rückwanderung heute nach A: aktueller Stand A
  const zurueck = wanderungPlanen({ voelker: [v1], eintraege, datum: '2026-08-01', nachStandId: 'A', staende });
  assert.equal(aktuellerStand(v1, [...eintraege, ...zurueck.eintraege], '2026-08-01'), 'A');
});

test('Stockkarte: Umstellen und Volk auflösen hängen hinten an VOLK_AKTIONEN, nur für aktive Völker', () => {
  const ids = VOLK_AKTIONEN.map((a) => a.id);
  assert.ok(ids.indexOf('wandern') > ids.indexOf('koenigin'));
  assert.ok(ids.indexOf('aufloesen') > ids.indexOf('wandern'));
  for (const id of ['wandern', 'aufloesen']) {
    assert.equal(volkAktion(id).sichtbar({ status: 'aktiv' }), true);
    assert.equal(volkAktion(id).sichtbar({ status: 'eingegangen' }), false);
  }
});

test('Abgang: offene Aufgaben des Volkes werden geschlossen, Sammelaufgaben gekürzt', () => {
  const aufgaben = [
    { id: 'a1', titel: 'Futtervorrat wiegen', volkId: 'v3', erledigt: false },
    { id: 'a2', titel: 'Durchsicht fällig', volkId: null, volkIds: ['v1', 'v3'], erledigt: false },
    { id: 'a3', titel: 'Erledigt', volkId: 'v3', erledigt: true },
    { id: 'a4', titel: 'Anderes Volk', volkId: 'v1', erledigt: false },
    { id: 'a5', titel: 'Nur noch v3', volkId: null, volkIds: ['v3'], erledigt: false },
  ];
  const r = aufgabenNachAbgang(aufgaben, 'v3', '2026-02-10');
  assert.deepEqual(r.map((a) => a.id), ['a1', 'a2', 'a5']);
  assert.deepEqual([r[0].erledigt, r[0].erledigtAm], [true, '2026-02-10']);
  // Sammelaufgabe bleibt für Volk 1 offen
  assert.deepEqual([r[1].erledigt, r[1].volkId, r[1].volkIds], [false, 'v1', null]);
  assert.equal(r[2].erledigt, true);
});

test('Gesundheitsbescheinigung: leer oder gültig mindestens bis zum Wanderungstag', () => {
  assert.equal(zeugnisFehler('', '2026-10-19'), null);
  assert.equal(zeugnisFehler('2026-10-19', '2026-10-19'), null);
  assert.equal(zeugnisFehler('2027-03-31', '2026-10-19'), null);
  assert.match(zeugnisFehler('2025-12-31', '2026-10-19'), /schon abgelaufen/);
  assert.match(zeugnisFehler('31.12.2026', '2026-10-19'), /gültiges Datum/);
});
