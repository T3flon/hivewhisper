// Fachlogik der Imker-App: reine Funktionen ohne DOM-Zugriff (in Node testbar).
import { KOMMA, ORT, tr, trd, trf } from './i18n.js';

// ---------------------------------------------------------------------------
// Datum
// ---------------------------------------------------------------------------

export function isoDatum(d = new Date()) {
  const j = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const t = String(d.getDate()).padStart(2, '0');
  return `${j}-${m}-${t}`;
}

export function ausIso(iso) {
  const [j, m, t] = iso.split('-').map(Number);
  return new Date(j, m - 1, t, 12);
}

export function addTage(iso, n) {
  const d = ausIso(iso);
  d.setDate(d.getDate() + n);
  return isoDatum(d);
}

export function tageZwischen(vonIso, bisIso) {
  return Math.round((ausIso(bisIso) - ausIso(vonIso)) / 86400000);
}

const MONATE_KURZ = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
export const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WOCHENTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

export function formatDatum(iso, { jahr = true, wochentag = false } = {}) {
  if (!iso) return '';
  const d = ausIso(iso);
  let s = trd`${d.getDate()}. ${MONATE_KURZ[d.getMonth()]}`;
  if (jahr) s += trf` ${d.getFullYear()}`;
  if (wochentag) s = trf`${WOCHENTAGE[d.getDay()]}, ${s}`;
  return s;
}

export function relativesDatum(iso, heute) {
  const n = tageZwischen(heute, iso);
  if (n === 0) return 'heute';
  if (n === 1) return 'morgen';
  if (n === -1) return 'gestern';
  if (n > 1 && n < 7) return trf`in ${n} Tagen`;
  if (n < -1 && n > -14) return trf`vor ${-n} Tagen`;
  return formatDatum(iso, { jahr: ausIso(iso).getFullYear() !== ausIso(heute).getFullYear() });
}

// Liegt (Monat, Tag) des Datums im Bereich [von, bis]? Bereiche als 'MM-TT'.
export function imZeitraum(iso, von, bis) {
  const mt = iso.slice(5);
  return von <= bis ? mt >= von && mt <= bis : mt >= von || mt <= bis;
}

// ---------------------------------------------------------------------------
// Königin
// ---------------------------------------------------------------------------

// Internationaler Farbcode zur Kennzeichnung nach Endziffer des Schlupfjahres.
const KOENIGIN_FARBEN = [
  { name: 'blau', hex: '#2f6fd6', ziffern: [0, 5] },
  { name: 'weiß', hex: '#f4f4f0', ziffern: [1, 6] },
  { name: 'gelb', hex: '#f2c200', ziffern: [2, 7] },
  { name: 'rot', hex: '#d63a2f', ziffern: [3, 8] },
  { name: 'grün', hex: '#2f9d55', ziffern: [4, 9] },
];

export function koeniginFarbe(jahr) {
  const j = Number(jahr);
  if (!Number.isInteger(j) || j < 1900) return null;
  const ziffer = j % 10;
  const f = KOENIGIN_FARBEN.find((x) => x.ziffern.includes(ziffer));
  return { name: f.name, hex: f.hex };
}

// ---------------------------------------------------------------------------
// Stammdaten-Auswahllisten
// ---------------------------------------------------------------------------

export const BEUTEN = ['Zander', 'Deutsch Normalmaß', 'Dadant', 'Langstroth', 'Segeberger', 'Mini Plus', 'Einraumbeute', 'Andere'];
export const RASSEN = ['Carnica', 'Buckfast', 'Dunkle Biene', 'Ligustica', 'Hybrid / unbekannt'];
export const VOLK_HERKUNFT = ['Ableger', 'Schwarm', 'Kunstschwarm', 'Zugekauft', 'Begattungsvolk', 'Andere'];
export const KOENIGIN_HERKUNFT = ['Eigene Nachzucht', 'Gekauft (begattet)', 'Gekauft (unbegattet)', 'Stille Umweiselung', 'Nachschaffung', 'Schwarm', 'Unbekannt'];

export const VOLK_STATUS = {
  aktiv: 'aktiv',
  aufgeloest: 'aufgelöst',
  vereinigt: 'vereinigt',
  eingegangen: 'eingegangen',
  verkauft: 'verkauft',
  abgeschwaermt: 'abgeschwärmt',
};

// D.I.B.-Zuchtrichtlinien: vierstufige Beurteilung, 4 = bester Wert.
export const BEWERTUNGEN = {
  sanftmut: { titel: 'Sanftmut', stufen: { 4: 'sehr sanft', 3: 'sanft', 2: 'nervös', 1: 'bösartig' } },
  wabensitz: { titel: 'Wabensitz', stufen: { 4: 'fest', 3: 'ruhig', 2: 'laufend', 1: 'flüchtig' } },
  schwarmtrieb: { titel: 'Schwarmtrieb', stufen: { 4: 'fehlt', 3: 'leicht lenkbar', 2: 'schwer lenkbar', 1: 'sehr stark' } },
};

export const FUTTERSTAND = { knapp: 'knapp', ausreichend: 'ausreichend', reichlich: 'reichlich' };
export const PLATZ = { ausreichend: 'ausreichend', eng: 'eng – braucht Platz' };

export const WEISELZELLEN = {
  keine: 'keine',
  naepfchen: 'Spielnäpfchen',
  bestiftet: 'bestiftet',
  offen: 'mit Larve',
  verdeckelt: 'verdeckelt',
  nachschaffung: 'Nachschaffungszellen',
};
const SCHWARMZELLEN = ['bestiftet', 'offen', 'verdeckelt'];

// Brutbild und Krankheitszeichen der Durchsicht (Felder brutbild bzw. krankheit[])
export const BRUTBILD = { geschlossen: 'geschlossen', leicht_lueckig: 'leicht lückig', lueckig: 'lückig' };
export const KRANKHEITSZEICHEN = {
  kalkbrut: 'Kalkbrut',
  sackbrut: 'Sackbrut',
  verkrueppelte_fluegel: 'verkrüppelte Flügel (DWV)',
  kotspuren: 'Kotspuren',
  raeuberei: 'Räuberei',
  wachsmotte: 'Wachsmotte',
  faulbrut_verdacht: 'Faulbrut-Verdacht',
  drohnenbruetig: 'drohnenbrütig',
};

export const MASSNAHMEN = {
  honigraum_auf: 'Honigraum aufgesetzt',
  honigraum_ab: 'Honigraum abgenommen',
  erweitert: 'Brutraum erweitert',
  mittelwaende: 'Mittelwände gegeben',
  drohnenrahmen_gegeben: 'Drohnenrahmen gegeben',
  drohnenrahmen_geschnitten: 'Drohnenbrut geschnitten',
  weiselzellen_gebrochen: 'Weiselzellen gebrochen',
  zwischenableger: 'Zwischenableger gebildet',
  ableger_gebildet: 'Ableger gebildet',
  brutwaben_entnommen: 'Brutwaben entnommen',
  futterwaben_gegeben: 'Futterwaben gegeben',
  koenigin_zugesetzt: 'Königin zugesetzt',
  eingeengt: 'Eingeengt / Schied gesetzt',
  vereinigt: 'Vereinigt',
  absperrgitter: 'Absperrgitter eingelegt',
};

// Kurzform für die Auswahl-Chips im Formular
export const MASSNAHMEN_KURZ = {
  honigraum_auf: 'Honigraum auf', honigraum_ab: 'Honigraum ab', erweitert: 'Erweitert', mittelwaende: 'Mittelwände',
  drohnenrahmen_gegeben: 'Drohnenrahmen rein', drohnenrahmen_geschnitten: 'Drohnenbrut geschnitten', weiselzellen_gebrochen: 'Zellen gebrochen',
  zwischenableger: 'Zwischenableger', ableger_gebildet: 'Ableger gebildet', brutwaben_entnommen: 'Brutwaben raus',
  futterwaben_gegeben: 'Futterwaben rein', koenigin_zugesetzt: 'Königin zugesetzt', eingeengt: 'Eingeengt', vereinigt: 'Vereinigt', absperrgitter: 'Absperrgitter',
};

// Vorgeschlagene Wiedervorlagen je Maßnahme (Tage nach der Durchsicht).
export const FOLGEAUFGABEN = {
  weiselzellen_gebrochen: [{ tage: 7, titel: 'Erneut auf Schwarmzellen kontrollieren' }],
  zwischenableger: [{ tage: 7, titel: 'Auf neue Schwarmzellen kontrollieren' }],
  // Die Aufgaben des Ablegers hängen an seinem eigenen Volk (ablegerAufgaben), hier nur das Muttervolk
  ableger_gebildet: [{ tage: 7, titel: 'Muttervolk: auf Nachschaffungs-/Schwarmzellen prüfen' }],
  koenigin_zugesetzt: [{ tage: 7, titel: 'Annahme der Königin prüfen (Stifte vorhanden?)' }],
  drohnenrahmen_gegeben: [{ tage: 18, titel: 'Drohnenrahmen prüfen, verdeckelte Drohnenbrut schneiden' }],
  drohnenrahmen_geschnitten: [{ tage: 18, titel: 'Drohnenrahmen prüfen, verdeckelte Drohnenbrut schneiden' }],
  brutwaben_entnommen: [{ tage: 9, titel: 'Nachschaffungszellen brechen bzw. Weiselrichtigkeit prüfen' }],
};

export function folgeaufgabenFuer(massnahmen = []) {
  const gesehen = new Set();
  const liste = [];
  for (const m of massnahmen) {
    for (const f of FOLGEAUFGABEN[m] || []) {
      if (gesehen.has(f.titel)) continue;
      gesehen.add(f.titel);
      liste.push({ ...f, massnahme: m });
    }
  }
  return liste;
}

