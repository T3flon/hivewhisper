// Gerät und Oberfläche: Mikrofon nur nach Tippen, Anfragen an /api/sprache, h() und Eingabefelder,
// Reparatur kaputter Zeitstempel in einer bestehenden IndexedDB.
import test from 'node:test';
import assert from 'node:assert/strict';

const { fakeIndexedDB } = await import('./fake-idb.mjs');
const fake = fakeIndexedDB();
globalThis.indexedDB = fake;
// Der Kanal zwischen Tabs soll den Testlauf nicht offen halten
if (globalThis.BroadcastChannel) {
  const Basis = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = class extends Basis { constructor(n) { super(n); if (this.unref) this.unref(); } };
}
fake.dbs.set('imker-app', {
  keyPaths: new Map([['staende', 'id'], ['voelker', 'id'], ['eintraege', 'id'], ['aufgaben', 'id'], ['einstellungen', 'id'], ['meta', null]]),
  daten: new Map([
    ['staende', new Map()], ['eintraege', new Map()], ['einstellungen', new Map()],
    ['aufgaben', new Map([['ok', { id: 'ok', titel: 'ok', erstellt: 1, geaendert: 1000, _sync: 1000 }]])],
    ['voelker', new Map([
      ['riesig', { id: 'riesig', nummer: '1', erstellt: 1, geaendert: 1e19, _sync: 1e19 }],
      ['unendlich', { id: 'unendlich', nummer: '2', erstellt: 1, geaendert: Infinity, _sync: 0 }],
      ['nan', { id: 'nan', nummer: '3', erstellt: 1, geaendert: Number.NaN }],
    ])],
    ['meta', new Map([['schema', 2], ['sync', { url: 'https://pi.example', token: 't'.repeat(24), seq: 5 }]])],
  ]),
});

const db = await import('../imker-app/js/db.js');
await db.initDb();
const sprache = await import('../imker-app/js/sprache.js');

test('Zeitstempel, mit denen sich nicht rechnen lässt, werden beim Start neu gestempelt und vorgemerkt', () => {
  assert.equal(db.istPersistent(), true);
  const offen = db.offeneAenderungen().map((o) => o.id).sort();
  assert.deepEqual(offen, ['nan', 'riesig', 'unendlich']);
  for (const id of offen) {
    const r = fake.dbs.get('imker-app').daten.get('voelker').get(id);
    assert.ok(Number.isSafeInteger(r.geaendert) && r.geaendert <= Date.now(), id);
    assert.equal(r._sync, 0);
  }
  assert.equal(db.hole('aufgaben', 'ok').geaendert, 1000, 'gültige bleiben unverändert');
});

test('Mikrofon: Ohne Tippen auf der Seite startet keine Aufnahme', () => {
  const navi = (wert) => Object.defineProperty(globalThis, 'navigator', { value: wert, configurable: true, writable: true });
  const vorher = globalThis.navigator;
  try {
    navi({ userActivation: { hasBeenActive: false }, onLine: true });
    assert.equal(sprache.zuhoerenErlaubt(), false);
    const meldungen = [];
    let ende = 0;
    const h = sprache.zuhoeren({ onFehler: (m, code) => meldungen.push(code), onEnde: () => { ende += 1; } });
    assert.deepEqual(meldungen, ['antippen']);
    assert.equal(ende, 1);
    assert.equal(typeof h.stopp, 'function');
    // Nach einem Tippen geht es weiter (hier ohne Erkennung im Test: Hinweis statt „antippen“)
    navi({ userActivation: { hasBeenActive: true }, onLine: true });
    assert.equal(sprache.zuhoerenErlaubt(), true);
    const danach = [];
    sprache.zuhoeren({ onFehler: (m, code) => danach.push(code || m) });
    assert.notDeepEqual(danach, ['antippen']);
    // Ohne userActivation (ältere Browser) zählt das eigene Merkmal: noch nicht getippt
    navi({ onLine: true });
    assert.equal(sprache.zuhoerenErlaubt(), false);
  } finally {
    navi(vorher);
  }
});

