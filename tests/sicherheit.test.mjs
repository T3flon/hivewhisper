// Datensätze von außen (Sicherung, Abgleich): Typprüfung, Zeitstempel, Antworten des Servers. db.js im Speichermodus.
import test from 'node:test';
import assert from 'node:assert/strict';

const warn = console.warn;
console.warn = () => {};
const db = await import('../imker-app/js/db.js');
await db.initDb();
const ex = await import('../imker-app/js/export.js');
const sync = await import('../imker-app/js/sync.js');
const { beispieldatenLaden } = await import('../imker-app/js/beispieldaten.js');
const kern = await import('../imker-app/js/kern.js');
const { kartenLink } = await import('../imker-app/js/wetter.js');

const TAG = 864e5;
const sicherung = (daten) => JSON.stringify({ format: ex.FORMAT, version: 1, daten });

test('Alles, was die App selbst speichert, besteht die Prüfung', async () => {
  await db.allesLoeschen({ einstellungen: true });
  await beispieldatenLaden('2026-10-25');
  const [v1, v2] = db.alle('voelker');
  const stand = db.alle('staende')[0];
  await db.speichere('voelker', { ...v1, koeniginnen: [{ jahr: 2024, bis: '2026-05-01', grund: 'verloren' }], ableger: { art: 'ableger', brutwaben: 2 }, statusDatum: '' });
  await db.speichere('staende', { ...stand, reihenfolge: [v1.id, v2.id] });
  await db.speichere('eintraege', { typ: 'wanderung', volkId: v1.id, datum: '2026-10-20', vonStandId: stand.id, nachStandId: null, anlass: '', gesundheitszeugnisBis: '2026-12-01' });
  await db.speichere('eintraege', { typ: 'behandlung', volkId: v1.id, datum: '2026-10-21', art: 'arzneimittel', mittel: 'Oxalsäure', menge: null, wartezeit: 0, bis: '' });
  await db.speichere('aufgaben', { titel: 'Sammel', faellig: null, volkIds: [v1.id, v2.id], volkId: null, erledigt: false, erledigtAm: null });
  await db.speichere('einstellungen', { id: 'betrieb', imkerName: 'Test', veterinaeramt: 'Amt 05551 18-0', einfuetterungZiel: 15, tskGemeldet: '2026' });
  await db.speichere('einstellungen', { id: 'zurueckgestellt|varroa|x', bis: '2026-11-01', stufe: 'hinweis' });
  await db.loesche('aufgaben', db.alle('aufgaben')[0].id);
  for (const s of db.SAMMLUNGEN) for (const r of db.rohdaten(s)) assert.equal(db.datensatzPruefen(s, r), null, `${s}/${r.id}`);
  const info = ex.sicherungPruefen(JSON.stringify(ex.sicherungErstellen()));
  assert.equal(info.ungueltig, 0);
  assert.equal(info.voelker, db.alle('voelker').length);
});

