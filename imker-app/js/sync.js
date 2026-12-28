// Abgleich mit dem eigenen Server (siehe pi-server/).
//
// Ablauf: Das Gerät schickt alle lokal geänderten Datensätze und die zuletzt gesehene
// Server-Sequenznummer. Der Server speichert (neuester Stand gewinnt) und antwortet mit
// allen Datensätzen, die sich seitdem auf dem Server geändert haben.

import { SAMMLUNGEN, alle, offeneAenderungen, alsSynchronisiertMarkieren, alleAlsOffenMarkieren, uebernehme, benachrichtigen, metaLesen, metaSchreiben, beobachten, datensatzPruefen, TAG_MS } from './db.js';
import { trf } from './i18n.js';

// hinweis: Auffälligkeit des letzten Abgleichs (übersprungene Datensätze, Uhr des Geräts), sonst null
const STANDARD = { url: '', token: '', auto: true, seq: 0, zuletzt: null, fehler: null, fehlerSeit: null, hinweis: null };
let laeuft = null;
let timer = null;
let nachlauf = null; // vom automatischen Abgleich gesetzt: läuft nach jedem Abgleich, auch nach einem von Hand
const statusBeobachter = new Set();
const danach = new Set();

export function syncEinstellungen() {
  return { ...STANDARD, ...(metaLesen('sync') || {}) };
}

// Prüft die Adresse des Servers: https ist Pflicht, nur für diesen Rechner (localhost) genügt http.
export function adressePruefen(url) {
  const roh = String(url || '').trim();
  if (!roh) return { ok: false, url: '', text: 'Bitte die Adresse des Servers eingeben.' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(roh)) return { ok: false, url: roh, text: trf`Adresse muss mit https:// beginnen, z. B. https://${roh.replace(/^\/+/, '')}` };
  let u;
  try {
    u = new URL(roh);
  } catch {
    return { ok: false, url: roh, text: 'Die Adresse ist ungültig.' };
  }
  const lokal = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(lokal && u.protocol === 'http:')) return { ok: false, url: roh, text: 'Adresse muss mit https:// beginnen' };
  return { ok: true, url: trf`${u.origin}${u.pathname}`.replace(/\/+$/, ''), text: '' };
}

// Speichert die Einstellungen. Eine ungültige Adresse wird nicht gespeichert, dann kommt { ok: false, text } zurück.
export async function syncEinstellungenSpeichern(neu) {
  const alt = syncEinstellungen();
  const wert = { ...alt, ...neu };
  wert.url = String(wert.url || '').trim().replace(/\/+$/, '');
  if (wert.url) {
    const adresse = adressePruefen(wert.url);
    if (!adresse.ok) return { ok: false, text: adresse.text };
    wert.url = adresse.url;
  }
  // Neuer Server → von vorn abgleichen und den ganzen Bestand senden
  if (wert.url !== alt.url) { wert.seq = 0; wert.fehlerSeit = null; wert.hinweis = null; }
  await metaSchreiben('sync', wert);
  if (wert.url && wert.url !== alt.url) await alleAlsOffenMarkieren();
  melden();
  return wert;
}

export function syncAktiv() {
  const s = syncEinstellungen();
  return Boolean(s.url && s.token);
}

export function syncStatus() {
  const s = syncEinstellungen();
  if (!s.url || !s.token) return { zustand: 'aus', text: 'Kein Server eingerichtet' };
  if (laeuft) return { zustand: 'laeuft', text: 'Gleiche ab …' };
  const offen = offeneAenderungen().length;
  if (s.fehler) return { zustand: 'fehler', text: s.fehler, offen };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { zustand: 'offline', text: 'Offline – Abgleich folgt', offen };
  if (offen) return { zustand: 'offen', text: trf`${offen} Änderung${offen === 1 ? '' : 'en'} noch nicht abgeglichen`, offen };
  return { zustand: 'ok', text: s.zuletzt ? 'Abgeglichen' : 'Bereit', offen };
}

