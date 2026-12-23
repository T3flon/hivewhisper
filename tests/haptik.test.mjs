// haptik.js: Vibration nur mit navigator.vibrate und nur, wenn die Geräte-Einstellung an ist.
import test from 'node:test';
import assert from 'node:assert/strict';

const warn = console.warn;
console.warn = () => {};
const db = await import('../imker-app/js/db.js');
await db.initDb();
console.warn = warn;
const { vibrieren, vibrationAn, vibrationVerfuegbar, MUSTER } = await import('../imker-app/js/haptik.js');

const aufrufe = [];
function navigatorSetzen(wert) {
  Object.defineProperty(globalThis, 'navigator', { value: wert, configurable: true, writable: true });
}
const mitVibration = () => navigatorSetzen({ vibrate: (m) => { aufrufe.push(m); return true; } });

test('ohne navigator.vibrate (iPhone, PC) passiert nichts', async () => {
  navigatorSetzen({});
  assert.equal(vibrationVerfuegbar(), false);
  assert.equal(vibrieren('kurz'), false);
});

test('Standard an: kurz, doppelt und lang erzeugen die passenden Muster', async () => {
  mitVibration();
  aufrufe.length = 0;
  assert.equal(vibrationAn(), true);
  assert.equal(vibrieren('kurz'), true);
  assert.equal(vibrieren('doppelt'), true);
  assert.equal(vibrieren('lang'), true);
  assert.deepEqual(aufrufe, [30, [30, 60, 30], 200]);
  assert.deepEqual(MUSTER.doppelt, [30, 60, 30]);
});

test('ältere Geräte-Einstellungen ohne Feld „vibration“ gelten als an', async () => {
  mitVibration();
  aufrufe.length = 0;
  await db.metaSchreiben('geraet', { theme: 'system', signalton: true });
  assert.equal(vibrieren(), true);
  assert.deepEqual(aufrufe, [30]);
});

test('Einstellung aus: kein Aufruf von navigator.vibrate', async () => {
  mitVibration();
  aufrufe.length = 0;
  await db.metaSchreiben('geraet', { theme: 'system', vibration: false });
  assert.equal(vibrationAn(), false);
  assert.equal(vibrieren('doppelt'), false);
  assert.equal(aufrufe.length, 0);
  await db.metaSchreiben('geraet', { theme: 'system', vibration: true });
  assert.equal(vibrieren('lang'), true);
  assert.deepEqual(aufrufe, [200]);
});

test('ein werfendes navigator.vibrate bricht nichts ab', async () => {
  navigatorSetzen({ vibrate: () => { throw new Error('blockiert'); } });
  assert.equal(vibrieren('kurz'), false);
});