test('Falsche Typen: ungültige Datensätze werden übersprungen und gezählt, gültige eingespielt', async () => {
  await db.allesLoeschen({ einstellungen: true });
  const j = Date.now();
  const text = sicherung({
    staende: [{ id: 's1', geaendert: j, name: { a: 1 }, lage: 12345 }, { id: 's-ok', geaendert: j, name: 'Wiese', lage: '51.9, 7.6' }],
    voelker: [{ id: 't1', geaendert: j, nummer: { x: 1 } }, { id: 't2', geaendert: j, nummer: '2', koenigin: 'kaputt' },
      { id: 't3', geaendert: j, nummer: 'x'.repeat(200) }, { id: 't-ok', geaendert: j, nummer: 7, status: 'aktiv', koenigin: { jahr: 2025 } }],
    eintraege: [{ id: 'e1', geaendert: j, typ: 'durchsicht', volkId: 't-ok', datum: 20260101 }, { id: 'e2', geaendert: j, typ: 'durchsicht', datum: '2026-10-20', massnahmen: 'kein-array' },
      { id: 'e3', geaendert: j, typ: 'behandlung', datum: null }, { id: 'e4', geaendert: j, typ: 'varroa', datum: '2026-10-20', milben: 'viele' },
      { id: 'e5', geaendert: j, typ: 'durchsicht', datum: '2026-10-20', krankheit: [{ a: 1 }] }, { id: 'e6', geaendert: j, typ: 'ernte', datum: '2026-10-20', menge: 1e400 },
      { id: 'e-ok', geaendert: j, typ: 'varroa', volkId: 't-ok', datum: '2026-10-20', milben: 5, tage: 3, massnahmen: [] }],
    aufgaben: [{ id: 'a1', geaendert: j, titel: { t: 1 } }, { id: 'a2', geaendert: j, titel: 'x', faellig: 5 }, null, 'text', [1], { geaendert: j, titel: 'ohne Id' },
      { id: 'a-ok', geaendert: j, titel: 'Gut', faellig: '2026-10-30', erledigt: false }],
    einstellungen: [{ id: 'betrieb', geaendert: j, veterinaeramt: { tel: 1 } }],
  }).replace('"menge":null', '"menge":1e400');
  const info = ex.sicherungPruefen(text);
  assert.equal(info.ungueltig, 17);
  assert.deepEqual([info.voelker, info.eintraege, info.aufgaben, info.staende], [1, 1, 1, 1]);
  const e = await ex.sicherungEinspielen(text, 'zusammenfuehren');
  assert.equal(e.ungueltig, 17);
  assert.equal(e.neu, 4);
  for (const [s, id] of [['staende', 's1'], ['voelker', 't1'], ['voelker', 't2'], ['voelker', 't3'], ['eintraege', 'e1'], ['eintraege', 'e2'], ['eintraege', 'e3'], ['eintraege', 'e6'], ['aufgaben', 'a1'], ['einstellungen', 'betrieb']]) {
    assert.equal(db.rohdaten(s).some((r) => r.id === id), false, `${s}/${id} darf nicht übernommen werden`);
  }
  for (const [s, id] of [['staende', 's-ok'], ['voelker', 't-ok'], ['eintraege', 'e-ok'], ['aufgaben', 'a-ok']]) assert.ok(db.hole(s, id), `${s}/${id}`);
});

test('Wiederherstellen: ein ungültiger Datensatz in der Sicherung löscht die lokale Fassung nicht', async () => {
  await db.allesLoeschen({ einstellungen: true });
  const v = await db.speichere('voelker', { nummer: '1', name: 'Frieda' });
  const w = await db.speichere('voelker', { nummer: '2' });
  const e = await ex.sicherungEinspielen(sicherung({ voelker: [{ ...v, koenigin: 'kaputt' }] }), 'wiederherstellen');
  assert.equal(e.ungueltig, 1);
  assert.equal(db.hole('voelker', v.id).name, 'Frieda');
  assert.equal(db.hole('voelker', w.id), null, 'nicht in der Sicherung → entfernt');
});

test('Zeitstempel aus einer Sicherung: unplausible Werte werden durch jetzt ersetzt, danach zählt +1 wieder', async () => {
  await db.allesLoeschen({ einstellungen: true });
  const zukunft = Date.now() + 2 * TAG;
  const text = `{"format":"${ex.FORMAT}","version":1,"daten":{"aufgaben":[{"id":"z1","titel":"a","geaendert":1e19},`
    + '{"id":"z2","titel":"b","geaendert":9007199254740993},{"id":"z3","titel":"c","geaendert":1e999},{"id":"z4","titel":"d","geaendert":-5},'
    + `{"id":"z5","titel":"e","geaendert":"123"},{"id":"z6","titel":"f","geaendert":${zukunft}},{"id":"z7","titel":"g","geaendert":12.5},{"id":"z8","titel":"h"}]}}`;
  const vorher = Date.now();
  const e = await ex.sicherungEinspielen(text, 'zusammenfuehren');
  assert.equal(e.neu, 8);
  for (const r of db.alle('aufgaben')) {
    assert.ok(Number.isSafeInteger(r.geaendert) && r.geaendert >= vorher && r.geaendert <= Date.now(), `${r.id}: ${r.geaendert}`);
  }
  const z2 = db.hole('aufgaben', 'z2');
  const neu = await db.speichere('aufgaben', { ...z2, titel: 'geändert' });
  assert.ok(neu.geaendert > z2.geaendert);
  assert.ok(db.offeneAenderungen().some((o) => o.id === 'z2' && o.datensatz.geaendert === neu.geaendert));
});

