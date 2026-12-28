// „Nachbearbeiten“: Diktate, die der Server im Hintergrund gründlich gedeutet hat (seit 1.9.0).
// Am Stand speichert die App sofort, was ihre Regeln erkennen, und legt zu jeder gesprochenen Nachricht ein Diktat an
// (Sammlung diktate). Der Server deutet es mit der KI (status „gedeutet“, Ergebnis in ki). Hier vergleicht der Imker
// zu Hause Gespeichertes und KI-Vorschlag, beantwortet die Rückfragen und übernimmt den Vorschlag oder behält alles.
// Seit 1.10.0 berichtigt die App gut Verstandenes selbst (selbstBerichtigen): keine
// Rückfragen, nichts Unklares, kein Volk mehr oder weniger, nichts Gespeichertes fiele weg, keine Behandlung (Bestandsbuch),
// nichts seit dem Stand geändert. Alles andere bleibt zum Prüfen; Faulbrut-Verdacht geht wie immer nur über das Formular.
// Jede Berichtigung lässt sich auch Tage später zurücknehmen (selbstZuruecknehmen: Grabsteine behalten ihren Inhalt).

import { h, icon, knopf, toast, eingabe, bestaetigen } from './ui.js';
import { alle, hole, speichere, loesche, wiederherstellen } from './db.js';
import { formatDatum, formatZahl, volkBezeichnung, dezimalLesen } from './logik.js';
import { TYPEN } from './formulare.js';
import { faulbrutImText } from './englisch.js';
import { kiSchemaLaden, kiAntwortPruefen, kiZuErgebnis, kiVergleichen, kiLabels } from './ki.js';
import { eintragSpeichern } from './sprachspeichern.js';
import { chargeAufgabenAnlegen } from './charge.js';
import { gehe, neuZeichnen } from './kern.js';
import { ungespeichert, nachrichtVerwerfen } from './sprachdiktat.js';
import { sprachNachrichten, sprachNachrichtErledigt } from './sprachwarte.js';
import { ORT, tr, trf } from './i18n.js';

// So lange bietet das Sprach-Fenster nach dem Speichern „Rückgängig“ an; vorher berichtigt die App nichts daran
export const RUECKGAENGIG_MS = 10 * 1000;

const lebt = (r) => r && !r.geloescht;
export const diktate = () => alle('diktate').filter(lebt);
// Zu prüfen: gedeutet oder ohne Ergebnis; „offen“ rechnet der Server noch
export const diktateZuPruefen = () => diktate().filter((d) => d.status === 'gedeutet' || d.status === 'fehler');
export const diktateInArbeit = () => diktate().filter((d) => d.status === 'offen');

const nr = (id) => { const v = id ? hole('voelker', id) : null; return v ? volkBezeichnung(v) : 'Volk ?'; };
const titel = (typ) => (typ === 'aufgabe' ? 'Erinnerung' : (TYPEN[typ] || { titel: typ }).titel);

// Was zum Diktat gespeichert wurde (gelöschte Einträge zählen nicht mehr)
export function gespeichertZu(d) {
  const eintraege = (d.eintragIds || []).map((id) => hole('eintraege', id)).filter(Boolean);
  const aufgaben = (d.aufgabeIds || []).map((id) => hole('aufgaben', id)).filter(Boolean);
  return { eintraege, aufgaben };
}

// Pflichtwerte, ohne die ein Eintrag nicht gespeichert werden soll (wie PFLICHT im Sprach-Fenster). Fehlt eine Zahl,
// fragt die App selbst nach – auch wenn die KI keine Rückfrage gestellt hat.
const PFLICHT_ZAHL = {
  varroa: (f) => [f.milben === undefined ? 'milben' : null, !f.tage && (!f.methode || f.methode === 'gemuell' || f.methode === 'nachbehandlung') ? 'tage' : null],
  fuetterung: (f) => [!(f.menge > 0) ? 'menge' : null],
  ernte: (f) => [!(f.menge > 0) ? 'menge' : null],
  gewicht: (f) => [!(f.kg > 0) ? 'kg' : null],
};

