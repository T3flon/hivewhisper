import test from 'node:test';
import assert from 'node:assert/strict';

// Minimaler Browser-Ersatz: location mit Hash-Verlauf, hashchange wird wie im Browser asynchron ausgelöst
const hoerer = [];
const verlauf = ['#/heute'];
let pos = 0;
function hashGeaendert() {
  setTimeout(() => hoerer.forEach((fn) => fn({ type: 'hashchange' })), 0);
}
globalThis.location = {
  get hash() { return verlauf[pos]; },
  set hash(wert) {
    const neu = `#${String(wert).replace(/^#/, '')}`;
    if (neu === verlauf[pos]) return;
    verlauf.splice(pos + 1);
    verlauf.push(neu);
    pos += 1;
    hashGeaendert();
  },
  replace(url) {
    const neu = String(url);
    if (neu === verlauf[pos]) return;
    verlauf[pos] = neu;
    hashGeaendert();
  },
};
globalThis.history = {
  back() { if (pos > 0) { pos -= 1; hashGeaendert(); } },
};
globalThis.window = { addEventListener: (typ, fn) => { if (typ === 'hashchange') hoerer.push(fn); } };

const { zustand, gehe, zurueck, hashBeobachten, setzeZeichner } = await import('../imker-app/js/kern.js');

const warte = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const gezeichnet = [];
setzeZeichner(() => gezeichnet.push(zustand.route));
hashBeobachten();

test('gehe() zeichnet genau einmal, auch nach dem hashchange', async () => {
  gezeichnet.length = 0;
  zustand.vorbelegung = { typ: 'durchsicht' };
  gehe('/erfassen/durchsicht/x');
  await warte();
  assert.deepEqual(gezeichnet, ['/erfassen/durchsicht/x']);
  assert.equal(location.hash, '#/erfassen/durchsicht/x');
});

test('Tab-Wechsel zeichnet genau einmal', async () => {
  gezeichnet.length = 0;
  gehe('/voelker');
  await warte();
  gehe('/aufgaben');
  await warte();
  assert.deepEqual(gezeichnet, ['/voelker', '/aufgaben']);
});

test('zurueck() zeichnet die vorige Route nach dem hashchange', async () => {
  gezeichnet.length = 0;
  zurueck();
  await warte();
  assert.equal(zustand.route, '/voelker');
  assert.deepEqual(gezeichnet, ['/voelker']);
  // Der Ersatz-Timer darf danach nicht noch einmal zeichnen
  await warte(400);
  assert.deepEqual(gezeichnet, ['/voelker']);
});

test('Browser-Zurück (fremder hashchange) zeichnet neu', async () => {
  gezeichnet.length = 0;
  history.back();
  await warte();
  assert.equal(zustand.route, '/erfassen/durchsicht/x');
  assert.deepEqual(gezeichnet, ['/erfassen/durchsicht/x']);
});

test('gehe() mit ersetzen zeichnet genau einmal', async () => {
  gezeichnet.length = 0;
  gehe('/bienenjahr/3', { ersetzen: true });
  await warte();
  assert.deepEqual(gezeichnet, ['/bienenjahr/3']);
});
