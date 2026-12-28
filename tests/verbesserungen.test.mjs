// 1.27.0: Honig nach Behandlung, Wiederholung des Abgleichs, Zeilenlänge der Kalenderdatei
import test from 'node:test';
import assert from 'node:assert/strict';

const warn = console.warn;
console.warn = () => {};
const db = await import('../imker-app/js/db.js');
await db.initDb();
console.warn = warn;
const { ernteNachBehandlung, honigraumBeiBehandlung } = await import('../imker-app/js/logik.js');
const sync = await import('../imker-app/js/sync.js');
const { ics } = await import('../imker-app/js/export.js');

const beh = (datum, x = {}) => ({ typ: 'behandlung', art: 'arzneimittel', mittel: 'Test', datum, ...x });

test('Ernte nach Behandlung: Wartezeit, Saison, Winter', () => {
  const w = [beh('2026-06-01', { bis: '2026-06-10', wartezeit: 14 })];
  assert.deepEqual([ernteNachBehandlung(w, '2026-06-24').grund, ernteNachBehandlung(w, '2026-06-24').frei], ['wartezeit', '2026-06-24']);
  assert.equal(ernteNachBehandlung(w, '2026-06-25').grund, 'saison');
  assert.equal(ernteNachBehandlung(w, '2026-05-30'), null); // Ernte vor der Behandlung
  assert.equal(ernteNachBehandlung(w, '2027-05-30'), null);
  assert.equal(ernteNachBehandlung([beh('2026-01-05', { wartezeit: 0 })], '2026-05-30'), null); // Restentmilbung im Winter
  assert.equal(ernteNachBehandlung([beh('2026-06-01', { art: 'biotechnisch' })], '2026-06-02'), null);
  assert.equal(ernteNachBehandlung([beh('2026-06-01', { geloescht: true })], '2026-06-02'), null);
  // Die längste noch laufende Wartezeit gilt, auch wenn danach noch einmal behandelt wurde
  assert.equal(ernteNachBehandlung([beh('2026-06-01', { wartezeit: 60 }), beh('2026-06-05', { wartezeit: 7 })], '2026-06-08').frei, '2026-07-31');
  assert.equal(ernteNachBehandlung(w, ''), null);
});

test('Behandlung bei aufgesetztem Honigraum', () => {
  const auf = { typ: 'durchsicht', datum: '2026-05-01', massnahmen: ['honigraum_auf'] };
  assert.equal(honigraumBeiBehandlung([auf], '2026-06-01'), true);
  assert.equal(honigraumBeiBehandlung([auf], '2026-04-01'), false);
  assert.equal(honigraumBeiBehandlung([auf, { typ: 'ernte', datum: '2026-05-20', honigraumAb: true }], '2026-06-01'), false);
  assert.equal(honigraumBeiBehandlung([auf], '2026-12-20'), false); // vergessenes „abgenommen“
});

test('Nächster Abgleich: Fehler, Änderung währenddessen, offene Diktate', () => {
  const n = sync.naechsterAbgleich;
  assert.equal(n({ ok: true }), null);
  assert.equal(n({ ok: false, fehlversuche: 3 }), null); // nichts zu senden, nichts zu holen
  assert.deepEqual([1, 2, 3, 4, 9].map((f) => n({ ok: false, fehlversuche: f, offen: 1 })), [30000, 60000, 120000, 300000, 300000]);
  assert.equal(n({ ok: true, offen: 1, diktateOffen: 1 }), 4000);
  assert.equal(n({ ok: true, diktateOffen: 2 }), 60000);
});

test('Automatischer Abgleich holt nach, was währenddessen geändert wurde oder fehlschlug', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ruhe = async () => { for (let i = 0; i < 50; i += 1) await new Promise((r) => { setImmediate(r); }); };
  globalThis.window = { addEventListener() {} };
  globalThis.document = { visibilityState: 'visible', addEventListener() {} };
  let anfragen = 0;
  let netz = true;
  let weiter = null;
  let seq = 0;
  globalThis.fetch = async (url, opts) => {
    anfragen += 1;
    if (!netz) throw new TypeError('Failed to fetch');
    const n = JSON.parse(opts.body).aenderungen.length;
    if (weiter === null) await new Promise((r) => { weiter = r; });
    seq += n;
    return { ok: true, status: 200, json: async () => ({ aenderungen: [], uebernommen: n, seq, mehr: false, kennung: 'k' }) };
  };
  await sync.syncEinstellungenSpeichern({ url: 'https://pi.example', token: 't'.repeat(40) });
  await db.speichere('voelker', { nummer: '1' });
  sync.autoSyncStarten();
  t.mock.timers.tick(1500);
  await ruhe();
  // Der erste Abgleich hängt noch, die Änderung löst ihren eigenen nur währenddessen aus
  await db.speichere('voelker', { nummer: '2' });
  t.mock.timers.tick(4000);
  await ruhe();
  weiter();
  await ruhe();
  assert.equal(db.offeneAenderungen().length, 1);
  t.mock.timers.tick(4000);
  await ruhe();
  assert.equal(db.offeneAenderungen().length, 0);
  // Server weg: nach 30 s von selbst wieder
  netz = false;
  await db.speichere('voelker', { nummer: '3' });
  t.mock.timers.tick(4000);
  await ruhe();
  assert.equal(db.offeneAenderungen().length, 1);
  netz = true;
  t.mock.timers.tick(30000);
  await ruhe();
  assert.equal(db.offeneAenderungen().length, 0);
  // Danach Ruhe: nichts offen, keine weiteren Anfragen
  const stand = anfragen;
  t.mock.timers.tick(600000);
  await ruhe();
  assert.equal(anfragen, stand);
});

test('Kalender: Zeilen höchstens 75 Bytes, Text bleibt vollständig', () => {
  const titel = `${'Völker füttern, Größe prüfen '.repeat(6)}🐝🐝 Ende`;
  const datei = ics([{ id: 'a', titel, faellig: '2026-07-01' }]);
  for (const z of datei.split('\r\n')) assert.ok(Buffer.byteLength(z) <= 75, z);
  assert.ok(datei.replace(/\r\n /g, '').includes(titel.replace(/,/g, '\\,')));
});