test('Spracherkennung auf dem Server: geprüfte Adresse, keine Weiterleitung, Zeitlimit', async () => {
  const anfragen = [];
  globalThis.fetch = async (url, opts) => { anfragen.push({ url, opts }); return { ok: true, status: 200, json: async () => ({ ok: true, text: ' Volk drei ' }) }; };
  assert.equal(await sprache.anPiSenden(new Blob(['x'], { type: 'audio/webm' })), 'Volk drei');
  assert.equal(anfragen[0].url, 'https://pi.example/api/sprache');
  assert.equal(anfragen[0].opts.redirect, 'error');
  assert.ok(anfragen[0].opts.signal);
  // Zeitüberschreitung: verständliche Meldung
  globalThis.fetch = (url, opts) => new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(new DOMException('abgebrochen', 'AbortError'))));
  await assert.rejects(sprache.anPiSenden(new Blob(['x']), 20), /Zeitüberschreitung/);
  // Ungültige gespeicherte Adresse: keine Anfrage
  await db.metaSchreiben('sync', { url: 'javascript:alert(1)', token: 't'.repeat(24) });
  anfragen.length = 0;
  globalThis.fetch = async (url) => { anfragen.push(url); return { ok: true, json: async () => ({}) }; };
  await assert.rejects(sprache.anPiSenden(new Blob(['x'])), /nicht eingerichtet/);
  assert.equal(anfragen.length, 0);
});

test('Auto nimmt Whisper auf dem Server, wenn er bereit ist', async () => {
  await db.metaSchreiben('sync', { url: 'https://pi.example', token: 't'.repeat(24), seq: 5 });
  const navi = (wert) => Object.defineProperty(globalThis, 'navigator', { value: wert, configurable: true, writable: true });
  const vorher = globalThis.navigator;
  globalThis.MediaRecorder = class {};
  try {
    navi({ onLine: true, mediaDevices: { getUserMedia: async () => ({}) } });
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, angemeldet: true, sprache: true }) });
    assert.equal(await sprache.piSpracheAbfragen({ erzwingen: true }), true);
    assert.equal(sprache.erkennungsquelle('auto'), 'server');
    // Pi meldet keine Spracherkennung oder ist offline: wieder der Browser (hier: keiner) bzw. der Server als letzter Ausweg
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, angemeldet: true, sprache: false }) });
    assert.equal(await sprache.piSpracheAbfragen({ erzwingen: true }), false);
    navi({ onLine: false, mediaDevices: { getUserMedia: async () => ({}) } });
    sprache.piSpracheMerken(true);
    assert.equal(sprache.erkennungsquelle('auto'), 'server', 'ohne Browser-Erkennung bleibt nur der Server');
  } finally {
    navi(vorher);
    delete globalThis.MediaRecorder;
  }
});

// Minimales DOM für h() und eingabe()
class Knoten {}
class Element extends Knoten {
  constructor(tag) { super(); this.tagName = tag; this.attribute = new Map(); this.kinder = []; this.ereignisse = {}; this.style = { setProperty() {} }; this.dataset = {}; this.className = ''; this._wert = ''; }
  setAttribute(k, v) { this.attribute.set(k, String(v)); }
  getAttribute(k) { return this.attribute.has(k) ? this.attribute.get(k) : null; }
  addEventListener(art, fn) { (this.ereignisse[art] ||= []).push(fn); }
  append(...k) { this.kinder.push(...k); }
  get value() { return this._wert; }
  set value(v) { this._wert = String(v); }
}
class Text extends Knoten { constructor(t) { super(); this.text = t; } }

test('h(): Ereignisse nur als Funktion, Text bei on*-Schlüsseln wird ignoriert', async () => {
  globalThis.Node = Knoten;
  globalThis.document = { createElement: (t) => new Element(t), createTextNode: (t) => new Text(t) };
  const { h, eingabe } = await import('../imker-app/js/ui.js');
  const fn = () => {};
  const a = h('button', { onclick: fn, ONMOUSEOVER: 'alert(1)', onfocus: 'alert(2)', onerror: 'x', title: 'ok' });
  assert.deepEqual(Object.keys(a.ereignisse), ['click']);
  assert.equal(a.getAttribute('onmouseover'), null);
  assert.equal(a.getAttribute('ONMOUSEOVER'), null);
  assert.equal(a.getAttribute('onfocus'), null);
  assert.equal(a.getAttribute('onerror'), null);
  assert.equal(a.getAttribute('title'), 'ok');
  // Der Zugangsschlüssel steht als Eigenschaft im Feld, nicht als Attribut im DOM
  const token = eingabe('syncToken', 'geheim-0123456789', { type: 'password', autocomplete: 'off' });
  assert.equal(token.value, 'geheim-0123456789');
  assert.equal(token.getAttribute('value'), null);
  assert.equal(token.getAttribute('type'), 'password');
  assert.equal(eingabe('leer', null).value, '');
});
