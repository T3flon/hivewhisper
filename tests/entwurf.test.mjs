import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENTWURF_DAUER, entwurfSchluessel, entwurfGueltig, entwurfLesen, entwurfSchreiben, entwurfLoeschen, entwurfAbweichend,
} from '../imker-app/js/entwurf.js';

// sessionStorage-Ersatz
function speicher() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

test('Entwurf: Schlüssel je Route ohne Abfrageteil', () => {
  assert.equal(entwurfSchluessel('/erfassen/durchsicht/v1'), 'entwurf:/erfassen/durchsicht/v1');
  assert.equal(entwurfSchluessel('/erfassen/varroa/v1?x=1'), 'entwurf:/erfassen/varroa/v1');
  assert.notEqual(entwurfSchluessel('/erfassen/durchsicht/v1'), entwurfSchluessel('/erfassen/durchsicht/v2'));
  assert.equal(entwurfSchluessel(null), 'entwurf:');
});

test('Entwurf: gilt 12 Stunden und nur für dieselbe Route', () => {
  const t = 1_800_000_000_000;
  const e = { route: '/erfassen/durchsicht/v1', zeit: t, werte: { notiz: 'x' } };
  assert.equal(ENTWURF_DAUER, 12 * 60 * 60 * 1000);
  assert.ok(entwurfGueltig(e, '/erfassen/durchsicht/v1', t));
  assert.ok(entwurfGueltig(e, '/erfassen/durchsicht/v1', t + ENTWURF_DAUER - 1));
  assert.ok(!entwurfGueltig(e, '/erfassen/durchsicht/v1', t + ENTWURF_DAUER));
  assert.ok(!entwurfGueltig(e, '/erfassen/durchsicht/v2', t));
  // Uhr zurückgestellt / Zeit aus der Zukunft, kaputte Werte
  assert.ok(!entwurfGueltig(e, '/erfassen/durchsicht/v1', t - 1));
  assert.ok(!entwurfGueltig({ ...e, werte: null }, '/erfassen/durchsicht/v1', t));
  assert.ok(!entwurfGueltig({ ...e, werte: [] }, '/erfassen/durchsicht/v1', t));
  assert.ok(!entwurfGueltig({ ...e, zeit: 'gestern' }, '/erfassen/durchsicht/v1', t));
  assert.ok(!entwurfGueltig(null, '/erfassen/durchsicht/v1', t));
});

test('Entwurf: schreiben, lesen, abgelaufen oder kaputt wird entfernt', () => {
  const s = speicher();
  const t = 1_800_000_000_000;
  assert.equal(entwurfLesen(s, '/erfassen/durchsicht/v1', t), null);
  assert.ok(entwurfSchreiben(s, '/erfassen/durchsicht/v1', { besetzteWaben: 8, _voelker: ['v1'] }, t));
  assert.deepEqual(entwurfLesen(s, '/erfassen/durchsicht/v1', t + 1000).werte, { besetzteWaben: 8, _voelker: ['v1'] });
  assert.equal(entwurfLesen(s, '/erfassen/durchsicht/v2', t), null);
  // Nach 12 Stunden weg – und aus dem Speicher entfernt
  assert.equal(entwurfLesen(s, '/erfassen/durchsicht/v1', t + ENTWURF_DAUER), null);
  assert.equal(s.m.size, 0);
  s.setItem(entwurfSchluessel('/eintrag/e1'), '{kaputt');
  assert.equal(entwurfLesen(s, '/eintrag/e1', t), null);
  assert.equal(s.m.size, 0);
  entwurfSchreiben(s, '/eintrag/e1', { text: 'a' }, t);
  entwurfLoeschen(s, '/eintrag/e1');
  assert.equal(s.m.size, 0);
  // Ohne Speicher (privater Modus, blockiert): kein Fehler
  assert.equal(entwurfLesen(null, '/eintrag/e1', t), null);
  assert.equal(entwurfSchreiben(null, '/eintrag/e1', {}, t), false);
  const voll = { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); }, removeItem: () => { throw new Error('x'); } };
  assert.equal(entwurfSchreiben(voll, '/eintrag/e1', {}, t), false);
  assert.doesNotThrow(() => entwurfLoeschen(voll, '/eintrag/e1'));
});

test('Entwurf: nur abweichende, bekannte Felder werden eingesetzt', () => {
  assert.deepEqual(entwurfAbweichend({ besetzteWaben: 8, futter: 'knapp', massnahmen: ['erweitert'], _voelker: ['v1'], alt: 1 },
    { besetzteWaben: null, futter: 'knapp', massnahmen: [] }), { besetzteWaben: 8, massnahmen: ['erweitert'] });
  assert.deepEqual(entwurfAbweichend(null, { a: 1 }), {});
});
