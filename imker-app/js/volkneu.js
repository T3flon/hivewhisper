// Neues Volk per Sprache: „Neues Volk 7 am Hausgarten, Kunstschwarm, Zander, blaue Beute.
// Königin von 2025, Carnica, gezeichnet.“ → fertiger Datensatz für „voelker“ (gespeichert wird im Sprachpanel).
// Rein und ohne DOM, damit es sich in Node testen lässt.

import { vorbereiten, zahlenNormalisieren, datumFinden, grossAnfang } from './sprachbefehle.js';
import { naechsteVolkNummer, koeniginFarbe } from './logik.js';
import { tr, trf } from './i18n.js';

const NUM = '(?:nummer |nr |no )?(\\d{1,4}(?: ?[a-z](?![\\p{L}]))?)';
// Nur mit ausdrücklichem „neu“ oder „anlegen“ – „Volk 6 wiegt 30 Kilo“ bleibt ein Eintrag (mit Knopf „Volk 6 anlegen“)
const AUSLOESER = [
  / (?:ein |einen )?neue[snrm]? volk\b/u,
  new RegExp(` volk (?:${NUM} )?(?:neu )?(?:anlegen|angelegt|erstellen|erstellt|hinzufügen|aufnehmen|aufstellen)\\b`, 'u'),
  /^ (?:\S+ ){0,3}?(?:lege|leg|lag) (?:\S+ ){0,4}?volk\b(?: \S+){0,3}? an\b/u,
];
const KOENIGIN_WORT = / (?:die |eine |der )?(?:königin|koenigin|weisel|stockmutter)\p{L}*/u;

const FARBEN = [
  ['natur', /(?:holz ?(?:natur|farben|farbe)?|natur(?:holz|farben|farbe)?|unlackiert|unbehandelt)(?![\p{L}])/u, 'Holz natur'],
  ['blau', /blau(?:e[nmrs]?)?(?![\p{L}])/u, 'Blau'],
  ['gelb', /gelb(?:e[nmrs]?)?(?![\p{L}])/u, 'Gelb'],
  ['gruen', /(?:grün|gruen)(?:e[nmrs]?)?(?![\p{L}])/u, 'Grün'],
  ['weiss', /(?:weiß|weiss)(?:e[nmrs]?)?(?![\p{L}])/u, 'Weiß'],
  ['rot', /rot(?:e[nmrs]?)?(?![\p{L}])/u, 'Rot'],
  ['tuerkis', /(?:türkis|tuerkis)(?:e[nmrs]?)?(?![\p{L}])/u, 'Türkis'],
  ['grau', /grau(?:e[nmrs]?)?(?![\p{L}])/u, 'Grau'],
];
// Schlüssel der Beutenfarbe → Name der Zeichenfarbe der Königin (logik.js, KOENIGIN_FARBEN)
const ZEICHENFARBE = { blau: 'blau', weiss: 'weiß', gelb: 'gelb', rot: 'rot', gruen: 'grün' };
const BEUTE = [
  [/ zander/u, 'Zander'],
  [/ (?:deutsch(?:es)? )?normal ?maß| deutsch normal| dn\b/u, 'Deutsch Normalmaß'],
  [/ dadant/u, 'Dadant'],
  [/ langstroth| langstrot/u, 'Langstroth'],
  [/ segeberger/u, 'Segeberger'],
  [/ mini ?plus/u, 'Mini Plus'],
  [/ einraum/u, 'Einraumbeute'],
];
export const RASSE = [
  [/ (?:carnica|karnika|carnika|karnica|carniolan)/u, 'Carnica'],
  [/ (?:buckfast|bockfast|buckfest)/u, 'Buckfast'],
  [/ (?:dunkle biene|mellifera|dunkle)\b/u, 'Dunkle Biene'],
  [/ (?:ligustica|italiener|italienische)/u, 'Ligustica'],
  [/ (?:hybrid|rasse unbekannt|unbekannte rasse|mischling)/u, 'Hybrid / unbekannt'],
];
const VOLK_HERKUNFT = [
  [/ kunstschwarm/u, 'Kunstschwarm'],
  [/ (?:natur)?schwarm\b| schwarm (?:eingefangen|eingeschlagen)| eingefangen| eingeschlagen/u, 'Schwarm'],
  [/ (?:zwischen|brut|flug)?ableger\b/u, 'Ableger'],
  [/ (?:begattungsvolk|begattungskästchen|begattungseinheit|apidea)/u, 'Begattungsvolk'],
  [/ (?:zu)?gekauft| (?:volk )?kauf\b| vom imker/u, 'Zugekauft'],
];
const KOENIGIN_HERKUNFT = [
  [/ unbegattet/u, 'Gekauft (unbegattet)'],
  [/ (?:begattet )?(?:zu)?gekauft| vom züchter| bestellt/u, 'Gekauft (begattet)'],
  [/ (?:eigene[nr]? (?:nach)?zucht|selbst gezogen|selbst gezüchtet|eigene königin)/u, 'Eigene Nachzucht'],
  [/ (?:nachschaffung|nachgeschaffen|nachgezogen)/u, 'Nachschaffung'],
  [/ (?:stille umweiselung|still umgeweiselt)/u, 'Stille Umweiselung'],
  [/ (?:schwarmkönigin|aus dem schwarm|vom schwarm)/u, 'Schwarm'],
  [/ herkunft unbekannt| unbekannt/u, 'Unbekannt'],
];
// Füllwörter: ein Satzteil nur aus ihnen ist keine Notiz
const FUELL = new Set('und die der das ist ein eine einen hat mit von aus im am an in auf es sie er ich habe hab neues neue neuen volk volks anlegen lege leg also so äh ähm noch dazu bitte'.split(' '));