// Läuft nach jedem geglückten Abgleich (z. B. Fotos hochladen)
export function nachAbgleich(fn) {
  danach.add(fn);
}

export function beiStatus(fn) {
  statusBeobachter.add(fn);
  return () => statusBeobachter.delete(fn);
}

function melden() {
  const st = syncStatus();
  for (const fn of statusBeobachter) fn(st);
}

function kopf(token) {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

// Keine Weiterleitungen: Der Zugangsschlüssel geht nur an die eingestellte Adresse
async function anfrage(url, opts, ms = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal, cache: 'no-store', redirect: 'error' });
  } finally {
    clearTimeout(t);
  }
}

class AntwortFehler extends Error {
  constructor(text) {
    super(text);
    this.name = 'AntwortFehler';
  }
}

const zaehler = (x) => Number.isSafeInteger(x) && x >= 0;

// Antwort von /api/sync lesen und prüfen, bevor etwas davon gespeichert wird
async function antwortLesen(res) {
  let antwort;
  try {
    antwort = await res.json();
  } catch (err) {
    // JSON, das sich nicht lesen lässt (z. B. NaN vom Server): Der Server ist da, seine Daten sind beschädigt
    const typ = res.headers && typeof res.headers.get === 'function' ? res.headers.get('Content-Type') || '' : '';
    if (/json/i.test(typ)) throw new AntwortFehler('Der Server hat beschädigte Daten geschickt – bitte das Protokoll des Servers prüfen.');
    throw err;
  }
  const ok = antwort && typeof antwort === 'object' && !Array.isArray(antwort) && zaehler(antwort.seq)
    && (antwort.aenderungen === undefined || Array.isArray(antwort.aenderungen))
    && (antwort.uebernommen === undefined || zaehler(antwort.uebernommen))
    && (antwort.kennung === undefined || antwort.kennung === null || (typeof antwort.kennung === 'string' && antwort.kennung.length <= 100));
  if (!ok) throw new AntwortFehler('Der Server hat eine ungültige Antwort geschickt – bitte den Server aktualisieren.');
  return antwort;
}

// Uhr des Servers aus dem Date-Kopf (lesbar, wenn die App vom Server kommt), sonst 0
function serverZeit(res) {
  try {
    const t = res && res.headers && typeof res.headers.get === 'function' ? Date.parse(res.headers.get('Date') || '') : NaN;
    return Number.isFinite(t) ? t : 0;
  } catch {
    return 0;
  }
}

function fehlertext(err, res) {
  if (res && (res.status === 401 || res.status === 403)) return 'Zugangsschlüssel falsch – bitte in den Einstellungen prüfen.';
  if (res && [404, 405, 501].includes(res.status)) return 'Unter dieser Adresse läuft kein Imker-Server.';
  if (res) return trf`Server antwortet mit Fehler ${res.status}.`;
  // Speichern auf dem Gerät fehlgeschlagen – der Server war erreichbar
  if (err && (err.name === 'SpeicherFehler' || err.name === 'AntwortFehler')) return err.message;
  if (err && err.name === 'AbortError') return 'Server antwortet nicht (Zeitüberschreitung).';
  // Antwort ist kein JSON: dort läuft eine andere Webseite
  if (err && err.name === 'SyntaxError') return 'Unter dieser Adresse läuft kein Imker-Server.';
  return 'Server nicht erreichbar (Tailscale an?).';
}

// Prüft Adresse und Schlüssel, ohne Daten zu übertragen.
export async function verbindungTesten(url, token) {
  const adresse = adressePruefen(url);
  if (!adresse.ok) return { ok: false, text: adresse.text };
  const basis = adresse.url;
  let res;
  try {
    res = await anfrage(`${basis}/api/status`, { headers: kopf(token) }, 8000);
    if (!res.ok) return { ok: false, text: fehlertext(null, res) };
    const info = await res.json();
    if (!info.angemeldet) return { ok: false, text: 'Server erreichbar, aber der Zugangsschlüssel passt nicht.' };
    kiStatusMerken(info);
    return { ok: true, text: trf`Verbunden mit ${info.name || 'Imker-Server'} (Version ${info.version}, ${info.datensaetze} Datensätze).`, info };
  } catch (err) {
    return { ok: false, text: fehlertext(err) };
  }
}

