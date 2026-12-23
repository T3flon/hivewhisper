// Standrundgang: alle aktiven Völker eines Standes nacheinander durchsehen – per Knopf oder freihändig per Diktat.
// Der Ablauf hängt sich über zustand.folge an das Durchsichtsformular (siehe kern.js). Der Stand des Rundgangs liegt
// im sessionStorage, damit ein Neuladen dort weitermacht, wo man war.

import { h, icon, knopf, leer, toast, dialog } from './ui.js';
import { hole, alle, speichere } from './db.js';
import { isoDatum, relativesDatum, tageZwischen, empfehlungenFuerVolk, eintraegeVon, letzter, volkBezeichnung, formatDatum, WEISELZELLEN, BRUTBILD, KRANKHEITSZEICHEN, faulbrutVerdacht } from './logik.js';
import { zustand, gehe, zurueck, heute, geraet, betrieb, aktiveVoelker, nachNummer, beuteKachel, neuZeichnen, BEUTENFARBEN } from './kern.js';
import { eintragFormular } from './formulare.js';
import { aufgabeBetrifftVolk, sichtbareEmpfehlungen } from './volkaktionen.js';
import { sprechen } from './sprache.js';
import { vibrieren } from './haptik.js';
import { wetterKurz } from './wetter.js';
import { tr, trf } from './i18n.js';

// ---------------------------------------------------------------------------
// Reine Logik (getestet in tests/rundgang.test.mjs)
// ---------------------------------------------------------------------------

const aktiv = (v) => v && (!v.status || v.status === 'aktiv');

// Aktive Völker des Standes: zuerst in der Aufstellungsreihenfolge stand.reihenfolge (Volk-Ids), Rest nach Nummer
export function rundgangReihenfolge(voelker, stand) {
  if (!stand) return [];
  const rang = new Map((Array.isArray(stand.reihenfolge) ? stand.reihenfolge : []).map((id, i) => [id, i]));
  const r = (v) => (rang.has(v.id) ? rang.get(v.id) : Infinity);
  return voelker.filter((v) => aktiv(v) && v.standId === stand.id)
    .sort((a, b) => r(a) - r(b) || nachNummer(a, b))
    .map((v) => v.id);
}

// Volk um eine Stelle verschieben (richtung -1: nach oben, +1: nach unten); am Rand bleibt die Liste gleich
export function reihenfolgeVerschieben(ids, id, richtung) {
  const neu = ids.slice();
  const i = neu.indexOf(id);
  const j = i + richtung;
  if (i < 0 || j < 0 || j >= neu.length) return neu;
  [neu[i], neu[j]] = [neu[j], neu[i]];
  return neu;
}

// Zu speichernde stand.reihenfolge aus der angezeigten Liste ids (aktive Völker des Standes). Nicht angezeigte Völker
// der alten Reihenfolge (gerade inaktiv oder weggewandert) behalten ihren Platz hinter ihrem bisherigen Vorgänger,
// damit sie nach der Rückkehr wieder dort stehen. Entspricht alles der Nummernfolge, bleibt sie leer (dann gilt immer
// „nach Nummer“); nachNummer: ausdrücklich zurückgesetzt, dann auch ohne die nicht angezeigten.
export function reihenfolgeWert(ids, voelker, stand, { nachNummer = false } = {}) {
  const nachNr = rundgangReihenfolge(voelker, { id: stand.id });
  const wieNummer = ids.length === nachNr.length && ids.every((id, i) => id === nachNr[i]);
  if (wieNummer && nachNummer) return [];
  const bekannt = new Set(voelker.map((v) => v.id));
  const sichtbar = new Set(ids);
  const dahinter = new Map();
  let vorgaenger = null;
  for (const id of Array.isArray(stand.reihenfolge) ? stand.reihenfolge : []) {
    if (sichtbar.has(id)) vorgaenger = id;
    else if (bekannt.has(id)) dahinter.set(vorgaenger, [...(dahinter.get(vorgaenger) || []), id]);
  }
  if (wieNummer && !dahinter.size) return [];
  return [...new Set([...(dahinter.get(null) || []), ...ids.flatMap((id) => [id, ...(dahinter.get(id) || [])])])];
}

export function neuerRundgang(stand, voelker, { freihaendig = false, herkunft = null, jetzt = Date.now() } = {}) {
  return { standId: stand.id, ids: rundgangReihenfolge(voelker, stand), status: {}, index: 0, freihaendig: Boolean(freihaendig), herkunft, start: jetzt, beendet: false };
}

// Nächstes Volk nach Index ab, das noch nicht gespeichert ist (übersprungene und offene kommen wieder dran) → Index oder null
export function naechsterIndex(rg, ab) {
  for (let i = ab + 1; i < rg.ids.length; i += 1) if (rg.status[rg.ids[i]] !== 'gespeichert') return i;
  return null;
}

// Gespeichert bleibt gespeichert, auch wenn man das Volk danach überspringt. eintragId: die gespeicherte Durchsicht,
// die beim Zurückspringen zum Bearbeiten öffnet (statt eine zweite anzulegen)
export function rundgangMarkieren(rg, volkId, status, eintragId = null) {
  if (!volkId || !rg.ids.includes(volkId)) return rg;
  if (status === 'uebersprungen' && rg.status[volkId] === 'gespeichert') return rg;
  const r = { ...rg, status: { ...rg.status, [volkId]: status } };
  if (status === 'gespeichert' && eintragId) r.eintraege = { ...(rg.eintraege || {}), [volkId]: eintragId };
  return r;
}

// Entwurf: ungespeicherte Eingaben eines Volkes, wenn man den Rundgang ohne Speichern verlässt (Zurück-Taste,
// Zurück-Geste, Tab). werte null entfernt ihn. Beim Fortsetzen setzt das Formular ihn wieder ein.
export function rundgangEntwurf(rg, volkId, werte) {
  const entwuerfe = { ...(rg.entwuerfe || {}) };
  if (werte) entwuerfe[volkId] = werte; else delete entwuerfe[volkId];
  return { ...rg, entwuerfe };
}