// ---------------------------------------------------------------------------
// Ableger: Beweiselung und Zeitleiste des neuen Volkes
// Quelle: LWG Bayern, Merkblatt Ablegerbildung (https://www.lwg.bayern.de/mam/cms06/bienen/dateien/ablegerbildung.pdf):
// begattete Königin nach 1 Woche auf Eilage kontrollieren, unbegattete nach 3 Wochen, Weiselzelle nach 4 Wochen;
// die brutfreie Phase bei Beweiselung mit Weiselzellen für die Varroabehandlung nutzen.
// ---------------------------------------------------------------------------

// mutterkoenigin: die Königin des Muttervolkes zieht in den Ableger (Zwischenableger zur Schwarmvorwegnahme)
export const BEWEISELUNG = { nachschaffung: 'Nachschaffung', reife_zelle: 'reife Weiselzelle', unbegattet: 'unbegattete Königin', begattet: 'begattete Königin', mutterkoenigin: 'Königin des Muttervolkes' };
export const ABLEGER_ARTEN = { ableger: 'Ableger', zwischenableger: 'Zwischenableger', brutableger: 'Brutableger' };
// Herkunft der Königin des Ablegers (Auswahl wie KOENIGIN_HERKUNFT)
export const BEWEISELUNG_HERKUNFT = { nachschaffung: 'Nachschaffung', reife_zelle: 'Eigene Nachzucht', unbegattet: 'Gekauft (unbegattet)', begattet: 'Gekauft (begattet)' };

// Tage nach der Bildung; bis: Ende des Zeitfensters
export const ABLEGER_ZEITPLAN = {
  nachschaffung: [
    { tage: 9, titel: 'Weiselzellen auf 1–2 reduzieren' },
    { tage: 21, bis: 24, titel: 'Brutfrei: Varroabehandlung (z. B. Oxalsäure)' },
    { tage: 28, bis: 30, titel: 'Stifte prüfen (Königin begattet?) und zeichnen' },
  ],
  reife_zelle: [
    { tage: 21, titel: 'Brutfreiheit prüfen – wenn brutfrei: Varroabehandlung (z. B. Oxalsäure)' },
    { tage: 28, titel: 'Eilage prüfen (Königin begattet?) und zeichnen' },
  ],
  unbegattet: [{ tage: 21, titel: 'Eilage prüfen (Königin begattet?) und zeichnen' }],
  begattet: [{ tage: 7, titel: 'Annahme der Königin prüfen (Stifte, keine Nachschaffungszellen?)' }],
  mutterkoenigin: [{ tage: 7, titel: 'Eilage prüfen (legt die Königin wieder?)' }],
};
const RUECKVEREINIGUNG = { tage: 28, titel: 'Zwischenableger: Rückvereinigung mit dem Muttervolk prüfen' };

// Aufgaben des Ablegers ab dem Bildungsdatum: [{ tage, bis?, titel, faellig, faelligBis? }]
export function ablegerAufgaben(beweiselung, datum, { art = 'ableger' } = {}) {
  const plan = [...(ABLEGER_ZEITPLAN[beweiselung] || ABLEGER_ZEITPLAN.nachschaffung), ...(art === 'zwischenableger' ? [RUECKVEREINIGUNG] : [])];
  return plan.map((a) => ({ ...a, faellig: addTage(datum, a.tage), ...(a.bis ? { faelligBis: addTage(datum, a.bis) } : {}) }));
}

// Notiz am Ableger: „Gebildet aus Volk 2 (Frieda): 3 Brut-, 1 Futterwabe; Nachschaffung“
export function ablegerWaben(brutwaben = 0, futterwaben = 0) {
  const b = Number(brutwaben) || 0;
  const f = Number(futterwaben) || 0;
  return b && f ? trf`${b} Brut-, ${f} Futterwabe${f === 1 ? '' : 'n'}` : b ? trf`${b} Brutwabe${b === 1 ? '' : 'n'}` : f ? trf`${f} Futterwabe${f === 1 ? '' : 'n'}` : '';
}

export function ablegerNotiz(mutter, { brutwaben = 0, futterwaben = 0, art = 'ableger', beweiselung = null } = {}) {
  const waben = ablegerWaben(brutwaben, futterwaben);
  // „Volk 2 (Frieda)“ statt „Volk 2 · Frieda“: die Stockkarte trennt Notizen an „ · “
  const kopf = trf`${art === 'zwischenableger' ? 'Zwischenableger' : art === 'brutableger' ? 'Brutableger' : 'Gebildet'} aus Volk ${mutter.nummer}${mutter.name ? trf` (${mutter.name})` : ''}`;
  return trf`${kopf}${waben ? trf`: ${waben}` : ''}${beweiselung && BEWEISELUNG[beweiselung] ? trf`; ${BEWEISELUNG[beweiselung]}` : ''}`;
}

// Aufgaben des Muttervolkes nach der Ablegerbildung, ohne die, die schon offen sind (z. B. aus der Durchsicht
// mit „Ableger gebildet“, bevor das Ablegervolk über „Später“ und die Stockkarte angelegt wurde)
export function mutterAufgabenNachAbleger(aufgaben, mutterId, datum, art = 'ableger') {
  const offen = (titel) => aufgaben.some((a) => a && a.volkId === mutterId && !a.erledigt && !a.geloescht && a.titel === titel && (!a.faellig || a.faellig >= datum));
  return folgeaufgabenFuer([art === 'zwischenableger' ? 'zwischenableger' : 'ableger_gebildet'])
    .filter((f) => !offen(f.titel))
    .map((f) => ({ titel: f.titel, faellig: addTage(datum, f.tage) }));
}

// Begattung unsicher: Die neue Königin muss erst noch begattet werden (Nachschaffung, reife Zelle, unbegattet),
// das Bildungsdatum liegt aber außerhalb der üblichen Ablegerzeit. Richtwert der App, kein fester Stichtag:
// etwa Mitte April bis Ende Juli – danach treiben die Völker die Drohnen ab, davor fliegen oft noch keine.
export const ABLEGER_BEGATTUNG_ZEIT = ['04-15', '07-31'];
export function ablegerBegattungUnsicher(datum, beweiselung) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum || '') || !['nachschaffung', 'reife_zelle', 'unbegattet'].includes(beweiselung)) return null;
  const md = datum.slice(5);
  if (md > ABLEGER_BEGATTUNG_ZEIT[1]) return 'spaet';
  if (md < ABLEGER_BEGATTUNG_ZEIT[0]) return 'frueh';
  return null;
}

// Solange der Ableger nicht als eigenes Volk angelegt ist (Sprach-Panel, Rundgang, „Später“), stehen seine
// Erinnerungen ersatzweise am Muttervolk; ablegerDialog räumt sie ab, sobald das Ablegervolk entsteht.
export const ABLEGER_ERSATZ = [
  { tage: 9, titel: 'Ableger: Weiselzellen auf 1–2 reduzieren' },
  { tage: 21, titel: 'Ableger: brutfrei – Varroabehandlung (z. B. Oxalsäure)' },
  { tage: 28, titel: 'Ableger: Stifte prüfen (Königin begattet?)' },
];

// Offene Ersatz-Erinnerungen des Muttervolkes ab dem Bildungsdatum
export function ablegerErsatzOffen(aufgaben, volkId, datum = null) {
  const titel = new Set(ABLEGER_ERSATZ.map((a) => a.titel));
  return aufgaben.filter((a) => a.volkId === volkId && !a.erledigt && !a.geloescht && titel.has(a.titel) && (!datum || !a.faellig || a.faellig >= datum));
}

// Wiedervorlagen einer Durchsicht: zu Befunden (Schwarmzellen, weisellos) und zu den Maßnahmen.
// Ein Befund entfällt, wenn eine Maßnahme ihn schon mit eigener Kontrolle abdeckt.
export function wiedervorlagenFuer({ massnahmen = [], weiselzellen = null, weiselrichtig = null } = {}) {
  const m = massnahmen || [];
  const befunde = [];
  if (SCHWARMZELLEN.includes(weiselzellen) && !m.some((x) => ['weiselzellen_gebrochen', 'zwischenableger'].includes(x))) {
    befunde.push({ tage: 7, titel: 'Schwarmzellen kontrollieren', befund: 'weiselzellen' });
  }
  if (weiselrichtig === false && !m.includes('koenigin_zugesetzt')) {
    befunde.push({ tage: 7, titel: 'Weiselrichtigkeit prüfen (Stifte?)', befund: 'weiselrichtig' });
  }
  const ersatz = m.includes('ableger_gebildet') ? ABLEGER_ERSATZ.map((a) => ({ ...a, massnahme: 'ableger_gebildet', ersatz: true })) : [];
  return [...befunde, ...folgeaufgabenFuer(m), ...ersatz];
}

// Offene Wiedervorlagen, die eine neue Durchsicht erledigt: Kontrollen aus früheren Durchsichten desselben Volkes,
// fällig bis wenige Tage nach dem Durchsichtsdatum (wer etwas früher nachschaut, hat die Kontrolle trotzdem gemacht).
// Ein Termin „Durchsicht“ ist mit jeder Durchsicht erledigt, eine Befund-Kontrolle nur, wenn die Durchsicht (befund:
// ihre Felder) den Befund erfasst: Schwarmzellen über weiselzellen bzw. gebrochene Zellen, Weiselrichtigkeit über
// weiselrichtig, Stifte oder gesehene Königin.
const DURCHSICHT_KONTROLLEN = new Map([
  ['Durchsicht', () => true],
  ['Schwarmzellen kontrollieren', (b) => schwarmzellenGeprueft(b)],
  ['Erneut auf Schwarmzellen kontrollieren', (b) => schwarmzellenGeprueft(b)],
  ['Auf neue Schwarmzellen kontrollieren', (b) => schwarmzellenGeprueft(b)],
  ['Muttervolk: auf Nachschaffungs-/Schwarmzellen prüfen', (b) => schwarmzellenGeprueft(b)],
  ['Weiselrichtigkeit prüfen (Stifte?)', (b) => typeof b.weiselrichtig === 'boolean' || b.stifte === true || b.koeniginGesehen === true],
]);
function schwarmzellenGeprueft(b) {
  return (b.weiselzellen !== null && b.weiselzellen !== undefined && b.weiselzellen !== '')
    || (b.massnahmen || []).some((m) => ['weiselzellen_gebrochen', 'zwischenableger'].includes(m));
}
export function durchsichtErledigt(aufgaben, volkId, datum, { vorlaufTage = 3, befund = {} } = {}) {
  if (!volkId || !datum) return [];
  const bis = addTage(datum, vorlaufTage);
  return aufgaben.filter((a) => !a.erledigt && !a.geloescht && a.volkId === volkId && a.quelle === 'durchsicht'
    && DURCHSICHT_KONTROLLEN.has(a.titel) && DURCHSICHT_KONTROLLEN.get(a.titel)(befund || {}) && a.faellig && a.faellig <= bis);
}

