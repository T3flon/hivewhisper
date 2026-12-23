// Deutung gesprochener Befehle. Reine Funktionen ohne Browser-Abhängigkeit.
//
// parseBefehl("Durchsicht Volk 3 Königin gesehen acht Waben besetzt", { voelker, heute })
//   → { aktion: 'erfassen', typ: 'durchsicht', volkIds: ['…'], felder: {...}, erkannt: [...] }
//
// Hinweis: JavaScripts \b kennt keine Umlaute. Der Text wird deshalb immer mit
// Leerzeichen umrahmt, und Wörter, die mit Umlaut beginnen, werden mit " " statt \b gesucht.

import { addTage, wirkstoffZuMittel, MONATE, ABLEGER_ARTEN, BEWEISELUNG } from './logik.js';

// ---------------------------------------------------------------------------
// Zahlwörter
// ---------------------------------------------------------------------------

const EINER = {
  null: 0, ein: 1, eins: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9,
  zehn: 10, elf: 11, zwölf: 12, dreizehn: 13, vierzehn: 14, fünfzehn: 15, sechzehn: 16, siebzehn: 17,
  achtzehn: 18, neunzehn: 19,
};
const ZEHNER = { zwanzig: 20, dreißig: 30, dreissig: 30, vierzig: 40, fünfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90 };

function wortZuZahl(w) {
  if (w in EINER) return EINER[w];
  if (w in ZEHNER) return ZEHNER[w];
  if (w === 'hundert' || w === 'einhundert') return 100;
  if (w === 'anderthalb' || w === 'eineinhalb') return 1.5;
  let m = w.match(/^([a-zäöüß]+?)einhalb$/);
  if (m && m[1] in EINER) return EINER[m[1]] + 0.5;
  m = w.match(/^([a-zäöüß]+?)und([a-zäöüß]+)$/);
  if (m && (m[1] in EINER || m[1] === 'ein') && m[2] in ZEHNER) return (EINER[m[1]] || 1) + ZEHNER[m[2]];
  return null;
}

// Ordinalzahlwort → Zahl ("zwanzigsten" → 20). Nur 1–31, sonst null.
function ordinalZuZahl(w) {
  const m = String(w).toLowerCase().match(/^([a-zäöüß]+?t)(?:e|en|er|es|em)$/);
  if (!m) return null;
  const basis = m[1];
  const sonder = { erst: 1, dritt: 3, siebt: 7, acht: 8 };
  let n = sonder[basis] ?? null;
  if (n === null) n = wortZuZahl(basis.replace(/s?t$/, ''));
  if (n === null) n = wortZuZahl(basis.replace(/t$/, ''));
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
}

// "am zwanzigsten Oktober" → "am 20. Oktober" (Whisper schreibt Daten oft aus). Nur vor einem Monatsnamen,
// damit "die erste Wabe" kein Messwert wird. Groß-/Kleinschreibung bleibt erhalten.
export function ordinalDatum(text) {
  const monate = MONATE.map((x) => x.toLowerCase()).join('|');
  return String(text).replace(new RegExp(`(^|\\s)([A-Za-zÄÖÜäöüß]+)(?=\\s+(?:${monate})(?![a-zäöüß]))`, 'gi'), (alles, vor, w) => {
    const n = ordinalZuZahl(w);
    return n ? `${vor}${n}.` : alles;
  });
}

// Ersetzt Zahlwörter durch Ziffern und vereinheitlicht Dezimalzahlen ("17,2" / "zwei komma fünf" → 17.2 / 2.5).
export function zahlenNormalisieren(text) {
  return text
    .split(/(\s+)/)
    .map((teil) => {
      const z = wortZuZahl(teil.toLowerCase());
      return z === null ? teil : String(z);
    })
    .join('')
    .replace(/(\d+),(\d+)/g, '$1.$2')
    .replace(/(\d+)\s+komma\s+(\d+)/gi, '$1.$2');
}

// ---------------------------------------------------------------------------
// Grundlagen
// ---------------------------------------------------------------------------

// Kleinbuchstaben, Satzzeichen weg (Dezimalpunkte bleiben), von Leerzeichen umrahmt.
// Hörfehler der Spracherkennung, die kein echtes Wort sind („Melbe“ statt „Milbe“): vor Regeln und KI berichtigen
// (gleiche Liste wie HOERFEHLER in pi-server/server.py)
export function hoerfehlerBerichtigen(text) {
  return String(text)
    .replace(/(?<![\p{L}\d])([Mm])elbe(n?)(fall|zahl)?(?![\p{L}\d])/gu, (_, m, n, z) => `${m}ilbe${n}${z || ''}`)
    .replace(/(?<![\p{L}\d])(?:[VvWw]arr?oa|[VvWw]arrua)(?![\p{L}\d])/gu, 'Varroa')
    .replace(/(?<![\p{L}\d])[BbPp][ae]ckfast(?![\p{L}\d])/gu, 'Buckfast');
}