// ---------------------------------------------------------------------------
// Wiederverbinden nach gelöschten Browserdaten (1.12.0)
// ---------------------------------------------------------------------------
// Die App kommt vom eigenen Server: Die Adresse ist die der Seite. Den Schlüssel gibt der Server
// ohne Eingabe an bekannte Tailscale-Konten oder gegen das eigene Passwort heraus.

// Kommt diese Seite vom Imker-Server? Nur dann /api/ fragen (auf anderen Hostern gäbe es 404 in der Konsole).
// null: nicht vom Imker-Server oder nicht erreichbar, sonst { basis, name, konto, passwort }
export async function kopplungPruefen(ms = 5000) {
  let basis;
  try {
    basis = new URL('./', document.baseURI).href.replace(/\/+$/, '');
  } catch {
    return null;
  }
  const adresse = adressePruefen(basis);
  if (!adresse.ok) return null;
  try {
    const seite = await anfrage(`${adresse.url}/`, { method: 'HEAD' }, ms);
    if (!seite.ok || seite.headers.get('X-Imker-Server') !== '1') return null;
    const res = await anfrage(`${adresse.url}/api/status`, {}, ms);
    const info = res.ok ? await res.json() : null;
    if (!info || info.ok !== true) return null;
    const k = info.kopplung && typeof info.kopplung === 'object' ? info.kopplung : {};
    return { basis: adresse.url, name: typeof info.name === 'string' ? info.name.slice(0, 100) : 'Imker-Server', konto: k.konto === true, passwort: k.passwort === true };
  } catch {
    return null;
  }
}

// Holt den Schlüssel (ohne Passwort: über das Tailscale-Konto) und richtet den Abgleich ein.
// { ok, text, fehler } – fehler: 'falsch', 'gesperrt', 'unbekannt', 'kein_passwort', 'netz'
export async function wiederverbinden(k, passwort = null) {
  let res;
  let d = {};
  try {
    res = passwort
      ? await anfrage(`${k.basis}/api/kopplung`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passwort }) }, 10000)
      : await anfrage(`${k.basis}/api/kopplung`, {}, 10000);
    d = await res.json().catch(() => ({}));
  } catch (err) {
    return { ok: false, fehler: 'netz', text: fehlertext(err) };
  }
  if (!res.ok || typeof d.token !== 'string' || !d.token) {
    const texte = { falsch: 'Das Passwort stimmt nicht.', gesperrt: d.meldung || 'Zu viele Versuche – bitte später erneut.', unbekannt: 'Dieses Gerät ist dem Server nicht bekannt.', kein_passwort: 'Auf dem Server ist kein Passwort festgelegt.' };
    return { ok: false, fehler: d.fehler || 'netz', text: texte[d.fehler] || fehlertext(null, res) };
  }
  const g = await syncEinstellungenSpeichern({ url: k.basis, token: d.token, auto: true, fehler: null });
  if (g.ok === false) return { ok: false, fehler: 'adresse', text: g.text };
  await metaSchreiben('kopplungAus', false);
  return { ok: true, text: trf`Wieder verbunden mit ${d.name || k.name || 'Imker-Server'}.` };
}

// Wer die Verbindung selbst trennt, wird beim nächsten Start nicht wieder verbunden
export function kopplungAus() {
  return metaLesen('kopplungAus') === true;
}

