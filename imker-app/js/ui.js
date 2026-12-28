// Kleine DOM-Helfer und Bedienelemente. Nutzertexte werden immer als Text gesetzt (kein innerHTML).

import { androidApp, androidSpeichern, androidTeilenMoeglich, androidTeilen } from './android.js';
import { KOMMA, ORT, TEXT_ATTRIBUTE, feldUebersetzen, tr, trf } from './i18n.js';

export function h(tag, attrs, ...kinder) {
  const [name, ...klassen] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (klassen.length) el.className = klassen.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    kinder.unshift(attrs);
    attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    // Ereignisse nur als Funktion – ein Text würde sonst zum Inline-Handler
    if (/^on/i.test(k)) { if (typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v); }
    else if (k === 'class') el.className = [el.className, v].filter(Boolean).join(' ');
    else if (k === 'style' && typeof v === 'object') {
      for (const [prop, wert] of Object.entries(v)) {
        if (wert === null || wert === undefined) continue;
        if (prop.startsWith('--')) el.style.setProperty(prop, wert);
        else el.style[prop] = wert;
      }
    }
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else if (TEXT_ATTRIBUTE.has(k)) el.setAttribute(k, tr(v === true ? '' : v));
    else el.setAttribute(k, v === true ? '' : v);
  }
  anhaengen(el, kinder);
  return el;
}

function anhaengen(el, kinder) {
  for (const k of kinder.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(tr(String(k))));
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, ...kinder) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, k === 'aria-label' ? tr(v) : v);
  for (const k of kinder.flat(Infinity)) if (k) el.append(k instanceof Node ? k : document.createTextNode(tr(String(k))));
  return el;
}

// Strich-Icons (24er Raster), Farbe über currentColor.
const ICONS = {
  heute: 'M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  voelker: 'M12 2.5l4 2.3v4.6l-4 2.3-4-2.3V4.8zM7 11.3l4 2.3v4.6l-4 2.3-4-2.3v-4.6zM17 11.3l4 2.3v4.6l-4 2.3-4-2.3v-4.6z',
  aufgaben: 'M9 6h11M9 12h11M9 18h11M4 5.5l1 1 2-2M4 11.5l1 1 2-2M4 17.5l1 1 2-2',
  jahr: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h2M12 14h2M16 14h0M8 17h2M12 17h2',
  mehr: 'M5 4.5h4.5a.5.5 0 0 1 .5.5v4.5a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5zM14.5 4.5H19a.5.5 0 0 1 .5.5v4.5a.5.5 0 0 1-.5.5h-4.5a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5zM5 14h4.5a.5.5 0 0 1 .5.5V19a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5v-4.5a.5.5 0 0 1 .5-.5zM14.5 14H19a.5.5 0 0 1 .5.5V19a.5.5 0 0 1-.5.5h-4.5a.5.5 0 0 1-.5-.5v-4.5a.5.5 0 0 1 .5-.5z',
  mikro: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3M8 21h8',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM19 14v1M14 19h1M18 18h2v2h-2z',
  licht: 'M8 3h8v4l-2 3v11h-4V10L8 7zM8 7h8M12 13v2',
  plus: 'M12 5v14M5 12h14',
  foto: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  zurueck: 'M15 18l-6-6 6-6',
  weiter: 'M9 18l6-6-6-6',
  hoch: 'M6 15l6-6 6 6',
  runter: 'M6 9l6 6 6-6',
  haken: 'M5 12.5l4.5 4.5L19 7',
  x: 'M6 6l12 12M18 6L6 18',
  stift: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  muell: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  lupe: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  sync: 'M20 11a8 8 0 0 0-14.7-4.3L4 8M4 4v4h4M4 13a8 8 0 0 0 14.7 4.3L20 16M20 20v-4h-4',
  wolke: 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z',
  lautsprecher: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  kalender: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  info: 'M12 8h.01M11 12h1v5h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  warnung: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  durchsicht: 'M3 5h18v14H3zM7 5v14M12 5v14M17 5v14',
  varroa: 'M12 8a4 3 0 1 0 0 6 4 3 0 0 0 0-6zM8 10L4 8M8 12H3M8 13l-4 2M16 10l4-2M16 12h5M16 13l4 2',
  behandlung: 'M10 3h4M11 3v5l-5 9a2 2 0 0 0 1.8 3h8.4a2 2 0 0 0 1.8-3l-5-9V3M8.5 14h7',
  fuetterung: 'M7 3h10l-1 4H8zM8 7l-1 13h10L16 7M9.5 12h5',
  ernte: 'M6 8h12v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zM6 8l1-4h10l1 4M9 13h6',
  notiz: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  gewicht: 'M9 8a3 3 0 1 1 6 0M7.5 8h9l3 12h-15zM10 14.5h4',
  stand: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  buch: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11',
  diagramm: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3',
  herz: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  stopp: 'M7.5 6.5h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z',
  drucker: 'M7 9V3.5h10V9M7 17H4.5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h15a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H17M7 14h10v6.5H7zM16.5 12h.01',
  schloss: 'M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11M12 15v2.5',
  zahnrad: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
};

