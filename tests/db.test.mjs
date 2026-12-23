// db.js läuft in Node ohne IndexedDB im Speichermodus.
import test from 'node:test';
import assert from 'node:assert/strict';

const warn = console.warn;
console.warn = () => {};
const db = await import('../imker-app/js/db.js');
await db.initDb();
console.warn = warn;

test('Speichermodus ohne IndexedDB', () => {
  assert.equal(db.istPersistent(), false);
});

test('Löschen behält den Inhalt im Grabstein, Wiederherstellen setzt sich durch', async () => {
  const v = await db.speichere('voelker', { nummer: '3', name: 'Lotte', standId: null });
  await db.loesche('voelker', v.id);
  assert.equal(db.hole('voelker', v.id), null);
  assert.ok(!db.alle('voelker').some((x) => x.id === v.id));
  const grab = db.rohdaten('voelker').find((x) => x.id === v.id);
  assert.equal(grab.geloescht, true);
  assert.equal(grab.nummer, '3');
  assert.equal(grab.name, 'Lotte');
  assert.ok(grab.geloeschtAm > 0);
  assert.ok(grab.geaendert > v.geaendert);

  const zurueck = await db.wiederherstellen('voelker', v.id);
  assert.ok(zurueck);
  const r = db.hole('voelker', v.id);
  assert.equal(r.nummer, '3');
  assert.equal(r.geloescht, undefined);
  assert.equal(r.geloeschtAm, undefined);
  assert.ok(r.geaendert > grab.geaendert);
  assert.equal(r.erstellt, v.erstellt);
  // Die Wiederherstellung steht zum Abgleich an
  assert.ok(db.offeneAenderungen().some((o) => o.id === v.id && o.datensatz.geaendert === r.geaendert));
});

test('Wiederherstellen ignoriert lebende Datensätze und leere Alt-Grabsteine', async () => {
  const v = await db.speichere('voelker', { nummer: '9' });
  assert.equal(await db.wiederherstellen('voelker', v.id), null);
  await db.uebernehme('voelker', { id: 'alt-grab', erstellt: 1, geaendert: 2, geloescht: true });
  assert.equal(await db.wiederherstellen('voelker', 'alt-grab'), null);
  assert.equal(db.hole('voelker', 'alt-grab'), null);
});

test('Abgleich-Vormerkung im Datensatz (_sync)', async () => {
  const r = await db.speichere('aufgaben', { titel: 'Vormerkung' });
  const offen = () => db.offeneAenderungen().some((o) => o.id === r.id);
  assert.ok(offen());
  await db.alsSynchronisiertMarkieren([{ sammlung: 'aufgaben', id: r.id, geaendert: r.geaendert }]);
  assert.ok(!offen());
  assert.equal(db.hole('aufgaben', r.id)._sync, r.geaendert);
  // Während des Sendens erneut geändert → bleibt offen
  const r2 = await db.speichere('aufgaben', { ...db.hole('aufgaben', r.id), titel: 'neu' });
  await db.alsSynchronisiertMarkieren([{ sammlung: 'aufgaben', id: r.id, geaendert: r.geaendert }]);
  assert.ok(offen());
  await db.alsSynchronisiertMarkieren([{ sammlung: 'aufgaben', id: r.id, geaendert: r2.geaendert }]);
  assert.ok(!offen());
  // Vom Pi empfangen: abgeglichen; importiert: offen
  await db.uebernehme('aufgaben', { id: 'vom-pi', titel: 'x', erstellt: 1, geaendert: 5 });
  await db.uebernehme('aufgaben', { id: 'import', titel: 'y', erstellt: 1, geaendert: 5, _sync: 5 }, { alsOffen: true });
  const ids = db.offeneAenderungen().map((o) => o.id);
  assert.ok(!ids.includes('vom-pi'));
  assert.ok(ids.includes('import'));
});

const ex = await import('../imker-app/js/export.js');
const bsp = await import('../imker-app/js/beispieldaten.js');
const { bestandsbuch } = await import('../imker-app/js/logik.js');

