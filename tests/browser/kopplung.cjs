'use strict';
// Wiederverbinden nach gelöschten Browserdaten (1.12.0): die App kommt vom Imker-Server und holt sich den Schlüssel
const { alleinLaufen, TOKEN } = require('./harness.cjs');

const jetzt = Date.now();
const VOLK = { id: 'v-server-1', nummer: '7', name: 'Vom Server', status: 'aktiv', farbe: 'blau', beute: 'Zander', koenigin: {}, erstellt: jetzt, geaendert: jetzt };
// Gesicherte Geräte-Einstellungen (Handy und PC, je nach Browser-Kennung)
const GERAET = (id) => ({ id, theme: 'dunkel', sprachausgabe: true, signalton: true, sprachquelle: 'auto', inaktiveZeigen: false, erstellt: jetzt, geaendert: jetzt });

function serverApi({ konto = false, passwort = false, kopplung }) {
  return {
    // Ohne Schlüssel: nur Name, Version und ob Wiederverbinden geht; mit Schlüssel: angemeldet
    status: (_d, a) => (a.auth ? { ok: true, name: 'Testserver', version: 'test', angemeldet: true, datensaetze: 1, seq: 1, kennung: 'test', sprache: false, ki: { verfuegbar: false, modell: null } }
      : { ok: true, name: 'Testserver', version: 'test', angemeldet: false, kopplung: { konto, passwort } }),
    kopplung,
    sync: (daten) => ({ ok: true, seq: 3, uebernommen: (daten && daten.aenderungen || []).length, kennung: 'test',
      aenderungen: (daten && daten.seit) ? [] : [{ sammlung: 'voelker', datensatz: VOLK }, { sammlung: 'einstellungen', datensatz: GERAET('geraet-handy') }, { sammlung: 'einstellungen', datensatz: GERAET('geraet-pc') }] }),
  };
}

const syncEinstellungen = (s) => s.page.evaluate(async () => {
  const m = await import(new URL('js/sync.js', document.baseURI).href);
  const e = m.syncEinstellungen();
  return { url: e.url, token: e.token };
});

async function lauf(p) {
  await p.fall('Tailscale-Konto bekannt: ohne Eingabe wieder verbunden, Daten und Geräte-Einstellungen zurück', {
    imkerServer: true, api: serverApi({ konto: true, kopplung: { ok: true, token: TOKEN, name: 'Testserver' } }),
  }, async (s) => {
    await s.appLaden({ beispieldaten: false });
    const e = await s.bis(async () => { const x = await syncEinstellungen(s); return x.token ? x : null; }, 5000);
    p.gleich(e && e.token, TOKEN, 'Schlüssel vom Server übernommen');
    p.gleich(e && e.url, s.basisUrl.replace(/\/$/, ''), 'Adresse = Adresse der App');
    p.ok(await s.bis(async () => (await s.volk(7)), 5000), 'Volk vom Server ist wieder da');
    p.ok(await s.bis(() => s.page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark'), 8000), 'Farbschema „dunkel“ zurückgeholt');
    p.gleich(await s.page.locator('.dialog').count(), 0, 'keine Frage nach Sicherung oder Passwort');
    p.gleich(s.anfragenAn('/api/kopplung').length, 1, 'genau eine Kopplungs-Anfrage');
  });

  await p.fall('Passwort: falsches wird abgelehnt, richtiges verbindet', {
    imkerServer: true,
    erlaubt: [/403/],
    api: serverApi({ passwort: true, kopplung: (d) => (d && d.passwort === 'Bienen-2026' ? { ok: true, token: TOKEN, name: 'Testserver' } : { __status: 403, ok: false, fehler: 'falsch', meldung: 'Passwort falsch' }) }),
  }, async (s) => {
    await s.appLaden({ beispieldaten: false });
    const dlg = s.page.locator('.dialog', { hasText: 'Wieder mit dem Server verbinden' });
    await dlg.waitFor();
    await dlg.locator('input[type=password]').fill('falsch1');
    await dlg.getByRole('button', { name: 'Verbinden' }).click();
    await s.page.locator('.dialog', { hasText: 'Das Passwort stimmt nicht.' }).waitFor();
    p.ok(true, 'falsches Passwort: Dialog fragt erneut');
    const dlg2 = s.page.locator('.dialog', { hasText: 'Das Passwort stimmt nicht.' });
    await dlg2.locator('input[type=password]').fill('Bienen-2026');
    await dlg2.getByRole('button', { name: 'Verbinden' }).click();
    p.gleich((await s.bis(async () => { const x = await syncEinstellungen(s); return x.token ? x : null; }, 5000) || {}).token, TOKEN, 'mit Passwort verbunden');
    p.ok(await s.bis(async () => (await s.volk(7)), 5000), 'Daten wieder da');
    const posts = s.anfragenAn('/api/kopplung').map((a) => a.daten && a.daten.passwort);
    p.gleich(posts.join(','), 'falsch1,Bienen-2026', 'Passwort nur an /api/kopplung, ohne Schlüssel');
  });

  await p.fall('Nicht vom Imker-Server (z. B. anderer Hoster): beim Start keine Anfrage an /api/', async (s) => {
    await s.appLaden();
    await s.ruhe(600);
    p.gleich(s.anfragen.length, 0, 'keine /api/-Anfrage');
  });

  await p.fall('Selbst getrennt: beim nächsten Start nicht von selbst wieder verbinden', {
    imkerServer: true, api: serverApi({ konto: true, kopplung: { ok: true, token: TOKEN, name: 'Testserver' } }),
  }, async (s) => {
    await s.appLaden({ beispieldaten: false });
    await s.bis(async () => (await syncEinstellungen(s)).token, 5000);
    await s.gehe('/daten');
    await s.page.getByRole('button', { name: 'Trennen' }).click();
    await s.ruhe(300);
    await s.page.reload();
    await s.bereit();
    await s.ruhe(800);
    p.gleich((await syncEinstellungen(s)).token, '', 'bleibt getrennt');
    p.gleich(s.anfragenAn('/api/kopplung').length, 1, 'keine zweite Kopplung');
  });

  await p.fall('Daten-Ansicht: Passwort festlegen', {
    imkerServer: true, api: serverApi({ konto: true, kopplung: { ok: true, token: TOKEN, name: 'Testserver' } }),
  }, async (s) => {
    await s.appLaden({ beispieldaten: false });
    await s.bis(async () => (await syncEinstellungen(s)).token, 5000);
    await s.gehe('/daten');
    await s.page.getByText('Ohne Eingabe über Tailscale: ja').waitFor();
    await s.page.locator('input[name=kopplungPasswortNeu]').fill('kurz');
    await s.page.getByRole('button', { name: 'Passwort speichern' }).click();
    await s.page.getByText('mindestens 6 Zeichen.').waitFor();
    p.gleich(s.anfragenAn('/api/passwort').length, 0, 'zu kurz: nicht gesendet');
    await s.page.locator('input[name=kopplungPasswortNeu]').fill('Bienen-2026');
    await s.page.getByRole('button', { name: 'Passwort speichern' }).click();
    const a = await s.bis(() => s.anfragenAn('/api/passwort')[0], 3000);
    p.ok(a && a.daten.passwort === 'Bienen-2026' && a.auth === `Bearer ${TOKEN}`, 'mit Schlüssel an /api/passwort');
    await s.foto('kopplung-daten');
  });
}

module.exports = lauf;
if (require.main === module) alleinLaufen('kopplung', lauf);
