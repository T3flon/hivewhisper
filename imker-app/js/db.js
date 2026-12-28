// Datenhaltung im Browser (IndexedDB) mit Speicher-Cache und Abgleich-Vormerkung im Datensatz.
//
// Sammlungen: staende, voelker, eintraege, aufgaben, einstellungen
// Jeder Datensatz: { id, erstellt, geaendert, geloescht?, _sync?, ... }
// _sync ist der geaendert-Wert beim letzten bestätigten Senden an den Server (nur gerätelokal).
// Offen für den Abgleich ist jeder Datensatz mit geaendert > _sync.
// Gelöschte Datensätze bleiben als "Grabstein" (geloescht: true) erhalten, damit der
// Server das Löschen an andere Geräte weitergeben kann. Grabsteine von Datensätzen, die dieses
// Gerät selbst angelegt und nie abgeglichen hat (kein _sync, kein Server verbunden), tragen _lokal:
// Der Server kennt sie nicht, sie zählen deshalb nicht als offene Änderung und werden nicht gesendet.

// diktate: Sprachnachrichten, die der Server im Hintergrund deutet (seit 1.9.0, siehe nachbearbeiten.js)
export const SAMMLUNGEN = ['staende', 'voelker', 'eintraege', 'aufgaben', 'einstellungen', 'diktate'];

const DB_NAME = 'imker-app';
const DB_VERSION = 2;

let idb = null;
let persistent = false;
let kanal = null;
let nachladenTimer = null;
const cache = Object.fromEntries(SAMMLUNGEN.map((s) => [s, new Map()]));
const meta = new Map();
const beobachter = new Set();

export function neueId() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function anfrage(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function oeffnen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      for (const s of SAMMLUNGEN) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      // Version 2 bringt die Sammlung diktate: Ältere Versionen haben deren Datensätze beim Abgleich übersprungen,
      // die seq aber weitergezählt – einmal von vorn abgleichen (übernommen wird nur, was neuer ist)
      if (ev && ev.oldVersion === 1 && req.transaction) {
        try {
          const ms = req.transaction.objectStore('meta');
          const g = ms.get('sync');
          g.onsuccess = () => { if (g.result && typeof g.result === 'object') ms.put({ ...g.result, seq: 0 }, 'sync'); };
        } catch (err) { /* der nächste Abgleich holt nur Neues */ }
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // iOS trennt die Verbindung gelegentlich im Hintergrund – beim nächsten Zugriff neu verbinden
      db.onclose = () => { if (idb === db) idb = null; };
      db.onversionchange = () => { db.close(); if (idb === db) idb = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Datenbank blockiert'));
  });
}

async function verbindung() {
  if (!idb) idb = await oeffnen();
  return idb;
}

async function allesLaden() {
  const tx = (await verbindung()).transaction([...SAMMLUNGEN, 'meta'], 'readonly');
  const daten = {};
  for (const s of SAMMLUNGEN) daten[s] = await anfrage(tx.objectStore(s).getAll());
  const ms = tx.objectStore('meta');
  const keys = await anfrage(ms.getAllKeys());
  const werte = await anfrage(ms.getAll());
  for (const s of SAMMLUNGEN) {
    cache[s].clear();
    for (const r of daten[s]) cache[s].set(r.id, r);
  }
  meta.clear();
  keys.forEach((k, i) => meta.set(k, werte[i]));
}

export async function initDb() {
  try {
    await verbindung();
    await allesLaden();
    persistent = true;
  } catch (err) {
    console.warn('IndexedDB nicht verfügbar – Daten nur im Arbeitsspeicher', err);
    idb = null;
    persistent = false;
  }
  if (persistent) {
    try { await migrieren(); } catch (err) { console.warn('Abgleich-Vormerkungen nicht übertragen', err); }
    try { await zeitstempelReparieren(); } catch (err) { console.warn('Zeitstempel nicht repariert', err); }
    kanalOeffnen();
  }
  return persistent;
}