// Rückfragen der KI und fehlende Pflichtwerte; pflicht: lässt sich nicht überspringen
export function rueckfragenZu(d, schema) {
  const ki = d.ki || {};
  const roh = Array.isArray(ki.eintraege) ? ki.eintraege : [];
  // Jeder Eintrag einzeln geprüft (Volk noch da, Felder gültig): nur dazu gibt es Fragen
  const gueltig = roh.map((e) => { try { return geprueft(d, [e], schema).eintraege[0] || null; } catch (err) { return null; } });
  const fragen = [];
  for (const q of Array.isArray(ki.rueckfragen) ? ki.rueckfragen.slice(0, 4) : []) {
    const e = q && Number.isInteger(q.eintrag) ? gueltig[q.eintrag] : null;
    const f = e && typeof q.feld === 'string' && schema.typen[e.typ] && Object.prototype.hasOwnProperty.call(schema.typen[e.typ].felder, q.feld) ? schema.typen[e.typ].felder[q.feld] : null;
    if (!f || !['zahl', 'auswahl', 'janein'].includes(f.art) || typeof q.frage !== 'string' || !q.frage.trim()) continue;
    const werte = (Array.isArray(q.werte) ? q.werte : []).filter((w) => (f.art === 'zahl' ? Number.isFinite(w) && w >= f.min && w <= f.max
      : f.art === 'janein' ? typeof w === 'boolean' : typeof w === 'string' && f.werte.includes(w))).slice(0, 4);
    fragen.push({ frage: q.frage.trim().slice(0, 200), eintrag: q.eintrag, feld: q.feld, werte: f.art === 'janein' ? [true, false] : werte, pflicht: false });
  }
  gueltig.forEach((e, i) => {
    if (!e) return;
    for (const feld of (PFLICHT_ZAHL[e.typ] || (() => []))(e.felder || {}).filter(Boolean)) {
      const da = fragen.find((q) => q.eintrag === i && q.feld === feld);
      if (da) { da.pflicht = true; continue; }
      const f = schema.typen[e.typ].felder[feld];
      fragen.push({ frage: trf`${(e.volkIds || []).map(nr).map((x) => tr(x)).join(', ')}: ${f.beschreibung}${f.einheit ? trf` (${f.einheit})` : ''}?`, eintrag: i, feld, werte: [], pflicht: true });
    }
  });
  return fragen;
}

// KI-Einträge mit den Antworten auf die Rückfragen
function mitAntworten(d, fragen, antworten) {
  const eintraege = (d.ki && Array.isArray(d.ki.eintraege) ? d.ki.eintraege : []).map((e) => ({ ...e, felder: { ...(e.felder || {}) } }));
  fragen.forEach((q, i) => {
    const a = antworten[i];
    if (a && 'wert' in a && eintraege[q.eintrag]) eintraege[q.eintrag].felder[q.feld] = a.wert;
  });
  return eintraege;
}

// Prüft den Vorschlag wie im Sprach-Fenster (Völker, Felder, Datum) → { eintraege, unklar }
function geprueft(d, eintraege, schema) {
  const optionen = { voelker: alle('voelker'), volkId: d.volkId || null, heute: d.datum, text: d.sprachtext || '' };
  return kiAntwortPruefen({ ok: true, eintraege, unklar: (d.ki && d.ki.unklar) || [] }, schema, optionen);
}

// Gespeichertes als „Regeln“ für kiVergleichen; Erinnerungen nur, wenn sie aus dem Diktat selbst kommen
function alsRegeln(d, gesp) {
  const abschnitte = [];
  const zu = (volkId) => {
    let a = abschnitte.find((x) => x.volkIds[0] === volkId || (!volkId && x.allgemein));
    if (!a) { a = { volkIds: volkId ? [volkId] : [], ...(volkId ? {} : { allgemein: true }), eintraege: [] }; abschnitte.push(a); }
    return a;
  };
  for (const e of gesp.eintraege) zu(e.volkId).eintraege.push({ typ: e.typ, felder: { ...e }, erkannt: [], rest: [], datum: e.datum !== d.datum ? e.datum : null });
  for (const a of gesp.aufgaben.filter((x) => x.quelle === 'sprache')) zu(a.volkId).eintraege.push({ typ: 'aufgabe', aufgabe: { titel: a.titel, faellig: a.faellig || null }, felder: {}, erkannt: [], rest: [] });
  return { aktion: 'mehrere', datum: d.datum, abschnitte };
}

// Bewertung eines gedeuteten Diktats; bestaetigt: KI sieht es genauso, nichts zu fragen
export function bewerten(d, schema, antworten = []) {
  const gesp = gespeichertZu(d);
  const fragen = rueckfragenZu(d, schema);
  const pruef = geprueft(d, mitAntworten(d, fragen, antworten), schema);
  const ki = kiZuErgebnis(pruef, { voelker: alle('voelker'), heute: d.datum, volkId: d.volkId || null, text: d.sprachtext || '', schema });
  const vergleich = kiVergleichen(alsRegeln(d, gesp), ki, schema);
  const faulbrut = faulbrutImText(d.sprachtext || '') || pruef.eintraege.some((e) => (e.felder.krankheit || []).includes('faulbrut_verdacht'));
  // Behandlung ohne Arzneimittel gehört ins Formular (Bestandsbuch)
  const formular = pruef.eintraege.some((e) => e.typ === 'behandlung' && e.felder.art !== 'biotechnisch' && !e.felder.mittel);
  // Seit dem Stand geändert (Charge nachgetragen, im Formular ergänzt, Erinnerung erledigt) oder teils im Formular
  // erfasst: Übernehmen würde das überschreiben – dann nur Behalten und selbst anpassen
  // vergleichAb: nach „Rückgängig“ gelten die wiederhergestellten Einträge nicht als geändert
  const seit = d.vergleichAb || d.erstellt || 0;
  const geaendert = gesp.eintraege.some((e) => (e.geaendert || 0) > seit) || gesp.aufgaben.some((a) => a.erledigt || (a.geaendert || 0) > seit);
  const gesperrt = d.formular ? 'teils-formular' : geaendert ? 'geaendert' : null;
  return { gesp, fragen, pruef, vergleich, faulbrut, formular, gesperrt,
    // Noch nichts gespeichert: auch eine KI ohne Einträge „bestätigt“ hier nichts
    bestaetigt: !ungespeichert(d) && !vergleich.unterschiede.length && !fragen.length && !pruef.unklar.length && !faulbrut && !formular };
}

