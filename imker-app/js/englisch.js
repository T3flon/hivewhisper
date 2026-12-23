// Englische Spracheingabe. Die Regeln in sprachbefehle.js, nachricht.js, volkneu.js und volkdaten.js verstehen Deutsch.
// Damit es sie nur einmal gibt, wird Gesprochenes hier zuerst in die deutschen Fachwörter übersetzt, dann gedeutet, und
// Freitext (Notizen, Aufgabentitel, Wortlaut) kommt im englischen Original zurück:
//   „Colony 3 queen seen, the lid is loose“ → „volk 3 königin gesehen, ist q…q q…q“ → Durchsicht, Notiz „Lid is loose“
// Wörter ohne Übersetzung werden zu neutralen Platzhaltern (q…q): So kann kein englisches Wort zufällig wie ein
// deutsches wirken („stock“, „rot“, „war“), und es geht keines verloren. Auf Deutsch reicht alles unverändert durch.

import * as befehle from './sprachbefehle.js';
import * as nachricht from './nachricht.js';
import { ENGLISCH, tr } from './i18n.js';

// ---------------------------------------------------------------------------
// Zahlen
// ---------------------------------------------------------------------------

const EINER = Object.fromEntries('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'
  .split(' ').map((w, i) => [w, i]));
const ZEHNER = Object.fromEntries('twenty thirty forty fifty sixty seventy eighty ninety'.split(' ').map((w, i) => [w, 20 + 10 * i]));
const ORDNUNG = Object.fromEntries('first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'
  .split(' ').map((w, i) => [w, i + 1]));
ORDNUNG.thirtieth = 30;
const MONATE = { january: 'januar', february: 'februar', march: 'märz', april: 'april', may: 'mai', june: 'juni', july: 'juli', august: 'august', september: 'september', october: 'oktober', november: 'november', december: 'dezember' };
const TAGE = { monday: 'montag', tuesday: 'dienstag', wednesday: 'mittwoch', thursday: 'donnerstag', friday: 'freitag', saturday: 'samstag', sunday: 'sonntag' };

const ganz = (w) => (w in EINER ? EINER[w] : w in ZEHNER ? ZEHNER[w] : null);

// Zahl ab Wort i → { wert, bis } oder null: „thirty-two point five“, „two and a half“, „a hundred and twenty“, „32.5“
function zahlAb(w, i) {
  const grenze = (k) => w[k] && w[k].grenze;
  const n = (k) => (w[k] ? w[k].norm : '');
  let wert = null;
  let k = i;
  if (/^\d+(?:\.\d+)?$/.test(n(k))) { wert = Number(n(k)); k += 1; if (/\./.test(n(i))) return { wert, bis: k }; }
  else {
    const teil = (j) => {
      const m = n(j).match(/^([a-z]+)-([a-z]+)$/);
      if (m && m[1] in ZEHNER && m[2] in EINER && EINER[m[2]] > 0 && EINER[m[2]] < 10) return { wert: ZEHNER[m[1]] + EINER[m[2]], bis: j + 1 };
      const z = ganz(n(j));
      if (z === null) return null;
      const e = ganz(n(j + 1));
      if (z >= 20 && !grenze(j) && e !== null && e > 0 && e < 10) return { wert: z + e, bis: j + 2 };
      return { wert: z, bis: j + 1 };
    };
    const a = teil(k);
    const hundert = a ? a.bis : k + 1;
    if ((a ? a.wert > 0 && a.wert < 10 : n(k) === 'a') && n(hundert) === 'hundred' && !grenze(hundert - 1)) {
      wert = 100 * (a ? a.wert : 1);
      k = hundert + 1;
      const j = n(k) === 'and' ? k + 1 : k;
      const b = !grenze(k - 1) && teil(j);
      if (b) { wert += b.wert; k = b.bis; }
    } else if (a) { wert = a.wert; k = a.bis; } else return null;
  }
  if (grenze(k - 1)) return { wert, bis: k };
  if (n(k) === 'point' && ganz(n(k + 1)) !== null) {
    let nach = '';
    k += 1;
    while (ganz(n(k)) !== null && ganz(n(k)) < 10) { nach += ganz(n(k)); k += 1; if (grenze(k - 1)) break; }
    if (nach) return { wert: Number(`${wert}.${nach}`), bis: k };
    return { wert, bis: k - 1 };
  }
  if (n(k) === 'point' && /^\d+$/.test(n(k + 1))) return { wert: Number(`${wert}.${n(k + 1)}`), bis: k + 2 };
  if (n(k) === 'and' && n(k + 1) === 'a' && n(k + 2) === 'half') return { wert: wert + 0.5, bis: k + 3 };
  return { wert, bis: k };
}

// ---------------------------------------------------------------------------
// Wörterbuch: Muster über die kleingeschriebenen Wörter → deutsche Wörter. Das längste passende Muster gewinnt, bei
// Gleichstand das erste. „|“ steht im Text für ein Satzzeichen, Muster reichen deshalb nie darüber hinweg.
// ---------------------------------------------------------------------------

const Z = '(\\d+(?:\\.\\d+)?)';
const BE = '(?:(?:is|are|was|were|has been|have been|looks?|seems?) )?';
const ART = '(?:(?:the|a|an|her|some|any|his|their|its|my) )?';
const NEBEN = '(?:(?:marked|old|new|laying|green|blue|red|white|yellow) )?';
const FAND = '(?:saw|seen|see|found|find|spotted|spot|sighted)';
const NICHT = "(?:did not|didn't|didnt|could not|couldn't|couldnt|have not|haven't|has not|hasn't|not|never|can't|cannot|unable to|failed to)";
const FUTTER = '(?:(?:food|honey|winter|feed) )?(?:stores?|food|provisions|reserves)';
const ZELLEN = '(?:queen|swarm|supersedure|emergency) cells?';
const GAB = '(?:added|gave|given|put in|put on|inserted|fitted|placed|installed|add)';
const WEG = '(?:removed|took off|took out|taken off|taken out|remove)';
const AUF = '(?:added|on|put on|fitted|given|placed)';
const AB = '(?:removed|off|taken off|gone)';
const VOLK = '(?:colony|colonies|hives?)';

const M = [];
const dazu = (muster, deutsch) => M.push([new RegExp(`(?:${muster})(?= |$)`, 'y'), deutsch]);

// Königin
dazu(`(?:no|${NICHT} ${FAND}|no sign of) ${ART}${NEBEN}queen(?: (?:seen|found|spotted|present))?`, 'königin nicht gesehen');
dazu(`queen (?:(?:is|was|has been) )?(?:not (?:been )?(?:seen|found|spotted|sighted|there|present)|missing|gone|absent)|queen (?:wasn't|isn't|wasnt|isnt|hasn't been) (?:seen|found|spotted|sighted|there|present)|without ${ART}queen|queen no`, 'königin nicht gesehen');
dazu(`queen ${BE}(?:seen|found|spotted|sighted|present|there|here)`, 'königin gesehen');
dazu(`${FAND} ${ART}queen|queen yes`, 'königin gesehen');
dazu('queen ?less|no longer queenright|not queenright|not queen right|lost (?:the|its|their|her) queen', 'weisellos');
dazu('queen ?right|laying queen present', 'weiselrichtig');
dazu(`(?:introduced|added|inserted) ${ART}(?:(?:new|mated|virgin|young) )*queen|(?:(?:new|mated|virgin|young) )*queen ${BE}(?:introduced|added)|requeened|re-queened`, 'königin zugesetzt');
dazu('(?:virgin|unmated) queen', 'unbegattete königin');
dazu('mated queen', 'begattete königin');
dazu('(?:with )?(?:the )?old queen', 'mit alter königin');
dazu('queens?', 'königin');

// Zellen
dazu(`(?:no|without|${NICHT} ${FAND}) (?:any )?(?:queen|swarm) cells?|(?:queen|swarm) cells? (?:no|none)`, 'keine weiselzellen');
dazu(`(?:capped|sealed|closed) ${ZELLEN}|${ZELLEN} ${BE}(?:capped|sealed|closed)`, 'verdeckelte weiselzellen');
dazu(`ripe (?:queen )?cells?`, 'reife weiselzelle');
dazu(`(?:open|uncapped|unsealed|charged) (?:queen|swarm) cells?|(?:queen|swarm) cells? ${BE}(?:open|uncapped|unsealed|charged)|(?:queen|swarm) cells? with (?:a )?(?:larvae?|larva|royal jelly)`, 'offene weiselzellen');
dazu(`(?:queen|swarm) cells? with (?:an )?eggs?`, 'bestiftete weiselzellen');
dazu('no (?:queen |play )?cups?', null);
dazu('(?:queen|play|practice) cups?', 'spielnäpfchen');
dazu(`(?:broke(?: down)?|broken down|removed|destroyed|knocked down|cut out|cut|tore down|took down|squashed) ${ART}(?:\\d+ )?${ZELLEN}|${ZELLEN} ${BE}(?:broken(?: down)?|removed|destroyed|knocked down|cut(?: out)?)`, 'weiselzellen gebrochen');
dazu('no (?:supersedure|emergency) cells?', null);
dazu('(?:supersedure|emergency) cells?|raising (?:a new|their own) queen|raise their own queen', 'nachschaffung');
dazu('(?:queen|swarm) cells?', 'weiselzellen');