// Vorwahl „Nächste Durchsicht in Tagen“: bei Schwarmzellen oder Weisellosigkeit und in der Schwarmzeit
// (15.04.–15.07.) 7 Tage, sonst in der Saison (März–September) 14, im Winter keine.
export function durchsichtVorwahl(iso, { weiselzellen = null, weiselrichtig = null } = {}) {
  if (SCHWARMZELLEN.includes(weiselzellen) || weiselrichtig === false) return 7;
  if (!iso) return 0;
  if (imZeitraum(iso, '04-15', '07-15')) return 7;
  return imZeitraum(iso, '03-01', '09-30') ? 14 : 0;
}

export const FUTTERARTEN = ['Zuckerlösung 3:2', 'Zuckerlösung 1:1', 'Sirup (Invertzucker)', 'Futterteig', 'Futterwaben', 'Eigener Honig'];
export const FUTTERZWECK = ['Einfütterung', 'Reizfütterung', 'Notfütterung', 'Ableger / Jungvolk'];
export const TRACHTEN = ['Frühtracht', 'Raps', 'Obstblüte', 'Löwenzahn', 'Robinie', 'Linde', 'Sommertracht', 'Wald', 'Heide', 'Kastanie', 'Blütenhonig'];

// Häufig in Deutschland eingesetzte Varroa-Tierarzneimittel (Vorschlagsliste, frei ergänzbar).
export const ARZNEIMITTEL = [
  { name: 'Ameisensäure 60 % ad us. vet.', wirkstoff: 'Ameisensäure' },
  { name: 'Ameisensäure 85 % ad us. vet.', wirkstoff: 'Ameisensäure' },
  { name: 'Formivar 60', wirkstoff: 'Ameisensäure' },
  { name: 'Formivar 85', wirkstoff: 'Ameisensäure' },
  { name: 'MAQS', wirkstoff: 'Ameisensäure' },
  { name: 'Formicpro', wirkstoff: 'Ameisensäure' },
  { name: 'Oxuvar 5,7 %', wirkstoff: 'Oxalsäure' },
  { name: 'Oxybee', wirkstoff: 'Oxalsäure' },
  { name: 'Dany’s BienenWohl', wirkstoff: 'Oxalsäure' },
  { name: 'VarroMed', wirkstoff: 'Ameisensäure / Oxalsäure' },
  { name: 'Api-Bioxal', wirkstoff: 'Oxalsäure' },
  { name: 'Milchsäure 15 % ad us. vet.', wirkstoff: 'Milchsäure' },
  { name: 'Thymovar', wirkstoff: 'Thymol' },
  { name: 'Apiguard', wirkstoff: 'Thymol' },
  { name: 'ApiLife Var', wirkstoff: 'Thymol' },
];
export const ANWENDUNGEN = ['Verdunster', 'Träufeln', 'Sprühen', 'Verdampfen', 'Streifen', 'Schwammtuch', 'Gel / Schale'];
export const BIOTECHNIK = {
  drohnenbrut: 'Drohnenbrut entnommen',
  brutentnahme: 'Totale Brutentnahme',
  teilentnahme: 'Teilweise Brutentnahme',
  bannwabe: 'Bannwabenverfahren',
  brutpause: 'Brutpause / Königin gekäfigt',
  kunstschwarm: 'Kunstschwarm',
};

export function wirkstoffZuMittel(name) {
  const t = (name || '').toLowerCase();
  const treffer = ARZNEIMITTEL.find((a) => a.name.toLowerCase() === t);
  if (treffer) return treffer.wirkstoff;
  if (t.includes('ameisen') || t.includes('formi') || t.includes('maqs')) return 'Ameisensäure';
  if (t.includes('oxal') || t.includes('oxu') || t.includes('oxy') || t.includes('bioxal')) return 'Oxalsäure';
  if (t.includes('milch')) return 'Milchsäure';
  if (t.includes('thym') || t.includes('apiguard') || t.includes('apilife')) return 'Thymol';
  return '';
}

// ---------------------------------------------------------------------------
// Varroa: Ampelschema nach "Schadschwellenorientiertes Varroamanagement",
// Institut für Bienenkunde und Imkerei der LWG Veitshöchheim (4. Aufl. 2023).
// ---------------------------------------------------------------------------

export const VARROA_QUELLE = 'Schadschwellen nach LWG Bayern, Institut für Bienenkunde und Imkerei: „Schadschwellenorientiertes Varroamanagement“ (2023)';

export const VARROA_METHODEN = {
  gemuell: 'Gemülldiagnose (natürlicher Milbenfall)',
  puderzucker: 'Puderzuckermethode',
  auswaschen: 'Auswaschmethode',
  nachbehandlung: 'Milbenfall nach Behandlung',
};

const PHASEN = [
  {
    id: 'trachtzeit', name: 'Trachtzeit', von: '03-01', bis: '06-30',
    gemuell: { rot: 10, gelb: 5 },
    text: {
      rot: 'Akute Gefahr: vollständige Brutwabenentnahme (Mai) mit Fangwabe im Restvolk; junge Völker medikamentös behandeln.',
      gelb: 'Erhöhter Befallsdruck: Drohnenbrut schneiden, verstärkt Brutwaben für neue Völker entnehmen; junge Völker medikamentös behandeln.',
      gruen: 'Derzeit keine Gefahr: weiter kontrollieren (alle 14 Tage).',
    },
  },
  {
    id: 'sommerpflege_beginn', name: 'Beginn der Sommerpflege', von: '07-01', bis: '08-15',
    gemuell: { rot: 10, gelb: 5 }, prozent: { rot: 5, gelb: 1 },
    text: {
      rot: 'Akute Gefahr: sofortige Brutentnahme kombiniert mit medikamentöser Behandlung oder Fangwabe im Stammvolk.',
      gelb: 'Nach Ende der aktuellen Tracht: Brutentnahme, Bannwabenverfahren oder Behandlung mit Ameisensäure.',
      gruen: 'Nach Trachtende: Brutentnahme, Brutpause oder medikamentöse Behandlung – oder weiter kontrollieren (alle 14 Tage).',
    },
  },
  {
    id: 'sommerpflege_ende', name: 'Ende der Sommerpflege', von: '08-16', bis: '09-30',
    gemuell: { rot: 10, gelb: 5 }, prozent: { rot: 5, gelb: 2 },
    text: {
      rot: 'Akute Gefahr: sofortige Brutentnahme kombiniert mit medikamentöser Behandlung, ggf. Völker vereinigen.',
      gelb: 'Medikamentöse Behandlung mit Ameisensäure.',
      gruen: 'Derzeit keine Gefahr: weiter kontrollieren (alle 14 Tage).',
    },
  },
  {
    id: 'reinvasion', name: 'Reinvasionsphase', von: '10-01', bis: '10-31',
    gemuell: { rot: 10, gelb: 5 },
    text: {
      rot: 'Akute Gefahr: sofortige Brutentnahme kombiniert mit medikamentöser Behandlung.',
      gelb: 'Behandlung mit Ameisensäure; ab Oktober Brutentnahme und Milchsäure-Sprühbehandlung. Varroawetter beachten.',
      gruen: 'Derzeit keine Gefahr: weiter kontrollieren (alle 14 Tage).',
    },
  },
  {
    id: 'restentmilbung', name: 'Restentmilbung / Winter', von: '11-01', bis: '02-29',
    gemuell: { rot: 0.5 },
    text: {
      rot: 'Medikamentöse Restentmilbung durchführen – Voraussetzung ist Brutfreiheit.',
      gruen: 'Keine Restentmilbung nötig.',
    },
  },
];

export function varroaPhase(iso) {
  return PHASEN.find((p) => imZeitraum(iso, p.von, p.bis));
}

// Anzeigewert: eine Nachkommastelle. Liegt der gerundete Wert auf der anderen Seite einer Schwelle als der
// ungerundete (4,95 → „5“ bei Gelb ab 5), zwei Stellen und zur sicheren Seite gerundet: 4,95 bzw. 10,04.
function anzeigeWert(roh, schwellen) {
  const w = Math.round(roh * 10) / 10;
  for (const s of schwellen) {
    if (s === undefined || s === null) continue;
    if ((roh < s) !== (w < s) || (roh > s) !== (w > s)) {
      return roh < s ? Math.floor(roh * 100 + 1e-9) / 100 : Math.ceil(roh * 100 - 1e-9) / 100;
    }
  }
  return w;
}