// Darf die App den Vorschlag ohne Nachfrage übernehmen? (Bewertung b aus bewerten)
export function selbstMoeglich(d, b) {
  // selbstNein: der Imker hat ein Übernehmen zurückgenommen – dann entscheidet nur er
  if (!d || d.status !== 'gedeutet' || d.selbstNein || b.bestaetigt || ungespeichert(d)) return false;
  // Die schnelle Deutung (ohne Denkphase) nennt eher einen Eintrag zu viel: Abweichungen prüft dann der Imker
  if (d.ki && d.ki.gruendlich === false) return false;
  if (b.faulbrut || b.formular || b.gesperrt || b.fragen.length || b.pruef.unklar.length || !b.pruef.eintraege.length) return false;
  // Behandlungen stehen im Bestandsbuch: die ändert die KI nie selbst
  if ([...b.gesp.eintraege, ...b.pruef.eintraege].some((e) => e.typ === 'behandlung')) return false;
  // Kein Volk dazu, keins weg (die KI zählte „alle Völker am Stand“ schon einmal eins zu viel)
  const vorher = new Set([...b.gesp.eintraege.map((e) => e.volkId), ...b.gesp.aufgaben.filter((a) => a.quelle === 'sprache').map((a) => a.volkId)].filter(Boolean));
  const nachher = new Set(b.pruef.eintraege.flatMap((e) => e.volkIds));
  if (vorher.size !== nachher.size || [...vorher].some((id) => !nachher.has(id))) return false;
  return !b.vergleich.unterschiede.some((x) => x.verlust);
}

// Nach dem Abgleich und beim Öffnen von „Nachbearbeiten“: Bestätigtes leise abschließen, gut Verstandenes selbst
// übernehmen. Liefert { bestaetigt, berichtigt } (Anzahl).
export async function selbstBerichtigen(schema) {
  const n = { bestaetigt: 0, berichtigt: 0 };
  for (const d of diktate().filter((x) => x.status === 'gedeutet')) {
    if (d.nachrichtId && Date.now() - (d.vergleichAb || 0) < RUECKGAENGIG_MS) continue;
    let b;
    try { b = bewerten(d, schema); } catch (err) { continue; }
    try {
      if (b.bestaetigt) {
        await speichere('diktate', { ...d, status: 'erledigt', ergebnis: 'bestaetigt' });
        n.bestaetigt += 1;
        continue;
      }
      if (!selbstMoeglich(d, b)) continue;
      const vorher = [...b.gesp.eintraege.map((e) => gespeichertZeile(e, schema)), ...b.gesp.aufgaben.filter((a) => a.quelle === 'sprache').map((a) => trf`${nr(a.volkId)} · Erinnerung: ${a.titel}`)];
      const nachher = b.pruef.eintraege.map((e) => vorschlagZeile(e, schema));
      const { neu, alt, erledigt } = await anwenden(d, b);
      const ids = (x) => neu.filter(([s]) => s === x).map(([, id]) => id);
      const stand = Math.max(Date.now(), ...neu.map(([s, id]) => ((hole(s, id) || {}).geaendert || 0)));
      const { eintragIds, aufgabeIds, ...rest } = d;
      await speichere('diktate', { ...rest, status: 'erledigt', ergebnis: 'selbst',
        ...(ids('eintraege').length ? { eintragIds: ids('eintraege') } : {}), ...(ids('aufgaben').length ? { aufgabeIds: ids('aufgaben') } : {}),
        selbst: { am: Date.now(), stand, alt, erledigt, vorher: vorher.slice(0, 50), nachher: nachher.slice(0, 50),
          unterschiede: unterschiedZeilen(b.vergleich.unterschiede).slice(0, 50) } });
      n.berichtigt += 1;
    } catch (err) { /* bleibt zum Prüfen stehen */ }
  }
  return n;
}

// Nach einem Abgleich (Daten von außen) und beim Start: gedeutete Diktate abarbeiten, gebündelt und nie doppelt.
// beiAenderung: wird aufgerufen, wenn etwas berichtigt wurde (Ansicht neu zeichnen).
let selbstTimer = null;
let selbstLaeuft = null;
export function selbstPlanen(beiAenderung = () => {}, ms = 1500) {
  clearTimeout(selbstTimer);
  selbstTimer = setTimeout(async () => {
    if (selbstLaeuft || !diktate().some((d) => d.status === 'gedeutet')) return;
    selbstLaeuft = (async () => {
      try {
        const n = await selbstBerichtigen(await kiSchemaLaden());
        if (n.berichtigt || n.bestaetigt) beiAenderung(n);
      } catch (err) { /* nächster Abgleich versucht es wieder */ }
    })();
    try { await selbstLaeuft; } finally { selbstLaeuft = null; }
  }, ms);
}

// Von der KI selbst berichtigt, noch nicht angesehen bzw. der letzten Tage (für Heute und Nachbearbeiten)
export const selbstBerichtigte = (tage = 14) => diktate()
  .filter((d) => d.status === 'erledigt' && d.ergebnis === 'selbst' && d.selbst && Date.now() - (d.selbst.am || 0) < tage * 86400000)
  .sort((a, b) => (b.selbst.am || 0) - (a.selbst.am || 0));
