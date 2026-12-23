// Sprachnachrichten im Hintergrund erkennen (Warteschlange).
//
// Im Sprach-Fenster wird nach dem Sprechen nicht mehr auf Whisper gewartet: Die Aufnahme landet hier, das Fenster ist
// sofort frei für die nächste Ansage. Erkannt wird im Hintergrund, eine Aufnahme nach der anderen – ohne Netz, sobald
// der Server wieder erreichbar ist. Erkannte Nachrichten warten im Sprach-Fenster auf „Übernehmen“ (dort wird der Text
// gedeutet wie sonst auch) – gespeichert wird also weiterhin nichts ohne Bestätigung.
//
// Die Aufnahmen liegen in einer eigenen kleinen Datenbank des Browsers (nicht in den Imkerdaten, nicht im Abgleich):
// Sie bleiben nur auf diesem Gerät und überstehen das Schließen der App.
//
// In der Android-App (ab 1.7.0) schickt nicht die Web-App, sondern Android: Jede Aufnahme wird übergeben (android:
// true), Android lädt sie auch bei geschlossener App hoch und hebt das Ergebnis auf; hier wird es nur abgeholt
// (beim Start, beim Zurückkommen, auf das Ereignis „hivewhisper-sprachstand“ und alle 30 s, solange etwas wartet).
// Die Aufnahme bleibt hier gespeichert, bis das Ergebnis da ist – verliert Android sie, wird sie neu übergeben.
//
// Zustände: wartet → erkannt | leer (nichts gehört) | fehler (Server lehnt die Aufnahme ab)
// Ereignis bei jeder Änderung: window „sprachwarte“ (detail.neuErkannt: so viele sind gerade fertig geworden)

import { anPiAuftrag, anPiSenden, serverErkennung, PI_BESCHAEFTIGT, PI_ERKENNEN_MS } from './sprache.js';
import { piStatus, syncEinstellungen } from './sync.js';
import { androidSprachHochladenMoeglich, androidSprachAbgeben, androidSprachStand, androidSprachQuittieren, androidSprachJetzt } from './android.js';

const DB_NAME = 'imker-sprachnachrichten';
const SAMMLUNG = 'nachrichten';
const NEU_VERSUCHEN_MS = 60 * 1000;
const LEER_WEG_MS = 7 * 24 * 60 * 60 * 1000;
const ANDROID_ABHOLEN_MS = 30 * 1000;

let dbVersprechen = null;
let liste = [];          // alle Nachrichten, nach Zeit sortiert (Kopie der Datenbank für die Anzeige)
let geladen = null;
let laeuft = false;
let aktuell = null;      // id der Nachricht, die gerade erkannt wird
let phase = null;        // 'pruefen' (ist der Server da?) | 'senden' (Whisper rechnet)
let abbruch = null;      // AbortController des laufenden Versuchs
let nochmal = false;     // „Jetzt senden“ während eines Versuchs: danach gleich neu
let sendenSeit = 0;      // seit wann Whisper an der laufenden Aufnahme rechnet
let bald = false;        // Server war beschäftigt (rechnet noch eine andere Aufnahme): schon in 10 s wieder
let uhr = 0;
const ausgeliehen = new Set(); // gerade im Sprach-Fenster zum Bearbeiten offen: nicht in den Listen

function oeffnen() {
  if (!dbVersprechen) {
    dbVersprechen = new Promise((fertig, fehler) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(SAMMLUNG, { keyPath: 'id' });
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { dbVersprechen = null; };
        db.onversionchange = () => { db.close(); dbVersprechen = null; };
        fertig(db);
      };
      req.onerror = () => { dbVersprechen = null; fehler(req.error); };
    });
  }
  return dbVersprechen;
}

async function schreiben(modus, arbeit) {
  const db = await oeffnen();
  return new Promise((fertig, fehler) => {
    const tx = db.transaction(SAMMLUNG, modus);
    const ergebnis = arbeit(tx.objectStore(SAMMLUNG));
    tx.oncomplete = () => fertig(ergebnis && 'result' in ergebnis ? ergebnis.result : undefined);
    tx.onerror = () => fehler(tx.error);
    tx.onabort = () => fehler(tx.error || new Error('abgebrochen'));
  });
}

function melden(neuErkannt = 0) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('sprachwarte', { detail: { neuErkannt } }));
}

// Einmal beim Start: gespeicherte Nachrichten laden und Wartende gleich losschicken
export function sprachwarteLaden() {
  if (!geladen) {
    geladen = schreiben('readonly', (s) => s.getAll())
      .then((alle) => { liste = (alle || []).sort((a, b) => a.zeit - b.zeit); })
      // „Nichts erkannt“ nach einer Woche von selbst wegräumen – da ist nichts zu bearbeiten
      .then(() => Promise.all(liste.filter((n) => n.zustand === 'leer' && Date.now() - n.zeit > LEER_WEG_MS).map((n) => sprachNachrichtLoeschen(n.id))))
      .catch(() => { liste = []; })
      .then(() => {
        melden();
        abarbeiten();
        if (typeof window !== 'undefined') window.addEventListener('online', () => abarbeiten());
        if (typeof window !== 'undefined') window.addEventListener('hivewhisper-sprachstand', () => abarbeiten());
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') abarbeiten(); });
      });
  }
  return geladen;
}

