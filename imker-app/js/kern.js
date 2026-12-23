// Gemeinsamer Zustand, Navigation und kleine Bausteine, die mehrere Ansichten nutzen.

import { hole, alle, speichere, metaLesen, metaSchreiben } from './db.js';
import { isoDatum, koeniginFarbe, volkBezeichnung, telefonAus, telefonAnzeige, formatDatum } from './logik.js';
import { h, icon } from './ui.js';
import { androidLeistenfarbe } from './android.js';
import { tr, trf } from './i18n.js';

export const zustand = {
  route: '/heute',
  vorbelegung: null, // Felder aus einem Sprachbefehl für das nächste Formular
  formularAktiv: null, // { typ, anwenden(felder), speichern() } solange ein Formular offen ist
  diktatUmschalten: null, // gesetzt, solange ein Eintragsformular mit Freihand-Diktat offen ist
  // Ablauf über mehrere Völker (z. B. Standrundgang). Ist folge gesetzt, ruft ein neues Einzel-Eintragsformular
  // nach dem Speichern naechste(volkId) statt zurück; die Diktat-Befehle „überspringen“, „zurück zu Volk n“
  // und „Rundgang beenden“ gehen an ueberspringen(volkId), zurueckZu(volkId) und beenden().
  // Jede Funktion liefert die Route des nächsten Formulars (das Formular öffnet sie) oder null (das Formular
  // geht zurück). kopf: optionales Element, das oben im Formular steht (z. B. „Volk 2 von 5“).
  // zurueckZu darf { bleiben: Meldung } liefern: dann bleibt das Formular samt Eingaben und Diktat, die Meldung wird gezeigt.
  // naechste bekommt die Id des gespeicherten Eintrags mit; mit eintragId gilt folge auch für das Bearbeiten dieses Eintrags.
  // Wer folge setzt, setzt es beim Verlassen des Ablaufs wieder auf null.
  // { naechste(volkId, eintragId) → Route|null, ueberspringen(volkId) → Route|null, beenden() → Route|null,
  //   zurueckZu?(volkId) → Route|null|{ bleiben }, verwerfen?() (ungespeicherte Eingaben per Diktat verworfen),
  //   kopf?: Element, eintragId?: Id }
  folge: null,
};

// Das Mikrofon in der Tab-Leiste zeigt, ob es einen Sprachbefehl startet oder das Diktat im Formular,
// und ob gerade zugehört wird.
export function mikroAnzeigen({ modus, hoert } = {}) {
  const k = document.getElementById('mikro');
  if (!k) return;
  if (modus) k.dataset.modus = modus;
  if (hoert !== undefined) k.dataset.hoert = String(Boolean(hoert));
  const diktat = k.dataset.modus === 'diktat';
  const aktiv = k.dataset.hoert === 'true';
  k.setAttribute('aria-label', tr(diktat ? (aktiv ? 'Diktat beenden' : 'Diktat starten (Taste M)') : 'Sprachbefehl (Taste M)'));
  if (diktat) k.setAttribute('aria-pressed', String(aktiv));
  else k.removeAttribute('aria-pressed');
  const text = k.querySelector('.tab-mikro-text');
  if (text) text.textContent = tr(aktiv ? 'Stopp' : diktat ? 'Diktat' : 'Sprechen');
  // Beim Zuhören zeigt der Kreis ein Stopp-Quadrat: eindeutig auch ohne Farbe und ohne Beschriftung
  const kreis = k.querySelector('.tab-mikro-kreis');
  const symbol = aktiv ? 'stopp' : 'mikro';
  if (kreis && kreis.dataset.symbol !== symbol) {
    kreis.dataset.symbol = symbol;
    kreis.replaceChildren(icon(symbol, aktiv ? 26 : 28));
  }
}