// Felder des Entwurfs, die vom frisch geöffneten Formular abweichen (das Volk steht durch den Rundgang fest)
export function entwurfAbweichungen(entwurf, frisch = {}) {
  const r = {};
  for (const [k, v] of Object.entries(entwurf || {})) {
    if (k === 'volkId' || k === 'volkIds' || !(k in frisch) || v === undefined) continue;
    if (JSON.stringify(v) !== JSON.stringify(frisch[k])) r[k] = v;
  }
  return r;
}

// Ein unterbrochener Rundgang gilt am selben Tag (oder bis 12 Stunden nach dem Start) – danach beginnt er neu
const HALBER_TAG = 12 * 60 * 60 * 1000;
export function rundgangAktuell(rg, jetzt = Date.now()) {
  if (!rg || !Number.isFinite(rg.start)) return false;
  return jetzt - rg.start < HALBER_TAG || isoDatum(new Date(rg.start)) === isoDatum(new Date(jetzt));
}

const FARBE_ADJEKTIV = { natur: 'naturfarbene', blau: 'blaue', gelb: 'gelbe', gruen: 'grüne', weiss: 'weiße', rot: 'rote', tuerkis: 'türkisfarbene', grau: 'graue' };
export function beutenText(volk) {
  return volk && FARBE_ADJEKTIV[volk.farbe] ? trf`${FARBE_ADJEKTIV[volk.farbe]} Beute` : '';
}

const ZELLEN_TEXT = { bestiftet: 'Schwarmzellen bestiftet', offen: 'Schwarmzellen mit Larve', verdeckelt: 'Schwarmzellen verdeckelt' };
// Letzte Durchsicht in Kurzform: { wann: 'vor 9 Tagen' | 'am 14. Juli' | null, befunde: [...] }
export function vorgeschichte(ds, t) {
  if (!ds) return { wann: null, befunde: [] };
  const rel = relativesDatum(ds.datum, t);
  const befunde = [];
  if (ds.weiselrichtig === false) befunde.push('weisellos');
  if (ds.weiselzellen && ds.weiselzellen !== 'keine') befunde.push(ZELLEN_TEXT[ds.weiselzellen] || WEISELZELLEN[ds.weiselzellen] || ds.weiselzellen);
  if (ds.brutbild && ds.brutbild !== 'geschlossen') befunde.push(trf`Brutbild ${BRUTBILD[ds.brutbild] || ds.brutbild}`);
  for (const k of Array.isArray(ds.krankheit) ? ds.krankheit : []) befunde.push(KRANKHEITSZEICHEN[k] || k);
  if (ds.futter) befunde.push(trf`Futter ${ds.futter}`);
  return { wann: /^\d/.test(rel) ? trf`am ${rel}` : rel, befunde };
}

// „Volk 4, blaue Beute, letzte Durchsicht vor 9 Tagen, damals Schwarmzellen bestiftet“
// Gesprochen zählen Tage besser als ein abgekürztes Datum („vor 33 Tagen“ statt „am 10. Sep.“)
export function rundgangAnsage(volk, ds, t, { offeneAufgaben = 0 } = {}) {
  const v = vorgeschichte(ds, t);
  const n = ds ? tageZwischen(ds.datum, t) : null;
  const wann = n > 1 ? trf`vor ${n} Tagen` : v.wann;
  const teile = [trf`Volk ${volk.nummer}${volk.name ? trf` ${volk.name}` : ''}`, beutenText(volk),
    wann ? trf`letzte Durchsicht ${wann}` : 'noch keine Durchsicht erfasst',
    v.befunde.length ? trf`damals ${v.befunde.map((x) => tr(x)).join(', ')}` : '',
    offeneAufgaben ? trf`${offeneAufgaben} offene Aufgabe${offeneAufgaben > 1 ? 'n' : ''}` : ''];
  return trf`${teile.filter(Boolean).map((x) => tr(x)).join(', ')}.`;
}

// Zusammenfassung: Status je Volk, Handlungsbedarf der gespeicherten Völker, im Rundgang angelegte Erinnerungen
// sichtbar: filtert die Empfehlungen eines Volkes (Ansicht: zurückgestellte ausblenden)
export function rundgangZusammenfassung(rg, { voelker = [], eintraege = [], aufgaben = [], heute: t, einstellungen = {}, sichtbar = (l) => l } = {}) {
  const von = new Map(voelker.map((v) => [v.id, v]));
  const liste = rg.ids.map((id) => ({ volkId: id, volk: von.get(id) || null, status: rg.status[id] || 'offen' }));
  const zahl = (s) => liste.filter((x) => x.status === s).length;
  const rang = { dringend: 0, warnung: 1 };
  const handlungsbedarf = liste.filter((x) => x.status === 'gespeichert' && aktiv(x.volk))
    .map((x) => ({ volkId: x.volkId, empfehlungen: sichtbar(empfehlungenFuerVolk(x.volk, eintraegeVon(eintraege, x.volkId), t, einstellungen)).filter((e) => e.stufe in rang).sort((a, b) => rang[a.stufe] - rang[b.stufe]) }))
    .filter((x) => x.empfehlungen.length)
    .sort((a, b) => rang[a.empfehlungen[0].stufe] - rang[b.empfehlungen[0].stufe]);
  const erinnerungen = aufgaben.filter((a) => !a.geloescht && (a.erstellt || 0) >= (rg.start || 0) && rg.ids.some((id) => aufgabeBetrifftVolk(a, id)))
    .sort((a, b) => ((a.faellig || '9999') < (b.faellig || '9999') ? -1 : 1));
  return { liste, gespeichert: zahl('gespeichert'), uebersprungen: zahl('uebersprungen'), offen: zahl('offen'), handlungsbedarf, erinnerungen };
}

// ---------------------------------------------------------------------------
// Zustand im sessionStorage (ohne Speicher: nur im Arbeitsspeicher)
// ---------------------------------------------------------------------------

const SCHLUESSEL = 'imker-rundgang';
let fluechtig = null;

