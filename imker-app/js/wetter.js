// Wetter je Stand über open-meteo.com (ohne API-Schlüssel): Flugwetter-Ampel für die Durchsicht,
// Behandlungsfenster für Ameisensäure und der Frostbeginn als Startpunkt für die Restentmilbung.
// Abgerufen wird nur, wenn unter Einstellungen „Wetter abrufen“ an ist. Gesendet werden nur die auf
// zwei Nachkommastellen (etwa 1 km) gerundeten Koordinaten des Standes. Die letzte Vorhersage bleibt
// gerätelokal in meta 'wetter:<standId>', damit sie am Stand ohne Netz sichtbar ist; die erste beobachtete
// Frostnacht der Saison bleibt in meta 'frost:<standId>:<Jahr>'.

import { h, icon, knopf } from './ui.js';
import { metaLesen, metaSchreiben, hole } from './db.js';
import { geraet } from './kern.js';
import { isoDatum, addTage, ausIso, formatZahl } from './logik.js';
import { tr, trd, trf } from './i18n.js';

export const WETTER_URL = 'https://api.open-meteo.com/v1/forecast';
export const WETTER_MAX_ALTER = 3 * 60 * 60 * 1000; // älter als 3 Stunden und online: neu laden
export const WETTER_VERALTET = 2 * 24 * 60 * 60 * 1000; // älter als 2 Tage: als veraltet kennzeichnen
const FEHLER_PAUSE = 5 * 60 * 1000; // nach einem Fehlschlag nicht bei jedem Neuzeichnen erneut fragen

// Flugwetter: Durchsicht „nur bei Flugwetter (ab ca. 12–15 °C)“ (inhalte.js, Bienenjahr); trocken und
// wenig Wind, damit die Flugbienen unterwegs sind. Richtwerte, keine harte Grenze.
export const FLUG_GRUEN_TMAX = 15; // °C Tageshöchstwert
export const FLUG_GELB_TMAX = 12; // °C Tageshöchstwert
export const FLUG_REGEN_MAX = 1; // mm Niederschlag am Tag
export const FLUG_WIND_MAX = 30; // km/h höchste Windgeschwindigkeit
// Richtwerte der App: Tagessummen ab hier (Dauerregen, starker Wind um 6 Bft) gelten auch warm als kein Flugwetter;
// darunter kann es zwischen Schauern oder Böen Flugwetter geben → „bedingt“.
export const FLUG_REGEN_ROT = 5; // mm Niederschlag am Tag
export const FLUG_WIND_ROT = 40; // km/h höchste Windgeschwindigkeit

// Ameisensäure: der Wirkstoff verdunstet temperaturabhängig. „Für eine gute Wirksamkeit der Behandlung sind
// ausreichend hohe Tageshöchsttemperaturen Voraussetzung“ (APIS-Infobrief 2022/19 Varroabehandlung,
// https://www.apis-ev.de/files/infobriefe/2022/Infobrief%202022_19%20Varroabehandlung.pdf; dort ohne Zahl).
// Langzeitverdunster nur, wenn etwa 10 Tage keine 30 °C erwartet werden (bei Hitze leiden Brut und Königin).
export const AS_LANGZEIT_TAGE = 10;
export const AS_LANGZEIT_TMAX = 30; // °C: höher → Achtung
// Die Quelle nennt keine Untergrenze. Liegt der Tageshöchstwert an mindestens der Hälfte der Tage unter 12 °C
// (Untergrenze wie beim Schwammtuch), weist die App nur darauf hin, die Verdunstung laut Verdunster zu prüfen.
export const AS_LANGZEIT_KUEHL_TMAX = 12;
// Kurzzeit/Schwammtuch: Tage mit Tageshöchstwerten etwa zwischen 12 und 25 °C sind geeignet.
export const AS_KURZZEIT_MIN = 12;
export const AS_KURZZEIT_MAX = 25;
export const AS_KURZZEIT_TAGE = 7;

