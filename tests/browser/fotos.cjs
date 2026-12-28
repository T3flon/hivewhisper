'use strict';
// Fotos an Einträgen (1.28.0): wählen, verkleinern, speichern, hochladen, auf einem zweiten Gerät ansehen, entfernen; Kamera der Android-App
const { alleinLaufen } = require('./harness.cjs');

// Großes Bild im Browser malen und als Datei zurückgeben
const bild = async (s, breite, hoehe) => ({ name: 'IMG.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await s.page.evaluate(([b, x]) => {
  const c = document.createElement('canvas');
  c.width = b; c.height = x;
  const g = c.getContext('2d');
  g.fillStyle = '#c80'; g.fillRect(0, 0, b, x);
  g.fillStyle = '#024'; g.fillRect(0, 0, b / 2, x / 2);
  return c.toDataURL('image/jpeg', 0.9).split(',')[1];
}, [breite, hoehe]), 'base64') });

const volk1 = (s) => s.page.evaluate(async () => (await import(new URL('js/db.js', document.baseURI).href)).alle('voelker').find((v) => v.nummer === '1').id);
const eintrag = (s) => s.page.evaluate(async () => (await import(new URL('js/db.js', document.baseURI).href)).alle('eintraege').find((e) => e.text === 'Foto-Test') || null);
const gehe = (s, r) => s.page.evaluate((x) => { location.hash = x; }, r);

