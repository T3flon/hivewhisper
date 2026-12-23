// sync.js gegen einen nachgebildeten Server (fetch-Double), db.js im Speichermodus.
import test from 'node:test';
import assert from 'node:assert/strict';

const warn = console.warn;
console.warn = () => {};
const db = await import('../imker-app/js/db.js');
await db.initDb();
console.warn = warn;
const sync = await import('../imker-app/js/sync.js');

// Kleiner Server wie pi-server/server.py: neuester Stand gewinnt, seq zählt hoch
function piServer() {
  const pi = { daten: new Map(), kennung: 'k1', status: 200 };
  pi.maxSeq = () => Math.max(0, ...[...pi.daten.values()].map((d) => d.seq));
  pi.fetch = async (url, opts = {}) => {
    if (pi.status !== 200) return { ok: false, status: pi.status, json: async () => ({}) };
    if (url.endsWith('/api/status')) return { ok: true, status: 200, json: async () => ({ angemeldet: true, name: 'Test-Pi', version: '1', datensaetze: pi.daten.size, kennung: pi.kennung }) };
    const body = JSON.parse(opts.body);
    let seq = pi.maxSeq();
    let uebernommen = 0;
    for (const { sammlung, datensatz } of body.aenderungen) {
      const k = `${sammlung}/${datensatz.id}`;
      const alt = pi.daten.get(k);
      if (alt && alt.datensatz.geaendert >= datensatz.geaendert) continue;
      seq += 1;
      uebernommen += 1;
      pi.daten.set(k, { sammlung, datensatz, seq });
    }
    const aenderungen = [...pi.daten.values()].filter((d) => d.seq > body.seit).sort((a, b) => a.seq - b.seq).map(({ sammlung, datensatz }) => ({ sammlung, datensatz }));
    return { ok: true, status: 200, json: async () => ({ aenderungen, uebernommen, seq: pi.maxSeq(), mehr: false, ...(pi.kennung ? { kennung: pi.kennung } : {}) }) };
  };
  return pi;
}

test('Adresse prüfen', () => {
  assert.equal(sync.adressePruefen('imker-pi.local').ok, false);
  assert.match(sync.adressePruefen('imker-pi.local').text, /Adresse muss mit https:\/\/ beginnen/);
  assert.match(sync.adressePruefen('imker-pi.local').text, /https:\/\/imker-pi\.local/);
  assert.equal(sync.adressePruefen('http://imker-pi.example').ok, false);
  assert.equal(sync.adressePruefen('').ok, false);
  assert.deepEqual(sync.adressePruefen(' https://pi.tail.ts.net/ '), { ok: true, url: 'https://pi.tail.ts.net', text: '' });
  assert.equal(sync.adressePruefen('https://pi.tail.ts.net/imker/').url, 'https://pi.tail.ts.net/imker');
  assert.equal(sync.adressePruefen('http://localhost:8080').ok, true);
  assert.equal(sync.adressePruefen('http://127.0.0.1:8080').ok, true);
});

test('Ungültige Adresse wird nicht gespeichert und nicht abgeglichen', async () => {
  let anfragen = 0;
  globalThis.fetch = async () => { anfragen += 1; throw new Error('nicht erwartet'); };
  const r = await sync.syncEinstellungenSpeichern({ url: 'imker-pi.local', token: 't'.repeat(20) });
  assert.equal(r.ok, false);
  assert.equal(sync.syncEinstellungen().url, '');
  assert.equal((await sync.verbindungTesten('imker-pi.local', 'x')).ok, false);
  // Bereits gespeicherte alte, ungültige Adresse: kein Netzwerkzugriff, kein Fehlerzustand
  await db.metaSchreiben('sync', { url: 'imker-pi.local', token: 't'.repeat(20) });
  const s = await sync.synchronisieren();
  assert.equal(s.ok, false);
  assert.match(s.text, /https:\/\//);
  assert.equal(sync.syncEinstellungen().fehler, null);
  assert.equal(anfragen, 0);
  await db.metaSchreiben('sync', null);
});

test('Verständliche Fehlertexte', async () => {
  const pi = piServer();
  globalThis.fetch = pi.fetch;
  for (const [status, text] of [[404, /kein Imker-Server/], [501, /kein Imker-Server/], [405, /kein Imker-Server/], [401, /Zugangsschlüssel falsch/], [403, /Zugangsschlüssel falsch/]]) {
    pi.status = status;
    assert.match((await sync.verbindungTesten('https://pi.example', 'x')).text, text);
  }
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  assert.match((await sync.verbindungTesten('https://pi.example', 'x')).text, /Server nicht erreichbar \(Tailscale an\?\)/);
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('kein JSON'); } });
  assert.match((await sync.verbindungTesten('https://pi.example', 'x')).text, /kein Imker-Server/);
});

