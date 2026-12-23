'use strict';
// QR-Aufkleber: Code zuordnen, #/qr/<ID>, Scanner in der App (Kamera und BarcodeDetector nachgestellt), Druckbogen
const { alleinLaufen } = require('./harness.cjs');

const SCAN = '#scan-wurzel .scan';

function jsQrLaden() {
  try { return require('jsqr'); } catch { return null; }
}

// Code über die Stockkarte erstellen (wie ein Nutzer); liefert { volk, code }
async function codeErstellen(p, s, nummer = 1) {
  const v = await s.volk(nummer);
  await s.gehe(`/volk/${v.id}`);
  await s.page.locator('#inhalt button.qr-chip', { hasText: 'QR-Code erstellen' }).click();
  const t = await s.toast(/QR-Code BV-/);
  const code = (t.match(/BV-[A-Z0-9]{5}/) || [])[0];
  p.ok(code, `Code für Volk ${nummer} erstellt`, t);
  return { volk: await s.volk(nummer), code };
}

async function scannerOeffnen(s) {
  await s.page.locator('#mikro').click();
  await s.page.locator('#sprach-wurzel button.sprach-qr').click();
  await s.page.locator(SCAN).waitFor();
}

const zustand = (s) => s.page.locator(SCAN).getAttribute('data-zustand').catch(() => null);