// Zeitstempel, mit denen sich nicht rechnen lässt (z. B. 1e19 aus einer alten Sicherung), blockierten den Abgleich
// dauerhaft: neu stempeln und zum Senden vormerken.
async function zeitstempelReparieren() {
  const jetzt = Date.now();
  const neu = [];
  for (const s of SAMMLUNGEN) {
    for (const r of cache[s].values()) {
      if (r.geaendert !== undefined && !(Number.isSafeInteger(r.geaendert) && r.geaendert >= 0)) neu.push([s, { ...r, geaendert: jetzt, _sync: 0 }]);
    }
  }
  if (!neu.length) return;
  await vorgang([...new Set(neu.map(([s]) => s))], (tx) => { for (const [s, r] of neu) tx.objectStore(s).put(r); });
  for (const [s, r] of neu) cache[s].set(r.id, r);
}

// Bis App-Version 1.1 standen offene Änderungen als Liste in meta 'offen'.
async function migrieren() {
  if (meta.get('schema') >= 2) return;
  const offen = new Set(meta.get('offen') || []);
  const neu = [];
  for (const s of SAMMLUNGEN) {
    for (const r of cache[s].values()) {
      if (r._sync === undefined) neu.push([s, { ...r, _sync: offen.has(`${s}/${r.id}`) ? 0 : r.geaendert || 0 }]);
    }
  }
  await vorgang([...SAMMLUNGEN, 'meta'], (tx) => {
    for (const [s, r] of neu) tx.objectStore(s).put(r);
    tx.objectStore('meta').delete('offen');
    tx.objectStore('meta').put(2, 'schema');
  });
  for (const [s, r] of neu) cache[s].set(r.id, r);
  meta.delete('offen');
  meta.set('schema', 2);
}

// Mehrere Fenster/Tabs: geänderte Datensätze melden, die anderen laden sie nach.
function kanalOeffnen() {
  if (kanal || typeof BroadcastChannel === 'undefined') return;
  try {
    kanal = new BroadcastChannel(DB_NAME);
    kanal.onmessage = (e) => { nachladen(e.data).catch((err) => console.warn('Nachladen fehlgeschlagen', err)); };
  } catch { kanal = null; }
}

function posten(nachricht) {
  try { if (kanal) kanal.postMessage(nachricht); } catch { /* andere Fenster laden beim nächsten Start */ }
}

async function nachladen(n) {
  if (!n || !persistent) return;
  if (n.alles) {
    await allesLaden();
  } else if (n.meta) {
    const wert = await anfrage((await verbindung()).transaction('meta', 'readonly').objectStore('meta').get(n.meta));
    if (wert === undefined) meta.delete(n.meta);
    else meta.set(n.meta, wert);
  } else if (SAMMLUNGEN.includes(n.sammlung)) {
    const r = await anfrage((await verbindung()).transaction(n.sammlung, 'readonly').objectStore(n.sammlung).get(n.id));
    if (r) cache[n.sammlung].set(r.id, r);
    else cache[n.sammlung].delete(n.id);
  } else return;
  clearTimeout(nachladenTimer);
  nachladenTimer = setTimeout(benachrichtigen, 50);
}

export function istPersistent() {
  return persistent;
}

function ausfuehren(stores, fn) {
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(stores, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new DOMException('Transaktion abgebrochen', 'AbortError'));
    fn(tx);
  });
}

function verbindungWeg(err) {
  return Boolean(err) && (err.name === 'InvalidStateError' || err.name === 'UnknownError' || /connection.*lost/i.test(err.message || ''));
}

function speicherFehler(err) {
  const fehler = new Error('Nicht gespeichert – bitte erneut versuchen oder eine Sicherung herunterladen.');
  fehler.name = 'SpeicherFehler';
  fehler.cause = err;
  return fehler;
}