// Alle Nachrichten (neueste zuletzt) – für die Anzeige
export function sprachNachrichten() {
  return liste.filter((n) => !ausgeliehen.has(n.id)).map((n) => ({ ...n, laeuft: n.id === aktuell,
    phase: n.id === aktuell ? phase : n.android && n.zustand === 'wartet' ? 'android' : null }));
}

// Wie viele warten auf „Übernehmen“ oder eine Entscheidung (für die Zahl am Mikrofon)
export function sprachNachrichtenOffen() {
  return liste.filter((n) => n.zustand !== 'wartet' && !ausgeliehen.has(n.id)).length;
}

export function sprachNachrichtenWartend() {
  return liste.filter((n) => n.zustand === 'wartet').length;
}

// Neue Aufnahme ablegen und (wenn möglich) gleich erkennen lassen. volkId: Volk, für das das Fenster offen war
export async function aufnahmeAblegen({ blob, volkId = null }) {
  await sprachwarteLaden();
  const n = { id: `sn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, zeit: Date.now(), blob, volkId, zustand: 'wartet', text: '', fehler: '' };
  await schreiben('readwrite', (s) => s.put(n));
  liste.push(n);
  melden();
  abarbeiten();
  return n.id;
}

// „Bearbeiten“: die Nachricht ist im Sprach-Fenster offen. Erst wenn dort etwas gespeichert wurde, wird sie gelöscht
// (sprachNachrichtErledigt); wird das Fenster ohne Speichern geschlossen, kommt sie zurück (sprachNachrichtZurueck).
// Nur im Speicher gemerkt: nach einem Neustart der App ist sie in jedem Fall wieder da.
export function sprachNachrichtAusleihen(id) {
  ausgeliehen.add(id);
  melden();
}

export function sprachNachrichtZurueck(id) {
  if (ausgeliehen.delete(id)) melden();
}

export async function sprachNachrichtErledigt(id) {
  ausgeliehen.delete(id);
  await sprachNachrichtLoeschen(id);
}

export async function sprachNachrichtLoeschen(id) {
  await schreiben('readwrite', (s) => s.delete(id));
  liste = liste.filter((n) => n.id !== id);
  melden();
}

// Abgelehnte Aufnahme nochmal versuchen
export async function sprachNachrichtNochmal(id) {
  await aendern(id, { zustand: 'wartet', fehler: '' });
  abarbeiten();
}

async function aendern(id, neu) {
  const n = liste.find((x) => x.id === id);
  if (!n) return;
  Object.assign(n, neu);
  await schreiben('readwrite', (s) => s.put(n)).catch(() => {});
}

// Fehler, bei denen ein neuer Versuch mit derselben Aufnahme nichts bringt (Server lehnt sie ab).
// Alles andere (kein Netz, Zeitüberschreitung, Server beschäftigt, Schlüssel falsch) wird später wiederholt.
export function fehlerDauerhaft(meldung) {
  return /\((?:400|413|415|422)\)|keine Spracherkennung \(Whisper\)/.test(String(meldung || ''));
}

// Wartende Aufnahmen nacheinander an Whisper schicken. Klappt es nicht, in einer Minute wieder (und bei „online“,
// beim Zurückkommen in die App, bei jeder neuen Aufnahme).
export async function abarbeiten() {
  clearTimeout(uhr);
  if (androidSprachHochladenMoeglich()) { await mitAndroid(); return; }
  if (laeuft || !liste.some((n) => n.zustand === 'wartet')) return;
  // navigator.onLine wird hier bewusst nicht geprüft: Es kann „offline“ melden, obwohl der eigene Server übers Tailnet
  // erreichbar ist (z. B. wenn ein Netz die Prüfung von Android nicht besteht). Ohne Netz scheitert der Versuch schnell.
  if (!serverErkennung()) { spaeter(); return; }
  laeuft = true;
  let erkannt = 0;
  try {
    for (;;) {
      const n = liste.find((x) => x.zustand === 'wartet');
      if (!n) break;
      aktuell = n.id;
      // Erst kurz fragen, ob der Server da ist: Ohne Netz (Flugmodus mit Tailscale) hängt eine Verbindung sonst
      // minutenlang, statt gleich abzubrechen
      phase = 'pruefen';
      melden();
      const info = await piStatus(5000);
      if (!info) { await aendern(n.id, { fehler: 'Server nicht erreichbar – neuer Versuch in einer Minute.' }); break; }
      if (info.sprache === false) { await aendern(n.id, { fehler: 'Auf dem Server ist gerade keine Spracherkennung (Whisper) aktiv.' }); break; }
      phase = 'senden';
      sendenSeit = Date.now();
      melden();
      abbruch = new AbortController();
      try {
        // Server mit Aufträgen (meldet /api/status): kurz hochladen, Ergebnis abfragen; sonst die lange Verbindung
        const text = info.sprachauftrag === true ? await anPiAuftrag(n.id, n.blob, { signal: abbruch.signal })
          : await anPiSenden(n.blob, PI_ERKENNEN_MS, abbruch.signal);
        await aendern(n.id, text ? { zustand: 'erkannt', text, fehler: '' } : { zustand: 'leer', text: '', fehler: '' });
        erkannt += 1;
      } catch (err) {
        const meldung = (err && err.message) || 'Fehler bei der Erkennung';
        if ((err && err.dauerhaft) || fehlerDauerhaft(meldung)) { await aendern(n.id, { zustand: 'fehler', fehler: meldung }); continue; }
        await aendern(n.id, { fehler: meldung });
        bald = meldung === PI_BESCHAEFTIGT;
        break;
      }
    }
  } finally {
    laeuft = false;
    aktuell = null;
    phase = null;
    abbruch = null;
    melden(erkannt);
    if (nochmal) { nochmal = false; abarbeiten(); } else spaeter();
  }
}

// Android-App: Wartende übergeben, fertige Ergebnisse abholen. Gesendet wird von Android (auch bei geschlossener App).
let androidLaeuft = false;
async function mitAndroid() {
  if (androidLaeuft) return;
  androidLaeuft = true;
  let erkannt = 0;
  try {
    const s = syncEinstellungen();
    const stand = new Map(androidSprachStand().map((x) => [x.id, x]));
    const fertig = [];
    for (const n of [...liste]) {
      if (n.zustand !== 'wartet') continue;
      const a = stand.get(n.id);
      if (a && ['erkannt', 'leer', 'fehler'].includes(a.zustand)) {
        await aendern(n.id, { zustand: a.zustand, text: String(a.text || ''), fehler: String(a.fehler || ''), android: false });
        fertig.push(n.id);
        if (a.zustand !== 'fehler') erkannt += 1;
      } else if (a) {
        n.fehler = String(a.fehler || '');
      } else if (n.blob && s.url && s.token) {
        // Neu – oder Android hat sie verloren (App neu installiert): (wieder) übergeben
        const ok = await androidSprachAbgeben(n.id, n.blob, { url: s.url, token: s.token });
        await aendern(n.id, { android: ok, fehler: ok ? '' : 'Konnte nicht an Android übergeben werden.' });
      }
    }
    // Ergebnisse, die es hier nicht (mehr) gibt (Daten der App gelöscht): fertige übernehmen, damit nichts verloren geht
    for (const a of stand.values()) {
      if (liste.some((n) => n.id === a.id) || !['erkannt', 'leer', 'fehler'].includes(a.zustand)) continue;
      const n = { id: a.id, zeit: Date.now(), blob: null, volkId: null, zustand: a.zustand, text: String(a.text || ''), fehler: String(a.fehler || '') };
      await schreiben('readwrite', (st) => st.put(n)).catch(() => {});
      liste.push(n);
      fertig.push(a.id);
      if (a.zustand !== 'fehler') erkannt += 1;
    }
    androidSprachQuittieren(fertig);
  } finally {
    androidLaeuft = false;
    melden(erkannt);
    // Solange etwas wartet: regelmäßig nachsehen (nur lokal bei Android, kein Netz)
    if (liste.some((n) => n.zustand === 'wartet')) uhr = setTimeout(() => abarbeiten(), ANDROID_ABHOLEN_MS);
  }
}

// „Jetzt senden“ und der blaue Pfeil: sofort versuchen. Ein laufender Versuch wird dabei NICHT abgebrochen – ein
// Abbruch ließe Whisper auf dem Server weiterrechnen, der nächste Versuch bekäme „beschäftigt“, und so im Kreis.
// Nur wenn ein Versuch ungewöhnlich lange hängt (über 2 Minuten, Verbindung tot), wird neu gestartet.
export const HAENGT_MS = 2 * 60 * 1000;
export function jetztSenden() {
  if (androidSprachHochladenMoeglich()) { androidSprachJetzt(); abarbeiten(); return; }
  if (laeuft) {
    if (phase === 'senden' && abbruch && Date.now() - sendenSeit > HAENGT_MS) { nochmal = true; abbruch.abort(); }
    return;
  }
  abarbeiten();
}

function spaeter() {
  clearTimeout(uhr);
  const ms = bald ? 10 * 1000 : NEU_VERSUCHEN_MS;
  bald = false;
  if (liste.some((n) => n.zustand === 'wartet')) uhr = setTimeout(() => abarbeiten(), ms);
}