test('Alle Daten löschen behält Server-Verbindung und Geräte-Einstellungen', async () => {
  await db.metaSchreiben('sync', { url: 'https://pi.example', token: 't'.repeat(20), seq: 42 });
  await db.metaSchreiben('geraet', { theme: 'dunkel' });
  await db.speichere('voelker', { nummer: '1' });
  await db.allesLoeschen();
  assert.equal(db.alle('voelker').length, 0);
  assert.equal(db.rohdaten('voelker').length, 0);
  assert.equal(db.metaLesen('sync').url, 'https://pi.example');
  assert.equal(db.metaLesen('sync').token, 't'.repeat(20));
  assert.equal(db.metaLesen('sync').seq, 0);
  assert.equal(db.metaLesen('geraet').theme, 'dunkel');
  await db.allesLoeschen({ einstellungen: true });
  assert.equal(db.metaLesen('sync'), null);
  assert.equal(db.metaLesen('geraet'), null);
});

test('Sicherung prüfen: Zusammenfassung und klare Fehler', async () => {
  await db.allesLoeschen({ einstellungen: true });
  const v = await db.speichere('voelker', { nummer: '1' });
  await db.speichere('eintraege', { typ: 'notiz', volkId: v.id, datum: '2026-10-01', text: 'a' });
  await db.speichere('aufgaben', { titel: 'x' });
  const info = ex.sicherungPruefen(JSON.stringify(ex.sicherungErstellen()));
  assert.equal(info.voelker, 1);
  assert.equal(info.eintraege, 1);
  assert.equal(info.aufgaben, 1);
  assert.equal(info.staende, 0);
  assert.ok(info.erstellt);
  assert.throws(() => ex.sicherungPruefen('{"format":"anders","daten":{}}'), /keine Sicherung dieser App/);
  assert.throws(() => ex.sicherungPruefen('kein json'), /kein JSON/);
  assert.ok(!JSON.stringify(ex.sicherungErstellen()).includes('_sync'));
});

test('Sicherung wiederherstellen holt gelöschtes Volk zurück und behält die Server-Verbindung', async () => {
  await db.allesLoeschen({ einstellungen: true });
  await db.metaSchreiben('sync', { url: 'https://pi.example', token: 't'.repeat(20), seq: 42 });
  const v = await db.speichere('voelker', { nummer: '3' });
  for (let i = 1; i <= 3; i += 1) await db.speichere('eintraege', { typ: 'behandlung', art: 'arzneimittel', mittel: 'Formivar 60', volkId: v.id, datum: `2026-08-0${i}` });
  const sicherung = JSON.stringify(ex.sicherungErstellen());
  for (const e of db.alle('eintraege')) await db.loesche('eintraege', e.id);
  await db.loesche('voelker', v.id);
  const grab = db.rohdaten('voelker').find((x) => x.id === v.id);
  const spaeter = await db.speichere('aufgaben', { titel: 'nach der Sicherung' });

  // Zusammenführen kann gegen die neueren Grabsteine nichts ausrichten und meldet sie als lokal gelöscht …
  const z = await ex.sicherungEinspielen(sicherung, 'zusammenfuehren');
  assert.deepEqual([z.neu, z.aktualisiert, z.unveraendert, z.lokalGeloescht], [0, 0, 0, 4]);
  assert.equal(db.alle('voelker').length, 0);
  // … Wiederherstellen stempelt neu
  const w = await ex.sicherungEinspielen(sicherung, 'wiederherstellen');
  assert.equal(w.aktualisiert, 4);
  assert.equal(w.neu, 0);
  assert.equal(w.entfernt, 1);
  assert.ok(db.hole('voelker', v.id));
  assert.equal(db.alle('eintraege').length, 3);
  assert.ok(db.hole('voelker', v.id).geaendert > grab.geaendert);
  assert.equal(db.hole('aufgaben', spaeter.id), null);
  const offen = db.offeneAenderungen().map((o) => o.id);
  assert.ok(offen.includes(v.id) && offen.includes(spaeter.id));
  const s = db.metaLesen('sync');
  assert.equal(s.url, 'https://pi.example');
  assert.equal(s.token, 't'.repeat(20));
  assert.equal(s.seq, 0);
  // Gleich nochmal: alles bereits aktuell
  const n = await ex.sicherungEinspielen(sicherung, 'wiederherstellen');
  assert.deepEqual([n.neu, n.aktualisiert, n.unveraendert, n.entfernt], [0, 0, 4, 0]);
});

