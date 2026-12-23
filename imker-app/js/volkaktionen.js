// Aktionen an einem Volk (Stockkarte) und zurückgestellte Empfehlungen.
// VOLK_AKTIONEN ist der Erweiterungspunkt: weitere Aktionen (Ableger, Wanderung, Völkerverlust …)
// hängen je ein Objekt { id, titel, icon, sichtbar(v), ausfuehren(v) } an. Seltene Aktionen (selten: true) stehen
// gesammelt hinter „Weitere Aktionen …“, damit die Stockkarte die tägliche Erfassung zuerst zeigt; gefahr: true setzt
// eine Aktion dort als Nebenaktion ab (rot, links unten).

import { h, svg, icon, toast, dialog, feld, feldId, eingabe, auswahl, segmente, jaNeinFeld, jaNeinZeile, zaehler, chips, dialogPrimaerText } from './ui.js';
import { hole, alle, speichere, loesche, rohdaten, wiederherstellen } from './db.js';
import { addTage, formatDatum, formatZahl, koeniginFarbe, durchschnittBewertung, RASSEN, KOENIGIN_HERKUNFT, BEWERTUNGEN, VOLK_STATUS, ABGANG_STATUS, ABGANG_URSACHEN, ABGANG_BEFUNDE, volkBezeichnung, faulbrutVerdacht, eintraegeVon, vereinigenGesperrt, vereinigungsZiele, VEREINIGEN_GESPERRT } from './logik.js';
import { heute, neuZeichnen, aktiveVoelker, faulbrutWarnung } from './kern.js';
import { vibrieren } from './haptik.js';
import { wanderungDialog } from './wanderung.js';
import { ablegerDialog } from './ableger.js';
import { tr, trf } from './i18n.js';

// ---------------------------------------------------------------------------
// Reine Logik (getestet in tests/volkaktionen.test.mjs)
// ---------------------------------------------------------------------------

export function empfehlungSchluessel(e) {
  return `${e.id}|${e.volkId}`;
}

// Wert je Schlüssel: { bis: 'JJJJ-MM-TT', stufe } (ausgeblendet bis vor diesem Tag) oder { aufgabe: id, stufe }
// (bis die Aufgabe erledigt ist); ältere Datensätze: nur 'JJJJ-MM-TT'. Ist die Empfehlung inzwischen schwerer
// als beim Zurückstellen (gelb → rot, Hinweis → dringend), erscheint sie wieder.
const RANG = { dringend: 0, warnung: 1, hinweis: 2 };
const rang = (s) => RANG[s] ?? RANG.hinweis;

// Dringende Alarme werden nie ausgeblendet – auch nicht durch „Als Aufgabe merken“.
export function rueckstellungAktiv(wert, t, aufgabeOffen = () => false, stufe = null) {
  const w = typeof wert === 'string' ? { bis: wert } : wert;
  if (!w || typeof w !== 'object' || stufe === 'dringend') return false;
  if (stufe && rang(stufe) < rang(w.stufe)) return false;
  if (typeof w.bis === 'string') return w.bis > t;
  if (w.aufgabe) return Boolean(aufgabeOffen(w.aufgabe));
  return false;
}

export function zurueckgestellteFiltern(liste, rueckstellungen, t, aufgabeOffen) {
  const r = rueckstellungen || {};
  return liste.filter((e) => !rueckstellungAktiv(r[empfehlungSchluessel(e)], t, aufgabeOffen, e.stufe || 'hinweis'));
}

// Entfernt abgelaufene Rückstellungen, damit der Datensatz nicht endlos wächst
export function rueckstellungenBereinigen(rueckstellungen, t, aufgabeOffen) {
  return Object.fromEntries(Object.entries(rueckstellungen || {}).filter(([, w]) => rueckstellungAktiv(w, t, aufgabeOffen)));
}

// Eine Aufgabe betrifft nur noch behaltenVolkIds: Rückstellungen der übrigen Völker an dieser Aufgabe lösen
export function rueckstellungenAufgabeKuerzen(rueckstellungen, aufgabeId, behaltenVolkIds = []) {
  return Object.fromEntries(Object.entries(rueckstellungen || {}).filter(([k, w]) =>
    !(w && typeof w === 'object' && w.aufgabe === aufgabeId) || behaltenVolkIds.includes(k.slice(k.lastIndexOf('|') + 1))));
}

// Jede Rückstellung ist ein eigener Datensatz in einstellungen (id „zurueckgestellt|<Empfehlung>|<Volk>“,
// Felder bis/aufgabe/stufe): Der Abgleich führt so Rückstellungen mehrerer Geräte zusammen, statt dass ein
// Gerät die Liste des anderen überschreibt. Aufheben = Löschen (Grabstein). Altbestand: ein Datensatz
// „zurueckgestellt“ mit liste; seine Einträge gelten, solange kein neuerer Einzel-Datensatz denselben Schlüssel hat.
export const RUECK_ID = 'zurueckgestellt';
export const RUECK_PRAEFIX = `${RUECK_ID}|`;

export function rueckstellungId(schluessel) {
  return RUECK_PRAEFIX + schluessel;
}

export function rueckstellungenAusDatensaetzen(datensaetze) {
  const alt = (datensaetze || []).find((r) => r && r.id === RUECK_ID && !r.geloescht);
  const liste = {};
  const stand = {};
  if (alt && alt.liste && typeof alt.liste === 'object') {
    for (const [k, w] of Object.entries(alt.liste)) { liste[k] = w; stand[k] = alt.geaendert || 0; }
  }
  for (const r of datensaetze || []) {
    if (!r || typeof r.id !== 'string' || !r.id.startsWith(RUECK_PRAEFIX)) continue;
    const k = r.id.slice(RUECK_PRAEFIX.length);
    if (k in stand && stand[k] > (r.geaendert || 0)) continue;
    stand[k] = r.geaendert || 0;
    if (r.geloescht) delete liste[k];
    else liste[k] = typeof r.bis === 'string' ? { bis: r.bis, stufe: r.stufe || null } : { aufgabe: r.aufgabe || null, stufe: r.stufe || null };
  }
  return liste;
}