test('Lokal kaputte Zeitstempel: Speichern rechnet wieder', async () => {
  await db.uebernehme('voelker', { id: 'nan', nummer: '9', geaendert: 5 });
  const r = db.rohdaten('voelker').find((x) => x.id === 'nan');
  r.geaendert = Number.NaN; // wie aus einer alten IndexedDB
  const neu = await db.speichere('voelker', { ...r, name: 'x' });
  assert.ok(Number.isSafeInteger(neu.geaendert));
});

// Pi-Double: liefert vorgegebene Antworten auf /api/sync
function antworten(liste, { kopf = {} } = {}) {
  const anfragen = [];
  const fetch = async (url, opts = {}) => {
    anfragen.push({ url, opts, body: opts.body ? JSON.parse(opts.body) : null });
    const a = liste[Math.min(anfragen.length - 1, liste.length - 1)];
    return { ok: true, status: 200, headers: { get: (k) => kopf[k.toLowerCase()] ?? null }, json: async () => (typeof a === 'function' ? a() : structuredClone(a)) };
  };
  return { fetch, anfragen };
}

async function verbinden() {
  await db.allesLoeschen({ einstellungen: true });
  await db.metaSchreiben('sync', { url: 'https://pi.example', token: 't'.repeat(24), seq: 0 });
}

test('Abgleich: ungültige Datensätze und Zeitstempel vom Server werden nicht übernommen und gemeldet', async () => {
  await verbinden();
  const j = Date.now();
  const pi = antworten([{ ok: true, uebernommen: 0, seq: 9, mehr: false, kennung: 'k', aenderungen: [
    { sammlung: 'voelker', datensatz: { id: 'gut', nummer: '1', geaendert: j } },
    { sammlung: 'voelker', datensatz: { id: 'riesig', nummer: '2', geaendert: 1e19 } },
    { sammlung: 'voelker', datensatz: { id: 'unsicher', nummer: '3', geaendert: 2 ** 53 } },
    { sammlung: 'voelker', datensatz: { id: 'zukunft', nummer: '4', geaendert: j + 2 * TAG } },
    { sammlung: 'voelker', datensatz: { id: 'text', nummer: '5', geaendert: String(j) } },
    { sammlung: 'eintraege', datensatz: { id: 'datum', typ: 'notiz', datum: 20260101, geaendert: j } },
    { sammlung: 'voelker', datensatz: null },
    null,
    { sammlung: 'meta', datensatz: { id: 'sync', geaendert: j, token: 'boese' } },
  ] }]);
  globalThis.fetch = pi.fetch;
  const r = await sync.synchronisieren();
  assert.equal(r.ok, true, r.text);
  assert.equal(r.empfangen, 1);
  assert.equal(r.uebersprungen, 6);
  assert.match(r.text, /6 Datensätze vom Server waren ungültig/);
  assert.ok(db.hole('voelker', 'gut'));
  for (const id of ['riesig', 'unsicher', 'zukunft', 'text']) assert.equal(db.hole('voelker', id), null, id);
  assert.equal(db.hole('eintraege', 'datum'), null);
  assert.equal(sync.syncEinstellungen().seq, 9);
  assert.equal(sync.syncEinstellungen().token, 't'.repeat(24));
  assert.match(sync.syncEinstellungen().hinweis, /ungültig/);
  // Der Hinweis bleibt bei stillen Abgleichen stehen und verschwindet erst nach einem von Hand gestarteten ohne Befund
  globalThis.fetch = antworten([{ ok: true, uebernommen: 0, seq: 9, mehr: false, kennung: 'k', aenderungen: [] }]).fetch;
  await sync.synchronisieren({ still: true });
  assert.match(sync.syncEinstellungen().hinweis, /ungültig/);
  await sync.synchronisieren();
  assert.equal(sync.syncEinstellungen().hinweis, null);
});

