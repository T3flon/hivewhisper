// Längere Sprachnachricht am Stock in Einträge je Volk und Thema zerlegen – ohne dass Gesagtes verloren geht.
// Reine Funktionen ohne Browser-Abhängigkeit.
//
// nachrichtDeuten('Volk 1 wiegt 32 Kilo, Königin gesehen, ruhig. Volk 2 28 Kilo, Futter knapp.', { voelker, heute })
//   → { aktion: 'mehrere', abschnitte: [{ volkIds: ['…'], eintraege: [{ typ: 'gewicht', felder: { kg: 32 } },
//        { typ: 'durchsicht', felder: { koeniginGesehen: true, notiz: 'Ruhig' }, rest: ['ruhig'] }] }, …] }
//
// Ein Volkbezug („Volk 3“, „Völker 1 und 2“, ein Volkname am Satzanfang, „alle Völker“, „alle am Stand …“) beginnt
// einen Abschnitt, alles danach gehört zu diesem Volk. „aus Volk 2“, „mit Volk 5“ nennen ein Volk nur als Gegenstand.
// Satzzeichen und Sprechpausen (das Sprach-Fenster setzt dort einen Punkt) trennen die Teilsätze; ein Teilsatz kann
// mehrere Themen enthalten. Welche Wörter ein Thema verbraucht, zeigt die Probe: Ändert das Weglassen eines Wortes das
// Ergebnis, gehört es dazu. Was übrig bleibt (ohne Füllwörter), wird Notiz – im Zweifel lieber Notiz als geraten.
// Eine Nachricht mit einem Volk und einem Thema ergibt genau das Ergebnis von parseBefehl, nur mit dem Rest als Notiz.

import { volkNeuBefehl } from './volkneu.js';
import { volkDatenFinden } from './volkdaten.js';
import {
  parseBefehl, PARSER, vorbereiten, zahlenNormalisieren, volkListenVorbereiten, voelkerFinden, ordinalDatum, grossAnfang,
  notizLabel, typErkennen, durchsichtFelder, datumFinden, aufgabenTitel, faelligkeit,
  BEHANDLUNGS_WORT, DIAGNOSE_WORT, DURCHGEFUEHRT, GEPLANT_WORT, GEWICHT_WORT,
} from './sprachbefehle.js';

// Reihenfolge der Themen (auch Vorrang bei Gleichstand)
const REIHE = ['behandlung', 'varroa', 'fuetterung', 'ernte', 'gewicht', 'durchsicht'];
const aktiv = (v) => !v.status || v.status === 'aktiv';