// Sammelaufgabe ohne das Volk volkId (oder eine Liste von Völkern): undefined = unverändert, null = löschen
// (kein Volk mehr übrig), sonst die geänderte Aufgabe (bleibt nur ein Volk, wird sie zu dessen Aufgabe)
export function aufgabeOhneVolk(a, volkId) {
  const weg = Array.isArray(volkId) ? volkId : [volkId];
  if (!a || !Array.isArray(a.volkIds) || !a.volkIds.some((id) => weg.includes(id))) return undefined;
  const rest = a.volkIds.filter((id) => !weg.includes(id));
  if (!rest.length) return a.volkId && !weg.includes(a.volkId) ? { ...a, volkIds: null } : null;
  return rest.length === 1 && !a.volkId ? { ...a, volkId: rest[0], volkIds: null } : { ...a, volkIds: rest };
}

export const WECHSEL_GRUENDE = {
  umgeweiselt: 'still umgeweiselt',
  ausgetauscht: 'ausgetauscht / zugesetzt',
  nachschaffung: 'Nachschaffung',
  schwarm: 'nach Schwarm',
  verloren: 'verloren',
};
const GRUND_HERKUNFT = { umgeweiselt: 'Stille Umweiselung', nachschaffung: 'Nachschaffung' };

const hatAngaben = (k) => Boolean(k) && ['jahr', 'rasse', 'herkunft', 'linie', 'gezeichnet', 'beschnitten'].some((f) => k[f] !== undefined && k[f] !== null && k[f] !== '');

function koeniginKurz(k) {
  const f = koeniginFarbe(k && k.jahr);
  return k && k.jahr ? trf`${k.jahr}${f ? trf` (${f.name})` : ''}` : 'unbekannt';
}

// Beginn der aktuellen Königin: ihr „von“, sonst das Ende der zuletzt archivierten
export function koeniginBeginn(volk) {
  const archiv = Array.isArray(volk.koeniginnen) ? volk.koeniginnen : [];
  return (volk.koenigin && volk.koenigin.von) || (archiv.length && archiv[archiv.length - 1].bis) || null;
}

// Archiviert die bisherige Königin in volk.koeniginnen[] und setzt die neue ab dem Wechseldatum.
// Liefert das geänderte Volk und den Text der Notiz für die Stockkarte.
// Ein Datum vor dem Beginn der aktuellen Königin würde die Zeiträume verdrehen: RangeError.
export function koeniginWechselAnwenden(volk, { datum, grund, neu = {} }) {
  const beginn = koeniginBeginn(volk);
  if (beginn && datum < beginn) throw new RangeError(trf`Datum ${datum} liegt vor dem letzten Wechsel am ${beginn}`);
  const alt = volk.koenigin || {};
  const archiv = Array.isArray(volk.koeniginnen) ? volk.koeniginnen.slice() : [];
  // Nach einem Verlust ohne neue Königin gibt es nichts zu archivieren (sonst eine leere „Königin unbekannt“)
  const nachVerlust = !hatAngaben(alt) && archiv.length > 0 && archiv[archiv.length - 1].grund === 'verloren';
  if (!nachVerlust && (hatAngaben(alt) || alt.von)) archiv.push({ ...alt, ...(beginn && !alt.von ? { von: beginn } : {}), bis: datum, grund: grund || null });
  const sauber = Object.fromEntries(Object.entries(neu).filter(([, w]) => w !== undefined && w !== null && w !== ''));
  const koenigin = { ...sauber, von: datum };
  const vorher = hatAngaben(alt) ? koeniginKurz(alt) : null;
  // Nur der Verlust erfasst: keine „neue Königin“ in der Notiz
  if (grund === 'verloren' && !hatAngaben(sauber)) {
    return { volk: { ...volk, koenigin, koeniginnen: archiv }, notiz: trf`Königin ${vorher ? trf`${vorher} ` : ''}verloren, noch keine neue Königin` };
  }
  const teile = [trf`neue Königin ${koeniginKurz(koenigin)}`, sauber.rasse, sauber.herkunft, sauber.linie,
    sauber.gezeichnet === true ? 'gezeichnet' : sauber.gezeichnet === false ? 'nicht gezeichnet' : null,
    sauber.beschnitten ? 'Flügel beschnitten' : null].filter(Boolean);
  const notiz = trf`Königinwechsel${grund && WECHSEL_GRUENDE[grund] ? trf` (${WECHSEL_GRUENDE[grund]})` : ''}: ${teile.map((x) => tr(x)).join(', ')}${vorher ? trf`; vorher ${vorher}` : ''}`;
  return { volk: { ...volk, koenigin, koeniginnen: archiv }, notiz };
}

// Aufgabe gehört zum Volk: eigenes Volk oder Teil einer Sammelaufgabe (volkIds)
export function aufgabeBetrifftVolk(a, volkId) {
  return Boolean(a) && (a.volkId === volkId || (Array.isArray(a.volkIds) && a.volkIds.includes(volkId)));
}

// Frühester möglicher Beginn einer Königin ohne „von“: 1. Januar ihres Schlupfjahres oder die Gründung des
// Volkes, je nachdem, was später liegt. vonJahr: Die Grenze stammt aus dem Schlupfjahr (nur das Jahr anzeigen).
export function koeniginUntergrenze(k, volk, bis = null) {
  const kandidaten = [];
  if (k && Number.isInteger(Number(k.jahr)) && k.jahr) kandidaten.push({ von: `${Number(k.jahr)}-01-01`, vonJahr: true });
  if (volk && /^\d{4}-\d{2}-\d{2}$/.test(volk.gegruendet || '')) kandidaten.push({ von: volk.gegruendet, vonJahr: false });
  const passend = kandidaten.filter((x) => !bis || x.von < bis).sort((a, b) => (a.von < b.von ? 1 : -1));
  return passend[0] || null;
}

