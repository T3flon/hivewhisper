// Verbindung zur Android-App (Ordner android-app/).
//
// Dort läuft diese Web-App in einer WebView, und Android stellt zusätzliche Funktionen als
// window.HiveWhisperApp bereit (Gegenstück: android-app/…/AppBruecke.java).
// Im normalen Browser gibt es window.HiveWhisperApp nicht – dann tut hier nichts etwas.
import { mitSprache } from './englisch.js';
import { tr, trf } from './i18n.js';

function bruecke() {
  return typeof window !== 'undefined' && window.HiveWhisperApp ? window.HiveWhisperApp : null;
}

// Läuft die Seite in der Android-App?
export function androidApp() {
  return Boolean(bruecke());
}

// Version der Android-App (nicht der Web-App), z. B. „1.0.0“
export function androidVersion() {
  try {
    const b = bruecke();
    return b ? String(b.version() || '') || null : null;
  } catch {
    return null;
  }
}

// Datei unter Download/HiveWhisper speichern. In der WebView gibt es keinen Download über <a download>.
// Rückgabe: Ort der Datei („Download/HiveWhisper/…“) oder null.
export async function androidSpeichern(dateiname, blob) {
  const b = bruecke();
  if (!b) return null;
  return b.speichern(dateiname, blob.type || 'application/octet-stream', await alsBase64(blob)) || null;
}

// Base64 aus einem Blob (Text lässt sich sicher über die Brücke reichen, Bytes nicht)
function alsBase64(blob) {
  return new Promise((fertig, fehler) => {
    const leser = new FileReader();
    leser.onload = () => fertig(String(leser.result).split(',')[1] || '');
    leser.onerror = () => fehler(leser.error);
    leser.readAsDataURL(blob);
  });
}

// Kann die App teilen? (ab Android-App 1.5.0)
export function androidTeilenMoeglich() {
  const b = bruecke();
  return Boolean(b && typeof b.teilen === 'function');
}

// Die gerade gespeicherte Datei teilen (E-Mail, Messenger …)
export function androidTeilen() {
  try { return Boolean(bruecke().teilen()); } catch { return false; }
}

// Wöchentliche Sicherung aufs Handy: immer dieselbe Datei Download/HiveWhisper/HiveWhisper-Sicherung-automatisch.json
export async function androidSicherungAutomatisch(blob) {
  const b = bruecke();
  if (!b || typeof b.sicherungAutomatisch !== 'function') return null;
  return b.sicherungAutomatisch(await alsBase64(blob)) || null;
}

// Farbe der Status- und Navigationsleiste passend zum Farbschema der App
export function androidLeistenfarbe(farbe) {
  const b = bruecke();
  if (!b || !farbe) return;
  try { b.farbe(farbe); } catch { /* ältere App ohne diese Funktion */ }
}

// ---- Erinnerungen (Etappe 2): tägliche Benachrichtigung an fällige Aufgaben ----
// Gegenstück: android-app/…/Erinnerungen.java. Android zeigt zur gewählten Uhrzeit alle Zeilen mit Datum bis heute.

// Offene Aufgaben als Zeilen für die Benachrichtigung. Gleiche Aufgabe am gleichen Tag für mehrere Völker
// wird eine Zeile („Völker 5, 6, 7: Gemülldiagnose“), sonst kämen neun Zeilen für eine Behandlung.
// anzahl: so viele Aufgaben stehen in der Zeile – Benachrichtigung und Widget zählen damit („16 Aufgaben fällig“).
export function erinnerungsListe(aufgaben = [], voelker = []) {
  const nummer = new Map(voelker.map((v) => [v.id, v.nummer]));
  const gruppen = new Map();
  for (const a of aufgaben) {
    if (!a || a.erledigt || a.geloescht || !a.faellig) continue;
    const schluessel = `${a.faellig}|${a.titel || ''}`;
    if (!gruppen.has(schluessel)) gruppen.set(schluessel, { datum: a.faellig, titel: a.titel || 'Aufgabe', nummern: [], anzahl: 0 });
    gruppen.get(schluessel).anzahl += 1;
    const n = nummer.get(a.volkId);
    if (n !== undefined && n !== null && n !== '') gruppen.get(schluessel).nummern.push(String(n));
  }
  return [...gruppen.values()]
    .sort((x, y) => (x.datum < y.datum ? -1 : x.datum > y.datum ? 1 : 0))
    .map((g) => {
      const n = [...new Set(g.nummern)].sort((a, b) => (Number(a) - Number(b)) || a.localeCompare(b));
      const voelkerText = n.length === 1 ? trf`Volk ${n[0]}: ` : n.length > 1 ? trf`Völker ${n.map((x) => tr(x)).join(', ')}: ` : '';
      return { datum: g.datum, text: trf`${voelkerText}${g.titel}`, anzahl: g.anzahl };
    })
    .slice(0, 200);
}