export const selbstUngesehen = () => selbstBerichtigte().filter((d) => !d.selbst.gesehen);

export async function selbstGesehen() {
  for (const d of selbstUngesehen()) await speichere('diktate', { ...d, selbst: { ...d.selbst, gesehen: Date.now() } });
}

// Nimmt eine Berichtigung zurück: neue Einträge weg, die gespeicherten vom Stand zurück. Wurde seitdem etwas an den
// neuen Einträgen geändert, ginge das verloren – dann nicht (Fehler 'geaendert').
export async function selbstZuruecknehmen(d) {
  const s = d.selbst || {};
  const neu = [...(d.eintragIds || []).map((id) => ['eintraege', id]), ...(d.aufgabeIds || []).map((id) => ['aufgaben', id])];
  if (neu.some(([x, id]) => { const r = hole(x, id); return r && ((r.geaendert || 0) > (s.stand || 0) || (x === 'aufgaben' && r.erledigt)); })) throw new Error('geaendert');
  await rueckabwickeln({ neu, alt: s.alt || [], erledigt: s.erledigt || [] });
  const alt = s.alt || [];
  const ids = (x) => alt.filter(([y]) => y === x).map(([, id]) => id);
  const { eintragIds, aufgabeIds, ...rest } = d;
  await speichere('diktate', { ...rest, ergebnis: 'behalten', ...(ids('eintraege').length ? { eintragIds: ids('eintraege') } : {}),
    ...(ids('aufgaben').length ? { aufgabeIds: ids('aufgaben') } : {}), selbst: { ...s, zurueck: Date.now(), gesehen: s.gesehen || Date.now() } });
}

async function rueckabwickeln({ neu, alt, erledigt }) {
  for (const [sammlung, id] of neu.slice().reverse()) await loesche(sammlung, id);
  for (const id of erledigt) { const a = hole('aufgaben', id); if (a) await speichere('aufgaben', { ...a, erledigt: false, erledigtAm: null }); }
  for (const [sammlung, id] of alt) await wiederherstellen(sammlung, id);
}

// Ersetzt das Gespeicherte durch den Vorschlag; bei einem Fehler wird alles zurückgerollt.
// Liefert { neu: [[Sammlung, id]], alt: [[Sammlung, id]], erledigt: [Aufgaben-ids] }
async function anwenden(d, b) {
  const alt = [...b.gesp.eintraege.map((e) => ['eintraege', e.id]), ...b.gesp.aufgaben.map((a) => ['aufgaben', a.id])];
  const protokoll = { neu: [], erledigt: [] };
  const ergebnis = () => ({ neu: protokoll.neu.slice(), alt, erledigt: protokoll.erledigt.map((a) => a.id) });
  try {
    await ersetzen(d, b, alt, protokoll);
  } catch (err) {
    // Halb gespeichert hilft niemandem: alles zurück, das Diktat bleibt zum Prüfen
    try { await rueckabwickeln(ergebnis()); } catch (e2) { /* so viel wie möglich */ }
    throw err;
  }
  return ergebnis();
}

// Schon bestätigte Diktate leise abschließen
export async function bestaetigteAbschliessen(schema) {
  let n = 0;
  for (const d of diktate().filter((x) => x.status === 'gedeutet')) {
    try {
      if (!bewerten(d, schema).bestaetigt) continue;
      await speichere('diktate', { ...d, status: 'erledigt', ergebnis: 'bestaetigt' });
      n += 1;
    } catch (err) { /* bleibt zum Prüfen stehen */ }
  }
  return n;
}

// Übernimmt den Vorschlag: Gespeichertes zum Diktat wird gelöscht, die KI-Einträge werden gespeichert wie im
// Sprach-Fenster (Wiedervorlagen, Charge nachtragen). Liefert eine Funktion für „Rückgängig“.
export async function uebernehmen(d, schema, antworten) {
  const b = bewerten(d, schema, antworten);
  if (b.faulbrut || b.formular || b.gesperrt) throw new Error('formular');
  if (b.fragen.some((q, i) => q.pflicht && !(antworten[i] && 'wert' in antworten[i]))) throw new Error('rueckfragen');
  const erg = await anwenden(d, b);
  const zurueckrollen = () => rueckabwickeln(erg);
  const ids = (s) => erg.neu.filter(([x]) => x === s).map(([, id]) => id);
  const { eintragIds, aufgabeIds, ...rest } = d;
  const neu = { ...rest, status: 'erledigt', ergebnis: 'uebernommen',
    ...(ids('eintraege').length ? { eintragIds: ids('eintraege') } : {}), ...(ids('aufgaben').length ? { aufgabeIds: ids('aufgaben') } : {}) };
  await speichere('diktate', neu);
  // Die Sprachnachricht unter Aufgaben ist damit erledigt; nach „Rückgängig“ steht der Vorschlag weiter hier
  if (d.nachrichtId) await sprachNachrichtErledigt(d.nachrichtId).catch(() => {});
  return async () => {
    await zurueckrollen();
    // Stempel können vor der Uhr liegen (naechsterStempel zählt bei vielen Speicherungen je Millisekunde hoch)
    const stempel = [...(d.eintragIds || []).map((id) => hole('eintraege', id)), ...(d.aufgabeIds || []).map((id) => hole('aufgaben', id))]
      .map((x) => (x && x.geaendert) || 0);
    await speichere('diktate', { ...(hole('diktate', d.id) || neu), ...d, status: 'gedeutet', ergebnis: null,
      vergleichAb: Math.max(Date.now(), ...stempel), selbstNein: true });
  };
}