// Abfolge der Königinnen, neueste zuerst, mit den Bewertungsdurchschnitten der Durchsichten in ihrem Zeitraum
// (von einschließlich, bis ausschließlich – der Wechseltag zählt zur neuen Königin).
// Fehlt ein „von“ (erste erfasste Königin), begrenzt koeniginUntergrenze den Zeitraum (vonGeschaetzt).
export function koeniginnenChronik(volk, eintraegeVolk = []) {
  const archiv = Array.isArray(volk.koeniginnen) ? volk.koeniginnen : [];
  const liste = [...archiv.map((k) => ({ koenigin: k, von: k.von || null, bis: k.bis || null, aktuell: false })),
    { koenigin: volk.koenigin || {}, von: (volk.koenigin && volk.koenigin.von) || (archiv.length ? archiv[archiv.length - 1].bis : null), bis: null, aktuell: true }]
    .map((z) => {
      if (z.von) return z;
      const g = koeniginUntergrenze(z.koenigin, volk, z.bis);
      return g ? { ...z, von: g.von, vonGeschaetzt: true, vonJahr: g.vonJahr } : z;
    });
  return liste.reverse().map((z) => {
    const ev = eintraegeVolk.filter((e) => e.datum && (!z.von || e.datum >= z.von) && (!z.bis || e.datum < z.bis));
    const bewertung = Object.fromEntries(Object.keys(BEWERTUNGEN).map((f) => [f, durchschnittBewertung(ev, f)]));
    return { ...z, bewertung };
  });
}

// ---------------------------------------------------------------------------
// Zurückstellen von Empfehlungen („Später“, „Als Aufgabe merken“) – synchronisiert über einstellungen
// ---------------------------------------------------------------------------

function aufgabeOffen(id) {
  const a = hole('aufgaben', id);
  return Boolean(a && !a.erledigt);
}

export function rueckstellungen() {
  return rueckstellungenAusDatensaetzen(rohdaten('einstellungen'));
}

export function sichtbareEmpfehlungen(liste, t = heute()) {
  return zurueckgestellteFiltern(liste, rueckstellungen(), t, aufgabeOffen);
}

// Offene Aufgabe, als die diese Empfehlung(sgruppe) schon gemerkt ist (dringende Alarme bleiben dabei sichtbar)
export function gemerkteAufgabe(gruppe) {
  const r = rueckstellungen();
  const ids = new Set(gruppe.map((e) => { const w = r[empfehlungSchluessel(e)]; return w && typeof w === 'object' ? w.aufgabe : null; }));
  if (ids.size !== 1) return null;
  const [id] = ids;
  const a = id ? hole('aufgaben', id) : null;
  return a && !a.erledigt ? a : null;
}

// Nach dem Bearbeiten einer Aufgabe: Rückstellungen der Völker lösen, die sie nicht mehr betrifft
export async function aufgabeVoelkerGeaendert(a) {
  const alt = rueckstellungen();
  const behalten = [a.volkId, ...(Array.isArray(a.volkIds) ? a.volkIds : [])].filter(Boolean);
  const neu = rueckstellungenAufgabeKuerzen(alt, a.id, behalten);
  const weg = Object.keys(alt).filter((k) => !(k in neu));
  if (weg.length) await rueckstellungenSetzen(Object.fromEntries(weg.map((k) => [k, null])));
}

// Volk wird gelöscht oder entfernt: aus Sammelaufgaben streichen. Liefert die alten Fassungen fürs Rückgängig.
export async function volkAusSammelaufgaben(volkId, aufgaben) {
  const vorher = [];
  for (const a of aufgaben) {
    const neu = aufgabeOhneVolk(a, volkId);
    if (neu === undefined) continue;
    vorher.push(a);
    if (neu === null) await loesche('aufgaben', a.id);
    else await speichere('aufgaben', neu);
  }
  return vorher;
}

// eintraege: { schluessel: wert | null }. null hebt die Rückstellung auf.
// Abgelaufene Rückstellungen bleiben stehen (sie wirken nicht mehr): Ein Löschen könnte eine neuere
// Rückstellung desselben Schlüssels von einem anderen Gerät beim Abgleich überstimmen.
export async function rueckstellungenSetzen(eintraege) {
  await altbestandUebertragen();
  for (const [k, w] of Object.entries(eintraege)) {
    const id = rueckstellungId(k);
    if (w === null || w === undefined) { if (hole('einstellungen', id)) await loesche('einstellungen', id); continue; }
    const wert = typeof w === 'string' ? { bis: w } : w;
    await speichere('einstellungen', { id, ...(typeof wert.bis === 'string' ? { bis: wert.bis } : { aufgabe: wert.aufgabe }), stufe: wert.stufe || null });
  }
}

// Ein-Datensatz-Format (bis Welle 2): noch wirksame Einträge als Einzel-Datensätze übernehmen, dann löschen
async function altbestandUebertragen() {
  const alt = hole('einstellungen', RUECK_ID);
  if (!alt) return;
  const aktiv = rueckstellungenBereinigen(rueckstellungen(), heute(), aufgabeOffen);
  for (const [k, w] of Object.entries(alt.liste || {})) {
    if (!(k in aktiv) || hole('einstellungen', rueckstellungId(k))) continue;
    const wert = typeof w === 'string' ? { bis: w } : w;
    await speichere('einstellungen', { id: rueckstellungId(k), ...(typeof wert.bis === 'string' ? { bis: wert.bis } : { aufgabe: wert.aufgabe }), stufe: wert.stufe || null });
  }
  await loesche('einstellungen', RUECK_ID);
}

export async function empfehlungSpaeter(gruppe, tage = 3) {
  const bis = addTage(heute(), tage);
  const alt = rueckstellungen();
  const schluessel = gruppe.map(empfehlungSchluessel);
  await rueckstellungenSetzen(Object.fromEntries(gruppe.map((e) => [empfehlungSchluessel(e), { bis, stufe: e.stufe || 'hinweis' }])));
  vibrieren('kurz');
  toast(trf`Ausgeblendet, wieder ab ${formatDatum(bis, { jahr: false, wochentag: true })}`, {
    aktion: 'Rückgängig',
    nurHier: true,
    beiAktion: () => rueckstellungenSetzen(Object.fromEntries(schluessel.map((k) => [k, alt[k] ?? null]))).then(neuZeichnen),
  });
  neuZeichnen();
}