// Seitenkopf: Titel und – in Erfassungsformularen – das Volk als farbige Beutenkachel,
// damit am Stand mit mehreren gleichen Beuten keine Verwechslung passiert.
// kompakt: der Volkname weicht schon bei mittleren Breiten der Beutenkachel allein (z. B. „Varroa bearbeiten“)
export function kopfTitelSetzen(titel, volk = null, zusatz = '', { kompakt = false } = {}) {
  const el = document.getElementById('kopf-titel');
  if (!el) return;
  el.classList.toggle('kopf-titel-kompakt', Boolean(kompakt && volk));
  if (!volk && !zusatz) { el.textContent = tr(titel || ''); el.classList.remove('kopf-titel-volk'); return; }
  el.classList.add('kopf-titel-volk');
  el.replaceChildren(
    h('span.kopf-titel-text', titel),
    h('span.kopf-volk',
      volk ? beuteKachel(volk, 'mini') : null,
      h('span.kopf-volk-name', volk ? (volk.name || trf`Volk ${volk.nummer}`) : zusatz),
      volk ? h('span.nur-sr', trf` (Volk ${volk.nummer})`) : null));
}

// ---------------------------------------------------------------------------
// Navigation (Hash-Routing, funktioniert auch mit der Zurück-Taste des Handys)
// ---------------------------------------------------------------------------

let zeichnen = () => {};
let tiefe = 0;
let eigeneAenderung = false;

export function setzeZeichner(fn) {
  zeichnen = fn;
}

