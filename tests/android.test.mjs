import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { erinnerungsListe } from '../imker-app/js/android.js';

const voelker = [5, 6, 7, 12].map((n) => ({ id: `v${n}`, nummer: String(n) }));

describe('Erinnerung aufs Handy (Android-App)', () => {
  test('gleiche Aufgabe am gleichen Tag: eine Zeile mit allen Völkern, sortiert nach Datum', () => {
    const aufgaben = [
      { volkId: 'v12', titel: 'Gemülldiagnose', faellig: '2026-12-06' },
      { volkId: 'v5', titel: 'Gemülldiagnose', faellig: '2026-12-06' },
      { volkId: 'v6', titel: 'Gemülldiagnose', faellig: '2026-12-06' },
      { volkId: 'v7', titel: 'Charge nachtragen', faellig: '2026-12-01' },
      { titel: 'Wachs schmelzen', faellig: '2026-12-10' },
    ];
    assert.deepEqual(erinnerungsListe(aufgaben, voelker), [
      { datum: '2026-12-01', text: 'Volk 7: Charge nachtragen', anzahl: 1 },
      { datum: '2026-12-06', text: 'Völker 5, 6, 12: Gemülldiagnose', anzahl: 3 },
      { datum: '2026-12-10', text: 'Wachs schmelzen', anzahl: 1 },
    ]);
  });

  test('erledigte, gelöschte und Aufgaben ohne Datum fehlen', () => {
    const aufgaben = [
      { volkId: 'v5', titel: 'A', faellig: '2026-12-06', erledigt: true },
      { volkId: 'v5', titel: 'B', faellig: '2026-12-06', geloescht: true },
      { volkId: 'v5', titel: 'C' },
      null,
    ];
    assert.deepEqual(erinnerungsListe(aufgaben, voelker), []);
  });
});