// Brut
dazu('brood in all stages|all (?:brood )?stages(?: of brood)?|all brood stages', 'brut in allen stadien');
dazu(`(?:no|without|${NICHT} ${FAND})(?: any)? eggs|eggs (?:not (?:seen|found)|no|none|missing)`, 'keine stifte');
dazu(`eggs(?: ${BE}(?:seen|found|present))?|(?:fresh|new) eggs`, 'stifte');
dazu(`(?:no|without|${NICHT} ${FAND})(?: any)? (?:(?:open|uncapped|unsealed) (?:brood|larvae)|(?:young )?larvae)|(?:open brood|larvae) (?:no|none|missing)`, 'keine offene brut');
dazu('(?:open|uncapped|unsealed) (?:brood|larvae)|(?:young |healthy )?larvae(?: (?:is |are )?(?:present|seen|visible))?', 'offene brut');
dazu(`(?:no|without|${NICHT} ${FAND})(?: any)? (?:capped|sealed) brood|(?:capped|sealed) brood (?:no|none|missing)`, 'keine verdeckelte brut');
dazu('(?:capped|sealed) brood', 'verdeckelte brut');
dazu(`(?:no|without|${NICHT} ${FAND})(?: any)? brood|brood ?less|brood-free|broodfree`, 'keine brut');
dazu('(?:slightly (?:spotty|patchy)|a bit (?:spotty|patchy)|a little (?:spotty|patchy)) brood(?: pattern)?|brood(?: pattern)? (?:is |was )?(?:slightly|a bit|a little) (?:spotty|patchy)', 'leicht lückiges brutbild');
dazu('(?:spotty|patchy|shotgun|irregular) brood(?: (?:pattern|nest))?|brood(?: (?:pattern|nest))? (?:is |was |looks )?(?:spotty|patchy|irregular)', 'lückiges brutbild');
dazu('(?:solid|compact|good|great|nice|closed|excellent) brood pattern|brood pattern (?:is |was |looks )?(?:solid|compact|good|great|nice|closed|excellent)', 'geschlossenes brutbild');
dazu(`${Z} (?:frames?|combs?) (?:of |with )?(?:capped|sealed) brood|${Z} (?:capped|sealed) (?:brood frames?|frames? of brood)`, (m) => `${m[1] || m[2]} brutwaben verdeckelte brut`);
dazu(`${Z} (?:frames?|combs?) (?:of |with )?(?:open|uncapped) brood`, (m) => `${m[1]} brutwaben offene brut`);
dazu(`${Z} (?:brood (?:frames?|combs?)|(?:frames?|combs?) (?:of|with|in) (?:the )?brood)|brood (?:on|in|over|across) ${Z} (?:frames?|combs?)|(?:${WEG}|took) ${Z} (?:brood frames?|frames? of brood)`,
  (m, s) => `${m[1] || m[2] || m[3]} brutwaben${m[3] ? ' entnommen' : ''}`);
dazu(`${Z} (?:brood frames?|frames? of brood) ${BE}(?:removed|taken(?: out)?)`, (m) => `${m[1]} brutwaben entnommen`);
dazu('brood (?:frames?|combs?)|frames? of brood', 'brutwaben');
dazu('brood', 'brut');

// Waben, Futter, Platz
dazu(`${Z} (?:seams?|frames?|combs?)(?: of bees| ${BE}(?:covered|occupied|full)(?: (?:with|by|of) bees)?)?|bees (?:on|cover|covering|occupy(?:ing)?|in) ${Z} (?:frames?|combs?|seams?)|${Z} (?:covered|occupied|full) frames?`, (m) => `${m[1] || m[2] || m[3]} waben`);
dazu('frames? of bees|seams? of bees', 'wabengassen');
const FUTTERWABE = '(?:(?:food|honey|store|stores) (?:frames?|combs?)|frames? of (?:honey|food|stores|feed|pollen and honey))';
dazu(`${GAB} ${Z} ${FUTTERWABE}|${Z} ${FUTTERWABE} ${BE}(?:added|given|inserted)`, (m) => `${m[1] || m[2]} futterwaben gegeben`);
dazu(`${Z} ${FUTTERWABE}`, (m) => `${m[1]} futterwaben`);
dazu(`${GAB} ${ART}${FUTTERWABE}|${FUTTERWABE} ${BE}(?:added|given|inserted)`, 'futterwaben gegeben');
dazu(FUTTERWABE, 'futterwaben');
dazu('(?:moved|transferred|swapped|exchanged|donated) (?:\\d+ )?(?:frames?|combs?)(?: of (?:(?:capped|sealed|open) )?(?:brood|honey|food|stores|bees|pollen))?', null);
dazu('frames?|combs?', 'waben');
dazu(`${FUTTER} ${BE}(?:very |too |getting |running |a bit |rather |quite )*(?:low|short|scarce|poor|tight|empty|light|little|insufficient)|(?:low|short|light) (?:on|of) ${FUTTER}|running (?:low|out|short) (?:on|of) ${FUTTER}|(?:little|hardly any|barely any|almost no|not enough|not much|no|low|insufficient) ${FUTTER}|hungry|starving|starvation`, 'futter knapp');
dazu(`(?:plenty of|lots of|a lot of|abundant|ample|loads of|heaps of|very good) ${FUTTER}|${FUTTER} ${BE}(?:plentiful|abundant|ample|very good|excellent|plenty)|heavy with stores`, 'futter reichlich');
dazu(`(?:enough|sufficient|adequate|good|decent|okay|ok) ${FUTTER}|${FUTTER} ${BE}(?:enough|sufficient|adequate|good|fine|ok|okay|all right|alright|decent)`, 'futter ausreichend');
dazu('(?:needs?|need|wants?) (?:more )?(?:space|room)|(?:too )?(?:crowded|congested|cramped|tight for space)|(?:space|room) (?:is |was )?(?:tight|short|low|limited)|(?:no|not enough|little) (?:space|room)|short (?:of|on) (?:space|room)', 'braucht platz');
dazu('(?:enough|plenty of|sufficient|lots of|good) (?:space|room)|(?:space|room) (?:is |was )?(?:enough|sufficient|ok|okay|fine|good)', 'genug platz');

// Beurteilung
dazu('(?:gentleness|temper|temperament) ([1-4])', (m) => `sanftmut ${m[1]}`);
dazu('(?:very|extremely|really) (?:gentle|docile|good-tempered|good tempered)', 'sehr sanft');
dazu('(?:not|less) (?:very )?(?:gentle|docile)', 'nervös');
dazu('not (?:very )?(?:aggressive|defensive|nervous|mean|hot)', null);
dazu('gentle|docile|good-tempered|good tempered|good-natured|friendly', 'sanft');
dazu('(?:very )?(?:aggressive|bad-tempered|bad tempered|vicious|mean|defensive|stingy)|hot (?:hive|colony|bees)', 'aggressiv');
dazu('(?:bees (?:are |were )?)?(?:a bit |a little |slightly |quite |rather )?(?:nervous|jumpy|agitated|irritable|touchy)', 'nervös');
dazu('(?:calmness on (?:the )?comb|calmness) ([1-4])', (m) => `wabensitz ${m[1]}`);
dazu('(?:very )?(?:firm|steady|still) on (?:the )?(?:combs?|frames?)', 'wabensitz fest');
dazu('(?:calm|quiet) on (?:the )?(?:combs?|frames?)', 'wabensitz ruhig');
dazu('(?:running|runny|restless|nervous) on (?:the )?(?:combs?|frames?)|(?:bees )?running (?:on|over|around) (?:the )?(?:combs?|frames?)|runny', 'wabensitz laufend');
dazu('flighty|flying off (?:the )?(?:combs?|frames?)', 'wabensitz flüchtig');
dazu('swarm(?:ing)? (?:tendency|drive) ([1-4])', (m) => `schwarmtrieb ${m[1]}`);
const SCHWARM = '(?:swarm(?:ing)? (?:tendency|mood|drive|fever|impulse|preparations?)|preparing to swarm|swarmy)';
dazu(`(?:no|without) (?:signs? of )?(?:${SCHWARM}|swarming)|${SCHWARM} (?:none|no)|not (?:swarmy|preparing to swarm)`, 'keine schwarmstimmung');
dazu(`(?:strong|very strong|high) ${SCHWARM}|(?:wants?|ready|about|going) to swarm`, 'starke schwarmstimmung');
dazu(`(?:slight|weak|low|mild|little) ${SCHWARM}`, 'leichte schwarmstimmung');
dazu(SCHWARM, 'schwarmstimmung');