test('Beispieldaten entfernen hinterlässt keine Waisen', async () => {
  await db.allesLoeschen({ einstellungen: true });
  await bsp.beispieldatenLaden('2026-10-06');
  const v1 = db.alle('voelker').find((v) => v.nummer === '1');
  await db.speichere('eintraege', { typ: 'notiz', volkId: v1.id, datum: '2026-10-05', text: 'Eigene Notiz' });
  await db.speichere('eintraege', { typ: 'behandlung', art: 'arzneimittel', mittel: 'Oxybee', volkId: v1.id, datum: '2026-10-05' });
  // Beispiel-Eintrag, der im Formular bearbeitet wurde und dabei das Flag verloren hat
  const ds = db.alle('eintraege').find((e) => e.volkId === v1.id && e.typ === 'durchsicht');
  const { beispiel, ...ohneFlag } = ds;
  await db.speichere('eintraege', ohneFlag);
  assert.equal(bsp.beispielBetroffen(), 3);
  await bsp.beispieldatenEntfernen();
  const ids = new Set(db.alle('voelker').map((v) => v.id));
  assert.equal(db.alle('voelker').length, 0);
  assert.deepEqual(db.alle('eintraege').filter((e) => !ids.has(e.volkId)), []);
  assert.equal(db.alle('staende').length, 0);
  assert.equal(bsp.beispieldatenVorhanden(), false);
  assert.ok(!bestandsbuch(db.alle('eintraege'), db.alle('voelker'), db.alle('staende'), 2026).some((z) => z.volk === '–'));
});

// Folgearbeit 3: Beispiel-Stände mit Beispiel-Koordinaten, Wetter bleibt aus
test('Beispieldaten: Stände mit Beispiel-Koordinaten, Wetterabruf bleibt aus', async () => {
  const { koordinaten } = await import('../imker-app/js/wetter.js');
  await db.allesLoeschen({ einstellungen: true });
  await bsp.beispieldatenLaden('2026-10-06');
  const k = Object.fromEntries(db.alle('staende').map((s) => [s.name, koordinaten(s.lage)]));
  for (const [name, x] of Object.entries(k)) {
    assert.ok(x && x.lat > 51.7 && x.lat < 52.4 && x.lon > 6.9 && x.lon < 8.3, name);
  }
  // Obstwiese „Feldweg, 2 km“: wenige Kilometer vom Hausgarten
  const km = Math.hypot((k.Obstwiese.lat - k.Hausgarten.lat) * 111.2, (k.Obstwiese.lon - k.Hausgarten.lon) * 111.2 * Math.cos((k.Hausgarten.lat * Math.PI) / 180));
  assert.ok(km > 1 && km < 5, `${km} km`);
  assert.ok(!(db.metaLesen('geraet') || {}).wetter);
  await bsp.beispieldatenEntfernen();
});

test('Grabsteine nie abgeglichener Datensätze zählen nicht als offene Änderung', async () => {
  await db.allesLoeschen({ einstellungen: true });
  await bsp.beispieldatenLaden('2026-10-06');
  assert.ok(db.offeneAenderungen().length > 0);
  await bsp.beispieldatenEntfernen();
  // Ohne Pi angelegt und gelöscht: der Server kennt sie nicht, nichts zu senden
  assert.equal(db.offeneAenderungen().length, 0);
  // Rückgängig macht den Datensatz wieder zu einer offenen Änderung
  const grab = db.rohdaten('voelker').find((v) => v.geloescht);
  await db.wiederherstellen('voelker', grab.id);
  assert.deepEqual(db.offeneAenderungen().map((o) => o.id), [grab.id]);
  assert.equal(db.hole('voelker', grab.id)._lokal, undefined);
  // Mit Server-Verbindung bleibt jeder Grabstein offen, bis er gesendet ist
  await db.metaSchreiben('sync', { url: 'http://pi.local:8080', token: 't' });
  await db.loesche('voelker', grab.id);
  assert.deepEqual(db.offeneAenderungen().map((o) => o.id), [grab.id]);
  // Abgeglichene Datensätze bekommen auch ohne Pi einen sendepflichtigen Grabstein
  await db.allesLoeschen({ einstellungen: true });
  const r = await db.speichere('aufgaben', { titel: 'abgeglichen' });
  await db.alsSynchronisiertMarkieren([{ sammlung: 'aufgaben', id: r.id, geaendert: r.geaendert }]);
  await db.loesche('aufgaben', r.id);
  assert.deepEqual(db.offeneAenderungen().map((o) => o.id), [r.id]);
  await db.allesLoeschen({ einstellungen: true });
});