// Eigenes Passwort fürs Wiederverbinden festlegen (null entfernt es); braucht die bestehende Verbindung
export async function passwortSetzen(passwort) {
  const s = syncEinstellungen();
  const adresse = adressePruefen(s.url);
  if (!adresse.ok || !s.token) return { ok: false, text: 'Erst mit dem Server verbinden.' };
  try {
    const res = await anfrage(`${adresse.url}/api/passwort`, { method: 'POST', headers: kopf(s.token), body: JSON.stringify({ passwort }) }, 10000);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, text: d.fehler || fehlertext(null, res) };
    return { ok: true, passwort: d.passwort === true };
  } catch (err) {
    return { ok: false, text: fehlertext(err) };
  }
}

// Kurzer Statusabruf mit den gespeicherten Einstellungen (z. B. ob Whisper auf dem Server läuft); null, wenn der Server nicht antwortet
export async function piStatus(ms = 4000) {
  const s = syncEinstellungen();
  const adresse = adressePruefen(s.url);
  if (!adresse.ok || !s.token) return null;
  let info = null;
  try {
    const res = await anfrage(`${adresse.url}/api/status`, { headers: kopf(s.token) }, ms);
    info = res.ok ? await res.json() : null;
  } catch { /* nicht erreichbar */ }
  const ok = info && typeof info === 'object' && info.angemeldet ? info : null;
  kiStatusMerken(ok);
  return ok;
}

// KI-Deutung auf dem Server laut letztem /api/status; erreichbar: null = noch nicht gefragt
// hintergrund: der Server deutet Diktate selbst (1.9.0) – gemerkt, damit es am Stand auch ohne Netz gilt
const HINTERGRUND_KEY = 'imker-ki-hintergrund';
function hintergrundGemerkt() {
  try { return localStorage.getItem(HINTERGRUND_KEY) === '1'; } catch (err) { return false; }
}
let kiStand = { erreichbar: null, verfuegbar: false, modell: null, hintergrund: hintergrundGemerkt(), offen: 0, zeit: 0 };
export function kiStatus() {
  return { ...kiStand };
}
export function kiStatusMerken(info, { verfuegbar } = {}) {
  if (verfuegbar !== undefined) kiStand = { ...kiStand, verfuegbar: Boolean(verfuegbar), zeit: Date.now() };
  else if (!info) kiStand = { ...kiStand, erreichbar: false, zeit: Date.now() };
  else {
    const ki = info.ki && typeof info.ki === 'object' ? info.ki : {};
    const hintergrund = ki.hintergrund === true;
    try { localStorage.setItem(HINTERGRUND_KEY, hintergrund ? '1' : '0'); } catch (err) { /* nur Komfort */ }
    kiStand = { erreichbar: true, verfuegbar: ki.verfuegbar === true, modell: typeof ki.modell === 'string' ? ki.modell.slice(0, 100) : null,
      hintergrund, offen: Number.isSafeInteger(ki.offen) && ki.offen > 0 ? ki.offen : 0, zeit: Date.now() };
  }
}