// Krankheiten – Verneinung und Verdacht bleiben als eigene Wörter stehen, die deutschen Regeln werten sie aus.
// „kann nicht ausgeschlossen werden“ ist ein Verdacht, keine Entwarnung.
const FB = '(?:(?:american|european) )?(?:foul ?brood|foul-brood)|afb|efb';
dazu(`(?:can't|cannot|can not|could not|couldn't) (?:rule out|exclude) (?:${FB})|(?:not sure (?:if|whether)|unsure (?:if|whether)) (?:it is |it's |this is |that is |there is )?(?:${FB})|(?:${FB}) (?:can't|cannot|can not|could not|couldn't) be (?:ruled out|excluded)|not only (?:${FB})`, 'verdacht auf faulbrut');
dazu(FB, 'faulbrut');
// Zurücknehmen im Formular: „foulbrood no“, „delete chalkbrood“
const KRANK = [['(?:american |european )?foul ?brood', 'faulbrut'], ['chalk ?brood', 'kalkbrut'], ['sac ?brood', 'sackbrut'], ['wax moths?', 'wachsmotte'], ['robbing', 'räuberei']];
for (const [en, de] of KRANK) {
  dazu(`${en} no`, `${de} nein`);
  dazu(`(?:delete|clear|undo|take back|remove) ${ART}${en}|${en} (?:delete|clear|undo)`, `${de} streichen`);
}
dazu('(?:(?:a few|some|a little|a bit of|slight) )?chalk ?brood(?: mummies)?', 'kalkbrut');
dazu('sac ?brood', 'sackbrut');
dazu('deformed wings?(?: virus)?|crippled wings?|shrivell?ed wings?|dwv', 'verkrüppelte flügel');
dazu('dysentery|diarrh?o?ea|(?:fa?ecal|poo|poop) (?:spots|stains|streaks|marks)|fa?eces', 'kotspuren');
dazu('robbing|being robbed|robbed|robbers', 'räuberei');
dazu('wax ?moths?', 'wachsmotte');
dazu('drone ?layers?|drone-layers?|drone ?laying(?: queen)?|drone-laying(?: queen)?|laying workers?', 'drohnenbrütig');
dazu('rop(?:e)?y|ropiness|stringy larvae', 'fadenziehend');
dazu('(?:matchstick|match|rope|ropiness|ropey) test', 'streichholzprobe');
dazu('smells? (?:foul|rotten|bad|putrid|like glue)', 'riecht faul');
dazu('(?:signs?|symptoms?|traces?|evidence|indications?) of', 'anzeichen von');
dazu('suspicion of|suspicions? of|suspected|suspect|suspecting|possible|possibly|might be|could be|maybe|looks like', 'verdacht auf');
dazu('suspicion', 'verdacht');
dazu('positive', 'positiv');
dazu('negative', 'negativ');
dazu('ruled out|excluded', 'ausgeschlossen');
dazu('not (?:seen|found|visible|present|detected|confirmed)', 'nicht gesehen');

// Maßnahmen
const HR = '(?:(?:honey |second |first |another )*supers?)';
dazu(`${GAB} ${ART}${HR}|(?:put|placed|set) ${ART}${HR} on|${HR} ${BE}${AUF}|supered`, 'honigraum aufgesetzt');
dazu(`${WEG} ${ART}${HR}|(?:took|taken|take) ${ART}${HR} off|${HR} ${BE}${AB}`, 'honigraum abgenommen');
dazu(HR, 'honigraum');
dazu(`${GAB} ${ART}(?:second |another )?brood (?:box|chamber|body)|(?:second )?brood (?:box|chamber|body) ${BE}${AUF}|expanded|extended the brood nest|gave (?:them )?more (?:space|room)`, 'erweitert');
dazu(`(?:${GAB} ${ART}(?:\\d+ )?)?(?:frames? of |sheets? of )?foundations?(?: ${BE}${AUF})?`, 'mittelwände');
dazu(`(?:cut|cut out|removed|culled) ${ART}drone (?:brood|frames?|combs?)|drone (?:brood|frames?|combs?) ${BE}(?:cut|cut out|removed|culled)`, 'drohnenbrut geschnitten');
dazu(`${GAB} ${ART}drone (?:frames?|combs?)|drone (?:frames?|combs?) ${BE}${AUF}`, 'drohnenrahmen gegeben');
dazu('drone frames?', 'drohnenrahmen');
dazu('drone brood', 'drohnenbrut');
dazu(`${WEG} ${ART}brood|brood ${BE}(?:removed|taken out)`, 'brut entnommen');
dazu(`(?:narrowed|reduced|dummied) (?:down )?(?:the )?(?:brood nest|hive|colony|space|to \\d+ frames)|dummied down|(?:brood nest|space) ${BE}(?:narrowed|reduced)|(?:added|inserted|put in) ${ART}(?:dummy|follower) board|dummy board (?:added|in)`, 'eingeengt');
dazu('united|merged|combined', 'vereinigt');
dazu(`(?:removed|took (?:off|out)|taken (?:off|out)|without|no) ${ART}(?:queen )?excluders?|(?:queen )?excluders? ${BE}(?:removed|off|taken off|taken out|gone)`, null);
dazu(`(?:${GAB} ${ART})?(?:queen )?excluders?(?: ${BE}${AUF})?`, 'absperrgitter');

// Ableger
const NUC = '(?:splits?|nucs?|nucleus(?: colony)?|nuclei)';
dazu(`(?:made|created|took|taken|formed|did) ${ART}${NUC}|${NUC} ${BE}(?:made|created|taken|formed)`, 'ableger gebildet');
dazu(`(?:make|create|form|do) (?:a |an )?${NUC}`, 'ableger bilden');
dazu(`(?:make|create|form) ${Z} ${NUC}`, (m) => `${m[1]} ableger bilden`);
dazu(`(?:new )?${NUC}`, 'ableger');

// Varroa
dazu('(?:no|zero) mites', '0 milben');
dazu('(?:varroa |natural )?mite (?:drop|fall)', 'milbenfall');
dazu('(?:varroa|mite) (?:check|count|monitoring|test|load)', 'varroakontrolle');
dazu('(?:varroa )?mites?', 'milben');
dazu('varr?oa|verr?oa|faroa', 'varroa');
dazu('(?:(?:sticky|bottom|varroa|monitoring|inspection) )?boards?|(?:sticky|varroa|monitoring) (?:insert|tray)s?', 'windel');
dazu(`(?:varroa |natural )?mite (?:drop|fall|count) (?:is |was |of )?${Z}`, (m) => `milbenfall ${m[1]}`);
dazu('(?:sugar (?:roll|shake|dusting)|(?:powdered|icing) sugar)', 'puderzucker');
dazu('(?:alcohol|soapy water|mite) wash', 'auswaschmethode');
dazu('after (?:the )?treatment|post-treatment', 'nach behandlung');
dazu('(?:per|a|each|every) day|daily', 'pro tag');
dazu(`(?:in|over|during|after|within|for) (?:the last )?${Z} days?`, (m) => `in ${m[1]} tagen`);
dazu(`${Z} days?`, (m) => `${m[1]} tage`);
dazu(`${Z} (?:days?|weeks?|months?|years?) ago`, null);

// Behandlung
dazu('(?:treated|dosed)(?: (?:for|against) (?:varroa|mites|varroa mites))?', 'behandelt');
dazu('needs? (?:a |another )?(?:treatment|treating)|needs? to be treated|(?:must|should|has to|have to) be treated|treatment (?:is )?(?:needed|necessary|required|due)', 'behandlung nötig');
dazu('treatment (?:is )?(?:planned|scheduled)|(?:planned|plan|planning) (?:a |to )?treat(?:ment)?', 'behandlung geplant');
dazu('treatments?|treating', 'behandlung');
dazu('(?:(?:will|going to|want to|must|should|need to|needs to|have to|has to) )?(?:be treated|treat)', 'behandlung geplant');
dazu('needs? to be repeated|repeat (?:needed|necessary|required)', 'wiederholung nötig');
dazu('must|have to|has to|needs? to', 'muss');
dazu('should|ought to', 'sollte');
dazu('needed|necessary|required', 'nötig');
dazu('planned|scheduled', 'geplant');
dazu('oxalic(?: acid)?', 'oxalsäure');
dazu(`(60|85) (?:percent|%) formic(?: acid)?|formic(?: acid)? (60|85) ?(?:percent|%)`, (m) => `ameisensäure ${m[1] || m[2]} prozent`);
dazu('formic(?: acid)?', 'ameisensäure');
dazu('formic ?pro', 'formicpro');
dazu(`lactic(?: acid)? 15 ?(?:percent|%)|15 (?:percent|%) lactic(?: acid)?`, 'milchsäure 15 prozent');
dazu('lactic(?: acid)?', 'milchsäure');
dazu('mite away quick strips?', 'maqs');
dazu('api ?life(?: var)?', 'apilife');
dazu('api[- ]?bioxal|bioxal', 'bioxal');
dazu('thymol|apiguard|formivar|maqs|oxuvar|oxybee|varromed|bienenwohl|thymovar|apivar|bayvarol|polyvar|perizin', (m) => m[0]);
dazu('trickled|dribbled|drizzled', 'geträufelt');
dazu('trickling|dribbling|trickle|dribble', 'träufeln');
dazu('vapou?ri[sz]ed|sublimated|sublimed|vaped', 'verdampft');
dazu('vapou?ri[sz](?:ation|er|ing|e)|sublimation|vapou?r', 'verdampfen');
dazu('sprayed', 'gesprüht');
dazu('spraying|spray', 'sprühen');
dazu('evaporators?|dispensers?', 'verdunster');
dazu('sponge(?: cloth)?', 'schwammtuch');
dazu('strips?', 'streifen');
dazu('(?:hung|put|placed) (?:in )?(?:the )?strips?(?: in)?|(?:inserted|added) (?:the )?strips?', 'streifen eingehängt');
dazu('(?:total |complete |full )?brood removal', 'brutentnahme');
dazu(`brood break|broodless period|caged ${ART}queen|queen ${BE}caged`, 'brutpause');
dazu('trapping combs?|comb trapping', 'bannwabe');
dazu('(?:per|a|each|every) (?:frame|seam|comb)', 'pro wabe');