// Kann diese Android-App Erinnerungen? (Die erste Version 1.0.0 konnte es noch nicht.)
export function androidErinnerungMoeglich() {
  const b = bruecke();
  return Boolean(b && typeof b.erinnerungen === 'function');
}

// Meldet Einstellung und offene Aufgaben an Android – nur, wenn sich etwas geändert hat
let zuletztGemeldet = null;
// zugang { url, token }: damit holt Android kurz vor der Erinnerung die frische Liste vom eigenen Server
// (/api/erinnerungen) – auch wenn die App zu ist. Nur bei eingeschalteter Erinnerung, sonst löscht Android ihn.
export function androidErinnerungenMelden({ an = false, zeit = '08:00', aufgaben = [], voelker = [], zugang = null } = {}) {
  if (!androidErinnerungMoeglich()) return false;
  const server = an && zugang && zugang.url && zugang.token ? { url: zugang.url, token: zugang.token } : null;
  // Die Liste immer – das Widget (StartWidget.java) zeigt sie auch, wenn die Erinnerung aus ist
  const angaben = JSON.stringify({ an: Boolean(an), zeit, aufgaben: erinnerungsListe(aufgaben, voelker), server });
  if (angaben === zuletztGemeldet) return true;
  try {
    const ok = bruecke().erinnerungen(angaben) !== false;
    zuletztGemeldet = ok ? angaben : null;
    return ok;
  } catch {
    zuletztGemeldet = null;
    return false;
  }
}

export function androidBenachrichtigungErlaubt() {
  try {
    return Boolean(bruecke() && bruecke().benachrichtigungErlaubt());
  } catch {
    return false;
  }
}

// Fragt Android „Benachrichtigungen erlauben?“; Antwort kommt als Ereignis von AppBruecke.benachrichtigungAnfragen
export function androidBenachrichtigungAnfragen() {
  const b = bruecke();
  if (!b || typeof b.benachrichtigungAnfragen !== 'function') return Promise.resolve(false);
  return new Promise((fertig) => {
    const ende = (erlaubt) => {
      clearTimeout(uhr);
      window.removeEventListener('hivewhisper-benachrichtigung', antwort);
      fertig(erlaubt);
    };
    const antwort = (e) => ende(e.detail === true);
    const uhr = setTimeout(() => ende(androidBenachrichtigungErlaubt()), 60000);
    window.addEventListener('hivewhisper-benachrichtigung', antwort);
    try { b.benachrichtigungAnfragen(); } catch { ende(false); }
  });
}

// Zeigt die Erinnerung sofort (Probe). Rückgabe: Anzahl fälliger Zeilen
export function androidErinnerungJetzt() {
  try {
    return Number(bruecke().erinnerungJetzt()) || 0;
  } catch {
    return 0;
  }
}

// ---- Spracherkennung des Handys (Etappe 3): Sprache am Stand auch ohne Netz ----
// Android erkennt (wenn möglich auf dem Gerät, ohne Netz); hier bekommt die Web-App dafür dieselbe Schnittstelle
// wie die Spracherkennung von Chrome (SpeechRecognition). sprache.js nimmt sie als „Browser“-Erkennung –
// „Automatisch“ nimmt also Whisper auf dem Server, solange er erreichbar ist, und sonst das Handy.
// Gegenstück: android-app/…/HandySprache.java

let laufend = null;   // die Erkennung, die gerade zuhört (Android kann nur eine auf einmal)
let zaehler = 0;

// Ein Ergebnis-Ereignis wie bei Chrome: results[0] ist eine Liste von Alternativen mit isFinal
function ergebnisEreignis(texte, endgueltig) {
  const alternativen = texte.map((t) => ({ transcript: String(t || ''), confidence: 0 }));
  alternativen.isFinal = endgueltig;
  return { resultIndex: 0, results: [alternativen] };
}