export async function synchronisieren({ still = false } = {}) {
  if (laeuft) return laeuft;
  const s = syncEinstellungen();
  if (!s.url || !s.token) return { ok: false, text: 'Kein Server eingerichtet.' };
  // Ungültige Adresse: kein Netzwerkzugriff und kein Fehlerzustand im Kopf
  const adresse = adressePruefen(s.url);
  if (!adresse.ok) return { ok: false, text: adresse.text };
  laeuft = (async () => {
    melden();
    let res;
    try {
      const gesendet = new Set();
      let empfangen = 0;
      // Datensätze vom Server, die datensatzPruefen ablehnt (falsche Typen, Zeitstempel unplausibel oder in der Zukunft)
      let uebersprungen = 0;
      let uhrAbweichung = 0;
      for (let runde = 0; runde < 2; runde += 1) {
        const stand = syncEinstellungen();
        const offen = offeneAenderungen();
        const liste = offen.map(({ sammlung, id, datensatz }) => ({ sammlung, id, geaendert: datensatz.geaendert || 0 }));
        res = await anfrage(`${s.url}/api/sync`, {
          method: 'POST',
          headers: kopf(s.token),
          // _sync ist nur gerätelokal und geht nicht an den Server
          body: JSON.stringify({ seit: stand.seq || 0, aenderungen: offen.map(({ sammlung, datensatz: { _sync, ...datensatz } }) => ({ sammlung, datensatz })) }),
        });
        if (!res.ok) throw new Error('http');
        let antwort = await antwortLesen(res);
        await alsSynchronisiertMarkieren(liste);
        for (const g of liste) gesendet.add(`${g.sammlung}/${g.id}`);
        // Server zurückgesetzt (andere Kennung oder kleinere seq): von vorn abgleichen und alles erneut senden
        const zuruecksetzen = async () => {
          await metaSchreiben('sync', { ...syncEinstellungen(), seq: 0, kennung: antwort.kennung || stand.kennung || null });
          await alleAlsOffenMarkieren();
        };
        const kennungNeu = Boolean(antwort.kennung && stand.kennung && antwort.kennung !== stand.kennung);
        if (runde === 0 && kennungNeu) { await zuruecksetzen(); continue; }
        // Jede übernommene Änderung erhöht die seq des Servers um eins
        const uebernommen = antwort.uebernommen || 0;
        if (antwort.kennung && antwort.kennung !== stand.kennung) await metaSchreiben('sync', { ...syncEinstellungen(), kennung: antwort.kennung });
        // Große Bestände liefert der Server seitenweise; seq geht dabei nur vorwärts
        let seit = stand.seq || 0;
        for (let seite = 0; seite < 500; seite += 1) {
          if ((seite > 0 && antwort.seq < seit) || (antwort.mehr && antwort.seq <= seit)) throw new AntwortFehler('Der Server hat eine ungültige Antwort geschickt (Sequenznummer) – bitte erneut abgleichen.');
          // Zeitstempel bis einen Tag nach der Uhr des Servers gelten noch, auch wenn die Uhr dieses Geräts nachgeht
          const piUhr = serverZeit(res);
          if (piUhr) uhrAbweichung = Date.now() - piUhr;
          const jetzt = Math.max(Date.now(), piUhr);
          for (const a of antwort.aenderungen || []) {
            const sammlung = a && a.sammlung;
            if (!SAMMLUNGEN.includes(sammlung)) continue;
            const grund = datensatzPruefen(sammlung, a.datensatz, { jetzt });
            if (grund) {
              uebersprungen += 1;
              console.warn('Datensatz vom Server nicht übernommen:', sammlung, a.datensatz && a.datensatz.id, grund);
            } else if (await uebernehme(sammlung, a.datensatz, { jetzt })) empfangen += 1;
          }
          await metaSchreiben('sync', { ...syncEinstellungen(), seq: antwort.seq });
          if (!antwort.mehr) break;
          seit = antwort.seq;
          res = await anfrage(`${s.url}/api/sync`, { method: 'POST', headers: kopf(s.token), body: JSON.stringify({ seit, aenderungen: [] }) });
          if (!res.ok) throw new Error('http');
          antwort = await antwortLesen(res);
        }
        // Nach der letzten Seite ist antwort.seq der Stand des Servers. Ohne Reset ist er mindestens
        // die bekannte seq plus die eben übernommenen Änderungen.
        if (runde === 0 && antwort.seq < (stand.seq || 0) + uebernommen) { await zuruecksetzen(); continue; }
        break;
      }
      // Bleibt stehen, bis ein von Hand gestarteter Abgleich ohne Auffälligkeiten läuft
      const hinweise = [
        uebersprungen ? trf`${uebersprungen} ${uebersprungen === 1 ? 'Datensatz' : 'Datensätze'} vom Server ${uebersprungen === 1 ? 'war' : 'waren'} ungültig und nicht übernommen (falsche Feldtypen oder Zeitstempel in der Zukunft).` : '',
        Math.abs(uhrAbweichung) > TAG_MS ? 'Die Uhr dieses Geräts weicht um mehr als einen Tag von der des Servers ab – bitte Datum und Uhrzeit prüfen.' : '',
      ].filter(Boolean);
      const hinweis = hinweise.length ? hinweise.join(' ') : still ? syncEinstellungen().hinweis || null : null;
      await metaSchreiben('sync', { ...syncEinstellungen(), zuletzt: new Date().toISOString(), fehler: null, fehlerSeit: null, hinweis });
      return { ok: true, gesendet: gesendet.size, empfangen, uebersprungen, text: trf`${gesendet.size} gesendet, ${empfangen} empfangen.${hinweise.length ? trf` ${hinweise.join(' ')}` : ''}` };
    } catch (err) {
      const text = fehlertext(err.message === 'http' ? null : err, err.message === 'http' ? res : null);
      // fehlerSeit merkt auch stille Fehlschläge – nach einem Tag erscheint ein Hinweis auf Heute.
      // Ein Speicherfehler auf dem Gerät ist kein Verbindungsproblem und setzt fehlerSeit nicht.
      try {
        const speicher = err && err.name === 'SpeicherFehler';
        const fehlerSeit = speicher ? syncEinstellungen().fehlerSeit : syncEinstellungen().fehlerSeit || new Date().toISOString();
        if (!still || (res && res.status === 401)) await metaSchreiben('sync', { ...syncEinstellungen(), fehler: text, fehlerSeit });
        else await metaSchreiben('sync', { ...syncEinstellungen(), fehlerSeit });
      } catch (err2) {
        console.warn('Abgleich-Status nicht gespeichert', err2);
      }
      return { ok: false, text };
    }
  })();
  let ergebnis;
  try {
    ergebnis = await laeuft;
    return ergebnis;
  } finally {
    laeuft = null;
    melden();
    // Ansichten erst nach Ende des Abgleichs auffrischen
    if (ergebnis && ergebnis.empfangen) benachrichtigen();
    if (ergebnis && ergebnis.ok) for (const fn of danach) fn();
    if (nachlauf) nachlauf(ergebnis);
  }
}