async function ersetzen(d, b, alt, protokoll) {
  for (const [sammlung, id] of alt) await loesche(sammlung, id);
  for (const e of b.pruef.eintraege) {
    if (e.typ === 'aufgabe') {
      for (const vid of e.volkIds.length ? e.volkIds : [null]) {
        const a = await speichere('aufgaben', { titel: e.felder.titel, faellig: e.felder.faellig || null, volkId: vid, ...(e.felder.notiz ? { notiz: e.felder.notiz } : {}), erledigt: false, quelle: 'sprache' });
        protokoll.neu.push(['aufgaben', a.id]);
      }
    } else {
      await eintragSpeichern({ typ: e.typ, felder: e.felder, datum: e.datum || d.datum, sprachtext: d.sprachtext, deutung: 'ki' }, e.volkIds, protokoll);
    }
  }
  // Nicht Zugeordnetes geht nicht verloren: als Notiz beim Volk des Diktats (oder dem einzigen genannten Volk)
  const ziel = unklarZiel(d, b.pruef);
  if (b.pruef.unklar.length && ziel) {
    await eintragSpeichern({ typ: 'notiz', felder: { text: b.pruef.unklar.join('. ') }, datum: d.datum, sprachtext: d.sprachtext, deutung: 'ki' }, [ziel], protokoll);
  }
  try { await chargeAufgabenAnlegen(protokoll.eintraege || [], protokoll); } catch (err) { /* Einträge sind gespeichert */ }
}

function unklarZiel(d, pruef) {
  if (d.volkId && hole('voelker', d.volkId)) return d.volkId;
  const genannt = [...new Set(pruef.eintraege.flatMap((e) => e.volkIds))];
  return genannt.length === 1 ? genannt[0] : null;
}

export async function behalten(d) {
  await speichere('diktate', { ...d, status: 'erledigt', ergebnis: 'behalten' });
}

// ---------------------------------------------------------------------------
// Anzeige
// ---------------------------------------------------------------------------

const EINZAHL = { Milben: 'Milbe', Tage: 'Tag', Waben: 'Wabe' };
function wertText(f, w) {
  if (f.art === 'janein') return w ? 'Ja' : 'Nein';
  if (f.art === 'zahl') return trf`${formatZahl(w, 2)}${f.einheit ? trf`\u00a0${w === 1 && EINZAHL[f.einheit] ? EINZAHL[f.einheit] : f.einheit}` : ''}`;
  return String((f.namen && f.namen[w]) || w).replace(/ \(.*\)$/, '');
}

function gespeichertZeile(e, schema) {
  if (e.typ === 'notiz') return trf`${nr(e.volkId)} · Notiz: „${String(e.text || '').slice(0, 120)}“`;
  const l = kiLabels(e.typ, e, schema);
  const notiz = e.notiz ? trf` · Notiz: „${String(e.notiz).slice(0, 120)}“` : '';
  return trf`${nr(e.volkId)} · ${titel(e.typ)}${l.length ? trf`: ${l.map((x) => tr(x)).join(', ')}` : ''}${notiz}`;
}

function vorschlagZeile(e, schema) {
  const wer = e.volkIds.length ? e.volkIds.map(nr).map((x) => tr(x)).join(', ') : 'Allgemein';
  if (e.typ === 'aufgabe') return trf`${wer} · Erinnerung: ${e.felder.titel}${e.felder.faellig ? trf` (fällig ${formatDatum(e.felder.faellig, { jahr: false })})` : ''}`;
  if (e.typ === 'notiz') return trf`${wer} · Notiz: „${String(e.felder.text || '').slice(0, 120)}“`;
  const l = kiLabels(e.typ, e.felder, schema);
  return trf`${wer} · ${titel(e.typ)}${l.length ? trf`: ${l.map((x) => tr(x)).join(', ')}` : ''}${e.datum && e.datum !== null ? trf` · am ${formatDatum(e.datum, { jahr: false })}` : ''}`;
}

// Gleiche Unterschiede bei mehreren Völkern in einer Zeile: „Volk 1, Volk 2 · Notiz: nur gespeichert …“
function unterschiedZeilen(liste) {
  const gruppen = new Map();
  for (const x of liste) {
    const text = trf`${titel(x.typ)}: ${String(x.text || '').replace('nur Regeln erkannt', 'nur gespeichert, KI sieht es nicht')
      .replace('Regeln hatten zusätzlich', 'gespeichert war zusätzlich')}`;
    if (!gruppen.has(text)) gruppen.set(text, []);
    if (x.volkId && x.volkId !== '?') gruppen.get(text).push(x.volkId);
  }
  return [...gruppen].map(([text, ids]) => trf`${ids.length ? trf`${ids.map(nr).map((x) => tr(x)).join(', ')} · ` : ''}${text}`);
}

