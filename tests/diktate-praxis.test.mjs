// Diktate aus der Praxis (Handy, Whisper) – sie wurden mit 1.10.0 falsch gespeichert
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { nachrichtDeuten } from '../imker-app/js/nachricht.js';
import { volkDatenFinden, volkMitDaten, volkDatenLabel } from '../imker-app/js/volkdaten.js';
import { hoerfehlerBerichtigen } from '../imker-app/js/sprachbefehle.js';

const voelker = Array.from({ length: 13 }, (_, i) => ({ id: `v${i + 1}`, nummer: String(i + 1), status: 'aktiv', standId: 's1' }));
const o = { voelker, staende: [{ id: 's1', name: 'Lindenhof' }], heute: '2026-11-22' };
const abschnitte = (r) => r.abschnitte.map((a) => [a.volkIds.join('+'), a.eintraege.map((e) => [e.typ, e.felder])]);

describe('Diktate aus der Praxis', () => {
  test('„Volk 5, 6, 7, 8, 9 wurden … behandelt“: Komma-Liste ohne „und“ gilt für alle fünf', () => {
    const r = nachrichtDeuten('Volk 5, 6, 7, 8, 9 wurden heute alle mit Oxalsäure behandelt. Volk 5 ist ungefähr 35, 40 Kilogramm schwer. '
      + 'Volk 6 ist ungefähr 20 Kilogramm schwer. Volk 7 ist ungefähr 25 Kilogramm schwer. Volk 8, 30 Kilo, Volk 9. ungefähr auf 30 Kilo', o);
    const a = abschnitte(r);
    assert.deepEqual(a[0], ['v5+v6+v7+v8+v9', [['behandlung', { art: 'arzneimittel', wirkstoff: 'Oxalsäure' }]]]);
    assert.deepEqual(a.slice(2).map(([v, e]) => [v, e[0][1].kg]), [['v6', 20], ['v7', 25], ['v8', 30], ['v9', 30]]);
  });

  test('Komma-Liste bleibt Messwert, wenn eine Menge folgt oder ein Volk fehlt', () => {
    assert.deepEqual(nachrichtDeuten('Volk 3, 5 Brutwaben', o).volkIds, ['v3']);
    assert.deepEqual(nachrichtDeuten('Volk 7 ist 25 Kilogramm schwer. Volk 8, 30 Kilo', o).abschnitte[1].eintraege[0].felder, { kg: 30 });
    // Eine unbekannte Nummer in der Liste wird gemeldet, nicht als Notiz verschluckt
    const r = nachrichtDeuten('Volk 2, 3, 99 behandelt mit Oxalsäure', o);
    assert.deepEqual([r.volkIds, r.unbekannteVoelker], [['v2', 'v3'], ['99']]);
  });

  test('„Volk 10 hat ungefähr 8 Kilo …“ und „ungefähr auf 30 Kilo“ sind Gewichte, Futter/Honig nicht', () => {
    const r = nachrichtDeuten('Volk 10 hat ungefähr 8 Kilo. Volk 11 hat ungefähr 15 Kilo. Volk 12 hat ungefähr 10 Kilo. Volk 13 hat ungefähr 12 Kilo.', o);
    assert.deepEqual(abschnitte(r).map(([v, e]) => [v, e[0][0], e[0][1].kg]), [['v10', 'gewicht', 8], ['v11', 'gewicht', 15], ['v12', 'gewicht', 10], ['v13', 'gewicht', 12]]);
    assert.deepEqual(nachrichtDeuten('Volk 9 ungefähr auf 30 Kilo', o).felder, { kg: 30 });
    assert.equal(nachrichtDeuten('Volk 3 hat 5 kg Zuckerwasser bekommen', o).typ, 'fuetterung');
    assert.notEqual(nachrichtDeuten('Volk 1 hat 12 Kilo Honig gegeben', o).typ, 'gewicht');
  });

  test('„Backfast“ ist Buckfast', () => {
    assert.equal(hoerfehlerBerichtigen('alles sind Backfast'), 'alles sind Buckfast');
    assert.equal(hoerfehlerBerichtigen('Packfast'), 'Buckfast');
  });

  test('„sind alles Ableger von diesem Jahr, alles sind Buckfast“: Volkdaten statt Notiz', () => {
    const satz = 'Volk 10, 11, 12 und 13 wurden alle mit Oxalsäure behandelt. Volk 10, 11, 12 und 13 sind alles Ableger von diesem Jahr, '
      + 'alles sind Backfast, wurden jetzt gerade mit Oxalsäure behandelt.';
    const r = nachrichtDeuten(satz, o);
    assert.equal(r.typ, 'behandlung');
    assert.deepEqual(r.volkIds, ['v10', 'v11', 'v12', 'v13']);
    assert.equal(r.felder.notiz, undefined);
    assert.deepEqual(r.volkDaten, [{ volkIds: ['v10', 'v11', 'v12', 'v13'], felder: { herkunft: 'Ableger', jahr: 2026, rasse: 'Buckfast' } }]);
    assert.ok(!/ableger|buckfast/i.test(r.diktatText));
    assert.equal(volkDatenLabel(r.volkDaten[0].felder), 'Ableger, Königin 2026, Buckfast');
  });

  test('nur Volkdaten; keine Verwechslung mit Befunden', () => {
    assert.equal(nachrichtDeuten('Volk 3 ist ein Kunstschwarm', o).aktion, 'volkDaten');
    const r = nachrichtDeuten('Volk 2 ist Carnica, Königin von 2024, wiegt 30 Kilo', o);
    assert.equal(r.typ, 'gewicht');
    assert.deepEqual(r.volkDaten[0].felder, { rasse: 'Carnica', jahr: 2024 });
    for (const s of ['Volk 3 ist ein Schwarm abgegangen', 'Bei Volk 5 Ableger gebildet', 'Volk 2 Brutwaben 5, Königin von 2025 gesehen', 'Volk 4 sind ruhig, Königin gesehen']) {
      assert.equal(volkDatenFinden(s, o), null, s);
    }
  });

  test('volkMitDaten ergänzt die Königin, statt sie zu ersetzen', () => {
    const v = volkMitDaten({ id: 'v1', herkunft: '', koenigin: { jahr: 2025, gezeichnet: true } }, { herkunft: 'Ableger', rasse: 'Buckfast' });
    assert.deepEqual(v, { id: 'v1', herkunft: 'Ableger', koenigin: { jahr: 2025, gezeichnet: true, rasse: 'Buckfast' } });
  });
});