test('Zurückgesetzter Server (kleinere seq) → vollständiger Abgleich', async () => {
  const pi = piServer();
  pi.kennung = null; // alter Server ohne Kennung
  globalThis.fetch = pi.fetch;
  await sync.syncEinstellungenSpeichern({ url: 'https://pi.example', token: 't'.repeat(20), auto: false });
  const a = await db.speichere('voelker', { nummer: 'B1' });
  await db.speichere('voelker', { nummer: 'B2' });
  assert.equal((await sync.synchronisieren()).ok, true);
  assert.equal(sync.syncEinstellungen().seq, 2);
  assert.equal(db.offeneAenderungen().length, 0);
  // Weitere Änderungen, dann wird der Server auf einen Stand vor allem zurückgesetzt
  await db.speichere('voelker', { ...db.hole('voelker', a.id), name: 'x' });
  await db.speichere('voelker', { nummer: 'B3' });
  assert.equal((await sync.synchronisieren()).ok, true);
  assert.equal(sync.syncEinstellungen().seq, 4);
  pi.daten.clear();
  pi.daten.set('voelker/neu', { sammlung: 'voelker', datensatz: { id: 'neu', nummer: 'NEU', erstellt: 1, geaendert: 1 }, seq: 1 });
  const r = await sync.synchronisieren();
  assert.equal(r.ok, true);
  assert.ok(db.hole('voelker', 'neu'), 'Gerät erhält NEU');
  assert.deepEqual([...pi.daten.values()].map((d) => d.datensatz.nummer).sort(), ['B1', 'B2', 'B3', 'NEU']);
  assert.equal(sync.syncEinstellungen().seq, pi.maxSeq());
});

test('Neue Server-Kennung → vollständiger Abgleich', async () => {
  const pi = piServer();
  globalThis.fetch = pi.fetch;
  await sync.syncEinstellungenSpeichern({ url: 'https://pi2.example', token: 't'.repeat(20), auto: false });
  assert.equal((await sync.synchronisieren()).ok, true);
  assert.equal(sync.syncEinstellungen().kennung, 'k1');
  const anzahl = db.alle('voelker').length;
  assert.equal(pi.daten.size, anzahl);
  // Wiederherstellung auf dem Server: neue Kennung, leerer Bestand, seq gleich hoch wie vorher bekannt
  pi.daten.clear();
  pi.kennung = 'k2';
  for (let i = 1; i <= sync.syncEinstellungen().seq; i += 1) pi.daten.set(`aufgaben/a${i}`, { sammlung: 'aufgaben', datensatz: { id: `a${i}`, titel: `A${i}`, erstellt: 1, geaendert: 1 }, seq: i });
  assert.equal((await sync.synchronisieren()).ok, true);
  assert.equal(sync.syncEinstellungen().kennung, 'k2');
  assert.equal([...pi.daten.values()].filter((d) => d.sammlung === 'voelker').length, anzahl);
  assert.equal(db.alle('aufgaben').length, sync.syncEinstellungen().seq - anzahl);
});

test('Zurückgesetzter Server, Gerät schickt viele offene Änderungen mit → trotzdem erkannt', async () => {
  const pi = piServer();
  pi.kennung = null;
  globalThis.fetch = pi.fetch;
  await sync.syncEinstellungenSpeichern({ url: 'https://pi3.example', token: 't'.repeat(20), auto: false });
  await db.allesLoeschen();
  await db.speichere('voelker', { nummer: 'B1' });
  await db.speichere('voelker', { nummer: 'B2' });
  await db.speichere('voelker', { nummer: 'B3' });
  assert.equal((await sync.synchronisieren()).ok, true);
  assert.equal(sync.syncEinstellungen().seq, 3);
  // Server auf einen Stand mit nur NEU zurückgesetzt; das Gerät hat offline 5 Notizen erfasst
  pi.daten.clear();
  pi.daten.set('voelker/neu2', { sammlung: 'voelker', datensatz: { id: 'neu2', nummer: 'NEU', erstellt: 1, geaendert: 1 }, seq: 1 });
  for (let i = 0; i < 5; i += 1) await db.speichere('eintraege', { typ: 'notiz', volkId: 'x', datum: '2026-10-07', text: `off${i}` });
  const r = await sync.synchronisieren();
  assert.equal(r.ok, true);
  assert.ok(db.hole('voelker', 'neu2'), 'Gerät erhält NEU');
  assert.deepEqual([...pi.daten.values()].filter((d) => d.sammlung === 'voelker').map((d) => d.datensatz.nummer).sort(), ['B1', 'B2', 'B3', 'NEU']);
  assert.equal([...pi.daten.values()].filter((d) => d.sammlung === 'eintraege').length, 5);
  assert.equal(db.offeneAenderungen().length, 0);
  assert.equal(sync.syncEinstellungen().seq, pi.maxSeq());
  // Ohne Reset: offene Änderungen allein lösen keinen vollständigen Abgleich aus
  let gesendet = 0;
  const f = pi.fetch;
  globalThis.fetch = async (url, opts) => { gesendet += JSON.parse(opts.body).aenderungen.length; return f(url, opts); };
  await db.speichere('voelker', { nummer: 'B4' });
  assert.equal((await sync.synchronisieren()).gesendet, 1);
  assert.equal(gesendet, 1);
});
