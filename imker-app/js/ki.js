// KI-Deutung auf dem eigenen Server (POST /api/deuten, siehe pi-server/README.md): Anfrage bauen, Antwort gegen
// ki-schema.json prüfen, in dieselbe Struktur wie nachrichtDeuten (aktion 'mehrere') umwandeln und mit dem Ergebnis
// der Regeln vergleichen. Die Regeln antworten sofort, die KI läuft daneben und ersetzt nie still etwas.

import { syncEinstellungen, adressePruefen } from './sync.js';
import { messwerteJeVolk } from './nachricht.js';
import { faulbrutImText } from './englisch.js';
import { ENGLISCH } from './i18n.js';
import { grossAnfang, hoerfehlerBerichtigen } from './sprachbefehle.js';

export const KI_ZEITLIMIT = 100000;
export const KI_FEHLER = new Set(['ki-aus', 'ki-beschaeftigt', 'ki-nicht-erreichbar', 'ki-zeit', 'ki-ungueltig', 'ki-fehler', 'ki-zu-lang']);
const ISO_TAG = /^\d{4}-\d{2}-\d{2}$/;
const aktiv = (v) => !v.status || v.status === 'aktiv';
const fmt = (x) => String(x).replace('.', ',');
const normal = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// Wie der Server: Steuerzeichen und einzelne Ersatzzeichen raus, Leerraum zusammengefasst
const UNSICHTBAR = /[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/gu;
const sauber = (x, max = 500) => (typeof x === 'string' ? Array.from(x.replace(UNSICHTBAR, ' ').split(/\s+/).filter(Boolean).join(' ')).slice(0, max).join('') : '');
// Echtes Kalenderdatum (kein 2026-02-31) im Bereich von … bis
function echtesDatum(v, von = '2000-01-01', bis = '2100-12-31') {
  if (typeof v !== 'string' || !ISO_TAG.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && v >= von && v <= bis;
}
const tagPlus = (tag, n) => { const d = new Date(`${tag}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const tagText = (tag) => tag.split('-').reverse().join('.');
// Völker, die die KI kennt: ohne gelöschte, höchstens 500, aktive zuerst, das Kontextvolk immer
const kiVoelker = (voelker, volkId) => voelker.filter((v) => v && v.id && !v.geloescht)
  .sort((a, b) => Number(b.id === volkId) - Number(a.id === volkId) || Number(aktiv(b)) - Number(aktiv(a))).slice(0, 500);

export class KiFehler extends Error {
  constructor(code) {
    super(code);
    this.name = 'KiFehler';
    this.code = code;
  }
}

let schemaFrage = null;
export function kiSchemaLaden() {
  if (!schemaFrage) {
    schemaFrage = fetch('./ki-schema.json').then((r) => { if (!r.ok) throw new KiFehler('ki-fehler'); return r.json(); })
      .catch((err) => { schemaFrage = null; throw err; });
  }
  return schemaFrage;
}

// Schalter in den Einstellungen: ohne eigene Wahl an, sobald der Server die KI meldet
export function kiAn(g, st) {
  return g.ki === true || g.ki === false ? g.ki : Boolean(st && st.verfuegbar);
}

export function kiStatusText(st, serverDa) {
  if (!serverDa) return 'nicht eingerichtet (kein Server verbunden)';
  if (st.erreichbar === null) return 'wird geprüft …';
  if (st.erreichbar === false) return 'nicht erreichbar';
  if (!st.verfuegbar) return 'nicht eingerichtet';
  return `bereit${st.modell ? ` (${st.modell})` : ''}`;
}

// ---------------------------------------------------------------------------
// Anfrage
// ---------------------------------------------------------------------------

export function kiAnfrage(text, { voelker = [], staende = [], heute, volkId = null } = {}) {
  const vs = kiVoelker(voelker, volkId);
  return {
    text: hoerfehlerBerichtigen(String(text || '').trim()).slice(0, 4000),
    ...(ENGLISCH ? { sprache: 'en' } : {}),
    heute,
    kontextVolk: volkId && vs.some((v) => v.id === volkId) ? volkId : null,
    voelker: vs.map((v) => ({ id: v.id, nummer: String(v.nummer ?? ''), name: v.name || null, aktiv: aktiv(v), stand: v.standId || null })),
    staende: staende.filter((s) => s && s.id && !s.geloescht).slice(0, 100).map((s) => ({ id: s.id, name: String(s.name || '') })),
  };
}

// Keine Weiterleitung, Zeitlimit; signal bricht ab (Speichern vor der Antwort)
export async function kiDeuten(anfrage, { signal = null, ms = KI_ZEITLIMIT } = {}) {
  const s = syncEinstellungen();
  const adresse = adressePruefen(s.url);
  if (!adresse.ok || !s.token) throw new KiFehler('ki-aus');
  const ctrl = new AbortController();
  let zeitUm = false;
  const ab = () => ctrl.abort();
  if (signal) { if (signal.aborted) ctrl.abort(); else signal.addEventListener('abort', ab, { once: true }); }
  const t = setTimeout(() => { zeitUm = true; ctrl.abort(); }, ms);
  try {
    const res = await fetch(`${adresse.url}/api/deuten`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.token}` },
      body: JSON.stringify(anfrage), signal: ctrl.signal, cache: 'no-store', redirect: 'error',
    });
    const daten = await res.json().catch(() => null);
    if (res.ok && daten && daten.ok === true) return daten;
    throw new KiFehler(daten && KI_FEHLER.has(daten.fehler) ? daten.fehler : res.status === 504 ? 'ki-zeit' : 'ki-fehler');
  } catch (err) {
    if (err instanceof KiFehler) throw err;
    if (signal && signal.aborted) throw new KiFehler('abgebrochen');
    throw new KiFehler(zeitUm ? 'ki-zeit' : 'ki-nicht-erreichbar');
  } finally {
    clearTimeout(t);
    if (signal) signal.removeEventListener('abort', ab);
  }
}