// Satzzeichen am Wortende trennt Teilsätze; Ordnungszahl oder Datum („20.“, „12.10.“) nicht
const GRENZE = /[.,;:!?…]["“”»)]*$/;
const ANSCHLUSS = new Set(['dann', 'danach', 'außerdem', 'ausserdem', 'anschließend', 'zusätzlich', 'ansonsten', 'sonst', 'weiterhin']);
const NOTIZ_WORT = /^(?:notiz|bemerkung|anmerkung|kommentar)$/;
const AUFGABE_WORT = / (?:erinnere?|erinner|erinnerung|aufgabe|todo|nicht vergessen|denk daran)\b/;

// Füllwörter zählen nie als Rest; am Rand eines Rests fallen sie weg („und ruhig“ → „ruhig“)
// (am Ende eines Rests nur Bindewörter, damit „Pollenwabe gegeben“ ganz bleibt)
const BINDEWORT = new Set(['und', 'oder', 'aber', 'auch', 'noch', 'dann', 'danach', 'außerdem', 'ausserdem', 'anschließend',
  'zusätzlich', 'ansonsten', 'sonst', 'weiterhin', 'also', 'so', 'ja', 'mal', 'eben', 'halt', 'jetzt', 'nun', 'heute', 'gestern',
  'vorgestern', 'gerade', 'schon', 'bereits', 'wieder', 'nochmal', 'insgesamt', 'etwa', 'ungefähr', 'circa', 'ca', 'rund', 'äh',
  'ähm', 'öhm', 'hm', 'okay', 'ok', 'deshalb', 'daher', 'darum', 'deswegen']);
const FUELLWORT = new Set([...BINDEWORT, 'mit', 'bei', 'beim', 'im', 'in', 'am', 'an', 'auf', 'für', 'von', 'vom', 'zu', 'zum', 'zur',
  'aus', 'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'ist', 'sind', 'war', 'waren', 'hat',
  'haben', 'hatte', 'habe', 'hab', 'wurde', 'wurden', 'wird', 'es', 'er', 'sie', 'ich', 'wir', 'man', 'da', 'hier', 'volk', 'völker',
  'voelker', 'besetzt', 'gegeben', 'gebildet', 'gemacht', 'durchgeführt', 'erledigt', 'gesehen', 'festgestellt', 'entdeckt', 'gefunden',
  'beobachtet', 'vorhanden', 'alle', 'alles', 'beide', 'jeweils']);
// Ungefähr-Wörter vor einer verbrauchten Zahl gehören zu ihr („knapp 30 Kilo“)
const BEGLEITER = new Set(['etwa', 'ungefähr', 'circa', 'ca', 'rund', 'knapp', 'gut', 'fast', 'über', 'unter', 'genau', 'mehr', 'weniger', 'als', 'so', 'nur', 'bloß', 'immerhin', 'noch', 'schon', 'je', 'jeweils']);
// Einheit hinter einer verbrauchten Zahl gehört zu ihr, auch wenn das Thema sie nicht braucht („wiegt 32 Kilo“)
const EINHEIT = new Set(['kilo', 'kg', 'kilogramm', 'gramm', 'g', 'liter', 'l', 'milliliter', 'ml', 'prozent', '%']);
// Präposition vor einem Volkbezug: das Volk ist Gegenstand, kein neuer Abschnitt
const OBJEKT = new Set(['aus', 'an', 'von', 'vom', 'mit', 'zu', 'zum', 'nach', 'in', 'ins', 'wie', 'gegen', 'als']);

const FUETTER_WORT = / (?:gefüttert|fütterung|füttern|futter gegeben|eingefüttert|futterteig|sirup|zuckerwasser|zuckerlösung|zucker|fondant|apifonda|ambrosia|apiinvert|futtersirup)\b/;
const HONIGSORTE = '(?:honig|rapshonig|raps|linde|lindenhonig|blütenhonig|waldhonig|sommertracht|frühtracht|akazie|robinie|heide|kastanie|löwenzahn|obstblüte)';
const ERNTE_WORT = new RegExp(` (?:ernte|geerntet|geschleudert|honigernte|abgeerntet)\\b| \\d+(?:\\.\\d+)? ?(?:kilogramm|kilo|kg) ${HONIGSORTE}\\b`);
const DURCHSICHT_WORT = / (?:durchsicht|durchgesehen|kontrolle|kontrolliert|nachgeschaut)\b/;
// „Volk 2 28 Kilo“: Kilozahl direkt hinter dem Volk – ein Gewicht, wenn die Nachricht sonst schon eines nennt, die Zahl
// für eine Beute passt (ab 10 kg) und kein Futter oder Honigraum gemeint ist („5 Kilo Zucker“, „12 Kilo Honigraum“)
const KILO_ANFANG = /^ (?:(?:etwa|ungefähr|circa|ca|rund|knapp|gut|fast|so) )?(\d+(?:\.\d+)?) ?(?:kilogramm|kilo|kg)\b(?! (?:honigr[aä]u|zarge|mittelw|brutraum))/;
const KILO_BEUTE_MIN = 10;

// Wörter, an denen eine Zahl hängt (nächstes Stichwort gewinnt): „wiegt 30 kg, 5 kg Futterteig“
const ANKER = {
  behandlung: /^(?:behandelt|behandlung|ameisensäure|oxalsäure|milchsäure|thymol|formivar|maqs|oxuvar|oxybee|varromed|bioxal|thymovar|apiguard|geträufelt|verdampft|sublimiert|gesprüht|eingesetzt|eingelegt|aufgelegt|ml|milliliter|charge|streifen)$/,
  varroa: /^(?:milben?|milbenfall|tote|tage|tagen|tag|gemüll|windel|varroa|puderzucker)$/,
  fuetterung: /^(?:gefüttert|fütterung|füttern|eingefüttert|futterteig|teig|sirup|zuckerwasser|zuckerlösung|zucker|fondant|apifonda|ambrosia|apiinvert|futtersirup|liter|l)$/,
  ernte: new RegExp(`^(?:ernte|geerntet|geschleudert|honigernte|abgeerntet|wassergehalt|${HONIGSORTE.slice(3, -1)})$`),
  gewicht: /^(?:wiegt|wiegen|gewogen|gewicht|stockgewicht|gesamtgewicht|stockwaage|waage|schwer)$/,
  durchsicht: /^(?:waben|wabe|wabengassen|gassen|brutwaben|brutwabe|rähmchen|besetzte|volle)$/,
};
// Stichwörter, die nur das Thema wählen; sie gehören zum Eintrag, auch wenn ein anderes Wort das Thema schon trägt
const TYPWORT = {
  durchsicht: /^(?:durchsicht|durchgesehen|kontrolle|kontrolliert|nachgeschaut)$/,
  varroa: /^(?:varroa|varroakontrolle|diagnose|gemülldiagnose|gemüll|windel|kontrolle|gezählt)$/,
  behandlung: /^(?:behandlung|behandelt|behandeln|eingehängt|eingesetzt|eingelegt|geträufelt|verdampft|sublimiert|aufgelegt|gesprüht)$/,
  fuetterung: /^(?:fütterung|gefüttert|füttern|eingefüttert)$/,
  ernte: /^(?:ernte|geerntet|geschleudert|honigernte|abgeerntet)$/,
  gewicht: /^(?:gewicht|wiegt|wiegen|gewogen|stockwaage|waage|schwer)$/,
};

const ZAHL_WORT = /^\d+(?:\.\d+)?(?:kg|g|l|ml)?$/;

// Präparate, die parseBefehl nicht kennt, und Streifen: im Mehrfach-Pfad eine Behandlung (Bestandsbuch),
// nie still eine Notiz
const PRAEPARATE = [[/ apivar\b/, 'Apivar', 'Amitraz'], [/ bayvarol\b/, 'Bayvarol', 'Flumethrin'], [/ poly ?var\b/, 'PolyVar Yellow', 'Flumethrin'], [/ perizin\b/, 'Perizin', 'Coumaphos']];
const PRAEPARAT_WORT = / (?:apivar|bayvarol|poly ?var|perizin|(?:varroa)?streifen)\b/;
function behandlungFelder(t) {
  const res = PARSER.behandlung(t);
  const p = res.felder.art === 'arzneimittel' && !res.felder.mittel && !res.felder.wirkstoff && PRAEPARATE.find(([re]) => re.test(t));
  return p ? { ...res, felder: { ...res.felder, mittel: p[1], wirkstoff: p[2] }, erkannt: [p[1], ...res.erkannt] } : res;
}
// Futter, das parseBefehl nicht kennt: Fondant wie Futterteig, Fertigsirup wie Sirup; „Zucker“ bleibt als Notiz stehen
const FUTTER_MARKEN = [[/ (?:apifonda|fondant)\b/, 'Futterteig'], [/ (?:ambrosia|apiinvert|futtersirup)\b/, 'Sirup (Invertzucker)']];
function fuetterungFelder(t) {
  const res = PARSER.fuetterung(t);
  const m = !res.felder.futterart && FUTTER_MARKEN.find(([re]) => re.test(t));
  return m ? { ...res, felder: { ...res.felder, futterart: m[1] }, erkannt: [...res.erkannt, m[1]] } : res;
}
const PARSER_HIER = { ...PARSER, behandlung: behandlungFelder, fuetterung: fuetterungFelder };
// Zeichen der Amerikanischen Faulbrut ohne das Wort selbst
const FAULBRUT_ZEICHEN = / streichholz\S*(?: \S+){0,2} positiv\b|(?<! nicht| kein| keine) fadenzieh| riecht faul/;

// Zahl direkt am Gewichtswort („wiegt nur noch 18 Kilo“, „Stockwaage 30“, „22 Kilo schwer“): fest beim Gewicht,
// nie Futter- oder Erntemenge – auch nicht, wenn ein Futterwort näher steht
const GEWICHT_VOR = /^(?:wiegt|wiegen|gewogen|gewicht|stockgewicht|gesamtgewicht|stockwaage|waage)$/;
const GEWICHT_BEGLEITER = new Set([...BEGLEITER, 'jetzt', 'zeigt', 'ist', 'sind', 'beträgt', 'bei', 'mit', 'auf']);
function gewichtZahlen(toks) {
  const fest = new Set();
  toks.forEach((x, k) => {
    if (x.ref || !ZAHL_WORT.test(x.norm)) return;
    let j = k - 1;
    while (j >= 0 && !toks[j].ref && !toks[j].grenze && GEWICHT_BEGLEITER.has(toks[j].norm)) j -= 1;
    const vorn = j >= 0 && !toks[j].ref && !toks[j].grenze && GEWICHT_VOR.test(toks[j].norm);
    const e = toks[k + 1] && !x.grenze && EINHEIT.has(toks[k + 1].norm) ? k + 1 : k;
    const hinten = toks[e + 1] && !toks[e].grenze && toks[e + 1].norm === 'schwer';
    if (vorn || hinten) fest.add(k);
  });
  return fest;
}

// ---------------------------------------------------------------------------
// Wörter und Volkbezüge
// ---------------------------------------------------------------------------

function woerterAus(text) {
  const woerter = [];
  for (const m of String(text).matchAll(/\S+/g)) {
    const orig = m[0];
    const norm = vorbereiten(zahlenNormalisieren(vorbereiten(orig))).trim();
    const grenze = GRENZE.test(orig) && !/^\d{1,2}\.(?:\d{1,2}\.)?$/.test(orig);
    // Gedankenstrich und Ähnliches: nur Grenze
    if (!/[\p{L}\d]/u.test(norm)) {
      if (woerter.length) woerter[woerter.length - 1].grenze = true;
      continue;
    }
    // „AFB“, „EFB“, „Faul-Brut“ wie „Faulbrut“ (Faulbrut-Verdacht nie still als Notiz)
    woerter.push({ orig, norm: norm.replace(/^(?:afb|efb|faul-brut)(?=-|$)/, 'faulbrut'), grenze });
  }
  for (let i = 0; i + 1 < woerter.length; i += 1) {
    const [a, b] = [woerter[i], woerter[i + 1]];
    if (a.norm === 'faul' && /^brut/.test(b.norm) && !a.grenze) woerter.splice(i, 2, { orig: `${a.orig} ${b.orig}`, norm: `faul${b.norm}`, grenze: b.grenze });
  }
  // „zwei komma fünf“ → 2.5
  for (let i = 0; i + 2 < woerter.length; i += 1) {
    const [a, k, b] = woerter.slice(i, i + 3);
    if (/^\d+$/.test(a.norm) && k.norm === 'komma' && /^\d+$/.test(b.norm) && !a.grenze && !k.grenze) {
      woerter.splice(i, 3, { orig: `${a.orig} ${k.orig} ${b.orig}`, norm: `${a.norm}.${b.norm}`, grenze: b.grenze });
    }
  }
  zahlKorrekturen(woerter);
  return woerter;
}

// Korrektur („nee“, „nein“, „ich meine“, „Quatsch“, „Korrektur“): „30 Kilo, nee, 31“ → „31 Kilo“, „Volk 2 nee 3“ → „Volk 3“
const KORREKTUR = new Set(['nee', 'nein', 'quatsch', 'korrektur', 'korrigiere', 'falsch', 'sorry', 'pardon', 'meine', 'mein', 'meinte']);
const KORREKTUR_FUELL = new Set(['ich', 'also', 'doch', 'sondern', 'auch', 'äh', 'ähm', 'ähh', 'öh', 'öhm', 'hm', 'hmm']);
const istKorrektur = (luecke) => luecke.some((w) => KORREKTUR.has(w.norm)) && luecke.every((w) => KORREKTUR.has(w.norm) || KORREKTUR_FUELL.has(w.norm));
const ZAHL_NORM = /^\d+(?:\.\d+)?$/;
const ohneZeichen = (orig) => orig.replace(/[.,;:!?…"“”»)]+$/, '');
function zahlKorrekturen(woerter) {
  for (let i = 0; i < woerter.length; i += 1) {
    if (!ZAHL_NORM.test(woerter[i].norm)) continue;
    const e = woerter[i + 1] && !woerter[i].grenze && EINHEIT.has(woerter[i + 1].norm) ? i + 1 : i;
    let j = e + 1;
    while (j < woerter.length && (KORREKTUR.has(woerter[j].norm) || KORREKTUR_FUELL.has(woerter[j].norm))) j += 1;
    const neu = woerter[j];
    if (!neu || !ZAHL_NORM.test(neu.norm) || !istKorrektur(woerter.slice(e + 1, j))) continue;
    const neuE = woerter[j + 1] && !neu.grenze && EINHEIT.has(woerter[j + 1].norm) ? woerter[j + 1] : null;
    if (e > i && neuE && neuE.norm !== woerter[e].norm) continue;
    // Ohne eigene Einheit gilt die der korrigierten Zahl
    const ersatz = e > i && !neuE
      ? [{ ...neu, orig: ohneZeichen(neu.orig), grenze: false, korrigiert: true }, { ...woerter[e], orig: ohneZeichen(woerter[e].orig) + neu.orig.slice(ohneZeichen(neu.orig).length), grenze: neu.grenze }]
      : [{ ...neu, korrigiert: true }];
    woerter.splice(i, j + 1 - i, ...ersatz);
  }
}

function textMitPositionen(woerter) {
  let s = ' ';
  const pos = [];
  for (const w of woerter) { pos.push(s.length); s += `${w.norm} `; }
  return { s, pos };
}

// Volkbezüge mit Wortbereich [von, bis) – Gruppen („alle …“), einzelne Völker und Namen am Satzanfang
function bezuegeFinden(woerter, voelker, staende, volkId) {
  const { s, pos } = textMitPositionen(woerter);
  // Bei gleicher Nummer zählt das aktive Volk (ein aufgelöstes kann dieselbe Nummer tragen)
  const sortiert = [...voelker].sort((a, b) => Number(aktiv(b)) - Number(aktiv(a)));
  const aktive = voelker.filter(aktiv);
  const bereiche = [];
  let maske = s;
  const blenden = (a, b) => { maske = maske.slice(0, a) + maske.slice(a, b).replace(/\S/g, '_') + maske.slice(b); };
  const dazu = (a, b, extra) => { bereiche.push({ a, b, ids: [], alle: false, unbekannt: [], ...extra }); blenden(a, b); };

  const staendeLang = staende.filter((st) => st.name).sort((x, y) => y.name.length - x.name.length);
  for (const m of s.matchAll(/ (?:bei |für )?alle(?:n)?(?: (?:völker|voelker)n?)? (?:am|im|vom|auf dem|auf der|in der)(?: stand)?(?= )/g)) {
    const ende = m.index + m[0].length;
    const st = staendeLang.find((x) => s.startsWith(vorbereiten(x.name), ende));
    if (st) dazu(m.index, ende + vorbereiten(st.name).length - 1, { ids: aktive.filter((v) => v.standId === st.id).map((v) => v.id), standId: st.id });
    else if (/ stand$/.test(m[0])) {
      const k = volkId ? voelker.find((v) => v.id === volkId) : null;
      const standId = k ? k.standId : null;
      dazu(m.index, ende, { ids: standId ? aktive.filter((v) => v.standId === standId).map((v) => v.id) : [], standId });
    }
  }
  for (const m of maske.matchAll(/ (?:bei |für )?alle(?:n)? (?:völker|voelker)n?(?= )| bei allen(?= )/g)) {
    dazu(m.index, m.index + m[0].length, { ids: aktive.map((v) => v.id), alle: true });
  }
  // Einzelne Völker: übrige „alle …“ ausgeblendet, sonst greift dort die Gruppenregel von voelkerFinden
  const einzeln = voelkerFinden(maske.replace(/ alle(?:n)? /g, (x) => x.replace(/\S/g, '_')), sortiert);
  for (const [a, b] of einzeln.spans) {
    const r = voelkerFinden(` ${s.slice(a, b).trim()} `, sortiert);
    dazu(a, b, { ids: r.ids, unbekannt: r.unbekannt });
  }
  // Volkname ohne „Volk“ nur am Satzanfang („Berta wiegt 30 Kilo“), nicht mitten im Satz („14 Kilo Linde“)
  for (const v of sortiert) {
    if (!v.name || !/^[\p{L}-]{3,}$/u.test(v.name)) continue;
    const n = vorbereiten(v.name);
    for (let i = maske.indexOf(n); i >= 0; i = maske.indexOf(n, i + 1)) {
      const k = pos.indexOf(i + 1);
      if (k < 0 || (k > 0 && !woerter[k - 1].grenze)) continue;
      dazu(i, i + n.length - 1, { ids: [v.id] });
    }
  }
  const liste = bereiche.map((r) => {
    const von = pos.findIndex((p) => p >= r.a);
    let bis = von;
    while (bis < woerter.length && pos[bis] < r.b) bis += 1;
    // „Volk 1 Frieda“: der Name gleich hinter der Nummer gehört zum Bezug
    const name = r.ids.length === 1 && !woerter[bis - 1].grenze && voelker.find((v) => v.id === r.ids[0] && v.name);
    if (name && woerter[bis] && woerter[bis].norm === name.name.toLowerCase()) bis += 1;
    const davor = von > 0 ? woerter[von - 1] : null;
    const aus = ausschlussVor(woerter, von);
    return { ...r, von: von - aus, bis, objekt: !aus && Boolean(davor && !davor.grenze && OBJEKT.has(davor.norm)), ausschluss: aus > 0 };
  }).filter((r) => r.von >= 0 && r.bis > r.von).sort((x, y) => x.von - y.von).reduce(bezuegeVerbinden(woerter), []);
  // „Alle Völker außer Volk 3 …“: Ausschluss aus der vorangehenden (sonst der folgenden) Gruppe, nie ein eigener Abschnitt
  const gruppe = (x) => !x.objekt && !x.ausschluss && (x.alle || x.ids.length > 1);
  for (const r of liste.filter((x) => x.ausschluss)) {
    const vorher = liste.filter((x) => x.von < r.von && !x.objekt && !x.ausschluss).pop();
    const ziel = (vorher && gruppe(vorher) ? vorher : null) || liste.find((x) => x.von > r.von && gruppe(x)) || vorher;
    if (!ziel) { r.ausschluss = false; r.objekt = true; continue; }
    const vorIds = ziel.ids;
    ziel.ids = ziel.ids.filter((id) => !r.ids.includes(id));
    if (ziel.ids.length < vorIds.length) ziel.alle = false;
    ziel.ohne = [...(ziel.ohne || []), ...r.ids];
  }
  return liste;
}

// Wörter vor einem Volkbezug, die ihn ausschließen: „außer“, „ohne“, „bis auf“, „nur nicht“ → Anzahl der Wörter
const AUSSER = new Set(['außer', 'ausser', 'ohne']);
function ausschlussVor(woerter, von) {
  const [w2, w1] = [woerter[von - 2], woerter[von - 1]];
  if (!w1 || w1.grenze) return 0;
  if (AUSSER.has(w1.norm)) return 1;
  return w2 && !w2.grenze && ((w2.norm === 'bis' && w1.norm === 'auf') || (w2.norm === 'nur' && w1.norm === 'nicht')) ? 2 : 0;
}

// „Volk 1 und Volk 3 …“, „Volk 1, äh, Volk 2“, „Volk 1. Volk 2. Beide …“: direkt aufeinanderfolgende Bezüge
// sind ein Bezug für mehrere Völker (wie „Volk 1 und 2“), sonst bliebe das erste Volk ohne Inhalt
const VERBINDER = new Set(['und', 'sowie']);
const ZWISCHENLAUT = new Set(['auch', 'äh', 'ähm', 'ähh', 'öh', 'öhm', 'hm', 'hmm']);
const satzende = (w) => w.grenze && !/,["“”»)]*$/.test(w.orig);
const bezuegeVerbinden = (woerter) => (liste, r) => {
  const v = liste[liste.length - 1];
  // „außer Volk 3 und Volk 4“: der zweite Bezug ist ebenfalls ausgenommen
  if (r.ausschluss) return [...liste, r];
  const kette = v && v.ausschluss && !r.objekt && !r.alle && r.von >= v.bis ? woerter.slice(v.bis, r.von) : [];
  if (kette.some((w) => VERBINDER.has(w.norm)) && kette.every((w) => VERBINDER.has(w.norm) || ZWISCHENLAUT.has(w.norm))) {
    return [...liste, { ...r, ausschluss: true }];
  }
  const luecke = v && !v.objekt && !v.ausschluss && !r.objekt && r.von >= v.bis ? woerter.slice(v.bis, r.von) : null;
  // „Volk 2 äh nee Volk 4 …“: die Korrektur ersetzt den Bezug davor (samt Korrekturwörtern)
  if (luecke && luecke.length && istKorrektur(luecke)) {
    liste[liste.length - 1] = { ...r, von: v.von, verworfen: [v.von, r.von] };
    return liste;
  }
  if (!luecke || !luecke.every((w) => VERBINDER.has(w.norm) || ZWISCHENLAUT.has(w.norm))) return [...liste, r];
  // Ohne „und“ oder über ein Satzende hinweg nur, wenn vor dem ersten Volk nichts Eigenes steht
  // („Faulbrut-Verdacht bei Volk 3. Volk 9 wiegt 30 Kilo“ bleiben zwei Abschnitte)
  const und = luecke.some((w) => VERBINDER.has(w.norm)) && !woerter.slice(v.bis - 1, r.von).some(satzende);
  const davorLeer = liste.some((x) => x !== v && !x.objekt) || woerter.slice(0, v.von).every((w) => BINDEWORT.has(w.norm));
  if (!und && !davorLeer) return [...liste, r];
  liste[liste.length - 1] = {
    ...v, bis: r.bis, ids: [...new Set([...v.ids, ...r.ids])], unbekannt: [...v.unbekannt, ...r.unbekannt],
    alle: v.alle || r.alle, standId: v.standId === r.standId ? v.standId : undefined,
  };
  return liste;
};

// ---------------------------------------------------------------------------
// Themen eines Teilsatzes
// ---------------------------------------------------------------------------

const textVon = (toks, maske = null) => ` ${toks.map((x, k) => (x.ref ? '§' : maske && maske.has(k) ? '#' : x.norm)).join(' ')} `;
// Faulbrut-Hinweis (Wort, AFB/EFB, „Streichholzprobe positiv“, „fadenziehend“), nicht verneint
const faulbrutIn = (alles) => (durchsichtFelder(alles).felder.krankheit || []).includes('faulbrut_verdacht') || FAULBRUT_ZEICHEN.test(alles);
// Dieselbe Prüfung für einen freien Text (Notiz, Beleg, Erinnerung der KI)
export const faulbrutImText = (text) => Boolean(text) && faulbrutIn(textVon(woerterAus(String(text))));

// anfang: Teilsatz steht direkt hinter dem Volkbezug; gewichtImText: die Nachricht nennt irgendwo ein Gewicht
// tz: derselbe Text ohne die Zahlen am Gewichtswort
function themenIn(t, { anfang = false, gewichtImText = false } = {}, tz = t) {
  const liste = [];
  const behandlungWort = BEHANDLUNGS_WORT.test(t) || PRAEPARAT_WORT.test(t);
  const geplant = GEPLANT_WORT.test(t);
  // „Behandlung nötig“ ist keine durchgeführte Behandlung, „muss gefüttert werden“ keine Fütterung
  if (behandlungWort && (!geplant || DURCHGEFUEHRT.test(t))) liste.push('behandlung');
  if (DIAGNOSE_WORT.test(t) || (/ varroa/.test(t) && !behandlungWort)) liste.push('varroa');
  // „wiegt 22 Kilo, muss gefüttert werden“: die Kilozahl des Gewichts ist keine Futtermenge
  if (FUETTER_WORT.test(t) && !(geplant && !/ \d/.test(tz))) liste.push('fuetterung');
  if (ERNTE_WORT.test(t)) liste.push('ernte');
  const kilo = t.match(KILO_ANFANG);
  if (GEWICHT_WORT.test(t) || (anfang && gewichtImText && kilo && Number(kilo[1]) >= KILO_BEUTE_MIN && !liste.some((x) => ['behandlung', 'fuetterung', 'ernte'].includes(x)))) liste.push('gewicht');
  if (DURCHSICHT_WORT.test(t) || Object.keys(durchsichtFelder(t).felder).length) liste.push('durchsicht');
  return liste;
}

function hatInhalt(typ, f, t) {
  if (typ === 'durchsicht') return Object.keys(f).length > 0 || DURCHSICHT_WORT.test(t);
  if (typ === 'varroa') return f.milben !== undefined;
  if (typ === 'behandlung') return Boolean(f.mittel || f.wirkstoff || f.verfahren) || / (?:behandelt|behandlung|streifen|varroastreifen)\b/.test(t);
  if (typ === 'fuetterung') return f.menge > 0 || Boolean(f.futterart) || / (?:gefüttert|fütterung|eingefüttert)\b/.test(t);
  if (typ === 'ernte') return f.menge > 0 || f.waben > 0 || ERNTE_WORT.test(t);
  if (typ === 'gewicht') return f.kg !== undefined;
  return false;
}

// Zahl → Thema mit dem nächstgelegenen Stichwort (nur wenn mehrere Themen mit Werten im Teilsatz stehen);
// eine Zahl am Gewichtswort gehört immer dem Gewicht
function zahlenZuordnen(toks, themen, fest) {
  const besitzer = new Map();
  if (themen.length < 2) return besitzer;
  toks.forEach((x, k) => {
    if (x.ref || !ZAHL_WORT.test(x.norm)) return;
    if (fest.has(k)) { besitzer.set(k, 'gewicht'); return; }
    let best = null;
    let abstand = Infinity;
    for (const typ of themen) {
      toks.forEach((y, j) => {
        if (j === k || y.ref || !ANKER[typ].test(y.norm)) return;
        if (Math.abs(j - k) < abstand) { abstand = Math.abs(j - k); best = typ; }
      });
    }
    if (best) besitzer.set(k, best);
  });
  return besitzer;
}

const stabil = (o) => JSON.stringify(o, Object.keys(o).sort());

function themenGemerkt(toks, opt, cache) {
  const fest = gewichtZahlen(toks);
  toks.forEach((x, k) => { if (x.gewichtFest && ZAHL_WORT.test(x.norm)) fest.add(k); });
  const t = textVon(toks);
  const tz = textVon(toks, fest);
  const schluessel = `themen|${opt.anfang}|${t}|${tz}`;
  if (!cache.has(schluessel)) cache.set(schluessel, themenIn(t, opt, tz));
  return { themen: cache.get(schluessel), fest, t, tz };
}

function probe(typ, toks, opt, cache) {
  const { themen, fest, t, tz } = themenGemerkt(toks, opt, cache);
  const schluessel = `${typ}|${opt.anfang}|${t}|${tz}`;
  if (cache.has(schluessel)) return cache.get(schluessel);
  let r = { sig: '-', inhalt: false };
  if (themen.includes(typ)) {
    const besitzer = zahlenZuordnen(toks, themen, fest);
    const maske = new Set([...besitzer].filter(([, b]) => b !== typ).map(([k]) => k));
    if (typ !== 'gewicht') toks.forEach((x, k) => { if (fest.has(k) || x.gewichtFest) maske.add(k); });
    // Die Einheit geht mit ihrer Zahl („wiegt # # 5 Liter“, nicht „wiegt # Kilo 5 Liter“ → 5 kg)
    for (const k of [...maske]) if (toks[k + 1] && !toks[k].grenze && EINHEIT.has(toks[k + 1].norm)) maske.add(k + 1);
    const res = PARSER_HIER[typ](textVon(toks, maske));
    r = { sig: stabil(res.felder), felder: res.felder, erkannt: res.erkannt, inhalt: hatInhalt(typ, res.felder, t) };
  }
  cache.set(schluessel, r);
  return r;
}

const teilmenge = (a, b) => [...a].every((x) => b.has(x));

// → { eintraege: [{ typ, felder, erkannt, benutzt }], verbraucht: Set (Indizes in toks), haupt }
function teilsatzDeuten(toks0, opt, cache) {
  // Zahl und Einheit am Gewichtswort bleiben auch in Proben ohne das Gewichtswort maskiert
  // („wiegt 32 Kilo 5 Liter Sirup“: ohne „wiegt“ wären die 32 Kilo sonst die Futtermenge)
  const fest0 = gewichtZahlen(toks0);
  const toks = toks0.map((x, k) => (fest0.has(k) || (fest0.has(k - 1) && !toks0[k - 1].grenze && EINHEIT.has(x.norm)) ? { ...x, gewichtFest: true } : x));
  const { themen, t, fest } = themenGemerkt(toks, opt, cache);
  const kandidaten = [];
  for (const typ of themen) {
    const basis = probe(typ, toks, opt, cache);
    if (!basis.inhalt) continue;
    const benutzt = new Set();
    toks.forEach((x, k) => {
      if (!x.ref && probe(typ, toks.filter((_, j) => j !== k), opt, cache).sig !== basis.sig) benutzt.add(k);
    });
    toks.forEach((x, k) => { if (TYPWORT[typ] && TYPWORT[typ].test(x.norm)) benutzt.add(k); });
    // „Verdacht auf Faulbrut“, „Faulbrut Verdacht“: das Wort gehört zum Befund
    if (basis.felder.krankheit) toks.forEach((x, k) => { if (x.norm === 'verdacht') benutzt.add(k); });
    if (typ === 'fuetterung' && !basis.felder.futterart) toks.forEach((x, k) => { if (x.norm === 'zucker') benutzt.delete(k); });
    if (benutzt.size) kandidaten.push({ typ, felder: basis.felder, erkannt: basis.erkannt, benutzt });
  }
  // Ein Thema, dessen Wörter ganz in einem anderen stecken, fügt nichts hinzu („Honigraum abgenommen“ bei der Ernte)
  const haupt = typErkennen(t);
  const vor = (o, e) => o.typ === haupt || (e.typ !== haupt && REIHE.indexOf(o.typ) < REIHE.indexOf(e.typ));
  const eintraege = kandidaten.filter((e) => !kandidaten.some((o) => o !== e && teilmenge(e.benutzt, o.benutzt) && (!teilmenge(o.benutzt, e.benutzt) || vor(o, e))));
  const verbraucht = new Set();
  for (const e of eintraege) for (const k of e.benutzt) verbraucht.add(k);
  // Ungefähr-Wörter vor und die Einheit hinter einer verbrauchten Zahl
  toks.forEach((x, k) => {
    if (!verbraucht.has(k) || !ZAHL_WORT.test(x.norm)) return;
    const begleiter = fest.has(k) ? GEWICHT_BEGLEITER : BEGLEITER;
    for (let j = k - 1; j >= 0 && begleiter.has(toks[j].norm); j -= 1) verbraucht.add(j);
    if (toks[k + 1] && EINHEIT.has(toks[k + 1].norm)) verbraucht.add(k + 1);
  });
  toks.forEach((x, k) => { if (x.ref && x.volk) verbraucht.add(k); });
  return { eintraege, verbraucht, haupt: eintraege.some((e) => e.typ === haupt) ? haupt : (eintraege[0] || {}).typ || null };
}

// Nicht verbrauchte Wörter als zusammenhängende Stücke im Wortlaut, ohne Füllwörter am Rand
function reste(toks, verbraucht) {
  const stuecke = [];
  let lauf = [];
  const abschliessen = () => {
    let a = 0;
    let b = lauf.length;
    // Präposition vor einem genannten Volk bleibt („mit Volk 5“)
    while (a < b && FUELLWORT.has(lauf[a].norm) && !(lauf[a + 1] && lauf[a + 1].ref)) a += 1;
    while (b > a && BINDEWORT.has(lauf[b - 1].norm)) b -= 1;
    const teil = lauf.slice(a, b);
    if (teil.some((x) => !FUELLWORT.has(x.norm))) stuecke.push(teil.map((x) => x.orig).join(' ').replace(/^[„“"»(]+|[.,;:!?…„“"«)]+$/g, '').trim());
    lauf = [];
  };
  toks.forEach((x, k) => {
    if (verbraucht.has(k)) abschliessen();
    else lauf.push(x);
  });
  abschliessen();
  return stuecke.filter(Boolean);
}

// ---------------------------------------------------------------------------
// Abschnitte und Einträge
// ---------------------------------------------------------------------------

function felderMischen(a, b) {
  const f = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (Array.isArray(v) && Array.isArray(f[k])) f[k] = [...new Set([...f[k], ...v])];
    else if (k === 'notiz' && f.notiz && v) f.notiz = `${f.notiz}. ${v}`;
    else f[k] = v;
  }
  return f;
}

// Teilsätze eines Abschnitts: Grenze nach Satzzeichen/Pause und vor „dann“, „außerdem“ …
function teilsaetze(toks) {
  const liste = [];
  let akt = [];
  toks.forEach((x) => {
    if (akt.length && ANSCHLUSS.has(x.norm)) { liste.push(akt); akt = []; }
    akt.push(x);
    if (x.grenze) { liste.push(akt); akt = []; }
  });
  if (akt.length) liste.push(akt);
  return liste;
}

function abschnittDeuten(abschnitt, opt, cache, { voelker, heute }) {
  const eintraege = new Map();
  const restOhne = [];
  const eintrag = (typ) => {
    if (!eintraege.has(typ)) eintraege.set(typ, { typ, felder: {}, erkannt: [], rest: [] });
    return eintraege.get(typ);
  };
  const uebernehmen = (d, toks) => {
    for (const e of d.eintraege) {
      const z = eintrag(e.typ);
      z.felder = felderMischen(z.felder, e.felder);
      for (const label of e.erkannt) if (!z.erkannt.includes(label)) z.erkannt.push(label);
    }
    const r = reste(toks, d.verbraucht);
    if (!r.length) return;
    // Rest im selben Teilsatz: zur Durchsicht des Teilsatzes, sonst zu seinem Hauptthema
    const ziel = d.eintraege.some((e) => e.typ === 'durchsicht') ? 'durchsicht' : d.haupt;
    if (ziel) eintrag(ziel).rest.push(...r);
    else restOhne.push(...r);
  };

  // „Notiz …“ und Erinnerungen nehmen den Rest des Abschnitts im Wortlaut
  let toks = abschnitt.toks;
  const notizAb = toks.findIndex((x) => !x.ref && NOTIZ_WORT.test(x.norm));
  let notizText = '';
  if (notizAb >= 0) {
    notizText = toks.slice(notizAb + 1).map((x) => x.orig).join(' ').replace(/^[\s:,.–-]+|[\s.,;:]+$/g, '');
    toks = toks.slice(0, notizAb);
  }
  const saetze = teilsaetze(toks);
  const aufgabeAb = saetze.findIndex((satz) => AUFGABE_WORT.test(textVon(satz)));
  let aufgabe = null;
  if (aufgabeAb >= 0) {
    // Die Erinnerung nimmt nur ihren Teilsatz („erinnere mich morgen ans Füttern, Königin gesehen“ – der Befund bleibt
    // ein Befund); nur ein leeres „nicht vergessen,“ nimmt den nächsten dazu.
    // „… alle Völker außer Volk 3 füttern“: der Ausschluss gehört nicht in den Titel
    const origVon = (satz) => satz.filter((x) => !(x.bezug && x.bezug.ausschluss)).map((x) => x.orig).join(' ');
    const titelVon = (satz) => aufgabenTitel(volkListenVorbereiten(origVon(satz), voelker), voelker).replace(/[.,;:!?]+$/, '');
    let bis = aufgabeAb + 1;
    while (bis < saetze.length && !titelVon(saetze.slice(aufgabeAb, bis).flat())) bis += 1;
    const satz = saetze.splice(aufgabeAb, bis - aufgabeAb).flat();
    const orig = origVon(satz);
    const titel = titelVon(satz);
    const faellig = faelligkeit(textVon(satz), heute, orig);
    if (titel) aufgabe = { titel, faellig, ...(faellig ? {} : { faelligUnsicher: true }) };
    else restOhne.push(orig.replace(/[.,;:!?]+$/, ''));
  }

  // Teilsatz ohne Thema („30 Milliliter“, „Charge 12345“): gehört zum vorigen (oder folgenden) Teilsatz, wenn er
  // dort etwas ergänzt und nichts von dessen Erkanntem verdrängt
  const anhaengen = (vorn, hinten, vornAnfang) => {
    const zusammen = [...vorn.toks, ...hinten.toks];
    const dz = teilsatzDeuten(zusammen, { ...opt, anfang: vornAnfang }, cache);
    const grenze = vorn.toks.length;
    const ohneThema = vorn.d.eintraege.length ? hinten : vorn;
    const versatz = ohneThema === vorn ? 0 : grenze;
    const neu = ohneThema.toks.some((x, k) => !FUELLWORT.has(x.norm) && dz.verbraucht.has(k + versatz));
    const mitThema = ohneThema === vorn ? hinten : vorn;
    const versatzThema = mitThema === vorn ? 0 : grenze;
    const bleibt = [...mitThema.d.verbraucht].every((k) => dz.verbraucht.has(k + versatzThema));
    return neu && bleibt ? { toks: zusammen, d: dz, anfang: vornAnfang } : null;
  };
  let offen = null;
  saetze.forEach((satz, i) => {
    const jetzt = { toks: satz, d: teilsatzDeuten(satz, { ...opt, anfang: i === 0 }, cache), anfang: i === 0 };
    const zusammen = offen && (!jetzt.d.eintraege.length || !offen.d.eintraege.length) && (offen.d.eintraege.length || jetzt.d.eintraege.length)
      ? anhaengen(offen, jetzt, offen.anfang) : null;
    if (zusammen) { offen = zusammen; return; }
    if (offen) uebernehmen(offen.d, offen.toks);
    offen = jetzt;
  });
  if (offen) uebernehmen(offen.d, offen.toks);

  // Faulbrut-Verdacht irgendwo im Abschnitt (in der Erinnerung, nach „Notiz“, „Streichholzprobe positiv“): immer als
  // Befund der Durchsicht – die Karte geht dann nur über das Formular (nurImFormular), nie still als Notiz oder Aufgabe
  const alles = textVon(abschnitt.toks);
  const fb = faulbrutIn(alles);
  const fbDa = [...eintraege.values()].some((e) => (e.felder.krankheit || []).includes('faulbrut_verdacht'));
  if (fb && !fbDa) {
    const d = eintrag('durchsicht');
    d.felder = felderMischen(d.felder, { krankheit: ['faulbrut_verdacht'] });
    d.erkannt.push('Faulbrut-Verdacht');
  }
  // Übrig gebliebene Teilsätze: zur Durchsicht des Abschnitts, sonst eine eigene Notiz
  const rest = [...restOhne, ...(notizText ? [notizText] : [])];
  if (rest.length) {
    if (eintraege.has('durchsicht')) eintraege.get('durchsicht').rest.push(...rest);
    else eintrag('notiz').rest.push(...rest);
  }
  const rang = (typ) => (REIHE.includes(typ) ? REIHE.indexOf(typ) : REIHE.length);
  const liste = [...eintraege.values()].sort((a, b) => rang(a.typ) - rang(b.typ));
  for (const e of liste) {
    const teile = e.rest.map(grossAnfang);
    if (e.typ === 'notiz') e.felder = { text: teile.join('. ') };
    else if (teile.length) e.felder = { ...e.felder, notiz: [e.felder.notiz, ...teile].filter(Boolean).join('. ') };
  }
  if (aufgabe) liste.push({ typ: 'aufgabe', aufgabe, felder: {}, erkannt: [], rest: [] });
  return liste;
}

// ---------------------------------------------------------------------------
// Hauptfunktion
// ---------------------------------------------------------------------------

// Abschluss am Ende einer Nachricht („…, fertig“, „das war's“, „Ende“, „ich bin fertig“, „speichern“) → { text, ende }.
// „fertig“ und „Ende“ nur alleinstehend: am Anfang, nach Satzzeichen, „und“, „so“, einer Zahl oder Einheit
// („30 Kilo fertig“) oder einem Partizip („Königin gesehen fertig“) – „Einfütterung fertig“, „Behandlung ist fertig“,
// „bis Ende“ sind Inhalt und bleiben stehen
const ENDE = /(?<=^|[\s,.;:!?])(?:das war'?s|das war es|das wars|speichern|und speichern|((?:(?:ich|wir) )?(?:bin|sind)(?: (?:ich|wir))? )?(fertig|ende))[\s.!?]*$/i;
const ENDE_NACH = /(?:^|[,.;:!?…–-]|(?:^|\s)(?:und|so|also|okay|ok|dann|\d+(?:[.,]\d+)?|kilo|kg|kilogramm|gramm|g|liter|l|milliliter|ml|prozent|%))\s*$/i;
const PARTIZIP = /(?:^|\s)(?:[a-zäöü]*ge[a-zäöüß]{2,}(?:t|en)|[a-zäöüß]{2,}iert|(?:be|ver|er|ent|zer)[a-zäöüß]{3,}t)\s*$/;
export function endeAbtrennen(text) {
  const t = String(text || '');
  const m = t.match(ENDE);
  const davor = m ? t.slice(0, m.index) : '';
  const allein = m && (!m[2] || (m[1] && /^(?:ich|wir|bin)\b/i.test(m[1])) || ENDE_NACH.test(davor) || PARTIZIP.test(davor));
  return allein ? { text: davor.replace(/(?:^|[\s,;:–-])(?:und|so|also|okay|ok|dann)\s*$/i, '').replace(/[\s,;:–-]+$/, ''), ende: true } : { text: t.trim(), ende: false };
}

// Freihand-Rückfrage („… speichern?“): Antwort einordnen → 'ja' | 'aendern' | 'nein' | 'neu' | 'unklar'.
// Einzelergebnis: eine andere Antwort ist ein neuer Befehl ('neu'). Mehrfach-Ergebnis: nur ein ausdrückliches
// „nein / abbrechen / verwerfen“ verwirft die ganze Nachricht, alles andere („Moment, warte mal“) ist 'unklar'.
export function rueckfrageAntwort(antwort, { mehrere = false } = {}) {
  const a = String(antwort || '').toLowerCase().trim();
  if (/^(?:ja|jawohl|speichern|ok|okay|passt|richtig|genau)\b/.test(a)) return 'ja';
  if (/(?:ändern|bearbeiten|prüfen|formular)/.test(a)) return 'aendern';
  if ((mehrere ? /^(?:nein|abbrechen|verwerfen)\b/ : /^(?:nein|abbrechen|falsch|stopp|stop|verwerfen)\b/).test(a)) return 'nein';
  return mehrere ? 'unklar' : 'neu';
}

// Kürzt den Wortlaut für das Feld sprachtext (höchstens 2000 Zeichen, siehe db.js)
export function sprachtextKuerzen(text, max = 2000) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
}

// Vorspann mit eigenem Inhalt, der nicht über „bei/für …“ zum folgenden Volk gehört und keine Erinnerung einleitet
const VOR_VOLK = new Set(['bei', 'beim', 'für', 'an', 'am', 'im', 'in', 'zu', 'zum', 'zur', 'auf']);
const ZEITWORT = /^(?:\d{1,2}\.(?:\d{1,2}\.)?|morgen|übermorgen|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)$/;
const TYPWOERTER = Object.values(TYPWORT);
function vorspannEigen(davor) {
  const l = davor[davor.length - 1];
  if (!l || (!l.grenze && VOR_VOLK.has(l.norm)) || AUFGABE_WORT.test(textVon(davor))) return false;
  return davor.some((x) => !x.ref && !FUELLWORT.has(x.norm) && !NOTIZ_WORT.test(x.norm) && !ZEITWORT.test(x.norm) && !TYPWOERTER.some((re) => re.test(x.norm)));
}

export function nachrichtZerlegen(rohtext, optionen = {}) {
  return zerlegen(rohtext, optionen).abschnitte;
}

// → { abschnitte, korrigiert }; korrigiert: der Wortlaut ohne korrigierte Teile (nur wenn es Korrekturen gab)
function zerlegen(rohtext, { voelker = [], staende = [], heute, volkId = null } = {}) {
  const woerter = woerterAus(volkListenVorbereiten(ordinalDatum(String(rohtext || '')), voelker));
  const bezuege = bezuegeFinden(woerter, voelker, staende, volkId);
  const weg = new Set(bezuege.flatMap((r) => (r.verworfen ? Array.from({ length: r.verworfen[1] - r.verworfen[0] }, (_, k) => r.verworfen[0] + k) : [])));
  const korrigiert = weg.size || woerter.some((w) => w.korrigiert) ? woerter.filter((_, k) => !weg.has(k)).map((w) => w.orig).join(' ') : null;
  const toks = woerter.map((w) => ({ ...w }));
  for (const r of bezuege) for (let k = r.von; k < r.bis; k += 1) toks[k] = { ...toks[k], ref: true, volk: !r.objekt, bezug: r };
  const starts = bezuege.filter((r) => !r.objekt && !r.ausschluss);
  const { s } = textMitPositionen(woerter);
  const opt = { gewichtImText: GEWICHT_WORT.test(s) };
  const cache = new Map();

  const roh = [];
  if (!starts.length) roh.push({ bezug: null, toks: toks.slice() });
  starts.forEach((r, i) => {
    const bis = i + 1 < starts.length ? starts[i + 1].von : toks.length;
    // Was vor dem ersten Volk steht („Durchsicht Volk 3 …“), gehört zum ersten Abschnitt – auf der Stockkarte
    // gehört eigener Inhalt („Wiegt 30 Kilo. Volk 1 …“) aber zum Kontextvolk
    let davor = i === 0 ? toks.slice(0, r.von) : [];
    if (volkId && vorspannEigen(davor)) { roh.push({ bezug: null, toks: davor }); davor = []; }
    roh.push({ bezug: r, toks: [...davor, ...toks.slice(r.von, r.bis), ...toks.slice(r.bis, bis)], inhalt: [...davor, ...toks.slice(r.bis, bis)] });
  });
  // Dasselbe Volk mehrmals genannt: ein Abschnitt
  const abschnitte = [];
  for (const a of roh) {
    const ids = a.bezug ? a.bezug.ids : volkId ? [volkId] : [];
    const unbekannt = a.bezug ? a.bezug.unbekannt : [];
    const schluessel = `${[...ids].sort().join(',')}|${unbekannt.join(',')}|${a.bezug && a.bezug.alle ? 'alle' : ''}`;
    const da = abschnitte.find((x) => x.schluessel === schluessel);
    const inhalt = a.bezug ? a.inhalt : a.toks;
    if (da) { da.inhalt.push(...inhalt); da.wortlaut.push(...a.toks); continue; }
    abschnitte.push({
      schluessel, volkIds: ids, alle: Boolean(a.bezug && a.bezug.alle), standId: a.bezug ? a.bezug.standId : undefined,
      unbekannteVoelker: unbekannt, inhalt: [...inhalt], wortlaut: [...a.toks], ausgenommen: (a.bezug && a.bezug.ohne) || [],
    });
  }
  return { korrigiert, abschnitte: abschnitte.map((a) => {
    const text = sprachtextKuerzen(a.wortlaut.map((x) => x.orig).join(' '));
    const eintraege = abschnittDeuten({ toks: a.inhalt }, opt, cache, { voelker, heute });
    // Nichts erkannt („… und Volk 2 auch“): das Volk nie still weglassen, sein Wortlaut wird eine sichtbare Notiz
    const wortlaut = () => (sprachtextKuerzen(a.inhalt.map((x) => x.orig).join(' ')) || text).replace(/[\s,.;:!?…]+$/, '');
    if (!eintraege.length) {
      const rest = wortlaut();
      eintraege.push({ typ: 'notiz', felder: { text: grossAnfang(rest) }, erkannt: [], rest: [rest] });
    }
    // Nur die Art erkannt, sonst lauter Bruchstücke („Heute Kontrolle bei den Völkern gemacht. Alle Völker haben gutes
    // Gewicht, Milbenfall nicht kontrolliert.“ → „Völkern gemacht. Milbenfall nicht. Gutes Gewicht“): der ganze Wortlaut
    // ist die bessere Notiz – nichts fehlt und die Reihenfolge stimmt
    const inhaltlich = eintraege.filter((e) => e.typ !== 'aufgabe');
    const nurNotiz = (e) => Object.keys(e.felder).every((k) => k === 'notiz' || k === 'text');
    if (inhaltlich.length === 1 && inhaltlich[0].typ !== 'notiz' && nurNotiz(inhaltlich[0]) && inhaltlich[0].rest.length > 1) {
      const e = inhaltlich[0];
      // Mit den Volk-Angaben: ohne sie zerfiele der Satz („… gemacht. haben gutes Gewicht …“)
      const rest = grossAnfang(text.replace(/[\s,.;:!?…]+$/, ''));
      e.felder = { notiz: rest };
      e.rest = [rest];
    }
    return {
      volkIds: a.volkIds,
      alle: a.alle,
      ...(a.standId !== undefined ? { standId: a.standId } : {}),
      unbekannteVoelker: a.unbekannteVoelker,
      ...(a.ausgenommen.length ? { ausgenommen: a.ausgenommen } : {}),
      text,
      eintraege,
    };
  }) };
}

// Sprach-Fenster: eine ganze Nachricht deuten. Einfache Befehle (ein Volk, ein Thema, Navigation, Erinnerung,
// Ableger, Wanderung) liefern das Ergebnis von parseBefehl – mit übrig Gebliebenem als Notiz; mehr ergibt 'mehrere'.
export function nachrichtDeuten(rohtext, optionen = {}) {
  const roh = String(rohtext || '').trim();
  if (!roh) return parseBefehl(roh, optionen);
  // „Neues Volk 7 am Hausgarten, Königin von 2025 …“: der ganze Text beschreibt das neue Volk
  const neu = volkNeuBefehl(roh, optionen);
  if (neu) return neu;
  // „Volk 10 bis 13 sind Ableger von diesem Jahr, Buckfast“: in die Volkdaten; der Rest wie gewohnt
  if (!optionen.ohneVolkDaten) {
    const vd = volkDatenFinden(roh, optionen);
    if (vd) {
      const r = vd.rest ? nachrichtDeuten(vd.rest, { ...optionen, ohneVolkDaten: true }) : { aktion: 'unbekannt', text: roh };
      const nurDaten = !vd.rest || (r.aktion === 'unbekannt' && !(r.unbekannteVoelker || []).length) || r.hinweis === 'volk-ohne-art';
      return { ...r, ...(nurDaten ? { aktion: 'volkDaten', hinweis: undefined } : {}), volkDaten: vd.daten, diktatText: vd.rest, text: roh };
    }
  }
  // Korrekturen („Volk 2 nee Volk 4“, „30 Kilo, nee, 31“) sieht parseBefehl nur im korrigierten Wortlaut
  const { abschnitte, korrigiert } = zerlegen(roh, optionen);
  const r0 = parseBefehl(korrigiert || roh, optionen);
  const mitEintraegen = abschnitte.filter((a) => a.eintraege.length);
  const einzeln = abschnitte.length <= 1;
  const a = mitEintraegen[0];
  const typen = a ? a.eintraege.map((e) => e.typ) : [];
  // „Alle Völker außer Volk 3 …“: die Völker der Zerlegung (parseBefehl kennt keinen Ausschluss)
  if (einzeln && a && a.ausgenommen && Array.isArray(r0.volkIds)) {
    Object.assign(r0, { volkIds: a.volkIds, alle: a.alle });
    const z = a.eintraege.find((e) => e.typ === 'aufgabe');
    if (r0.aufgabe && z) r0.aufgabe = { ...r0.aufgabe, titel: z.aufgabe.titel };
  }
  // Erinnerung ohne weitere Befunde, Navigation, Ableger, Wanderung: wie bisher
  if (einzeln && ['navigiere', 'zurueck', 'ableger', 'wanderung', 'scannen'].includes(r0.aktion)) return r0;
  if (einzeln && r0.aktion === 'aufgabe' && typen.every((x) => x === 'aufgabe' || x === 'notiz')) return r0;
  // „Volk 3 tot“: wie bisher nachfragen (Notiz, Durchsicht oder Stockkarte)
  if (r0.aktion === 'unbekannt' && einzeln && typen.every((x) => x === 'notiz')) return r0;
  // Eine Fütterung, die die Zerlegung nicht sieht („muss gefüttert werden“; die Kilozahl gehört zum Gewicht),
  // nie von parseBefehl übernehmen: sonst stünde eine nie gegebene Fütterung im Stockbuch
  const fremdeFuetterung = r0.aktion === 'erfassen' && r0.typ === 'fuetterung' && !typen.includes('fuetterung');
  if (fremdeFuetterung && einzeln && typen.length && typen.every((x) => x === 'notiz')) {
    const text = a.eintraege.map((e) => e.felder.text).filter(Boolean).join('. ');
    return { ...r0, typ: 'notiz', felder: { text }, erkannt: [notizLabel(text)] };
  }
  // Ein Volk, ein Thema: Ergebnis von parseBefehl, Übriges als Notiz dieses Eintrags
  if (r0.aktion === 'erfassen' && !fremdeFuetterung && einzeln && typen.every((x) => x === r0.typ || x === 'notiz') && typen.filter((x) => x === r0.typ).length <= 1) {
    const rest = a ? a.eintraege.flatMap((e) => e.rest).filter((x) => !istSchonDrin(r0, x)) : [];
    // Faulbrut-Zeichen, die nur die Zerlegung erkennt („fadenziehend“, „Streichholzprobe positiv“), nie verlieren
    const fbZerlegung = a && a.eintraege.some((e) => (e.felder.krankheit || []).includes('faulbrut_verdacht'));
    if (fbZerlegung && r0.typ === 'durchsicht' && !(r0.felder.krankheit || []).includes('faulbrut_verdacht')) {
      r0.felder = { ...r0.felder, krankheit: [...(r0.felder.krankheit || []), 'faulbrut_verdacht'] };
      r0.erkannt = [...(r0.erkannt || []), 'Faulbrut-Verdacht'];
    }
    return rest.length ? restAnhaengen(r0, rest) : r0;
  }
  if (!mitEintraegen.length) return r0;
  const datum = datumFinden(` ${roh.toLowerCase()} `, optionen.heute) || optionen.heute;
  return { aktion: 'mehrere', datum, abschnitte: messwerteJeVolk(abschnitte, optionen.voelker || []), text: roh };
}

// Messwerte gelten je Volk (Gewicht, Milbenzahl, Erntemenge): für mehrere Völker nie still kopieren. Jedes Volk bekommt
// eine eigene Karte ohne den Wert („Wert für Volk 2 fehlt“), Fütterung und Behandlung bleiben für alle; „je 30 Kilo“,
// „jeweils“ gelten ausdrücklich für jedes Volk
const MESSWERT = { gewicht: 'kg', varroa: 'milben', ernte: 'menge' };
const MESS_TEXT = { gewicht: (f) => `${fmtZahl(f.kg)} kg`, varroa: (f) => `${f.milben} Milben`, ernte: (f) => `${fmtZahl(f.menge)} kg` };
const fmtZahl = (x) => String(x).replace('.', ',');
export function messwerteJeVolk(abschnitte, voelker) {
  const nummer = (id) => (voelker.find((v) => v.id === id) || {}).nummer || '?';
  return abschnitte.flatMap((a) => {
    const jeVolk = / (?:je|jeweils|jedes|pro volk|each|apiece|per (?:colony|hive))\b/i.test(` ${a.text} `);
    const mess = a.volkIds.length > 1 && !jeVolk ? a.eintraege.filter((e) => MESSWERT[e.typ] && e.felder[MESSWERT[e.typ]] !== undefined) : [];
    if (!mess.length) return [a];
    const nrn = a.volkIds.map(nummer);
    const alle = a.alle ? 'alle Völker' : `Volk ${nrn.slice(0, -1).join(', ')} und ${nrn[nrn.length - 1]}`;
    const einzeln = a.volkIds.map((id) => ({
      volkIds: [id], alle: false, unbekannteVoelker: [], text: a.text,
      eintraege: mess.map((e) => {
        const wert = MESS_TEXT[e.typ](e.felder);
        const felder = { ...e.felder };
        delete felder[MESSWERT[e.typ]];
        return { ...e, felder, erkannt: e.erkannt.filter((x) => x !== wert && !x.startsWith(`${wert} `)), hinweis: `Wert für Volk ${nummer(id)} fehlt (gesagt: ${wert} für ${alle}).` };
      }),
    }));
    const rest = a.eintraege.filter((e) => !mess.includes(e));
    return [...(rest.length ? [{ ...a, eintraege: rest }] : []), ...einzeln];
  });
}

function istSchonDrin(r, x) {
  const s = `${r.felder.notiz || ''} ${r.felder.text || ''}`.toLowerCase();
  return s.includes(String(x).toLowerCase());
}

function restAnhaengen(r, rest) {
  const teile = rest.map(grossAnfang);
  const felder = { ...r.felder };
  if (r.typ === 'notiz') felder.text = [felder.text, ...teile].filter(Boolean).join('. ');
  else felder.notiz = [felder.notiz, ...teile].filter(Boolean).join('. ');
  return { ...r, felder, rest, erkannt: [...(r.erkannt || []).filter((e) => !/^Notiz/.test(e)), notizLabel(r.typ === 'notiz' ? felder.text : felder.notiz)] };
}