export function varroaBewertung(e) {
  const phase = varroaPhase(e.datum);
  const methode = e.methode || 'gemuell';
  // Leeres Feld ist keine Null: ohne gezählte Milben keine Ampel
  const milben = e.milben === null || e.milben === undefined || e.milben === '' ? NaN : Number(e.milben);
  // wert: für die Anzeige (meist eine Nachkommastelle, an Schwellen zwei), roh: ungerundet für den Vergleich
  const res = { phase: phase.name, methode, wert: null, roh: null, einheit: '', stufe: null, empfehlung: '' };
  if (!Number.isFinite(milben) || milben < 0) return res;

  if (methode === 'gemuell' || methode === 'nachbehandlung') {
    const tage = Number(e.tage) > 0 ? Number(e.tage) : 1;
    res.roh = milben / tage;
    res.wert = methode === 'gemuell' ? anzeigeWert(res.roh, [phase.gemuell.gelb, phase.gemuell.rot]) : Math.round(res.roh * 10) / 10;
    res.einheit = 'Milben/Tag';
    if (methode === 'nachbehandlung') {
      res.empfehlung = 'Milbenfall während bzw. nach einer Behandlung – dient der Erfolgskontrolle, keine Ampelbewertung.';
      return res;
    }
    const s = phase.gemuell;
    if (res.roh > s.rot) res.stufe = 'rot';
    else if (s.gelb !== undefined && res.roh >= s.gelb) res.stufe = 'gelb';
    else res.stufe = 'gruen';
  } else {
    const gramm = Number(e.gramm) > 0 ? Number(e.gramm) : 50;
    res.roh = (milben * 10) / gramm;
    const s = phase.prozent;
    res.wert = s ? anzeigeWert(res.roh, [s.gelb, s.rot]) : Math.round(res.roh * 10) / 10;
    res.einheit = '% Befall';
    if (!s) {
      res.empfehlung = trf`Für die ${phase.name} sieht das Schema keine Schwelle für die Bienenprobe vor – bitte zusätzlich eine Gemülldiagnose machen.`;
      return res;
    }
    if (res.roh >= s.rot) res.stufe = 'rot';
    else if (res.roh >= s.gelb) res.stufe = 'gelb';
    else res.stufe = 'gruen';
  }
  res.empfehlung = phase.text[res.stufe];
  return res;
}

export const AMPEL_TEXT = { rot: 'akute Gefahr', gelb: 'erhöhter Befall', gruen: 'keine Gefahr' };

// ---------------------------------------------------------------------------
// Auswertungen über die Einträge eines Volkes
// ---------------------------------------------------------------------------

function nachDatumAbsteigend(a, b) {
  return a.datum === b.datum ? (b.erstellt || 0) - (a.erstellt || 0) : a.datum < b.datum ? 1 : -1;
}

export function eintraegeVon(eintraege, volkId) {
  return eintraege.filter((e) => e.volkId === volkId).sort(nachDatumAbsteigend);
}

export function letzter(eintraege, typ, bisIso) {
  return eintraege.filter((e) => e.typ === typ && (!bisIso || e.datum <= bisIso)).sort(nachDatumAbsteigend)[0] || null;
}

// Letzter Eintrag eines Typs mit gesetztem Feld, optional nur eines Volkes bzw. mit Zusatzbedingung
// (zum Vorbelegen neuer Einträge) → { wert, datum } oder null
// Mehrere Einträge am letzten Tag (z. B. Standfütterung): der häufigste Wert, bei Gleichstand der zuletzt angelegte.
// seit: nur Einträge ab diesem Datum (ISO), damit z. B. die Volksstärke vom letzten Herbst nicht im Frühjahr auftaucht.
export function letzterFeldwert(eintraege, typ, feld, { volkId = null, bedingung = null, seit = null } = {}) {
  const liste = eintraege.filter((x) => x.typ === typ && x[feld] !== null && x[feld] !== undefined && x[feld] !== ''
    && (!volkId || x.volkId === volkId) && (!seit || (x.datum || '') >= seit) && (!bedingung || bedingung(x))).sort(nachDatumAbsteigend);
  if (!liste.length) return null;
  const tag = liste.filter((x) => x.datum === liste[0].datum);
  const anzahl = new Map();
  for (const x of tag) anzahl.set(x[feld], (anzahl.get(x[feld]) || 0) + 1);
  const e = tag.reduce((best, x) => (anzahl.get(x[feld]) > anzahl.get(best[feld]) ? x : best), tag[0]);
  return { wert: e[feld], datum: e.datum };
}

// ---------------------------------------------------------------------------
// Gewicht (Stockwaage)
// ---------------------------------------------------------------------------

export const GEWICHT_MIN = 1;
export const GEWICHT_MAX = 150;
export const gewichtPlausibel = (kg) => typeof kg === 'number' && kg >= GEWICHT_MIN && kg <= GEWICHT_MAX;

// Letzte Wägung eines Volkes vor dem Eintrag vor (auch ein noch ungespeicherter { datum }) bzw. bis zum Datum bis
export function letzteWaegung(eintraege, volkId, { vor = null, bis = null } = {}) {
  const frueher = (e) => !vor || (e.id !== vor.id && (e.datum < vor.datum || (e.datum === vor.datum && (e.erstellt || 0) < (vor.erstellt || Infinity))));
  return eintraege.filter((e) => e.typ === 'gewicht' && e.volkId === volkId && Number(e.kg) > 0 && !e.geloescht && frueher(e) && (!bis || e.datum <= bis))
    .sort(nachDatumAbsteigend)[0] || null;
}

// „−1,2 kg seit 12.10.“ (Jahr nur, wenn es vom Bezugsdatum abweicht)
export function gewichtAenderungText(diff, seitIso, bezugIso = seitIso) {
  const [j, m, t] = String(seitIso).split('-').map(Number);
  const wert = Math.round(diff * 10) / 10;
  const datum = trd`${t}.${m}.${String(bezugIso).slice(0, 4) !== String(j) ? j : ''}`;
  return wert === 0 ? trf`unverändert seit ${datum}` : trf`${wert > 0 ? '+' : '−'}${formatZahl(Math.abs(wert))} kg seit ${datum}`;
}

// Aufgaben wie „Futtervorrat wiegen“ oder „Stockwaage ablesen“: Aktion ist das Gewichtsformular
export const WIEGEN_AUFGABE = /wiegen|wägen|wägung|gewicht|waage|\bweigh/i;

// Offene Wiege-Aufgaben eines Volkes, die eine Wägung am datum erledigt (fällig bis eine Woche danach)
export function wiegenErledigt(aufgaben, volkId, datum, { vorlaufTage = 7 } = {}) {
  if (!volkId || !datum) return [];
  const bis = addTage(datum, vorlaufTage);
  return aufgaben.filter((a) => !a.erledigt && !a.geloescht && a.volkId === volkId && WIEGEN_AUFGABE.test(a.titel || '') && (!a.faellig || a.faellig <= bis));
}

// Nächstes aktives Volk am selben Stand. voelker: nach Nummer sortiert (z. B. aktiveVoelker()).
export function naechstesVolkAmStand(voelker, volkId) {
  const i = voelker.findIndex((v) => v.id === volkId);
  if (i < 0) return null;
  const stand = voelker[i].standId || null;
  return voelker.slice(i + 1).find((v) => (v.standId || null) === stand && (!v.status || v.status === 'aktiv')) || null;
}

// Völker nach Stand gruppiert (Stände nach Name, „ohne Stand“ zuletzt); Reihenfolge innerhalb bleibt erhalten.
export function voelkerNachStand(voelker, staende = []) {
  const namen = new Map(staende.map((s) => [s.id, s.name]));
  const gruppen = new Map();
  for (const v of voelker) {
    const id = v.standId && namen.has(v.standId) ? v.standId : null;
    if (!gruppen.has(id)) gruppen.set(id, { standId: id, name: id ? namen.get(id) : 'ohne Stand', voelker: [] });
    gruppen.get(id).voelker.push(v);
  }
  return [...gruppen.values()].sort((a, b) => (!a.standId) - (!b.standId) || a.name.localeCompare(b.name, 'de'));
}

// ---------------------------------------------------------------------------
// Wanderung: wo stand ein Volk an einem Tag?
// ---------------------------------------------------------------------------

function nachDatumAufsteigend(a, b) {
  return a.datum === b.datum ? (a.erstellt || 0) - (b.erstellt || 0) : a.datum < b.datum ? -1 : 1;
}

export function wanderungenVon(eintraege, volkId) {
  return eintraege.filter((e) => e.typ === 'wanderung' && e.volkId === volkId && e.datum).sort(nachDatumAufsteigend);
}

// Die letzte Wanderung bis einschließlich datum bestimmt den Stand. Ohne frühere Wanderung zählt der Ausgangsstand
// der ersten späteren, sonst der Stand des Volkes.
export function standAm(volkId, datum, eintraege = [], volk = null) {
  const w = wanderungenVon(eintraege, volkId);
  const bis = w.filter((e) => e.datum <= datum);
  if (bis.length) return bis[bis.length - 1].nachStandId || null;
  if (w.length) return w[0].vonStandId || null;
  return (volk && volk.standId) || null;
}

// ---------------------------------------------------------------------------
// Abgang (Völkerverlust), Winterbilanz und Höchstbesatz
// ---------------------------------------------------------------------------

export const ABGANG_STATUS = ['eingegangen', 'aufgeloest', 'vereinigt', 'verkauft'];
export const ABGANG_URSACHEN = {
  varroa: 'Varroa',
  weisellos: 'Weisellosigkeit / Drohnenbrütigkeit',
  verhungert: 'verhungert',
  raeuberei: 'Räuberei',
  vergiftung: 'Vergiftung',
  krankheit: 'Krankheit',
  unbekannt: 'unbekannt',
};
export const ABGANG_BEFUNDE = {
  kopfueber: 'Bienen kopfüber in den Zellen',
  kotspuren: 'Kotspuren',
  milben: 'viele Milben auf der Windel',
  keinFutter: 'kein Futter in Sitznähe',
  futterDa: 'Futter vorhanden',
};

// Tag, ab dem ein Volk nicht mehr aktiv ist: statusDatum, sonst der Abgang bzw. die alte Status-Notiz,
// sonst die letzte Änderung des Datensatzes (spätestens da war es weg). Aktive Völker: null.
export function abgangsDatum(v, eintraege = []) {
  if (!v || !v.status || v.status === 'aktiv') return null;
  if (v.statusDatum) return v.statusDatum;
  const e = eintraege.filter((x) => x.volkId === v.id && (x.typ === 'abgang' || (x.typ === 'notiz' && /^Status geändert/.test(x.text || ''))))
    .sort(nachDatumAbsteigend)[0];
  if (e) return e.datum;
  return v.geaendert ? isoDatum(new Date(v.geaendert)) : '0000-01-01';
}

