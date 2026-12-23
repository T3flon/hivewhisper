'use strict';
// Hauptansichten bei 320/360/412 px, hell und dunkel: kein waagerechter Überlauf, Fingerziele ≥ 44 px,
// keine Konsolen-/CSP-Fehler, Bildschirmfotos. Dazu Version (aus sw.js) und Offline-Start über den Service Worker.
// Fingerziele unter 44 px sind Warnungen; ANSICHTEN_STRENG=1 macht Fehler daraus.
const path = require('path');
const { alleinLaufen, ausgabeOrdner, swVersion, warte } = require('./harness.cjs');

const BREITEN = (process.env.ANSICHTEN_BREITEN || '320,360,412').split(',').map(Number).filter(Boolean);
const STRENG = process.env.ANSICHTEN_STRENG === '1';

const ANSICHTEN = [
  ['heute', () => '/heute'],
  ['voelker', () => '/voelker'],
  ['stockkarte', (v) => `/volk/${v.id}`],
  ['durchsicht', (v) => `/erfassen/durchsicht/${v.id}`],
  ['behandlung', (v) => `/erfassen/behandlung/${v.id}`],
  ['aufgaben', () => '/aufgaben'],
  ['bestandsbuch', () => '/bestandsbuch'],
  ['auswertung', () => '/auswertung'],
  ['mehr', () => '/mehr'],
  ['einstellungen', () => '/einstellungen'],
  ['qr-druck', () => '/qr-druck'],
  ['sprachblatt', () => '/heute', true],
];

