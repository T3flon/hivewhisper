// Spracheingabe: Abschneiden am Endwort (Server), Neustart-Bremse der Browser-Erkennung, Zeitlimit für den Server
import test from 'node:test';
import assert from 'node:assert/strict';
import { endeImText } from '../imker-app/js/sprache.js';

test('endeImText: Pi-Text endet beim ersten „fertig“, der Rest bleibt getrennt', () => {
  assert.deepEqual(endeImText('Volk 1 wiegt 30 Kilo. Fertig. Ja und die Völker 2 und 3 haben wir gestern mit 5 Liter gefüttert, ne.'),
    { text: 'Volk 1 wiegt 30 Kilo.', ende: true, wort: 'fertig', rest: 'Ja und die Völker 2 und 3 haben wir gestern mit 5 Liter gefüttert, ne.' });
  assert.deepEqual(endeImText('Volk 1 wiegt 3,5 Kilo. Das war es! Tschüss.'), { text: 'Volk 1 wiegt 3,5 Kilo.', ende: true, wort: 'das war es', rest: 'Tschüss.' });
  // Alleinstehendes Endwort zwischen Kommas, typografischer Apostroph
  assert.deepEqual(endeImText('Volk 1 wiegt 30 Kilo, das war’s, und dann noch was'), { text: 'Volk 1 wiegt 30 Kilo', ende: true, wort: "das war's", rest: 'und dann noch was' });
  assert.deepEqual(endeImText('Volk 2 Honigraum aufgesetzt. Speichern.'), { text: 'Volk 2 Honigraum aufgesetzt.', ende: true, wort: 'speichern', rest: '' });
  assert.deepEqual(endeImText('Fertig.'), { text: '', ende: true, wort: 'fertig', rest: '' });
});

test('endeImText: wie im Live-Betrieb am Satzende, ohne Satzzeichen wie endeAbtrennen', () => {
  assert.deepEqual(endeImText('Volk 1 wiegt 30 Kilo fertig'), { text: 'Volk 1 wiegt 30 Kilo', ende: true, wort: 'fertig', rest: '' });
  assert.deepEqual(endeImText('Volk 2 am 3. Oktober gefüttert, Ende.'), { text: 'Volk 2 am 3. Oktober gefüttert', ende: true, wort: 'ende', rest: '' });
});

test('endeImText: „fertiggestellt“, „bis Ende Oktober“ und „Ende“ mitten im Satz schneiden nicht', () => {
  for (const s of ['Volk 2 Behandlung bis Ende Oktober. Volk 3 Rähmchen fertiggestellt.', 'Volk 1, Ende Oktober behandeln.', 'Volk 1 ist fertig mit der Brut und wiegt 30 Kilo', '']) {
    assert.deepEqual(endeImText(s), { text: s, ende: false, wort: '', rest: '' }, s);
  }
});

test('anPiSenden: 503 heißt „Server ist noch beschäftigt“, kein Fehlercode', async () => {
  const { anPiSenden, PI_BESCHAEFTIGT } = await import('../imker-app/js/sprache.js');
  const { metaSchreiben } = await import('../imker-app/js/db.js');
  await metaSchreiben('sync', { url: 'https://pi.example', token: 'x'.repeat(40) });
  const vorher = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  try {
    await assert.rejects(anPiSenden(new Blob(['x'], { type: 'audio/webm' })), (err) => err.message === PI_BESCHAEFTIGT);
  } finally { globalThis.fetch = vorher; }
});

test('neustartPause: nach Pausen sofort, wiederholte Fehlstarts gebremst, höchstens 40 je Minute', async () => {
  const { neustartPause, NEUSTARTS_JE_MINUTE } = await import('../imker-app/js/sprache.js');
  assert.equal(neustartPause([], 100000, 0), 0);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 10].map((n) => neustartPause([], 100000, n)), [250, 500, 1000, 2000, 4000, 8000, 8000]);
  const voll = Array.from({ length: NEUSTARTS_JE_MINUTE }, (_, i) => 100000 - i * 1000);
  assert.equal(neustartPause(voll, 100000, 0), -1);
  // Ältere als eine Minute zählen nicht mehr
  assert.equal(neustartPause(voll, 100000 + 60000, 0), 0);
  // Eine „aborted“-Schleife kommt mit der Bremse in einer Minute auf wenige Neustarts
  let t = 0; let n = 0; const zeiten = [];
  for (;;) { const p = neustartPause(zeiten, t, n + 1); if (p < 0 || t + p > 60000) break; t += p + 10; zeiten.push(t); n += 1; }
  assert.ok(n < 15, `${n} Neustarts`);
});

test('endeImText: „fertig“/„Ende“ als Inhalt einer Aussage beenden nicht (M1)', () => {
  for (const s of ['Volk 2 Einfütterung fertig.', 'Volk 1 Behandlung Ende', 'Volk 2 Honigraum fertig', 'Volk 3 Behandlung ist fertig.', 'Varroa Windel bis Ende', 'Volk 2 noch nicht fertig']) {
    assert.deepEqual(endeImText(s), { text: s, ende: false, wort: '', rest: '' }, s);
  }
  assert.deepEqual(endeImText('Volk 2 Einfütterung fertig. Volk 3 wiegt 30 Kilo. Ich bin fertig.'),
    { text: 'Volk 2 Einfütterung fertig. Volk 3 wiegt 30 Kilo.', ende: true, wort: 'ich bin fertig', rest: '' });
  assert.deepEqual(endeImText('Volk 3 Königin gesehen fertig'), { text: 'Volk 3 Königin gesehen', ende: true, wort: 'fertig', rest: '' });
});