test('Abgleich: Geht die Uhr des Geräts nach, zählt die Uhr des Servers (Date-Kopf) – mit Hinweis', async () => {
  await verbinden();
  const piUhr = Date.now() + 3 * TAG;
  const pi = antworten([{ ok: true, uebernommen: 0, seq: 1, mehr: false, kennung: 'k', aenderungen: [
    { sammlung: 'aufgaben', datensatz: { id: 'vom-handy', titel: 'x', geaendert: piUhr - 1000 } },
  ] }], { kopf: { date: new Date(piUhr).toUTCString() } });
  globalThis.fetch = pi.fetch;
  const r = await sync.synchronisieren();
  assert.equal(r.ok, true);
  assert.equal(r.empfangen, 1);
  assert.match(r.text, /Uhr dieses Geräts weicht/);
  // Ohne Date-Kopf (App von anderer Adresse) gilt die eigene Uhr
  await verbinden();
  globalThis.fetch = antworten([{ ok: true, uebernommen: 0, seq: 1, mehr: false, kennung: 'k', aenderungen: [
    { sammlung: 'aufgaben', datensatz: { id: 'vom-handy', titel: 'x', geaendert: piUhr - 1000 } },
  ] }]).fetch;
  const r2 = await sync.synchronisieren();
  assert.equal(r2.empfangen, 0);
  assert.equal(r2.uebersprungen, 1);
});

test('Abgleich: ungültige seq oder Antwort wird nicht gespeichert', async () => {
  for (const kaputt of [{ seq: 'abc' }, { seq: -1 }, { seq: 1.5 }, { seq: 2 ** 60 }, { seq: null }, { seq: 3, aenderungen: {} }, { seq: 3, kennung: { x: 1 } }, { seq: 3, uebernommen: 'viel' }, [], 'text']) {
    await verbinden();
    const pi = antworten([typeof kaputt === 'object' && !Array.isArray(kaputt) ? { ok: true, mehr: false, aenderungen: [], ...kaputt } : kaputt]);
    globalThis.fetch = pi.fetch;
    const r = await sync.synchronisieren();
    assert.equal(r.ok, false, JSON.stringify(kaputt));
    assert.match(r.text, /ungültige Antwort/);
    assert.equal(sync.syncEinstellungen().seq, 0);
  }
});

test('Abgleich: Seiten müssen vorankommen (keine Endlosschleife)', async () => {
  await verbinden();
  const pi = antworten([
    { ok: true, uebernommen: 0, seq: 3, mehr: true, kennung: 'k', aenderungen: [{ sammlung: 'aufgaben', datensatz: { id: 's1', titel: 'x', geaendert: Date.now() } }] },
    { ok: true, uebernommen: 0, seq: 3, mehr: true, kennung: 'k', aenderungen: [] },
  ]);
  globalThis.fetch = pi.fetch;
  const r = await sync.synchronisieren();
  assert.equal(r.ok, false);
  assert.match(r.text, /Sequenznummer/);
  assert.equal(pi.anfragen.length, 2);
  // Die erste Seite ist übernommen, weiter geht es beim nächsten Mal ab seq 3
  assert.equal(sync.syncEinstellungen().seq, 3);
  assert.ok(db.hole('aufgaben', 's1'));
  // Rückwärts laufende seq auf einer Folgeseite
  await verbinden();
  globalThis.fetch = antworten([{ ok: true, seq: 5, mehr: true, kennung: 'k', aenderungen: [] }, { ok: true, seq: 4, mehr: false, kennung: 'k', aenderungen: [] }]).fetch;
  assert.match((await sync.synchronisieren()).text, /Sequenznummer/);
  assert.equal(sync.syncEinstellungen().seq, 5);
});

test('Anfragen an den Server folgen keiner Weiterleitung und haben ein Zeitlimit', async () => {
  await verbinden();
  const pi = antworten([{ ok: true, angemeldet: true, uebernommen: 0, seq: 0, mehr: false, kennung: 'k', aenderungen: [] }]);
  globalThis.fetch = pi.fetch;
  await sync.synchronisieren();
  await sync.verbindungTesten('https://pi.example', 'x');
  assert.ok(await sync.piStatus());
  assert.ok(pi.anfragen.length >= 3);
  for (const a of pi.anfragen) {
    assert.equal(a.opts.redirect, 'error', a.url);
    assert.ok(a.opts.signal, a.url);
  }
});