export function istVolkNeu(t) {
  return AUSLOESER.some((re) => re.test(t));
}

// Stand, wenn keiner genannt ist: der des Volkes, bei dem man gerade ist, sonst der einzige, sonst der des zuletzt angelegten Volkes
function standVermuten({ voelker, staende, volkId }) {
  const kontext = volkId ? voelker.find((v) => v.id === volkId) : null;
  if (kontext && kontext.standId) return kontext.standId;
  if (staende.length === 1) return staende[0].id;
  const letztes = voelker.filter((v) => v.standId && (!v.status || v.status === 'aktiv')).sort((a, b) => (b.erstellt || 0) - (a.erstellt || 0))[0];
  return letztes ? letztes.standId : null;
}

function letzteBeute(voelker) {
  const v = [...voelker].sort((a, b) => (b.erstellt || 0) - (a.erstellt || 0))[0];
  return v && v.beute ? v.beute : 'Zander';
}

const treffer = (liste, t) => { for (const [re, wert] of liste) if (re.test(t)) return wert; return null; };

// Grundgerüst eines neuen Volkes (auch für den Knopf „Volk 6 anlegen“ bei einem Eintrag)
export function volkVorlage(nummer, { voelker = [], staende = [], heute, volkId = null } = {}) {
  return {
    nummer: String(nummer || naechsteVolkNummer(voelker)), name: '', standId: standVermuten({ voelker, staende, volkId }),
    farbe: 'natur', beute: letzteBeute(voelker), herkunft: '', gegruendet: heute, status: 'aktiv', koenigin: {}, notiz: '', quelle: 'sprache',
  };
}

export function aktivMitNummer(voelker, nummer) {
  const n = String(nummer).toLowerCase().replace(/\s+/g, '');
  return voelker.find((v) => String(v.nummer).toLowerCase().replace(/\s+/g, '') === n && (!v.status || v.status === 'aktiv')) || null;
}

/**
 * „Neues Volk …“ erkennen und in einen Volk-Datensatz übersetzen.
 * @returns {null | { aktion: 'volkNeu', volk, erkannt: string[], vermutet: string[], vorhanden?, text }}
 */