// Gründung: gegruendet, ohne gültiges Datum der Tag, an dem das Volk angelegt wurde (erstellt)
export function gruendungsDatum(v) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v.gegruendet || '')) return v.gegruendet;
  return Number.isFinite(v.erstellt) && v.erstellt > 0 ? isoDatum(new Date(v.erstellt)) : null;
}

// Aktiv an einem Tag: gegründet bis dahin und nicht vorher abgegangen (am Tag des Abgangs zählt es noch)
export function aktivAm(v, datum, eintraege = []) {
  const start = gruendungsDatum(v);
  if (start && start > datum) return false;
  const ende = abgangsDatum(v, eintraege);
  return !ende || ende >= datum;
}

// Winter winterJahr/winterJahr+1: eingewintert = am 1.11. aktiv, ausgewintert = davon am 1.4. noch aktiv.
// Im Winter neu dazugekommene Völker zählen nicht. Verkaufte Völker sind kein Verlust und fallen aus der Quote.
export function winterbilanz(voelker, eintraege, winterJahr) {
  const j = Number(winterJahr);
  const ein = voelker.filter((v) => aktivAm(v, `${j}-11-01`, eintraege));
  const aus = ein.filter((v) => aktivAm(v, `${j + 1}-04-01`, eintraege));
  const abgegeben = ein.filter((v) => !aus.includes(v) && v.status === 'verkauft').length;
  const verluste = ein.length - aus.length - abgegeben;
  const basis = ein.length - abgegeben;
  return {
    winterJahr: j, titel: `${j}/${String(j + 1).slice(2)}`,
    eingewintert: ein.length, ausgewintert: aus.length, verluste, abgegeben,
    quote: basis > 0 ? verluste / basis : null,
  };
}

// Höchstbesatz: größte Zahl gleichzeitig aktiver Völker im Jahr (aus gegruendet und Abgangsdatum)
export function hoechstbesatz(voelker, jahr, eintraege = []) {
  const von = `${jahr}-01-01`;
  const bis = `${jahr}-12-31`;
  const tage = new Set([von]);
  for (const v of voelker) {
    const start = gruendungsDatum(v);
    if (start && start > von && start <= bis) tage.add(start);
  }
  return Math.max(0, ...[...tage].map((d) => voelker.filter((v) => aktivAm(v, d, eintraege)).length));
}

// Meldung an die Tierseuchenkasse NRW: bis 31. Januar, maßgeblich ist der Höchstbesatz, „die im Beitragsjahr
// gehalten werden soll“ (§ 1 TSBekVO NRW, https://recht.nrw.de/system/files/BH/3804-26295.htm).
// Vorschlag: der Höchstbesatz des Vorjahres bzw. die heute aktiven Völker, je nachdem, was größer ist.
// einstellungen.tskGemeldet: Jahr, für das die Meldung als erledigt vermerkt ist.
export function tskHinweis(voelker, eintraege, heute, einstellungen = {}) {
  if (!imZeitraum(heute, '01-01', '01-31')) return null;
  const jahr = Number(heute.slice(0, 4));
  if (String((einstellungen && einstellungen.tskGemeldet) || '') === String(jahr)) return null;
  const vorjahr = hoechstbesatz(voelker, jahr - 1, eintraege);
  const jetzt = voelker.filter((v) => aktivAm(v, heute, eintraege)).length;
  const vorschlag = Math.max(vorjahr, jetzt);
  if (!vorschlag) return null;
  return {
    volkId: null, global: true, id: 'tsk-meldung', jahr, vorschlag,
    stufe: heute.slice(5) >= '01-20' ? 'dringend' : 'hinweis',
    titel: trf`Höchstbesatz ${jahr} an die Tierseuchenkasse melden (NRW: bis 31.1.)`,
    text: trf`Vorschlag: ${vorschlag} ${vorschlag === 1 ? 'Volk' : 'Völker'}. Gemeldet wird die höchste Zahl an Völkern, die du ${jahr} halten willst – Ableger mitgerechnet (${jahr - 1} waren es höchstens ${vorjahr} gleichzeitig).`,
    aktionen: [{ text: 'Als gemeldet vermerken', aktion: 'tsk-gemeldet', icon: 'haken' }, { text: 'Völkerzahlen ansehen', route: '/auswertung', icon: 'diagramm' }],
    // Erledigt wird über „Als gemeldet vermerken“; eine abgehakte Aufgabe wüsste davon nichts
    merken: false,
  };
}

// Ist aktuell ein Honigraum aufgesetzt? Letzte Honigraum-Maßnahme entscheidet.
export function honigraumAktiv(eintraegeVolk) {
  for (const e of [...eintraegeVolk].sort(nachDatumAbsteigend)) {
    if (e.typ === 'ernte' && e.honigraumAb) return false;
    if (e.typ !== 'durchsicht' || !e.massnahmen) continue;
    if (e.massnahmen.includes('honigraum_ab')) return false;
    if (e.massnahmen.includes('honigraum_auf')) return true;
  }
  return false;
}

// Honig und Tierarzneimittel: Hinweise in den Formularen Ernte und Behandlung. Sie sperren nichts – maßgeblich ist die
// Packungsbeilage. Manche Ameisensäure-Mittel verlangen trotz Wartezeit 0, dass Honig erst im Frühjahr nach der
// Behandlung gewonnen wird (z. B. AMO Varroxal 85 %, Gebrauchsinformation, medicines.health.europa.eu).
// → { grund: 'wartezeit', eintrag, frei } (Wartezeit läuft noch, frei: ihr letzter Tag), { grund: 'saison', eintrag }
//   (seit dem 1. März desselben Jahres behandelt) oder null
export function ernteNachBehandlung(eintraegeVolk, datum) {
  if (!datum) return null;
  const liste = eintraegeVolk.filter((e) => e.typ === 'behandlung' && e.art !== 'biotechnisch' && !e.geloescht && e.datum <= datum)
    .sort(nachDatumAbsteigend)
    .map((eintrag) => {
      const ende = eintrag.bis && eintrag.bis > eintrag.datum ? eintrag.bis : eintrag.datum;
      const tage = Number(eintrag.wartezeit) || 0;
      return { eintrag, ende, frei: tage > 0 ? addTage(ende, tage) : null };
    });
  const gesperrt = liste.filter((x) => x.frei && x.frei >= datum).sort((a, b) => (a.frei < b.frei ? 1 : -1))[0];
  if (gesperrt) return { grund: 'wartezeit', eintrag: gesperrt.eintrag, frei: gesperrt.frei };
  const saison = liste.find((x) => x.ende >= `${datum.slice(0, 4)}-03-01`);
  return saison ? { grund: 'saison', eintrag: saison.eintrag } : null;
}

// Honigraum am Tag datum aufgesetzt? Nur Einträge des letzten halben Jahres: Ein im Vorjahr vergessenes „abgenommen“
// soll nicht bei jeder Winterbehandlung warnen.
export function honigraumBeiBehandlung(eintraegeVolk, datum) {
  if (!datum) return false;
  const seit = addTage(datum, -180);
  return honigraumAktiv(eintraegeVolk.filter((e) => e.datum <= datum && e.datum >= seit));
}

export function summe(eintraege, typ, feld, vonIso, bisIso) {
  return eintraege
    .filter((e) => e.typ === typ && (!vonIso || e.datum >= vonIso) && (!bisIso || e.datum <= bisIso))
    .reduce((s, e) => s + (Number(e[feld]) || 0), 0);
}

export function durchschnittBewertung(eintraegeVolk, feld, jahr) {
  const werte = eintraegeVolk
    .filter((e) => e.typ === 'durchsicht' && Number(e[feld]) >= 1 && (!jahr || e.datum.startsWith(String(jahr))))
    .map((e) => Number(e[feld]));
  if (!werte.length) return null;
  return Math.round((werte.reduce((a, b) => a + b, 0) / werte.length) * 10) / 10;
}

// ---------------------------------------------------------------------------
// Empfehlungen ("Was ist zu tun?") je Volk
// ---------------------------------------------------------------------------

const RANG = { dringend: 0, warnung: 1, hinweis: 2 };

// Senkt den Milbenbefall tatsächlich: Arzneimittel oder wirksame biotechnische Verfahren
// (Drohnenbrutschnitt und Teilentnahme zählen nicht)
const WIRKSAME_VERFAHREN = ['brutentnahme', 'brutpause', 'kunstschwarm'];
function wirksameBehandlung(e) {
  return e.typ === 'behandlung' && (e.art !== 'biotechnisch' || WIRKSAME_VERFAHREN.includes(e.verfahren));
}

// Letzte Varroa-Diagnose mit roter oder gelber Ampel, nach der weder wirksam behandelt noch neu gemessen wurde
export function offenerVarroaBefund(eintraegeVolk, heute) {
  const vd = letzter(eintraegeVolk.filter((e) => e.methode !== 'nachbehandlung'), 'varroa', heute);
  if (!vd) return null;
  const b = varroaBewertung(vd);
  if (b.stufe !== 'rot' && b.stufe !== 'gelb') return null;
  const lb = letzter(eintraegeVolk.filter(wirksameBehandlung), 'behandlung', heute);
  if (lb && lb.datum >= vd.datum) return null;
  return { eintrag: vd, bewertung: b, alter: tageZwischen(vd.datum, heute) };
}