// Schreibvorgang in einer Transaktion. Ist die Verbindung weg, wird einmal neu verbunden und wiederholt.
async function vorgang(stores, fn) {
  if (!persistent) return;
  try {
    await verbindung();
    await ausfuehren(stores, fn);
  } catch (err) {
    if (!verbindungWeg(err)) throw speicherFehler(err);
    try { if (idb) idb.close(); } catch { /* schon getrennt */ }
    idb = null;
    try {
      await verbindung();
      await ausfuehren(stores, fn);
    } catch (err2) {
      throw speicherFehler(err2);
    }
  }
}

async function schreiben(store, wert, key) {
  await vorgang([store], (tx) => {
    if (key === undefined) tx.objectStore(store).put(wert);
    else tx.objectStore(store).put(wert, key);
  });
  posten(store === 'meta' ? { meta: key } : { sammlung: store, id: wert.id });
}

function melden(art, sammlung, datensatz) {
  for (const fn of beobachter) {
    try { fn({ art, sammlung, datensatz }); } catch (e) { console.error(e); }
  }
}

export function beobachten(fn) {
  beobachter.add(fn);
  return () => beobachter.delete(fn);
}

// ---------------------------------------------------------------------------
// Lesen
// ---------------------------------------------------------------------------

export function alle(sammlung) {
  return [...cache[sammlung].values()].filter((r) => !r.geloescht);
}

export function hole(sammlung, id) {
  const r = cache[sammlung].get(id);
  return r && !r.geloescht ? r : null;
}

export function rohdaten(sammlung) {
  return [...cache[sammlung].values()];
}

// ---------------------------------------------------------------------------
// Schreiben
// ---------------------------------------------------------------------------

// Neuer Zeitstempel: jetzt, mindestens aber eins mehr als der bisherige (auch wenn die Uhr nachgeht)
export function naechsterStempel(alt, jetzt = Date.now()) {
  const g = alt && alt.geaendert;
  return Math.max(jetzt, (Number.isSafeInteger(g) ? g : 0) + 1);
}

export async function speichere(sammlung, daten) {
  const jetzt = Date.now();
  const alt = daten.id ? cache[sammlung].get(daten.id) : null;
  const r = {
    ...daten,
    id: daten.id || neueId(),
    erstellt: (alt && alt.erstellt) || daten.erstellt || jetzt,
    geaendert: naechsterStempel(alt, jetzt),
  };
  delete r.geloescht;
  delete r.geloeschtAm;
  delete r._lokal;
  // Erst schreiben, dann Cache und Anzeige – schlägt das Schreiben fehl, bleibt alles beim Alten
  await schreiben(sammlung, r);
  cache[sammlung].set(r.id, r);
  melden(alt ? 'geaendert' : 'neu', sammlung, r);
  return r;
}

export async function loesche(sammlung, id) {
  const alt = cache[sammlung].get(id);
  if (!alt) return;
  // Der Inhalt bleibt im Grabstein erhalten, damit „Rückgängig“ und Wiederherstellen möglich sind.
  const jetzt = Date.now();
  const r = { ...alt, geloescht: true, geloeschtAm: jetzt, geaendert: naechsterStempel(alt, jetzt) };
  const pi = meta.get('sync');
  if (alt._sync === undefined && !(pi && pi.url && pi.token)) r._lokal = true;
  await schreiben(sammlung, r);
  cache[sammlung].set(id, r);
  melden('geloescht', sammlung, r);
}

// Holt einen gelöschten Datensatz zurück. Der neue Zeitstempel setzt sich auch beim Abgleich durch.
export async function wiederherstellen(sammlung, id) {
  const alt = cache[sammlung] && cache[sammlung].get(id);
  if (!alt || !alt.geloescht) return null;
  const { geloescht, geloeschtAm, _lokal, ...daten } = alt;
  // Alte Grabsteine ohne Inhalt lassen sich nicht zurückholen
  if (Object.keys(daten).every((k) => ['id', 'erstellt', 'geaendert', '_sync'].includes(k))) return null;
  return speichere(sammlung, daten);
}

// ---------------------------------------------------------------------------
// Prüfung von Datensätzen von außen (Sicherung, Abgleich)
// ---------------------------------------------------------------------------

export const TAG_MS = 86400000;