export function rundgangLaden() {
  let rg = null;
  try {
    const roh = sessionStorage.getItem(SCHLUESSEL);
    const r = roh ? JSON.parse(roh) : null;
    if (r && r.standId && Array.isArray(r.ids)) rg = { status: {}, index: 0, ...r };
  } catch {
    rg = fluechtig;
  }
  if (rg && !rundgangAktuell(rg)) { loeschen(); return null; }
  return rg;
}

function sichern(rg) {
  fluechtig = rg;
  try { sessionStorage.setItem(SCHLUESSEL, JSON.stringify(rg)); } catch { /* nur im Arbeitsspeicher */ }
}

function loeschen() {
  fluechtig = null;
  try { sessionStorage.removeItem(SCHLUESSEL); } catch { /* egal */ }
}

// Unterbrochener Rundgang an diesem Stand (zum Fortsetzen)
export function offenerRundgang(standId) {
  const rg = rundgangLaden();
  return rg && rg.standId === standId && !rg.beendet && rg.ids.length ? rg : null;
}

// ---------------------------------------------------------------------------
// Bildschirm wach halten (Wake Lock), solange ein Volk im Rundgang offen ist
// ---------------------------------------------------------------------------

let sperre = null;
let wachGewuenscht = false;
let sichtbarkeitVerdrahtet = false;