export function volkNeuBefehl(rohtext, { voelker = [], staende = [], heute, volkId = null, formular = null } = {}) {
  const roh = String(rohtext || '').trim();
  if (!roh || formular) return null;
  const t = zahlenNormalisieren(vorbereiten(roh));
  if (!istVolkNeu(t)) return null;

  const volk = volkVorlage(null, { voelker, staende, heute, volkId });
  const k = {};
  const erkannt = [];
  const vermutet = [];
  const notizen = [];

  // Nummer: das erste „Volk N“, das kein Muttervolk ist („Ableger aus Volk 2“)
  let nummer = null;
  let mutter = null;
  for (const m of t.matchAll(new RegExp(`( (?:aus|von|vom) (?:dem )?)?volk ${NUM}(?![\\d])`, 'gu'))) {
    const n = m[2].replace(/\s+/g, '');
    if (m[1]) { mutter = mutter || aktivMitNummer(voelker, n); continue; }
    if (!nummer) nummer = n;
  }
  if (!nummer) { const m = t.match(/ (?:nummer|nr) (\d{1,4}[a-z]?)\b/u); if (m) nummer = m[1]; }
  if (nummer) volk.nummer = nummer; else vermutet.push(trf`Nummer ${volk.nummer} (nächste freie)`);
  const vorhanden = aktivMitNummer(voelker, volk.nummer);

  // Satzteile: vor der ersten Nennung der Königin gilt Farbe/„gekauft“ dem Volk, danach der Königin
  const teile = roh.split(/[,;]|\.(?!\d)|(?<=\p{L})\s+und\s+(?=(?:die |eine )?(?:königin|beute|stand)\b)/u).map((x) => x.trim()).filter(Boolean);
  let imKoenigin = false;
  const standNamen = [...staende].sort((a, b) => b.name.length - a.name.length);
  let standGenannt = false;
  for (const teil of teile) {
    const tt = zahlenNormalisieren(vorbereiten(teil));
    let vt = tt;
    let kt = '';
    if (!imKoenigin) {
      const m = tt.match(KOENIGIN_WORT);
      if (m) { imKoenigin = true; vt = `${tt.slice(0, m.index)} `; kt = ` ${tt.slice(m.index)}`; }
    } else { vt = ''; kt = tt; }
    let genutzt = AUSLOESER.some((re) => re.test(tt)) || / (?:volk|nummer|nr) \d/u.test(tt);

    // Name: „Name Berta“, „heißt Berta“, „genannt Berta“
    const nm = !kt && teil.match(/(?:^|\s)(?:name|namens|heißt|heisst|genannt)\s*:?\s*(.+)$/iu);
    if (nm && !/königin/iu.test(teil)) { volk.name = grossAnfang(nm[1].replace(/[„“"]/g, '').replace(/[.!?]+$/, '')); erkannt.push(trf`Name ${volk.name}`); genutzt = true; }

    // Notiz ausdrücklich: „Notiz sehr sanft“
    const nz = teil.match(/(?:^|\s)(?:notiz|bemerkung|anmerkung)\s*:?\s*(.+)$/iu);
    if (nz) { notizen.push(grossAnfang(nz[1])); genutzt = true; }

    // Stand (überall eindeutig)
    for (const s of standNamen) {
      if (!standGenannt && tt.includes(` ${s.name.toLowerCase()} `)) { volk.standId = s.id; standGenannt = true; erkannt.push(trf`Stand ${s.name}`); genutzt = true; break; }
    }
    const beute = treffer(BEUTE, tt);
    if (beute) { volk.beute = beute; erkannt.push(beute); genutzt = true; volk._beuteGenannt = true; }
    const rasse = treffer(RASSE, tt);
    if (rasse) { k.rasse = rasse; genutzt = true; }

    // Beutenfarbe: im Volk-Teil jede Farbe, im Königin-Teil nur mit „Beute“/„Kiste“ (sonst ist es die Zeichenfarbe)
    const farbTeil = vt + (/ (?:beute|kiste|zarge|beuten)/u.test(kt) ? kt : '');
    if (!volk._farbeGenannt) for (const [key, re, name] of FARBEN) {
      if (re.test(farbTeil) && !(key === 'rot' && / brot/u.test(farbTeil))) { volk.farbe = key; volk._farbeGenannt = true; erkannt.push(trf`Beute ${name}`); genutzt = true; break; }
    }

    if (vt.trim()) {
      const herkunft = treffer(VOLK_HERKUNFT, vt);
      if (herkunft && !volk.herkunft) { volk.herkunft = herkunft; erkannt.push(herkunft); genutzt = true; }
    }
    if (kt.trim()) {
      genutzt = genutzt || KOENIGIN_WORT.test(kt);
      const j = kt.match(/ ((?:19|20)\d\d)\b/u);
      const jahrHeute = Number(String(heute).slice(0, 4));
      if (j) k.jahr = Number(j[1]);
      else if (/ (?:diesjährig|dieses jahr|von diesem jahr|von heuer|heurig)/u.test(kt)) k.jahr = jahrHeute;
      else if (/ (?:vorletzte[ns]? jahr|vorvorjahr)/u.test(kt)) k.jahr = jahrHeute - 2;
      else if (/ (?:letzte[ns]? jahr|letztjährig|vorjahr|vom letzten jahr)/u.test(kt)) k.jahr = jahrHeute - 1;
      if (k.jahr !== undefined) genutzt = true;
      const kh = treffer(KOENIGIN_HERKUNFT, kt);
      if (kh && !k.herkunft) { k.herkunft = kh; genutzt = true; }
      if (/ (?:nicht |un)gezeichnet| nicht markiert| ohne (?:zeichen|markierung|plättchen)/u.test(kt)) { k.gezeichnet = false; genutzt = true; }
      else if (/ gezeichnet| markiert| plättchen/u.test(kt)) {
        k.gezeichnet = true; genutzt = true;
        // „blau gezeichnet“ ohne Jahr: das letzte passende Jahr nach der internationalen Zeichenfarbe
        if (k.jahr === undefined) {
          for (const [key, re] of FARBEN) {
            if (!ZEICHENFARBE[key] || !re.test(kt)) continue;
            for (let y = jahrHeute; y > jahrHeute - 5; y -= 1) {
              const f = koeniginFarbe(y);
              if (f && f.name === ZEICHENFARBE[key]) { k.jahr = y; vermutet.push(trf`Jahr ${y} (nach der Zeichenfarbe)`); break; }
            }
            break;
          }
        }
      }
      if (/ nicht (?:beschnitten|geclippt|geschnitten)/u.test(kt)) { k.beschnitten = false; genutzt = true; }
      else if (/ beschnitten| geclippt| flügel (?:ge)?schnitten/u.test(kt)) { k.beschnitten = true; genutzt = true; }
      const li = teil.match(/(?:^|\s)((?:zucht)?linie|belegstelle|abstammung)\s*:?\s*(.+)$/iu);
      if (li) { k.linie = /belegstelle/iu.test(li[1]) ? trf`Belegstelle ${li[2].trim()}` : li[2].trim(); genutzt = true; }
    }
    if (mutter && / (?:aus|von|vom) (?:dem )?volk/u.test(tt)) genutzt = true;
    if (datumFinden(tt, heute)) genutzt = true;
    // Übrig gebliebener Satzteil mit Inhalt („sitzt auf fünf Waben“) → Notiz
    if (!genutzt) {
      const woerter = tt.trim().split(' ').filter((w) => w && !FUELL.has(w));
      if (woerter.length) notizen.push(grossAnfang(teil.replace(/[.!?]+$/, '')));
    }
  }

  if (mutter) {
    volk.muttervolkId = mutter.id;
    if (!volk.herkunft) { volk.herkunft = 'Ableger'; erkannt.push('Ableger'); }
    erkannt.push(trf`aus Volk ${mutter.nummer}`);
    if (!k.rasse && mutter.koenigin && mutter.koenigin.rasse && (!k.herkunft || k.herkunft === 'Nachschaffung')) k.rasse = mutter.koenigin.rasse;
  }
  // Schwarm: seine Königin ist die Schwarmkönigin; Ableger ohne Angabe: Nachschaffung (wie „Ableger bilden“)
  if (!k.herkunft && volk.herkunft === 'Schwarm') k.herkunft = 'Schwarm';
  if (!k.herkunft && volk.herkunft === 'Ableger' && k.jahr === undefined) k.herkunft = 'Nachschaffung';
  if (k.jahr !== undefined) {
    const f = koeniginFarbe(k.jahr);
    erkannt.push(trf`Königin ${k.jahr}${f ? trf` (${f.name})` : ''}`);
  }
  if (k.rasse) erkannt.push(k.rasse);
  if (k.herkunft) erkannt.push(trf`Königin: ${k.herkunft}`);
  if (k.gezeichnet !== undefined) erkannt.push(k.gezeichnet ? 'gezeichnet' : 'nicht gezeichnet');
  if (k.beschnitten !== undefined) erkannt.push(k.beschnitten ? 'Flügel beschnitten' : 'nicht beschnitten');
  if (k.linie) erkannt.push(/^Belegstelle/.test(k.linie) ? k.linie : trf`Linie ${k.linie}`);
  volk.koenigin = k;
  const datum = datumFinden(t, heute);
  if (datum) { volk.gegruendet = datum; erkannt.push(/ vorgestern\b/.test(t) ? 'gegründet vorgestern' : 'gegründet gestern'); }

  if (!standGenannt) {
    const s = staende.find((x) => x.id === volk.standId);
    vermutet.push(s ? trf`Stand ${s.name}` : 'ohne Stand');
  }
  if (!volk._beuteGenannt) vermutet.push(trf`Beute ${volk.beute}`);
  delete volk._beuteGenannt;
  delete volk._farbeGenannt;
  volk.notiz = notizen.join('. ');

  return { aktion: 'volkNeu', volk, erkannt, vermutet, ...(vorhanden ? { vorhanden: vorhanden.id } : {}), ...(mutter ? { muttervolkId: mutter.id } : {}), text: roh };
}

// Kurzer Satz zum Vorlesen / für die Bestätigung
export function volkNeuSatz(r, staende = []) {
  const v = r.volk;
  const s = staende.find((x) => x.id === v.standId);
  const k = v.koenigin || {};
  const teile = [s ? trf`Stand ${s.name}` : null, v.herkunft || null, v.beute || null,
    k.jahr ? trf`Königin ${k.jahr}${k.rasse ? trf` ${k.rasse}` : ''}` : k.rasse ? trf`Königin ${k.rasse}` : null].filter(Boolean);
  return trf`Volk ${v.nummer} angelegt${teile.length ? trf`: ${teile.map((x) => tr(x)).join(', ')}` : ''}.`;
}