// Fütterung und Ernte
dazu('(?:stimulative|stimulation) feed(?:ing)?', 'reizfütterung');
dazu('emergency feed(?:ing)?', 'notfütterung');
dazu('(?:winter|autumn|fall) feed(?:ing)?|fed for (?:the )?winter', 'einfütterung gefüttert');
// Nur Geplantes oder Verneintes („needs to be fed 5 litres“, „not treated yet“) ist kein Eintrag: bleibt Notiz im Wortlaut
const GETAN = '(?:treated|fed|harvested|extracted|inspected|checked|examined|weighed|united|merged|combined|split|requeened|sprayed|trickled|vapou?ri[sz]ed|expanded)';
dazu(`needs? feeding|needs? to be fed|(?:must|should|has to|have to|will|will have to|going to|can) (?:be fed|feed)(?: ${Z} (?:kilos?|kg|lit(?:er|re)s?|l|pounds?|lbs?))?`, null);
dazu(`(?:(?:has|have|had|was|were|is|are) )?(?:not|never|haven't|hasn't|wasn't|weren't|didn't|isn't|aren't) (?:yet )?(?:been )?(?:yet )?(?:${GETAN}|treat|feed|harvest|inspect|check|weigh|unite)`, null);
dazu('no (?:treatment|feeding|harvest|inspection|feed)(?: (?:is )?(?:needed|necessary|required|yet))?', null);
dazu('fed', 'gefüttert');
dazu('feeding', 'fütterung');
dazu('feed', null);
dazu('(?:bee )?fondant|(?:sugar |bee )?candy|sugar paste', 'futterteig');
dazu('(?:1 to 1|1:1|1-1)(?: sugar)?(?: (?:syrup|water|solution))?|(?:sugar )?(?:syrup|water|solution) (?:1 to 1|1:1)|(?:thin|light) syrup', 'zuckerlösung 1 zu 1');
dazu('(?:(?:3 to 2|3:2|2 to 1|2:1) )?(?:thick |heavy )?(?:sugar )?syrup(?: (?:3 to 2|3:2|2 to 1|2:1))?|(?:3 to 2|3:2|2 to 1|2:1) sugar(?: water| solution)?|sugar (?:water|solution)', 'zuckerwasser');
dazu('(?:invert(?:ed)?(?: sugar)?|ready-made|ready made|bee) syrup|invert sugar', 'sirup');
dazu('apiinvert|ambrosia|apifonda', (m) => m[0]);
dazu('harvested|extracted|spun', 'geerntet');
dazu('harvest|honey harvest', 'ernte');
dazu(`(?:water|moisture)(?: content)? ${BE}${Z}(?: ?(?:percent|%))?|${Z} ?(?:percent|%) (?:water|moisture)(?: content)?`, (m) => `wassergehalt ${m[1] || m[2]}`);
dazu('(?:water|moisture) content', 'wassergehalt');
const HONIG = [['oilseed rape|rapeseed|rape|canola', 'raps'], ['fruit(?: blossom| tree)?', 'obstblüte'], ['dandelion', 'löwenzahn'], ['black locust|acacia|robinia', 'robinie'],
  ['lime(?: tree| blossom)?|linden|basswood', 'linde'], ['forest|honeydew', 'wald'], ['heather', 'heide'], ['(?:sweet )?chestnut', 'kastanie'],
  ['spring', 'frühtracht'], ['summer', 'sommertracht'], ['wildflower|blossom|flower', 'blütenhonig']];
for (const [en, de] of HONIG) { dazu(`(?:${en}) honey`, `${de}`); dazu(en, de); }
dazu('honey', 'honig');
dazu(`${Z} ?(?:kilos?|kgs?|kilograms?) (?:of )?honey (?:harvested|extracted|spun)`, (m) => `geerntet ${m[1]} kilo`);

// Gewicht und Einheiten
dazu('weighs?(?: in at)?|weighing', 'wiegt');
dazu('weighed', 'gewogen');
dazu('(?:hive |total )?weight', 'gewicht');
dazu('(?:hive )?scales?(?: (?:shows?|says?|reads?|reading))?', 'stockwaage');
dazu(`${Z} ?(?:kilos?|kgs?|kilograms?|kilogrammes?)`, (m) => `${m[1]} kilo`);
dazu(`${Z} ?(?:kilos?|kgs?|kilograms?) (?:each|apiece|per (?:hive|colony))`, (m) => `je ${m[1]} kilo`);
dazu(`${Z} ?(?:lit(?:er|re)s?|l) (?:each|apiece|per (?:hive|colony))`, (m) => `je ${m[1]} liter`);
const rund = (x) => String(Math.round(x * 10) / 10);
dazu(`${Z} ?(?:pounds?|lbs?)`, (m) => `${rund(m[1] * 0.45359237)} kilo`);
dazu(`${Z} ?(?:pounds?|lbs?) (?:each|apiece|per (?:hive|colony))`, (m) => `je ${rund(m[1] * 0.45359237)} kilo`);
dazu(`${Z} ?(?:ounces?|oz)`, (m) => `${Math.round(m[1] * 28.3495)} gramm`);
dazu(`${Z} ?(?:grams?|grammes?|g)`, (m) => `${m[1]} gramm`);
dazu(`${Z} ?(?:lit(?:er|re)s?|l)`, (m) => `${m[1]} liter`);
dazu(`${Z} ?(?:millilit(?:er|re)s?|mls?|mils?|cc)`, (m) => `${m[1]} ml`);
dazu('percent', 'prozent');
dazu('heavy', 'schwer');

// Durchsicht
dazu('(?:hive |colony |health |quick |full )?inspection|inspected|looked (?:through|into|at)|examined|went through|checked', 'durchsicht');

// Zeit und Erinnerung
dazu('(?:the )?day before yesterday|2 days ago', 'vorgestern');
dazu('yesterday', 'gestern');
dazu('(?:the )?day after tomorrow', 'übermorgen');
dazu('tomorrow', 'morgen');
dazu('today|tonight|this (?:morning|afternoon|evening)', 'heute');
dazu('(?:in )?(?:a|one|1) (?:week|week\'s time)|next week', 'in einer woche');
dazu('in (?:a|one|1) month|next month', 'in einem monat');
dazu(`in ${Z} weeks?`, (m) => `in ${m[1]} wochen`);
dazu(`in ${Z} months?`, (m) => `in ${m[1]} monaten`);
const MON = Object.keys(MONATE).join('|');
const ORD = `(?:${Object.keys(ORDNUNG).join('|')}|(?:twenty|thirty)[- ](?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth))`;
const TAG = `(\\d{1,2})(?:st|nd|rd|th)?|(${ORD})`;
const tagZahl = (m, i) => {
  if (m[i]) return Number(m[i]);
  const [a, b] = m[i + 1].split(/[- ]/);
  return b ? ZEHNER[a] + ORDNUNG[b] : ORDNUNG[a];
};
dazu(`(?:on |by |until )?(?:the )?(?:${TAG}) (?:of )?(${MON})(?: (\\d{4}))?`, (m) => `am ${tagZahl(m, 1)}. ${MONATE[m[3]]}${m[4] ? ` ${m[4]}` : ''}`);
dazu(`(?:on |by |until )?(${MON}) (?:the )?(?:${TAG})(?: (\\d{4}))?`, (m) => `am ${tagZahl(m, 2)}. ${MONATE[m[1]]}${m[4] ? ` ${m[4]}` : ''}`);
dazu(`(?:on |by |until |next |this )?(${Object.keys(TAGE).join('|')})`, (m) => `am ${TAGE[m[1]]}`);
dazu('remind me(?: (?:to|about|that|of))?|(?:set|create|add) (?:a )?reminder(?: (?:to|for|about))?', 'erinnere mich');
dazu('reminder(?: (?:to|for|about))?', 'erinnerung');
dazu("(?:don't|dont|do not) forget(?: (?:to|about|the))?", 'nicht vergessen');
dazu('(?:new |add (?:a )?|create (?:a )?)?(?:task|to-do|todo)(?: to)?', 'aufgabe');
dazu('notes?|remarks?|comments?', 'notiz');

// Neues Volk und Volkdaten
dazu(`(?:add|create|set up|start) (?:a )?(?:new )?${VOLK}|new ${VOLK}`, 'neues volk');
dazu('(?:artificial|shook) swarm|package(?: bees| of bees)?', 'kunstschwarm');
dazu('caught (?:a )?swarm|swarm (?:caught|captured|collected)', 'schwarm eingefangen');
dazu('swarms?', 'schwarm');
dazu('bought(?: in)?|purchased', 'gekauft');
dazu('(?:named|called|name)', 'name');
dazu('carniolans?|carnica', 'carnica');
dazu('buckfasts?|bockfast|buck fast', 'buckfast');
dazu('italians?|ligustica', 'ligustica');
dazu('(?:black|dark) bees?|mellifera', 'dunkle biene');
dazu('hybrids?|mongrels?|unknown (?:race|breed)', 'hybrid');
for (const [en, de] of [['blue', 'blaue'], ['yellow', 'gelbe'], ['green', 'grüne'], ['white', 'weiße'], ['red', 'rote'], ['turquoise', 'türkise'], ['gr[ae]y', 'graue']]) dazu(en, de);
dazu('(?:natural|plain) wood(?:en)?|unpainted|natural colou?r', 'holz natur');
dazu('(?:hive )?box(?:es)?', 'beute');
dazu('unmarked|not marked', 'nicht gezeichnet');
dazu('marked', 'gezeichnet');
dazu('not clipped|unclipped', 'nicht beschnitten');
dazu('(?:wings? )?clipped', 'beschnitten');
dazu('(?:from|of) this year|this year\'?s?', 'von diesem jahr');
dazu('(?:from |of )?(?:the )?year before last', 'vorletztes jahr');
dazu('(?:from |of )?last year\'?s?', 'letztes jahr');
dazu('home-?bred|own breeding|raised (?:it |her )?myself|self-raised', 'eigene nachzucht');
dazu('supersedure|superseded', 'stille umweiselung');
dazu('(?:queen )?line', 'linie');
dazu('(?:mating|breeding) station', 'belegstelle');
dazu('mini ?plus', 'mini plus');
dazu('zander|dadant|langstroth|segeberger', (m) => m[0]);
dazu('german (?:standard|normal)|deutsch normal', 'deutsch normalmaß');