// Gefüllte Formen (z. B. das Stopp-Quadrat) sind auch klein und ohne Farbe eindeutig
const GEFUELLT = new Set(['stopp']);

export function icon(name, groesse = 22) {
  return svg('svg', { viewBox: '0 0 24 24', width: groesse, height: groesse, fill: GEFUELLT.has(name) ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ic' },
    svg('path', { d: ICONS[name] || ICONS.info }));
}

// ---------------------------------------------------------------------------
// Rückmeldungen
// ---------------------------------------------------------------------------

let toastTimer = null;
let toastNummer = 0;
const ERFOLG = /(gespeichert|gelöscht|angelegt|erledigt|geladen|erstellt|übernommen|abgeglichen|entfernt|saved|deleted|created|added|done|loaded|applied|synced|removed)/i;
// nurHier: Der Toast (z. B. „Rückgängig“) gilt nur für die aktuelle Ansicht und verschwindet beim Routenwechsel,
// damit ein Tipp auf einer anderen Seite nicht unbemerkt etwas im Hintergrund zurücknimmt.
export function toast(text, { aktion, beiAktion, dauer = 3200, nurHier = false } = {}) {
  const el = document.getElementById('toast');
  if (!el) return;
  const nummer = ++toastNummer;
  if (nurHier) {
    const weg = () => { window.removeEventListener('hashchange', weg); if (nummer === toastNummer) toastAus(); };
    window.addEventListener('hashchange', weg);
    setTimeout(() => window.removeEventListener('hashchange', weg), dauer + 3000);
  }
  const symbol = h('span.toast-symbol', { 'data-art': ERFOLG.test(text) ? 'ok' : 'info' }, icon(ERFOLG.test(text) ? 'haken' : 'info', 18));
  el.classList.toggle('toast-mit-aktion', Boolean(aktion));
  el.replaceChildren(symbol, h('span.toast-text', text), ...(aktion ? [h('button.toast-aktion', { type: 'button', onclick: () => { el.hidden = true; beiAktion && beiAktion(); } }, aktion)] : []));
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, aktion ? dauer + 2500 : dauer);
}

export function toastAus() {
  const el = document.getElementById('toast');
  if (el) el.hidden = true;
  clearTimeout(toastTimer);
}