test('Beispieldaten entfernen: Sammelaufgaben an Beispielvölkern verschwinden, gemischte verlieren nur die Beispielvölker', async () => {
  await db.allesLoeschen({ einstellungen: true });
  await bsp.beispieldatenLaden('2026-10-06');
  const bv = db.alle('voelker').map((v) => v.id);
  const eigen = await db.speichere('voelker', { nummer: '9' });
  // ohne Flag (vor der Korrektur angelegt)
  const nurBeispiel = await db.speichere('aufgaben', { titel: 'Durchsicht fällig: alle', volkId: null, volkIds: bv, erledigt: false });
  const gemischt = await db.speichere('aufgaben', { titel: 'Varroa: 1, 9', volkId: null, volkIds: [bv[0], eigen.id], erledigt: false });
  await bsp.beispieldatenEntfernen();
  assert.equal(db.hole('aufgaben', nurBeispiel.id), null);
  assert.deepEqual([db.hole('aufgaben', gemischt.id).volkId, db.hole('aufgaben', gemischt.id).volkIds], [eigen.id, null]);
  assert.equal(bsp.beispieldatenVorhanden(), false);
  await db.allesLoeschen({ einstellungen: true });
});

test('Beispieldaten entfernen: Völker mit eigenen Einträgen behalten', async () => {
  await db.allesLoeschen({ einstellungen: true });
  await bsp.beispieldatenLaden('2026-10-06');
  const v1 = db.alle('voelker').find((v) => v.nummer === '1');
  const eigen = await db.speichere('eintraege', { typ: 'notiz', volkId: v1.id, datum: '2026-10-05', text: 'Eigene Notiz' });
  await bsp.beispieldatenEntfernen({ eigeneBehalten: true });
  assert.deepEqual(db.alle('voelker').map((v) => v.nummer), ['1']);
  assert.equal(db.hole('voelker', v1.id).beispiel, undefined);
  assert.deepEqual(db.alle('eintraege').map((e) => e.id), [eigen.id]);
  assert.equal(db.alle('staende').length, 1);
  assert.equal(db.alle('staende')[0].beispiel, undefined);
  assert.equal(bsp.beispieldatenVorhanden(), false);
});

test('Waisen erkennen, Bestandsbuch-Einträge gelöschter eigener Völker nicht', async () => {
  await db.allesLoeschen({ einstellungen: true });
  const v = await db.speichere('voelker', { nummer: '2' });
  await db.speichere('eintraege', { typ: 'behandlung', art: 'arzneimittel', mittel: 'Oxybee', volkId: v.id, datum: '2026-10-05' });
  await db.loesche('voelker', v.id);
  assert.equal(bsp.beispieldatenVorhanden(), false);
  await db.speichere('eintraege', { typ: 'notiz', volkId: 'gibt-es-nicht', datum: '2026-10-05', text: 'Waise' });
  assert.equal(bsp.beispieldatenVorhanden(), true);
  assert.equal(await bsp.beispieldatenEntfernen(), 1);
  assert.equal(db.alle('eintraege').length, 1);
});

// Wie „Trotzdem löschen“ in der Volk-Ansicht: Arzneimittel-Behandlungen bleiben, das Volk wird Grabstein
async function volkMitBehandlungLoeschen() {
  const v = await db.speichere('voelker', { nummer: '1', status: 'aktiv' });
  const b = await db.speichere('eintraege', { typ: 'behandlung', art: 'arzneimittel', mittel: 'Formivar 60', volkId: v.id, datum: '2026-08-10' });
  const n = await db.speichere('eintraege', { typ: 'notiz', volkId: v.id, datum: '2026-08-11', text: 'weg' });
  await db.loesche('eintraege', n.id);
  await db.loesche('voelker', v.id);
  return { v, b };
}
// Wie die Bestandsbuch-Ansicht in app.js
const bbVoelker = () => db.rohdaten('voelker').filter((v) => !v.geloescht || v.nummer !== undefined).map((v) => (v.geloescht ? { ...v, name: '', nummer: `${v.nummer} (gelöscht)` } : v));