export function routeAusHash() {
  const roh = (location.hash || '').replace(/^#/, '');
  return roh.startsWith('/') ? roh : '/heute';
}

export function gehe(pfad, { ersetzen = false } = {}) {
  zustand.route = pfad;
  try {
    if (routeAusHash() !== pfad || !location.hash) {
      eigeneAenderung = true;
      if (ersetzen) location.replace(`#${pfad}`);
      else { location.hash = pfad; tiefe += 1; }
    }
  } catch {
    /* Hash nicht setzbar (z. B. eingebettete Vorschau) – direkt zeichnen */
  }
  zeichnen();
}

export function zurueck(ersatz = '/heute') {
  if (tiefe > 0) {
    tiefe -= 1;
    eigeneAenderung = true;
    history.back();
    // Falls der Browser kein hashchange liefert (eingebettet), nach kurzer Zeit selbst wechseln
    setTimeout(() => { if (eigeneAenderung) { eigeneAenderung = false; zustand.route = ersatz; zeichnen(); } }, 350);
  } else {
    gehe(ersatz, { ersetzen: true });
  }
}

export function hashBeobachten() {
  window.addEventListener('hashchange', () => {
    // gehe() hat schon gezeichnet – ein zweites Zeichnen würde die Vorbelegung des Formulars verwerfen
    if (eigeneAenderung && routeAusHash() === zustand.route) { eigeneAenderung = false; return; }
    if (!eigeneAenderung && tiefe > 0) tiefe -= 1;
    eigeneAenderung = false;
    zustand.route = routeAusHash();
    zeichnen();
  });
}

export function neuZeichnen() {
  zeichnen();
}

// ---------------------------------------------------------------------------
// Einstellungen
// ---------------------------------------------------------------------------

const BETRIEB_STANDARD = { imkerName: '', anschrift: '', registriernummer: '', einfuetterungZiel: 15, veterinaeramt: '', bienensachverstaendiger: '' };
const GERAET_STANDARD = { theme: 'system', sprachausgabe: false, signalton: true, sprachquelle: 'auto', inaktiveZeigen: false, letzteSicherung: null,
  // Android-App: tägliche Erinnerung an fällige Aufgaben
  erinnerung: false, erinnerungZeit: '08:00',
  // Sprachnachrichten im Hintergrund erkennen (sprachwarte.js): nach dem Sprechen gleich weiter
  sprachHintergrund: true };

export function betrieb() {
  return { ...BETRIEB_STANDARD, ...(hole('einstellungen', 'betrieb') || {}) };
}

export async function betriebSpeichern(neu) {
  // Unter Einstellungen gespeichert: Die Nummer des Veterinäramts gilt damit als bestätigt
  if ('veterinaeramt' in neu) await metaSchreiben('vetNummer', { nummer: telefonAus(neu.veterinaeramt), anzeige: telefonAnzeige(neu.veterinaeramt), alt: null, am: null });
  return speichere('einstellungen', { ...betrieb(), ...neu, id: 'betrieb' });
}

// Die Nummer des Veterinäramts kommt mit den Betriebsdaten auch über Abgleich oder Sicherung. Ändert sie sich so,
// wird das nicht still übernommen: einmal melden (Rückgabe) und „geändert am …“ zeigen, bis sie unter Einstellungen
// gespeichert wird. Eine erste Nummer oder eine entfernte zählt nicht als Änderung.
export async function vetNummerPruefen() {
  const vet = betrieb().veterinaeramt;
  const nummer = telefonAus(vet);
  const bekannt = metaLesen('vetNummer');
  if (!nummer || (bekannt && bekannt.nummer === nummer)) return null;
  const neu = { nummer, anzeige: telefonAnzeige(vet), alt: null, am: null };
  if (bekannt && bekannt.nummer) Object.assign(neu, { alt: bekannt.anzeige || bekannt.nummer, am: isoDatum() });
  await metaSchreiben('vetNummer', neu);
  return neu.am ? neu : null;
}

export function vetAenderung() {
  const v = metaLesen('vetNummer');
  return v && v.am && v.nummer === telefonAus(betrieb().veterinaeramt) ? v : null;
}

export function vetGeaendertHinweis() {
  const v = vetAenderung();
  return v ? h('p.feld-hinweis.nummer-geaendert', { role: 'note' }, h('strong', trf`Nummer geändert am ${formatDatum(v.am)}`),
    trf` (über Abgleich oder Sicherung, vorher ${v.alt}) – bitte prüfen und unter Einstellungen speichern.`) : null;
}

// Anruf beim Veterinäramt mit sichtbarer Nummer, sonst der Verweis auf die Einstellungen
export function vetAnruf() {
  const vet = betrieb().veterinaeramt;
  const nummer = telefonAus(vet);
  if (!nummer) return [h('p', 'Die Nummer des Veterinäramts kannst du unter Mehr → Einstellungen eintragen.')];
  return [h('a.btn.btn-gefahr', { href: `tel:${nummer}` }, h('span', trf`Veterinäramt anrufen (${telefonAnzeige(vet)})`)), vetGeaendertHinweis()];
}

// Faulbrut-Verdacht in Dialogen (Wanderung, Auflösen, Ableger): Warnung mit Anruf beim Veterinäramt
export function faulbrutWarnung(fett, text) {
  return h('div.hinweis.hinweis-gefahr', { role: 'note', 'data-faulbrut': 'true' }, icon('warnung', 20),
    h('div.stapel.wachsen',
      h('p', h('strong', fett), text),
      vetAnruf()));
}

export function geraet() {
  return { ...GERAET_STANDARD, ...(metaLesen('geraet') || {}) };
}

export async function geraetSpeichern(neu) {
  const wert = { ...geraet(), ...neu };
  await metaSchreiben('geraet', wert);
  themeAnwenden(wert.theme);
  // Kopie auf dem Server (über den Abgleich), damit sie nach gelöschten Browserdaten zurückkommt – je Gerätetyp
  try { await geraetSichern(wert); } catch { /* nur Komfort */ }
  return wert;
}

// Handy und PC haben eigene Geräte-Einstellungen; die Kopie liegt in „einstellungen“ (wird abgeglichen)
export function geraetSicherungsId() {
  let mobil = false;
  try { mobil = navigator.userAgentData ? navigator.userAgentData.mobile === true : /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent); } catch { /* PC */ }
  return mobil ? 'geraet-handy' : 'geraet-pc';
}
export async function geraetSichern(wert = geraet()) {
  const sync = metaLesen('sync');
  if (!sync || !sync.url) return;
  const { letzteSicherung, ...rest } = wert;
  const alt = hole('einstellungen', geraetSicherungsId());
  if (alt && Object.keys(rest).every((k) => JSON.stringify(alt[k]) === JSON.stringify(rest[k]))) return;
  await speichere('einstellungen', { ...rest, id: geraetSicherungsId() });
}
// Nach dem Wiederverbinden: gesicherte Geräte-Einstellungen übernehmen (nur bekannte Schlüssel)
export async function geraetZurueckholen() {
  const kopie = hole('einstellungen', geraetSicherungsId());
  if (!kopie) return false;
  const wert = {};
  for (const k of Object.keys(GERAET_STANDARD)) if (k !== 'letzteSicherung' && kopie[k] !== undefined) wert[k] = kopie[k];
  for (const k of Object.keys(kopie)) if (!(k in GERAET_STANDARD) && !['id', 'erstellt', 'geaendert', '_sync', 'geloescht', 'geloeschtAm'].includes(k)) wert[k] = kopie[k];
  await metaSchreiben('geraet', { ...geraet(), ...wert });
  themeAnwenden(geraet().theme);
  return true;
}