// Modaler Dialog im Seiteninhalt (ersetzt confirm/alert). Liefert ein Promise.
// Knöpfe mit „neben: true“ (z. B. Löschen) stehen dezent links unten, getrennt von den Hauptaktionen;
// mit „neutral: true“ ohne Gefahrfarbe (z. B. „Neuer Stand“).
// Eingabefelder bekommen nur mit „fokusFeld“ den Fokus, damit sich auf dem Handy nicht ungefragt die Tastatur öffnet.
// Der Inhalt steht in einem Formular: Enter in einem Eingabefeld löst den Primärknopf aus. Tab bleibt im Dialog,
// der Hintergrund ist solange inert, beim Schließen kehrt der Fokus zurück.
// pruefen(wert): läuft vor dem Schließen über einen Knopf (nicht bei Escape/Abbrechen mit wert null). Liefert sie
// einen Fehler (Text oder { text, feld }), bleibt der Dialog mit allen Eingaben offen und zeigt den Fehler an.
// fokusAnfang: der Fokus liegt zuerst auf dem Dialog selbst statt auf dem Primärknopf – für Dialoge, die mit
// Vorbelegung Daten ändern (ein versehentliches Enter oder Doppeltippen soll nicht gleich speichern)
export function dialog({ titel, text, inhalt, knoepfe = [{ text: 'OK', wert: true, primaer: true }], schliessbar = true, fokusFeld = false, fokusAnfang = false, pruefen = null }) {
  return new Promise((resolve) => {
    const wurzel = document.getElementById('dialog-wurzel');
    const vorher = document.activeElement;
    toastAus();
    // Schon gesperrte Bereiche (z. B. vom Sprach-Blatt) bleiben unangetastet
    const gesperrt = [...document.body.children].filter((el) => el !== wurzel && el.id !== 'toast' && el.tagName !== 'SCRIPT' && !el.inert);
    const schliessen = (wert) => {
      wurzel.hidden = true;
      wurzel.replaceChildren();
      for (const el of gesperrt) el.inert = false;
      document.removeEventListener('keydown', taste);
      if (vorher && vorher.focus) vorher.focus();
      resolve(wert);
    };
    const wertVon = (k) => (typeof k.wert === 'function' ? k.wert() : k.wert);
    const fehlerText = h('p.wachsen');
    const fehlerBox = h('div.hinweis.hinweis-gefahr', { role: 'alert', hidden: true }, icon('warnung', 20), fehlerText);
    const auswaehlen = (k) => {
      const wert = wertVon(k);
      const f = pruefen && wert !== null && wert !== undefined && wert !== false ? pruefen(wert) : null;
      if (!f) { schliessen(wert); return; }
      fehlerText.textContent = tr(typeof f === 'string' ? f : f.text);
      fehlerBox.hidden = false;
      const ziel = typeof f === 'object' && f.feld ? (f.feld.input || f.feld) : null;
      if (ziel && ziel.focus) ziel.focus();
      else fehlerBox.scrollIntoView({ block: 'nearest' });
    };
    const haupt = knoepfe.filter((k) => !k.neben);
    const neben = knoepfe.filter((k) => k.neben);
    const primaer = haupt.find((k) => k.primaer);
    const knopfEl = (k) => h('button', {
      // Der Primärknopf sendet das Formular ab (auch per Enter); onsubmit schließt mit seinem Wert
      type: k === primaer ? 'submit' : 'button',
      class: `btn ${k.primaer ? 'btn-primaer' : ''} ${k.gefahr && !k.neben ? 'btn-gefahr' : ''} ${k.neben ? 'btn-neben' : ''} ${k.neben && k.neutral ? 'btn-neben-neutral' : ''}`,
      // Bei drei und mehr Aktionen steht Abbrechen immer zuletzt (CSS .dialog-knoepfe-viele)
      'data-abbrechen': k.text === 'Abbrechen' ? 'true' : null,
      onclick: k === primaer ? null : () => auswaehlen(k),
    }, k.icon ? icon(k.icon, 20) : null, h('span', k.text));
    const box = h('div.dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titel ? 'dialog-titel' : null, tabindex: '-1' },
      h('form.dialog-form', { method: 'dialog', novalidate: true, onsubmit: (e) => { e.preventDefault(); if (primaer) auswaehlen(primaer); } },
        titel ? h('h2', { id: 'dialog-titel' }, titel) : null,
        pruefen ? fehlerBox : null,
        text ? h('p.dialog-text', text) : null,
        inhalt || null,
        h('div.dialog-knoepfe', { class: haupt.length === 1 ? 'dialog-knoepfe-einzeln' : haupt.length > 2 ? 'dialog-knoepfe-viele' : '' }, haupt.map(knopfEl)),
        neben.length ? h('div.dialog-neben', neben.map(knopfEl)) : null));
    const fokussierbar = () => [...box.querySelectorAll('button, input, select, textarea, a[href], summary, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.disabled && el.getClientRects().length);
    const taste = (e) => {
      if (e.key === 'Escape' && schliessbar) { schliessen(null); return; }
      if (e.key !== 'Tab') return;
      const ziele = fokussierbar();
      const aktiv = document.activeElement;
      if (!ziele.length) { e.preventDefault(); box.focus(); return; }
      const aussen = aktiv === box || !box.contains(aktiv);
      if (e.shiftKey && (aussen || aktiv === ziele[0])) { e.preventDefault(); ziele[ziele.length - 1].focus(); }
      else if (!e.shiftKey && (aussen || aktiv === ziele[ziele.length - 1])) { e.preventDefault(); ziele[0].focus(); }
    };
    wurzel.replaceChildren(h('div.dialog-hintergrund', { onclick: () => schliessbar && schliessen(null) }), box);
    wurzel.hidden = false;
    for (const el of gesperrt) el.inert = true;
    document.addEventListener('keydown', taste);
    const feldZiel = fokusFeld ? box.querySelector('input, textarea, select') : null;
    const primaerEl = primaer && !fokusAnfang ? box.querySelector('button[type=submit]') : null;
    (feldZiel || primaerEl || box).focus({ preventScroll: true });
  });
}

// Nach dem Neuzeichnen: Ist der Fokus mit dem auslösenden Knopf verschwunden (body), auf die Überschrift setzen
export function fokusUeberschrift() {
  const a = document.activeElement;
  if (a && a !== document.body && a.isConnected) return;
  const ziel = document.querySelector('#inhalt h1, #inhalt h2') || document.getElementById('kopf-titel');
  if (!ziel) return;
  if (!ziel.matches('button, a[href], input, select, textarea')) ziel.setAttribute('tabindex', '-1');
  ziel.focus({ preventScroll: true });
}

// Beschriftung des Primärknopfs im offenen Dialog ändern (z. B. „Trotzdem speichern“ nach einer Warnung in pruefen)
export function dialogPrimaerText(text) {
  const el = document.querySelector('#dialog-wurzel .dialog-knoepfe button[type=submit] > span');
  if (el) el.textContent = tr(text);
}

export function bestaetigen(titel, text, { ja = 'Löschen', gefahr = true } = {}) {
  return dialog({ titel, text, knoepfe: [{ text: 'Abbrechen', wert: false }, { text: ja, wert: true, primaer: !gefahr, gefahr }] });
}

// ---------------------------------------------------------------------------
// Formular-Bausteine (handschuhtauglich: große Flächen)
// ---------------------------------------------------------------------------

let feldZaehler = 0;
export function feldId(name) {
  feldZaehler += 1;
  return `f-${name}-${feldZaehler}`;
}

// Das Label zeigt auf das Eingabefeld im Bedienelement (beim Zähler auf das input, nicht den Rahmen).
// Auswahlgruppen ohne Eingabefeld (Segmente, Chips) werden über aria-labelledby benannt.
export function feld(label, control, hinweis) {
  const eingabeEl = control.input || (control.matches && control.matches('input, select, textarea') ? control : control.querySelector && control.querySelector('input,select,textarea'));
  const labelAttrs = {};
  if (eingabeEl && eingabeEl.id) labelAttrs.for = eingabeEl.id;
  else if (control.matches && control.matches('[role=radiogroup], .chips')) {
    labelAttrs.id = feldId('label');
    if (!control.getAttribute('role')) control.setAttribute('role', 'group');
    control.setAttribute('aria-labelledby', labelAttrs.id);
  }
  if (control.beschriften && typeof label === 'string') control.beschriften(label);
  return h('div.feld', h('label.feld-label', labelAttrs, label), control, hinweis ? h('p.feld-hinweis', hinweis) : null);
}

export function gruppe(titel, ...kinder) {
  return h('fieldset.gruppe', h('legend', titel), ...kinder);
}

// Der Wert kommt als Eigenschaft, nicht als Attribut – so steht z. B. der Zugangsschlüssel nicht im DOM
export function eingabe(name, wert, attrs = {}) {
  const el = h('input.eingabe', { id: attrs.id || feldId(name), name, ...attrs });
  feldUebersetzen(el, name);
  el.value = wert ?? '';
  return el;
}

export function textfeld(name, wert, attrs = {}) {
  const t = h('textarea.eingabe', { id: attrs.id || feldId(name), name, rows: 3, ...attrs });
  t.value = wert ?? '';
  return t;
}

export function auswahl(name, optionen, wert, attrs = {}) {
  const s = h('select.eingabe', { id: attrs.id || feldId(name), name, ...attrs },
    (attrs.leer !== false) ? h('option', { value: '' }, attrs.leerText || '–') : null,
    optionen.map((o) => {
      const [v, t] = Array.isArray(o) ? o : [o, o];
      return h('option', { value: v, selected: String(v) === String(wert ?? '') }, t);
    }));
  return s;
}

// Segmentierte Auswahl (Einzelwahl), Wert über .wert lesbar; erneutes Tippen hebt die Wahl auf.
// Die Beschriftung steht in einem eigenen span, damit der Haken beim Wählen keine Breite verschiebt.
// label: zugänglicher Name, falls die Gruppe nicht über feld() bzw. aria-labelledby benannt wird.
export function segmente(name, optionen, wert, { onchange, spalten, art = '', label } = {}) {
  const box = h('div.segmente', { role: 'radiogroup', 'data-name': name, 'aria-label': label || null, class: art, style: spalten ? { gridTemplateColumns: `repeat(${spalten}, minmax(0, 1fr))` } : null });
  box.wert = wert ?? null;
  const knoepfe = optionen.map(([v, t, klasse]) => {
    const b = h('button.segment', { type: 'button', role: 'radio', class: klasse || '', 'aria-checked': String(v === box.wert), onclick: () => {
      box.setze(box.wert === v ? null : v);
      if (onchange) onchange(box.wert);
    } }, h('span.segment-text', t));
    b.dataset.v = String(v);
    return b;
  });
  box.setze = (neu) => {
    box.wert = neu ?? null;
    knoepfe.forEach((b, i) => b.setAttribute('aria-checked', String(optionen[i][0] === box.wert)));
  };
  box.append(...knoepfe);
  return box;
}

// Ja/Nein-Auswahl. Gewählt ist immer neutral; nur wo „nein“ ein Alarm ist (weisellos), wird es rot mit „!“.
export function jaNeinFeld(name, wert, labels = ['ja', 'nein'], { alarmBeiNein = false } = {}) {
  return segmente(name, [[true, labels[0]], [false, labels[1], alarmBeiNein ? 'seg-gefahr' : '']], wert, { spalten: 2, art: 'segmente-haken' });
}

// Zeile „Beschriftung · Ja/Nein“: die Beschriftung benennt die Gruppe für Screenreader
export function jaNeinZeile(label, el) {
  const id = feldId('zeile');
  el.setAttribute('aria-labelledby', id);
  return h('div.ja-nein-zeile', h('span.feld-label', { id }, label), el);
}

// Mehrfachauswahl als Chips
export function chips(name, optionen, werte = [], { onchange } = {}) {
  const box = h('div.chips', { 'data-name': name });
  box.werte = new Set(werte);
  const knoepfe = Object.entries(optionen).map(([v, t]) => h('button.chip', { type: 'button', 'aria-pressed': String(box.werte.has(v)), onclick: (e) => {
    if (box.werte.has(v)) box.werte.delete(v); else box.werte.add(v);
    e.currentTarget.setAttribute('aria-pressed', String(box.werte.has(v)));
    if (onchange) onchange([...box.werte]);
  } }, h('span.chip-text', t)));
  box.setze = (liste) => {
    box.werte = new Set(liste || []);
    Object.keys(optionen).forEach((v, i) => knoepfe[i].setAttribute('aria-pressed', String(box.werte.has(v))));
    if (onchange) onchange([...box.werte]);
  };
  box.append(...knoepfe);
  return box;
}

// Zahlenfeld mit großen −/+ Tasten. Leer ergibt der erste Tipp auf + den Wert min + schritt (bei 0 also 1),
// mit start (z. B. das laufende Jahr) beginnen + und − bei start. Langes Drücken zählt schnell weiter.
// vorschlaege: Schnellwahl-Chips unter dem Feld (z. B. [6, 8, 10, 12]).
// label: Feldname für die Tasten („… erhöhen“); ohne label setzt feld() ihn.
// max begrenzt nur die Tasten: Ein höherer getippter oder diktierter Wert bleibt stehen (mit Hinweis beim Tippen).
export function zaehler(name, wert, { min = 0, max = 999, schritt = 1, einheit = '', vorschlaege = null, label = '', start = null } = {}) {
  const id = feldId(name);
  const input = h('input.eingabe.zaehler-wert', { id, name, type: 'number', inputmode: 'decimal', min, max, step: schritt, value: wert ?? '', placeholder: einheit ? '–' : null });
  // Mit Einheit stehen Zahl und Einheit gemeinsam in der Mitte: das Feld ist so breit wie sein Inhalt
  const breite = () => { if (einheit) input.style.width = `${Math.max(1, String(input.value).length) + 1}ch`; };
  input.addEventListener('input', breite);
  const begrenzt = (x) => Math.min(max, Math.max(min, Math.round(x * 100) / 100));
  const setzenMitMeldung = (v) => {
    input.value = String(v);
    breite();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const aendern = (d) => {
    const alt = input.value === '' ? null : Number(input.value);
    if (alt === null || !Number.isFinite(alt)) setzenMitMeldung(start !== null ? begrenzt(start) : d > 0 ? begrenzt(min + schritt) : min);
    // Über max zählt + nicht weiter und − nicht auf max zurück
    else if (alt > max) { if (d < 0) setzenMitMeldung(Math.max(min, Math.round((alt + d) * 100) / 100)); }
    else setzenMitMeldung(begrenzt(alt + d));
  };
  // Getippte Werte unter min auf min heben; eine zu kurze Zahl (z. B. „25“ beim Jahr) bleibt für die Formularprüfung stehen.
  // Über max bleibt der Wert wie beim Diktat erhalten, ein Hinweis bittet ums Prüfen.
  input.addEventListener('change', () => {
    if (input.value === '') return;
    const x = Number(input.value);
    if (!Number.isFinite(x)) return;
    if (x > max) { toast(trf`${x.toLocaleString(ORT)} liegt über dem üblichen Höchstwert ${max.toLocaleString(ORT)}${einheit ? trf`\u00a0${einheit}` : ''} – bitte prüfen`); return; }
    if (x < min && String(Math.trunc(Math.abs(x))).length < String(Math.trunc(Math.abs(min))).length) return;
    const b = begrenzt(x);
    if (b !== x) setzenMitMeldung(b);
  });
  // Gedrückt halten: nach 400 ms alle 120 ms einen Schritt, nach einigen Schritten schneller
  const taste = (richtung, zeichen) => {
    let timer = null;
    let gehalten = false;
    const halt = () => { clearTimeout(timer); timer = null; };
    const b = h('button.zaehler-knopf', {
      type: 'button',
      'aria-label': richtung > 0 ? 'mehr' : 'weniger',
      onclick: () => { if (gehalten) { gehalten = false; return; } aendern(richtung * schritt); },
      onpointerdown: (e) => {
        if (e.button !== 0) return;
        gehalten = false;
        halt();
        let n = 0;
        const takt = () => {
          // Ansicht beim Halten gewechselt: pointerup kommt nie an, also selbst aufhören
          if (!b.isConnected) { halt(); return; }
          gehalten = true;
          aendern(richtung * schritt);
          n += 1;
          timer = setTimeout(takt, n > 20 ? 40 : n > 8 ? 70 : 120);
        };
        timer = setTimeout(takt, 400);
      },
      onpointerup: halt,
      onpointerleave: halt,
      onpointercancel: halt,
      onkeydown: () => { gehalten = false; },
      oncontextmenu: (e) => e.preventDefault(),
    }, zeichen);
    return b;
  };
  const minus = taste(-1, '−');
  const plus = taste(1, '+');
  const box = h('div.zaehler',
    minus,
    einheit ? h('label.zaehler-mitte', { for: id }, input, h('span.zaehler-einheit', einheit)) : h('div.zaehler-mitte', input),
    plus);
  box.id = id + '-box';
  let aussen = box;
  let schnell = null;
  if (vorschlaege && vorschlaege.length) {
    // Die Einheit weicht auf sehr schmalen Geräten (CSS), sie steht ja im Zähler darüber
    schnell = h('div.zaehler-vorschlaege', { role: 'group', 'aria-label': 'Schnellwahl' },
      vorschlaege.map((v) => h('button.chip', { type: 'button', onclick: () => setzenMitMeldung(v) },
        h('span', String(v).replace('.', KOMMA), einheit ? h('span.chip-einheit', trf`\u00a0${einheit}`) : null))));
    aussen = h('div.zaehler-gruppe', box, schnell);
  }
  aussen.input = input;
  Object.defineProperty(aussen, 'wert', { get: () => (input.value === '' ? null : Number(input.value)) });
  aussen.setze = (v) => { input.value = v === null || v === undefined ? '' : String(v); breite(); };
  aussen.beschriften = (text) => {
    minus.setAttribute('aria-label', tr(trf`${text} verringern`));
    plus.setAttribute('aria-label', tr(trf`${text} erhöhen`));
    if (schnell) schnell.setAttribute('aria-label', tr(trf`Schnellwahl ${text}`));
  };
  if (label) aussen.beschriften(label);
  breite();
  return aussen;
}

export function leer(titel, text, ...aktionen) {
  return h('div.leer', h('p.leer-titel', titel), text ? h('p.leer-text', text) : null, aktionen.length ? h('div.leer-aktionen', aktionen) : null);
}

export function knopf(text, onclick, { art = '', icon: ic, typ = 'button', label, aktion } = {}) {
  return h('button', { type: typ, class: `btn ${art}`.trim(), onclick, 'aria-label': label, 'data-aktion': aktion }, ic ? icon(ic, 20) : null, text ? h('span', text) : null);
}

export function herunterladen(dateiname, inhalt, mime = 'application/octet-stream') {
  const blob = inhalt instanceof Blob ? inhalt : new Blob([inhalt], { type: mime });
  // In der Android-App speichert Android die Datei (Download/HiveWhisper)
  if (androidApp()) {
    androidSpeichern(dateiname, blob)
      .then((ort) => toast(ort ? trf`Gespeichert unter ${ort}` : 'Speichern hat nicht geklappt.',
        ort && androidTeilenMoeglich() ? { dauer: 8000, aktion: 'Teilen', beiAktion: androidTeilen } : { dauer: 6000 }))
      .catch(() => toast('Speichern hat nicht geklappt.'));
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: dateiname, style: { display: 'none' } });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}

// attrs: z. B. { capture: 'environment' } öffnet am Handy gleich die Kamera
export function dateiWaehlen(accept, attrs = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, style: { display: 'none' } });
    for (const [k, v] of Object.entries(attrs)) input.setAttribute(k, v);
    input.addEventListener('cancel', () => { input.remove(); resolve(null); });
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      input.remove();
      resolve(f || null);
    });
    document.body.append(input);
    input.click();
  });
}