// geaendert: sichere Ganzzahl (ab 2^53 zählt +1 nicht mehr, ab 2^63 scheitert der Server), höchstens einen Tag nach jetzt
export function zeitstempelGueltig(g, jetzt = Date.now()) {
  return Number.isSafeInteger(g) && g > 0 && g <= jetzt + TAG_MS;
}

// Für eine Sicherung: Unplausibles wird durch jetzt ersetzt, der Datensatz gilt dann als neuester Stand
export function zeitstempel(g, jetzt = Date.now()) {
  return zeitstempelGueltig(g, jetzt) ? g : jetzt;
}

// Bekannte Felder und ihr Typ, gleich in allen Sammlungen; leer (null/undefined) ist immer erlaubt.
// Ein falscher Typ (z. B. datum als Zahl) ließe Ansichten abstürzen und verteilte sich über den Abgleich auf alle Geräte.
const ISO_TAG = /^\d{4}-\d{2}-\d{2}$/;
export const SPRACHTEXT_MAX = 2000;
// QR-Code einer Beute (Feld qr am Volk): „BV-“ und fünf Zeichen ohne 0/O, 1/I und L
export const QR_MUSTER = /^BV-[A-HJKMNP-Z2-9]{5}$/;
const FELDTYPEN = new Map(Object.entries({
  datum: ['datum', 'faellig', 'bis', 'gegruendet', 'erledigtAm', 'statusDatum', 'gesundheitszeugnisBis', 'faulbrutGemeldet'],
  zahl: ['erstellt', 'geloeschtAm', 'menge', 'gramm', 'waben', 'wassergehalt', 'milben', 'tage', 'besetzteWaben', 'brutwaben',
    'sanftmut', 'wabensitz', 'schwarmtrieb', 'wartezeit', 'einfuetterungZiel', 'kg', 'versuche', 'vergleichAb'],
  text: ['name', 'titel', 'notiz', 'text', 'ort', 'lage', 'typ', 'status', 'farbe', 'art', 'methode', 'mittel', 'wirkstoff', 'charge',
    'sorte', 'futterart', 'volkId', 'standId', 'imkerName', 'anschrift', 'registriernummer', 'veterinaeramt', 'bienensachverstaendiger',
    'fehler', 'ergebnis'],
  nummer: ['nummer'],
  sprachtext: ['sprachtext'],
  deutung: ['deutung'],
  qr: ['qr'],
  textliste: ['massnahmen', 'krankheit', 'volkIds', 'reihenfolge'],
  idliste: ['eintragIds', 'aufgabeIds'],
  fotoliste: ['fotos'],
  liste: ['koeniginnen'],
  objekt: ['koenigin', 'ableger', 'ki'],
  janein: ['formular'],
}).flatMap(([art, felder]) => felder.map((f) => [f, art])));
const PASST = {
  datum: (v) => v === '' || (typeof v === 'string' && ISO_TAG.test(v)),
  zahl: (v) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && /^\s*(-?\d+([.,]\d+)?)?\s*$/.test(v)),
  text: (v) => typeof v === 'string',
  // Volknummer: im Formular höchstens 8 Zeichen – viel längere sprengen jede Beutenkachel
  nummer: (v) => (typeof v === 'string' && v.length <= 20) || (typeof v === 'number' && Number.isFinite(v)),
  // Erkannter Wortlaut eines Sprachbefehls (Formular und Sprach-Fenster kürzen auf 2000 Zeichen)
  sprachtext: (v) => typeof v === 'string' && v.length <= SPRACHTEXT_MAX,
  // Sprach-Fenster: gedeutet von der KI auf dem Server oder von den Regeln der App
  deutung: (v) => v === 'ki' || v === 'regeln',
  qr: (v) => typeof v === 'string' && QR_MUSTER.test(v),
  textliste: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'),
  // Verknüpfte Einträge einer Aufgabe (Charge nachtragen): 1 bis 500 verschiedene, gültige ids
  idliste: (v) => Array.isArray(v) && v.length >= 1 && v.length <= 500 && new Set(v).size === v.length
    && v.every((x) => typeof x === 'string' && x.length >= 1 && x.length <= 200),
  // Kennungen der Fotos eines Eintrags (fotos.js); sie stehen in der Adresse beim Server
  fotoliste: (v) => Array.isArray(v) && v.length >= 1 && v.length <= 20 && new Set(v).size === v.length
    && v.every((x) => typeof x === 'string' && /^[A-Za-z0-9-]{8,80}$/.test(x)),
  liste: (v) => Array.isArray(v),
  objekt: (v) => typeof v === 'object' && !Array.isArray(v),
  janein: (v) => typeof v === 'boolean',
};