export function themeAnwenden(theme = geraet().theme) {
  // In der eingebetteten Vorschau bestimmt die Umgebung das Farbschema
  if (window.IMKER_VORSCHAU && theme === 'system') return;
  const root = document.documentElement;
  if (theme === 'hell') root.setAttribute('data-theme', 'light');
  else if (theme === 'dunkel') root.setAttribute('data-theme', 'dark');
  else root.removeAttribute('data-theme');
  const dunkel = theme === 'dunkel' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute('content', dunkel ? '#181825' : '#e6e9ef');
  androidLeistenfarbe(dunkel ? '#181825' : '#e6e9ef');
  // Für farbschema.js beim nächsten Start (IndexedDB ist dann noch nicht gelesen)
  try { localStorage.setItem('imker-theme', theme); } catch { /* nur Komfort */ }
}

export function heute() {
  return isoDatum();
}

// ---------------------------------------------------------------------------
// Völker & Stände
// ---------------------------------------------------------------------------

export const BEUTENFARBEN = {
  natur: { name: 'Holz natur', farbe: '#c89b62', schrift: '#1e1a14' },
  blau: { name: 'Blau', farbe: '#3d6fb6', schrift: '#ffffff' },
  gelb: { name: 'Gelb', farbe: '#e9b500', schrift: '#1e1a14' },
  gruen: { name: 'Grün', farbe: '#4a8246', schrift: '#ffffff' },
  weiss: { name: 'Weiß', farbe: '#f2f0ea', schrift: '#1e1a14' },
  rot: { name: 'Rot', farbe: '#b5463a', schrift: '#ffffff' },
  tuerkis: { name: 'Türkis', farbe: '#2a7f7d', schrift: '#ffffff' },
  grau: { name: 'Grau', farbe: '#6f746b', schrift: '#ffffff' },
};

export function beuteKachel(volk, groesse = '') {
  const f = BEUTENFARBEN[volk && volk.farbe] || BEUTENFARBEN.natur;
  const nummer = volk ? String(volk.nummer || '?') : '?';
  return h('span', {
    class: `beute ${groesse ? `beute-${groesse}` : ''} ${volk && volk.status && volk.status !== 'aktiv' ? 'beute-inaktiv' : ''}`,
    style: { '--beute': f.farbe, '--beute-schrift': f.schrift, fontSize: nummer.length > 2 ? '1.2em' : null },
    'aria-hidden': 'true',
  }, h('span.beute-nummer', nummer));
}

export function koeniginInfo(volk, { kurz = false } = {}) {
  const k = (volk && volk.koenigin) || {};
  if (!k.jahr) return h('span.leise', 'Königin unbekannt');
  const f = koeniginFarbe(k.jahr);
  // Ungültiges Jahr (Tippfehler, Sync, Import): ohne Farbpunkt anzeigen statt abzustürzen
  if (!f) return h('span.koenigin', h('span.koenigin-text', trf`${kurz ? '' : 'Königin '}${k.jahr} (Jahr prüfen)`));
  // Einzelteile umbrechen nur als Ganzes; der Trennpunkt am Zeilenanfang wird weggeschnitten (.teile)
  const teile = kurz ? [trf`${k.jahr}`] : [trf`Königin ${k.jahr}`, k.rasse, k.gezeichnet ? trf`gezeichnet (${f.name})` : null].filter(Boolean);
  return h('span.koenigin',
    h('span.koenigin-punkt', { style: { background: f.hex }, title: trf`Zeichenfarbe ${f.name}` }),
    h('span.koenigin-text.teile', teile.map((t) => h('span', t))));
}

export function aktiveVoelker() {
  return alle('voelker').filter((v) => !v.status || v.status === 'aktiv').sort(nachNummer);
}

export function nachNummer(a, b) {
  const na = parseInt(a.nummer, 10);
  const nb = parseInt(b.nummer, 10);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return String(a.nummer).localeCompare(String(b.nummer), 'de', { numeric: true });
}

export function volkName(id) {
  return volkBezeichnung(hole('voelker', id));
}

export function standName(id) {
  const s = id && hole('staende', id);
  return s ? s.name : '';
}