// Antworten je Diktat, solange die Ansicht offen ist
const antwortenJe = new Map();

function frageBlock(d, q, i, schema, neu) {
  const e = d.ki.eintraege[q.eintrag];
  const f = schema.typen[e.typ].felder[q.feld];
  const antworten = antwortenJe.get(d.id) || [];
  const a = antworten[i];
  const setzen = (x) => { const liste = (antwortenJe.get(d.id) || []).slice(); liste[i] = x; antwortenJe.set(d.id, liste); neu(); };
  const kopf = h('p', { style: { margin: 0 } }, icon('info', 18), ' ', h('strong', q.frage));
  if (a) {
    const text = 'wert' in a ? trf`Antwort: ${wertText(f, a.wert)}` : 'Übersprungen – bleibt, wie die KI es verstanden hat';
    return h('div.stapel.nachbearbeiten-frage', kopf,
      h('p.klein', { style: { margin: 0 } }, icon('haken', 16), ' ', text, ' ', h('button.text-link', { type: 'button', onclick: () => setzen(undefined) }, 'ändern')));
  }
  const chips = q.werte.map((w) => h('button.chip', { type: 'button', 'aria-pressed': 'false', onclick: () => setzen({ wert: w }) }, wertText(f, w)));
  let eigen = null;
  if (f.art === 'zahl') {
    const feldEl = eingabe(`antwort-${d.id}-${i}`, '', { inputmode: 'decimal', autocomplete: 'off', placeholder: f.einheit ? trf`Zahl in ${f.einheit}` : 'Zahl', 'aria-label': q.frage });
    const ok = () => {
      const z = dezimalLesen(feldEl.value);
      const ganz = !f.ganz || Number.isInteger(z);
      if (z === null || !Number.isFinite(z) || z < f.min || z > f.max || !ganz) { toast(trf`Bitte eine ${f.ganz ? 'ganze ' : ''}Zahl von ${formatZahl(f.min, 2)} bis ${formatZahl(f.max, 2)} eingeben`); return; }
      setzen({ wert: z });
    };
    feldEl.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ok(); } });
    eigen = h('div.tipp-zeile', feldEl, knopf('', ok, { icon: 'haken', label: 'Antwort übernehmen' }));
  }
  const weiter = q.pflicht ? null : h('button.chip', { type: 'button', onclick: () => setzen({ uebersprungen: true }) }, 'Überspringen');
  return h('div.stapel.nachbearbeiten-frage', kopf, chips.length || weiter ? h('div.chips', ...chips, weiter) : null, eigen);
}