export function vorbereiten(text) {
  return ` ${hoerfehlerBerichtigen(text)
    .toLowerCase()
    .replace(/[„“"!?;:()]/g, ' ')
    .replace(/[.,](?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;
}

export function grossAnfang(s) {
  const x = s.trim();
  return x ? x[0].toUpperCase() + x.slice(1) : '';
}

const NOTIZ_TRENNER = /(?:^|\s)(?:notiz|bemerkung|anmerkung|kommentar)(?=[\s:,.-]|$)[\s:,.-]*/i;

function notizAbtrennen(roh) {
  const m = roh.match(NOTIZ_TRENNER);
  if (!m) return { befehl: roh, notiz: '' };
  return { befehl: roh.slice(0, m.index), notiz: grossAnfang(roh.slice(m.index + m[0].length)) };
}

// Pille/Vorlesetext für eine Notiz: der Inhalt muss vor dem Speichern sichtbar und hörbar sein
export function notizLabel(text) {
  const x = String(text || '').trim().replace(/\s+/g, ' ');
  if (!x) return 'Notiz';
  return `Notiz: „${x.length > 70 ? `${x.slice(0, 67).replace(/\s+\S*$/, '')} …` : x}“`;
}

function zahl(s) {
  const n = Number(String(s).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const ZAHL = '(\\d+(?:\\.\\d+)?)';
const VOLK_REF = '(?:volk|völker|voelker|beute|stock)';
const VOLK_NR = '[a-zäöüß]?\\d+[a-z]?';

// "Völker 1, 2 und 3" / "Völker 1,2,3": Kommas zwischen Volknummern werden zu "und",
// bevor vorbereiten() und zahlenNormalisieren() sie schlucken bzw. zur Dezimalzahl machen.
// Beim Singular nur mit abschließendem "und N" ("Volk 3, 5 Brutwaben" bleibt).
// Ohne Satzzeichen (Browser-Erkennung): "Volk 1 2 3 und 4" / "Volk eins zwei drei" sind eine Liste, wenn sie mit
// "und N" enden oder kein Mengenwort folgt – und es die Völker gibt ("Volk 1 2 Brutwaben", "Volk 2 28 Kilo" bleiben).
// Mit "und N" ohne Mengenwort auch mit unbekannter Nummer: die Rückfrage kommt dann wie bei "Volk 1 und 9".
export function volkListenVorbereiten(text, voelker = []) {
  const nr = '\\d+[a-z]?';
  return String(text)
    // Bereiche: "Völker 1 bis 4" / "Völker 1–4" → "Völker 1 und 2 und 3 und 4" (höchstens 20 Völker).
    // Folgt eine Einheit ("Volk 3 bis 5 Waben"), ist es ein Messwert und kein Bereich.
    .replace(new RegExp(`(${VOLK_REF}\\s+(?:(?:nummer|nr\\.?)\\s*)?)(\\d+)\\s*(?:bis|-|–)\\s*(\\d+)(?![\\d,.]|\\s*(?:%|uhr\\b|tage?n?\\b|wochen?\\b|kg\\b|kilo|liter\\b|l\\b|g\\b|gramm\\b|waben?\\b|gassen?\\b|milben?\\b|rähmchen\\b))`, 'gi'), (alles, a, von, bis) => {
      const v = Number(von);
      const b = Number(bis);
      if (!(b > v) || b - v > 19) return alles;
      return a + Array.from({ length: b - v + 1 }, (_, i) => v + i).join(' und ');
    })
    .replace(new RegExp(`((?:völker|voelker)\\s+(?:(?:nummer|nr\\.?)\\s*)?${nr})((?:\\s*,\\s*${nr})+)`, 'gi'), (_, a, b) => a + b.replace(/\s*,\s*/g, ' und '))
    .replace(new RegExp(`((?:volk|beute|stock)\\s+(?:(?:nummer|nr\\.?)\\s*)?${nr})((?:\\s*,\\s*${nr})+)(?=\\s+und\\s+\\d)`, 'gi'), (_, a, b) => a + b.replace(/\s*,\s*/g, ' und '))
    // "Volk 5, 6, 7, 8, 9 wurden behandelt" (ohne "und"): Liste, wenn kein Mengenwort folgt und es mindestens zwei der Völker gibt
    // ("Volk 3, 5 Brutwaben", "Volk 8, 30 Kilo" bleiben Messwerte)
    .replace(new RegExp(`((?:volk|beute|stock)\\s+(?:(?:nummer|nr\\.?)\\s*)?)(${nr})((?:\\s*,\\s*${nr})+)(?![\\d,.])(?=(?:[.,;:!?…]*\\s+([^\\s.,;:!?…]+))?)`, 'giu'), (alles, a, erste, rest, danach) => {
      const nrn = [erste, ...rest.split(',').map((x) => x.trim()).filter(Boolean)];
      // Unbekannte Nummern bleiben in der Liste – dann fragt die App nach („Volk 99 gibt es nicht“), statt sie zu verschlucken
      const bekannt = nrn.filter((z) => voelker.some((v) => String(v.nummer).toLowerCase() === z.toLowerCase())).length;
      if (bekannt < Math.min(2, nrn.length) || (danach && (MENGE_WORT.test(danach.toLowerCase()) || /^\d/.test(danach)))) return alles;
      return a + nrn.join(' und ');
    })
    .replace(LEER_LISTE, (alles, a, erste, rest, danach) => {
      const nrn = [erste, ...rest.trim().split(/\s+/).filter((w) => !/^(?:und|sowie)$/i.test(w))]
        .map((w) => (/^\d+$/.test(w) ? w : String(wortZuZahl(w.toLowerCase()))));
      const bekannt = nrn.every((z) => voelker.some((v) => String(v.nummer).toLowerCase() === z));
      const und = /\s(?:und|sowie)\s+\S+$/i.test(rest);
      const menge = Boolean(danach) && MENGE_WORT.test(danach.toLowerCase());
      if (menge ? !(und && bekannt) : !(und || bekannt)) return alles;
      return a + nrn.join(' und ');
    });
}
const NR_WORT = `(?:\\d+|${[...Object.keys(EINER).filter((w) => w !== 'ein'), ...Object.keys(ZEHNER)].join('|')}`
  + `|(?:ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun)und(?:${Object.keys(ZEHNER).join('|')}))(?![\\p{L}\\d%°]|[.,:/–-]\\d)`;
const LEER_LISTE = new RegExp(`(?<![\\p{L}\\d])(${VOLK_REF}\\s+(?:(?:nummer|nr\\.?)\\s*)?)(${NR_WORT})((?:[ \\t]+(?:(?:und|sowie)[ \\t]+)?${NR_WORT})+)`
  + '(?=(?:[.,;:!?…]*\\s+([^\\s.,;:!?…]+))?)', 'giu');
// Mengen-, Zeit- und Zählwörter hinter einer Zahl: „Volk 1 2 Brutwaben“, „Volk 3 12 Milben“, „Volk 1 3. Oktober“
const MENGE_WORT = new RegExp('^(?:kilo(?:gramm)?|kg|gramm|g|pfund|liter|l|milliliter|ml|prozent|%|grad|°|uhr|mal|x|stück|stk'
  + '|sekunden?|minuten?|stunden?|tag(?:e|en)?|wochen?|monat(?:e|en)?|jahr(?:e|en)?|\\p{L}*waben?|\\p{L}*zellen?|\\p{L}*näpfchen'
  + '|\\p{L}*brut|\\p{L}*gassen|rähmchen|zargen?|(?:honig|brut)?r(?:ä|a)ume?|mittelw(?:ä|a)nde?|milben?\\p{L}*|tote|streifen|platten'
  + '|tropfen|portionen|eimer|gläser|euro|cm|mm|meter|m|königinnen|ableger|bienen|drohnen\\p{L}*|besetzt[enm]?|voll[enm]?|leer[enm]?'
  + `|offen[enm]?|verdeckelt[enm]?|neu[enm]?|weitere[nm]?|${MONATE.map((x) => x.toLowerCase()).join('|')})$`, 'u');

// Sucht "Volk 3", "Volk Nummer 3", "Volk Berta", "Völker 1, 2 und 3", "alle Völker", "alle am Stand Hausgarten".
// spans: Textbereiche des Volkbezugs, damit Volknummern nicht als Messwerte gelesen werden.
export function voelkerFinden(t, voelker = [], { staende = [], volkId = null } = {}) {
  const aktive = voelker.filter((v) => !v.status || v.status === 'aktiv');
  if (/ alle(?:n)?(?: völker(?:n)?| voelker(?:n)?)? (?:am|im|vom|auf dem|auf der|in der) /.test(t)) {
    const stand = staende.find((s) => s.name && t.includes(vorbereiten(s.name)));
    if (stand) return { ids: aktive.filter((v) => v.standId === stand.id).map((v) => v.id), alle: false, standId: stand.id, spans: [], unbekannt: [] };
    if (/ stand\b/.test(t)) {
      const kontext = volkId && voelker.find((v) => v.id === volkId);
      const standId = kontext ? kontext.standId : null;
      return { ids: standId ? aktive.filter((v) => v.standId === standId).map((v) => v.id) : [], alle: false, standId, spans: [], unbekannt: [] };
    }
  }
  if (/ alle(?:n)? (?:völker|voelker|völkern)\b| bei allen\b/.test(t)) {
    return { ids: aktive.map((v) => v.id), alle: true, spans: [], unbekannt: [] };
  }
  const ids = [];
  const spans = [];
  const unbekannt = [];
  const re = new RegExp(` (${VOLK_REF})\\s+(?:(?:nummer|nr)\\s+)?((?:${VOLK_NR}|[a-zäöüß-]+)(?:\\s*(?:und|,)\\s*${VOLK_NR})*)`, 'g');
  const leerListe = new RegExp(`^${VOLK_NR}(?:\\s+${VOLK_NR})+\\s+und\\s+${VOLK_NR}(?:\\s*(?:und|,)\\s*${VOLK_NR})*`);
  let m;
  while ((m = re.exec(t))) {
    let liste = m[2];
    let ende = m.index + m[0].length;
    // "Völker 1 2 und 3": Leerzeichen als Trenner nur in der Mehrzahl
    if (/^v(?:ö|oe)lker$/.test(m[1])) {
      const l = t.slice(ende - liste.length).match(leerListe);
      if (l && l[0].length > liste.length) { liste = l[0]; ende = ende - m[2].length + liste.length; re.lastIndex = ende; }
    }
    // "Volk 3 und 8 Waben": folgt ein Wert-Wort ohne eigene Zahl, ist die letzte Listenzahl ein Messwert
    const letzte = liste.match(new RegExp(`^(.*\\S)\\s*(?:und|,)\\s*${VOLK_NR}$`));
    const danach = t.slice(ende).match(/^ (\S+)(?: (\S+))?/);
    if (letzte && danach && WERT_WORT.test(danach[1]) && !/^\d/.test(danach[2] || '')) {
      ende -= liste.length - letzte[1].length;
      liste = letzte[1];
      re.lastIndex = ende;
    }
    let bezug = false;
    for (const teil of liste.split(/\s*(?:und|,)\s*|\s+/)) {
      const k = teil.trim();
      if (!k) continue;
      const v = voelker.find((x) => String(x.nummer).toLowerCase() === k) || voelker.find((x) => x.name && x.name.toLowerCase() === k);
      if (v) { bezug = true; if (!ids.includes(v.id)) ids.push(v.id); }
      else if (/\d/.test(k)) { bezug = true; if (!unbekannt.includes(k)) unbekannt.push(k); }
    }
    if (bezug) spans.push([m.index, ende]);
  }
  return { ids, alle: false, spans, unbekannt };
}

// Wert an einem Schlüsselwort in beiden Reihenfolgen: "30 Milben" oder "Milben 30".
// Gehört die Zahl davor schon zum vorigen Wert ("Gassen 7 Brutwaben 4"), gilt die Zahl dahinter.
const WERT_WORT = /^(?:milben(?:fall)?|tage|(?:brut|honig)?waben(?:gassen)?|gassen|rähmchen|kilogramm|kilo|kg|liter|l|milliliter|ml|gramm|g)$/;

function wertAmWort(t, wortNachZahl, wortVorZahl = null, abstand = ' ') {
  const a = t.match(new RegExp(`(\\S*) ${ZAHL}${abstand}(${wortNachZahl})`));
  const b = wortVorZahl ? t.match(new RegExp(` (${wortVorZahl}) ${ZAHL}\\b`)) : null;
  if (a && !(b && WERT_WORT.test(a[1]))) return { zahl: zahl(a[2]), wort: a[3] };
  return b ? { zahl: zahl(b[2]), wort: b[1] } : null;
}

function jaNein(t, positiv, negativ) {
  if (negativ.some((r) => r.test(t))) return false;
  if (positiv.some((r) => r.test(t))) return true;
  return undefined;
}

export function datumFinden(t, heute) {
  if (/ vorgestern\b/.test(t)) return addTage(heute, -2);
  if (/ gestern\b/.test(t)) return addTage(heute, -1);
  return null;
}

// ---------------------------------------------------------------------------
// Durchsicht
// ---------------------------------------------------------------------------

export function durchsichtFelder(t) {
  const f = {};
  const erkannt = [];
  const setze = (k, v, label) => {
    if (v === undefined || v === null) return;
    f[k] = v;
    if (label) erkannt.push(label);
  };

  if (/ (?:brut in allen stadien|alle brutstadien|alle stadien)\b/.test(t)) {
    setze('stifte', true); setze('offeneBrut', true); setze('verdeckelteBrut', true, 'Brut in allen Stadien');
  }
  if (/ weisellos\b| nicht weiselrichtig\b/.test(t)) setze('weiselrichtig', false, 'weisellos');
  else if (/ weiselrichtig\b/.test(t)) setze('weiselrichtig', true, 'weiselrichtig');

  const kg = jaNein(t,
    [/ königin (?:gesehen|da|vorhanden|gefunden|gesichtet|ja)\b/],
    [/ königin nicht (?:gesehen|gefunden|da)\b/, / keine königin\b/, / königin (?:fehlt|nein|weg)\b/, / ohne königin\b/]);
  if (kg !== undefined) setze('koeniginGesehen', kg, kg ? 'Königin gesehen' : 'Königin nicht gesehen');

  if (f.stifte === undefined) {
    const v = jaNein(t, [/ (?:stifte|eier)\b/],
      [/ keine (?:stifte|eier)\b/, / (?:stifte|eier) (?:nein|keine|fehlen|nicht)\b/, / ohne (?:stifte|eier)\b/]);
    setze('stifte', v, v === undefined ? null : v ? 'Stifte' : 'keine Stifte');
  }
  if (f.offeneBrut === undefined) {
    const v = jaNein(t, [/ offene (?:brut|larven|maden)\b/, / junge (?:larven|maden)\b/],
      [/ keine offene (?:brut|larven|maden)\b/, / offene brut (?:nein|keine|fehlt)\b/]);
    setze('offeneBrut', v, v === undefined ? null : v ? 'offene Brut' : 'keine offene Brut');
  }
  if (f.verdeckelteBrut === undefined) {
    const v = jaNein(t, [/ (?:verdeckelte|gedeckelte) brut\b/],
      [/ keine (?:verdeckelte|gedeckelte) brut\b/, / (?:verdeckelte|gedeckelte) brut (?:nein|keine|fehlt)\b/]);
    setze('verdeckelteBrut', v, v === undefined ? null : v ? 'verdeckelte Brut' : 'keine verdeckelte Brut');
  }
  if (/ keine brut\b| brutfrei\b/.test(t)) {
    f.offeneBrut = false; f.verdeckelteBrut = false;
    if (f.stifte === undefined) f.stifte = false;
    erkannt.push('keine Brut');
  }

  let w = wertAmWort(t, '(?:besetzte |volle )?(?:waben(?:gassen)?|gassen|rähmchen)\\b', 'wabengassen|gassen|waben|rähmchen');
  if (w) setze('besetzteWaben', w.zahl, `${w.zahl} Wabengassen`);

  w = wertAmWort(t, 'brut(?:waben)?\\b(?! entnommen)', 'brutwaben');
  if (w) setze('brutwaben', w.zahl, `${w.zahl} Brutwaben`);

  if (/ (?:futter (?:knapp|wenig|gering|leer|reicht nicht)|wenig futter|kaum futter|futternot|kein futter|hungert)\b/.test(t)) setze('futter', 'knapp', 'Futter knapp');
  else if (/ (?:futter (?:reichlich|viel|sehr gut)|viel futter|reichlich futter)\b/.test(t)) setze('futter', 'reichlich', 'Futter reichlich');
  else if (/ (?:futter (?:ausreichend|gut|genug|genügend|ok|okay|in ordnung|reicht)|genug futter|genügend futter|ausreichend futter)\b/.test(t)) setze('futter', 'ausreichend', 'Futter ausreichend');

  if (/ (?:platz (?:eng|knapp)|braucht platz|zu eng|platzmangel)\b/.test(t)) setze('platz', 'eng', 'braucht Platz');
  else if (/ (?:platz (?:ausreichend|genug|ok|okay|gut)|genug platz)\b/.test(t)) setze('platz', 'ausreichend', 'Platz ausreichend');

  const zellen = '(?:weisel|schwarm)?zellen';
  const gebrochen = / (?:weisel|schwarm)?zellen (?:gebrochen|ausgebrochen|entfernt)\b/.test(t);
  if (new RegExp(` keine ${zellen}\\b| (?:weisel|schwarm)zellen (?:keine|nein)\\b`).test(t)) setze('weiselzellen', 'keine', 'keine Weiselzellen');
  else if (/ nachschaffung/.test(t)) setze('weiselzellen', 'nachschaffung', 'Nachschaffungszellen');
  else if (new RegExp(` (?:verdeckelte|gedeckelte) ${zellen}\\b| (?:weisel|schwarm)zellen (?:verdeckelt|gedeckelt)\\b`).test(t)) setze('weiselzellen', 'verdeckelt', 'Weiselzellen verdeckelt');
  else if (new RegExp(` offene ${zellen}\\b| zellen mit (?:larven?|maden?)\\b| (?:weisel|schwarm)zellen (?:offen|mit larven?)\\b`).test(t)) setze('weiselzellen', 'offen', 'Weiselzellen mit Larve');
  else if (new RegExp(` bestiftete ${zellen}\\b| (?:weisel|schwarm)zellen bestiftet\\b`).test(t)) setze('weiselzellen', 'bestiftet', 'Weiselzellen bestiftet');
  else if (/ (?:spiel)?näpfchen\b/.test(t)) setze('weiselzellen', 'naepfchen', 'Spielnäpfchen');
  else if (/ (?:weisel|schwarm)zellen?\b/.test(t) && !gebrochen) setze('weiselzellen', 'offen', 'Weiselzellen');

  // Beurteilung nach D.I.B. (4 = beste Stufe)
  let m = t.match(/ sanftmut ([1-4])\b/);
  if (m) setze('sanftmut', Number(m[1]), `Sanftmut ${m[1]}`);
  else if (/ sehr sanft\b| sanftmütig\b/.test(t)) setze('sanftmut', 4, 'sehr sanft');
  else if (/ (?:bösartig|aggressiv|stechlustig|stechfreudig|sticht stark)\b/.test(t)) setze('sanftmut', 1, 'bösartig');
  else if (/ (?:nervös|stechig)\b/.test(t)) setze('sanftmut', 2, 'nervös');
  else if (/ sanft\b/.test(t)) setze('sanftmut', 3, 'sanft');

  m = t.match(/ wabensitz ([1-4])\b/);
  if (m) setze('wabensitz', Number(m[1]), `Wabensitz ${m[1]}`);
  else if (/ (?:wabensitz|sitzt) fest\b/.test(t)) setze('wabensitz', 4, 'Wabensitz fest');
  else if (/ (?:wabensitz|sitzt) ruhig\b/.test(t)) setze('wabensitz', 3, 'Wabensitz ruhig');
  else if (/ (?:wabensitz (?:laufend|unruhig)|bienen laufen|laufen stark)\b/.test(t)) setze('wabensitz', 2, 'Wabensitz laufend');
  else if (/ (?:wabensitz )?flüchtig\b/.test(t)) setze('wabensitz', 1, 'Wabensitz flüchtig');

  m = t.match(/ schwarmtrieb ([1-4])\b/);
  if (m) setze('schwarmtrieb', Number(m[1]), `Schwarmtrieb ${m[1]}`);
  else if (/ (?:keine schwarmstimmung|kein schwarmtrieb|schwarmträge|schwarmtrieb fehlt)\b/.test(t)) setze('schwarmtrieb', 4, 'kein Schwarmtrieb');
  else if (/ (?:starke schwarmstimmung|schwarmtrieb sehr stark|will schwärmen|schwarmwütig)\b/.test(t)) setze('schwarmtrieb', 1, 'starker Schwarmtrieb');
  else if (/ (?:leichte schwarmstimmung|leicht lenkbar)\b/.test(t)) setze('schwarmtrieb', 3, 'leicht lenkbar');
  else if (/ (?:schwarmstimmung|schwer lenkbar)\b/.test(t)) setze('schwarmtrieb', 2, 'Schwarmstimmung');

  // Brutbild und Krankheitszeichen; verneinte zählen nicht: „keine Kalkbrut“, „nicht drohnenbrütig“,
  // „keine Anzeichen von Kalkbrut“, „kein Verdacht auf Faulbrut“, „Kalkbrut nicht gesehen“, „Faulbrut negativ“
  if (/ (?:leicht lückiges brutbild|brutbild leicht lückig)\b/.test(t)) setze('brutbild', 'leicht_lueckig', 'Brutbild leicht lückig');
  else if (/ (?:lückiges brutbild|brutbild lückig|lückenhaftes brutbild|brutbild lückenhaft)\b/.test(t)) setze('brutbild', 'lueckig', 'Brutbild lückig');
  else if (/ (?:geschlossenes brutbild|brutbild geschlossen)\b/.test(t)) setze('brutbild', 'geschlossen', 'Brutbild geschlossen');
  // Auch als Korrektur im Diktat: „Faulbrut nein“, „Faulbrut doch nicht“, „Kalkbrut streichen“. Nur verneinte
  // Nennungen landen in ohne (das Formular wählt den Chip dann ab), eine bejahte im selben Satz geht vor.
  const krankheit = [];
  const ohne = [];
  const zeichen = (id, wort, label) => {
    const vorne = new RegExp(` (?:kein|keine|keinen|keiner|ohne|nicht)(?: (?:anzeichen|zeichen|spuren?|hinweise?|verdacht|befall)(?: (?:von|für|auf|mit|einer?|einen)){0,2})? (?:${wort})\\S*`, 'g');
    const hinten = new RegExp(` (?:${wort})\\S*(?: (?:ist|war|sind|waren))? (?:nicht (?:gesehen|gefunden|festgestellt|vorhanden|erkennbar|bestätigt|zu sehen)|negativ|ausgeschlossen|ausgeräumt|nichts|nein|doch nicht|weg|entfernen|streichen|löschen)(?= )`, 'g');
    const rest = t.replace(vorne, ' ').replace(hinten, ' ');
    if (new RegExp(` (?:${wort})`).test(rest)) { if (!krankheit.includes(id)) { krankheit.push(id); erkannt.push(label); } }
    else if (rest !== t) ohne.push({ id, label });
  };
  zeichen('kalkbrut', 'kalkbrut', 'Kalkbrut');
  zeichen('sackbrut', 'sackbrut', 'Sackbrut');
  zeichen('verkrueppelte_fluegel', 'verkrüppelte flügel|verkrüppelten flügeln|flügeldeformation|dwv\\b', 'verkrüppelte Flügel');
  zeichen('kotspuren', 'kotspuren|kotflecken|durchfall|ruhr\\b', 'Kotspuren');
  zeichen('raeuberei', 'räuberei|wird ausgeraubt|ausgeräubert', 'Räuberei');
  zeichen('wachsmotte', 'wachsmotte', 'Wachsmotte');
  zeichen('faulbrut_verdacht', 'faulbrut|verdacht auf faulbrut', 'Faulbrut-Verdacht');
  zeichen('drohnenbruetig', 'drohnenbrütig|buckelbrütig|buckelbrut|afterweisel', 'drohnenbrütig');
  if (krankheit.length) f.krankheit = krankheit;

  const massnahmen = [];
  const mass = (id, re, label) => {
    if (re.test(t) && !massnahmen.includes(id)) { massnahmen.push(id); erkannt.push(label); }
  };
  mass('honigraum_auf', / (?:honigraum|honigzarge) (?:auf|aufgesetzt|gegeben|drauf|draufgesetzt|aufsetzen)\b/, 'Honigraum aufgesetzt');
  mass('honigraum_ab', / (?:honigraum|honigzarge) (?:ab|abgenommen|runter|weg)\b/, 'Honigraum abgenommen');
  mass('erweitert', / (?:erweitert|brutraum erweitert|zarge (?:gegeben|aufgesetzt))\b/, 'erweitert');
  mass('mittelwaende', / mittelw(?:and|ände)\b/, 'Mittelwände gegeben');
  mass('drohnenrahmen_geschnitten', / (?:drohnenrahmen|drohnenbrut|drohnenwabe) (?:geschnitten|ausgeschnitten)\b| drohnen geschnitten\b/, 'Drohnenbrut geschnitten');
  if (!massnahmen.includes('drohnenrahmen_geschnitten')) {
    mass('drohnenrahmen_gegeben', / drohnenrahmen (?:gegeben|eingehängt|eingesetzt|rein)\b/, 'Drohnenrahmen gegeben');
  }
  if (gebrochen) mass('weiselzellen_gebrochen', /./, 'Weiselzellen gebrochen');
  mass('zwischenableger', / zwischenableger\b/, 'Zwischenableger');
  if (!massnahmen.includes('zwischenableger')) mass('ableger_gebildet', / ableger (?:gebildet|gemacht|erstellt|gezogen|abgenommen)\b/, 'Ableger gebildet');
  mass('brutwaben_entnommen', / (?:brutwaben?|brut) entnommen\b/, 'Brutwaben entnommen');
  mass('futterwaben_gegeben', / futterwaben? (?:gegeben|zugehängt|eingehängt)\b/, 'Futterwaben gegeben');
  mass('koenigin_zugesetzt', / königin (?:zugesetzt|eingeweiselt|zugegeben)\b/, 'Königin zugesetzt');
  mass('eingeengt', / (?:eingeengt|schied gesetzt)\b/, 'eingeengt');
  mass('vereinigt', / vereinigt\b/, 'vereinigt');
  mass('absperrgitter', / absperrgitter\b/, 'Absperrgitter');
  if (massnahmen.length) f.massnahmen = massnahmen;

  return { felder: f, erkannt, ...(ohne.length ? { ohne } : {}) };
}

// ---------------------------------------------------------------------------
// Weitere Eintragsarten
// ---------------------------------------------------------------------------

function varroaFelder(t) {
  const f = {};
  const erkannt = [];
  if (/ puderzucker/.test(t)) f.methode = 'puderzucker';
  else if (/ auswasch/.test(t)) f.methode = 'auswaschen';
  else if (/ nach (?:der )?behandlung\b| behandlungskontrolle\b/.test(t)) f.methode = 'nachbehandlung';
  else f.methode = 'gemuell';
  erkannt.push({ gemuell: 'Gemülldiagnose', puderzucker: 'Puderzuckermethode', auswaschen: 'Auswaschmethode', nachbehandlung: 'nach Behandlung' }[f.methode]);

  const w = wertAmWort(t, '(?:tote )?milben?(?:fall)?\\b', 'milben(?:fall)?');
  if (w) { f.milben = w.zahl; erkannt.push(`${f.milben} Milben`); }
  if (/ (?:pro|am|je) tag\b| täglich\b/.test(t)) { f.tage = 1; erkannt.push('pro Tag'); }
  const tg = wertAmWort(t, 'tagen?\\b', 'tage');
  if (tg && f.methode !== 'puderzucker' && f.methode !== 'auswaschen') { f.tage = tg.zahl; erkannt.push(`${f.tage} Tage`); }
  const m = t.match(new RegExp(` ${ZAHL} ?(?:gramm|g)\\b`));
  if (m) { f.gramm = zahl(m[1]); erkannt.push(`${f.gramm} g Bienen`); }
  return { felder: f, erkannt };
}

function mengeFinden(t) {
  const m = wertAmWort(t, '(?:kilogramm|kilo|kg|liter|l|milliliter|ml|gramm|g)\\b', 'kilogramm|kilo|kg|liter|milliliter|ml|gramm', ' ?');
  if (!m) return null;
  const e = m.wort;
  const einheit = e.startsWith('kilo') || e === 'kg' ? 'kg' : e.startsWith('milli') || e === 'ml' ? 'ml' : e === 'liter' || e === 'l' ? 'l' : 'g';
  return { menge: m.zahl, einheit };
}

const fmt = (n) => String(n).replace('.', ',');

function fuetterungFelder(t) {
  const f = {};
  const erkannt = [];
  const menge = mengeFinden(t);
  if (menge) {
    // Futtermengen werden in kg geführt; 1 Liter Zuckerlösung 3:2 wiegt etwa 1,3 kg.
    f.menge = menge.einheit === 'l' ? Math.round(menge.menge * 13) / 10 : menge.einheit === 'g' || menge.einheit === 'ml' ? menge.menge / 1000 : menge.menge;
    erkannt.push(menge.einheit === 'l' ? `${fmt(menge.menge)} l ≈ ${fmt(f.menge)} kg` : `${fmt(f.menge)} kg`);
  }
  const arten = [
    [/ (?:futter)?teig\b/, 'Futterteig'], [/ (?:zucker|futter|api)?(?:sirup|invert)/, 'Sirup (Invertzucker)'],
    [/ (?:1 zu 1|eins zu eins|1:1)\b/, 'Zuckerlösung 1:1'], [/ (?:zuckerwasser|zuckerlösung|3 zu 2|3:2)\b/, 'Zuckerlösung 3:2'],
    [/ futterwaben?\b/, 'Futterwaben'], [/ honig\b/, 'Eigener Honig'],
  ];
  for (const [re, name] of arten) if (re.test(t)) { f.futterart = name; erkannt.push(name); break; }
  if (/ (?:eingefüttert|einfütter|winterfutter)/.test(t)) f.zweck = 'Einfütterung';
  else if (/ reiz/.test(t)) f.zweck = 'Reizfütterung';
  else if (/ not(?:fütter|futter)/.test(t)) f.zweck = 'Notfütterung';
  if (f.zweck) erkannt.push(f.zweck);
  return { felder: f, erkannt };
}

function ernteFelder(t) {
  const f = {};
  const erkannt = [];
  const menge = mengeFinden(t);
  if (menge && (menge.einheit === 'kg' || menge.einheit === 'g')) {
    f.menge = menge.einheit === 'g' ? menge.menge / 1000 : menge.menge;
    erkannt.push(`${fmt(f.menge)} kg`);
  }
  const w = wertAmWort(t, '(?:honig)?waben\\b|rähmchen\\b', '(?:honig)?waben|rähmchen');
  if (w) { f.waben = w.zahl; erkannt.push(`${f.waben} Waben`); }
  const m = t.match(new RegExp(` wassergehalt (?:von )?${ZAHL}`));
  if (m) { f.wassergehalt = zahl(m[1]); erkannt.push(`Wassergehalt ${fmt(f.wassergehalt)} %`); }
  const sorten = [
    [/ raps/, 'Raps'], [/ obst/, 'Obstblüte'], [/ löwenzahn/, 'Löwenzahn'], [/ (?:robinie|akazie)/, 'Robinie'],
    [/ linde/, 'Linde'], [/ wald/, 'Wald'], [/ heide/, 'Heide'], [/ kastanie/, 'Kastanie'],
    [/ früh(?:tracht|jahr)/, 'Frühtracht'], [/ sommer/, 'Sommertracht'], [/ blüten/, 'Blütenhonig'],
  ];
  for (const [re, name] of sorten) if (re.test(t)) { f.sorte = name; erkannt.push(name); break; }
  if (/ (?:honigraum|honigzarge) (?:ab|abgenommen|runter)\b/.test(t)) { f.honigraumAb = true; erkannt.push('Honigraum abgenommen'); }
  return { felder: f, erkannt };
}

// Gewicht der Beute (Stockwaage): „Volk 1 wiegt 32 Kilo“, „Gewicht 32,5 kg“, „Stockwaage 32 kg“, „32 Kilo schwer“.
// Ohne Stichwort ist eine Kilozahl kein Gewicht („5 Kilo Futterteig“, „14 Kilo Raps“).
const KG = '(?:kilogramm|kilo|kg)';
const GEWICHT_STICHWORT = '(?:wiegt|gewogen|gewicht|stockgewicht|gesamtgewicht|stockwaage|waage)';
const UNGEFAEHR = '(?:(?:jetzt|nur|noch|je|jeweils|etwa|ungefähr|circa|ca|rund|knapp|gut|fast|über|unter|genau|zeigt|ist|sind|beträgt|bei|mit|auf) )*';
// „Volk 1 und 2 wiegen je 30 Kilo“: „wiegen“ nur mit Zahl („Völker wiegen“ bleibt ein Ziel)
// „Volk 10 hat ungefähr 8 Kilo“, „Volk 9 ungefähr auf 30 Kilo“ – nicht mit Futter oder Honig dahinter
const KILO_STAND = `(?: hat| haben| ist| sind| steht| stehen| liegt| liegen| auf) ${UNGEFAEHR}${ZAHL} ?${KG}(?! (?:\\p{L}*(?:futter|zucker|sirup|honig|teig|wasser|fondant|invert)|apifonda|gefüttert|geerntet|geschleudert))(?![\\p{L}])`;
export const GEWICHT_WORT = new RegExp(` ${GEWICHT_STICHWORT}\\b| wiegen ${UNGEFAEHR}\\d| ${ZAHL} ?${KG} schwer\\b|${KILO_STAND}`, 'u');

export function gewichtFelder(t) {
  const f = {};
  const m = t.match(new RegExp(` (?:${GEWICHT_STICHWORT}|wiegen) ${UNGEFAEHR}${ZAHL}(?: ?${KG})?(?= )`))
    || t.match(new RegExp(` ${ZAHL} ?${KG}(?= )`))
    || t.match(new RegExp(`^ ${ZAHL} $`));
  if (m) f.kg = zahl(m[1]);
  return { felder: f, erkannt: m ? [`${fmt(f.kg)} kg`] : [] };
}

function behandlungFelder(t) {
  const f = { art: 'arzneimittel' };
  const erkannt = [];
  const bio = [
    [/ drohnenbrut\b/, 'drohnenbrut', 'Drohnenbrut entnommen'],
    [/ (?:totale |komplette |vollständige )?brutentnahme\b/, 'brutentnahme', 'Brutentnahme'],
    [/ bannwabe/, 'bannwabe', 'Bannwabenverfahren'], [/ (?:brutpause|gekäfigt|käfig)/, 'brutpause', 'Brutpause'],
    [/ kunstschwarm\b/, 'kunstschwarm', 'Kunstschwarm'],
  ];
  for (const [re, id, label] of bio) {
    if (re.test(t)) { f.art = 'biotechnisch'; f.verfahren = id; erkannt.push(label); break; }
  }
  if (f.art === 'arzneimittel') {
    // Nur ein eindeutiger Handelsname setzt das Präparat; ein bloßer Wirkstoff ("Oxalsäure") nur den Wirkstoff.
    const mittel = [
      [/ formivar (60|85)\b/, (m) => `Formivar ${m[1]}`], [/ maqs\b/, 'MAQS'], [/ formicpro\b/, 'Formicpro'], [/ oxuvar/, 'Oxuvar 5,7 %'],
      [/ oxybee\b/, 'Oxybee'], [/ varromed\b/, 'VarroMed'], [/ bienenwohl\b/, 'Dany’s BienenWohl'], [/ (?:api[- ]?)?bioxal\b/, 'Api-Bioxal'],
      [/ thymovar\b/, 'Thymovar'], [/ apiguard\b/, 'Apiguard'], [/ api ?life/, 'ApiLife Var'],
      [/ ameisen(?:säure)? (60|85) ?(?:%|prozent)/, (m) => `Ameisensäure ${m[1]} % ad us. vet.`],
      [/ milchsäure 15 ?(?:%|prozent)/, 'Milchsäure 15 % ad us. vet.'],
    ];
    const wirkstoffe = [[/ (?:ameisen(?:säure)?|formivar)\b/, 'Ameisensäure'], [/ oxal(?:säure)?\b/, 'Oxalsäure'], [/ milchsäure\b/, 'Milchsäure'], [/ thymol\b/, 'Thymol']];
    for (const [re, name] of mittel) {
      const m = t.match(re);
      if (m) { f.mittel = typeof name === 'function' ? name(m) : name; f.wirkstoff = wirkstoffZuMittel(f.mittel); erkannt.push(f.mittel); break; }
    }
    if (!f.mittel) for (const [re, name] of wirkstoffe) if (re.test(t)) { f.wirkstoff = name; erkannt.push(name); break; }
    const anw = [[/träufel/, 'Träufeln'], [/sprüh/, 'Sprühen'], [/verdampf|sublim/, 'Verdampfen'], [/verdunst/, 'Verdunster'], [/schwammtuch/, 'Schwammtuch'], [/streifen/, 'Streifen']];
    for (const [re, name] of anw) if (re.test(t)) { f.anwendung = name; erkannt.push(name); break; }
    const menge = mengeFinden(t);
    if (menge) { f.menge = menge.menge; f.einheit = menge.einheit; erkannt.push(`${fmt(menge.menge)} ${menge.einheit}`); }
    if (menge && / (?:pro|je) wabe(?:ngasse)?\b/.test(t)) {
      f.mengeBezug = 'wabe';
      f.notiz = `${fmt(menge.menge)} ${menge.einheit} je Wabe`;
      erkannt[erkannt.length - 1] += ' je Wabe';
    }
    const m = t.match(/ charge ([a-z0-9-]+)/);
    if (m) { f.charge = m[1].toUpperCase(); erkannt.push(`Charge ${f.charge}`); }
  }
  return { felder: f, erkannt };
}

export const PARSER = { durchsicht: durchsichtFelder, varroa: varroaFelder, behandlung: behandlungFelder, fuetterung: fuetterungFelder, ernte: ernteFelder, gewicht: gewichtFelder };

// ---------------------------------------------------------------------------
// Aufgaben / Erinnerungen
// ---------------------------------------------------------------------------

const WOCHENTAG_NAMEN = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];
const MONATS_NAMEN = MONATE.map((x) => x.toLowerCase());
const DATUM_MONAT = `\\d{1,2}\\.?\\s+(?:${MONATS_NAMEN.join('|')})(?:\\s+\\d{4})?`;
const DATUM_ZAHL = '\\d{1,2}\\.\\d{1,2}\\.(?:\\d{4}|\\d{2})?';

// "am 20. Oktober", "20.10.", "20.10.2026"; ohne Jahr und schon vorbei → nächstes Jahr
function kalenderDatum(original, heute) {
  const o = ` ${String(original).toLowerCase()} `;
  let m = o.match(new RegExp(`\\s(\\d{1,2})\\.?\\s+(${MONATS_NAMEN.join('|')})(?:\\s+(\\d{4}))?(?=[\\s.,!?])`));
  let tag; let monat; let jahr;
  if (m) { tag = Number(m[1]); monat = MONATS_NAMEN.indexOf(m[2]) + 1; jahr = m[3] ? Number(m[3]) : null; }
  else if ((m = o.match(/\s(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?(?=[\s,!?])/))) {
    tag = Number(m[1]); monat = Number(m[2]); jahr = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : null;
  } else return null;
  const iso = (j) => `${j}-${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
  const [hj] = heute.split('-').map(Number);
  let d = iso(jahr || hj);
  if (!jahr && d < heute) d = iso(hj + 1);
  const pruef = new Date(`${d}T12:00:00`);
  if (Number.isNaN(pruef.getTime()) || pruef.getDate() !== tag || pruef.getMonth() + 1 !== monat) return null;
  return d;
}