// ---------------------------------------------------------------------------
// Antwort prüfen (wie der Server, gegen ki-schema.json)
// ---------------------------------------------------------------------------

function wertPruefen(d, v) {
  if (v === null || v === undefined) return undefined;
  if (d.art === 'janein') return typeof v === 'boolean' ? v : undefined;
  if (d.art === 'zahl') {
    if (typeof v !== 'number' || !Number.isFinite(v) || (d.ganz && !Number.isInteger(v))) return undefined;
    return (d.min === undefined || v >= d.min) && (d.max === undefined || v <= d.max) ? v : undefined;
  }
  if (d.art === 'auswahl') return d.werte.includes(v) ? v : undefined;
  if (d.art === 'liste') {
    if (!Array.isArray(v)) return undefined;
    const l = [...new Set(v.filter((x) => d.werte.includes(x)))];
    return l.length ? l : undefined;
  }
  if (d.art === 'datum') return echtesDatum(v) ? v : undefined;
  if (d.art === 'text') return sauber(v, Math.min(d.max || 500, 500)) || undefined;
  return undefined;
}

export function kiFelderPruefen(typ, felder, schema) {
  const def = schema.typen[typ];
  const aus = {};
  if (!def || !felder || typeof felder !== 'object' || Array.isArray(felder)) return aus;
  for (const [k, v] of Object.entries(felder)) {
    const d = Object.prototype.hasOwnProperty.call(def.felder, k) ? def.felder[k] : null;
    if (!d || d.ki === false) continue;
    const w = wertPruefen(d, v);
    if (w !== undefined) aus[k] = w;
  }
  return aus;
}

// Kommt die Angabe im Diktat vor? Präparat: jedes Wort mit Buchstaben („Oxuvar 5,7 %“ → „oxuvar“), Charge: als Ganzes
function imDiktat(wert, text, nurBuchstaben) {
  const t = ` ${normal(text)} `;
  const w = normal(wert);
  const teile = nurBuchstaben ? w.split(' ').filter((x) => /\p{L}/u.test(x)) : [];
  return Boolean(w) && (teile.length ? teile.every((x) => t.includes(` ${x} `)) : t.includes(` ${w} `));
}

// Wie der Server: biotechnisch nur mit Verfahren und ohne Arzneimittel-Angaben (sonst gilt die Präparat-Pflicht);
// Präparat und Charge nur, wenn sie im Diktat vorkommen – nie ein erfundenes Präparat ins Bestandsbuch
const ARZNEI_FELDER = ['mittel', 'wirkstoff', 'anwendung', 'menge', 'charge'];
export function kiBehandlungPruefen(f, text) {
  if (f.art === 'biotechnisch' && (!f.verfahren || ARZNEI_FELDER.some((k) => f[k] !== undefined))) f.art = 'arzneimittel';
  if (f.mittel && !imDiktat(f.mittel, text, true)) delete f.mittel;
  if (f.charge && !imDiktat(f.charge, text, false)) delete f.charge;
  return f;
}