export async function empfehlungAlsAufgabe(gruppe, volkText = (id) => id) {
  const e = gruppe[0];
  const titel = gruppe.length > 1 ? trf`${e.titel}: ${gruppe.map((x) => volkText(x.volkId)).map((x) => tr(x)).join(', ')}` : e.titel;
  // An Beispielvölkern: als Beispiel markieren, damit „Beispieldaten entfernen“ sie mitnimmt
  const beispiel = gruppe.every((x) => { const v = hole('voelker', x.volkId); return Boolean(v && v.beispiel); });
  const a = await speichere('aufgaben', {
    titel, faellig: heute(), volkId: gruppe.length === 1 ? e.volkId : null, erledigt: false, ...(beispiel ? { beispiel: true } : {}),
    // Sammelaufgabe: erscheint auf der Stockkarte jedes betroffenen Volkes
    ...(gruppe.length > 1 ? { volkIds: gruppe.map((x) => x.volkId) } : {}),
    notiz: gruppe.every((x) => x.text === e.text) ? e.text : '',
  });
  const schluessel = gruppe.map(empfehlungSchluessel);
  await rueckstellungenSetzen(Object.fromEntries(gruppe.map((x) => [empfehlungSchluessel(x), { aufgabe: a.id, stufe: x.stufe || 'hinweis' }])));
  vibrieren('doppelt');
  toast(gruppe.some((x) => x.stufe === 'dringend') ? 'Aufgabe angelegt – fällig heute. Der Alarm bleibt sichtbar.' : 'Aufgabe angelegt – fällig heute', {
    aktion: 'Rückgängig',
    nurHier: true,
    beiAktion: async () => {
      await loesche('aufgaben', a.id);
      await rueckstellungenSetzen(Object.fromEntries(schluessel.map((k) => [k, null])));
      neuZeichnen();
    },
  });
  neuZeichnen();
}

// ---------------------------------------------------------------------------
// Aktionsreihe der Stockkarte
// ---------------------------------------------------------------------------

const aktiv = (v) => !v.status || v.status === 'aktiv';

// Eigene Symbole der Aktionen (24er Raster wie ui.js)
const SYMBOLE = {
  krone: 'M4 18h16M5 18L3.5 8l5 4L12 5l3.5 7 5-4L19 18',
  // Beute mit Kreuz: Volk aufgelöst / eingegangen
  abgang: 'M4 9h16v11H4zM6 9l1.5-4h9L18 9M9.5 12.5l5 5M14.5 12.5l-5 5',
};

