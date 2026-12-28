'use strict';
// Hinweise zu Honig und Arzneimittel in den Formularen Ernte und Behandlung (1.27.0), Los-Nummer auf der Stockkarte
const path = require('path');
const { alleinLaufen, ausgabeOrdner } = require('./harness.cjs');

async function lauf(p) {
  await p.fall('Ernte nach Behandlung und Behandlung bei aufgesetztem Honigraum', {}, async (s) => {
    await s.appLaden();
    const d = await s.page.evaluate(async () => {
      const db = await import(new URL('js/db.js', document.baseURI).href);
      const v = db.alle('voelker').find((x) => x.nummer === '1');
      const heute = new Date().toLocaleDateString('sv-SE');
      const e = await db.speichere('eintraege', { typ: 'behandlung', art: 'arzneimittel', mittel: 'Testmittel', volkId: v.id, datum: heute, wartezeit: 5 });
      await db.speichere('eintraege', { typ: 'ernte', volkId: v.id, datum: heute, menge: 3, los: 'L-TEST-07' });
      return { id: v.id, eintrag: e.id };
    });
    const hinweis = s.page.locator('[data-hinweis=honig]');
    const gehe = (r) => s.page.evaluate((x) => { location.hash = x; }, r);
    await gehe(`#/volk/${d.id}`);
    await s.page.getByText('Los L-TEST-07').first().waitFor();
    p.ok(true, 'Los-Nummer steht auf der Stockkarte');
    await gehe(`#/erfassen/ernte/${d.id}`);
    await hinweis.waitFor();
    p.ok(/^Wartezeit läuft noch bis .*Testmittel behandelt\.$/.test(await hinweis.innerText()), 'Ernte: laufende Wartezeit wird genannt');
    await s.page.screenshot({ path: path.join(ausgabeOrdner(), 'honig-ernte.png') });
    // Anderes Datum: der Hinweis verschwindet
    await s.page.locator('.wann-zeile').click();
    await s.page.locator('input[type=date]').first().fill('2020-05-01');
    p.ok(await s.bis(async () => !(await hinweis.isVisible()), 3000), 'Ernte vor der Behandlung: kein Hinweis');
    await gehe('#/heute');
    await s.page.evaluate(async (id) => {
      const db = await import(new URL('js/db.js', document.baseURI).href);
      await db.speichere('eintraege', { typ: 'durchsicht', volkId: id, datum: new Date().toLocaleDateString('sv-SE'), massnahmen: ['honigraum_auf'] });
    }, d.id);
    await gehe(`#/erfassen/behandlung/${d.id}`);
    await hinweis.waitFor();
    p.ok(/Volk 1.*Honigraum aufgesetzt/.test(await hinweis.innerText()), 'Behandlung: Hinweis auf den Honigraum');
    await s.page.locator('.wann-zeile').click();
    await s.page.getByRole('button', { name: 'alle / keins' }).click();
    await s.page.getByRole('button', { name: 'alle / keins' }).click();
    p.ok(await s.bis(async () => !(await hinweis.isVisible()), 3000), 'Kein Volk gewählt: kein Hinweis');
  });
}


module.exports = lauf;
if (require.main === module) alleinLaufen('honig', lauf);