// Temperaturspannen laut Packungsbeilage, nur wo belegt; alle anderen Mittel nach der allgemeinen Regel.
// Formicpro: nicht anwenden, wenn die Tagestemperaturen am Anwendungstag außerhalb 10–29,5 °C liegen;
// die Tageshöchstwerte sollen auch in den ersten 3 Behandlungstagen in diesem Bereich liegen
// (Fachinformation/Packungsbeilage, z. B. https://www.vetpharm.uzh.ch/TAK/PDFSPC/06000000/06863401-PB-DE.pdf).
// MAQS (Vorgänger von Formicpro): gleiche Spanne laut Gebrauchsinformation.
export const PRAEPARATE = [
  { muster: /formic\s*pro/i, name: 'Formicpro', min: 10, max: 29.5, tage: 3 },
  { muster: /\bmaqs\b/i, name: 'MAQS', min: 10, max: 29.5, tage: 3 },
];

// ---------------------------------------------------------------------------
// Reine Funktionen (getestet in tests/wetter.test.mjs)
// ---------------------------------------------------------------------------

const WOCHENTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

// „heute“, „morgen“ oder „Mi 15.10.“
export function tagKurz(iso, heute = isoDatum()) {
  if (iso === heute) return 'heute';
  if (iso === addTage(heute, 1)) return 'morgen';
  const d = ausIso(iso);
  return trd`${WOCHENTAGE[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
}

const grad = (n) => `${formatZahl(n, 1)} °C`;

// Koordinaten aus stand.lage („51.96012, 7.62571“, auch „51,96 7,63“) → { lat, lon } oder null
export function koordinaten(lage) {
  const m = String(lage || '').match(/(-?\d+(?:[.,]\d+)?)[\s,;]+(-?\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const lat = Number(m[1].replace(',', '.'));
  const lon = Number(m[2].replace(',', '.'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

// Link auf OpenStreetMap nur aus gültigen Koordinaten, nie aus dem Freitext selbst; sonst null
export function kartenLink(lage) {
  const k = koordinaten(lage);
  return k ? `https://www.openstreetmap.org/?mlat=${k.lat}&mlon=${k.lon}#map=17/${k.lat}/${k.lon}` : null;
}

// Gerundet auf etwa 1 km: genug für die Vorhersage, verrät den Stand nicht metergenau
export function wetterAdresse({ lat, lon }) {
  const p = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max',
    hourly: 'relative_humidity_2m',
    forecast_days: '10',
    past_days: '7', // für die erste Frostnacht, auch wenn die App ein paar Tage nicht offen war
    timezone: 'Europe/Berlin',
  });
  return trf`${WETTER_URL}?${p}`;
}

// open-meteo-Antwort → [{ datum, tmax, tmin, regen, wind, feuchte }] (feuchte: Tagesmittel der Luftfeuchte in %)
export function tageAus(json) {
  const d = (json && json.daily) || {};
  const zeiten = d.time || [];
  const feuchte = new Map();
  const st = (json && json.hourly) || {};
  (st.time || []).forEach((t, i) => {
    const wert = (st.relative_humidity_2m || [])[i];
    if (typeof wert !== 'number') return;
    const tag = String(t).slice(0, 10);
    const f = feuchte.get(tag) || [0, 0];
    feuchte.set(tag, [f[0] + wert, f[1] + 1]);
  });
  const zahl = (liste, i) => (typeof (liste || [])[i] === 'number' ? liste[i] : null);
  return zeiten.map((datum, i) => {
    const f = feuchte.get(datum);
    return {
      datum,
      tmax: zahl(d.temperature_2m_max, i),
      tmin: zahl(d.temperature_2m_min, i),
      regen: zahl(d.precipitation_sum, i),
      wind: zahl(d.wind_speed_10m_max, i),
      feuchte: f ? Math.round(f[0] / f[1]) : null,
    };
  }).filter((t) => t.tmax !== null);
}