// → { modell, dauerMs, eintraege, unklar }; Unbrauchbares geht mit seinem Beleg nach unklar, nichts still verloren.
// So streng wie der Server: nur Völker der Anfrage, echte Daten (−400 … +1 Tage), Texte ohne Steuerzeichen.
export function kiAntwortPruefen(daten, schema, { voelker = [], volkId = null, heute = null, text = '' } = {}) {
  if (!daten || typeof daten !== 'object' || daten.ok !== true || !Array.isArray(daten.eintraege)) throw new KiFehler('ki-ungueltig');
  const ids = new Set(kiVoelker(voelker, volkId).map((v) => v.id));
  const [von, bis] = heute && echtesDatum(heute) ? [tagPlus(heute, -400), tagPlus(heute, 1)] : [];
  const eintraege = [];
  const unklar = (Array.isArray(daten.unklar) ? daten.unklar : []).map((x) => sauber(x)).filter(Boolean).slice(0, 50);
  for (const e of daten.eintraege.slice(0, 50)) {
    if (!e || typeof e !== 'object') continue;
    const beleg = sauber(e.beleg);
    const typ = typeof e.typ === 'string' && Object.prototype.hasOwnProperty.call(schema.typen, e.typ) ? e.typ : null;
    const volkIds = Array.isArray(e.volkIds) ? [...new Set(e.volkIds)] : null;
    // Ein Datum, das nicht passt, wird nicht still zu heute: der Beleg geht nach unklar
    const datum = typ === 'aufgabe' || e.datum === null || e.datum === undefined ? null : echtesDatum(e.datum, von, bis) ? e.datum : undefined;
    const ok = typ && volkIds && volkIds.every((id) => ids.has(id)) && (volkIds.length || typ === 'aufgabe') && datum !== undefined;
    const felder = ok ? kiFelderPruefen(typ, e.felder, schema) : {};
    if (typ === 'behandlung') kiBehandlungPruefen(felder, text);
    // Notiz ohne Text, Erinnerung ohne Titel: nichts zu speichern
    const leer = (typ === 'notiz' && !felder.text) || (typ === 'aufgabe' && !felder.titel);
    if (!ok || leer) { if (beleg) unklar.push(beleg); continue; }
    eintraege.push({ volkIds, typ, datum, felder, beleg });
  }
  return {
    modell: sauber(daten.modell, 100) || null,
    dauerMs: Number.isFinite(daten.dauerMs) ? daten.dauerMs : null,
    eintraege,
    unklar: [...new Set(unklar)].slice(0, 50),
  };
}

// ---------------------------------------------------------------------------
// Beschriftung (wie die Pillen der Regeln)
// ---------------------------------------------------------------------------

const STUFEN = {
  sanftmut: ['', 'bösartig', 'nervös', 'sanft', 'sehr sanft'],
  wabensitz: ['', 'Wabensitz flüchtig', 'Wabensitz laufend', 'Wabensitz ruhig', 'Wabensitz fest'],
  schwarmtrieb: ['', 'starker Schwarmtrieb', 'Schwarmstimmung', 'leicht lenkbar', 'kein Schwarmtrieb'],
};
const BESONDERS = {
  weiselrichtig: (v) => (v ? 'weiselrichtig' : 'weisellos'),
  koeniginGesehen: (v) => (v ? 'Königin gesehen' : 'Königin nicht gesehen'),
  stifte: (v) => (v ? 'Stifte' : 'keine Stifte'),
  offeneBrut: (v) => (v ? 'offene Brut' : 'keine offene Brut'),
  verdeckelteBrut: (v) => (v ? 'verdeckelte Brut' : 'keine verdeckelte Brut'),
  brutbild: (v) => ({ geschlossen: 'Brutbild geschlossen', leicht_lueckig: 'Brutbild leicht lückig', lueckig: 'Brutbild lückig' }[v]),
  besetzteWaben: (v) => `${v} Wabengassen`,
  brutwaben: (v) => `${v} Brutwaben`,
  futter: (v) => `Futter ${v}`,
  platz: (v) => (v === 'eng' ? 'braucht Platz' : 'Platz ausreichend'),
  weiselzellen: (v) => ({ keine: 'keine Weiselzellen', naepfchen: 'Spielnäpfchen', bestiftet: 'Weiselzellen bestiftet', offen: 'Weiselzellen mit Larve', verdeckelt: 'Weiselzellen verdeckelt', nachschaffung: 'Nachschaffungszellen' }[v]),
  sanftmut: (v) => STUFEN.sanftmut[v],
  wabensitz: (v) => STUFEN.wabensitz[v],
  schwarmtrieb: (v) => STUFEN.schwarmtrieb[v],
  milben: (v) => `${v} Milben`,
  tage: (v) => `${v} ${v === 1 ? 'Tag' : 'Tage'}`,
  charge: (v) => `Charge ${v}`,
  los: (v) => `Los ${v}`,
  wassergehalt: (v) => `${fmt(v)} % Wasser`,
  honigraumAb: (v) => (v ? 'Honigraum abgenommen' : null),
  art: (v) => (v === 'biotechnisch' ? 'biotechnisch' : null),
  einheit: () => null,
  faellig: () => null,
  titel: () => null,
};