export function faelligkeit(t, heute, original = '') {
  let m;
  if (/ übermorgen\b/.test(t)) return addTage(heute, 2);
  if (/ morgen\b/.test(t)) return addTage(heute, 1);
  if (/ heute\b/.test(t)) return heute;
  if ((m = t.match(/ in (\d+) tagen?\b/))) return addTage(heute, Number(m[1]));
  if ((m = t.match(/ in (\d+) wochen?\b/))) return addTage(heute, 7 * Number(m[1]));
  if (/ in einer woche\b| nächste woche\b/.test(t)) return addTage(heute, 7);
  if ((m = t.match(/ in (\d+) monaten?\b/))) return addTage(heute, 30 * Number(m[1]));
  if (/ in einem monat\b/.test(t)) return addTage(heute, 30);
  if ((m = t.match(/ (sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag)\b/))) {
    const [j, mo, ta] = heute.split('-').map(Number);
    const jetzt = new Date(j, mo - 1, ta, 12).getDay();
    return addTage(heute, (WOCHENTAG_NAMEN.indexOf(m[1]) - jetzt + 7) % 7 || 7);
  }
  return kalenderDatum(original, heute);
}

const regexText = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Titel aus dem Originaltext (Groß-/Kleinschreibung bleibt erhalten).
export function aufgabenTitel(original, voelker = []) {
  const ende = '(?=[\\s.,!?]|$)';
  // Nach "Volk"/"Völker" nur eine Nummer oder einen vorhandenen Volknamen entfernen – "Völker wiegen" bleibt
  const namen = voelker.map((v) => v.name).filter((n) => n && /^[\p{L}-]+$/u.test(n)).map(regexText);
  const volkWort = `(?:\\d\\S*${namen.length ? `|${namen.join('|')}` : ''})`;
  const weg = [
    `(?:über)?morgen`, `heute`, `in\\s+\\S+\\s+(?:tagen?|wochen?|monaten?|monat)`, `nächste\\s+woche`,
    `(?:am\\s+|nächsten\\s+)?(?:${WOCHENTAG_NAMEN.join('|')})`,
    `(?:am\\s+|zum\\s+|bis\\s+(?:zum\\s+)?)?(?:${DATUM_MONAT}|${DATUM_ZAHL})`,
    `(?:erinnere?|erinner)\\s+mich`, `erinnerung`, `neue\\s+aufgabe`, `aufgabe`, `todo`, `to\\s+do`, `nicht\\s+vergessen`, `denk\\s+daran`,
    `(?:für\\s+|bei\\s+|an\\s+)?alle(?:n)?\\s+(?:völker(?:n)?|voelker(?:n)?)`, `bei\\s+allen`,
    `(?:für\\s+|bei\\s+|an\\s+)?(?:(?:volk|völker|voelker)\\s+(?:(?:nummer|nr\\.?)\\s+)?${volkWort}|(?:beute|stock)\\s+(?:(?:nummer|nr\\.?)\\s+)?\\d\\S*)(?:(?:\\s*,\\s*|\\s+und\\s+)(?:\\d+[a-z]?${namen.length ? `|${namen.join('|')}` : ''}))*`,
  ];
  let s = ` ${original} `;
  for (const w of weg) s = s.replace(new RegExp(`(^|\\s)${w}${ende}`, 'gi'), ' ');
  s = s.replace(/[:;]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:an|zu)\s+(?:die|den|das|der)\s+(?=\S)/i, '').replace(/^(?:an|zu|dass|daran|ans|zum|zur)\s+/i, '').replace(/\s+(?:an|zu)$/i, '').replace(/^[,.\s-]+|[,.\s-]+$/g, '');
  return grossAnfang(s);
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