// Wann nach einem Abgleich von selbst der nächste folgt (ms, null = erst bei der nächsten Änderung).
// Fehlgeschlagen: in größer werdenden Abständen wieder – „online“ meldet der Browser nicht, wenn nur Tailscale oder der
// Server weg war. Geklappt: gleich noch einmal, wenn währenddessen etwas geändert wurde (der laufende Abgleich nahm es
// nicht mehr mit), und jede Minute, solange der Server noch Diktate deutet (sonst käme das Ergebnis erst beim nächsten Öffnen).
const WIEDERHOLEN_MS = [30000, 60000, 120000, 300000];
export function naechsterAbgleich({ ok, fehlversuche = 0, offen = 0, diktateOffen = 0 }) {
  if (!offen && !diktateOffen) return null;
  if (!ok) return WIEDERHOLEN_MS[Math.min(Math.max(fehlversuche, 1), WIEDERHOLEN_MS.length) - 1];
  return offen ? 4000 : 60000;
}

// Automatischer Abgleich: beim Start, nach Änderungen (gebündelt) und wenn das Netz zurückkommt.
export function autoSyncStarten() {
  let fehlversuche = 0;
  const planen = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const s = syncEinstellungen();
      if (s.auto && s.url && s.token && navigator.onLine !== false) synchronisieren({ still: true });
    }, ms);
  };
  nachlauf = (r) => {
    const ok = Boolean(r && r.ok);
    fehlversuche = ok ? 0 : fehlversuche + 1;
    // Im Hintergrund nicht weiterfragen: beim Zurückkommen gleicht „visibilitychange“ ab
    if (document.visibilityState === 'hidden') return;
    const ms = naechsterAbgleich({ ok, fehlversuche, offen: offeneAenderungen().length, diktateOffen: alle('diktate').filter((d) => d.status === 'offen').length });
    if (ms !== null) planen(ms);
  };
  beobachten(({ art }) => { if (art !== 'extern') { melden(); planen(4000); } });
  window.addEventListener('online', () => planen(500));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') planen(800); });
  planen(1500);
}