export function kiLabels(typ, felder, schema) {
  const def = schema.typen[typ];
  if (!def || typ === 'notiz' || typ === 'aufgabe') return [];
  const aus = [];
  for (const [k, v] of Object.entries(felder || {})) {
    const d = def.felder[k];
    if (!d || k === 'notiz' || v === undefined || v === null) continue;
    if (k === 'menge' && typ === 'behandlung') { aus.push(`${fmt(v)} ${felder.einheit || ''}`.trim()); continue; }
    if (BESONDERS[k]) { const l = BESONDERS[k](v); if (l) aus.push(l); continue; }
    const name = (w) => String((d.namen && d.namen[w]) || w).replace(/ \(.*\)$/, '');
    if (d.art === 'liste') aus.push(...v.map(name));
    else if (d.art === 'zahl') aus.push(`${fmt(v)}${d.einheit ? ` ${d.einheit}` : ''}`);
    else if (d.art === 'janein') aus.push(v ? d.beschreibung : `nicht: ${d.beschreibung}`);
    else if (d.art !== 'datum') aus.push(name(v));
  }
  return aus;
}

// ---------------------------------------------------------------------------
// Umwandeln in die Struktur von nachrichtDeuten ('mehrere')
// ---------------------------------------------------------------------------

function felderMischen(a, b) {
  const f = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (f[k] === undefined) f[k] = v;
    else if (Array.isArray(f[k]) && Array.isArray(v)) f[k] = [...new Set([...f[k], ...v])];
    else if ((k === 'notiz' || k === 'text') && f[k] !== v) f[k] = `${f[k]}. ${v}`;
  }
  return f;
}

// Völker, die im unklaren Teil genannt sind, die es aber nicht gibt („Volk 9“): nachfragen wie bei den Regeln
function unbekannteNummern(texte, voelker) {
  const da = new Set(voelker.map((v) => String(v.nummer)));
  return [...new Set(texte.flatMap((t) => [...t.matchAll(/\b(?:volk|colony|hive)\s+(\d{1,4})\b/gi)].map((m) => m[1])))].filter((n) => !da.has(n));
}

// Die Durchsicht des Abschnitts bekommt den Faulbrut-Verdacht; ohne Durchsicht werden die Notizen dazu
function faulbrutDurchsicht(a, schema) {
  let d = a.eintraege.find((e) => e.typ === 'durchsicht');
  if (!d) {
    const notizen = a.eintraege.filter((e) => e.typ === 'notiz');
    const text = notizen.map((e) => e.felder.text).filter(Boolean).join('. ');
    d = { typ: 'durchsicht', felder: text ? { notiz: text } : {}, erkannt: [], rest: notizen.flatMap((e) => e.rest || []), datum: notizen.length ? notizen[0].datum : null };
    a.eintraege = [d, ...a.eintraege.filter((e) => !notizen.includes(e))];
  }
  if ((d.felder.krankheit || []).includes('faulbrut_verdacht')) return;
  d.felder = { ...d.felder, krankheit: [...(d.felder.krankheit || []), 'faulbrut_verdacht'] };
  d.erkannt = kiLabels('durchsicht', d.felder, schema);
}