export function aktionSymbol(name, groesse = 20) {
  if (!SYMBOLE[name]) return icon(name, groesse);
  return svg('svg', { viewBox: '0 0 24 24', width: groesse, height: groesse, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ic' },
    svg('path', { d: SYMBOLE[name] }));
}

export const VOLK_AKTIONEN = [
  { id: 'koenigin', titel: 'Königin wechseln', icon: 'krone', sichtbar: (v) => aktiv(v), ausfuehren: (v) => koeniginWechseln(v) },
  { id: 'ableger', titel: 'Ableger bilden', icon: 'voelker', selten: true, sichtbar: (v) => aktiv(v), ausfuehren: (v) => ablegerDialog(v) },
  { id: 'wandern', titel: 'Umstellen / Wandern', icon: 'stand', selten: true, sichtbar: (v) => aktiv(v), ausfuehren: (v) => wanderungDialog({ volkIds: [v.id] }) },
  { id: 'aufloesen', titel: 'Volk auflösen\u00a0…', icon: 'abgang', selten: true, gefahr: true, sichtbar: (v) => aktiv(v), ausfuehren: (v) => volkAufloesen(v) },
];

// Sichtbare Aktionen eines Volkes: direkt als Knopf oder gesammelt hinter „Weitere Aktionen …“.
// Eine einzelne seltene Aktion braucht kein eigenes Auswahlfenster.
export function volkAktionenAufteilen(v, liste = VOLK_AKTIONEN) {
  const sichtbar = liste.filter((a) => !a.sichtbar || a.sichtbar(v));
  const weitere = sichtbar.filter((a) => a.selten);
  if (weitere.length < 2) return { direkt: sichtbar, weitere: [] };
  return { direkt: sichtbar.filter((a) => !a.selten), weitere };
}

export async function weitereAktionen(v, weitere = volkAktionenAufteilen(v).weitere) {
  const id = await dialog({
    titel: trf`Weitere Aktionen · Volk ${v.nummer}`,
    knoepfe: [
      ...weitere.filter((a) => !a.gefahr).map((a) => ({ text: a.titel, wert: a.id, icon: a.icon })),
      { text: 'Abbrechen', wert: null },
      ...weitere.filter((a) => a.gefahr).map((a) => ({ text: a.titel, wert: a.id, neben: true })),
    ],
  });
  const a = id && weitere.find((x) => x.id === id);
  if (a) a.ausfuehren(v);
}

export function volkAktionenKnoepfe(v) {
  const { direkt, weitere } = volkAktionenAufteilen(v);
  if (!direkt.length && !weitere.length) return null;
  return h('div.knopfreihe.volk-aktionen.nicht-drucken',
    direkt.map((a) => h('button.btn', { type: 'button', 'data-aktion': a.id, onclick: () => a.ausfuehren(v) },
      aktionSymbol(a.icon), h('span', a.titel))),
    weitere.length ? h('button.btn', { type: 'button', 'data-aktion': 'weitere', 'aria-haspopup': 'dialog', onclick: () => weitereAktionen(v, weitere) },
      icon('mehr', 20), h('span', 'Weitere Aktionen\u00a0…')) : null);
}

export function volkAktion(id) {
  return VOLK_AKTIONEN.find((a) => a.id === id) || null;
}

// ---------------------------------------------------------------------------
// Königin wechseln
// ---------------------------------------------------------------------------

export async function koeniginWechseln(v) {
  const t = heute();
  const beginn = koeniginBeginn(hole('voelker', v.id) || v);
  const datum = eingabe('kwDatum', beginn && beginn > t ? beginn : t, { type: 'date', min: beginn || null, max: addTage(t, 1), required: true });
  // Bei „verloren“ ist oft noch keine neue Königin da: Schlupfjahr nicht vorschlagen, Angaben optional
  const jahrVorschlag = () => (/^\d{4}/.test(datum.value) ? Number(datum.value.slice(0, 4)) : Number(t.slice(0, 4)));
  let herkunftAuto = '';
  const grund = segmente('kwGrund', Object.entries(WECHSEL_GRUENDE), null, { art: 'segmente-umbruch', onchange: (g) => {
    // Vorschlag aus dem Grund ersetzen, solange die Herkunft nicht von Hand gewählt wurde
    if (herkunft.value === herkunftAuto) { herkunftAuto = GRUND_HERKUNFT[g] || ''; herkunft.value = herkunftAuto; }
    neuHinweis.hidden = g !== 'verloren';
    if (!jahrVonHand) jahr.setze(g === 'verloren' ? null : jahrVorschlag());
    farbeZeichnen();
  } });
  let jahrVonHand = false;
  const jahr = zaehler('kwJahr', Number(t.slice(0, 4)), { min: 2000, max: Number(t.slice(0, 4)) + 1 });
  const farbe = h('span.koenigin');
  const gez = jaNeinFeld('kwGezeichnet', null);
  const farbeZeichnen = () => {
    const f = koeniginFarbe(jahr.wert);
    farbe.replaceChildren(...(f ? [h('span.koenigin-punkt', { style: { background: f.hex } }), trf`Zeichenfarbe ${f.name}`] : [grund.wert === 'verloren' ? 'Schlupfjahr offen' : 'Jahr eingeben']));
  };
  jahr.addEventListener('input', () => { jahrVonHand = true; farbeZeichnen(); });
  // Schlupfjahr folgt dem Datum, bis es von Hand geändert wurde
  datum.addEventListener('change', () => { if (!jahrVonHand && grund.wert !== 'verloren' && /^\d{4}/.test(datum.value)) { jahr.setze(jahrVorschlag()); farbeZeichnen(); } });
  farbeZeichnen();
  const herkunft = auswahl('kwHerkunft', KOENIGIN_HERKUNFT, null);
  const rasse = auswahl('kwRasse', RASSEN, null);
  const linie = eingabe('kwLinie', '', { placeholder: 'z. B. Zuchtlinie, Belegstelle' });
  const clip = jaNeinFeld('kwBeschnitten', null);
  const fehlerText = h('p.wachsen');
  const fehler = h('div.hinweis.hinweis-gefahr', { role: 'alert', hidden: true }, icon('warnung', 20), fehlerText);
  const alt = v.koenigin || {};
  const neuHinweis = h('p.dialog-text', { hidden: true }, 'Angaben zur neuen Königin nur, wenn schon eine da ist – sonst leer lassen.');
  const inhalt = h('div.stapel',
    fehler,
    alt.jahr ? h('p.dialog-text', trf`Bisher: Königin ${koeniginKurz(alt)}${alt.rasse ? trf`, ${alt.rasse}` : ''}. Sie wird in die Königinnen-Chronik übernommen.`) : null,
    feld('Datum des Wechsels', datum),
    feld('Grund', grund),
    neuHinweis,
    feld('Schlupfjahr der neuen Königin', jahr),
    farbe,
    h('div.feld-paar', feld('Herkunft', herkunft), feld('Rasse', rasse)),
    feld('Linie / Abstammung', linie),
    jaNeinZeile('Gezeichnet', gez),
    jaNeinZeile('Flügel beschnitten', clip));
  for (;;) {
    const r = await dialog({ titel: trf`Königin wechseln · Volk ${v.nummer}`, inhalt, knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Speichern', primaer: true, wert: 'speichern' }] });
    if (r !== 'speichern') return null;
    const j = jahr.wert;
    const maxJahr = Number((datum.value || t).slice(0, 4)) + 1;
    const seit = koeniginBeginn(hole('voelker', v.id) || v);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum.value) || datum.value > addTage(t, 1)) fehlerText.textContent = tr('Bitte ein gültiges Datum wählen.');
    else if (seit && datum.value < seit) fehlerText.textContent = tr(trf`Das Datum liegt vor dem letzten Wechsel am ${formatDatum(seit, { jahr: true })}. Bitte ein späteres Datum wählen.`);
    else if (j !== null && !(Number.isInteger(j) && j >= 2000 && j <= maxJahr)) fehlerText.textContent = tr(trf`Schlupfjahr bitte zwischen 2000 und ${maxJahr} angeben, z. B. ${maxJahr - 1}.`);
    else break;
    fehler.hidden = false;
    vibrieren('lang');
  }
  const aktuell = hole('voelker', v.id) || v;
  const { volk, notiz } = koeniginWechselAnwenden(aktuell, {
    datum: datum.value,
    grund: grund.wert,
    neu: { jahr: jahr.wert, rasse: rasse.value, herkunft: herkunft.value, linie: linie.value.trim(), gezeichnet: gez.wert, beschnitten: clip.wert },
  });
  const vorher = { ...aktuell };
  try {
    await speichere('voelker', volk);
    const n = await speichere('eintraege', { typ: 'notiz', volkId: v.id, datum: datum.value, text: notiz });
    vibrieren('doppelt');
    toast(volk.koeniginnen.length && grund.wert === 'verloren' && !hatAngaben(volk.koenigin) ? 'Verlust der Königin gespeichert' : 'Königinwechsel gespeichert', {
      aktion: 'Rückgängig',
      dauer: 8000,
      nurHier: true,
      beiAktion: async () => {
        await speichere('voelker', vorher);
        await loesche('eintraege', n.id);
        neuZeichnen();
      },
    });
  } catch (err) {
    console.error(err);
    toast('Nicht gespeichert – bitte erneut versuchen');
    vibrieren('lang');
    return null;
  }
  neuZeichnen();
  // Die Stockkarte ist neu gezeichnet: Fokus zurück auf den Knopf statt auf body
  const ziel = document.querySelector('#inhalt [data-aktion="koenigin"]') || document.querySelector('#inhalt h1');
  if (ziel) { if (!ziel.matches('button')) ziel.setAttribute('tabindex', '-1'); ziel.focus(); }
  return volk;
}

// Abschnitt „Königinnen“ der Stockkarte: nur, wenn es eine Historie gibt
export function koeniginnenListe(v, eintraegeVolk) {
  if (!Array.isArray(v.koeniginnen) || !v.koeniginnen.length) return null;
  const datum = (iso) => formatDatum(iso, { jahr: true });
  const verloren = v.koeniginnen[v.koeniginnen.length - 1].grund === 'verloren';
  return h('div.liste-gruppiert.koeniginnen', koeniginnenChronik(v, eintraegeVolk).map((z) => {
    const k = z.koenigin || {};
    const f = koeniginFarbe(k.jahr);
    const von = z.von ? (z.vonJahr ? String(k.jahr) : datum(z.von)) : null;
    const zeitraum = z.aktuell ? (von ? trf`seit ${von}` : 'aktuell') : trf`${von ? trf`${von} – ` : 'bis '}${datum(z.bis)}`;
    const bew = Object.entries(z.bewertung).filter(([, w]) => w);
    return h('div.koenigin-zeile', { 'data-aktuell': String(z.aktuell) },
      // Ohne Zeichenfarbe (keine oder unbekannte Königin): gestrichelter Ring, nicht mit Weiß zu verwechseln
      h('span.koenigin-punkt', { style: { background: f ? f.hex : null }, 'data-leer': f ? null : 'true', title: f ? trf`Zeichenfarbe ${f.name}` : null }),
      h('span.koenigin-zeile-titel', z.aktuell && !hatAngaben(k) && verloren ? 'Noch keine neue Königin' : trf`Königin ${k.jahr || 'unbekannt'}${f ? trf` · ${f.name}` : ''}${z.aktuell ? ' · aktuell' : ''}`),
      h('span.koenigin-zeile-text.teile', [zeitraum, z.koenigin.grund ? WECHSEL_GRUENDE[z.koenigin.grund] || z.koenigin.grund : null, k.rasse, k.herkunft]
        .filter(Boolean).map((x) => h('span', x))),
      h('span.koenigin-zeile-text', bew.length ? trf`Ø ${bew.map(([feldName, w]) => trf`${BEWERTUNGEN[feldName].titel} ${formatZahl(w)}`).map((x) => tr(x)).join(' · ')}` : 'noch keine Beurteilung'));
  }));
}

// ---------------------------------------------------------------------------
// Volk auflösen (Völkerverlust) und wieder aktivieren
// ---------------------------------------------------------------------------

// Offene Aufgaben eines abgegangenen Volkes: eigene werden erledigt, aus Sammelaufgaben fällt das Volk heraus
// (bleibt keins übrig, ist auch die Sammelaufgabe erledigt). Liefert die geänderten Aufgaben.
export function aufgabenNachAbgang(aufgaben, volkId, datum) {
  const liste = [];
  for (const a of aufgaben) {
    if (!a || a.erledigt || a.geloescht || !aufgabeBetrifftVolk(a, volkId)) continue;
    const ohne = a.volkId === volkId ? undefined : aufgabeOhneVolk(a, volkId);
    liste.push(ohne ? ohne : { ...a, erledigt: true, erledigtAm: datum });
  }
  return liste;
}

// Ursache passt zu eingegangen, aufgelöst und vereinigt; die Befunde nur zu eingegangen
const MIT_URSACHE = ['eingegangen', 'aufgeloest', 'vereinigt'];

export function abgangText(e) {
  const ziel = e.zielVolkId ? hole('voelker', e.zielVolkId) : null;
  return [
    e.status === 'vereinigt' && ziel ? trf`vereinigt mit Volk ${ziel.nummer}` : null,
    e.ursache ? trf`Ursache: ${ABGANG_URSACHEN[e.ursache] || e.ursache}` : null,
    ...(e.befunde || []).map((b) => ABGANG_BEFUNDE[b] || b),
  ].filter(Boolean);
}

// eintrag: vorhandener Abgang (Bearbeiten aus der Stockkarte); status: vorgewählter Status
export async function volkAufloesen(v, { eintrag = null, status = null } = {}) {
  const t = heute();
  const volk = hole('voelker', v.id) || v;
  const e0 = eintrag || {};
  const statusWahl = segmente('abStatus', ABGANG_STATUS.map((k) => [k, VOLK_STATUS[k]]), e0.status || status || null, { art: 'segmente-raster', onchange: () => sichtbarkeit() });
  const datum = eingabe('abDatum', e0.datum || t, { type: 'date', max: t, min: /^\d{4}-\d{2}-\d{2}$/.test(volk.gegruendet || '') ? volk.gegruendet : null, required: true });
  const ursache = segmente('abUrsache', Object.entries(ABGANG_URSACHEN), e0.ursache || null, { art: 'segmente-umbruch', onchange: () => sichtbarkeit() });
  const befunde = chips('abBefunde', ABGANG_BEFUNDE, e0.befunde || []);
  // Völker mit offenem Faulbrut-Verdacht sind kein Ziel einer Vereinigung (ein schon gespeichertes Ziel bleibt)
  const andere = vereinigungsZiele(aktiveVoelker(), alle('eintraege'), volk.id, t, e0.zielVolkId || null);
  const ohneVerdachtsvoelker = andere.length < aktiveVoelker().filter((x) => x.id !== volk.id).length;
  const ziel = auswahl('abZiel', andere.map((x) => [x.id, volkBezeichnung(x)]), e0.zielVolkId || null, { leerText: 'Volk wählen …' });
  const notiz = eingabe('abNotiz', e0.notiz || '', { placeholder: 'optional' });
  const ursacheFeld = feld('Ursache', ursache);
  const befundeFeld = feld('Befund', befunde, 'Bienen kopfüber in den Zellen und kein Futter in Sitznähe deuten auf Verhungern, viele Milben auf Varroa.');
  const zielFeld = feld('Vereinigt mit', ziel, ohneVerdachtsvoelker ? 'Völker mit Faulbrut-Verdacht stehen nicht zur Wahl.' : undefined);
  // Krankheit: Hinweis auf die anzeigepflichtige Amerikanische Faulbrut; totes Volk: Beute gegen Räuberei schließen
  // Wie alle Faulbrut-Hinweise mit dem Knopf „Veterinäramt anrufen“ (ohne Nummer: Verweis auf die Einstellungen)
  const seuchenHinweis = faulbrutWarnung('Verdacht auf Amerikanische Faulbrut ist anzeigepflichtig – ',
    'bitte das Veterinäramt informieren. Bis zur Klärung die Beute bienendicht verschließen und keine Waben, kein Futter und kein Gerät weitergeben.');
  const raeubereiHinweis = h('div.hinweis', icon('info', 20), h('p.wachsen', 'Die Beute eines toten Volkes bald bienendicht verschließen und abräumen – sonst räubern andere Völker sie aus und können Krankheitserreger weitertragen.'));
  // Offener Faulbrut-Verdacht: immer warnen (nicht erst bei Ursache „Krankheit“); Vereinigen und Verkaufen
  // tragen die Sporen weiter und brauchen eine Bestätigung. Der Alarm bleibt nach dem Abgang stehen (logik.faulbrutMeldungOffen).
  const inaktiv = Boolean(volk.status && volk.status !== 'aktiv');
  const verdacht = faulbrutVerdacht(eintraegeVon(alle('eintraege'), volk.id), t, inaktiv ? Infinity : 60);
  const verdachtHinweis = verdacht ? faulbrutWarnung(trf`Faulbrut-Verdacht seit ${formatDatum(verdacht.datum, { jahr: verdacht.datum.slice(0, 4) !== t.slice(0, 4) })} – anzeigepflichtig. `,
    'Veterinäramt informieren. Bis zur Klärung keine Bienen, Waben, Futter oder Geräte weitergeben – beim Vereinigen gelangen die Sporen in das andere Volk. Der Alarm bleibt nach dem Speichern, bis die Meldung vermerkt ist.') : null;
  // Vereinigen ist bei offenem Verdacht gesperrt (nur ein schon so gespeicherter Abgang bleibt bearbeitbar);
  // Verkaufen braucht eine Bestätigung
  const vereinigtGesperrt = Boolean(verdacht) && !(eintrag && eintrag.status === 'vereinigt');
  const sperrGrund = vereinigtGesperrt ? h('p.feld-hinweis.segment-sperre', { id: feldId('vereinigtGesperrt') }, icon('schloss', 18), h('span', trf`${VEREINIGEN_GESPERRT}.`)) : null;
  const statusFeld = feld('Was ist passiert?', statusWahl);
  if (vereinigtGesperrt) {
    statusFeld.append(sperrGrund);
    const b = statusWahl.querySelector('[data-v="vereinigt"]');
    b.disabled = true;
    b.setAttribute('aria-describedby', sperrGrund.id);
    if (statusWahl.wert === 'vereinigt') statusWahl.setze(null);
  }
  const BESTAETIGEN = ['verkauft'];
  let bestaetigt = null;
  const sichtbarkeit = () => {
    const s = statusWahl.wert;
    ursacheFeld.hidden = !MIT_URSACHE.includes(s);
    befundeFeld.hidden = s !== 'eingegangen';
    zielFeld.hidden = s !== 'vereinigt';
    seuchenHinweis.hidden = Boolean(verdacht) || ursacheFeld.hidden || ursache.wert !== 'krankheit';
    raeubereiHinweis.hidden = s !== 'eingegangen' || !seuchenHinweis.hidden || Boolean(verdacht);
    if (bestaetigt && bestaetigt !== s) { bestaetigt = null; dialogPrimaerText('Speichern'); }
  };
  sichtbarkeit();
  const pruefen = (w) => {
    if (w !== 'speichern') return null;
    let f = null;
    if (!statusWahl.wert) f = { text: 'Bitte wählen, was passiert ist.', feld: statusWahl.querySelector('button') };
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(datum.value) || datum.value > t) f = { text: 'Bitte ein gültiges Datum wählen (nicht in der Zukunft).', feld: datum };
    else if (datum.min && datum.value < datum.min) f = { text: trf`Das Volk wurde erst am ${formatDatum(datum.min)} gegründet.`, feld: datum };
    else if (statusWahl.wert === 'vereinigt' && vereinigtGesperrt) f = { text: trf`${VEREINIGEN_GESPERRT}. Volk ${volk.nummer} hat einen offenen Faulbrut-Verdacht.`, feld: statusWahl.querySelector('button:not(:disabled)') };
    else if (statusWahl.wert === 'vereinigt' && !ziel.value) f = { text: 'Bitte das Volk wählen, mit dem vereinigt wurde.', feld: ziel };
    else if (statusWahl.wert === 'vereinigt' && ziel.value !== e0.zielVolkId && vereinigenGesperrt(hole('voelker', ziel.value), alle('eintraege'), t)) {
      f = { text: trf`${VEREINIGEN_GESPERRT}. Volk ${hole('voelker', ziel.value).nummer} hat einen offenen Faulbrut-Verdacht.`, feld: ziel };
    }
    else if (verdacht && BESTAETIGEN.includes(statusWahl.wert) && bestaetigt !== statusWahl.wert && !(eintrag && eintrag.status === statusWahl.wert)) {
      bestaetigt = statusWahl.wert;
      dialogPrimaerText('Trotzdem speichern');
      f = { text: trf`Volk ${volk.nummer} hat einen offenen Faulbrut-Verdacht. Abgeben nur, wenn das Veterinäramt es erlaubt hat – dann „Trotzdem speichern“ tippen.` };
    }
    if (f) vibrieren('lang');
    return f;
  };
  const r = await dialog({
    titel: trf`${eintrag ? 'Abgang bearbeiten' : 'Volk auflösen'} · Volk ${volk.nummer}`,
    text: eintrag ? null : 'Das Volk bleibt mit seiner Stockkarte erhalten und erscheint unter den inaktiven Völkern.',
    inhalt: h('div.stapel', verdachtHinweis, statusFeld, feld('Datum', datum, 'Wird ein Totenfall erst später entdeckt: ungefähres Datum des Verlusts.'), ursacheFeld, seuchenHinweis, befundeFeld, raeubereiHinweis, zielFeld, feld('Bemerkung', notiz)),
    pruefen,
    // Nichts ist vorgewählt; ein Enter beim Öffnen speichert nicht
    fokusAnfang: true,
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Speichern', primaer: true, wert: 'speichern' }],
  });
  if (r !== 'speichern') return null;
  const s = statusWahl.wert;
  const daten = {
    ...(eintrag || {}), typ: 'abgang', volkId: volk.id, datum: datum.value, status: s,
    ursache: MIT_URSACHE.includes(s) ? ursache.wert : null,
    befunde: s === 'eingegangen' ? [...befunde.werte] : [],
    zielVolkId: s === 'vereinigt' ? ziel.value : null,
    notiz: notiz.value.trim(),
    ...(volk.beispiel ? { beispiel: true } : {}),
  };
  const vorher = { ...volk };
  let gespeichert;
  try {
    gespeichert = await speichere('eintraege', daten);
    await speichere('voelker', { ...volk, status: s, statusDatum: datum.value });
  } catch (err) {
    console.error(err);
    toast('Nicht gespeichert – bitte erneut versuchen');
    vibrieren('lang');
    return null;
  }
  vibrieren('doppelt');
  neuZeichnen();
  // Offene Aufgaben des Volkes zum Schließen anbieten
  const geaendert = aufgabenNachAbgang(alle('aufgaben'), volk.id, datum.value);
  const aufgabenVorher = [];
  if (geaendert.length) {
    const n = geaendert.length;
    const ja = await dialog({
      titel: n === 1 ? '1 offene Aufgabe schließen?' : trf`${n} offene Aufgaben schließen?`,
      inhalt: h('ul.liste-punkte', geaendert.map((a) => h('li', (hole('aufgaben', a.id) || a).titel))),
      knoepfe: [{ text: 'Offen lassen', wert: false }, { text: 'Schließen', primaer: true, wert: true }],
    });
    if (ja) {
      for (const a of geaendert) { aufgabenVorher.push({ ...hole('aufgaben', a.id) }); await speichere('aufgaben', a); }
      neuZeichnen();
    }
  }
  toast(trf`Volk ${volk.nummer}: ${VOLK_STATUS[s]} gespeichert`, {
    aktion: 'Rückgängig',
    dauer: 8000,
    nurHier: true,
    beiAktion: async () => {
      await speichere('voelker', vorher);
      if (eintrag) await speichere('eintraege', eintrag); else await loesche('eintraege', gespeichert.id);
      for (const a of aufgabenVorher) await speichere('aufgaben', a);
      neuZeichnen();
    },
  });
  const ueberschrift = document.querySelector('#inhalt h1');
  if (ueberschrift) { ueberschrift.setAttribute('tabindex', '-1'); ueberschrift.focus(); }
  return gespeichert;
}