// Liefert null, wenn der Datensatz übernommen werden darf, sonst den Grund.
// jetzt: Bezugszeit für geaendert (beim Abgleich die Uhr des Servers, falls sie weiter ist als die des Geräts)
export function datensatzPruefen(sammlung, r, { jetzt = Date.now() } = {}) {
  if (!SAMMLUNGEN.includes(sammlung)) return 'unbekannte Sammlung';
  if (!r || typeof r !== 'object' || Array.isArray(r)) return 'kein Datensatz';
  if (typeof r.id !== 'string' || !r.id || r.id.length > 200) return 'ohne gültige id';
  if (!zeitstempelGueltig(r.geaendert, jetzt)) return 'geaendert ungültig oder in der Zukunft';
  for (const [k, v] of Object.entries(r)) {
    const art = FELDTYPEN.get(k);
    if (art && v !== null && v !== undefined && !PASST[art](v)) return `Feld ${k} hat einen falschen Typ`;
  }
  if (!r.geloescht) {
    if (sammlung === 'eintraege' && !(typeof r.typ === 'string' && typeof r.datum === 'string' && ISO_TAG.test(r.datum))) return 'Eintrag ohne Art oder Datum';
    if (sammlung === 'staende' && typeof r.name !== 'string') return 'Stand ohne Namen';
  }
  return null;
}

// Übernimmt einen Datensatz von außen (Sync/Import), wenn er gültig und neuer ist. Liefert true bei Änderung.
export async function uebernehme(sammlung, r, { alsOffen = false, jetzt = Date.now() } = {}) {
  if (datensatzPruefen(sammlung, r, { jetzt })) return false;
  const alt = cache[sammlung].get(r.id);
  if (alt && (alt.geaendert || 0) >= r.geaendert) return false;
  // Gerätelokale Vormerkungen kommen nie von außen. Vom Server Empfangenes gilt als abgeglichen, Importiertes als offen.
  const { _sync, _lokal, ...daten } = r;
  const neu = { ...daten, _sync: alsOffen ? 0 : r.geaendert };
  await schreiben(sammlung, neu);
  cache[sammlung].set(neu.id, neu);
  return true;
}

export function benachrichtigen() {
  melden('extern', null, null);
}

// ---------------------------------------------------------------------------
// Metadaten (gerätelokal, werden nicht synchronisiert)
// ---------------------------------------------------------------------------

export function metaLesen(key, standard = null) {
  return meta.has(key) ? meta.get(key) : standard;
}

export async function metaSchreiben(key, wert) {
  // Erst den Zwischenspeicher, dann die Datenbank: Wer gleichzeitig liest und ändert (z. B. geraetSpeichern beim
  // Wiederverbinden, während Völker ankommen), sieht so schon den neuen Wert und überschreibt ihn nicht mit dem alten.
  const vorher = meta.has(key) ? meta.get(key) : undefined;
  meta.set(key, wert);
  try {
    await schreiben('meta', wert, key);
  } catch (err) {
    if (meta.get(key) === wert) {
      if (vorher === undefined) meta.delete(key); else meta.set(key, vorher);
    }
    throw err;
  }
}

export function offeneAenderungen() {
  const offen = [];
  for (const sammlung of SAMMLUNGEN) {
    for (const r of cache[sammlung].values()) {
      if (r.geloescht && r._lokal) continue;
      if ((r.geaendert || 0) > (r._sync || 0)) offen.push({ sammlung, id: r.id, datensatz: r });
    }
  }
  return offen;
}