export function kiZuErgebnis(antwort, { voelker = [], heute, volkId = null, text = '', schema } = {}) {
  const roh = String(text || '');
  const imText = (b) => b && normal(roh).includes(normal(b));
  const daten = antwort.eintraege.filter((e) => e.typ !== 'aufgabe').map((e) => e.datum || heute);
  const datum = daten.length && daten.every((d) => d === daten[0]) ? daten[0] : heute;
  const abschnitte = [];
  for (const e of antwort.eintraege) {
    const schluessel = [...e.volkIds].sort().join(',');
    let a = abschnitte.find((x) => x.schluessel === schluessel);
    if (!a) {
      a = { schluessel, volkIds: e.volkIds.slice(), alle: false, unbekannteVoelker: [], belege: [], kiBelege: [], eintraege: [] };
      if (!e.volkIds.length) a.allgemein = true;
      abschnitte.push(a);
    }
    if (imText(e.beleg) && !a.belege.includes(e.beleg)) a.belege.push(e.beleg);
    a.kiBelege.push(e.beleg);
    const eigenesDatum = e.datum && e.datum !== datum ? e.datum : null;
    if (e.typ === 'aufgabe') {
      a.eintraege.push({ typ: 'aufgabe', aufgabe: { titel: e.felder.titel, faellig: e.felder.faellig || null, ...(e.felder.notiz ? { notiz: e.felder.notiz } : {}) }, felder: {}, erkannt: [], rest: [] });
      continue;
    }
    const da = a.eintraege.find((x) => x.typ === e.typ && x.datum === eigenesDatum);
    if (da) { da.felder = felderMischen(da.felder, e.felder); da.erkannt = kiLabels(e.typ, da.felder, schema); continue; }
    a.eintraege.push({ typ: e.typ, felder: { ...e.felder }, erkannt: kiLabels(e.typ, e.felder, schema), rest: [], datum: eigenesDatum });
  }
  // Unklares: beim Kontextvolk als Notiz (sichtbar), sonst eine Notiz, die nach dem Volk fragt
  const unklar = antwort.unklar.map((x) => x.replace(/[\s,.;:!?…]+$/, '')).filter(Boolean);
  if (unklar.length) {
    const teile = unklar.map(grossAnfang);
    const ziel = volkId && voelker.some((v) => v.id === volkId) ? abschnitte.find((a) => a.volkIds.length === 1 && a.volkIds[0] === volkId) : null;
    if (volkId && voelker.some((v) => v.id === volkId)) {
      const a = ziel || { schluessel: volkId, volkIds: [volkId], alle: false, unbekannteVoelker: [], belege: [], kiBelege: [], eintraege: [] };
      if (!ziel) abschnitte.push(a);
      const e = a.eintraege.find((x) => x.typ === 'durchsicht' && !x.datum) || a.eintraege.find((x) => x.typ === 'notiz' && !x.datum);
      if (e && e.typ === 'durchsicht') e.felder = { ...e.felder, notiz: [e.felder.notiz, ...teile].filter(Boolean).join('. ') };
      else if (e) e.felder = { text: [e.felder.text, ...teile].filter(Boolean).join('. ') };
      else a.eintraege.push({ typ: 'notiz', felder: { text: teile.join('. ') }, erkannt: [], rest: unklar });
      a.belege.push(...unklar.filter(imText));
    } else {
      abschnitte.push({ schluessel: '?', volkIds: [], alle: false, unbekannteVoelker: unbekannteNummern(unklar, voelker), belege: unklar.filter(imText), kiBelege: [],
        eintraege: [{ typ: 'notiz', felder: { text: teile.join('. ') }, erkannt: [], rest: unklar }] });
    }
  }
  // Faulbrut-Hinweis in einem Freitext der KI (Beleg, Notiz, Erinnerung, „Streichholzprobe positiv“): wie bei den
  // Regeln eine Durchsicht mit Faulbrut-Verdacht, die nur über das Formular geht
  for (const a of abschnitte) {
    const texte = [...a.kiBelege, ...a.eintraege.flatMap((e) => [e.felder.text, e.felder.notiz, e.aufgabe && e.aufgabe.titel, e.aufgabe && e.aufgabe.notiz])];
    if (texte.some(faulbrutImText)) faulbrutDurchsicht(a, schema);
  }
  const fertig = abschnitte.map(({ schluessel, belege, kiBelege, ...a }) => ({ ...a, text: belege.length ? belege.join('. ') : roh }));
  return { aktion: 'mehrere', datum, abschnitte: messwerteJeVolk(fertig, voelker), text: roh, deutung: 'ki' };
}

// ---------------------------------------------------------------------------
// Vergleich Regeln ↔ KI (je Volk und Art)
// ---------------------------------------------------------------------------

// Ergebnis der Regeln (einzeln, Erinnerung, mehrere) als Abschnitte; Unverstandenes hat keine
export function regelnAbschnitte(r) {
  if (!r) return [];
  if (r.aktion === 'mehrere') return r.abschnitte;
  const basis = { volkIds: r.volkIds || [], alle: Boolean(r.alle), unbekannteVoelker: r.unbekannteVoelker || [], text: r.text || '' };
  if (r.aktion === 'erfassen') return [{ ...basis, eintraege: [{ typ: r.typ, felder: r.felder, erkannt: r.erkannt || [], rest: r.rest || [] }] }];
  if (r.aktion === 'aufgabe') return [{ ...basis, volkIds: r.alle ? [] : basis.volkIds, ...(r.alle || !basis.volkIds.length ? { allgemein: true } : {}), eintraege: [{ typ: 'aufgabe', aufgabe: r.aufgabe, felder: {}, erkannt: [], rest: [] }] }];
  return [];
}

