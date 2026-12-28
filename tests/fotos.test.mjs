import test from 'node:test';
import assert from 'node:assert/strict';
import { masse, fotoPlan } from '../imker-app/js/fotos.js';
import { datensatzPruefen } from '../imker-app/js/db.js';

const TAG = 86400000;

test('Fotos: verkleinern mit Seitenverhältnis, nie vergrößern', () => {
  assert.deepEqual(masse(4000, 3000, 1600), [1600, 1200]);
  assert.deepEqual(masse(3000, 4000, 1600), [1200, 1600]);
  assert.deepEqual(masse(800, 600, 1600), [800, 600]);
  assert.deepEqual(masse(5000, 1, 240), [240, 1]);
});

test('Fotos: hochladen nur, was ein Eintrag nennt und dieser Server nicht hat', () => {
  const jetzt = 100 * TAG;
  const fotos = [
    { id: 'neu', zeit: jetzt, server: null }, { id: 'oben', zeit: 0, server: 'a|1' }, { id: 'anderer', zeit: 0, server: 'a|0' },
    { id: 'entwurf', zeit: jetzt - TAG, server: null }, { id: 'verwaist', zeit: jetzt - 8 * TAG, server: null },
  ];
  assert.deepEqual(fotoPlan(fotos, new Set(['neu', 'oben', 'anderer']), 'a|1', jetzt), { hochladen: ['neu', 'anderer'], weg: ['verwaist'] });
});

test('Fotos: Kennungen von außen werden geprüft', () => {
  const e = (fotos) => datensatzPruefen('eintraege', { id: 'x', typ: 'notiz', datum: '2026-12-01', geaendert: 1000, fotos });
  assert.equal(e(['0b9f6f0e-1111-4222-8333-444455556666']), null);
  for (const f of [[], ['../../status'], ['kurz'], [5], 'abcdefgh', ['abcdefgh', 'abcdefgh']]) assert.ok(e(f), JSON.stringify(f));
});