// Im Browser: Überlauf und zu kleine Fingerziele
function messen() {
  const vw = document.documentElement.clientWidth;
  const name = (el) => {
    const k = [...el.classList].slice(0, 2).map((c) => `.${c}`).join('');
    const t = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${k}${t ? ` „${t}“` : ''}`;
  };
  const ueber = document.documentElement.scrollWidth - vw;
  const raus = [];
  if (ueber > 1) {
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > vw + 1 && !el.closest('.tabelle-rahmen')) raus.push(`${name(el)} bis ${Math.round(r.right)} px`);
      if (raus.length >= 5) break;
    }
  }
  const klein = [];
  for (const el of document.querySelectorAll('button, a[href], [role="button"], summary')) {
    if (!el.getClientRects().length || el.closest('[hidden], [inert]')) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    // Unsichtbare Hilfen (1 px) und Links im Fließtext zählen nicht (WCAG 2.5.8, Ausnahme „inline“)
    if (r.width <= 1 || r.height <= 1 || (el.tagName === 'A' && cs.display === 'inline')) continue;
    // Trefferfläche, die ::before/::after mit negativem inset vergrößern, zählt mit
    let [w, hh] = [r.width, r.height];
    for (const art of ['::before', '::after']) {
      const ps = getComputedStyle(el, art);
      if (ps.content === 'none' || ps.position !== 'absolute' || cs.position === 'static') continue;
      const [o, re, u, li] = [ps.top, ps.right, ps.bottom, ps.left].map((x) => (x.endsWith('px') ? parseFloat(x) : NaN));
      if ([o, re, u, li].some(Number.isNaN)) continue;
      w = Math.max(w, r.width - li - re);
      hh = Math.max(hh, r.height - o - u);
    }
    if (Math.min(w, hh) < 43.5) klein.push(`${name(el)} ${Math.round(w)}×${Math.round(hh)}`);
  }
  const bg = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).map(Number);
  const hell = (0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2]) / 255;
  return { ueber, raus, klein, hell };
}

async function lauf(p) {
  const ordner = ausgabeOrdner();
  console.log(`  Bildschirmfotos: ${ordner}`);
  for (const schema of ['light', 'dark']) {
    const sname = schema === 'light' ? 'hell' : 'dunkel';
    await p.fall(`Ansichten ${sname} (${BREITEN.join('/')} px)`, { farbschema: schema }, async (s) => {
      await s.appLaden();
      const v1 = await s.volk(1);
      const klein = new Map();
      for (const breite of BREITEN) {
        await s.page.setViewportSize({ width: breite, height: 780 });
        const ueber = [];
        let fotos = 0;
        for (const [name, route, blatt] of ANSICHTEN) {
          await s.gehe(route(v1));
          if (blatt) { await s.page.locator('#mikro').click(); await s.page.locator('#sprach-wurzel .sprach-blatt').waitFor(); }
          await s.page.evaluate(() => document.fonts.ready);
          await s.ruhe(120);
          const m = await s.page.evaluate(messen);
          if (m.ueber > 1) ueber.push(`${name}: +${m.ueber} px (${m.raus.join(', ')})`);
          for (const k of m.klein) { const l = klein.get(name) || new Set(); l.add(k); klein.set(name, l); }
          if (name === 'heute') p.ok(schema === 'dark' ? m.hell < 0.3 : m.hell > 0.6, `${breite} px: Hintergrund ${sname}`, `Helligkeit ${m.hell.toFixed(2)}`);
          await s.page.screenshot({ path: path.join(ordner, `ansicht-${name}-${breite}-${sname}.png`), fullPage: !blatt });
          fotos += 1;
          if (blatt) { await s.page.keyboard.press('Escape'); await s.ruhe(); }
        }
        p.ok(!ueber.length, `${breite} px: kein waagerechter Überlauf (${ANSICHTEN.length} Ansichten, ${fotos} Fotos)`, ueber.join(' | '));
      }
      for (const [name, l] of klein) {
        const text = `Fingerziele unter 44 px in „${name}“: ${[...l].slice(0, 8).join('; ')}${l.size > 8 ? ` … (${l.size})` : ''}`;
        if (STRENG) p.ok(false, text); else p.warnung(text);
      }
      if (!klein.size) p.ok(true, 'alle Fingerziele ≥ 44 px (mit erweiterter Trefferfläche)');
    });
  }

  await p.fall('Behandlung: Vorlage „Oxalsäure sublimiert“ füllt das Formular', async (s) => {
    await s.appLaden();
    const v1 = await s.volk(1);
    await s.gehe(`/erfassen/behandlung/${v1.id}`);
    const knopf = s.page.locator('[data-name="vorlage"] .segment').first();
    p.passt(await knopf.innerText(), /Oxalsäure sublimiert/, 'erste Vorlage ist „Oxalsäure sublimiert“');
    await knopf.click();
    const wert = (n) => s.page.locator(`[name="${n}"]`).first().inputValue();
    p.gleich([await wert('mittel'), await wert('wirkstoff'), await wert('anwendung'), await wert('einheit')],
      ['Api-Bioxal', 'Oxalsäure', 'Verdampfen', 'g'], 'Mittel, Wirkstoff, Anwendung, Einheit');
    p.gleich(await knopf.getAttribute('aria-checked'), 'true', 'Vorlage bleibt gewählt');
    await s.page.locator('[name="anwendung"]').first().selectOption('Träufeln');
    p.gleich(await knopf.getAttribute('aria-checked'), 'false', 'Api-Bioxal geträufelt ist nicht „sublimiert“');
  });

  await p.fall('Version aus sw.js in „Mehr“', async (s) => {
    const v = swVersion();
    p.ok(v.cache, `sw.js: VERSION = ${v.cache}`);
    await s.appLaden({ route: '/mehr' });
    const text = await s.text('#inhalt');
    if (v.nummer) p.passt(text, new RegExp(`Version ${v.nummer.replace(/\./g, '\\.')}\\b`), `„Mehr“ zeigt Version ${v.nummer}`);
    else console.log(`  --     VERSION ohne Versionsnummer (${v.cache}) – Abgleich mit „Mehr“ übersprungen`);
  });

  await p.fall('Service Worker: Cache der VERSION, Start ohne Netz', { serviceWorker: true, fakes: false, erlaubt: [/ERR_INTERNET_DISCONNECTED|Failed to load resource/] }, async (s) => {
    const v = swVersion();
    await s.appLaden({ beispieldaten: false });
    const bereit = await s.page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 8000))]));
    p.ok(bereit, 'Service Worker aktiv');
    const caches = await s.bis(async () => {
      const k = await s.page.evaluate(() => caches.keys());
      return k.includes(`${v.cache}-app`) ? k : null;
    }, 8000);
    p.ok(caches, `Cache „${v.cache}-app“ angelegt`);
    const n = await s.page.evaluate((name) => caches.open(name).then((c) => c.keys()).then((k) => k.length), `${v.cache}-app`);
    p.ok(n > 10, `${n} Dateien im Cache`);
    await s.page.reload();
    await s.bereit();
    p.ok(await s.page.evaluate(() => Boolean(navigator.serviceWorker.controller)), 'Seite wird vom Service Worker bedient');
    await s.context.setOffline(true);
    await warte(100);
    await s.page.reload();
    await s.bereit();
    p.passt(await s.text('#inhalt'), /Willkommen|Heute/, 'App startet ohne Netz');
    await s.context.setOffline(false);
  });
}

module.exports = lauf;
if (require.main === module) alleinLaufen('ansichten', lauf);