export class HandyErkennung {
  constructor() {
    this.lang = 'de-DE';
    this.interimResults = true;
    this.maxAlternatives = 3;
    this.continuous = false; // Android erkennt immer einen Satz; im Diktat startet sprache.js neu (wie bei Chrome)
    this.onresult = null;
    this.onerror = null;
    this.onend = null;
    this.id = null;
  }

  start() {
    if (this.id) throw new Error('Spracherkennung läuft schon');
    if (laufend && laufend !== this) laufend.abort();
    zaehler += 1;
    this.id = `s${zaehler}`;
    laufend = this;
    // Ab App 1.8.0 mit Sprache; ältere erkennen nur Deutsch
    const b = bruecke();
    if (typeof b.spracheStartenIn === 'function') b.spracheStartenIn(this.id, this.lang);
    else b.spracheStarten(this.id);
  }

  stop() {
    if (this.id) bruecke().spracheStoppen();
  }

  abort() {
    if (this.id) bruecke().spracheAbbrechen();
  }

  ereignis(d) {
    if (d.art === 'zwischen' && this.onresult) this.onresult(ergebnisEreignis([d.text], false));
    else if (d.art === 'ergebnis' && this.onresult) this.onresult(ergebnisEreignis(d.alternativen || [], true));
    else if (d.art === 'fehler' && this.onerror) this.onerror({ error: d.code });
    else if (d.art === 'ende') {
      this.id = null;
      if (laufend === this) laufend = null;
      if (this.onend) this.onend();
    }
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('hivewhisper-sprache', (e) => {
    const d = (e && e.detail) || {};
    if (laufend && laufend.id === d.id) laufend.ereignis(d);
  });
}

// Die Erkennungs-Klasse für sprache.js – nur in der Android-App (ab 1.3.0) und wenn das Handy eine Erkennung hat
export function androidSpracheKlasse() {
  const b = bruecke();
  if (!b || typeof b.spracheStarten !== 'function') return null;
  try {
    return b.spracheVerfuegbar() ? HandyErkennung : null;
  } catch {
    return null;
  }
}

// Erkennt das Handy ohne Netz? (für den Hinweis in den Einstellungen)
export function androidSpracheOhneNetz() {
  try {
    const b = bruecke();
    return Boolean(b && typeof b.spracheOhneNetz === 'function' && b.spracheOhneNetz());
  } catch {
    return false;
  }
}

// ---- Sprachnachrichten bei geschlossener App (App 1.7.0) ----
// Die Web-App übergibt jede Aufnahme an Android; Android lädt sie per JobScheduler zum eigenen Server hoch, sobald
// Netz da ist – auch wenn die App zu ist – und hebt das Ergebnis auf, bis die Web-App es abholt (sprachwarte.js).
// Gegenstück: android-app/…/AppBruecke.java (sprachAbgeben, sprachStand, sprachQuittieren, sprachJetzt)

export function androidSprachHochladenMoeglich() {
  const b = bruecke();
  return Boolean(b && typeof b.sprachAbgeben === 'function' && typeof b.sprachStand === 'function');
}

// Rückgabe: true, wenn Android die Aufnahme übernommen hat
export async function androidSprachAbgeben(id, blob, { url, token }) {
  if (!androidSprachHochladenMoeglich()) return false;
  try {
    return bruecke().sprachAbgeben(id, await alsBase64(blob), mitSprache(blob.type || 'application/octet-stream'), url, token) === true;
  } catch {
    return false;
  }
}

// [{ id, zustand: 'wartet'|'erkannt'|'leer'|'fehler', text, fehler }]
export function androidSprachStand() {
  try {
    const liste = JSON.parse(bruecke().sprachStand() || '[]');
    return Array.isArray(liste) ? liste.filter((x) => x && typeof x.id === 'string') : [];
  } catch {
    return [];
  }
}

// Abgeholte Ergebnisse: Android darf die Dateien löschen
export function androidSprachQuittieren(ids) {
  if (!ids.length) return;
  try { bruecke().sprachQuittieren(JSON.stringify(ids)); } catch { /* beim nächsten Mal */ }
}

export function androidSprachJetzt() {
  try { bruecke().sprachJetzt(); } catch { /* Android versucht es ohnehin, sobald Netz da ist */ }
}