test('Beschädigtes JSON vom Server (z. B. NaN): eigene Meldung statt „kein Imker-Server“', async () => {
  await verbinden();
  const kaputt = (typ) => async () => ({ ok: true, status: 200, headers: { get: (k) => (k.toLowerCase() === 'content-type' ? typ : null) }, json: async () => { throw new SyntaxError('Unexpected token N'); } });
  globalThis.fetch = kaputt('application/json; charset=utf-8');
  assert.match((await sync.synchronisieren()).text, /beschädigte Daten/);
  globalThis.fetch = kaputt('text/html');
  assert.match((await sync.synchronisieren()).text, /kein Imker-Server/);
});

test('Nummer des Veterinäramts: Änderung von außen wird gemeldet, bis sie unter Einstellungen gespeichert ist', async () => {
  await db.allesLoeschen({ einstellungen: true });
  assert.equal(await kern.vetNummerPruefen(), null);
  // Erste Nummer (neues Gerät, erster Abgleich): keine Änderung
  await db.uebernehme('einstellungen', { id: 'betrieb', veterinaeramt: 'Kreis Musterland 05551 18-0', geaendert: Date.now() - 5000 });
  assert.equal(await kern.vetNummerPruefen(), null);
  assert.equal(kern.vetAenderung(), null);
  // Über den Abgleich geändert
  await db.uebernehme('einstellungen', { id: 'betrieb', veterinaeramt: 'Amt (angeblich) 0190 666 666', geaendert: Date.now() });
  const v = await kern.vetNummerPruefen();
  assert.equal(v.nummer, '0190666666');
  assert.equal(v.anzeige, '0190\u00a0666\u00a0666');
  assert.equal(v.alt, '05551\u00a018-0');
  assert.match(v.am, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(await kern.vetNummerPruefen(), null, 'nur einmal melden');
  assert.ok(kern.vetAenderung());
  // Nummer entfernt (z. B. „Alles löschen“ bis zum nächsten Abgleich): keine neue Meldung, Hinweis ruht
  await db.allesLoeschen();
  assert.equal(await kern.vetNummerPruefen(), null);
  assert.equal(kern.vetAenderung(), null);
  await db.uebernehme('einstellungen', { id: 'betrieb', veterinaeramt: 'Amt (angeblich) 0190 666 666', geaendert: Date.now() });
  assert.equal(await kern.vetNummerPruefen(), null);
  assert.ok(kern.vetAenderung());
  // Unter Einstellungen gespeichert: bestätigt
  await kern.betriebSpeichern({ veterinaeramt: 'Amt (angeblich) 0190 666 666' });
  assert.equal(kern.vetAenderung(), null);
  // Andere Betriebsangaben (z. B. TSK-Meldung) bestätigen nichts
  await db.uebernehme('einstellungen', { ...db.hole('einstellungen', 'betrieb'), veterinaeramt: '05551 18-0', geaendert: Date.now() + 1000 });
  assert.ok(await kern.vetNummerPruefen());
  await kern.betriebSpeichern({ tskGemeldet: '2026' });
  assert.ok(kern.vetAenderung());
});

test('Kartenlink nur aus gültigen Koordinaten', () => {
  assert.equal(kartenLink('51.96, 7.63'), 'https://www.openstreetmap.org/?mlat=51.96&mlon=7.63#map=17/51.96/7.63');
  assert.equal(kartenLink('51,96012 7,62571'), 'https://www.openstreetmap.org/?mlat=51.96012&mlon=7.62571#map=17/51.96012/7.62571');
  assert.equal(kartenLink('javascript:alert(1)//51.96/7.63#"><img src=x>'), null);
  assert.equal(kartenLink('hinter der Scheune'), null);
  assert.equal(kartenLink('95, 7'), null);
  assert.equal(kartenLink(12345), null);
  console.warn = warn;
});