const ZIELE = [
  [/ (?:heute|start|startseite|übersicht)\b/, '/heute'],
  [/ (?:aufgaben|erinnerungen|termine)\b/, '/aufgaben'],
  [/ (?:bienenjahr|kalender|arbeitskalender)\b/, '/bienenjahr'],
  [/ (?:gesundheit|krankheiten|glossar)\b/, '/gesundheit'],
  [/ bestandsbuch\b/, '/bestandsbuch'],
  [/ (?:auswertung|statistik)\b/, '/auswertung'],
  [/ (?:stände|standorte)\b/, '/staende'],
  [/ einstellungen\b/, '/einstellungen'],
  [/ (?:sprachbefehle|hilfe)\b/, '/sprache'],
  [/ (?:daten|datensicherung|sicherung|backup|synchronisation)\b/, '/daten'],
  [/ (?:völker|volksliste)\b/, '/voelker'],
];

// ---------------------------------------------------------------------------
// Hauptfunktion
// ---------------------------------------------------------------------------

export const BEHANDLUNGS_WORT = /behandl|behandel|ameisensäure|oxalsäure|milchsäure|thymo|apiguard|formivar|maqs|oxuvar|oxybee|varromed|bienenwohl|bioxal|api ?life|brutentnahme|bannwabe|brutpause/;
export const DIAGNOSE_WORT = /milbe|gemüll|windel|puderzucker|auswasch|varroakontrolle|diagnose/;
// Nur eine durchgeführte Behandlung (Vergangenheit) schlägt Diagnosedaten
export const BEHANDELT_WORT = / (?:behandelt|geträufelt|eingesetzt|eingelegt|eingehängt|verdampft|sublimiert|aufgelegt|gesprüht)\b/;
// "muss behandelt werden" ist geplant
export const DURCHGEFUEHRT = new RegExp(`${BEHANDELT_WORT.source}(?! (?:werden|wird)\\b)`);
export const GEPLANT_WORT = / (?:nötig|notwendig|erforderlich|geplant|planen|muss|müssen|sollte|sollten)\b/;