// Letzter Abgang eines Volkes (für Band und „Wieder aktivieren“)
export function letzterAbgang(volkId) {
  return alle('eintraege').filter((e) => e.typ === 'abgang' && e.volkId === volkId)
    .sort((a, b) => (a.datum === b.datum ? (b.erstellt || 0) - (a.erstellt || 0) : a.datum < b.datum ? 1 : -1))[0] || null;
}

export async function volkReaktivieren(v) {
  const volk = hole('voelker', v.id) || v;
  const doppelt = aktiveVoelker().find((x) => x.id !== volk.id && String(x.nummer).toLowerCase() === String(volk.nummer).toLowerCase());
  if (doppelt) {
    vibrieren('lang');
    await dialog({ titel: trf`Nummer ${volk.nummer} ist vergeben`, text: trf`Ein aktives Volk trägt schon die Nummer ${volk.nummer}. Bitte zuerst die Nummer dieses Volkes unter „Volk bearbeiten“ ändern.` });
    return null;
  }
  const abgang = letzterAbgang(volk.id);
  const ok = await dialog({
    titel: trf`Volk ${volk.nummer} wieder aktivieren?`,
    text: abgang ? trf`Der Abgang vom ${formatDatum(abgang.datum)} wird aus der Stockkarte entfernt.` : 'Das Volk erscheint wieder unter den aktiven Völkern.',
    knoepfe: [{ text: 'Abbrechen', wert: false }, { text: 'Wieder aktivieren', primaer: true, wert: true }],
  });
  if (!ok) return null;
  const vorher = { ...volk };
  const { statusDatum, ...rest } = volk;
  await speichere('voelker', { ...rest, status: 'aktiv' });
  if (abgang) await loesche('eintraege', abgang.id);
  vibrieren('doppelt');
  toast(trf`Volk ${volk.nummer} ist wieder aktiv`, {
    aktion: 'Rückgängig',
    dauer: 8000,
    nurHier: true,
    beiAktion: async () => {
      await speichere('voelker', vorher);
      if (abgang) await wiederherstellen('eintraege', abgang.id);
      neuZeichnen();
    },
  });
  neuZeichnen();
  return true;
}