// Kleine Wörter. Weggelassen (null, „“) wird nur, was eine deutsche Regel stören würde.
for (const [en, de] of Object.entries({
  and: 'und', plus: 'und', or: 'oder', but: 'aber', with: 'mit', without: 'ohne', no: 'keine', not: 'nicht', none: 'nichts',
  is: 'ist', are: 'sind', was: 'war', were: 'waren', has: 'hat', have: 'haben', had: 'hatte', all: 'alle', everything: 'alles', both: 'beide',
  each: 'jeweils', every: 'je', per: 'je', apiece: 'jeweils', also: 'auch', too: 'auch', still: 'noch', then: 'dann', now: 'jetzt', again: 'wieder', already: 'schon',
  so: 'so', okay: 'okay', ok: 'okay', uh: 'äh', um: 'ähm', er: 'äh', erm: 'ähm', hmm: 'hm', wait: 'äh', actually: 'also',
  otherwise: 'sonst', additionally: 'außerdem', furthermore: 'außerdem', besides: 'außerdem', afterwards: 'danach',
  about: 'ungefähr', around: 'ungefähr', approximately: 'ungefähr', roughly: 'ungefähr', circa: 'circa', almost: 'fast', nearly: 'fast', only: 'nur', just: 'nur', exactly: 'genau',
  over: 'über', under: 'unter', at: 'bei', on: 'auf', in: 'in', from: 'von', for: 'für', into: 'in', to: 'zu', like: 'wie',
  sorry: 'sorry', correction: 'korrektur', here: 'hier', there: 'da', seen: 'gesehen', done: 'erledigt', given: 'gegeben', added: 'gegeben',
})) dazu(en, de);
dazu('i mean(?:t)?', 'ich meine');
dazu("i|we|they|he|she|it|i've|we've|it's|there's|there is|there are|the|a|an|of|been|be|its|their|his|her|my|our|this|these|that|those|some|any|a little|a bit|a bit of|a little bit of", '');
dazu('as well', 'auch');
dazu('in addition|after that', 'danach');

// ---------------------------------------------------------------------------
// Volkbezüge
// ---------------------------------------------------------------------------

const NRN = '\\d+[a-z]?(?: ?\\|? ?(?:and |und )?\\d+[a-z]?)*';
const JEDES = `(?:all|every|each)(?: of)?(?: the| my| our)? ${VOLK}|all of them|everyone of them`;

// ---------------------------------------------------------------------------
// Text → Wörter → deutsche Fassung
// ---------------------------------------------------------------------------

const platzhalter = (i) => `q${String(i).replace(/\d/g, (z) => 'bcdfhjknpr'[z])}q`;
const PLATZ = /q([bcdfhjknpr]+)q/gi;
// Wörter, die beim Kürzen einer Notiz am Rand wegfallen dürfen
const KLEINWORT = /^(?:mit|bei|in|an|am|auf|aus|für|von|zu|der|die|das|einer?|einem|ist|sind|gegeben|gebildet|gesehen|mich)$/;
const satzEnde = (z) => /[.;!?…]/.test(z);

// Text als kleingeschriebene Wörter ohne Satzzeichen (Vergleich von Namen)
const wortfolge = (t) => woerter(t).map((x) => x.norm).join(' ');