export function typErkennen(t) {
  const behandlung = BEHANDLUNGS_WORT.test(t);
  const geplant = GEPLANT_WORT.test(t);
  if (DIAGNOSE_WORT.test(t) && (!behandlung || / nach (?:der )?behandlung\b/.test(t) || geplant || !BEHANDELT_WORT.test(t))) return 'varroa';
  // "behandelt, Wiederholung nötig": die durchgeführte Behandlung zählt
  if (behandlung && (!geplant || DURCHGEFUEHRT.test(t))) return 'behandlung';
  if (/ varroa/.test(t) && !behandlung) return 'varroa';
  if (/ (?:gefüttert|fütterung|füttern|futter gegeben|eingefüttert|futterteig|sirup|zuckerwasser)\b/.test(t)) return 'fuetterung';
  if (/ (?:ernte|geerntet|geschleudert|honigernte|abgeerntet)\b/.test(t)) return 'ernte';
  if (GEWICHT_WORT.test(t)) return 'gewicht';
  if (/ (?:durchsicht|durchgesehen|kontrolle|kontrolliert|nachgeschaut)\b/.test(t)) return 'durchsicht';
  if (Object.keys(durchsichtFelder(t).felder).length) return 'durchsicht';
  return null;
}

// Ableger bilden (tw: Text mit ausgeblendetem Volkbezug „§“). Erkannt nur, wenn der Satz damit beginnt:
// „(zwei) Ableger aus/von Volk …“, „Volk 2 Ableger bilden“, „bilde/mache einen Ableger …“ – nie bei „Ableger gebildet“
// in einer Durchsicht und nie, wenn weitere Befunde (Futter, Königin gesehen, Milben …) mitgesprochen werden:
// dann bleibt es eine Durchsicht bzw. Varroa-Diagnose, damit nichts Gesagtes verloren geht.
const ABLEGER_WORT = '(?:zwischen|brut)?ableger';
const ABLEGER_ANFANG = new RegExp('^ (?:(?:heute|gestern|vorgestern) )?(?:(?:aus|von|vom|bei|für) (?:dem )?)?(?:§ )?(?:(?:heute|gestern|vorgestern) )?'
  + `(?:(?:\\d+|eine?n?) )?(?:${ABLEGER_WORT} (?:(?:heute|gestern|vorgestern) )?(?:aus|von|vom) (?:dem )?§|${ABLEGER_WORT} (?:bilden|machen|erstellen|anlegen)\\b)`
  + `|^ (?:(?:heute|gestern|vorgestern) )?(?:§ )?(?:ich )?(?:bilde|bild|mache|mach|erstelle|lege) (?:\\S+ ){0,2}${ABLEGER_WORT}\\b`);