async function wachHalten() {
  wachGewuenscht = true;
  if (!sichtbarkeitVerdrahtet && typeof document !== 'undefined') {
    sichtbarkeitVerdrahtet = true;
    // Beim Wechsel in eine andere App gibt der Browser die Sperre frei – beim Zurückkommen neu anfordern
    document.addEventListener('visibilitychange', () => { if (wachGewuenscht && document.visibilityState === 'visible') wachHalten(); });
  }
  if (sperre && !sperre.released) return;
  try {
    if (typeof navigator === 'undefined' || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    const s = await navigator.wakeLock.request('screen');
    if (!wachGewuenscht) { s.release().catch(() => {}); return; }
    sperre = s;
  } catch {
    sperre = null; // z. B. Energiesparmodus – der Rundgang geht trotzdem
  }
}

function wachFreigeben() {
  wachGewuenscht = false;
  const s = sperre;
  sperre = null;
  try { if (s && !s.released) s.release().catch(() => {}); } catch { /* schon frei */ }
}

// ---------------------------------------------------------------------------
// Ansichten
// ---------------------------------------------------------------------------

const route = (standId, i) => `/rundgang/${standId}/${i}`;
const endeRoute = (standId) => `/rundgang/${standId}/ende`;
const mikroHoert = () => { const m = document.getElementById('mikro'); return Boolean(m && m.dataset.hoert === 'true'); };
let nachlauf = null;
let angesagt = null;
// Das Formular des Volkes, das gerade im Rundgang offen ist: { standId, volkId, nummer, pfad, f }
let offenesVolk = null;

// Vor dem Neuzeichnen bzw. Verlassen: ungespeicherte Eingaben als Entwurf im Rundgang sichern (nicht kommentarlos
// verlieren). Speichern, „Verwerfen“ und der wiederholte Diktatbefehl setzen offenesVolk vorher auf null.
// bleiben: die Seite lebt weiter (App im Hintergrund) – das Formular bleibt offen, der Entwurf ist nur vorsorglich da
function entwurfMerken({ melden = true, bleiben = false } = {}) {
  const o = offenesVolk;
  if (!bleiben) offenesVolk = null;
  if (!o || !o.f.ungespeichert || !o.f.werte) return;
  const rg = rundgangLaden();
  if (!rg || rg.standId !== o.standId || !rg.ids.includes(o.volkId)) return;
  const werte = o.f.ungespeichert() ? o.f.werte() : null;
  if (!werte && !(rg.entwuerfe && rg.entwuerfe[o.volkId])) return;
  sichern(rundgangEntwurf(rg, o.volkId, werte));
  if (werte && melden) toast(trf`Eingaben zu Volk ${o.nummer} gemerkt – beim Fortsetzen des Rundgangs sind sie wieder da.`);
}

// Verwirft Chrome den Tab im Hintergrund (Anruf, Kamera, wenig Speicher), lädt die Seite beim Zurückkommen neu.
// Deshalb schon beim Wechsel in den Hintergrund sichern; das Neuladen setzt den Entwurf dann wieder ein.
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  const vorsorglich = () => entwurfMerken({ melden: false, bleiben: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') vorsorglich(); });
  window.addEventListener('pagehide', vorsorglich);
}

// Jede Route außerhalb des Rundgangs ruft das auf (app.js): Ablauf lösen, Bildschirm freigeben
export function rundgangVerlassen() {
  entwurfMerken();
  if (zustand.folge && zustand.folge.rundgang) {
    zustand.folge = null;
    // „weiter“ im letzten Volk soll nicht das nächste, fremde Formular ins Diktat schicken
    zustand.diktatFortsetzen = false;
  }
  clearTimeout(nachlauf);
  angesagt = null;
  wachFreigeben();
}

export function rundgangStarten(standId, { freihaendig = false } = {}) {
  const stand = hole('staende', standId);
  if (!stand) return;
  const rg = neuerRundgang(stand, aktiveVoelker(), { freihaendig, herkunft: zustand.route });
  if (!rg.ids.length) { toast('An diesem Stand steht kein aktives Volk.'); vibrieren('lang'); return; }
  sichern(rg);
  gehe(route(standId, 0));
}

// Beim Fortsetzen das Volk, an dem man war – ist es schon gespeichert (z. B. Abbruch zur Stockkarte), das nächste offene
function fortsetzenIndex(rg) {
  const i = Math.min(rg.index || 0, rg.ids.length - 1);
  if (rg.status[rg.ids[i]] !== 'gespeichert') return i;
  const n = naechsterIndex(rg, i);
  return n !== null ? n : naechsterIndex(rg, -1);
}

function rundgangFortsetzen(rg) {
  const i = rg.beendet ? null : fortsetzenIndex(rg);
  gehe(i === null ? endeRoute(rg.standId) : route(rg.standId, i));
}

function staendeMitVoelkern() {
  const voelker = aktiveVoelker();
  return alle('staende').map((s) => ({ stand: s, anzahl: voelker.filter((v) => v.standId === s.id).length }))
    .filter((x) => x.anzahl).sort((a, b) => a.stand.name.localeCompare(b.stand.name, 'de'));
}

export function rundgangMoeglich() {
  return staendeMitVoelkern().length > 0;
}

// Knöpfe für eine Stand-Karte: starten (oder fortsetzen) und freihändig starten
export function rundgangKnoepfe(stand) {
  const offen = offenerRundgang(stand.id);
  if (offen) {
    const i = offen.beendet ? null : fortsetzenIndex(offen);
    const v = i === null ? null : hole('voelker', offen.ids[i]);
    return h('div.knopfreihe.rundgang-start',
      knopf(v ? trf`Rundgang fortsetzen · bei Volk ${v.nummer}` : 'Rundgang fortsetzen', () => rundgangFortsetzen(offen), { art: 'btn-primaer', icon: 'durchsicht' }),
      knopf('Neu beginnen', () => rundgangStarten(stand.id, { freihaendig: offen.freihaendig }), { art: 'btn-leise', label: trf`Rundgang ${stand.name} neu beginnen` }));
  }
  return h('div.knopfreihe.rundgang-start',
    knopf('Rundgang starten', () => rundgangStarten(stand.id), { art: 'btn-primaer', icon: 'durchsicht', label: trf`Rundgang ${stand.name} starten` }),
    // Kompakter Nebenknopf: Symbol über dem Wort, damit beide auch bei 320 px in eine Zeile passen
    knopf('Freihändig', () => rundgangStarten(stand.id, { freihaendig: true }), { icon: 'mikro', art: 'rundgang-freihand', label: trf`Rundgang ${stand.name} freihändig starten (Diktat startet bei jedem Volk)` }));
}

// Einstieg von „Heute“: ein Stand → direkt los; mehrere → erst die Standwahl
export async function rundgangWaehlen() {
  const liste = staendeMitVoelkern();
  if (!liste.length) { toast('Für einen Rundgang braucht ein Stand mindestens ein aktives Volk.'); return; }
  if (liste.length === 1) {
    const offen = offenerRundgang(liste[0].stand.id);
    if (offen) rundgangFortsetzen(offen);
    else rundgangStarten(liste[0].stand.id);
    return;
  }
  const frei = h('input', { type: 'checkbox' });
  const wahl = await dialog({
    titel: 'Rundgang – welcher Stand?',
    inhalt: h('label.haken-zeile', frei, h('span', h('strong', 'Freihändig: '), 'Diktat startet bei jedem Volk von selbst')),
    knoepfe: [...liste.map(({ stand, anzahl }) => {
      const offen = offenerRundgang(stand.id);
      return { text: trf`${stand.name} · ${offen ? 'fortsetzen' : trf`${anzahl} ${anzahl === 1 ? 'Volk' : 'Völker'}`}`, wert: () => ({ stand, offen, frei: frei.checked }) };
    }), { text: 'Abbrechen', wert: null }],
  });
  if (!wahl) return;
  if (wahl.offen && !wahl.frei) rundgangFortsetzen(wahl.offen);
  else if (wahl.offen) { sichern({ ...wahl.offen, freihaendig: true }); rundgangFortsetzen(wahl.offen); }
  else rundgangStarten(wahl.stand.id, { freihaendig: wahl.frei });
}

// Route #/rundgang[/<standId>[/<index>|/ende]][?freihand]
export function ansichtRundgang(standId, schritt, { freihand = false } = {}) {
  // Wechsel innerhalb des Rundgangs (auch Zurück-Geste zum vorigen Volk) oder Neuzeichnen: Eingaben nicht verlieren
  entwurfMerken({ melden: Boolean(offenesVolk) && zustand.route !== offenesVolk.pfad });
  if (!standId) { rundgangVerlassen(); return standwahl(); }
  const stand = hole('staende', standId);
  if (!stand) {
    rundgangVerlassen();
    return { titel: 'Rundgang', zurueck: '/staende', inhalt: leer('Stand nicht gefunden', 'Er wurde gelöscht oder auf einem anderen Gerät entfernt.', knopf('Zu den Ständen', () => gehe('/staende'))) };
  }
  let rg = rundgangLaden();
  if (!rg || rg.standId !== standId) {
    rg = neuerRundgang(stand, aktiveVoelker(), { freihaendig: freihand });
  } else if (schritt === undefined && rg.beendet) {
    // „Rundgang Hausgarten“ nach einem beendeten Rundgang: neu beginnen
    rg = neuerRundgang(stand, aktiveVoelker(), { freihaendig: freihand, herkunft: rg.herkunft });
  }
  // Völker, die inzwischen gelöscht, aufgelöst oder an einen anderen Stand gewandert sind, fallen heraus
  const ids = rg.ids.filter((id) => { const v = hole('voelker', id); return aktiv(v) && v.standId === standId; });
  if (ids.length !== rg.ids.length) rg = { ...rg, ids, index: Math.min(rg.index || 0, Math.max(ids.length - 1, 0)) };
  // Eine im Rundgang gespeicherte Durchsicht, die inzwischen gelöscht ist, macht das Volk wieder offen
  const weg = Object.entries(rg.eintraege || {}).filter(([, eid]) => !hole('eintraege', eid)).map(([vid]) => vid);
  if (weg.length) {
    const status = { ...rg.status };
    const eintraege = { ...rg.eintraege };
    for (const vid of weg) { delete eintraege[vid]; if (status[vid] === 'gespeichert') delete status[vid]; }
    rg = { ...rg, status, eintraege };
  }
  if (freihand) rg.freihaendig = true;
  if (!rg.ids.length) {
    sichern(rg);
    rundgangVerlassen();
    return { titel: trf`Rundgang ${stand.name}`, zurueck: '/staende', inhalt: leer('Keine aktiven Völker', trf`Am Stand ${stand.name} steht gerade kein aktives Volk.`, knopf('Zu den Ständen', () => gehe('/staende'))) };
  }
  if (schritt === 'ende') return zusammenfassung(stand, { ...rg, beendet: true });

  let index = Number.parseInt(schritt, 10);
  if (!Number.isInteger(index)) index = rg.index || 0;
  index = Math.max(0, Math.min(index, rg.ids.length - 1));
  rg = { ...rg, index, beendet: false };
  sichern(rg);
  // Route ohne Index (Sprachbefehl, Neuladen): in der Adresszeile den Index nachtragen, ohne neu zu zeichnen
  const pfad = route(standId, index);
  if (zustand.route !== pfad) {
    try { history.replaceState(history.state, '', `#${pfad}`); } catch { /* eingebettet */ }
    zustand.route = pfad;
  }
  return volkImRundgang(stand, rg);
}

function volkImRundgang(stand, rg) {
  const t = heute();
  const volkId = rg.ids[rg.index];
  const volk = hole('voelker', volkId);
  const ev = eintraegeVon(alle('eintraege'), volkId);
  const ds = letzter(ev, 'durchsicht');
  // Offener Faulbrut-Verdacht (auch aus einer älteren Durchsicht): Hygiene vor dem nächsten Volk
  const faulbrut = faulbrutVerdacht(ev, t);
  const offeneAuf = alle('aufgaben').filter((a) => !a.erledigt && aufgabeBetrifftVolk(a, volkId))
    .sort((a, b) => ((a.faellig || '9999') < (b.faellig || '9999') ? -1 : 1));
  const letzterOffener = naechsterIndex(rg, rg.index) === null;
  // Schon in diesem Rundgang gespeichert: die Durchsicht bearbeiten statt eine zweite anzulegen
  const gespeichert = rg.status[volkId] === 'gespeichert' && rg.eintraege && rg.eintraege[volkId] ? hole('eintraege', rg.eintraege[volkId]) : null;

  const aktuell = () => rundgangLaden() || rg;
  // Eingaben ausdrücklich verworfen: kein Entwurf
  const verwerfen = () => {
    offenesVolk = null;
    sichern(rundgangEntwurf(aktuell(), volkId, null));
  };
  const weiterAb = (r) => {
    const n = naechsterIndex(r, r.index);
    return n === null ? endeRoute(r.standId) : route(r.standId, n);
  };
  const folge = {
    rundgang: true,
    eintragId: gespeichert ? gespeichert.id : null,
    naechste(id, eintragId) {
      // Bei laufendem Diktat (Speichern per Knopf) hört das nächste Formular gleich weiter zu
      if (mikroHoert()) zustand.diktatFortsetzen = true;
      offenesVolk = null;
      const r = rundgangMarkieren(rundgangEntwurf(rundgangEntwurf(aktuell(), id, null), volkId, null), id, 'gespeichert', eintragId);
      sichern(r);
      return weiterAb(r);
    },
    ueberspringen() {
      const r = rundgangMarkieren(aktuell(), volkId, 'uebersprungen');
      sichern(r);
      return weiterAb(r);
    },
    beenden() {
      return endeRoute(rg.standId);
    },
    verwerfen,
    // Das offene Volk oder eines von einem anderen Stand: hierbleiben, sonst wären die Eingaben weg
    zurueckZu(id) {
      const i = aktuell().ids.indexOf(id);
      if (i === rg.index) return { bleiben: trf`Volk ${volk.nummer} ist schon offen.` };
      if (i >= 0) return route(rg.standId, i);
      return { bleiben: id && hole('voelker', id) ? trf`${volkBezeichnung(hole('voelker', id))} gehört nicht zu diesem Rundgang.` : 'Dieses Volk gehört nicht zu diesem Rundgang.' };
    },
  };

  // Per Knopf: wie die Diktatbefehle „überspringen“ und „Rundgang beenden“. Ungespeicherte Eingaben erst nachfragen.
  // ziel() liefert die Route erst, wenn wirklich gegangen wird (überspringen markiert dabei das Volk)
  const per = async (ziel, { frage, speichernText }) => {
    if (f.ungespeichert && f.ungespeichert()) {
      const wahl = await dialog({
        titel: trf`Eingaben zu Volk ${volk.nummer} nicht gespeichert`,
        text: frage,
        knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Verwerfen', wert: 'verwerfen', gefahr: true }, { text: speichernText, wert: 'speichern', primaer: true }],
      });
      if (!wahl || zustand.folge !== folge) return;
      if (wahl === 'speichern') { f.speichern({ folgeZiel: ziel }); return; }
      verwerfen();
    }
    if (mikroHoert()) zustand.diktatFortsetzen = true;
    vibrieren('kurz');
    gehe(ziel(), { ersetzen: true });
  };
  const fortschritt = h('ol.rundgang-voelker', { 'aria-label': 'Völker im Rundgang' }, rg.ids.map((id, i) => {
    const v = hole('voelker', id);
    const st = rg.status[id] || 'offen';
    const hier = i === rg.index;
    const statusText = hier ? 'jetzt' : { gespeichert: 'gespeichert', uebersprungen: 'übersprungen', offen: 'noch offen' }[st];
    return h('li', h('button.rundgang-volk', {
      type: 'button', 'data-status': st, 'aria-current': hier ? 'step' : null, disabled: hier,
      'aria-label': trf`${volkBezeichnung(v)}: ${statusText}`,
      onclick: () => per(() => route(rg.standId, i), { frage: trf`Vor dem Wechsel zu Volk ${v.nummer} speichern?`, speichernText: 'Speichern' }),
    }, beuteKachel(v, 'mini'), st !== 'offen' ? h('span.rundgang-marke', { 'aria-hidden': 'true' }, icon(st === 'gespeichert' ? 'haken' : 'weiter', 14)) : null));
  }));
  const vg = vorgeschichte(ds, t);
  const name = [volk.name, beutenText(volk) || (BEUTENFARBEN[volk.farbe] || {}).name].filter(Boolean).map((x) => tr(x)).join(', ');
  // Datum nicht zwischen Tag und Monat umbrechen („10. Sep.“)
  const wann = vg.wann ? vg.wann.replace(/(\d\.) /g, '$1\u00a0') : null;
  const aufgabenText = offeneAuf.length ? trf`${offeneAuf.length} offene Aufgabe${offeneAuf.length > 1 ? 'n' : ''}` : '';
  // Kompakt, damit am Stock gleich das Formular sichtbar ist: eine Titelzeile, Vorgeschichte und Aufgaben zum Aufklappen
  const mehr = vg.befunde.length || offeneAuf.length
    ? h('details.rundgang-mehr',
      h('summary.rundgang-mehr-kopf',
        h('span.wachsen', wann ? trf`Letzte Durchsicht ${wann}` : 'Noch keine Durchsicht erfasst', aufgabenText ? h('span.rundgang-mehr-zahl', trf` · ${aufgabenText}`) : null),
        h('span.aufklapp-pfeil', icon('weiter', 20))),
      h('div.rundgang-mehr-inhalt',
        vg.befunde.length ? h('p.rundgang-vorher', trf`Damals: ${vg.befunde.map((x) => tr(x)).join(', ')}`) : null,
        offeneAuf.length ? h('ul.rundgang-aufgaben', { 'aria-label': 'Offene Aufgaben dieses Volkes' }, offeneAuf.slice(0, 3).map((a) => h('li',
          icon('aufgaben', 18), h('span', a.titel, a.faellig ? h('span.leise', trf` · ${relativesDatum(a.faellig, t)}`) : null))),
        offeneAuf.length > 3 ? h('li.leise', trf`+${offeneAuf.length - 3} weitere`) : null) : null))
    : h('p.rundgang-vorher', wann ? trf`Letzte Durchsicht ${wann}` : 'Noch keine Durchsicht erfasst');
  folge.kopf = h('section.rundgang-kopf', { 'aria-label': trf`Rundgang ${stand.name}` },
    h('span.rundgang-stand', icon('stand', 18), h('span', trf`Rundgang ${stand.name}`)),
    // Fortschritt und Wetter teilen sich eine Zeile, solange der Platz reicht
    h('div.rundgang-kopf-zeile', fortschritt,
      h('span.rundgang-kopf-pillen', wetterKurz(stand), rg.freihaendig ? h('span.pille.pille-honig', icon('mikro', 15), 'freihändig') : null)),
    // Groß die Volknummer (wie bei „zurück zu Volk n“), die Position klein daneben, Name und Beute darunter
    h('h2.rundgang-titel', trf`Volk ${volk.nummer}`,
      h('span.rundgang-position', trf` · ${rg.index + 1} von ${rg.ids.length}`),
      name ? h('span.nur-sr', ' · ') : null, name ? h('span.rundgang-name', name) : null),
    gespeichert ? h('p.rundgang-vorher', 'Schon gespeichert – Änderungen werden übernommen.') : null,
    faulbrut ? h('div.hinweis.hinweis-gefahr', { role: 'note' }, icon('warnung', 20),
      h('p', h('strong', trf`Faulbrut-Verdacht seit ${formatDatum(faulbrut.datum, { jahr: faulbrut.datum.slice(0, 4) !== t.slice(0, 4) })}. `), 'Danach Handschuhe wechseln, Stockmeißel und Geräte reinigen; keine Waben in andere Völker.')) : null,
    mehr,
    h('div.knopfreihe.rundgang-knoepfe',
      knopf('Überspringen', () => per(() => folge.ueberspringen(), { frage: 'Beim Überspringen gehen sie verloren.', speichernText: 'Speichern · weiter' }),
        { icon: 'weiter', label: trf`Volk ${volk.nummer} überspringen` }),
      knopf('Beenden', () => per(() => folge.beenden(), { frage: 'Vor dem Beenden speichern?', speichernText: 'Speichern · Ende' }), { art: 'btn-leise', label: 'Rundgang beenden' })));

  // Das Formular liest zustand.folge (Kopf, Weiter-Logik) beim Aufbau; das Diktat startet der Rundgang selbst
  const diktatGewuenscht = Boolean(zustand.diktatFortsetzen) || rg.freihaendig;
  zustand.diktatFortsetzen = false;
  zustand.folge = folge;
  const f = eintragFormular(gespeichert ? { eintragId: gespeichert.id } : { typ: 'durchsicht', volkId });
  // Entwurf von vorhin (Zurück-Taste ohne Speichern) wieder einsetzen – er bleibt ungespeichert, bis man speichert
  const entwurf = rg.entwuerfe && rg.entwuerfe[volkId];
  const abweichend = entwurf && f.entwurfAnwenden ? entwurfAbweichungen(entwurf, f.werte()) : {};
  if (Object.keys(abweichend).length) {
    f.entwurfAnwenden(abweichend);
    const box = h('div.hinweis.rundgang-entwurf', { role: 'status' }, icon('info', 20),
      h('div.stapel.wachsen',
        h('p', h('strong', 'Eingaben von vorhin wiederhergestellt. '), 'Noch nicht gespeichert – bitte prüfen und speichern.'),
        knopf('Verwerfen', () => { verwerfen(); neuZeichnen(); }, { art: 'btn-leise', label: trf`Verwerfen: wiederhergestellte Eingaben zu Volk ${volk.nummer}` })));
    if (f.inhalt && folge.kopf.parentNode === f.inhalt) folge.kopf.after(box);
  }
  offenesVolk = { standId: stand.id, volkId, nummer: volk.nummer, pfad: route(rg.standId, rg.index), f };
  const umschalten = zustand.diktatUmschalten;
  const knopfText = f.leiste && f.leiste.querySelector('.btn-primaer > span');
  if (knopfText) knopfText.textContent = tr(letzterOffener ? 'Speichern · Ende' : 'Speichern · weiter');

  // Nach dem Zeichnen: Bildschirm wach halten, Volk ansagen, dann (freihändig) das Diktat starten
  const pfad = route(rg.standId, rg.index);
  // Wechsel von einem anderen Volk des Rundgangs (nicht der erste Aufbau): Screenreader sagen das neue Volk an
  const volkGewechselt = angesagt !== null && angesagt !== pfad && angesagt.startsWith(`/rundgang/${rg.standId}/`);
  const ansage = geraet().sprachausgabe && angesagt !== pfad
    ? trf`${rg.index === 0 && !Object.keys(rg.status).length ? trf`Rundgang ${stand.name}${rg.ids.length > 1 ? trf`, ${rg.ids.length} Völker` : ''}. ` : ''}${rundgangAnsage(volk, ds, t, { offeneAufgaben: offeneAuf.length })}` : null;
  angesagt = pfad;
  clearTimeout(nachlauf);
  const hierNoch = () => zustand.route === pfad && zustand.diktatUmschalten === umschalten && Boolean(umschalten);
  let gesagt = !ansage;
  let seit = Date.now();
  const schritt = () => {
    if (!hierNoch()) return;
    const spricht = typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking;
    // erst wenn „Durchsicht gespeichert“ bzw. die Ansage verklungen ist – sonst hört das Diktat die Sprachausgabe
    if (spricht && Date.now() - seit < 12000) { nachlauf = setTimeout(schritt, 250); return; }
    if (!gesagt) { gesagt = true; sprechen(ansage); seit = Date.now(); nachlauf = setTimeout(schritt, 400); return; }
    if (diktatGewuenscht && !mikroHoert()) umschalten();
  };
  if (ansage || diktatGewuenscht) nachlauf = setTimeout(schritt, 600);
  wachHalten();
  if (volkGewechselt) {
    setTimeout(() => {
      const titel = folge.kopf.querySelector('.rundgang-titel');
      const a = document.activeElement;
      if (!titel || !titel.isConnected || zustand.route !== pfad || (a && a !== document.body && a.isConnected)) return;
      titel.setAttribute('tabindex', '-1');
      titel.focus({ preventScroll: true });
    }, 0);
  }

  return { ...f, titel: trf`Rundgang ${stand.name}`, zurueck: rg.herkunft || '/staende', rundgang: true };
}

function zusammenfassung(stand, rg) {
  const schonAngesagt = angesagt;
  rundgangVerlassen();
  zustand.diktatFortsetzen = false;
  sichern(rg);
  const t = heute();
  const z = rundgangZusammenfassung(rg, { voelker: alle('voelker'), eintraege: alle('eintraege'), aufgaben: alle('aufgaben'), heute: t, einstellungen: betrieb(), sichtbar: (l) => sichtbareEmpfehlungen(l, t) });
  const pfad = endeRoute(rg.standId);
  if (geraet().sprachausgabe && schonAngesagt !== pfad) {
    const teile = [trf`${z.gespeichert} gespeichert`, z.uebersprungen ? trf`${z.uebersprungen} übersprungen` : '', z.offen ? trf`${z.offen} nicht durchgesehen` : '',
      z.handlungsbedarf.length ? trf`${z.handlungsbedarf.length} mit Handlungsbedarf` : ''];
    sprechen(trf`Rundgang ${stand.name} beendet: ${teile.filter(Boolean).map((x) => tr(x)).join(', ')}.`);
  }
  angesagt = pfad;

  const STATUS = { gespeichert: ['gespeichert', 'pille-gut'], uebersprungen: ['übersprungen', 'pille-achtung'], offen: ['nicht durchgesehen', ''] };
  const nachholen = naechsterIndex(rg, -1);
  const fertig = () => { loeschen(); zurueck(rg.herkunft || '/staende'); };
  const zahlen = [trf`${z.gespeichert} gespeichert`, z.uebersprungen ? trf`${z.uebersprungen} übersprungen` : null, z.offen ? trf`${z.offen} nicht durchgesehen` : null].filter(Boolean);

  const inhalt = h('div.stapel.rundgang-ende',
    h('div.karte.rundgang-ende-kopf',
      h('span.fokus-icon', icon('haken', 24)),
      h('div.wachsen', h('h1.rundgang-ende-titel', trf`Rundgang ${stand.name} beendet`), h('p.leise.teile', zahlen.map((x) => h('span', x))))),
    h('section.abschnitt', h('div.abschnitt-kopf', h('h2.abschnitt-titel', 'Völker')),
      h('div.liste-gruppiert', z.liste.map((x) => h('button.rundgang-zeile', { type: 'button', onclick: () => gehe(`/volk/${x.volkId}`) },
        beuteKachel(x.volk, 'klein'),
        h('span.wachsen.rundgang-zeile-name', h('span.teile', [trf`Volk\u00a0${x.volk ? x.volk.nummer : '?'}`, x.volk && x.volk.name].filter(Boolean).map((y) => h('span', y)))),
        h('span', { class: `pille ${STATUS[x.status][1]}`.trim() }, STATUS[x.status][0]),
        icon('weiter', 18))))),
    z.handlungsbedarf.length ? h('section.abschnitt', h('div.abschnitt-kopf', h('h2.abschnitt-titel', trf`Handlungsbedarf · ${z.handlungsbedarf.length}`)),
      h('div.stapel', z.handlungsbedarf.flatMap((x) => x.empfehlungen.map((e) => h('div.todo', { 'data-stufe': e.stufe },
        h('button.beute-knopf', { type: 'button', 'aria-label': trf`Stockkarte ${volkBezeichnung(hole('voelker', x.volkId))}`, onclick: () => gehe(`/volk/${x.volkId}`) }, beuteKachel(hole('voelker', x.volkId), 'klein')),
        h('span.todo-titel', trf`${volkBezeichnung(hole('voelker', x.volkId))} – ${e.titel}`),
        h('span.todo-text', e.text)))))) : null,
    h('section.abschnitt', h('div.abschnitt-kopf', h('h2.abschnitt-titel', z.erinnerungen.length ? trf`Angelegte Erinnerungen · ${z.erinnerungen.length}` : 'Angelegte Erinnerungen')),
      z.erinnerungen.length ? h('div.liste-gruppiert', z.erinnerungen.map((a) => h('div.rundgang-erinnerung',
        icon('aufgaben', 20),
        h('span.wachsen', h('strong', a.titel), h('span.leise.teile', a.faellig ? h('span', relativesDatum(a.faellig, t)) : h('span', 'ohne Termin'),
          a.volkId && hole('voelker', a.volkId) ? h('span', volkBezeichnung(hole('voelker', a.volkId))) : null)))))
        : h('p.leise.ohne-rand', 'In diesem Rundgang wurden keine Erinnerungen angelegt.')),
    h('div.knopfreihe.knopfreihe-voll.rundgang-ende-knoepfe',
      nachholen !== null ? knopf(z.uebersprungen ? 'Übersprungene jetzt durchsehen' : 'Restliche Völker durchsehen', () => {
        sichern({ ...rg, beendet: false, index: nachholen });
        gehe(route(rg.standId, nachholen), { ersetzen: true });
      }, { icon: 'durchsicht' }) : null,
      knopf('Fertig', fertig, { art: 'btn-primaer', icon: 'haken' })));
  return { titel: trf`Rundgang ${stand.name}`, zurueck: rg.herkunft || '/staende', inhalt };
}

function standwahl() {
  const liste = staendeMitVoelkern();
  return {
    titel: 'Rundgang',
    zurueck: '/heute',
    inhalt: liste.length ? h('div.stapel',
      h('p.leise.ohne-rand', 'Welchen Stand möchtest du durchgehen? Die Völker kommen nacheinander, nach dem Speichern geht es direkt zum nächsten.'),
      liste.map(({ stand, anzahl }) => h('div.karte.stapel',
        h('div.zeile-fest', h('span.menue-icon', icon('stand', 22)), h('div.wachsen', h('strong', stand.name), h('div.leise.klein', trf`${anzahl} ${anzahl === 1 ? 'aktives Volk' : 'aktive Völker'}`))),
        rundgangKnoepfe(stand))))
      : leer('Kein Stand mit Völkern', 'Für einen Rundgang braucht ein Stand mindestens ein aktives Volk.', knopf('Zu den Ständen', () => gehe('/staende'))),
  };
}

// ---------------------------------------------------------------------------
// Aufstellungsreihenfolge eines Standes (Stände-Seite): Kacheln mit „nach oben“/„nach unten“, kein Ziehen
// ---------------------------------------------------------------------------

export async function reihenfolgeDialog(stand) {
  const voelker = alle('voelker');
  const start = rundgangReihenfolge(voelker, stand);
  let ids = start.slice();
  const liste = h('ol.reihenfolge-liste', { 'aria-label': trf`Aufstellung am Stand ${stand.name}` });
  const ansage = h('p.nur-sr', { 'aria-live': 'polite' });
  const zeichnen = (fokus = null) => {
    liste.replaceChildren(...ids.map((id, i) => {
      const v = hole('voelker', id);
      const pfeil = (richtung, text) => h('button.btn.btn-leise.reihenfolge-knopf', {
        type: 'button', 'data-id': id, 'data-richtung': richtung, disabled: richtung === 'hoch' ? i === 0 : i === ids.length - 1,
        'aria-label': trf`Volk ${v.nummer} ${text}`, onclick: () => schieben(id, richtung),
      }, icon(richtung, 22));
      return h('li.reihenfolge-zeile', beuteKachel(v, 'klein'), h('span.wachsen', volkBezeichnung(v)), pfeil('hoch', 'nach oben'), pfeil('runter', 'nach unten'));
    }));
    if (fokus) {
      const knoepfe = [...liste.querySelectorAll(`[data-id="${fokus.id}"]`)];
      (knoepfe.find((b) => b.dataset.richtung === fokus.richtung && !b.disabled) || knoepfe.find((b) => !b.disabled))?.focus();
    }
  };
  let zurueckgesetzt = false;
  const schieben = (id, richtung) => {
    zurueckgesetzt = false;
    ids = reihenfolgeVerschieben(ids, id, richtung === 'hoch' ? -1 : 1);
    zeichnen({ id, richtung });
    ansage.textContent = tr(trf`Volk ${hole('voelker', id).nummer} jetzt an Stelle ${ids.indexOf(id) + 1} von ${ids.length}`);
  };
  zeichnen();
  const nachNummer = h('button.text-link', { type: 'button', onclick: () => {
    ids = rundgangReihenfolge(voelker, { id: stand.id });
    zurueckgesetzt = true;
    zeichnen();
    ansage.textContent = tr('Nach Nummer sortiert');
  } }, 'Nach Nummer');
  const r = await dialog({
    titel: trf`Reihenfolge · ${stand.name}`,
    inhalt: h('div.stapel',
      h('p.dialog-text', 'So stehen die Völker am Stand. In dieser Reihenfolge führt der Standrundgang von Volk zu Volk.'),
      liste, ansage, h('div', nachNummer)),
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Speichern', primaer: true, wert: 'ok' }],
  });
  // Nichts verschoben: nichts speichern (auch keine Meldung)
  if (r !== 'ok' || (ids.length === start.length && ids.every((id, i) => id === start[i]))) return false;
  const vorher = hole('staende', stand.id) || stand;
  const alt = Array.isArray(vorher.reihenfolge) ? vorher.reihenfolge : [];
  const neu = reihenfolgeWert(ids, alle('voelker'), vorher, { nachNummer: zurueckgesetzt });
  if (neu.length === alt.length && neu.every((id, i) => id === alt[i])) return false;
  try {
    await speichere('staende', { ...vorher, reihenfolge: neu });
  } catch (err) {
    console.error(err);
    toast('Nicht gespeichert – bitte erneut versuchen');
    vibrieren('lang');
    return false;
  }
  vibrieren('doppelt');
  toast('Reihenfolge gespeichert', {
    aktion: 'Rückgängig', dauer: 8000, nurHier: true,
    beiAktion: async () => {
      const jetzt = hole('staende', stand.id);
      if (jetzt) await speichere('staende', { ...jetzt, reihenfolge: alt });
      neuZeichnen();
    },
  });
  neuZeichnen();
  return true;
}
