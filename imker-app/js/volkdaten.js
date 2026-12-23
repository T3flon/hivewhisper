// Angaben über vorhandene Völker in einer Nachricht: „Volk 10, 11, 12 und 13 sind alles Ableger von diesem Jahr,
// alles sind Buckfast, wurden … mit Oxalsäure behandelt“. Herkunft, Rasse und Jahr der
// Königin gehören in die Volkdaten, nicht als Notiz-Bruchstück zur Behandlung. Rein und ohne DOM.

import { vorbereiten, zahlenNormalisieren, volkListenVorbereiten, voelkerFinden } from './sprachbefehle.js';
import { RASSE } from './volkneu.js';

const VERB = '(?:sind|ist|waren|war|alles|alle|beide)';
// „ein“ ist nach zahlenNormalisieren eine 1
const FUELL = '(?: (?:alles|alle|beide|jeweils|ein|eine|einen|1|auch|nur|wohl|übrigens|reine?|reinrassige?))*';
// Hinter der Angabe darf im Satzteil höchstens „von diesem Jahr“, „aus Volk 2“, „gewesen“ stehen
const ENDE = '(?: (?:von|aus|vom|seit) (?:\\S+ ?){1,3}| gewesen| von \\d{4})?\\s*$';
const HERKUNFT = [
  [/kunstschw(?:arm|ärme)/u, 'Kunstschwarm'],
  [/(?:natur)?schw(?:arm|ärme)/u, 'Schwarm'],
  [/(?:zwischen|brut|flug)?ableger/u, 'Ableger'],
  [/begattungsv(?:olk|ölker)/u, 'Begattungsvolk'],
  [/(?:zu)?gekauft/u, 'Zugekauft'],
];
const HERKUNFT_RE = new RegExp(` ${VERB}${FUELL} ((?:kunst|natur)?schw(?:arm|ärme)|(?:zwischen|brut|flug)?ableger|begattungsv(?:olk|ölker)|(?:zu)?gekauft)${ENDE}`, 'u');
const RASSE_WORT = '(?:carnica|karnika|carnika|karnica|buckfast|bockfast|buckfest|dunkle biene|mellifera|ligustica|italiener|hybrid)';
const RASSE_RE = new RegExp(` (?:${VERB}|rasse|königin(?:nen)?)${FUELL} (${RASSE_WORT})${ENDE}`, 'u');
const JAHR_RE = new RegExp(` königin(?:nen)?(?: \\S+){0,3}? (?:von|aus|jahrgang|jahr) ((?:19|20)\\d\\d)(?: (?:carnica|buckfast|gezeichnet|markiert))?\\s*$`, 'u');
const DIESES_JAHR = / (?:von|aus) (?:diesem|dem) jahr\b| diesjährig/u;

function teilDeuten(tt, heute) {
  const f = {};
  const h = tt.match(HERKUNFT_RE);
  if (h) for (const [re, wert] of HERKUNFT) if (re.test(h[1])) { f.herkunft = wert; break; }
  const r = tt.match(RASSE_RE);
  if (r) for (const [re, wert] of RASSE) if (re.test(` ${r[1]}`)) { f.rasse = wert; break; }
  const j = tt.match(JAHR_RE);
  if (j) f.jahr = Number(j[1]);
  // „Ableger von diesem Jahr“: Volk und Königin sind von diesem Jahr
  else if (f.herkunft && DIESES_JAHR.test(tt)) f.jahr = Number(String(heute).slice(0, 4));
  return f;
}

export function volkDatenLabel(f) {
  return [f.herkunft, f.jahr ? `Königin ${f.jahr}` : null, f.rasse].filter(Boolean).join(', ');
}

/**
 * @returns {null | { daten: [{ volkIds, felder: { herkunft?, rasse?, jahr? } }], rest: string }}
 *   rest: der Text ohne diese Angaben (für Einträge und KI)
 */
export function volkDatenFinden(rohtext, { voelker = [], staende = [], heute, volkId = null, formular = null } = {}) {
  const roh = String(rohtext || '');
  if (!roh.trim() || formular) return null;
  const daten = [];
  const saetze = roh.split(/(?<=[.!?;])\s+/);
  const neu = saetze.map((satz) => {
    const t = zahlenNormalisieren(vorbereiten(volkListenVorbereiten(satz, voelker)));
    const ids = voelkerFinden(t, voelker, { staende, volkId }).ids;
    if (!ids.length) return satz;
    const felder = {};
    const teile = satz.split(',');
    const bleiben = [];
    for (const teil of teile) {
      const tt = zahlenNormalisieren(vorbereiten(teil));
      const f = teilDeuten(tt, heute);
      if (!Object.keys(f).length) { bleiben.push(teil); continue; }
      Object.assign(felder, Object.fromEntries(Object.entries(f).filter(([k]) => felder[k] === undefined)));
      // Steht der Volkbezug im selben Satzteil („12 und 13 sind alles Ableger“), bleibt er stehen
      const m = teil.match(/^(.*?)(?:\s|^)(?:sind|ist|waren|war|alles|alle|beide|rasse|königin)(?=\s)/iu);
      if (m && /\d|volk/iu.test(m[1])) bleiben.push(m[1]);
    }
    if (!Object.keys(felder).length) return satz;
    daten.push({ volkIds: ids, felder });
    let s = bleiben.join(',').replace(/\s*,\s*$/, '').trim();
    // Bleibt nur der Volkbezug („Volk 2“), fällt der Satz ganz weg
    if (/^(?:(?:volk|völker|voelker|nummer|nr|und|sowie|bei|\d+[a-z]?)[\s,.]*)*$/iu.test(s)) s = '';
    if (s && !/[.!?;]$/.test(s) && /[.!?;]$/.test(satz.trim())) s += '.';
    return s;
  });
  if (!daten.length) return null;
  return { daten, rest: neu.filter((s) => s && s.trim()).join(' ').replace(/\s+/g, ' ').trim() };
}

// Neuer Stand eines Volkes (für speichere) – Königin-Angaben werden ergänzt, nicht ersetzt
export function volkMitDaten(volk, felder) {
  const v = { ...volk, koenigin: { ...(volk.koenigin || {}) } };
  if (felder.herkunft) v.herkunft = felder.herkunft;
  if (felder.rasse) v.koenigin.rasse = felder.rasse;
  if (felder.jahr) v.koenigin.jahr = felder.jahr;
  return v;
}