// Freitext (Notiz, Wortlaut der Erinnerung) zählt nicht: andere Worte sind kein anderer Befund
const OHNE = new Set(['notiz', 'text']);
// Abgeleitetes zählt nur, wenn beide Seiten es nennen
const BEIDSEITIG = new Set(['wirkstoff', 'einheit']);
const STANDARD = { varroa: { methode: 'gemuell' }, behandlung: { art: 'arzneimittel' } };

function vergleichsWerte(e, schema) {
  if (e.typ === 'aufgabe') return { faellig: (e.aufgabe && e.aufgabe.faellig) || null };
  const def = schema.typen[e.typ];
  const aus = {};
  for (const [k, v] of Object.entries({ ...(STANDARD[e.typ] || {}), ...e.felder })) {
    const d = def && def.felder[k];
    if (!d || d.ki === false || OHNE.has(k) || v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) { if (v.length) aus[k] = [...v].map(String).sort().join('|'); }
    else aus[k] = typeof v === 'string' ? v.trim().toLowerCase() : v;
  }
  return aus;
}

// Hatten die Regeln ein Feld (oder einen Listenwert), das im Vorschlag fehlt? Ein anderer Wert im selben Feld ist eine
// Berichtigung, kein Verlust; der Termin einer Erinnerung ebenso.
function feldVerlust(fa, fb, schema) {
  if (fa.typ === 'aufgabe') return false;
  const wa = vergleichsWerte(fa, schema);
  const wb = vergleichsWerte(fb, schema);
  const def = schema.typen[fa.typ];
  for (const [k, v] of Object.entries(wa)) {
    if (BEIDSEITIG.has(k)) continue;
    if (!(k in wb)) return true;
    const d = def && def.felder[k];
    if (d && d.art === 'liste') {
      const da = new Set(String(wb[k]).split('|'));
      if (String(v).split('|').some((w) => !da.has(w))) return true;
    }
  }
  return false;
}

function gleicheWerte(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (BEIDSEITIG.has(k) && (a[k] === undefined || b[k] === undefined)) continue;
    if (a[k] !== b[k]) return false;
  }
  return true;
}

const schluesselVon = (id, typ) => `${id}|${typ}`;
// datum: das gemeinsame Datum des Ergebnisses; ein Eintrag mit eigenem Datum zählt mit diesem
function auffaechern(abschnitte, datum) {
  const m = new Map();
  for (const a of abschnitte) {
    for (const e of a.eintraege) {
      for (const id of a.volkIds.length ? a.volkIds : ['?']) {
        const s = schluesselVon(id, e.typ);
        if (!m.has(s)) m.set(s, { volkId: id, typ: e.typ, eintraege: [], abschnitt: a, daten: new Set() });
        m.get(s).eintraege.push(e);
        if (e.typ !== 'aufgabe') m.get(s).daten.add(e.datum || datum);
      }
    }
  }
  return m;
}
const zusammen = (liste) => liste.reduce((f, e) => felderMischen(f, e.felder || {}), {});