// Setzt _sync auf dem gespeicherten Stand – Lesen und Schreiben in einer Transaktion, damit kein
// neuerer Stand aus einem anderen Fenster verloren geht. wert(r, g) liefert den neuen _sync oder undefined.
async function vormerkungSetzen(liste, wert) {
  const neu = [];
  if (persistent) {
    await vorgang([...new Set(liste.map((g) => g.sammlung))], (tx) => {
      neu.length = 0;
      for (const g of liste) {
        const store = tx.objectStore(g.sammlung);
        const req = store.get(g.id);
        req.onsuccess = () => {
          const r = req.result;
          const w = r ? wert(r, g) : undefined;
          if (w === undefined) return;
          const n = { ...r, _sync: w };
          store.put(n);
          neu.push([g.sammlung, n]);
        };
      }
    });
  } else {
    for (const g of liste) {
      const r = cache[g.sammlung].get(g.id);
      const w = r ? wert(r, g) : undefined;
      if (w !== undefined) neu.push([g.sammlung, { ...r, _sync: w }]);
    }
  }
  for (const [sammlung, r] of neu) {
    cache[sammlung].set(r.id, r);
    posten({ sammlung, id: r.id });
  }
}

// Merkt im Datensatz den gesendeten Stand (_sync). Wurde er seitdem geändert, bleibt er offen.
export async function alsSynchronisiertMarkieren(gesendet) {
  const liste = gesendet.filter(({ sammlung, id }) => cache[sammlung] && cache[sammlung].has(id));
  if (liste.length) await vormerkungSetzen(liste, (r, g) => ((r._sync || 0) < g.geaendert ? g.geaendert : undefined));
}

// Merkt alle Datensätze erneut zum Abgleich vor, z. B. wenn der Server zurückgesetzt wurde.
export async function alleAlsOffenMarkieren() {
  const liste = [];
  for (const sammlung of SAMMLUNGEN) for (const r of cache[sammlung].values()) if (r._sync) liste.push({ sammlung, id: r.id });
  if (liste.length) await vormerkungSetzen(liste, (r) => (r._sync ? 0 : undefined));
}

// ---------------------------------------------------------------------------
// Gesamtbestand
// ---------------------------------------------------------------------------

// Leert die Datensammlungen. Server-Verbindung und Geräte-Einstellungen bleiben erhalten (seq beginnt neu),
// außer der Nutzer wählt ausdrücklich { einstellungen: true }.
export async function allesLoeschen({ einstellungen = false } = {}) {
  const sync = !einstellungen && meta.get('sync') ? { ...meta.get('sync'), seq: 0 } : null;
  await vorgang([...SAMMLUNGEN, 'meta'], (tx) => {
    for (const s of SAMMLUNGEN) tx.objectStore(s).clear();
    const ms = tx.objectStore('meta');
    if (einstellungen) ms.clear();
    else ms.delete('offen');
    if (sync) ms.put(sync, 'sync');
  });
  for (const s of SAMMLUNGEN) cache[s].clear();
  if (einstellungen) meta.clear();
  else meta.delete('offen');
  if (sync) meta.set('sync', sync);
  posten({ alles: true });
  melden('extern', null, null);
}

export async function speicherDauerhaftAnfordern() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch { /* nicht unterstützt */ }
  return false;
}

// Zustand des Browser-Speichers für die Anzeige unter Daten und die Hinweise auf Heute.
export async function speicherStatus() {
  const st = { persistiert: null, schaetzung: null, standalone: false };
  try {
    if (navigator.storage && navigator.storage.persisted) st.persistiert = await navigator.storage.persisted();
    if (navigator.storage && navigator.storage.estimate) st.schaetzung = await navigator.storage.estimate();
  } catch { /* nicht unterstützt */ }
  try {
    st.standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || Boolean(window.HiveWhisperApp);
  } catch { /* nicht unterstützt */ }
  return st;
}
