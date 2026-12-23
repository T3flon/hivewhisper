// Zweite Sprache (Englisch). Die deutschen Texte im Quelltext sind zugleich die Schlüssel: Deutsch ist die
// Hauptsprache, Texte ohne Übersetzung erscheinen auf Deutsch. Gespeicherte Werte (Aufgabentitel, Arzneimittel,
// Beutenart …) bleiben immer deutsch und werden nur für die Anzeige übersetzt – so passen Daten, Abgleich und
// Regeln in beiden Sprachen zusammen, und die Sprache lässt sich jederzeit wechseln.
//   tr('Text')               fester Text
//   trf`Volk ${n} gelöscht`  Text mit Werten; Schlüssel in en.js: „Volk {0} gelöscht“
//   trd`${tag}. ${monat}`    Datum

import { TEXTE, VORLAGEN, DATUM, IM_SATZ, MUSTER } from './en.js';

const SPEICHER = 'imker-sprache';

export function spracheGewaehlt() {
  try { const s = localStorage.getItem(SPEICHER); return s === 'de' || s === 'en' ? s : 'auto'; } catch { return 'auto'; }
}

function spracheErmitteln() {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') return 'de';
  const s = spracheGewaehlt();
  if (s !== 'auto') return s;
  return /^de\b/i.test(navigator.language || 'de') ? 'de' : 'en';
}

export const SPRACHE = spracheErmitteln();
export const ENGLISCH = SPRACHE === 'en';
export const ORT = ENGLISCH ? 'en-GB' : 'de-DE';
export const KOMMA = ENGLISCH ? '.' : ',';
const MONATE = ['Jan', 'Feb', 'March', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

// Liefert true, wenn sich die angezeigte Sprache ändert (dann die Seite neu laden)
export function spracheWaehlen(s) {
  try {
    if (s === 'de' || s === 'en') localStorage.setItem(SPEICHER, s);
    else localStorage.removeItem(SPEICHER);
  } catch { return false; }
  return spracheErmitteln() !== SPRACHE;
}

const eigen = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
// Geschützte Leerzeichen zählen beim Nachschlagen wie normale
const ohneSchutz = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
let normal = null;
const klein = (s) => s.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());

function nachschlagen(s) {
  const direkt = eigen(TEXTE, s);
  if (direkt !== undefined) return direkt;
  if (!normal) normal = new Map(Object.entries(TEXTE).map(([d, e]) => [ohneSchutz(d), e]));
  const gleich = normal.get(ohneSchutz(s));
  if (gleich !== undefined) return gleich;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  if ((m[1] || m[3]) && m[2]) {
    const innen = nachschlagen(m[2]);
    return innen === m[2] ? s : m[1] + innen + m[3];
  }
  // „Aufgelöst“ am Satzanfang, im Wörterbuch steht „aufgelöst“
  if (/^[A-ZÄÖÜ]/.test(s)) {
    const k = eigen(TEXTE, s[0].toLowerCase() + s.slice(1));
    if (k !== undefined) return k.replace(/^./, (c) => c.toUpperCase());
  }
  for (const [re, neu] of MUSTER) {
    const t = re.exec(s);
    if (t) return neu(t, tr);
  }
  return s;
}

const bekannt = new Map();
export function tr(s) {
  if (!ENGLISCH || typeof s !== 'string' || !s || s.length > 600) return s;
  let r = bekannt.get(s);
  if (r === undefined) {
    r = nachschlagen(s);
    if (bekannt.size > 3000) bekannt.clear();
    bekannt.set(s, r);
  }
  return r;
}

// Platzhalter in en.js: {0} Wert · {0|s} „s“, wenn der Wert nicht leer ist (Mehrzahl) · {0:l} kleiner Anfangsbuchstabe
// · {0:m} Monatszahl als Name · {0:t} auch in Anführungszeichen übersetzen
function einsetzen(vorlage, werte) {
  return vorlage.replace(/\{(\d+)(?:\|([^}]*)|:([lmt]))?\}/g, (_, i, wenn, art, stelle) => {
    const w = werte[Number(i)];
    if (wenn !== undefined) return w ? wenn : '';
    if (art === 'm') return MONATE[Number(w) - 1] || String(w);
    // In Anführungszeichen steht Gesagtes oder Geschriebenes: im Wortlaut lassen
    if (art !== 't' && /[“„]/.test(vorlage[stelle - 1] || '')) return String(w);
    const s = typeof w === 'string' ? eigen(IM_SATZ, w) ?? tr(w) : String(w);
    return art === 'l' ? klein(s) : s;
  });
}

function mit(tabelle) {
  return (teile, ...werte) => {
    let deutsch = teile[0];
    for (let i = 0; i < werte.length; i += 1) deutsch += String(werte[i]) + teile[i + 1];
    if (!ENGLISCH) return deutsch;
    let schluessel = teile[0];
    for (let i = 0; i < werte.length; i += 1) schluessel += `{${i}}${teile[i + 1]}`;
    const vorlage = eigen(tabelle, schluessel);
    return einsetzen(vorlage === undefined ? schluessel.replace(/“/g, '”').replace(/„/g, '“') : vorlage, werte);
  };
}
export const trf = mit(VORLAGEN);
export const trd = mit(DATUM);

// Beschriftungen, die h() als Attribut setzt
export const TEXT_ATTRIBUTE = new Set(['aria-label', 'title', 'placeholder', 'alt', 'label']);

// Eingabefeld mit deutschem Standardwert (Aufgabentitel, Arzneimittel): zeigt Englisch, liefert den deutschen Wert.
// Felder mit Vorschlagsliste und „wirkstoff“ übersetzen auch, was von Hand gewählt wird.
let rueck = null;
export function feldUebersetzen(el, name) {
  if (!ENGLISCH || (el.type && el.type !== 'text')) return;
  const nativ = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
  if (!nativ || !nativ.get) return;
  let deutsch = null;
  Object.defineProperty(el, 'value', {
    configurable: true,
    get() {
      const w = nativ.get.call(el);
      if (deutsch !== null && w === tr(deutsch)) return deutsch;
      if (el.hasAttribute('list') || name === 'wirkstoff') {
        if (!rueck) rueck = new Map(Object.entries(TEXTE).map(([d, e]) => [e, d]));
        return rueck.get(w) ?? w;
      }
      return w;
    },
    set(v) {
      deutsch = typeof v === 'string' && v ? v : null;
      nativ.set.call(el, deutsch === null ? v : tr(deutsch));
    },
  });
}

// Feste Texte aus index.html
function seiteUebersetzen() {
  document.documentElement.lang = SPRACHE;
  if (!ENGLISCH) return;
  document.title = tr(document.title);
  const manifest = document.querySelector('link[rel="manifest"]');
  if (manifest) manifest.setAttribute('href', 'manifest.en.webmanifest');
  const lauf = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (lauf.nextNode()) { const n = lauf.currentNode; const s = tr(n.data); if (s !== n.data) n.data = s; }
  for (const el of document.body.querySelectorAll('[aria-label]')) el.setAttribute('aria-label', tr(el.getAttribute('aria-label')));
}
if (typeof document !== 'undefined' && document.body && document.createTreeWalker) seiteUebersetzen();