export function empfehlungenFuerVolk(volk, eintraegeVolk, heute, einstellungen = {}) {
  // Abgegangenes Volk: nur ein noch nicht gemeldeter Faulbrut-Verdacht bleibt als Alarm stehen
  if (volk.status && volk.status !== 'aktiv') {
    const fb = faulbrutMeldungOffen(volk, eintraegeVolk, heute);
    if (!fb) return [];
    const vereinigt = volk.status === 'vereinigt';
    return [{
      volkId: volk.id, stufe: 'dringend', id: 'faulbrut', abgang: volk.status, verdachtDatum: fb.datum,
      titel: trf`Faulbrut-Verdacht – Volk ${VOLK_STATUS[volk.status] || volk.status}, Meldung offen`,
      text: trf`Der Verdacht bleibt anzeigepflichtig, auch wenn das Volk nicht mehr besteht. Veterinäramt informieren${vereinigt ? ' – das Volk, mit dem vereinigt wurde, kann ebenfalls betroffen sein' : ''}. Beute, Waben, Honig und Geräte bis zur Klärung bienendicht verwahren und nicht weitergeben.`,
      aktionen: [...notfallAktionen(einstellungen).filter((a) => a.href), { text: 'Als gemeldet vermerken', aktion: 'faulbrut-gemeldet', icon: 'haken' },
        ...notfallAktionen(einstellungen).filter((a) => !a.href)],
      // Erledigt wird über „Als gemeldet vermerken“ (wie die TSK-Meldung)
      merken: false,
    }];
  }
  const liste = [];
  const add = (stufe, id, titel, text, aktionen = null) => liste.push({ volkId: volk.id, stufe, id, titel, text, ...(aktionen ? { aktionen } : {}) });
  // Offener Faulbrut-Verdacht: nie zum Vereinigen raten (siehe vereinigenGesperrt)
  const fbVerdacht = faulbrutVerdacht(eintraegeVolk, heute);

  const ds = letzter(eintraegeVolk, 'durchsicht', heute);
  const seitDs = ds ? tageZwischen(ds.datum, heute) : null;
  const schwarmzeit = imZeitraum(heute, '04-15', '07-15');
  const saison = imZeitraum(heute, '03-15', '10-15');

  // Durchsicht-Rhythmus
  if (!ds) {
    if (saison) add('hinweis', 'erste-durchsicht', 'Noch keine Durchsicht erfasst', 'Lege die erste Durchsicht an, damit die App den Zustand des Volkes einschätzen kann.');
  } else if (schwarmzeit && seitDs > 9) {
    add('warnung', 'schwarmkontrolle', `Schwarmkontrolle fällig`, trf`Letzte Durchsicht vor ${seitDs} Tagen. In der Schwarmzeit alle 7–9 Tage kontrollieren.`);
  } else if (saison && !schwarmzeit && seitDs > 21) {
    add('hinweis', 'durchsicht', 'Durchsicht fällig', trf`Letzte Durchsicht vor ${seitDs} Tagen.`);
  }

  if (ds && seitDs <= 14) {
    const m = ds.massnahmen || [];
    // Schwarmstimmung
    if (SCHWARMZELLEN.includes(ds.weiselzellen) && !m.some((x) => ['weiselzellen_gebrochen', 'zwischenableger', 'ableger_gebildet', 'brutwaben_entnommen'].includes(x))) {
      add('dringend', 'schwarmzellen', trf`Schwarmzellen (${WEISELZELLEN[ds.weiselzellen]})`,
        'Das Volk ist in Schwarmstimmung. Zwischenableger oder Ableger bilden bzw. Zellen brechen und nach 7 Tagen erneut kontrollieren.');
    }
    // Weiselrichtigkeit
    const brutsaison = imZeitraum(ds.datum, '03-15', '09-30');
    if (ds.weiselrichtig === false) {
      if (fbVerdacht) {
        add('dringend', 'weisellos', 'Volk weisellos', trf`${VEREINIGEN_GESPERRT}, was mit dem Volk geschieht. Bis dahin nichts aus dem Volk abgeben.`);
        liste[liste.length - 1].ohneVereinigen = true;
      } else add('dringend', 'weisellos', 'Volk weisellos', 'Begattete Königin zusetzen, Weiselzelle geben oder mit einem weiselrichtigen Volk vereinigen.');
    } else if (brutsaison && ds.weiselrichtig !== true && ds.koeniginGesehen === false && ds.stifte === false && ds.offeneBrut === false) {
      add('warnung', 'weiselrichtigkeit', 'Weiselrichtigkeit prüfen', 'Keine Königin, keine Stifte und keine offene Brut gesehen. Bei der nächsten Durchsicht gezielt nach Stiften suchen.');
    }
    // Futter
    if (ds.futter === 'knapp') {
      add('warnung', 'futter', 'Futter knapp', 'Futterwaben geben oder füttern (Futterteig, Zuckerlösung). In trachtloser Zeit droht sonst Hunger.');
    }
    // Platz
    if (ds.platz === 'eng' && !m.some((x) => ['honigraum_auf', 'erweitert', 'mittelwaende', 'ableger_gebildet', 'zwischenableger'].includes(x))) {
      add('warnung', 'platz', 'Volk braucht Platz', 'Erweitern oder Honigraum geben – Platzmangel fördert die Schwarmstimmung.');
    }
  }

  // Amerikanische Faulbrut ist anzeigepflichtig (Verordnung über anzeigepflichtige Tierseuchen; Bienenseuchen-Verordnung).
  // Der Verdacht bleibt über spätere Durchsichten ohne den Befund hinweg stehen (faulbrutVerdacht).
  if (fbVerdacht) {
    add('dringend', 'faulbrut', 'Faulbrut-Verdacht – anzeigepflichtig',
      'Veterinäramt informieren. Keine Waben, Honig oder Geräte abgeben, Volk nicht verstellen, Flugloch einengen (Räuberei vermeiden).',
      notfallAktionen(einstellungen));
  }

  // Gesundheit: Krankheitszeichen und Brutbild der letzten Durchsicht
  if (ds && seitDs <= 60) {
    const zeichen = Array.isArray(ds.krankheit) ? ds.krankheit : [];
    if (seitDs <= 14 && zeichen.includes('drohnenbruetig')) {
      add('warnung', 'drohnenbruetig', 'Volk drohnenbrütig', fbVerdacht
        ? trf`Nur noch Drohnenbrut: Die Königin fehlt oder ist verbraucht. ${VEREINIGEN_GESPERRT}, was mit dem Volk geschieht.`
        : 'Nur noch Drohnenbrut: Die Königin fehlt oder ist verbraucht. Meist bleibt nur Auflösen oder Vereinigen – eine neue Königin wird oft nicht angenommen.');
    }
    if (seitDs <= 14 && zeichen.includes('raeuberei')) {
      add('warnung', 'raeuberei', 'Räuberei', 'Flugloch einengen, kein Futter oder Honig offen stehen lassen, nur abends füttern.');
    }
    if (seitDs <= 14 && zeichen.includes('verkrueppelte_fluegel')) {
      add('hinweis', 'dwv', 'Verkrüppelte Flügel gesehen', 'Zeichen hoher Varroabelastung (Flügeldeformationsvirus). Befall messen und nach der Varroa-Ampel behandeln.');
    }
    const ve = letzter(eintraegeVolk.filter((e) => e.methode !== 'nachbehandlung'), 'varroa', heute);
    const vStufe = ve && tageZwischen(ve.datum, heute) <= 30 ? varroaBewertung(ve).stufe : null;
    if (seitDs <= 30 && ds.brutbild === 'lueckig') {
      if (vStufe === 'rot' || vStufe === 'gelb') {
        add('hinweis', 'varroose', 'Lückiges Brutbild bei hohem Befall', 'Verdacht auf Varroose. Behandlung nach der Varroa-Ampel planen und die Brut auf weitere Krankheitszeichen ansehen.');
      } else {
        add('hinweis', 'brutbild', 'Lückiges Brutbild – Ursache klären', 'Mögliche Ursachen: Varroa, Brutkrankheiten oder eine nachlassende Königin. Befall messen und die Brut auf Krankheitszeichen ansehen.');
      }
    }
    // Kalkbrut in zwei aufeinanderfolgenden Durchsichten, höchstens 60 Tage auseinander (nicht Vorjahr + jetzt)
    const [d1, d2] = eintraegeVolk.filter((e) => e.typ === 'durchsicht' && e.datum <= heute).sort(nachDatumAbsteigend);
    const kalk = (e) => Boolean(e) && Array.isArray(e.krankheit) && e.krankheit.includes('kalkbrut');
    if (kalk(d1) && kalk(d2) && tageZwischen(d2.datum, d1.datum) <= 60) {
      add('hinweis', 'kalkbrut', 'Kalkbrut wiederholt', 'Umweiseln erwägen, Volk trocken und stark halten.');
    }
  }

  // Varroa: ein roter oder gelber Befund bleibt offen, bis wirksam behandelt oder neu gemessen wurde
  const diagnosen = eintraegeVolk.filter((e) => e.methode !== 'nachbehandlung');
  const vd = letzter(diagnosen, 'varroa', heute);
  const letzteBehandlung = letzter(eintraegeVolk.filter(wirksameBehandlung), 'behandlung', heute);
  const offenerBefund = offenerVarroaBefund(eintraegeVolk, heute);
  if (offenerBefund) {
    const { eintrag: ve, bewertung: b, alter } = offenerBefund;
    add(b.stufe === 'rot' ? 'dringend' : 'warnung', 'varroa',
      alter <= 21 ? trf`Varroa: ${String(b.wert).replace('.', KOMMA)} ${b.einheit} (${AMPEL_TEXT[b.stufe]})`
        : trf`Varroa: Befund vom ${ve.datum.slice(8, 10)}.${ve.datum.slice(5, 7)}. noch offen – behandeln oder neu messen`, fbVerdacht ? b.empfehlung.replace(/, ggf\. Völker vereinigen/, '') : b.empfehlung);
  }
  const letzteDiagnoseAlter = vd ? tageZwischen(vd.datum, heute) : Infinity;
  if (imZeitraum(heute, '07-01', '10-31') && letzteDiagnoseAlter > 16) {
    add('hinweis', 'varroa-kontrolle', 'Varroa-Kontrolle fällig', 'Von Juli bis Oktober alle 14 Tage den Befall prüfen (Gemülldiagnose oder Puderzuckermethode).');
  } else if (imZeitraum(heute, '04-15', '06-30') && letzteDiagnoseAlter > 30) {
    add('hinweis', 'varroa-kontrolle', 'Varroa-Kontrolle', 'Auch in der Trachtzeit den natürlichen Milbenfall regelmäßig prüfen.');
  } else if (imZeitraum(heute, '11-15', '01-15')) {
    const winterStart = heute.slice(5) >= '11-01' ? `${heute.slice(0, 4)}-11-01` : `${Number(heute.slice(0, 4)) - 1}-11-01`;
    const wd = vd && vd.datum >= winterStart ? vd : null;
    const wdStufe = wd ? varroaBewertung(wd).stufe : null;
    const winterBehandelt = eintraegeVolk.some((e) => wirksameBehandlung(e) && e.datum >= winterStart && e.datum <= heute);
    if (wd && (wdStufe === 'rot' || wdStufe === 'gelb') && !(letzteBehandlung && letzteBehandlung.datum >= wd.datum)) {
      add('dringend', 'restentmilbung', 'Restentmilbung durchführen', 'Winterdiagnose über 0,5 Milben pro Tag: bei Brutfreiheit behandeln.');
    } else if (!winterBehandelt && wdStufe !== 'gruen') {
      add('hinweis', 'restentmilbung', 'Restentmilbung prüfen', 'Gemülldiagnose machen: über 0,5 Milben pro Tag bei Brutfreiheit behandeln.');
    }
  }

  // Einfütterung
  const ziel = Number(einstellungen.einfuetterungZiel) || 0;
  if (ziel > 0 && imZeitraum(heute, '08-01', '09-30')) {
    const gefuettert = summe(eintraegeVolk, 'fuetterung', 'menge', `${heute.slice(0, 4)}-07-01`, heute);
    if (gefuettert < ziel) {
      add('hinweis', 'einfuetterung', 'Einfütterung', trf`Bisher ${formatZahl(gefuettert)} kg von ${formatZahl(ziel)} kg seit 1. Juli gefüttert.`);
    }
  }

  // Alte Königin
  const kj = Number(volk.koenigin && volk.koenigin.jahr);
  if (kj && Number(heute.slice(0, 4)) - kj >= 3 && imZeitraum(heute, '05-15', '08-15')) {
    add('hinweis', 'koenigin-alt', trf`Königin von ${kj}`, 'Ältere Königinnen lassen nach – Umweiselung mit einer jungen Königin erwägen.');
  }

  return liste.sort((a, b) => RANG[a.stufe] - RANG[b.stufe]);
}

