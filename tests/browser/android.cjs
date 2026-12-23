'use strict';
// Die Web-App in der Android-App (1.13.0): Brücke window.HiveWhisperApp (android-app/…/AppBruecke.java)
const { alleinLaufen } = require('./harness.cjs');

const android = (s) => s.page.evaluate(() => window.__android);

async function lauf(p) {
  await p.fall('Android-App: Leistenfarbe, Version, keine Browser-Hinweise', { androidApp: true }, async (s) => {
    await s.appLaden();
    p.ok(await s.bis(async () => (await android(s)).farben.includes('#e6e9ef'), 3000), 'helle Leistenfarbe an Android gemeldet');
    await s.gehe('/mehr');
    await s.page.getByText('Android-App 1.0.0').waitFor();
    p.ok(true, 'Version der Android-App unter Mehr');
    await s.gehe('/sprache');
    await s.page.getByText('Was die App versteht').waitFor();
    p.gleich(await s.page.getByText('Android & Samsung').count(), 0, 'kein Abschnitt „Android & Samsung“ (Chrome-Tipps)');
    await s.gehe('/einstellungen');
    await s.ruhe(200);
    p.gleich(await s.page.getByText('App auf dem Startbildschirm').count(), 0, 'kein Hinweis „App installieren“');
  });

  await p.fall('Android-App: Sicherung landet über Android in Download/HiveWhisper', { androidApp: true }, async (s) => {
    await s.appLaden();
    await s.gehe('/daten');
    await s.page.getByRole('button', { name: 'Sicherung herunterladen' }).click();
    const g = await s.bis(async () => (await android(s)).gespeichert[0], 3000);
    p.ok(g && /\.json$/.test(g.name) && g.art === 'application/json', 'Dateiname und Art an Android');
    const inhalt = g ? JSON.parse(Buffer.from(g.base64, 'base64').toString('utf8')) : null;
    p.ok(inhalt && JSON.stringify(inhalt).includes('voelker'), 'Inhalt ist die Sicherung');
    p.ok(await s.toast(/Gespeichert unter Download\/HiveWhisper\//), 'Meldung mit Speicherort');
    await s.page.locator('.toast-aktion', { hasText: 'Teilen' }).click();
    p.gleich((await android(s)).geteilt, 1, 'Knopf „Teilen“ in der Meldung gibt die Datei an Android');
  });

  await p.fall('Android-App: tägliche Erinnerung einschalten, Erlaubnis, Probe, Aufgaben an Android', { androidApp: true }, async (s) => {
    await s.appLaden();
    // Erst ohne, nach den Beispieldaten mit Aufgaben – die Liste geht auch bei ausgeschalteter Erinnerung mit (Widget)
    const ausAmStart = await s.bis(async () => (await android(s)).erinnerungen.find((e) => e.aufgaben.length > 0), 3000);
    p.ok(ausAmStart && ausAmStart.an === false && !ausAmStart.server, 'Erinnerung aus: Aufgaben fürs Widget gemeldet, kein Serverzugang');
    await s.gehe('/einstellungen');
    await s.page.getByText('Erinnerung aufs Handy').waitFor();
    await s.page.getByText('Tägliche Erinnerung:').click();
    await s.page.getByLabel('Uhrzeit der Erinnerung').selectOption('07:00');
    await s.page.getByRole('button', { name: 'Speichern' }).click();
    await s.toast(/Einstellungen gespeichert/);
    const a = await android(s);
    p.ok(a.erlaubt === true, 'Erlaubnis für Benachrichtigungen angefragt');
    const letzte = a.erinnerungen.at(-1);
    p.ok(letzte && letzte.an === true && letzte.zeit === '07:00', 'an Android: an, 07:00');
    p.ok(letzte && letzte.aufgaben.length > 0 && letzte.aufgaben.every((z) => /^\d{4}-\d{2}-\d{2}$/.test(z.datum) && z.text), 'offene Aufgaben mit Datum und Text');
    p.gleich(await s.page.evaluate(async () => (await import(new URL('js/kern.js', document.baseURI).href)).geraet().erinnerung), true, 'Einstellung gespeichert');
    await s.gehe('/einstellungen');
    await s.page.getByRole('button', { name: 'Probe-Erinnerung' }).click();
    await s.toast(/Erinnerung gezeigt|keine Aufgabe fällig/);
    p.gleich((await android(s)).probe, 1, 'Probe-Erinnerung ausgelöst');
  });

  await p.fall('Android-App 1.0.0 ohne Erinnerungen: Hinweis auf neue Version', { androidApp: true }, async (s) => {
    await s.context.addInitScript({ content: 'delete window.HiveWhisperApp.erinnerungen;' });
    await s.appLaden();
    await s.gehe('/einstellungen');
    await s.page.getByText('ab Version 1.1.0').waitFor();
    p.ok(true, 'Hinweis „ab Version 1.1.0“');
    p.gleich(await s.page.getByRole('button', { name: 'Probe-Erinnerung' }).count(), 0, 'kein Probe-Knopf');
  });

  await p.fall('Android-App: ohne Server erkennt das Handy die Sprache (Etappe 3)', { androidApp: true }, async (s) => {
    await s.appLaden();
    await s.gehe('/einstellungen');
    await s.page.getByText('Erkennung des Handys').first().waitFor();
    p.ok(await s.page.getByText('auch ohne Netz').count() > 0, 'Einstellungen: Handy-Erkennung ohne Netz genannt');
    p.ok(await s.page.getByRole('button', { name: 'Handy' }).count() > 0 || await s.page.getByText('Handy', { exact: true }).count() > 0, 'Quelle heißt „Handy“ statt „Browser“');
    await s.gehe('/heute');
    await s.page.locator('#mikro').click();
    const start = await s.bis(async () => (await android(s)).sprachStarts.length > 0, 4000);
    p.ok(start, 'Mikrofon startet die Erkennung des Handys');
    p.ok(await s.bis(async () => (await s.page.locator('body').innerText()).includes('30'), 4000), 'erkannter Satz kommt im Sprach-Fenster an');
  });

  await p.fall('Android-App 1.7.0: Sprachnachricht geht an Android (lädt auch bei geschlossener App hoch), Ergebnis wird abgeholt', { androidApp: true,
    api: { status: { ok: true, angemeldet: true, name: 'Testserver', version: 'test', sprache: true, ki: { verfuegbar: false } }, sprache: { ok: true, text: 'falsch: die Web-App darf nicht selbst senden' } } }, async (s) => {
    await s.appLaden({ sync: true });
    await s.page.locator('#mikro').click();
    await s.page.locator('#sprach-wurzel .sprach-blatt').waitFor();
    p.ok(await s.bis(async () => /blauen Pfeil/.test(await s.text('#sprach-wurzel .sprach-tipp')), 3000), 'Aufnahme läuft');
    await s.ruhe(400);
    await s.page.locator('#sprach-wurzel .tipp-zeile button[type="submit"]').click();
    p.ok(await s.bis(() => s.page.locator('#sprach-wurzel').isHidden(), 3000), 'Fenster zu');
    const abgaben = await s.bis(async () => { const a = await s.page.evaluate(() => window.__android.abgaben); return a.length ? a : null; }, 3000);
    p.ok(abgaben && abgaben.length === 1 && abgaben[0].laenge > 0 && abgaben[0].token && /api|\/\//.test(abgaben[0].url), 'Aufnahme mit Adresse und Schlüssel an Android übergeben', JSON.stringify(abgaben));
    await s.ruhe(500);
    p.gleich(s.anfragenAn('/api/sprache').length, 0, 'die Web-App sendet nicht selbst');
    // Android meldet: erkannt (wie der Job nach dem Hochladen)
    await s.page.evaluate((id) => { Object.assign(window.__android.ablage[id], { zustand: 'erkannt', text: 'Volk 2 wiegt 30 Kilo' }); window.dispatchEvent(new CustomEvent('hivewhisper-sprachstand')); }, abgaben[0].id);
    await s.toast(/Sprachnachricht erkannt/);
    p.ok(await s.bis(async () => (await s.page.evaluate(() => window.__android.quittiert)).length === 1, 3000), 'Ergebnis abgeholt und bei Android quittiert');
    await s.gehe('/aufgaben');
    const abschnittSN = s.page.locator('#inhalt .abschnitt', { hasText: 'Sprachnachrichten' });
    await abschnittSN.locator('button', { hasText: /^Bearbeiten$/ }).waitFor();
    p.passt(await abschnittSN.innerText(), /Volk 2 wiegt 30 Kilo/, 'unter Aufgaben zum Bearbeiten');
  });

  await p.fall('Browser ohne Android-App: keine Brücke, alles wie bisher', async (s) => {
    await s.appLaden();
    await s.gehe('/mehr');
    await s.ruhe(200);
    p.gleich(await s.page.getByText(/Android-App/).count(), 0, 'keine Android-Version');
  });
}

module.exports = lauf;
if (require.main === module) alleinLaufen('android', lauf);