// → { gleich, unterschiede: [{ art: 'anders'|'nurKi'|'nurRegeln', volkId, typ, text }], je: Map, kiMehr }
export function kiVergleichen(regeln, ki, schema) {
  const r = auffaechern(regelnAbschnitte(regeln), (regeln && regeln.datum) || ki.datum);
  const k = auffaechern(ki.abschnitte, ki.datum);
  const tage = (x) => [...x.daten].filter(Boolean).sort().map(tagText).join(', ');
  const je = new Map();
  const unterschiede = [];
  let gleich = 0;
  for (const s of new Set([...r.keys(), ...k.keys()])) {
    const a = r.get(s);
    const b = k.get(s);
    const typ = (a || b).typ;
    const volkId = (a || b).volkId;
    const fa = a && { typ, felder: zusammen(a.eintraege), aufgabe: a.eintraege[0].aufgabe };
    const fb = b && { typ, felder: zusammen(b.eintraege), aufgabe: b.eintraege[0].aufgabe };
    const faulbrut = Boolean(fa && (fa.felder.krankheit || []).includes('faulbrut_verdacht'));
    let x;
    // verlust: Der Vorschlag ließe etwas Gespeichertes weg (ein Eintrag, ein Feld, ein Listenwert) – dann berichtigt die
    // App nie selbst (nachbearbeiten.js). Eine Notiz der Regeln zählt nicht: Der Wortlaut bleibt am Eintrag (sprachtext).
    if (!b) x = { art: 'nurRegeln', volkId, typ, text: 'nur Regeln erkannt', verlust: typ !== 'notiz' };
    else if (!a) x = { art: 'nurKi', volkId, typ, text: 'nur KI erkannt' };
    else if (gleicheWerte(vergleichsWerte(fa, schema), vergleichsWerte(fb, schema)) && tage(a) === tage(b)) x = { art: 'gleich', volkId, typ };
    else if (gleicheWerte(vergleichsWerte(fa, schema), vergleichsWerte(fb, schema))) x = { art: 'anders', volkId, typ, text: `Datum: KI ${tage(b)} statt ${tage(a)}` };
    else {
      const la = typ === 'aufgabe' ? [fa.aufgabe.faellig ? `fällig ${fa.aufgabe.faellig}` : 'ohne Termin'] : kiLabels(typ, fa.felder, schema);
      const lb = typ === 'aufgabe' ? [fb.aufgabe.faellig ? `fällig ${fb.aufgabe.faellig}` : 'ohne Termin'] : kiLabels(typ, fb.felder, schema);
      const nurA = la.filter((l) => !lb.includes(l));
      const nurB = lb.filter((l) => !la.includes(l));
      // „KI 30 kg statt 32 kg“, „zusätzlich erkannt: …“, „Regeln hatten zusätzlich: …“
      const text = nurA.length && nurB.length ? `KI ${nurB.join(', ')} statt ${nurA.join(', ')}`
        : nurB.length ? `zusätzlich erkannt: ${nurB.join(', ')}` : nurA.length ? `Regeln hatten zusätzlich: ${nurA.join(', ')}` : 'andere Werte';
      x = { art: 'anders', volkId, typ, text: tage(a) === tage(b) ? text : `${text}; Datum: KI ${tage(b)} statt ${tage(a)}`,
        verlust: feldVerlust(fa, fb, schema) };
    }
    x.regelFaulbrut = faulbrut;
    je.set(s, x);
    if (x.art === 'gleich') gleich += 1;
    else unterschiede.push(x);
  }
  return { gleich, unterschiede, je, kiMehr: unterschiede.some((x) => x.art !== 'nurRegeln') };
}

// Ansicht „KI“: Karten der KI, markiert (KI bestätigt / anders als Regeln / nur KI); was nur die Regeln erkannt haben,
// steht als Karte ohne Haken dabei (mit dem Datum der Regeln). Ein Faulbrut-Verdacht der Regeln geht nie verloren:
// Für dieses Volk ist keine Notiz der KI vorgewählt. Behandlungen, die von den Regeln abweichen, sind nie vorgewählt.
export function kiAnsicht(regeln, ki, vergleich) {
  const stand = (ids, typ) => (ids.length ? ids : ['?']).map((id) => vergleich.je.get(schluesselVon(id, typ))).filter(Boolean);
  const fbVoelker = new Set([...vergleich.je.values()].filter((x) => x.regelFaulbrut).map((x) => x.volkId));
  const abschnitte = ki.abschnitte.map((a) => ({ ...a, eintraege: a.eintraege.map((e) => {
    const st = stand(a.volkIds, e.typ);
    const anders = st.filter((x) => x.art === 'anders');
    const neu = st.length && st.every((x) => x.art === 'nurKi');
    const k = { ...e, felder: { ...e.felder }, erkannt: [...e.erkannt], deutung: 'ki', kiStand: anders.length ? 'anders' : neu ? 'neu' : 'gleich' };
    if (anders.length) {
      const nr = (id) => a.volkIds.length > 1 ? `Volk ${id}: ` : '';
      k.kiHinweis = anders.map((x) => `${nr(x.volkId)}${x.text}`).join('; ');
    }
    if (e.typ === 'durchsicht' && st.some((x) => x.regelFaulbrut) && !(k.felder.krankheit || []).includes('faulbrut_verdacht')) {
      k.felder.krankheit = [...(k.felder.krankheit || []), 'faulbrut_verdacht'];
      k.erkannt.push('Faulbrut-Verdacht');
      k.kiStand = 'anders';
      k.kiHinweis = [k.kiHinweis, 'Faulbrut-Verdacht aus den Regeln übernommen'].filter(Boolean).join('; ');
    }
    if (e.typ === 'notiz' && a.volkIds.some((id) => fbVoelker.has(id))) {
      k.ohneHaken = true;
      k.kiStand = 'anders';
      k.kiHinweis = [k.kiHinweis, 'Regeln: Faulbrut-Verdacht – bitte im Formular prüfen'].filter(Boolean).join('; ');
    }
    if (e.typ === 'behandlung' && k.kiStand !== 'gleich') k.ohneHaken = true;
    return k;
  }) }));
  for (const a of regelnAbschnitte(regeln)) {
    for (const e of a.eintraege) {
      const ids = (a.volkIds.length ? a.volkIds : ['?']).filter((id) => (vergleich.je.get(schluesselVon(id, e.typ)) || {}).art === 'nurRegeln');
      if (!ids.length) continue;
      const echte = ids.filter((id) => id !== '?');
      const karte = { ...e, felder: { ...e.felder }, erkannt: [...(e.erkannt || [])], deutung: 'regeln', kiStand: 'nurRegeln',
        datum: e.datum || (regeln.datum && regeln.datum !== ki.datum ? regeln.datum : null) };
      const ziel = abschnitte.find((x) => x.volkIds.length === echte.length && echte.every((id) => x.volkIds.includes(id)) && Boolean(x.allgemein) === Boolean(a.allgemein));
      if (ziel) ziel.eintraege = [...ziel.eintraege, karte];
      else abschnitte.push({ ...a, volkIds: echte, unbekannteVoelker: echte.length ? [] : a.unbekannteVoelker || [], eintraege: [karte] });
    }
  }
  return { ...ki, abschnitte, ...(regeln && regeln.sprachtext ? { sprachtext: regeln.sprachtext } : {}) };
}