function diktatKarte(d, schema, neu) {
  const kopf = h('div.stapel', { style: { gap: '4px' } },
    h('p.klein.leise', { style: { margin: 0 } }, trf`${formatDatum(d.datum, { wochentag: true })}${d.volkId ? trf` · bei ${nr(d.volkId)}` : ''}`),
    h('p', { style: { margin: 0 } }, icon('mikro', 18), ' „', d.sprachtext, '“'));
  const nochNichts = ungespeichert(d);
  const behaltenKnopf = nochNichts ? null : knopf('Gespeichertes behalten', async () => { await behalten(d); toast('Behalten'); neuZeichnen(); }, { icon: 'haken' });
  // Sprachnachricht, zu der noch nichts gespeichert ist: im Sprach-Fenster selbst bearbeiten oder verwerfen
  const eigene = nochNichts ? [
    knopf('Selbst bearbeiten', () => {
      const n = sprachNachrichten().find((x) => x.id === d.nachrichtId);
      import('./sprachpanel.js').then((m) => m.sprachPanelOeffnen({ volkId: d.volkId || null, text: n ? n.text : d.sprachtext, zuhoeren: false, gesprochen: true,
        sprachNachricht: d.nachrichtId, aufgenommen: d.erstellt }));
    }, { icon: 'stift' }),
    knopf('Verwerfen', async () => {
      if (!(await bestaetigen('Sprachnachricht löschen?', trf`„${String(d.sprachtext).slice(0, 120)}“ wird nicht übernommen.`))) return;
      await nachrichtVerwerfen(d.nachrichtId);
      neuZeichnen();
    }, { icon: 'muell' })] : [behaltenKnopf];
  if (d.status === 'fehler') {
    return h('div.karte.stapel', kopf,
      h('div.hinweis', icon('warnung', 20), h('p', nochNichts ? 'Die KI konnte diese Nachricht nicht deuten. Gespeichert ist noch nichts.' : 'Die KI konnte dieses Diktat nicht deuten. Gespeichert ist, was die App am Stand erkannt hat.')),
      h('div.knopfreihe.knopfreihe-voll', ...eigene));
  }
  const antworten = antwortenJe.get(d.id) || [];
  let b;
  try { b = bewerten(d, schema, antworten); } catch (err) {
    return h('div.karte.stapel', kopf, h('p', 'Der Vorschlag der KI passt nicht mehr zu den Völkern.'), h('div.knopfreihe.knopfreihe-voll', ...eigene));
  }
  const offen = b.fragen.filter((q, i) => !antworten[i]).length;
  const pflichtOffen = b.fragen.some((q, i) => q.pflicht && !(antworten[i] && 'wert' in antworten[i]));
  const liste = (zeilen, leerText) => (zeilen.length ? h('ul.klein', { style: { margin: 0, paddingLeft: '20px' } }, zeilen.map((z) => h('li', z))) : h('p.klein.leise', { style: { margin: 0 } }, leerText));
  const gesp = [...b.gesp.eintraege.map((e) => gespeichertZeile(e, schema)), ...b.gesp.aufgaben.filter((a) => a.quelle === 'sprache').map((a) => trf`${nr(a.volkId)} · Erinnerung: ${a.titel}`)];
  let uebernehmenKnopf = null;
  let sperre = null;
  if (b.faulbrut) {
    sperre = h('div.hinweis.hinweis-achtung', icon('warnung', 20), h('div.wachsen.stapel',
      h('p', h('strong', 'Faulbrut-Verdacht: '), 'bitte im Formular erfassen – die KI übernimmt das nicht.'),
      knopf('Durchsicht öffnen', () => gehe(`/erfassen/durchsicht/${(b.pruef.eintraege.find((e) => e.volkIds.length) || { volkIds: [d.volkId] }).volkIds[0] || ''}`), { icon: 'durchsicht' })));
  } else if (b.formular) {
    sperre = h('div.hinweis', icon('info', 20), h('p', 'Eine Behandlung ohne Arzneimittel bitte im Formular erfassen (Bestandsbuch).'));
  } else if (b.gesperrt) {
    sperre = h('div.hinweis', icon('info', 20), h('p', b.gesperrt === 'teils-formular'
      ? 'Ein Teil dieser Nachricht wurde im Formular erfasst. Den Vorschlag bitte selbst übertragen – Übernehmen würde das überschreiben.'
      : 'Die gespeicherten Einträge wurden seit dem Stand geändert (z. B. Charge nachgetragen). Den Vorschlag bitte selbst übertragen – Übernehmen würde das überschreiben.'));
  } else if (nochNichts && !b.pruef.eintraege.length) {
    sperre = h('div.hinweis', icon('info', 20), h('p', 'Die KI hat hier keinen Eintrag erkannt. Bitte selbst bearbeiten oder verwerfen.'));
  } else {
    uebernehmenKnopf = knopf(pflichtOffen || offen ? trf`Erst ${offen === 1 ? 'die Rückfrage' : 'die Rückfragen'} beantworten` : 'Vorschlag übernehmen', async () => {
      if (uebernehmenKnopf.disabled) return;
      uebernehmenKnopf.disabled = true;
      try {
        const rueck = await uebernehmen(d, schema, antwortenJe.get(d.id) || []);
        antwortenJe.delete(d.id);
        toast('Vorschlag übernommen', { aktion: 'Rückgängig', dauer: 8000, beiAktion: () => { rueck().then(neuZeichnen).catch(() => toast('Rückgängig ging nicht')); } });
        neuZeichnen();
      } catch (err) { toast('Nicht übernommen – bitte erneut versuchen'); uebernehmenKnopf.disabled = false; }
    }, { art: 'btn-primaer', icon: pflichtOffen || offen ? 'info' : 'haken' });
    if (pflichtOffen || offen) uebernehmenKnopf.disabled = true;
  }
  const ziel = unklarZiel(d, b.pruef);
  return h('div.karte.stapel', kopf,
    nochNichts ? h('p.klein', { style: { margin: 0 } }, h('strong', 'Noch nichts gespeichert.'), ' Erst „Vorschlag übernehmen“ trägt es ein.')
      : h('div.stapel', { style: { gap: '4px' } }, h('p.klein', { style: { margin: 0 } }, h('strong', 'Gespeichert am Stand')), liste(gesp, 'nichts')),
    h('div.stapel', { style: { gap: '4px' } }, h('p.klein', { style: { margin: 0 } }, h('strong', trf`Vorschlag der KI${d.ki && d.ki.gruendlich ? ' (gründlich)' : ''}`)),
      liste(b.pruef.eintraege.map((e) => vorschlagZeile(e, schema)), 'keine Einträge')),
    nochNichts ? null : b.vergleich.unterschiede.length ? h('div.stapel', { style: { gap: '4px' } }, h('p.klein', { style: { margin: 0 } }, h('strong', 'Unterschiede')),
      liste(unterschiedZeilen(b.vergleich.unterschiede), '')) : h('p.klein', { style: { margin: 0 } }, icon('haken', 16), ' KI sieht es wie gespeichert'),
    b.pruef.unklar.length ? h('p.klein', { style: { margin: 0 } }, h('strong', 'Nicht zugeordnet: '), b.pruef.unklar.map((x) => tr(x)).join(' · '),
      ziel ? trf` – wird beim Übernehmen als Notiz bei ${nr(ziel)} gespeichert.` : ' – bleibt nur im Wortlaut des Diktats.') : null,
    ...b.fragen.map((q, i) => frageBlock(d, q, i, schema, neuZeichnen)),
    sperre,
    h('div.knopfreihe.knopfreihe-voll', uebernehmenKnopf, ...eigene));
}