// Flugwetter-Ampel eines Tages: 'gruen', 'gelb' oder 'rot'
export function flugwetter({ tmax, regen = 0, wind = 0 } = {}) {
  if (typeof tmax !== 'number' || tmax < FLUG_GELB_TMAX) return 'rot';
  if ((regen ?? 0) >= FLUG_REGEN_ROT || (wind ?? 0) >= FLUG_WIND_ROT) return 'rot';
  if (tmax >= FLUG_GRUEN_TMAX && (regen ?? 0) < FLUG_REGEN_MAX && (wind ?? 0) < FLUG_WIND_MAX) return 'gruen';
  return 'gelb';
}

export const FLUG_TEXT = { gruen: 'Flugwetter', gelb: 'bedingt', rot: 'kein Flugwetter' };

// Welche Regel gilt für das gewählte Mittel? Präparat mit Packungsbeilage, sonst Kurzzeit (Schwammtuch)
// oder Langzeit (Verdunster).
export function behandlungsArt({ mittel = '', anwendung = '' } = {}) {
  const p = PRAEPARATE.find((x) => x.muster.test(mittel || ''));
  if (p) return p;
  return /schwamm/i.test(anwendung || '') ? 'kurzzeit' : 'langzeit';
}

// Behandlungsfenster für Ameisensäure ab dem Tag „ab“.
// → { ok, art, text, tag?, bis?, geeignet? } oder null, wenn keine Vorhersage ab diesem Tag vorliegt.
export function behandlungsfenster(tage, art = 'langzeit', { heute = isoDatum(), ab = heute } = {}) {
  const liste = (tage || []).filter((t) => t.datum >= ab && typeof t.tmax === 'number');
  if (!liste.length) return null;
  const k = (iso) => tagKurz(iso, heute);

  if (art && typeof art === 'object') {
    const n = art.tage || 1;
    const passt = (t) => t.tmax >= art.min && t.tmax <= art.max;
    const spanne = `${formatZahl(art.min)}–${formatZahl(art.max)} °C`;
    const erste = liste.slice(0, n);
    const ausreisser = erste.find((t) => !passt(t));
    if (!ausreisser && erste.length < n) {
      return { ok: true, art: art.name, kurz: true, bis: erste[erste.length - 1].datum,
        text: trf`Vorhersage reicht nur bis ${k(erste[erste.length - 1].datum)}: bis dahin im Bereich ${spanne} (Packungsbeilage ${art.name}: die ersten ${n} Tage)` };
    }
    if (!ausreisser) {
      return { ok: true, art: art.name, bis: erste[erste.length - 1].datum,
        text: trf`Behandlungsfenster: gut – ${k(erste[0].datum)}${n > 1 ? trf` bis ${k(erste[erste.length - 1].datum)}` : ''} im Bereich ${spanne} (Packungsbeilage ${art.name})` };
    }
    let start = null;
    for (let i = 1; i + n <= liste.length; i++) {
      if (liste.slice(i, i + n).every(passt)) { start = liste[i].datum; break; }
    }
    return { ok: false, art: art.name, tag: ausreisser.datum,
      text: trf`Achtung: ${k(ausreisser.datum)} ${grad(ausreisser.tmax)} erwartet – ${art.name} laut Packungsbeilage nur bei ${spanne} in den ersten ${n} Tagen${start ? trf`; Beginn ab ${k(start)} möglich` : ''}` };
  }

  if (art === 'kurzzeit') {
    const fenster = liste.slice(0, AS_KURZZEIT_TAGE);
    const geeignet = fenster.filter((t) => t.tmax >= AS_KURZZEIT_MIN && t.tmax <= AS_KURZZEIT_MAX).map((t) => t.datum);
    const spanne = `${AS_KURZZEIT_MIN}–${AS_KURZZEIT_MAX} °C`;
    if (!geeignet.length) return { ok: false, art, geeignet, text: trf`Achtung: in den nächsten ${fenster.length} Tagen kein Tag mit ${spanne} erwartet` };
    return { ok: true, art, geeignet, text: trf`Behandlungsfenster (Höchstwert ${spanne}): ${geeignet.slice(0, 4).map(k).map((x) => tr(x)).join(', ')}${geeignet.length > 4 ? ' …' : ''}` };
  }

  const fenster = liste.slice(0, AS_LANGZEIT_TAGE);
  const heiss = fenster.find((t) => t.tmax > AS_LANGZEIT_TMAX);
  if (heiss) {
    return { ok: false, art: 'langzeit', tag: heiss.datum,
      text: trf`Achtung: ${k(heiss.datum)} ${grad(heiss.tmax)} erwartet – Langzeitverdunster erst nach der Hitze einsetzen` };
  }
  const bis = fenster[fenster.length - 1].datum;
  const kuehl = fenster.filter((t) => t.tmax < AS_LANGZEIT_KUEHL_TMAX).length;
  const kuehlText = kuehl * 2 >= fenster.length
    ? trf` An ${kuehl} von ${fenster.length} Tagen unter ${AS_LANGZEIT_KUEHL_TMAX} °C – Verdunstungsmenge laut Verdunster prüfen.` : '';
  if (fenster.length < AS_LANGZEIT_TAGE) {
    return { ok: true, art: 'langzeit', bis, kurz: true, kuehl,
      text: trf`Vorhersage reicht nur bis ${k(bis)}: bis dahin keine ${AS_LANGZEIT_TMAX} °C erwartet (Langzeitverdunster: etwa ${AS_LANGZEIT_TAGE} Tage).${kuehlText}` };
  }
  return { ok: true, art: 'langzeit', bis, kuehl,
    text: kuehlText ? trf`Bis ${k(bis)} keine ${AS_LANGZEIT_TMAX} °C erwartet.${kuehlText}` : trf`Behandlungsfenster: gut bis ${k(bis)} (keine ${AS_LANGZEIT_TMAX} °C erwartet)` };
}