// Erste Telefonnummer aus einem Freitext („Veterinäramt Musterland, Tel. 05551 18-0“, „0 55 51 / 18 0“) für einen
// tel:-Link, sonst ''. Mindestens 6 Ziffern, damit Hausnummern und Postleitzahlen nicht zählen.
function telefonTreffer(text) {
  for (const m of String(text || '').matchAll(/(?:\+|\b0)[\d\s/().-]{4,}\d/g)) {
    const nummer = m[0].replace(/[^\d+]/g, '');
    if (nummer.replace(/\D/g, '').length >= 6) return { nummer, anzeige: m[0].trim().replace(/\s+/g, '\u00a0') };
  }
  return null;
}

export function telefonAus(text) {
  const t = telefonTreffer(text);
  return t ? t.nummer : '';
}

// Dieselbe Nummer so, wie sie im Text steht („05551 18-0“, ohne Zeilenumbruch) – zum Anzeigen neben dem Anruf-Knopf
export function telefonAnzeige(text) {
  const t = telefonTreffer(text);
  return t ? t.anzeige : '';
}

// Faulbrut-Verdacht eines Volkes: die jüngste Durchsicht mit diesem Befund (höchstens 60 Tage alt), auch wenn
// danach Durchsichten ohne den Befund kamen (Kurz-Durchsicht per Sprache). Erst eine Durchsicht, die den Verdacht
// ausdrücklich ausräumt (faulbrutAusgeraeumt, z. B. nach dem Befund des Veterinäramts), beendet ihn. Sonst null.
// frist: Tage, die ein Verdacht ohne neuen Befund offen bleibt (Infinity bei abgegangenen Völkern).
export function faulbrutVerdacht(eintraegeVolk, heute, frist = 60) {
  const liste = eintraegeVolk.filter((e) => e.typ === 'durchsicht' && (!heute || e.datum <= heute)).sort(nachDatumAbsteigend);
  for (const e of liste) {
    if (e.faulbrutAusgeraeumt) return null;
    if (Array.isArray(e.krankheit) && e.krankheit.includes('faulbrut_verdacht')) return !heute || tageZwischen(e.datum, heute) <= frist ? e : null;
  }
  return null;
}

// Vereinigen ist bei offenem Faulbrut-Verdacht gesperrt, nicht nur gewarnt: Mit den Bienen gelangen die Sporen ins
// andere Volk, über das Verdachtsvolk entscheidet das Veterinäramt. Gilt für das aufzulösende Volk (bei abgegangenen
// ohne Frist, wie im Dialog „Volk auflösen“) und für jedes Zielvolk. Liefert die Verdachts-Durchsicht oder null.
export const VEREINIGEN_GESPERRT = 'Bei Faulbrut-Verdacht nicht vereinigen – Veterinäramt entscheidet';
export function vereinigenGesperrt(volk, eintraege, heute) {
  if (!volk) return null;
  const inaktiv = Boolean(volk.status && volk.status !== 'aktiv');
  return faulbrutVerdacht(eintraegeVon(eintraege, volk.id), heute, inaktiv ? Infinity : 60);
}

// Durchsicht mit der Maßnahme „Vereinigt“ und dem Befund Faulbrut-Verdacht: nicht speichern. Ein schon so
// gespeicherter Eintrag (alt) bleibt bearbeitbar.
export function vereinigtBeiFaulbrut(werte, alt = null) {
  const hat = (e, k, x) => Boolean(e) && Array.isArray(e[k]) && e[k].includes(x);
  if (!hat(werte, 'massnahmen', 'vereinigt') || !hat(werte, 'krankheit', 'faulbrut_verdacht')) return false;
  return !(hat(alt, 'massnahmen', 'vereinigt') && hat(alt, 'krankheit', 'faulbrut_verdacht'));
}

// Mögliche Zielvölker einer Vereinigung: aktive andere Völker ohne offenen Faulbrut-Verdacht.
// behalten: das schon gespeicherte Ziel eines bestehenden Abgangs bleibt wählbar (alte Daten).
export function vereinigungsZiele(voelker, eintraege, volkId, heute, behalten = null) {
  return voelker.filter((v) => v.id !== volkId && (!v.status || v.status === 'aktiv') && (v.id === behalten || !vereinigenGesperrt(v, eintraege, heute)));
}

// Abgegangenes Volk (aufgelöst, vereinigt …) mit Faulbrut-Verdacht: der Verdacht verschwindet nicht mit dem Volk.
// Offen, bis die Meldung vermerkt ist (volk.faulbrutGemeldet: Datum der Verdachts-Durchsicht) oder er ausgeräumt ist.
export function faulbrutMeldungOffen(volk, eintraegeVolk, heute) {
  if (!volk || !volk.status || volk.status === 'aktiv') return null;
  const fb = faulbrutVerdacht(eintraegeVolk, heute, Infinity);
  if (!fb || (typeof volk.faulbrutGemeldet === 'string' && volk.faulbrutGemeldet >= fb.datum)) return null;
  return fb;
}

// Aktionen der Faulbrut-Karte: Anruf beim Veterinäramt (ohne Nummer: zu den Einstellungen), BSV, Gesundheitsseite.
// Die Nummer steht sichtbar im Knopf – sie kann auch über Abgleich oder Sicherung gekommen sein.
export function notfallAktionen(betrieb = {}) {
  const vet = telefonAus(betrieb.veterinaeramt);
  const bsv = telefonAus(betrieb.bienensachverstaendiger);
  return [
    vet ? { text: trf`Veterinäramt anrufen (${telefonAnzeige(betrieb.veterinaeramt)})`, href: `tel:${vet}` } : { text: 'Nummer des Veterinäramts eintragen', route: '/einstellungen' },
    bsv ? { text: trf`Bienensachverständige/n anrufen (${telefonAnzeige(betrieb.bienensachverstaendiger)})`, href: `tel:${bsv}` } : null,
    { text: 'Mehr dazu', route: '/gesundheit' },
  ].filter(Boolean);
}

// alleVoelker: auch inaktive Völker (für den Höchstbesatz im Januar); ohne Angabe nur die übergebenen
// Abgegangene Völker aus alleVoelker bringen nur einen offenen Faulbrut-Verdacht mit (empfehlungenFuerVolk).
export function alleEmpfehlungen(voelker, eintraege, heute, einstellungen, alleVoelker = voelker) {
  const tsk = tskHinweis(alleVoelker, eintraege, heute, einstellungen);
  const ids = new Set(voelker.map((v) => v.id));
  const abgegangen = alleVoelker.filter((v) => v && !ids.has(v.id) && v.status && v.status !== 'aktiv');
  return [...voelker, ...abgegangen]
    .flatMap((v) => empfehlungenFuerVolk(v, eintraegeVon(eintraege, v.id), heute, einstellungen))
    .concat(tsk ? [tsk] : [])
    .sort((a, b) => RANG[a.stufe] - RANG[b.stufe]);
}

// ---------------------------------------------------------------------------
// Bestandsbuch (Nachweis über die Anwendung von Tierarzneimitteln)
// ---------------------------------------------------------------------------