// Durchsicht-Felder, die zu einem Ableger gehören (Waben, Zellen); alles andere ist ein eigener Befund
const ABLEGER_FELDER = ['brutwaben', 'besetzteWaben', 'weiselzellen', 'massnahmen', 'stifte', 'offeneBrut', 'verdeckelteBrut'];
export function ablegerBefehl(tw, { staende = [] } = {}) {
  if (/ (?:durchsicht|durchgesehen|kontrolle|kontrolliert|nachgeschaut)\b/.test(tw)) return null;
  if (!ABLEGER_ANFANG.test(tw)) return null;
  const typ = typErkennen(tw);
  if (typ && typ !== 'durchsicht') return null;
  if (Object.keys(durchsichtFelder(tw).felder).some((k) => !ABLEGER_FELDER.includes(k))) return null;
  // „eine Futterwabe“, „einen Ableger“: unbestimmter Artikel als Anzahl
  const t = tw.replace(/ (?:eine|einer|einen|einem) (?=(?:brut|futter)?waben?\b|(?:zwischen|brut)?ableger\b)/g, ' 1 ');
  const r = { art: / zwischenableger\b/.test(t) ? 'zwischenableger' : / brutableger\b/.test(t) ? 'brutableger' : 'ableger' };
  const m = t.match(new RegExp(` (\\d+) ${ABLEGER_WORT}\\b`));
  if (m) r.anzahl = Number(m[1]);
  const erkannt = [`${r.anzahl ? `${r.anzahl} ` : ''}${ABLEGER_ARTEN[r.art]}`];
  const brut = wertAmWort(t, 'brutwaben?\\b', 'brutwaben?');
  if (brut) { r.brutwaben = brut.zahl; erkannt.push(`${fmt(brut.zahl)} ${brut.zahl === 1 ? 'Brutwabe' : 'Brutwaben'}`); }
  const futter = wertAmWort(t, 'futterwaben?\\b', 'futterwaben?');
  if (futter) { r.futterwaben = futter.zahl; erkannt.push(`${fmt(futter.zahl)} ${futter.zahl === 1 ? 'Futterwabe' : 'Futterwaben'}`); }
  const beweiselung = [
    [/ (?:mit (?:der )?(?:alten )?königin|mutterkönigin|königin des muttervolke?s|alte königin)\b/, 'mutterkoenigin'],
    [/ unbegattete?[nrms]? königin\b/, 'unbegattet'],
    [/ begattete?[nrms]? königin\b/, 'begattet'],
    // Nur eine reife (verdeckelte) Zelle; offene oder bestiftete Zellen und eine bloße „Weiselzelle“ wählt man im Dialog
    [/ (?:(?:schlupf)?reife?[nrms]? (?:weisel)?zellen?|(?:verdeckelte?[nrms]?|gedeckelte?[nrms]?) (?:weisel)?zellen?|(?:weisel)?zellen? (?:schlupf)?reif|weiselzellen? (?:verdeckelt|gedeckelt))\b/, 'reife_zelle'],
    [/ (?:nachschaffung|nachschaffen|nachziehen|zieht nach|ziehen nach)\b/, 'nachschaffung'],
  ];
  for (const [re, id] of beweiselung) if (re.test(t)) { r.beweiselung = id; erkannt.push(BEWEISELUNG[id]); break; }
  // Ziel-Stand: der nach „auf/zur/zum/nach“ genannte („auf die Obstwiese vom Hausgarten“), sonst der zuletzt genannte
  const genannt = staende.filter((s) => s.name && t.includes(vorbereiten(s.name)));
  const ziel = (s) => new RegExp(` (?:auf|zur|zum|nach|in|an) (?:die |den |der |dem |das )?${regexText(vorbereiten(s.name).trim())}\\b`).test(t);
  const stand = genannt.find(ziel) || genannt.sort((a, b) => t.lastIndexOf(vorbereiten(b.name)) - t.lastIndexOf(vorbereiten(a.name)))[0];
  if (stand) { r.standId = stand.id; erkannt.push(`auf ${stand.name}`); }
  r.erkannt = erkannt;
  return r;
}