// Erste Nacht mit Frost (Tmin < 0 °C) → Tag oder null
export function frostbeginn(tage) {
  return (tage || []).find((t) => typeof t.tmin === 'number' && t.tmin < 0) || null;
}

// Erste schon eingetretene Frostnacht der Saison (1. Oktober bis heute) aus den Tagen der Vorhersage
// (open-meteo liefert die letzten 7 Tage mit) → { datum, tmin } oder null. wetterHolen merkt sie je Stand.
export function frostDerSaison(tage, heute = isoDatum()) {
  const ab = `${heute.slice(0, 4)}-10-01`;
  const f = frostbeginn((tage || []).filter((t) => t.datum >= ab && t.datum <= heute));
  return f ? { datum: f.datum, tmin: f.tmin } : null;
}

// Etwa 3 Wochen nach Frostbeginn sind die Völker meist brutfrei (inhalte.js, November) – nur November/Dezember.
// gemerkt: gespeicherte erste Frostnacht der Saison (gilt auch, wenn der Tag nicht mehr in der Vorhersage steht).
// Ohne eingetretenen Frost nur vorsichtig: „Frost erwartet am …“.
export const BRUTFREI_NACH_FROST = 21;
export function restentmilbungHinweis(tage, heute = isoDatum(), gemerkt = null) {
  const monat = ausIso(heute).getMonth() + 1;
  if (monat < 11) return null;
  const eingetreten = [frostDerSaison(tage, heute), gemerkt && gemerkt.datum.slice(0, 4) === heute.slice(0, 4) && gemerkt.datum <= heute ? gemerkt : null]
    .filter(Boolean).sort((a, b) => (a.datum < b.datum ? -1 : 1))[0];
  const frost = eingetreten || frostbeginn((tage || []).filter((t) => t.datum > heute));
  if (!frost) return null;
  const ab = ausIso(addTage(frost.datum, BRUTFREI_NACH_FROST));
  const abText = trd`${String(ab.getDate()).padStart(2, '0')}.${String(ab.getMonth() + 1).padStart(2, '0')}.`;
  const tag = tagKurz(frost.datum, heute);
  const temp = `(${formatZahl(frost.tmin, 1)}\u00a0°C)`;
  if (eingetreten) return trf`Erste Frostnacht ${tag} ${temp}. Brutfreiheit etwa 3 Wochen nach Frostbeginn – Restentmilbung ab ca. ${abText}`;
  return trf`Frost erwartet ${tag === 'morgen' ? tag : trf`am ${tag}`} ${temp}. Tritt er ein: Brutfreiheit etwa 3 Wochen danach – Restentmilbung ab ca. ${abText}`;
}

