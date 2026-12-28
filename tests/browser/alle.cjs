'use strict';
// Alle Browser-Tests gegen einen Server und einen Browser. Auswahl: node tests/browser/alle.cjs sprache qr
const { serverStarten, browserStarten, Pruefung, zusammenfassung } = require('./harness.cjs');

const SKRIPTE = ['ansichten', 'sprache', 'ki', 'nachbearbeiten', 'qr', 'kopplung', 'android', 'honig', 'fotos'];

async function main() {
  const wahl = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const unbekannt = wahl.filter((n) => !SKRIPTE.includes(n));
  if (unbekannt.length) {
    console.error(`Unbekannt: ${unbekannt.join(', ')} – vorhanden: ${SKRIPTE.join(', ')}`);
    process.exitCode = 2;
    return;
  }
  const namen = wahl.length ? wahl : SKRIPTE;
  const beginn = Date.now();
  const server = await serverStarten();
  console.log(`Imker-App unter ${server.url}`);
  let browser = null;
  const pruefungen = [];
  try {
    browser = await browserStarten();
    for (const name of namen) {
      const p = new Pruefung(name, { browser, url: server.url });
      pruefungen.push(p);
      try {
        await require(`./${name}.cjs`)(p);
      } catch (e) {
        p.ok(false, 'Abbruch', String(e && e.message ? e.message : e));
      }
    }
  } catch (e) {
    const p = new Pruefung('start', {});
    p.ok(false, 'Browser startet', String(e && e.message ? e.message : e));
    pruefungen.push(p);
  } finally {
    if (browser) await browser.close().catch(() => {});
    await server.stoppen();
  }
  const ok = zusammenfassung(pruefungen);
  console.log(`Dauer: ${Math.round((Date.now() - beginn) / 1000)} s`);
  process.exitCode = ok ? 0 : 1;
}

main();