const SCAN_ZIEL = '(?:den |einen |die )?(?:qr(?:[- ]?code)?|q r|kuh er|aufkleber|beute|code)';
const SCANNEN = new RegExp(`^ (?:${SCAN_ZIEL} )?(?:scannen|scanne|scan|einscannen) $|^ (?:scanne|scannen|scan) ${SCAN_ZIEL} $|^ (?:(?:öffne|starte) (?:den )?)?(?:qr[- ]?)?scanner $`);

// „Rundgang beenden“, „beende den Rundgang“, „Rundgang abbrechen“ (speichert offene Eingaben vorher, wie „beenden“)
const RUNDGANG_ENDE = /^ (?:(?:stand)?rundgang (?:beenden|ende|fertig|abschließen|abbrechen)|(?:beende|beenden) (?:den )?(?:stand)?rundgang) $/;

export function parseBefehl(rohtext, { voelker = [], heute, volkId = null, formular = null, staende = [] } = {}) {
  const roh = String(rohtext || '').trim();
  if (!roh) return { aktion: 'unbekannt', text: roh };
  let { befehl, notiz } = notizAbtrennen(ordinalDatum(roh));
  let t = vorbereiten(zahlenNormalisieren(vorbereiten(volkListenVorbereiten(befehl, voelker))));

  // Steuerbefehle und Felder im geöffneten Formular
  if (formular) {
    if (/^ (?:speichern|sichern|eintrag speichern) $/.test(t)) return { aktion: 'speichern', text: roh };
    if (/^ (?:fertig|stopp|stop|ende|aufhören) $/.test(t)) return { aktion: 'stopp', text: roh };
    // „verwerfen“ verwirft im Standrundgang nur die Eingaben zum offenen Volk, „abbrechen“ verlässt das Formular
    if (/^ (?:abbrechen|verwerfen) $/.test(t)) return { aktion: 'abbrechen', ...(/verwerfen/.test(t) ? { verwerfen: true } : {}), text: roh };
    if (/^ (?:weiter|nächstes volk|nächste volk|nächstes|speichern und weiter) $/.test(t)) return { aktion: 'weiter', text: roh };
    if (/^ (?:überspringen|nächstes ohne speichern|ohne speichern weiter) $/.test(t)) return { aktion: 'ueberspringen', text: roh };
    if (RUNDGANG_ENDE.test(t)) return { aktion: 'rundgangEnde', text: roh };
    if (/^ zurück (?:zu|zum) /.test(t)) {
      const z = voelkerFinden(t, voelker);
      if (z.ids.length) return { aktion: 'zurueckZu', volkIds: z.ids, text: roh };
    }
    let speichern = false;
    if (/ (?:und )?speichern $/.test(t)) { speichern = true; t = t.replace(/ (?:und )?speichern $/, ' '); }
    if (formular === 'notiz') {
      const text = notiz || roh.replace(/\s*(?:und\s+)?speichern\s*$/i, '');
      return { aktion: 'felder', typ: 'notiz', felder: { text }, erkannt: [notizLabel(text)], speichern, text: roh };
    }
    const res = PARSER[formular] ? PARSER[formular](t) : { felder: {}, erkannt: [] };
    if (formular === 'varroa' && !/ (?:puderzucker|auswasch|nach (?:der )?behandlung)/.test(t)) { delete res.felder.methode; res.erkannt.shift(); }
    if (formular === 'behandlung' && !res.felder.verfahren) delete res.felder.art;
    // Verneinte Krankheitszeichen wählen im Formular den Chip ab (Korrektur einer Fehlerkennung)
    if (res.ohne) { res.felder.krankheitOhne = res.ohne.map((x) => x.id); res.erkannt.push(...res.ohne.map((x) => `${x.label}: nein`)); }
    if (notiz) { res.felder.notiz = notiz.replace(/\s*(?:und\s+)?speichern\s*$/i, ''); res.erkannt.push(notizLabel(res.felder.notiz)); }
    return { aktion: 'felder', typ: formular, felder: res.felder, erkannt: res.erkannt, speichern, text: roh };
  }

  // „QR scannen“, „Scannen“, „Scanne den Aufkleber“ → QR-Scanner in der App
  if (SCANNEN.test(t)) return { aktion: 'scannen', text: roh };

  // „Rundgang Hausgarten“, „Starte den Standrundgang Obstwiese“ → Standrundgang (ohne erkennbaren Stand: Standwahl).
  // Per Sprache gestartet läuft er freihändig: das Diktat startet bei jedem Volk von selbst.
  if (/^ (?:(?:starte|start|beginne|beginn|mach|mache) )?(?:den |einen )?(?:stand)?rundgang /.test(t) && !RUNDGANG_ENDE.test(t)) {
    const mitVoelkern = staende.filter((s) => voelker.some((v) => v.standId === s.id && (!v.status || v.status === 'aktiv')));
    const stand = staende.filter((s) => s.name).sort((a, b) => b.name.length - a.name.length).find((s) => t.includes(vorbereiten(s.name)))
      || (mitVoelkern.length === 1 ? mitVoelkern[0] : null);
    return { aktion: 'navigiere', ziel: stand ? `/rundgang/${stand.id}?freihand` : '/rundgang', text: roh };
  }

  // "Notiz Volk 1: Beutendeckel undicht" – Volk steckt im Notiztext
  if (!befehl.trim() && notiz) {
    // auch Listen: "Notiz Völker 1, 2 und 3: Mäusegitter angebracht"
    const m = volkListenVorbereiten(notiz, voelker).match(new RegExp(`^(?:für |zu |bei )?(${VOLK_REF})\\s+((?:(?:nummer|nr\\.?)\\s*)?[^\\s:,.]+(?:\\s*(?:,|und)\\s*\\d+[a-z]?(?=[\\s:,.]|$))*)[\\s:,.-]*(.*)$`, 'i'));
    if (m) {
      befehl = `${m[1]} ${m[2]}`;
      t = vorbereiten(zahlenNormalisieren(vorbereiten(volkListenVorbereiten(befehl, voelker))));
      notiz = grossAnfang(m[3]);
    }
  }

  const heuteOderGestern = datumFinden(t, heute) || heute;
  const gefunden = voelkerFinden(t, voelker, { staende, volkId });
  // Nicht vorhandenes Volk genannt → nicht still das Kontext-Volk nehmen
  const volkIds = gefunden.ids.length || gefunden.standId !== undefined || gefunden.unbekannt.length ? gefunden.ids : volkId ? [volkId] : [];
  // Volkbezug ausblenden, damit die Volknummer nicht als Messwert gelesen wird ("Volk 2 Milben 30")
  let tw = t;
  for (const [a, b] of gefunden.spans.slice().reverse()) tw = `${tw.slice(0, a)} §${tw.slice(b)}`;

  // Erinnerung / Aufgabe
  if (/ (?:erinnere?|erinner|erinnerung|aufgabe|todo|to do|nicht vergessen|denk daran)\b/.test(t)) {
    const aufgabe = { titel: aufgabenTitel(volkListenVorbereiten(befehl, voelker), voelker), faellig: faelligkeit(tw, heute, befehl) };
    if (!aufgabe.faellig) aufgabe.faelligUnsicher = true;
    if (notiz) aufgabe.notiz = notiz;
    if (!aufgabe.titel && notiz) { aufgabe.titel = notiz; delete aufgabe.notiz; }
    return { aktion: 'aufgabe', volkIds, alle: gefunden.alle, aufgabe, text: roh };
  }

  // Ableger: „Ableger aus Volk 2, drei Brutwaben, auf Obstwiese“ – der Dialog „Ableger bilden“ öffnet vorbelegt.
  // Die Maßnahme „Ableger gebildet“ in einer Durchsicht („Volk 2 Ableger gebildet“) bleibt eine Durchsicht.
  const ableger = ablegerBefehl(tw, { staende });
  if (ableger) {
    const ids = gefunden.ids.length || gefunden.unbekannt.length ? gefunden.ids : volkId ? [volkId] : [];
    return { aktion: 'ableger', volkId: ids.length === 1 ? ids[0] : null, volkIds: ids, ...ableger, datum: heuteOderGestern, text: roh,
      ...(gefunden.unbekannt.length ? { unbekannteVoelker: gefunden.unbekannt } : {}) };
  }

  const basis = { aktion: 'erfassen', volkIds, alle: gefunden.alle, datum: heuteOderGestern, text: roh };
  if (gefunden.unbekannt.length) basis.unbekannteVoelker = gefunden.unbekannt;
  const typ = typErkennen(tw);
  // "Behandlung nötig/geplant" ist keine durchgeführte Behandlung
  if (BEHANDLUNGS_WORT.test(tw) && GEPLANT_WORT.test(tw)) basis.hinweis = 'behandlung-geplant';

  // Wanderung: "Volk 3 und 4 auf Obstwiese gewandert" – Ziel ist der zuletzt genannte Stand
  // „Wanderung Volk 1 zur Obstwiese“; „(auf)gestellt“/„stellen“ nur mit einem genannten Stand („Schied gestellt“ ist keine Wanderung)
  const wanderZiel = () => staende.filter((s) => s.name && tw.includes(vorbereiten(s.name)))
    .sort((a, b) => tw.lastIndexOf(vorbereiten(b.name)) - tw.lastIndexOf(vorbereiten(a.name)))[0];
  if (!typ && (/ (?:wanderung|gewandert|wandern|umgestellt|umstellen)\b/.test(tw) || (/ (?:hin|auf)?(?:gestellt|stellen)\b/.test(tw) && wanderZiel()))) {
    const ziel = wanderZiel();
    return { aktion: 'wanderung', volkIds, standId: ziel ? ziel.id : null, datum: heuteOderGestern, text: roh, ...(gefunden.unbekannt.length ? { unbekannteVoelker: gefunden.unbekannt } : {}) };
  }

  if (!typ && (notiz || basis.hinweis)) return { ...basis, typ: 'notiz', felder: { text: notiz || roh }, erkannt: [notizLabel(notiz || roh)] };

  // "behandelt, Wiederholung nötig": Behandlung erfassen, den Nachsatz als Notiz anhängen.
  // "12 Milben in 3 Tagen, Behandlung mit Ameisensäure nötig": Diagnose erfassen, Nachsatz als Notiz
  // und als Vorschlag für eine Erinnerung (behandlungPlanen).
  let nachsatz = '';
  if ((typ === 'behandlung' || typ === 'varroa') && basis.hinweis) {
    const teile = befehl.split(/\s*[,;]\s*|\.\s+/);
    const rest = befehl.match(/(?:behandelt|geträufelt|eingesetzt|eingelegt|eingehängt|verdampft|sublimiert|aufgelegt|gesprüht)\s+(.+)$/i);
    nachsatz = (teile.length > 1 && teile.find((x) => GEPLANT_WORT.test(vorbereiten(x)) && !BEHANDELT_WORT.test(vorbereiten(x))))
      || (rest && GEPLANT_WORT.test(vorbereiten(rest[1])) ? rest[1] : '');
    nachsatz = nachsatz.trim().replace(/[.!]+$/, '');
    const kl = vorbereiten(zahlenNormalisieren(nachsatz));
    if (nachsatz && tw.includes(kl)) tw = tw.replace(kl, ' ');
    if (nachsatz && typ === 'varroa') basis.behandlungPlanen = grossAnfang(nachsatz);
  }

  if (typ) {
    const res = PARSER[typ](tw);
    if (nachsatz) { res.felder.notiz = res.felder.notiz ? `${res.felder.notiz}. ${grossAnfang(nachsatz)}` : grossAnfang(nachsatz); res.erkannt.push(notizLabel(grossAnfang(nachsatz))); }
    if (notiz) { res.felder.notiz = res.felder.notiz ? `${res.felder.notiz}. ${notiz}` : notiz; res.erkannt.push(notizLabel(notiz)); }
    return { ...basis, typ, felder: res.felder, erkannt: res.erkannt };
  }

  if (/^ (?:zurück|geh zurück|gehe zurück|zurück gehen|eine seite zurück) $/.test(t)) return { aktion: 'zurueck', text: roh };

  // Navigation: zur Stockkarte nur mit ausdrücklichem Verb oder bei reiner Nennung ("Volk 3")
  const verb = / (?:öffne|öffnen|zeige?|zeigen|gehe? zu|stockkarte)\b|^ zu /.test(t);
  const nurVolk = !tw.replace(/ §/g, ' ').trim();
  if (gefunden.ids.length === 1 && (verb || nurVolk)) return { aktion: 'navigiere', ziel: `/volk/${gefunden.ids[0]}`, text: roh };
  if (!gefunden.spans.length || verb) for (const [re, ziel] of ZIELE) if (re.test(t)) return { aktion: 'navigiere', ziel, text: roh };
  if (gefunden.ids.length) return { aktion: 'unbekannt', volkIds: gefunden.ids, text: roh, hinweis: 'volk-ohne-art' };
  if (gefunden.unbekannt.length) return { aktion: 'unbekannt', unbekannteVoelker: gefunden.unbekannt, text: roh };

  return { aktion: 'unbekannt', text: roh };
}