// „Stand: heute 7:12“, „Stand: gestern 18:05“, „Stand: 11.10. 7:12“
export function standText(zeit, jetzt = new Date()) {
  const d = new Date(zeit);
  const uhr = trf`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const tag = isoDatum(d);
  const heute = isoDatum(jetzt);
  const wann = tag === heute ? 'heute' : tag === addTage(heute, -1) ? 'gestern' : trd`${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
  return trf`Stand: ${wann} ${uhr}`;
}

// ---------------------------------------------------------------------------
// Abruf mit gerätelokalem Zwischenspeicher
// ---------------------------------------------------------------------------

export function wetterAn() {
  return Boolean(geraet().wetter);
}

const schluessel = (stand) => `wetter:${stand.id}`;
const laufend = new Map();
const fehlschlag = new Map();

function gespeichert(stand, k) {
  const c = metaLesen(schluessel(stand));
  if (!c || !k || c.lat !== Number(k.lat.toFixed(2)) || c.lon !== Number(k.lon.toFixed(2))) return null;
  return c;
}

// Letzte gespeicherte Vorhersage eines Standes (ohne Netz) → { zeit, tage } oder null
export function wetterGespeichert(stand) {
  return stand ? gespeichert(stand, koordinaten(stand.lage)) : null;
}

export const veraltet = (c, jetzt = Date.now()) => Boolean(c) && jetzt - c.zeit > WETTER_VERALTET;

// Erste beobachtete Frostnacht der Saison eines Standes (gerätelokal) → { datum, tmin } oder null
const frostSchluessel = (stand, heute) => `frost:${stand.id}:${heute.slice(0, 4)}`;
export function frostGemerkt(stand, heute = isoDatum()) {
  return stand ? metaLesen(frostSchluessel(stand, heute)) : null;
}

export async function frostMerken(stand, tage, heute = isoDatum()) {
  const f = frostDerSaison(tage, heute);
  const alt = frostGemerkt(stand, heute);
  if (f && (!alt || f.datum < alt.datum)) await metaSchreiben(frostSchluessel(stand, heute), f);
}

// Vorhersage für einen Stand: aus dem Speicher, wenn jünger als 3 Stunden oder offline, sonst neu von open-meteo.
// Ist „Wetter abrufen“ aus, geht keine Anfrage hinaus.
export async function wetterHolen(stand, { erzwingen = false } = {}) {
  if (!stand || !wetterAn()) return null;
  const k = koordinaten(stand.lage);
  if (!k) return null;
  const c = gespeichert(stand, k);
  const frisch = c && Date.now() - c.zeit < WETTER_MAX_ALTER;
  if ((frisch && !erzwingen) || (typeof navigator !== 'undefined' && navigator.onLine === false)) return c;
  if (!erzwingen && Date.now() - (fehlschlag.get(stand.id) || 0) < FEHLER_PAUSE) return c;
  if (laufend.has(stand.id)) return laufend.get(stand.id);
  const p = (async () => {
    const abbruch = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const uhr = abbruch ? setTimeout(() => abbruch.abort(), 10000) : null;
    try {
      const res = await fetch(wetterAdresse(k), { signal: abbruch ? abbruch.signal : undefined, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!res.ok) throw new Error(`open-meteo ${res.status}`);
      const tage = tageAus(await res.json());
      if (!tage.length) throw new Error('open-meteo: keine Tage');
      const neu = { zeit: Date.now(), lat: Number(k.lat.toFixed(2)), lon: Number(k.lon.toFixed(2)), tage };
      // vor dem Ersetzen: auch eine inzwischen vergangene Frostnacht der alten Vorhersage zählt (neue Werte gehen vor)
      const alleTage = new Map([...(c ? c.tage : []), ...tage].map((t) => [t.datum, t]));
      await frostMerken(stand, [...alleTage.values()].sort((a, b) => (a.datum < b.datum ? -1 : 1)));
      await metaSchreiben(schluessel(stand), neu);
      fehlschlag.delete(stand.id);
      return neu;
    } catch (err) {
      fehlschlag.set(stand.id, Date.now());
      console.warn('Wetter nicht abrufbar', err);
      return c;
    } finally {
      if (uhr) clearTimeout(uhr);
      laufend.delete(stand.id);
    }
  })();
  laufend.set(stand.id, p);
  return p;
}

// ---------------------------------------------------------------------------
// Anzeige
// ---------------------------------------------------------------------------

function kachel(t, heute) {
  // Ampel mit den angezeigten (gerundeten) Werten, damit „15°“ nie neben „bedingt“ steht
  const ampel = flugwetter({ tmax: Math.round(t.tmax), regen: Math.round((t.regen ?? 0) * 10) / 10, wind: Math.round(t.wind ?? 0) });
  return h('div.kennzahl.wetter-tag', { 'data-flug': ampel },
    h('span.kennzahl-label', t.datum === heute ? 'Heute' : 'Morgen', h('span', { class: `punkt punkt-${ampel}`, 'aria-hidden': 'true' })),
    h('span.kennzahl-wert', h('span.kennzahl-zahl', trf`${formatZahl(Math.round(t.tmax), 0)}°`),
      typeof t.tmin === 'number' ? h('span.kennzahl-einheit', trf`/ ${formatZahl(Math.round(t.tmin), 0)}°`) : null),
    h('span.wetter-flug', FLUG_TEXT[ampel]),
    h('span.kennzahl-zusatz', trf`${formatZahl(t.regen ?? 0)} mm Regen · Wind ${formatZahl(Math.round(t.wind ?? 0), 0)} km/h`));
}

function bandFuellen(el, c, stand) {
  const heute = isoDatum();
  const tage = c ? c.tage.filter((t) => t.datum >= heute).slice(0, 2) : [];
  if (!tage.length) {
    el.replaceChildren(h('p.klein.leise.wetter-fuss', icon('info', 18),
      h('span', c ? 'Die gespeicherte Vorhersage ist veraltet. Mit Netz wird sie neu geladen.' : 'Wetter gerade nicht abrufbar – ohne Netz erscheint hier die letzte Vorhersage.')));
    return;
  }
  const frost = restentmilbungHinweis(c.tage, heute, frostGemerkt(stand, heute));
  el.replaceChildren(...[
    h('div.kennzahlen.wetter-tage', tage.map((t) => kachel(t, heute))),
    frost ? h('div.hinweis', icon('info', 20), h('p', frost)) : null,
    h('p.klein.leise.wetter-fuss', h('span', trf`${standText(c.zeit)}${veraltet(c) ? ' (veraltet)' : ''} · Vorhersage open-\u2060meteo.com`)),
  ].filter(Boolean));
}

// Wetterband eines Standes: heute und morgen mit Flugwetter-Ampel, Höchst-/Tiefstwert und Regen.
// Ohne Koordinaten ein Knopf „Position am Stand speichern“ (positionSpeichern öffnet den Stand-Dialog).
// Ist „Wetter abrufen“ aus, gibt es kein Band (null).
export function wetterBand(stand, { positionSpeichern } = {}) {
  if (!stand || !wetterAn()) return null;
  const el = h('div.wetter-band', { 'aria-label': trf`Wetter am Stand ${stand.name}`, role: 'group' });
  if (!koordinaten(stand.lage)) {
    el.append(h('div.hinweis', icon('info', 20), h('div.wachsen.stapel', { style: { gap: '6px' } },
      h('p', 'Für das Wetter braucht der Stand Koordinaten.'),
      positionSpeichern ? h('div.knopfreihe', knopf('Position am Stand speichern', positionSpeichern, { icon: 'stand' })) : null)));
    return el;
  }
  const c = wetterGespeichert(stand);
  if (c) bandFuellen(el, c, stand);
  else el.append(h('p.klein.leise.wetter-fuss', 'Wetter wird geladen …'));
  wetterHolen(stand).then((neu) => {
    if (neu !== c || !c) bandFuellen(el, neu, stand);
  });
  return el;
}

// Kurzform für den Rundgang-Kopf: Pille „17° · Flugwetter“ für heute, nur aus dem gespeicherten Wetter (kein Abruf)
export function wetterKurz(stand) {
  if (!stand || !wetterAn()) return null;
  const c = wetterGespeichert(stand);
  const t = c && !veraltet(c) ? c.tage.find((x) => x.datum === isoDatum()) : null;
  if (!t) return null;
  const ampel = flugwetter({ tmax: Math.round(t.tmax), regen: Math.round((t.regen ?? 0) * 10) / 10, wind: Math.round(t.wind ?? 0) });
  return h('span.pille.wetter-kurz', { 'data-flug': ampel, title: trf`Heute ${formatZahl(t.regen ?? 0)} mm Regen, Wind ${formatZahl(Math.round(t.wind ?? 0), 0)} km/h` },
    h('span', { class: `punkt punkt-${ampel}`, 'aria-hidden': 'true' }), trf`${formatZahl(Math.round(t.tmax), 0)}° · ${FLUG_TEXT[ampel]}`);
}

// Zeile im Behandlungsformular: Behandlungsfenster für Ameisensäure an den Ständen der gewählten Völker.
// felder: { mittel, wirkstoff, anwendung, datum } (Eingabefelder), volkIds() → gewählte Völker,
// beobachten: weitere Elemente, deren Änderung die Zeile neu berechnet (z. B. die Völkerwahl).
export function behandlungsHinweis({ felder, volkIds, beobachten = [] }) {
  const el = h('div.hinweis.wetter-behandlung', { hidden: true, 'aria-live': 'polite' });
  const aktualisieren = () => {
    const wirkstoff = trf`${felder.wirkstoff.value} ${felder.mittel.value}`;
    const datum = felder.datum.value || isoDatum();
    const heute = isoDatum();
    const zeilen = [];
    if (wetterAn() && /ameisen|formi|maqs/i.test(wirkstoff) && !/oxal/i.test(felder.wirkstoff.value) && datum >= heute) {
      const art = behandlungsArt({ mittel: felder.mittel.value, anwendung: felder.anwendung.value });
      const staende = [...new Set(volkIds().map((id) => (hole('voelker', id) || {}).standId).filter(Boolean))].map((id) => hole('staende', id)).filter(Boolean);
      for (const s of staende) {
        const f = behandlungsfenster((wetterGespeichert(s) || {}).tage, art, { ab: datum });
        if (f) zeilen.push({ f, s });
      }
      for (const s of staende) {
        const c = wetterGespeichert(s);
        if (!c || Date.now() - c.zeit >= WETTER_MAX_ALTER) wetterHolen(s).then((neu) => { if (neu && neu !== c) aktualisieren(); });
      }
    }
    el.hidden = !zeilen.length;
    if (!zeilen.length) { el.replaceChildren(); return; }
    const warn = zeilen.some(({ f }) => !f.ok);
    const aeltester = zeilen.map(({ s }) => wetterGespeichert(s)).sort((a, b) => a.zeit - b.zeit)[0];
    el.classList.toggle('hinweis-achtung', warn);
    el.replaceChildren(icon(warn ? 'warnung' : 'info', 20), h('div.wachsen.stapel', { style: { gap: '4px' } },
      zeilen.map(({ f, s }) => h('p', zeilen.length > 1 ? h('strong', trf`${s.name}: `) : null, f.text)),
      h('p.klein.leise', trf`${standText(aeltester.zeit)}${veraltet(aeltester) ? ' – Vorhersage veraltet, mit Netz neu laden' : ''} · Richtwerte, Packungsbeilage beachten`)));
  };
  // Nach den übrigen Reaktionen rechnen (z. B. füllt eine Vorlage Wirkstoff und Anwendung erst danach)
  const spaeter = () => setTimeout(aktualisieren);
  for (const x of [felder.mittel, felder.wirkstoff, felder.anwendung, felder.datum, ...beobachten]) {
    if (!x) continue;
    for (const art of ['change', 'input', 'click']) x.addEventListener(art, spaeter);
  }
  setTimeout(aktualisieren);
  return el;
}
