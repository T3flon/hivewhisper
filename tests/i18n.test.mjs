import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const JS = new URL('../imker-app/js/', import.meta.url);
const quelle = fs.readdirSync(JS).filter((f) => f.endsWith('.js') && f !== 'en.js').map((f) => fs.readFileSync(new URL(f, JS), 'utf8')).join('\n');

test('Ohne Browser bleibt alles deutsch', async () => {
  const { tr, trf, SPRACHE } = await import('../imker-app/js/i18n.js');
  assert.equal(SPRACHE, 'de');
  assert.equal(tr('Durchsicht'), 'Durchsicht');
  assert.equal(trf`Volk ${3} gelöscht`, 'Volk 3 gelöscht');
});

test('Übersetzungen nutzen nur Platzhalter, die der deutsche Text hat', async () => {
  const { VORLAGEN } = await import('../imker-app/js/en.js');
  const p = (s) => [...new Set([...s.matchAll(/\{(\d+)/g)].map((m) => m[1]))].sort().join();
  for (const [de, en] of Object.entries(VORLAGEN)) assert.equal(p(en), p(de), de);
});

test('Jeder Text mit Werten im Quelltext hat eine Übersetzung', async () => {
  const { VORLAGEN } = await import('../imker-app/js/en.js');
  const fehlt = [];
  // Einfache Vorlagen ohne verschachtelte Klammern
  for (const m of quelle.matchAll(/trf`((?:[^`$\\]|\$\{[^{}`]*\})*)`/g)) {
    let i = 0;
    const k = m[1].replace(/\$\{[^}]*\}/g, () => `{${i++}}`);
    if (/[A-Za-zÄÖÜäöüß]{3}/.test(k) && !(k in VORLAGEN)) fehlt.push(k);
  }
  assert.deepEqual(fehlt, []);
});

test('Englisch: Werte, Mehrzahl, Datum, Beschriftungen der Sprachdeutung', async () => {
  globalThis.document = {};
  globalThis.localStorage = { getItem: () => 'en' };
  const { tr, trf, trd } = await import('../imker-app/js/i18n.js?en');
  assert.equal(tr('Durchsicht'), 'Inspection');
  assert.equal(tr('Unbekannter eigener Text'), 'Unbekannter eigener Text');
  assert.equal(trf`Volk ${3} gelöscht`, 'Colony 3 deleted');
  assert.equal(trf` · ${2} Erinnerung${'en'} angelegt`, ' · 2 reminders created');
  assert.equal(trf` · ${1} Erinnerung${''} angelegt`, ' · 1 reminder created');
  assert.equal(trd`${24}. ${'Dez.'}`, '24 Dec');
  assert.equal(tr('8 Wabengassen'), '8 seams of bees');
  // Gesagtes und Geschriebenes bleibt im Wortlaut
  assert.equal(trf`Gesprochen: „${'Durchsicht'}“`, 'Spoken: “Durchsicht”');
});