function woerter(text) {
  const liste = [];
  for (const m of text.matchAll(/\S+/g)) {
    const roh = m[0];
    const vorn = roh.match(/^[^\p{L}\d#]*/u)[0].length;
    const kern = roh.slice(vorn).replace(/[^\p{L}\d%]+$/u, '');
    if (!kern) {
      if (liste.length && /[.,;:!?…–—-]/.test(roh)) Object.assign(liste[liste.length - 1], { grenze: true, zeichen: `${liste[liste.length - 1].zeichen}${/[–—-]/.test(roh) ? ',' : roh}` });
      continue;
    }
    const nach = roh.slice(vorn + kern.length);
    const zeichen = (nach.match(/[.,;:!?…]/g) || []).join('');
    const norm = kern.toLowerCase().replace(/[’‘`´]/g, "'").replace(/^#(?=\d)/, '').replace(/'s$/, (s, i, g) => (/^(?:it|that|there)$/.test(g.slice(0, i)) ? s : ''))
      .replace(/^(\d+),(\d{3})$/, '$1$2');
    const a = m.index + vorn;
    // „12kg“ → „12 kg“; „hive’s“ zählt wie „hive“
    const e = norm.match(/^(\d+(?:\.\d+)?)(kgs?|g|mls?|l|lbs?|oz|%)$/);
    if (e) {
      liste.push({ norm: e[1], von: a, bis: a + e[1].length, grenze: false, zeichen: '' });
      liste.push({ norm: e[2], von: a + e[1].length, bis: a + kern.length, grenze: Boolean(zeichen), zeichen });
    } else liste.push({ norm, von: a, bis: a + kern.length, grenze: Boolean(zeichen), zeichen });
  }
  return liste;
}

// Zahlwörter zusammenfassen
function mitZahlen(w) {
  const aus = [];
  for (let i = 0; i < w.length;) {
    // „the first of May“, „one of them“: Ordnungszahlen bleiben Wörter
    const z = zahlAb(w, i);
    if (z) {
      const l = w[z.bis - 1];
      aus.push({ ...l, norm: String(z.wert), von: w[i].von });
      i = z.bis;
    } else { aus.push(w[i]); i += 1; }
  }
  // Volk- oder Chargennummer Ziffer für Ziffer gesprochen: „batch one two three four“
  for (let i = 0; i < aus.length; i += 1) {
    if (!/^(?:batch|lot)$/.test(aus[i].norm)) continue;
    let k = i + 1;
    while (aus[k] && /^(?:number|no|nr|code|is)$/.test(aus[k].norm)) k += 1;
    let e = k;
    while (aus[e] && /^\d$/.test(aus[e].norm) && (e === k || !aus[e - 1].grenze)) e += 1;
    if (e - k > 1) aus.splice(k, e - k, { ...aus[e - 1], norm: aus.slice(k, e).map((x) => x.norm).join(''), von: aus[k].von });
  }
  // „no eggs, larvae or brood“: die Verneinung gilt für die ganze Aufzählung
  for (let i = 0; i < aus.length; i += 1) {
    if (!/^(?:no|without|neither)$/.test(aus[i].norm) || aus[i].grenze) continue;
    let k = i + 1;
    let laenge = 0;
    for (; aus[k] && laenge <= 4; k += 1) {
      if (/^(?:or|nor)$/.test(aus[k].norm)) { laenge = 0; aus[k].ist = 'no'; if (!aus[k - 1].grenze) Object.assign(aus[k - 1], { grenze: true, zeichen: ',' }); if (aus[k].grenze) break; continue; }
      laenge += 1;
      if (!aus[k].grenze) continue;
      if (aus[k].zeichen !== ',') break;
      const rest = aus.slice(k + 1, k + 8);
      const oder = rest.findIndex((x) => /^(?:or|nor)$/.test(x.norm));
      const schluss = rest.findIndex((x) => satzEnde(x.zeichen));
      if (oder < 0 || oder > 4 || (schluss >= 0 && schluss < oder)) break;
      if (aus[k + 1] && !/^(?:or|nor)$/.test(aus[k + 1].norm)) aus[k + 1].davor = 'no';
      laenge = 0;
    }
  }
  return aus;
}

/**
 * Englisch → deutsche Fachwörter. Liefert { de, zurueck(text), name(text) }:
 * zurueck() gibt zu einem Stück der deutschen Fassung den englischen Wortlaut, name() ersetzt nur die Platzhalter.
 */
export function uebersetzen(rohtext, { voelker = [], staende = [] } = {}) {
  const text = String(rohtext ?? '');
  const w = mitZahlen(woerter(text));
  // Virtuelles „no“ in Aufzählungen
  const q = w.flatMap((x) => [...(x.davor ? [{ norm: 'no', von: x.von, bis: x.von, grenze: false, zeichen: '' }] : []), x.ist ? { ...x, norm: x.ist } : x]);
  let s = '';
  const pos = q.map((x) => { const p = s.length; s += `${x.norm}${x.grenze ? ' |' : ''} `; return p; });
  s = s.trimEnd();
  const wortBei = (stelle) => { let k = pos.findIndex((p) => p >= stelle); if (k < 0) k = q.length; return k; };
  const eigen = (liste) => liste.filter((x) => x && x.name).flatMap((x) => [...new Set([x.name, tr(x.name)])].map((n) => ({ x, n: wortfolge(n) }))).filter((y) => y.n).sort((a, b) => b.n.length - a.n.length);
  const standNamen = eigen(staende);
  const volkNamen = eigen(voelker);
  const beginnt = (p, n) => s.startsWith(n, p) && (p + n.length === s.length || s[p + n.length] === ' ');

  // Stücke der deutschen Fassung: { de: [Wörter], von, bis (Wörter in q), art }
  const stuecke = [];
  let vorigesStueck = null;
  const nimm = (i, bis, de, art = null) => {
    const l = q[bis - 1];
    vorigesStueck = { de: de ? de.split(' ') : [], i, bis, art, zeichen: l.grenze ? l.zeichen || ',' : '' };
    stuecke.push(vorigesStueck);
    return bis;
  };
  const re = (muster) => new RegExp(muster, 'y');
  const VOR = '(?:(at|in|on|for|of|from|with|into|to|except(?: for)?|excluding|besides|apart from|other than|without|but not|like|as) )?(?:the |my |our )?';
  const NUMMER = '(?:number |no |nr |num )?';
  const volkRe = re(`${VOR}(?:(${VOLK}) ${NUMMER}|(?:number|no|nr) )(\\d+[a-z]?)(?= |$)`);
  const alleRe = re(`(?:(?:at|in|on|for|of) )?(?:${JEDES})(?= |$)`);
  const mehrRe = re(`( \\|)?(?: (and|plus|to|through|thru|till|until|bis))? (?:${VOLK} ${NUMMER})?(\\d+[a-z]?)(?= |$)`);
  const AUS = /^(?:from|of)$/;
  let i = 0;
  while (i < q.length) {
    const p = pos[i];
    let m;
    // „alle Völker (am Stand X)“
    alleRe.lastIndex = p;
    m = alleRe.exec(s);
    if (m) {
      const bis = wortBei(p + m[0].length);
      let ende = bis;
      let de = 'alle völker';
      const ort = !q[bis - 1].grenze && s.slice(p + m[0].length).match(/^ (?:at|in|on) (?:the )?/);
      if (ort) {
        const ab = p + m[0].length + ort[0].length;
        const st = standNamen.find((x) => beginnt(ab, x.n));
        if (st) { ende = wortBei(ab + st.n.length); de = `alle völker am ${st.x.name}`; }
        else if (/^(?:this |the )?(?:apiary|yard|site|location)(?= |$)/.test(s.slice(ab))) { ende = wortBei(ab + s.slice(ab).match(/^(?:this |the )?\S+/)[0].length); de = 'alle völker am stand'; }
      }
      i = nimm(i, ende, de, 'volk');
      continue;
    }
    // „colony 3“, „hives 1, 2 and 3“, „from colony 2“
    volkRe.lastIndex = p;
    m = volkRe.exec(s);
    if (m) {
      const vor = m[1] || '';
      const mehrzahl = /^(?:colonies|hives)$/.test(m[2] || '');
      let bis = wortBei(p + m[0].length);
      const nummern = [m[3]];
      let bereich = null;
      let stelle = p + m[0].length;
      for (;;) {
        mehrRe.lastIndex = stelle;
        const x = mehrRe.exec(s);
        if (!x) break;
        const nach = s.slice(stelle + x[0].length);
        const allein = !mehrzahl && !/ (?:colony|hive) /.test(x[0]);
        const menge = /^ (?!\||and\b|to\b|through\b|thru\b|\d|is\b|are\b|was\b|were\b|has\b|have\b|had\b|each\b|both\b|all\b|with\b|now\b|weigh|queen\b(?! cells| cups)|at\b|on\b|need|look|got\b|fed\b|treated\b|moved\b|inspect|check|harvest|in\b)/.test(nach);
        const bis2 = x[2] && x[2] !== 'and' && x[2] !== 'plus';
        // „colony 3 5 brood frames“, „colony 2 and 8 frames“: die Zahl ist ein Messwert
        if (menge || (allein && !x[2] && !(/^(?: \|)? (?:and )?\d+[a-z]?(?: |$)/.test(nach)))) break;
        if (x[1] && !x[2] && allein && !/^(?:(?: \|)? \d+[a-z]?)*(?: \|)? and \d/.test(nach)) break;
        // „from colony 2 to colony 3“ ist kein Bereich
        if (x[2] && x[2] !== 'and' && x[2] !== 'plus' && allein === false && !mehrzahl) break;
        if (x[1] && q[bis - 1].zeichen && satzEnde(q[bis - 1].zeichen)) break;
        if (bis2) bereich = true;
        nummern.push(bis2 ? `bis ${x[3]}` : `und ${x[3]}`);
        stelle += x[0].length;
        bis = wortBei(stelle);
        if (q[bis - 1].grenze && satzEnde(q[bis - 1].zeichen)) break;
      }
      const wort = nummern.length > 1 || bereich ? 'völker' : 'volk';
      const letztes = stuecke[stuecke.length - 1];
      const nachAbleger = letztes && !letztes.zeichen && /ableger|schwarm|königin|zelle|wabe|brut/.test(letztes.de.join(' '));
      let v = '';
      if (/^(?:except|excluding|besides|apart|other|without|but)/.test(vor)) v = 'außer';
      else if (vor === 'with' || vor === 'into' || vor === 'like' || vor === 'as') v = vor === 'into' ? 'in' : vor === 'with' ? 'mit' : 'wie';
      else if (vor === 'from' && stuecke.some((y) => /^(?:ge)?ernte|^drohnenbrut$/.test(y.de[0] || ''))) v = 'bei';
      else if (vor === 'to' && stuecke.some((y) => y.art === 'gegenstand' && y.de[0] === 'aus')) v = 'an';
      else if (AUS.test(vor) && (vor === 'from' || (nachAbleger && /ableger/.test(letztes.de.join(' '))))) v = 'aus';
      else if (vor) v = 'bei';
      i = nimm(i, bis, `${v ? `${v} ` : ''}${wort} ${nummern.join(' ')}`, v && v !== 'bei' ? 'gegenstand' : 'volk');
      stuecke[stuecke.length - 1].bei = v === 'bei';
      continue;
    }
    // Volk mit Namen: „colony Berta“ oder der Name am Satzanfang; Name hinter der Nummer
    const mitWort = re(`(?:(?:at|in|on|for|of) )?(?:the )?(?:colony|hive) `);
    mitWort.lastIndex = p;
    m = mitWort.exec(s);
    const nameAb = m ? p + m[0].length : p;
    const anfang = i === 0 || q[i - 1].grenze;
    const letztesVolk = vorigesStueck && vorigesStueck.art === 'volk' && !vorigesStueck.zeichen;
    const vn = (m || anfang || letztesVolk) && volkNamen.find((x) => beginnt(nameAb, x.n));
    if (vn) { i = nimm(i, wortBei(nameAb + vn.n.length), `${m ? 'volk ' : ''}${vn.x.name.toLowerCase()}`, 'volk'); continue; }
    // Stand: „to the Orchard“, „at Home Yard“
    const ort = re('(?:(to|onto|into|at|in|on|from) )?(?:the )?');
    ort.lastIndex = p;
    m = ort.exec(s);
    const st = m && standNamen.find((x) => beginnt(p + m[0].length, x.n));
    if (st) {
      i = nimm(i, wortBei(p + m[0].length + st.n.length), `${/^(?:to|onto|into|on)$/.test(m[1] || '') ? 'auf ' : m[1] === 'from' ? 'von ' : m[1] ? 'am ' : ''}${st.x.name}`, 'stand');
      continue;
    }
    // Umstellen nur mit genanntem Stand oder Volk („moved two frames“ ist keine Wanderung)
    if (/^(?:moved|relocated|migrated|move|relocate)$/.test(q[i].norm) && (volkRe.lastIndex = pos[i + 1] ?? s.length, volkRe.test(s) || standNamen.some((x) => s.includes(x.n)))) {
      i = nimm(i, i + 1, /d$/.test(q[i].norm) ? 'gewandert' : 'wandern');
      continue;
    }
    // Charge: der Code steht wörtlich dahinter
    const ch = re('(?:batch|lot|charge)(?: (?:number|no|nr|code))?(?: is)? (\\S+)(?= |$)');
    ch.lastIndex = p;
    m = ch.exec(s);
    if (m && /\d/.test(m[1])) { i = nimm(i, wortBei(p + m[0].length), `charge ${m[1]}`); continue; }
    // Korrektur: „30 kilos, no, 31“, „colony 2, no, colony 4“
    if (q[i].norm === 'no' && (q[i].grenze || /^ (?:\d|wait|sorry|i mean|actually|colony|hive)/.test(s.slice(p + 2)))) { i = nimm(i, i + 1, 'nein'); continue; }
    // Wörterbuch: das längste Muster
    let best = null;
    for (const [r, de] of M) {
      r.lastIndex = p;
      const x = r.exec(s);
      if (x && (!best || x[0].length > best.m[0].length)) best = { m: x, de };
    }
    if (best) {
      const bis = wortBei(p + best.m[0].length);
      const de = typeof best.de === 'function' ? best.de(best.m, s) : best.de;
      if (de !== null) { i = nimm(i, bis, de); continue; }
      for (; i < bis; i += 1) nimm(i, i + 1, platzhalter(i), 'offen');
      continue;
    }
    // Zahlen und Kürzel mit Ziffern wörtlich, „3 to 5“ als Bereich, alles andere als Platzhalter
    if (/^\d+(?:\.\d+)?$/.test(q[i].norm)) i = nimm(i, i + 1, q[i].norm);
    else if (/^(?:colony|colonies|hives?)$/.test(q[i].norm)) i = nimm(i, i + 1, /s$/.test(q[i].norm) ? 'völker' : 'volk');
    else i = nimm(i, i + 1, platzhalter(i), 'offen');
  }

  // Englisch stellt das Volk oft ans Ende („Fed colony 4 with 3 litres“, „Queen seen in colony 4“). Ein Volkbezug
  // beginnt aber einen Abschnitt: ab dem zweiten Volk rückt er an den Anfang seines Satzes bzw. vor sein Verb.
  const VERB = /^(?:gefüttert|behandelt|durchsicht|geerntet|gewogen|geträufelt|verdampft|gesprüht|erweitert|gewandert)$/;
  let erstes = true;
  for (let k = 0; k < stuecke.length; k += 1) {
    const x = stuecke[k];
    if (x.art !== 'volk') continue;
    if (erstes) { erstes = false; continue; }
    let a = k;
    while (a > 0 && !satzEnde(stuecke[a - 1].zeichen)) a -= 1;
    const satz = stuecke.slice(a, k);
    if (satz.some((y) => /erinner|aufgabe|vergessen|neues|notiz/.test(y.de.join(' ')))) continue;
    let ziel = k;
    if (x.bei && !satz.some((y) => y.art === 'volk')) ziel = a;
    else {
      let j = k;
      while (j > a && !stuecke[j - 1].zeichen && (stuecke[j - 1].de.length === 0 || VERB.test(stuecke[j - 1].de[0]))) j -= 1;
      while (j < k && !stuecke[j].de.length) j += 1;
      ziel = j;
    }
    if (ziel === k) continue;
    stuecke.splice(k, 1);
    stuecke.splice(ziel, 0, x);
    // Das Satzzeichen bleibt am Ende des Teilsatzes
    if (x.zeichen) { stuecke[k].zeichen = stuecke[k].zeichen || x.zeichen; x.zeichen = ''; }
  }

  const deWoerter = [];
  let de = '';
  for (const x of stuecke) {
    if (!x.de.length) { if (x.zeichen && deWoerter.length) de = de.replace(/[.,;:!?…]*$/, x.zeichen); continue; }
    x.de.forEach((d) => { deWoerter.push({ norm: d.toLowerCase().replace(/\.$/, ''), x }); });
    de += `${de ? ' ' : ''}${x.de.join(' ')}${x.zeichen}`;
  }

  const nameZurueck = (t) => String(t).replace(PLATZ, (alles, ziffern) => {
    const k = Number([...ziffern.toLowerCase()].map((c) => 'bcdfhjknpr'.indexOf(c)).join(''));
    if (!q[k]) return alles;
    const o = text.slice(q[k].von, q[k].bis);
    return alles === alles.toUpperCase() ? o.toUpperCase() : alles[0] === 'Q' ? o[0].toUpperCase() + o.slice(1) : o;
  });

  const zurueck = (t) => {
    const teile = String(t ?? '').split(/\s+/).filter(Boolean);
    const kern = teile.map((x) => x.toLowerCase().replace(/^[^\p{L}\d]+|[^\p{L}\d%]+$/gu, ''));
    const aus = [];
    let letzterWort = -1;
    for (let k = 0; k < teile.length;) {
      let best = { n: 0, p: -1 };
      for (let d = 0; d < deWoerter.length; d += 1) {
        let n = 0;
        while (k + n < kern.length && deWoerter[d + n] && deWoerter[d + n].norm === kern[k + n]) n += 1;
        if (n > best.n || (n === best.n && n && best.p < letzterWort && d > letzterWort)) best = { n, p: d };
      }
      if (!best.n) { aus.push(nameZurueck(teile[k])); k += 1; continue; }
      // Bruchstück eines Fachbegriffs, dessen Rest die Regeln schon verstanden haben („offene“ von „offene weiselzellen“):
      // steht als Befund im Eintrag und gehört nicht noch einmal in die Notiz
      const drin = (d) => d >= best.p && d < best.p + best.n;
      const halb = new Set(deWoerter.filter((y, d) => !drin(d) && !KLEINWORT.test(y.norm)).map((y) => y.x));
      // Fortlaufende Stücke im englischen Original; umgestellte einzeln
      let lauf = null;
      const laeufe = [];
      for (let d = best.p; d < best.p + best.n; d += 1) {
        const x = deWoerter[d].x;
        if (halb.has(x) || (lauf && x === lauf.x)) continue;
        if (lauf && x.i >= lauf.bis && !stuecke.some((y) => y.i >= lauf.bis && y.i < x.i && y.de.length)) { lauf.bis = x.bis; lauf.x = x; } else { lauf = { von: x.i, bis: x.bis, x }; laeufe.push(lauf); }
      }
      const letztes = teile[k + best.n - 1].match(/[.,;:!?…]*$/)[0];
      laeufe.forEach((l, nr) => {
        let von = l.von;
        // Verhältniswort vor einem späteren Stück mitnehmen („check | for mites“)
        if ((aus.length || nr) && von > 0 && !q[von - 1].grenze && /^(?:for|to|of|the|a|an)$/.test(q[von - 1].norm) && von - 1 > letzterWortQ(aus)) von -= 1;
        let o = text.slice(q[von].von, q[l.bis - 1].bis);
        if (nr === 0 && /^\p{Lu}/u.test(teile[k]) && (k === 0 || /[.!?]$/.test(teile[k - 1]))) o = o[0].toUpperCase() + o.slice(1);
        aus.push(o + (nr === laeufe.length - 1 ? letztes : ''));
        aus.q = l.bis - 1;
      });
      letzterWort = best.p + best.n - 1;
      k += best.n;
    }
    return aus.join(' ');
  };
  function letzterWortQ(aus) { return aus.q === undefined ? -1 : aus.q; }
  return { de, zurueck, name: nameZurueck, text };
}

// ---------------------------------------------------------------------------
// Ergebnis zurückübersetzen
// ---------------------------------------------------------------------------

// Diese Felder tragen Gesagtes und nicht Fachwörter
const FREITEXT = new Set(['notiz', 'text', 'titel', 'behandlungPlanen', 'diktatText', 'linie']);
// Von den Regeln selbst gebildete Notiz („3 ml je Wabe“) bleibt deutsch wie andere gespeicherte Fachwerte
const EIGENE_NOTIZ = /^[\d,]+ (?:kg|g|ml|l) je Wabe(?:\. )?/;
function ergebnisZurueck(r, u) {
  const frei = (t) => { const m = t.match(EIGENE_NOTIZ); return m ? `${m[0]}${u.zurueck(t.slice(m[0].length))}` : u.zurueck(t); };
  const geh = (o, k) => {
    if (typeof o === 'string') return FREITEXT.has(k) ? frei(o) : u.name(o);
    if (Array.isArray(o)) return k === 'rest' ? o.map((x) => u.zurueck(x)) : o.map((x) => geh(x, k));
    if (!o || typeof o !== 'object') return o;
    const neu = Object.fromEntries(Object.entries(o).map(([n, w]) => [n, geh(w, n)]));
    // Nichts Eigenes übrig: keine leere Notiz
    if (neu.felder && neu.felder.notiz === '') { delete neu.felder.notiz; neu.erkannt = (neu.erkannt || []).filter((e) => !/^Notiz/.test(e)); }
    if (neu.typ === 'notiz' && neu.felder && !neu.felder.text) neu.felder.text = u.text;
    if (Array.isArray(neu.rest)) neu.rest = neu.rest.filter(Boolean);
    if (Array.isArray(neu.erkannt)) {
      const notiz = neu.felder && (neu.typ === 'notiz' ? neu.felder.text : neu.felder.notiz);
      neu.erkannt = neu.erkannt.map((e) => (notiz && /^Notiz: „/.test(e) ? befehle.notizLabel(notiz) : e));
    }
    return neu;
  };
  const neu = geh(r, '');
  if ('text' in neu) neu.text = u.text;
  // Geplante Behandlung: der ganze Satz bleibt als Notiz stehen, einmal
  if (r.hinweis === 'behandlung-geplant' && r.typ === 'notiz') { neu.felder.text = u.text; neu.erkannt = [befehle.notizLabel(u.text)]; }
  // Nur die reine Notiz ohne eigenes Stichwort trägt den ganzen Wortlaut
  if (r.typ === 'notiz' && r.felder && r.felder.text === r.text) { neu.felder.text = u.text; neu.erkannt = [befehle.notizLabel(u.text)]; }
  return neu;
}

// ---------------------------------------------------------------------------
// Ganze Befehle
// ---------------------------------------------------------------------------

const RUNDE = '(?:apiary |yard )?(?:rounds?|walk|tour)';
const ZIELE = [
  ['today|home|start|overview|start page|home page', 'heute'], ['tasks|my tasks|reminders|to-dos|todos|to-do list', 'aufgaben'], ['calendar|beekeeping year|bee year', 'kalender'],
  ['health|diseases|glossary', 'gesundheit'], ['treatment register|treatment records?|medicine register|register', 'bestandsbuch'], ['statistics|stats|evaluation|analysis', 'statistik'],
  ['apiaries|sites|locations|yards', 'stände'], ['settings', 'einstellungen'], ['help|voice commands', 'hilfe'], ['data|backup|backups|sync', 'daten'], ['colonies|hives|colony list|hive list|my colonies', 'völker'],
];
const ZEIG = '(?:open|show(?: me)?|go to|take me to|switch to|view|display)';
const FORMULAR = [
  ['save|save it|save entry|save the entry', 'speichern'], ["done|finished|stop|end|that's it|that's all|i'm done", 'fertig'], ['cancel|abort', 'abbrechen'], ['discard|discard it', 'verwerfen'],
  ['next|next colony|next hive|continue|save and next|save and continue|go on', 'weiter'], ['skip|skip it|skip this one|skip colony|next without saving', 'überspringen'],
];
const ganzRe = (x) => new RegExp(`^(?:${x})$`);

// Kurze feste Befehle → deutscher Satz oder null
function fest(text, { staende = [], formular = null } = {}) {
  const t = wortfolge(text);
  if (formular) for (const [en, de] of FORMULAR) if (ganzRe(en).test(t)) return de;
  if (ganzRe(`(?:end|finish|stop|cancel|quit) (?:the )?${RUNDE}|${RUNDE} (?:finished|done|over|end)`).test(t)) return 'rundgang beenden';
  const zurueck = t.match(/^(?:go )?back to (?:colony |hive )(?:number )?(\S+)$/);
  if (zurueck) return `zurück zu volk ${zurueck[1] in EINER ? EINER[zurueck[1]] : zurueck[1]}`;
  if (formular) return null;
  if (/^(?:go )?back$|^go back one page$/.test(t)) return 'zurück';
  if (/^(?:please )?scan(?: (?:the |a )?(?:qr|qr code|code|label|sticker|hive|tag))?$|^qr(?: code)?(?: scan(?:ner)?)?$|^(?:open |start )?(?:the )?(?:qr )?scanner$/.test(t)) return 'qr scannen';
  const r = t.match(ganzRe(`(?:(?:start|begin|do) )?(?:the |an |a )?${RUNDE}(?: (?:at|in|of|through|around|for))?(?: (?:the )?(.+))?`));
  if (r) {
    const st = r[1] && staende.find((x) => x.name && [x.name, tr(x.name)].some((n) => wortfolge(n) === r[1]));
    if (st || !r[1]) return `rundgang ${st ? st.name : 'starten'}`;
  }
  const z = t.match(ganzRe(`(?:${ZEIG} )?(?:the |my )?(.+)`));
  if (z) for (const [en, de] of ZIELE) if (ganzRe(en).test(z[1])) return `zeige ${de}`;
  return null;
}

// Hörfehler, die am Bienenstand nie gemeint sind (Gegenstück: HOERFEHLER_EN in pi-server/server.py)
const HOERFEHLER_EN = [
  [/\b[Vv](?:err?oa|arr?ower|arroah)\b/g, 'varroa'], [/\b([Nn])uke(s?)\b/g, '$1uc$2'],
  [/\b([Qq]ueen|[Ss]warm|[Ss]upersedure|[Ee]mergency) (?:sell|sale)(s?)\b/g, '$1 cell$2'],
  [/\b([Cc]apped|[Ss]ealed|[Oo]pen|[Dd]rone|[Ww]orker) (?:broad|brewed|brute)\b/g, '$1 brood'],
];
const berichtigt = (text) => HOERFEHLER_EN.reduce((t, [re, neu]) => t.replace(re, neu), String(text ?? '').trim());

// Format der Aufnahme, dazu die Sprache: Der Server erkennt dann englisch (ältere Server übergehen die Angabe)
export const mitSprache = (typ) => (ENGLISCH ? `${typ};lang=en` : typ);

function vorbereitet(text, optionen) {
  const roh = String(text ?? '').trim();
  const f = fest(roh, optionen);
  if (f) return { u: { de: f, zurueck: () => roh, name: (x) => x, text: roh } };
  // „open colony 4“, „show me hive 2“
  const oeffnen = roh.match(new RegExp(`^${ZEIG} (?:the )?(?=colony|hive)`, 'i'));
  const u = uebersetzen(oeffnen ? roh.slice(oeffnen[0].length) : roh, optionen);
  if (oeffnen) return { u: { ...u, de: `öffne ${u.de}`, text: roh } };
  // „split colony 2“ (Verb) ist „Ableger aus Volk 2“
  const teilen = u.de.match(/^ableger (?=volk \d)/);
  if (teilen) return { u: { ...u, de: u.de.replace(teilen[0], 'ableger aus ') } };
  return { u };
}

export function parseBefehl(rohtext, optionen = {}) {
  if (!ENGLISCH) return befehle.parseBefehl(rohtext, optionen);
  const roh = berichtigt(rohtext);
  if (!roh) return befehle.parseBefehl('', optionen);
  // Im Formular: „… and save“ am Ende speichert
  const sichern = optionen.formular && roh.match(/[\s,.]+(?:and\s+)?save(?: it)?\s*[.!]?$/i);
  const { u } = vorbereitet(sichern ? roh.slice(0, sichern.index) : roh, optionen);
  const r = ergebnisZurueck(befehle.parseBefehl(sichern ? `${u.de} speichern` : u.de, optionen), u);
  return { ...r, text: roh };
}

export function nachrichtDeuten(rohtext, optionen = {}) {
  if (!ENGLISCH) return nachricht.nachrichtDeuten(rohtext, optionen);
  const roh = berichtigt(rohtext);
  if (!roh) return befehle.parseBefehl('', optionen);
  const { u } = vorbereitet(roh, optionen);
  return ergebnisZurueck(nachricht.nachrichtDeuten(u.de, optionen), u);
}

export function faulbrutImText(text) {
  if (!ENGLISCH) return nachricht.faulbrutImText(text);
  // Die KI kann auch deutsche Texte liefern: beide Sprachen prüfen
  return Boolean(text) && (nachricht.faulbrutImText(uebersetzen(text).de) || nachricht.faulbrutImText(text));
}

// Text für kleine Einzelprüfungen („batch 4711“ → „charge 4711“)
export const zurDeutung = (text) => (ENGLISCH ? uebersetzen(text).de : text);

// Kurzer Befehl, der gleich ausgeführt wird, statt der Anfang einer Nachricht zu sein
export const sofortWort = (text) => ENGLISCH
  && new RegExp(`^(?:${ZEIG}|(?:go )?back|(?:(?:start|begin) )?(?:the |an |a )?${RUNDE}|scan|qr)(?=\\s|[.!?]|$)`, 'i').test(String(text).trim());

const ENDE_EN = /(?<=^|[\s,.;:!?])(?:(?:and )?(?:that['’]?s (?:it|all)|that is (?:it|all)|save(?: it)?)|((?:i['’]?m|i am|we['’]?re|we are|all) )?(done|finished|end))[\s.!?]*$/i;
const ENDE_NACH = /(?:^|[,.;:!?…–-]|(?:^|\s)(?:and|so|okay|ok|then|\d+(?:\.\d+)?|kilos?|kg|kilograms?|pounds?|lbs|grams?|g|lit(?:er|re)s?|l|millilit(?:er|re)s?|ml|percent|%|seen|fed|treated|harvested|added|removed|capped|calm|gentle))\s*$/i;
export function endeAbtrennen(text) {
  if (!ENGLISCH) return nachricht.endeAbtrennen(text);
  const t = String(text || '');
  const m = t.match(ENDE_EN);
  const davor = m ? t.slice(0, m.index) : '';
  if (!m || (m[2] && !m[1] && !ENDE_NACH.test(davor))) return { text: t.trim(), ende: false };
  return { text: davor.replace(/(?:^|[\s,;:–-])(?:and|so|okay|ok|then)\s*$/i, '').replace(/[\s,;:–-]+$/, ''), ende: true };
}

// Antwort auf eine Rückfrage in den deutschen Stichwörtern, nach denen das Sprach-Fenster sucht (kleingeschrieben)
const ANTWORT = [
  [/^(?:i )?(?:don't|dont|do not) know\b|^no idea\b|^not sure\b|^unclear\b/, 'keine ahnung'],
  [/^(?:yes|yeah|yep|yup|sure|correct|right|exactly|save|ok|okay|fine|confirm|go ahead)\b/, 'ja'], [/^(?:no|nope|discard)\b/, 'nein'], [/^(?:cancel|abort)\b/, 'abbrechen'],
  [/^wrong\b/, 'falsch'], [/^stop\b/, 'stopp'], [/\b(?:hive|stock|colony) (?:record|card)\b/g, 'stockkarte'], [/\bopen\b/g, 'öffne'], [/\bshow\b/g, 'zeige'],
  [/\bnotes?\b/g, 'notiz'], [/\binspection\b/g, 'durchsicht'], [/\bmites?\b/g, 'milben'], [/\b(?:create|add|new)\b/g, 'anlegen'], [/\b(?:all|every|everyone)\b/g, 'alle'],
  [/\b(?:change|edit|correct it|modify|check)\b/g, 'ändern'], [/\bform\b/g, 'formular'], [/\bfirst\b/g, 'erst'], [/\bdays?\b/g, 'tage'],
];
export function antwortKlein(antwort) {
  if (!ENGLISCH) return String(antwort).toLowerCase();
  let a = mitZahlen(woerter(String(antwort))).map((x) => x.norm).join(' ');
  for (const [re, de] of ANTWORT) a = a.replace(re, de);
  return a;
}
export const rueckfrageAntwort = (antwort, optionen) => nachricht.rueckfrageAntwort(ENGLISCH ? antwortKlein(antwort) : antwort, optionen);

// ---------------------------------------------------------------------------
// Beispiele
// ---------------------------------------------------------------------------

const BEISPIELE_EN = [
  { gruppe: 'Alles in einem Rutsch', saetze: [
    'Colony 1 weighs 32 kilos, queen seen, calm. Colony 2 28 kilos, low on stores. Colony 3 trickled with Oxuvar, 30 millilitres, batch 12345',
  ] },
  { gruppe: 'Durchsicht', saetze: [
    'Inspection colony 3, queen seen, eggs, eight frames of bees, five frames of brood, enough food, gentle',
    'Colony 2 capped queen cells, made a split',
    'Colony 1 super added, drone brood cut, note very calm colony',
  ] },
  { gruppe: 'Varroa & Behandlung', saetze: [
    'Varroa colony 1: 24 mites in 3 days',
    'Sugar roll colony 4: 7 mites',
    'Treated colony 5 with formic acid, dispenser, 130 ml',
  ] },
  { gruppe: 'Füttern, Ernten, Wiegen', saetze: [
    'Fed all colonies 5 litres of sugar syrup',
    'Harvest colony 2, 14 kilos of rapeseed honey, water content 17.2',
    'Colony 1 weighs 70 pounds',
  ] },
  { gruppe: 'Völker', saetze: [
    'New colony 6 at Hausgarten, package bees, Langstroth, blue box. Queen from 2025, Carnica, marked',
    'Moved colonies 3 and 4 to Obstwiese',
    'Split from colony 2, three brood frames, one food frame, to Obstwiese',
  ] },
  { gruppe: 'Notizen, Erinnerungen, Navigation', saetze: [
    'Note colony 1: lid is leaking',
    'Remind me in 7 days to check colony 3 for swarm cells',
    'Open colony 4',
    'Round Hausgarten',
    'Show tasks',
    'Scan QR code',
  ] },
];
export const BEISPIELE = ENGLISCH ? BEISPIELE_EN : befehle.BEISPIELE;