test('Sicherung auf neuem Gerät: Behandlungen gelöschter Völker bleiben zugeordnet', async () => {
  await db.allesLoeschen({ einstellungen: true });
  const { v, b } = await volkMitBehandlungLoeschen();
  const sicherung = ex.sicherungErstellen();
  assert.equal(sicherung.daten.voelker.length, 1);
  assert.equal(sicherung.daten.voelker[0].geloescht, true);
  assert.equal(sicherung.daten.eintraege.length, 1);
  assert.equal(ex.sicherungPruefen(sicherung).voelker, 0);
  // Neues Gerät
  await db.allesLoeschen({ einstellungen: true });
  const e = await ex.sicherungEinspielen(JSON.stringify(sicherung), 'wiederherstellen');
  assert.deepEqual([e.neu, e.entfernt], [1, 0]);
  assert.equal(db.alle('voelker').length, 0);
  assert.equal(db.rohdaten('voelker')[0].id, v.id);
  assert.deepEqual(bestandsbuch(db.alle('eintraege'), bbVoelker(), db.alle('staende'), 2026).map((z) => z.volk), ['Volk 1 (gelöscht)']);
  assert.equal(bsp.beispieldatenVorhanden(), false);
  assert.equal(await bsp.beispieldatenEntfernen(), 0);
  assert.ok(db.hole('eintraege', b.id));
  // Zusammenführen ergänzt den Grabstein ebenso
  await db.allesLoeschen({ einstellungen: true });
  await ex.sicherungEinspielen(JSON.stringify(sicherung), 'zusammenfuehren');
  assert.equal(db.rohdaten('voelker')[0].geloescht, true);
});

test('Alte Sicherung ohne Grabstein: Behandlung ist keine Beispiel-Waise', async () => {
  await db.allesLoeschen({ einstellungen: true });
  const { b } = await volkMitBehandlungLoeschen();
  const sicherung = ex.sicherungErstellen();
  sicherung.daten.voelker = [];
  await db.allesLoeschen({ einstellungen: true });
  await ex.sicherungEinspielen(JSON.stringify(sicherung), 'wiederherstellen');
  assert.equal(bsp.beispieldatenVorhanden(), false);
  assert.equal(await bsp.beispieldatenEntfernen(), 0);
  assert.ok(db.hole('eintraege', b.id), 'aufbewahrungspflichtige Behandlung bleibt');
});

test('Zusammenführen nach Löschen meldet lokal Gelöschtes, Wiederherstellen holt es zurück', async () => {
  await db.allesLoeschen({ einstellungen: true });
  const v = await db.speichere('voelker', { nummer: '3' });
  await db.speichere('voelker', { nummer: '4' });
  const sicherung = JSON.stringify(ex.sicherungErstellen());
  await db.loesche('voelker', v.id);
  const z = await ex.sicherungEinspielen(sicherung, 'zusammenfuehren');
  assert.deepEqual([z.neu, z.aktualisiert, z.unveraendert, z.lokalGeloescht], [0, 0, 1, 1]);
  assert.equal(db.hole('voelker', v.id), null);
  const w = await ex.sicherungEinspielen(sicherung, 'wiederherstellen');
  assert.deepEqual([w.aktualisiert, w.unveraendert], [1, 1]);
  assert.ok(db.hole('voelker', v.id));
});

test('Wiederherstellen stempelt auch unveränderte Datensätze neu', async () => {
  await db.allesLoeschen({ einstellungen: true });
  const v = await db.speichere('voelker', { nummer: '5', name: 'Alt' });
  const sicherung = JSON.stringify(ex.sicherungErstellen());
  await db.alsSynchronisiertMarkieren([{ sammlung: 'voelker', id: v.id, geaendert: v.geaendert }]);
  assert.equal(db.offeneAenderungen().length, 0);
  const w = await ex.sicherungEinspielen(sicherung, 'wiederherstellen');
  assert.equal(w.unveraendert, 1);
  assert.ok(db.hole('voelker', v.id).geaendert > v.geaendert);
  assert.deepEqual(db.offeneAenderungen().map((o) => o.id), [v.id]);
});

// ---------------------------------------------------------------------------
// Mit nachgebildeter IndexedDB: Schreibfehler, Wiederholung, Migration, mehrere Tabs
// ---------------------------------------------------------------------------

const { fakeIndexedDB } = await import('./fake-idb.mjs');
const fake = fakeIndexedDB();
globalThis.indexedDB = fake;
if (globalThis.BroadcastChannel) {
  const Basis = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = class extends Basis { constructor(n) { super(n); if (this.unref) this.unref(); } };
}
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