async function lauf(p) {
  await p.fall('Code zuordnen, #/qr/<ID> öffnet das Volk', async (s) => {
    await s.appLaden();
    const { volk, code } = await codeErstellen(p, s, 1);
    p.gleich(volk.qr, code, 'Code am Volk gespeichert (IndexedDB)');
    p.passt(await s.text('#inhalt .qr-chip'), new RegExp(code), 'Stockkarte zeigt den Code');
    await s.gehe('/heute');
    await s.gehe(`/qr/${code}`);
    await s.bis(async () => (await s.hash()) === `#/volk/${volk.id}`, 3000);
    p.gleich(await s.hash(), `#/volk/${volk.id}`, '#/qr/<ID> leitet zur Stockkarte um');
    p.passt(await s.toast(/QR /), new RegExp(`QR ${code}: Volk 1`), 'Toast nennt Code und Volk');
    await s.gehe(`/qr/${code.slice(3).toLowerCase()}`);
    await s.bis(async () => (await s.hash()) === `#/volk/${volk.id}`, 3000);
    p.gleich(await s.hash(), `#/volk/${volk.id}`, 'auch klein und ohne „BV-“');
    await s.gehe('/qr/BV-ZZZZZ');
    p.passt(await s.text('#inhalt'), /noch keinem Volk zugeordnet/, 'unbekannter Code bietet die Zuordnung an');
  });

  await p.fall('Scanner in der App → Sprach-Blatt mit Volk', async (s) => {
    await s.appLaden();
    const { code } = await codeErstellen(p, s, 2);
    await s.gehe('/heute');
    await s.qrWert(`${s.basisUrl}#/qr/${code}`);
    await scannerOeffnen(s);
    p.ok(await s.page.locator('#sprach-wurzel .sprach-blatt').count() === 0 || await s.page.locator('#sprach-wurzel').isHidden(), 'Sprach-Blatt weicht dem Scanner');
    await s.page.locator('#sprach-wurzel .sprach-erkannt').waitFor();
    p.passt(await s.text('#sprach-wurzel .sprach-erkannt'), /Volk 2 · Berta erkannt/, 'Blatt nennt das erkannte Volk');
    p.ok(await s.page.locator('#scan-wurzel').isHidden(), 'Scanner geschlossen');
    const spuren = await s.medienSpuren();
    p.ok(spuren.some((t) => t.art === 'video') && spuren.filter((t) => t.art === 'video').every((t) => t.zustand === 'ended'), 'Kamera nach dem Treffer aus', JSON.stringify(spuren));
    await s.page.locator('#sprach-wurzel button', { hasText: 'Stockkarte öffnen' }).click();
    p.gleich(await s.hash(), `#/volk/${(await s.volk(2)).id}`, '„Stockkarte öffnen“ führt zum Volk');
  });

  await p.fall('Fremde Adresse wird nicht geöffnet', async (s) => {
    await s.appLaden();
    const fremd = 'https://example.com/#/qr/BV-ABCDE';
    await s.qrWert(fremd);
    const vorher = await s.hash();
    await scannerOeffnen(s);
    await s.bis(async () => (await zustand(s)) === 'fremd', 4000);
    p.gleich(await zustand(s), 'fremd', 'Scanner meldet fremden Code');
    p.gleich(await s.text(`${SCAN} .scan-fremd-text`), fremd, 'Inhalt nur als Text');
    p.gleich(await s.page.locator(`${SCAN} a`).count(), 0, 'kein Link');
    p.gleich(await s.hash(), vorher, 'keine Navigation');
    p.ok(!s.alleAnfragen.some((u) => u.includes('example.com')), 'keine Anfrage an die fremde Adresse');
    p.ok((await s.medienSpuren()).every((t) => t.zustand === 'ended'), 'Kamera aus');
    await s.page.locator(`${SCAN} button`, { hasText: 'Abbrechen' }).click();
    p.ok(await s.page.locator('#scan-wurzel').isHidden(), 'Abbrechen schließt den Scanner');
  });

  await p.fall('Abbrechen beendet alle Kameraspuren', async (s) => {
    await s.appLaden();
    await scannerOeffnen(s);
    await s.bis(async () => (await zustand(s)) === 'sucht', 4000);
    p.gleich(await zustand(s), 'sucht', 'Kamera läuft, Scanner sucht');
    p.ok((await s.medienSpuren()).some((t) => t.zustand === 'live'), 'Kameraspur live');
    await s.page.locator(`${SCAN} button`, { hasText: 'Abbrechen' }).click();
    const spuren = await s.medienSpuren();
    p.ok(spuren.length > 0 && spuren.every((t) => t.zustand === 'ended'), 'alle Spuren beendet', JSON.stringify(spuren));
    p.ok(await s.page.locator('#scan-wurzel').isHidden(), 'Scanner geschlossen');
    p.ok(!(await s.page.locator('main[inert], nav[inert], header[inert]').count()), 'Seite wieder bedienbar (kein inert)');
  });

  await p.fall('Druckbogen zeichnet QR-Grafiken', async (s) => {
    await s.appLaden();
    const { code } = await codeErstellen(p, s, 1);
    await s.gehe('/qr-druck');
    const eigen = s.page.locator(`#inhalt svg.qr-grafik[aria-label="QR-Code ${code}"]`);
    p.gleich(await eigen.count(), 1, 'Etikett mit dem Code von Volk 1');
    p.ok(await s.page.locator('#inhalt .qr-etikett-offen').count() >= 1, 'Völker ohne Code als Platzhalter');
    await s.gehe('/qr-druck/leer');
    const grafiken = s.page.locator('#inhalt svg.qr-grafik');
    const n = await grafiken.count();
    p.ok(n >= 1, `leere Codes: ${n} QR-Grafiken`);
    const pfade = await grafiken.evaluateAll((els) => els.map((e) => (e.querySelector('path') || {}).getAttribute?.('d') || ''));
    p.ok(pfade.every((d) => d.length > 50), 'jede Grafik hat Module');
    const jsQR = jsQrLaden();
    if (!jsQR) { console.log('  --     jsQR nicht installiert – Dekodieren übersprungen'); return; }
    await s.gehe('/qr-druck');
    const bild = await eigen.evaluate((svg) => new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = 400; c.height = 400;
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 400);
        g.drawImage(img, 20, 20, 360, 360);
        try { resolve(Array.from(g.getImageData(0, 0, 400, 400).data)); } catch { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    }));
    if (!bild) { console.log('  --     QR-Grafik nicht als Bild lesbar – Dekodieren übersprungen'); return; }
    const r = jsQR(Uint8ClampedArray.from(bild), 400, 400);
    p.gleich(r && r.data, `${s.basisUrl}#/qr/${code}`, 'jsQR liest die Adresse der App mit dem Code');
  });
}

module.exports = lauf;
if (require.main === module) alleinLaufen('qr', lauf);