async function lauf(p) {
  let id = null;
  await p.fall('Foto wählen, speichern, hochladen', {}, async (s) => {
    await s.appLaden({ sync: true });
    const v = await volk1(s);
    await gehe(s, `#/erfassen/notiz/${v}`);
    await s.page.locator('textarea[name=text]').fill('Foto-Test');
    for (const knopf of ['Bild wählen', 'Foto aufnehmen']) {
      const [wahl] = await Promise.all([s.page.waitForEvent('filechooser'), s.page.getByRole('button', { name: knopf }).click()]);
      await wahl.setFiles(await bild(s, knopf === 'Bild wählen' ? 4000 : 900, knopf === 'Bild wählen' ? 3000 : 1200));
      await s.page.locator('.foto-knopf').nth(knopf === 'Bild wählen' ? 0 : 1).waitFor();
    }
    await s.page.locator('.foto-knopf [data-da=true]').nth(1).waitFor();
    p.ok(true, 'zwei Vorschaubilder im Formular');
    await s.foto('fotos-formular');
    await s.page.locator('.foto-knopf').first().click();
    const gross = s.page.locator('img.foto-gross');
    await gross.waitFor();
    const m = await gross.evaluate(async (i) => { await i.decode(); return [i.naturalWidth, i.naturalHeight, i.src.length]; });
    p.ok(m[0] === 1600 && m[1] === 1200, 'verkleinert auf 1600 × 1200', m.join(' '));
    await s.foto('fotos-gross');
    await s.page.getByRole('button', { name: 'Schließen', exact: true }).click();
    await s.page.locator('#leiste button', { hasText: 'Speichern' }).first().click();
    p.ok(await s.bis(async () => { const e = await eintrag(s); return e && e.fotos && e.fotos.length === 2; }, 4000), 'Eintrag nennt beide Fotos');
    await gehe(s, `#/volk/${v}`);
    // Geladen wird erst, was in die Nähe des Bildschirms kommt
    await s.page.locator('.chronik-eintrag .foto-reihe').first().scrollIntoViewIfNeeded();
    await s.page.locator('.chronik-eintrag .foto-klein[data-da=true]').nth(1).waitFor();
    p.ok(true, 'Vorschau auf der Stockkarte');
    await s.foto('fotos-stockkarte');
    p.ok(await s.bis(() => s.anfragen.filter((a) => a.methode === 'POST' && a.pfad.startsWith('/api/foto/')).length >= 2, 9000), 'beide Fotos gehen zum Server');
    await s.ruhe(500);
    const e = await eintrag(s);
    id = e.fotos[0];
    const da = await s.page.evaluate(async (f) => {
      const { syncEinstellungen } = await import(new URL('js/sync.js', document.baseURI).href);
      const c = syncEinstellungen();
      const r = await fetch(`${c.url}/api/foto/${f}`, { headers: { Authorization: `Bearer ${c.token}` } });
      return [r.status, r.headers.get('Content-Type')];
    }, id);
    p.gleich(da.join(' '), '200 image/jpeg', 'Foto liegt auf dem Server');

    // Zweites Gerät: dieselben Daten, aber keine Bilder auf dem Gerät
    await s.page.evaluate(async () => (await import(new URL('js/fotos.js', document.baseURI).href)).fotosLeeren({ alles: false }));
    const vorher = s.anfragen.length;
    await s.page.reload();
    await s.bereit();
    await s.page.locator('.chronik-eintrag .foto-reihe').first().scrollIntoViewIfNeeded();
    await s.page.locator('.chronik-eintrag .foto-klein[data-da=true]').nth(1).waitFor();
    p.gleich(s.anfragen.slice(vorher).filter((a) => a.methode === 'GET' && a.pfad.startsWith('/api/foto/')).length, 2, 'fehlende Fotos kommen vom Server');

    // Entfernen
    await gehe(s, `#/eintrag/${e.id}`);
    await s.page.locator('.foto-knopf').first().click();
    await s.page.getByRole('button', { name: 'Foto entfernen' }).click();
    await s.page.getByRole('button', { name: 'Entfernen', exact: true }).click();
    p.ok(await s.bis(async () => (await s.page.locator('.foto-knopf').count()) === 1, 3000), 'Foto aus dem Formular entfernt');
    await s.page.locator('#leiste button', { hasText: 'Speichern' }).first().click();
    p.ok(await s.bis(async () => (await eintrag(s)).fotos.length === 1, 4000), 'Eintrag nennt noch ein Foto');
  });

  await p.fall('Keine Bilddatei: Meldung, nichts gespeichert', { konsoleErlaubt: [/Foto nicht gespeichert/] }, async (s) => {
    await s.appLaden();
    await gehe(s, `#/erfassen/notiz/${await volk1(s)}`);
    const [wahl] = await Promise.all([s.page.waitForEvent('filechooser'), s.page.getByRole('button', { name: 'Bild wählen' }).click()]);
    await wahl.setFiles({ name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('kein Bild') });
    await s.page.getByText('ließ sich nicht speichern').first().waitFor();
    p.gleich(await s.page.locator('.foto-knopf').count(), 0, 'kein Foto im Formular');
  });

  await p.fall('Android-App: eigene Kamera-Ansicht', { androidApp: true }, async (s) => {
    await s.appLaden();
    await s.page.evaluate(() => {
      window.__spuren = [];
      navigator.mediaDevices.getUserMedia = async () => {
        const c = document.createElement('canvas');
        c.width = 1280; c.height = 960;
        const g = c.getContext('2d');
        setInterval(() => { g.fillStyle = '#4a4'; g.fillRect(0, 0, 1280, 960); }, 50);
        const strom = c.captureStream(20);
        window.__spuren.push(...strom.getTracks());
        return strom;
      };
    });
    await gehe(s, `#/erfassen/notiz/${await volk1(s)}`);
    await s.page.getByRole('button', { name: 'Foto aufnehmen' }).click();
    await s.page.getByText('Handy ruhig halten').waitFor();
    await s.foto('fotos-kamera');
    await s.page.getByRole('button', { name: 'Aufnehmen', exact: true }).click();
    await s.page.locator('.foto-knopf [data-da=true]').first().waitFor();
    p.ok(await s.page.locator('#scan-wurzel').isHidden(), 'Kamera-Ansicht geschlossen');
    p.ok(await s.page.evaluate(() => window.__spuren.every((t) => t.readyState === 'ended')), 'Kamera ist aus');
    await s.page.getByRole('button', { name: 'Foto aufnehmen' }).click();
    await s.page.locator('#scan-wurzel').getByRole('button', { name: 'Abbrechen' }).click();
    p.gleich(await s.page.locator('.foto-knopf').count(), 1, 'Abbrechen nimmt nichts auf');
    p.ok(await s.bis(() => s.page.evaluate(() => window.__spuren.every((t) => t.readyState === 'ended')), 2000), 'Kamera ist auch nach dem Abbrechen aus');
  });
}

module.exports = lauf;
if (require.main === module) alleinLaufen('fotos', lauf);
