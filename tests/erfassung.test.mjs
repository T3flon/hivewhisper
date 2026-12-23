import test from 'node:test';
import assert from 'node:assert/strict';
import {
  wiedervorlagenFuer, durchsichtVorwahl, durchsichtErledigt, letzterFeldwert, naechstesVolkAmStand, voelkerNachStand,
} from '../imker-app/js/logik.js';

test('Wiedervorlage bei Schwarmzellen und Weisellosigkeit', () => {
  for (const wz of ['bestiftet', 'offen', 'verdeckelt']) {
    assert.deepEqual(wiedervorlagenFuer({ weiselzellen: wz }).map((f) => [f.titel, f.tage]), [['Schwarmzellen kontrollieren', 7]]);
  }
  assert.deepEqual(wiedervorlagenFuer({ weiselzellen: 'naepfchen' }), []);
  assert.deepEqual(wiedervorlagenFuer({ weiselzellen: 'nachschaffung' }), []);
  assert.deepEqual(wiedervorlagenFuer({ weiselrichtig: false }).map((f) => f.titel), ['Weiselrichtigkeit prüfen (Stifte?)']);
  assert.deepEqual(wiedervorlagenFuer({ weiselrichtig: null }), []);
  // Beides plus Maßnahme: Befunde zuerst, dann die Maßnahmen-Folgen
  const alle = wiedervorlagenFuer({ weiselzellen: 'offen', weiselrichtig: false, massnahmen: ['drohnenrahmen_gegeben'] });
  assert.deepEqual(alle.map((f) => f.titel), ['Schwarmzellen kontrollieren', 'Weiselrichtigkeit prüfen (Stifte?)', 'Drohnenrahmen prüfen, verdeckelte Drohnenbrut schneiden']);
});

test('Wiedervorlage: Maßnahme mit eigener Kontrolle ersetzt den Befund', () => {
  const r = wiedervorlagenFuer({ weiselzellen: 'verdeckelt', massnahmen: ['weiselzellen_gebrochen'] });
  assert.deepEqual(r.map((f) => f.titel), ['Erneut auf Schwarmzellen kontrollieren']);
  const z = wiedervorlagenFuer({ weiselrichtig: false, massnahmen: ['koenigin_zugesetzt'] });
  assert.deepEqual(z.map((f) => f.titel), ['Annahme der Königin prüfen (Stifte vorhanden?)']);
  // Alte Aufrufe ohne Befunde verhalten sich wie folgeaufgabenFuer
  // Ableger gebildet: Kontrolle am Muttervolk plus Ersatz-Erinnerungen des Ablegers, solange er kein eigenes Volk ist
  assert.deepEqual(wiedervorlagenFuer({ massnahmen: ['ableger_gebildet'] }).map((f) => [f.tage, Boolean(f.ersatz)]), [[7, false], [9, true], [21, true], [28, true]]);
  assert.deepEqual(wiedervorlagenFuer(), []);
});

test('Vorwahl „Nächste Durchsicht“: Schwarmzeit 7, Saison 14, Winter keine', () => {
  assert.equal(durchsichtVorwahl('2026-04-15'), 7);
  assert.equal(durchsichtVorwahl('2026-06-01'), 7);
  assert.equal(durchsichtVorwahl('2026-07-15'), 7);
  assert.equal(durchsichtVorwahl('2026-04-14'), 14);
  assert.equal(durchsichtVorwahl('2026-07-16'), 14);
  assert.equal(durchsichtVorwahl('2026-03-01'), 14);
  assert.equal(durchsichtVorwahl('2026-09-30'), 14);
  assert.equal(durchsichtVorwahl('2026-10-08'), 0);
  assert.equal(durchsichtVorwahl('2026-01-20'), 0);
  // Befund geht vor Jahreszeit
  assert.equal(durchsichtVorwahl('2026-10-08', { weiselzellen: 'verdeckelt' }), 7);
  assert.equal(durchsichtVorwahl('2026-01-20', { weiselrichtig: false }), 7);
  assert.equal(durchsichtVorwahl('2026-10-08', { weiselzellen: 'keine', weiselrichtig: true }), 0);
});