function selbstKarte(d) {
  const s = d.selbst;
  const liste = (zeilen) => h('ul.klein', { style: { margin: 0, paddingLeft: '20px' } }, (zeilen.length ? zeilen : ['nichts']).map((z) => h('li', z)));
  const am = new Date(s.am).toLocaleString(ORT, { dateStyle: 'short', timeStyle: 'short' });
  let fuss;
  if (s.zurueck) {
    fuss = h('p.klein', { style: { margin: 0 } }, icon('haken', 16), ' Zurückgenommen – es gilt wieder, was am Stand gespeichert wurde.');
  } else {
    const k = knopf('Rückgängig', async () => {
      if (k.disabled) return;
      k.disabled = true;
      try {
        await selbstZuruecknehmen(hole('diktate', d.id) || d);
        toast('Zurückgenommen – das am Stand Gespeicherte gilt wieder');
        neuZeichnen();
      } catch (err) {
        toast(err && err.message === 'geaendert' ? 'Seitdem geändert – bitte die Einträge selbst anpassen' : 'Rückgängig ging nicht');
        k.disabled = false;
      }
    }, { icon: 'zurueck' });
    fuss = h('div.knopfreihe.knopfreihe-voll', k);
  }
  return h('div.karte.stapel', { 'data-selbst': d.id },
    h('p.klein.leise', { style: { margin: 0 } }, trf`${formatDatum(d.datum, { wochentag: true })} · berichtigt ${am}`),
    h('p', { style: { margin: 0 } }, icon('mikro', 18), ' „', d.sprachtext, '“'),
    h('div.stapel', { style: { gap: '4px' } }, h('p.klein', { style: { margin: 0 } }, h('strong', 'Vorher (am Stand gespeichert)')), liste(s.vorher || [])),
    h('div.stapel', { style: { gap: '4px' } }, h('p.klein', { style: { margin: 0 } }, h('strong', 'Jetzt (von der KI berichtigt)')), liste(s.nachher || [])),
    (s.unterschiede || []).length ? h('div.stapel', { style: { gap: '4px' } }, h('p.klein', { style: { margin: 0 } }, h('strong', 'Geändert')), liste(s.unterschiede)) : null,
    fuss);
}

export function ansichtNachbearbeiten() {
  const platz = h('div.stapel', h('p.leise', 'Lade …'));
  kiSchemaLaden().then(async (schema) => {
    const { bestaetigt: n } = await selbstBerichtigen(schema);
    const zuPruefen = diktateZuPruefen().sort((a, b) => (a.erstellt || 0) - (b.erstellt || 0));
    const inArbeit = diktateInArbeit().length;
    const berichtigt = selbstBerichtigte();
    // Angesehen: der Hinweis auf Heute verschwindet (die Liste bleibt 14 Tage zum Zurücknehmen)
    selbstGesehen().catch(() => {});
    platz.replaceChildren(...[
      h('p.klein', { style: { margin: 0 } }, 'Was du am Stand gesprochen hast, hat die KI auf dem Server gedeutet. Hier stehen die Diktate mit Rückfragen oder Abweichungen – und darunter, was die KI berichtigt hat. Sprachnachrichten, die du noch nicht bearbeitet hast, trägt erst „Vorschlag übernehmen“ ein.'),
      n ? h('p.klein', { style: { margin: 0 } }, icon('haken', 16), trf` ${n === 1 ? 'Ein Diktat' : trf`${n} Diktate`} hat die KI genauso verstanden – erledigt.`) : null,
      inArbeit ? h('p.klein', { style: { margin: 0 } }, icon('sync', 16), trf` ${inArbeit === 1 ? 'Ein Diktat wird' : trf`${inArbeit} Diktate werden`} noch auf dem Server gedeutet.`) : null,
      ...(zuPruefen.length ? zuPruefen.map((d) => {
        try { return diktatKarte(d, schema, neuZeichnen); } catch (err) {
          return h('div.karte.stapel', h('p', '„', String(d.sprachtext || ''), '“'), h('p.klein', 'Dieser Vorschlag lässt sich nicht anzeigen.'),
            knopf('Gespeichertes behalten', async () => { await behalten(d); neuZeichnen(); }, { icon: 'haken' }));
        }
      })
        : [h('div.hinweis', icon('haken', 20), h('p', inArbeit ? 'Sonst gibt es gerade nichts nachzubearbeiten.' : 'Alles nachbearbeitet.'))]),
      berichtigt.length ? h('h2.abschnitt-titel', { style: { marginTop: '16px' } }, 'Von der KI berichtigt') : null,
      berichtigt.length ? h('p.klein.leise', { style: { margin: 0 } }, 'Die letzten 14 Tage. Passt etwas nicht, nimm die Berichtigung zurück.') : null,
      ...berichtigt.map((d) => { try { return selbstKarte(d); } catch (err) { return null; } })].filter(Boolean));
  }).catch(() => platz.replaceChildren(h('div.hinweis', icon('warnung', 20), h('p', 'Die Beschreibung der Eintragsarten (ki-schema.json) ließ sich nicht laden.'))));
  return { titel: 'Nachbearbeiten', zurueck: '/mehr', inhalt: platz };
}