// ---------------------------------------------------------------------------
// Ablauf: eine Deutung neben den Regeln
// ---------------------------------------------------------------------------

// Die KI-Ansicht ersetzt die Regeln nur kurz nach deren Ergebnis von selbst und nur, solange nichts gescrollt oder
// berührt wurde – sonst ändert sich der Inhalt beim Lesen. Später wird sie nur angeboten (Hinweis mit Umschalter).
// Ausnahme: Haben die Regeln nichts oder nur eine Notiz erkannt (schwach), zeigt die App die KI auch später von selbst,
// solange nichts eingetippt oder geändert wurde (bearbeitet) – eine lokale KI braucht meist deutlich länger als 5 s.
export const KI_UMSCHALTEN_MS = 5000;
export const kiSelbstUmschalten = (vergleich, { start, beruehrt = false, jetzt = Date.now(), schwach = false, bearbeitet = false }) =>
  Boolean(vergleich && vergleich.kiMehr) && (schwach ? !bearbeitet : !beruehrt && jetzt - start <= KI_UMSCHALTEN_MS);

// Regeln ohne Art („Volk 3 …“ ohne erkannten Befund) oder nur mit Notizen
export function regelnSchwach(r) {
  if (!r) return false;
  if (r.aktion === 'unbekannt') return true;
  const a = regelnAbschnitte(r);
  return a.length > 0 && a.every((x) => x.eintraege.every((e) => e.typ === 'notiz'));
}

// abbrechen(): beim Speichern, Verwerfen, neuen Diktat, Schließen – danach zählt die Antwort nicht mehr (ergebnis → null)
export function kiStarten(text, optionen, { regeln, schema = null, abrufen = kiDeuten, ms = KI_ZEITLIMIT } = {}) {
  const ctrl = new AbortController();
  let vorbei = false;
  const lauf = {
    start: Date.now(),
    get laeuft() { return !vorbei; },
    abbrechen() { if (!vorbei) { vorbei = true; ctrl.abort(); } },
  };
  lauf.ergebnis = (async () => {
    const sch = schema || await kiSchemaLaden();
    const daten = await abrufen(kiAnfrage(text, optionen), { signal: ctrl.signal, ms });
    if (vorbei) return null;
    const geprueft = kiAntwortPruefen(daten, sch, { ...optionen, text });
    const ki = kiZuErgebnis(geprueft, { ...optionen, text, schema: sch });
    const vergleich = kiVergleichen(regeln, ki, sch);
    vorbei = true;
    return { ki, ansicht: kiAnsicht(regeln, ki, vergleich), vergleich, modell: geprueft.modell };
  })().catch((err) => {
    if (ctrl.signal.aborted) return null;
    vorbei = true;
    throw err instanceof KiFehler ? err : new KiFehler('ki-ungueltig');
  });
  return lauf;
}