// Alte Datenbank wie von App-Version 1.1: offene Änderungen als Liste in meta 'offen'
fake.dbs.set('imker-app', {
  keyPaths: new Map([['staende', 'id'], ['voelker', 'id'], ['eintraege', 'id'], ['aufgaben', 'id'], ['einstellungen', 'id'], ['meta', null]]),
  daten: new Map([
    ['staende', new Map()], ['eintraege', new Map()], ['aufgaben', new Map()], ['einstellungen', new Map()],
    ['voelker', new Map([['va', { id: 'va', nummer: 'A', erstellt: 1, geaendert: 1000 }], ['vb', { id: 'vb', nummer: 'B', erstellt: 1, geaendert: 2000 }]])],
    ['meta', new Map([['offen', ['voelker/vb']], ['sync', { url: 'https://pi.example', token: 't', seq: 5 }]])],
  ]),
});

const tab1 = await import('../imker-app/js/db.js?tab1');
await tab1.initDb();

test('Migration: offene Änderungen aus meta „offen“ bleiben offen', () => {
  assert.equal(tab1.istPersistent(), true);
  assert.deepEqual(tab1.offeneAenderungen().map((o) => o.id), ['vb']);
  assert.equal(tab1.metaLesen('offen'), null);
  assert.equal(tab1.metaLesen('sync').seq, 5);
  const gespeichert = fake.dbs.get('imker-app').daten;
  assert.equal(gespeichert.get('meta').has('offen'), false);
  assert.equal(gespeichert.get('voelker').get('va')._sync, 1000);
  assert.equal(gespeichert.get('voelker').get('vb')._sync, 0);
});

test('Schreibfehler: Fehler wird gemeldet, Cache bleibt unverändert', async () => {
  const vorher = tab1.alle('voelker').length;
  let gemeldet = 0;
  const weg = tab1.beobachten(() => { gemeldet += 1; });
  fake.putFehler = new DOMException('Speicher voll', 'QuotaExceededError');
  await assert.rejects(tab1.speichere('voelker', { nummer: '7' }), (err) => err.name === 'SpeicherFehler' && /Nicht gespeichert/.test(err.message));
  fake.putFehler = null;
  weg();
  assert.equal(tab1.alle('voelker').length, vorher);
  assert.equal(gemeldet, 0);
  assert.ok(!tab1.alle('voelker').some((v) => v.nummer === '7'));
});

test('Verbindung verloren: einmal neu verbinden und wiederholen', async () => {
  const verbindungen = fake.verbindungen;
  fake.transaktionsFehler = 1;
  const r = await tab1.speichere('voelker', { nummer: '8' });
  assert.equal(fake.verbindungen, verbindungen + 1);
  assert.equal(fake.dbs.get('imker-app').daten.get('voelker').get(r.id).nummer, '8');
  assert.ok(tab1.hole('voelker', r.id));
  // Zweimal hintereinander: aufgeben und melden
  fake.transaktionsFehler = 2;
  await assert.rejects(tab1.speichere('voelker', { nummer: '9' }), { name: 'SpeicherFehler' });
  assert.ok(!tab1.alle('voelker').some((v) => v.nummer === '9'));
  fake.transaktionsFehler = 0;
});

test('Gesendeter Stand wird im Datensatz gespeichert', async () => {
  const r = await tab1.speichere('voelker', { nummer: 'S' });
  await tab1.alsSynchronisiertMarkieren([{ sammlung: 'voelker', id: r.id, geaendert: r.geaendert }]);
  assert.equal(fake.dbs.get('imker-app').daten.get('voelker').get(r.id)._sync, r.geaendert);
  assert.ok(!tab1.offeneAenderungen().some((o) => o.id === r.id));
});

test('Zwei Tabs: beide Änderungen bleiben vorgemerkt, der andere Tab sieht sie ohne Neuladen', async () => {
  const tab2 = await import('../imker-app/js/db.js?tab2');
  await tab2.initDb();
  let extern = 0;
  tab2.beobachten(({ art }) => { if (art === 'extern') extern += 1; });
  const t1 = await tab1.speichere('voelker', { nummer: 'T1' });
  const t2 = await tab2.speichere('voelker', { nummer: 'T2' });
  await warte(150);
  assert.ok(tab2.hole('voelker', t1.id), 'Tab 2 sieht T1');
  assert.ok(tab1.hole('voelker', t2.id), 'Tab 1 sieht T2');
  assert.ok(extern > 0);
  const tab3 = await import('../imker-app/js/db.js?tab3');
  await tab3.initDb();
  const offen = tab3.offeneAenderungen().map((o) => o.datensatz.nummer);
  assert.ok(offen.includes('T1') && offen.includes('T2'));
});