test('Letzter Feldwert: je Volk, nach Datum und Anlage, nur gesetzte Werte', () => {
  const e = [
    { typ: 'durchsicht', volkId: 'a', datum: '2026-05-01', besetzteWaben: 7, erstellt: 1 },
    { typ: 'durchsicht', volkId: 'a', datum: '2026-06-01', besetzteWaben: 9, erstellt: 2 },
    { typ: 'durchsicht', volkId: 'a', datum: '2026-07-01', erstellt: 3 }, // ohne Gassen (altes Format)
    { typ: 'durchsicht', volkId: 'b', datum: '2026-08-01', besetzteWaben: 12, erstellt: 4 },
    { typ: 'varroa', volkId: 'a', datum: '2026-08-02', tage: 4, methode: 'gemuell' },
    { typ: 'varroa', volkId: 'b', datum: '2026-08-03', tage: 0, methode: 'puderzucker', gramm: 50 },
    { typ: 'varroa', volkId: 'b', datum: '2026-07-01', tage: 7 }, // ohne Methode = Gemülldiagnose
    { typ: 'fuetterung', volkId: 'a', datum: '2026-08-05', menge: 8, erstellt: 5 },
    { typ: 'fuetterung', volkId: 'b', datum: '2026-08-05', menge: 5, erstellt: 6 },
  ];
  assert.deepEqual(letzterFeldwert(e, 'durchsicht', 'besetzteWaben', { volkId: 'a' }), { wert: 9, datum: '2026-06-01' });
  assert.deepEqual(letzterFeldwert(e, 'durchsicht', 'besetzteWaben', { volkId: 'b' }), { wert: 12, datum: '2026-08-01' });
  assert.equal(letzterFeldwert(e, 'durchsicht', 'besetzteWaben', { volkId: 'c' }), null);
  assert.equal(letzterFeldwert(e, 'durchsicht', 'brutwaben', { volkId: 'a' }), null);
  const gemuell = (x) => (x.methode || 'gemuell') === 'gemuell';
  assert.deepEqual(letzterFeldwert(e, 'varroa', 'tage', { bedingung: gemuell }), { wert: 4, datum: '2026-08-02' });
  // Gleicher Tag: zuletzt angelegt gewinnt; 0 zählt als Wert
  assert.deepEqual(letzterFeldwert(e, 'fuetterung', 'menge'), { wert: 5, datum: '2026-08-05' });
  assert.deepEqual(letzterFeldwert(e, 'varroa', 'tage', { volkId: 'b' }), { wert: 0, datum: '2026-08-03' });
  assert.equal(letzterFeldwert([], 'fuetterung', 'menge'), null);
});

test('Letzter Feldwert: Standfütterung am selben Tag – häufigster Wert, nicht der zufällig letzte', () => {
  const tag = (volkId, menge, erstellt) => ({ typ: 'fuetterung', volkId, datum: '2026-08-26', menge, erstellt });
  const e = [tag('1', 8, 10), tag('2', 8, 10), tag('3', 8, 10), tag('4', 8, 10), tag('5', 5, 10),
    { typ: 'fuetterung', volkId: '1', datum: '2026-08-05', menge: 5, erstellt: 1 }];
  assert.deepEqual(letzterFeldwert(e, 'fuetterung', 'menge'), { wert: 8, datum: '2026-08-26' });
  // Reihenfolge der Einträge spielt keine Rolle
  assert.deepEqual(letzterFeldwert([...e].reverse(), 'fuetterung', 'menge'), { wert: 8, datum: '2026-08-26' });
  // Gleichstand: der zuletzt angelegte Eintrag des Tages
  assert.deepEqual(letzterFeldwert([tag('1', 8, 1), tag('2', 5, 2)], 'fuetterung', 'menge').wert, 5);
  assert.deepEqual(letzterFeldwert([tag('2', 5, 2), tag('1', 8, 1)], 'fuetterung', 'menge').wert, 5);
});

test('Neue Durchsicht erledigt offene Kontrollen desselben Volkes', () => {
  const a = (id, titel, faellig, extra = {}) => ({ id, titel, faellig, volkId: 'v1', erledigt: false, quelle: 'durchsicht', ...extra });
  const aufgaben = [
    a('1', 'Durchsicht', '2026-05-09'),
    a('2', 'Schwarmzellen kontrollieren', '2026-05-08'),
    a('3', 'Weiselrichtigkeit prüfen (Stifte?)', '2026-05-01'),
    a('4', 'Durchsicht', '2026-05-22'), // zu weit in der Zukunft
    a('5', 'Durchsicht', '2026-05-09', { volkId: 'v2' }), // anderes Volk
    a('6', 'Durchsicht', '2026-05-09', { erledigt: true }),
    a('7', 'Durchsicht', '2026-05-09', { quelle: 'sprache' }), // selbst angelegt
    a('8', 'Drohnenrahmen prüfen, verdeckelte Drohnenbrut schneiden', '2026-05-09'), // eigene Arbeit, keine Kontrolle
    a('9', 'Erneut auf Schwarmzellen kontrollieren', '2026-05-11'),
    a('10', 'Durchsicht', '2026-05-09', { geloescht: true }),
    { id: '11', titel: 'Durchsicht', faellig: '2026-05-09', volkId: 'v1', erledigt: false }, // altes Format ohne quelle
  ];
  const beides = { befund: { weiselzellen: 'keine', weiselrichtig: true } };
  assert.deepEqual(durchsichtErledigt(aufgaben, 'v1', '2026-05-08', beides).map((x) => x.id), ['1', '2', '3', '9']);
  // Durchsicht vom 15.05. erledigt auch die vom 22.05. noch nicht, die vom 09.05. schon
  assert.deepEqual(durchsichtErledigt(aufgaben, 'v1', '2026-05-15', beides).map((x) => x.id), ['1', '2', '3', '9']);
  assert.deepEqual(durchsichtErledigt(aufgaben, 'v1', '2026-05-19', beides).map((x) => x.id), ['1', '2', '3', '4', '9']);
  assert.deepEqual(durchsichtErledigt(aufgaben, 'v1', '2026-04-01'), []);
  assert.deepEqual(durchsichtErledigt(aufgaben, null, '2026-05-08'), []);
  assert.deepEqual(durchsichtErledigt([], 'v1', '2026-05-08'), []);
});