// Befunde, die das Sprach-Panel nie direkt speichert, sondern nur ins Formular übernimmt (dort steht der
// Notfall-Hinweis): Faulbrut-Verdacht ist anzeigepflichtig. Liefert den Grund oder null.
export function nurImFormular(r) {
  const k = r && r.felder && Array.isArray(r.felder.krankheit) ? r.felder.krankheit : [];
  return k.includes('faulbrut_verdacht') ? 'Faulbrut-Verdacht ist anzeigepflichtig – bitte im Formular prüfen und speichern.' : null;
}

export const BEISPIELE = [
  { gruppe: 'Alles in einem Rutsch', saetze: [
    'Volk 1 wiegt 32 Kilo, Königin gesehen, ruhig. Volk 2 28 Kilo, Futter knapp. Volk 3 mit Oxuvar geträufelt, 30 Milliliter, Charge 12345',
  ] },
  { gruppe: 'Durchsicht', saetze: [
    'Durchsicht Volk 3, Königin gesehen, Stifte, acht Waben besetzt, fünf Brutwaben, Futter ausreichend, sanft',
    'Volk 2 verdeckelte Weiselzellen, Zwischenableger gebildet',
    'Volk 1 Honigraum aufgesetzt, Drohnenrahmen geschnitten, Notiz sehr ruhiges Volk',
  ] },
  { gruppe: 'Varroa & Behandlung', saetze: [
    'Varroa Volk 1: 24 Milben in 3 Tagen',
    'Puderzucker Volk 4: 7 Milben',
    'Volk 5 mit Ameisensäure behandelt, Verdunster, 130 ml',
  ] },
  { gruppe: 'Füttern, Ernten, Wiegen', saetze: [
    'Alle Völker mit 5 Liter Zuckerwasser gefüttert',
    'Ernte Volk 2, 14 Kilo Raps, Wassergehalt 17,2',
    'Volk 1 wiegt 32,5 Kilo',
  ] },
  { gruppe: 'Völker', saetze: [
    'Neues Volk 6 am Hausgarten, Kunstschwarm, Zander, blaue Beute. Königin von 2025, Carnica, gezeichnet',
    'Volk 3 und 4 auf Obstwiese gewandert',
    'Ableger aus Volk 2, drei Brutwaben, eine Futterwabe, auf Obstwiese',
  ] },
  { gruppe: 'Notizen, Erinnerungen, Navigation', saetze: [
    'Notiz Volk 1: Beutendeckel undicht',
    'Erinnere mich in 7 Tagen an Schwarmkontrolle Volk 3',
    'Öffne Volk 4',
    'Rundgang Hausgarten',
    'Zeige Aufgaben',
    'QR scannen',
  ] },
];

export const FORMULAR_HILFE = 'Sprich einfach, was du siehst – z. B. „Königin gesehen, acht Waben, Futter knapp“. „Speichern“ sichert den Eintrag, „fertig“ beendet das Zuhören.';