// Stand: gab es bis zum Behandlungstag eine Wanderung, gilt deren Ziel (auch bei nachgetragenen Wanderungen
// oder Behandlungen); sonst der beim Eintrag gemerkte, sonst standBei(volkId, datum) bzw. standAm, sonst der aktuelle
export function bestandsbuch(eintraege, voelker, staende, jahr, standBei = null) {
  const vMap = new Map(voelker.map((v) => [v.id, v]));
  const sMap = new Map(staende.map((s) => [s.id, s]));
  const standAmTag = standBei || ((volkId, datum) => standAm(volkId, datum, eintraege, vMap.get(volkId)));
  const standDerBehandlung = (e) => {
    const w = wanderungenVon(eintraege, e.volkId).filter((x) => x.datum <= e.datum).pop();
    if (w) return { id: w.nachStandId || null, name: w.nachStandName || '' };
    if (e.standId) return { id: e.standId, name: e.standName || '' };
    const v = vMap.get(e.volkId);
    return { id: standAmTag(e.volkId, e.datum) || (v && v.standId) || null, name: '' };
  };
  return eintraege
    .filter((e) => e.typ === 'behandlung' && e.art !== 'biotechnisch' && (!jahr || e.datum.startsWith(String(jahr))))
    .sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0))
    .map((e) => {
      const v = vMap.get(e.volkId);
      const stand = standDerBehandlung(e);
      const s = sMap.get(stand.id);
      // Gelöschter Stand: der beim Eintrag bzw. bei der Wanderung gemerkte Name bleibt Nachweis
      const standText = s ? s.name : stand.name;
      return {
        datum: e.datum,
        bis: e.bis || '',
        volk: v ? volkBezeichnung(v) : '–',
        stand: standText,
        mittel: e.mittel || '',
        wirkstoff: e.wirkstoff || wirkstoffZuMittel(e.mittel),
        anwendung: e.anwendung || '',
        menge: e.menge ? trf`${formatZahl(e.menge)} ${e.einheit || ''}`.trim() : '',
        charge: e.charge || '',
        id: e.id,
        chargeFehlt: chargeFehlt(e),
        bezugsquelle: e.bezugsquelle || '',
        beleg: e.beleg || '',
        wartezeit: e.wartezeit === '' || e.wartezeit === undefined || e.wartezeit === null ? '' : trf`${e.wartezeit} Tage`,
        anwender: e.anwender || '',
      };
    });
}

// ---------------------------------------------------------------------------
// Charge später nachtragen
// ---------------------------------------------------------------------------
// Am Bienenstand ist die Chargen-Nr. oft nicht zur Hand: Die Behandlung wird ohne sie gespeichert, eine Aufgabe
// (quelle 'charge', eintragIds) fragt später danach – je Präparat und Behandlungstag eine.

export const CHARGE_QUELLE = 'charge';

// Tierarzneimittel-Behandlung ohne Chargen-Nr. (gehört ins Bestandsbuch)
export function chargeFehlt(e) {
  return Boolean(e) && !e.geloescht && e.typ === 'behandlung' && e.art !== 'biotechnisch' && !String(e.charge ?? '').trim();
}

export function istChargeAufgabe(a) {
  return Boolean(a) && a.quelle === CHARGE_QUELLE && Array.isArray(a.eintragIds);
}

const praeparat = (e) => e.mittel || e.wirkstoff || 'Behandlung';
const chargeSchluessel = (e) => `${praeparat(e).toLowerCase()}|${e.datum}`;

// „Oxuvar 5,7 % vom 29.10.“ (aus einem anderen Jahr mit Jahreszahl)
export function chargeBezug(e, t = isoDatum()) {
  const [j, m, d] = e.datum.split('-');
  return trf`${praeparat(e)} vom ${d}.${m}.${j === t.slice(0, 4) ? '' : j}`;
}

export function chargeFrage(e, t = isoDatum()) {
  return trf`Welche Charge hatte ${chargeBezug(e, t)}?`;
}

// „Völker 1, 2, 3“ bzw. „Volk 1“; volkNummer: id → Nummer (oder null)
export function chargeVoelkerText(eintraege, volkNummer) {
  const n = [...new Set(eintraege.map((e) => volkNummer(e.volkId)).filter((x) => x !== null && x !== undefined && x !== ''))]
    .map(String).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
  return n.length > 1 ? trf`Völker ${n.map((x) => tr(x)).join(', ')}` : n.length ? trf`Volk ${n[0]}` : '';
}

export function chargeAufgabeTitel(eintraege, volkNummer, t = isoDatum()) {
  const wer = chargeVoelkerText(eintraege, volkNummer);
  return trf`Charge nachtragen: ${chargeBezug(eintraege[0], t)}${wer ? trf` (${wer})` : ''}`;
}

function chargeVoelkerFelder(eintraege, volkNummer) {
  const ids = [...new Set(eintraege.map((e) => e.volkId).filter(Boolean))]
    .sort((a, b) => String(volkNummer(a) ?? '').localeCompare(String(volkNummer(b) ?? ''), 'de', { numeric: true }));
  return { volkId: ids.length === 1 ? ids[0] : null, volkIds: ids.length > 1 ? ids : null };
}

// Aufgaben für gerade gespeicherte Behandlungen: je Präparat und Tag eine. Eine noch offene Aufgabe für dasselbe
// Präparat am selben Tag wird ergänzt (z. B. im Rundgang Volk für Volk); schon verknüpfte Einträge bleiben, wie sie sind.
// eintragNach: id → Eintrag (auch Grabsteine). Liefert die zu speichernden Aufgaben (ergänzte mit ihrer id).
export function chargeAufgabenPlanen(gespeichert, aufgaben, eintragNach, volkNummer, t = isoDatum()) {
  const offen = aufgaben.filter((a) => istChargeAufgabe(a) && !a.erledigt && !a.geloescht);
  const verknuepft = new Set(offen.flatMap((a) => a.eintragIds));
  const gruppen = new Map();
  for (const e of gespeichert) {
    if (!chargeFehlt(e) || verknuepft.has(e.id)) continue;
    const k = chargeSchluessel(e);
    if (!gruppen.has(k)) gruppen.set(k, []);
    if (!gruppen.get(k).some((x) => x.id === e.id)) gruppen.get(k).push(e);
  }
  const lebend = (a) => a.eintragIds.map((id) => eintragNach(id)).filter((e) => e && !e.geloescht);
  return [...gruppen.entries()].map(([k, neu]) => {
    const alt = offen.find((a) => { const l = lebend(a).filter(chargeFehlt); return l.length && chargeSchluessel(l[0]) === k; });
    const alle = alt ? [...lebend(alt), ...neu] : neu;
    const daten = { titel: chargeAufgabeTitel(alle, volkNummer, t), eintragIds: [...(alt ? alt.eintragIds : []), ...neu.map((e) => e.id)], ...chargeVoelkerFelder(alle, volkNummer) };
    return alt ? { ...alt, ...daten } : { ...daten, faellig: t, erledigt: false, quelle: CHARGE_QUELLE };
  });
}

// Abgleich einer Charge-Aufgabe mit ihren Behandlungen: null = nichts zu tun, { loeschen: true } (alle Einträge
// gelöscht), sonst die geänderte Aufgabe – erledigt, sobald jede Behandlung eine Charge hat. Noch unbekannte Einträge
// (z. B. nicht abgeglichen) halten die Aufgabe offen.
export function chargeAufgabeAbgleich(a, eintragNach, volkNummer, t = isoDatum()) {
  if (!istChargeAufgabe(a) || a.erledigt || a.geloescht) return null;
  const da = a.eintragIds.map((id) => [id, eintragNach(id)]);
  const unbekannt = da.filter(([, e]) => !e).length;
  const lebend = da.filter(([, e]) => e && !e.geloescht).map(([, e]) => e);
  if (!lebend.length && !unbekannt) return { loeschen: true };
  if (!unbekannt && !lebend.some(chargeFehlt)) return { ...a, erledigt: true, erledigtAm: t };
  if (lebend.length + unbekannt === a.eintragIds.length) return null;
  const ids = da.filter(([, e]) => !e || !e.geloescht).map(([id]) => id);
  const fehlend = lebend.filter(chargeFehlt);
  return { ...a, eintragIds: ids, ...(fehlend.length ? { titel: chargeAufgabeTitel(fehlend, volkNummer, t), ...chargeVoelkerFelder(fehlend, volkNummer) } : {}) };
}

// „Charge 4711“, „Chargennummer 47 11“ ohne weiteren Inhalt (Text schon vorbereitet und Zahlwörter ersetzt)
export function chargeAusSprache(t) {
  const m = String(t).trim().match(/^(?:die )?(?:charge|chargen ?nummer|chargen-nummer|chargen ?nr|ch-b)(?: nummer| nr)?(?: ist| lautet)? ([a-z0-9][a-z0-9 -]{0,39})$/);
  if (!m) return null;
  const v = m[1].trim().replace(/(\d) (?=\d)/g, '$1').replace(/ /g, '-').toUpperCase();
  return /\d/.test(v) ? v : null;
}

// ---------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------

export function volkBezeichnung(v) {
  if (!v) return '';
  return v.name ? trf`Volk ${v.nummer} · ${v.name}` : trf`Volk ${v.nummer}`;
}

export function formatZahl(n, stellen = 1) {
  let x = Number(n);
  if (!Number.isFinite(x)) return '';
  // Was auf null gerundet wird, ohne Vorzeichen: −0,4 °C → „0“ statt „-0“
  if (Math.abs(x) < 0.5 * 10 ** -stellen) x = 0;
  return x.toLocaleString(ORT, { maximumFractionDigits: stellen });
}

// Für Eingabefelder: ohne Tausenderpunkt, damit dezimalLesen() den Wert zurückliest (1725 → „1725“, 17.25 → „17,25“)
export function zahlEingabe(n, stellen = 2) {
  const x = Number(n);
  if (!Number.isFinite(x)) return '';
  return x.toLocaleString(ORT, { maximumFractionDigits: stellen, useGrouping: false });
}

// Dezimalzahl aus einer Texteingabe, Komma oder Punkt („17,2“ → 17.2); leer → null, unlesbar → NaN
export function dezimalLesen(text) {
  const t = String(text ?? '').replace(/[\s%]/g, '').replace(',', '.');
  return t === '' ? null : Number(t);
}

export function naechsteVolkNummer(voelker) {
  const zahlen = voelker.map((v) => parseInt(v.nummer, 10)).filter(Number.isFinite);
  return String(zahlen.length ? Math.max(...zahlen) + 1 : 1);
}