test('Befund-Kontrollen erledigt nur eine Durchsicht, die den Befund erfasst', () => {
  const a = (id, titel) => ({ id, titel, faellig: '2026-05-09', volkId: 'v1', erledigt: false, quelle: 'durchsicht' });
  const aufgaben = [a('d', 'Durchsicht'), a('s', 'Schwarmzellen kontrollieren'), a('e', 'Erneut auf Schwarmzellen kontrollieren'), a('w', 'Weiselrichtigkeit prüfen (Stifte?)')];
  const ids = (befund) => durchsichtErledigt(aufgaben, 'v1', '2026-05-08', befund === undefined ? {} : { befund }).map((x) => x.id);
  // Nur Notiz, Honigraum aufgesetzt: nur der Durchsichtstermin
  assert.deepEqual(ids({ notiz: 'nur Honigraum aufgesetzt', massnahmen: ['honigraum'] }), ['d']);
  assert.deepEqual(ids(undefined), ['d']);
  assert.deepEqual(ids({ weiselzellen: null, weiselrichtig: null }), ['d']);
  assert.deepEqual(ids({ weiselzellen: 'keine' }), ['d', 's', 'e']);
  assert.deepEqual(ids({ massnahmen: ['weiselzellen_gebrochen'] }), ['d', 's', 'e']);
  assert.deepEqual(ids({ weiselrichtig: false }), ['d', 'w']);
  assert.deepEqual(ids({ stifte: true }), ['d', 'w']);
  assert.deepEqual(ids({ koeniginGesehen: true }), ['d', 'w']);
  assert.deepEqual(ids({ stifte: false }), ['d']);
});

test('Vorbelegung nur aus jüngeren Einträgen (seit)', () => {
  const e = [
    { typ: 'durchsicht', volkId: 'a', datum: '2025-10-02', besetzteWaben: 7 },
    { typ: 'fuetterung', volkId: 'a', datum: '2025-09-10', menge: 15 },
    { typ: 'fuetterung', volkId: 'a', datum: '2026-04-01', menge: 2.5 },
  ];
  assert.equal(letzterFeldwert(e, 'durchsicht', 'besetzteWaben', { volkId: 'a', seit: '2026-02-15' }), null);
  assert.deepEqual(letzterFeldwert(e, 'durchsicht', 'besetzteWaben', { volkId: 'a', seit: '2025-10-02' }), { wert: 7, datum: '2025-10-02' });
  assert.deepEqual(letzterFeldwert(e, 'fuetterung', 'menge', { seit: '2026-02-15' }), { wert: 2.5, datum: '2026-04-01' });
  assert.equal(letzterFeldwert(e.slice(0, 2), 'fuetterung', 'menge', { seit: '2026-02-15' }), null);
});

test('Nächstes aktives Volk am selben Stand nach Nummer', () => {
  const v = [
    { id: '1', nummer: '1', standId: 'g' },
    { id: '2', nummer: '2', standId: 'g' },
    { id: '3', nummer: '3', standId: 'w' },
    { id: '4', nummer: '4', standId: 'g', status: 'aufgeloest' },
    { id: '5', nummer: '5', standId: 'g' },
    { id: '6', nummer: '6' },
    { id: '7', nummer: '7', standId: null },
  ];
  assert.equal(naechstesVolkAmStand(v, '1').id, '2');
  assert.equal(naechstesVolkAmStand(v, '2').id, '5'); // überspringt anderen Stand und Inaktive
  assert.equal(naechstesVolkAmStand(v, '5'), null);
  assert.equal(naechstesVolkAmStand(v, '3'), null);
  assert.equal(naechstesVolkAmStand(v, '6').id, '7'); // ohne Stand zählt als eine Gruppe
  assert.equal(naechstesVolkAmStand(v, 'x'), null);
  assert.equal(naechstesVolkAmStand([], '1'), null);
});

test('Völker nach Stand gruppiert, „ohne Stand“ zuletzt', () => {
  const v = [
    { id: '1', standId: 'w' }, { id: '2', standId: 'g' }, { id: '3' }, { id: '4', standId: 'g' }, { id: '5', standId: 'weg' },
  ];
  const s = [{ id: 'g', name: 'Hausgarten' }, { id: 'w', name: 'Obstwiese' }];
  const g = voelkerNachStand(v, s);
  assert.deepEqual(g.map((x) => [x.name, x.voelker.map((y) => y.id)]), [['Hausgarten', ['2', '4']], ['Obstwiese', ['1']], ['ohne Stand', ['3', '5']]]);
  assert.equal(g[2].standId, null);
  assert.equal(voelkerNachStand([{ id: '1', standId: 'g' }], s).length, 1);
});
