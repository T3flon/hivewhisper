// Beispieldaten zum Ausprobieren. Alle Datensätze tragen beispiel: true und lassen sich gezielt entfernen.

import { speichere, alle, loesche, rohdaten } from './db.js';
import { addTage, isoDatum } from './logik.js';
import { aufgabeOhneVolk } from './volkaktionen.js';

export async function beispieldatenLaden(heute = isoDatum()) {
  const jahrHeute = Number(heute.slice(0, 4));
  const jahr = Number(heute.slice(5, 7)) >= 4 ? jahrHeute : jahrHeute - 1;
  const d = (mmtt) => `${jahr}-${mmtt}`;
  const bisHeute = (iso) => iso <= heute;
  const b = { beispiel: true };

  // Beispiel-Koordinaten (Format wie im Standformular), damit das Flugwetter nach „Wetter abrufen“ auch im Beispiel geht
  const garten = await speichere('staende', { ...b, name: 'Hausgarten', ort: 'hinter der Scheune', lage: '51.96, 7.63', notiz: 'Wasserstelle am Teich' });
  const wiese = await speichere('staende', { ...b, name: 'Obstwiese', ort: 'Feldweg, 2 km', lage: '51.972, 7.648', notiz: 'Wanderstand zur Rapsblüte' });

  const voelker = [];
  const v = async (daten) => { const r = await speichere('voelker', { ...b, status: 'aktiv', beute: 'Zander', ...daten }); voelker.push(r); return r; };
  const v1 = await v({ nummer: '1', name: 'Frieda', standId: garten.id, farbe: 'blau', herkunft: 'Ableger', gegruendet: `${jahr - 2}-05-20`, koenigin: { jahr: jahr - 1, rasse: 'Carnica', herkunft: 'Eigene Nachzucht', gezeichnet: true } });
  const v2 = await v({ nummer: '2', name: 'Berta', standId: garten.id, farbe: 'gelb', herkunft: 'Schwarm', gegruendet: `${jahr - 1}-05-11`, koenigin: { jahr: jahr - 1, rasse: 'Carnica', herkunft: 'Schwarm', gezeichnet: true } });
  const v3 = await v({ nummer: '3', standId: garten.id, farbe: 'gruen', herkunft: 'Zugekauft', gegruendet: `${jahr - 3}-04-02`, koenigin: { jahr: jahr - 3, rasse: 'Buckfast', herkunft: 'Gekauft (begattet)', gezeichnet: true } });
  const v4 = await v({ nummer: '4', name: 'Lotte', standId: wiese.id, farbe: 'weiss', beute: 'Dadant', herkunft: 'Ableger', gegruendet: `${jahr - 1}-06-01`, koenigin: { jahr, rasse: 'Carnica', herkunft: 'Stille Umweiselung', gezeichnet: false } });
  const v5 = await v({ nummer: '5', standId: wiese.id, farbe: 'natur', herkunft: 'Ableger', gegruendet: d('05-24'), koenigin: { jahr, rasse: 'Carnica', herkunft: 'Nachschaffung', gezeichnet: false }, notiz: 'Ableger aus Volk 2' });

  const e = async (volk, datum, daten) => { if (bisHeute(datum)) await speichere('eintraege', { ...b, volkId: volk.id, datum, ...daten }); };
  const ds = (volk, datum, daten) => e(volk, datum, { typ: 'durchsicht', weiselrichtig: true, koeniginGesehen: false, stifte: true, offeneBrut: true, verdeckelteBrut: true, futter: 'ausreichend', platz: 'ausreichend', weiselzellen: 'keine', massnahmen: [], ...daten });

  // Frühjahr
  for (const volk of [v1, v2, v3, v4]) {
    await ds(volk, d('03-21'), { besetzteWaben: volk === v3 ? 5 : 7, brutwaben: 3, futter: volk === v3 ? 'knapp' : 'ausreichend', sanftmut: volk === v3 ? 2 : 4, wabensitz: volk === v3 ? 2 : 4, notiz: volk === v3 ? 'Futterteig gegeben' : '' });
  }
  await e(v3, d('03-21'), { typ: 'fuetterung', futterart: 'Futterteig', menge: 2.5, zweck: 'Notfütterung' });
  await ds(v1, d('04-18'), { besetzteWaben: 10, brutwaben: 6, koeniginGesehen: true, sanftmut: 4, wabensitz: 4, schwarmtrieb: 4, massnahmen: ['honigraum_auf', 'drohnenrahmen_gegeben'] });
  await ds(v2, d('04-18'), { besetzteWaben: 9, brutwaben: 5, sanftmut: 3, wabensitz: 3, schwarmtrieb: 3, platz: 'eng', massnahmen: ['honigraum_auf', 'mittelwaende'] });
  await ds(v4, d('04-19'), { besetzteWaben: 8, brutwaben: 5, sanftmut: 4, wabensitz: 3, schwarmtrieb: 4, massnahmen: ['honigraum_auf'] });
  await ds(v2, d('05-09'), { besetzteWaben: 12, brutwaben: 8, weiselzellen: 'bestiftet', sanftmut: 3, wabensitz: 3, schwarmtrieb: 2, massnahmen: ['zwischenableger', 'drohnenrahmen_geschnitten'], notiz: 'Viele Spielnäpfchen, zwei bestiftete Zellen' });
  await ds(v1, d('05-10'), { besetzteWaben: 14, brutwaben: 8, koeniginGesehen: true, sanftmut: 4, wabensitz: 4, schwarmtrieb: 4, massnahmen: ['drohnenrahmen_geschnitten'] });
  await ds(v3, d('05-10'), { besetzteWaben: 9, brutwaben: 6, weiselzellen: 'naepfchen', sanftmut: 2, wabensitz: 2, schwarmtrieb: 3, notiz: 'Stechlustig bei Gewitterluft' });
  await e(v1, d('05-28'), { typ: 'ernte', sorte: 'Raps', menge: 18.5, waben: 9, wassergehalt: 17.4 });
  await e(v2, d('05-28'), { typ: 'ernte', sorte: 'Raps', menge: 12, waben: 7, wassergehalt: 17.8 });
  await e(v4, d('05-29'), { typ: 'ernte', sorte: 'Raps', menge: 15.5, waben: 8, wassergehalt: 17.1 });
  await e(v5, d('05-24'), { typ: 'notiz', text: 'Ableger aus Volk 2 gebildet, 3 Brutwaben, 2 Futterwaben' });
  await ds(v5, d('06-02'), { weiselrichtig: undefined, stifte: false, offeneBrut: false, verdeckelteBrut: true, besetzteWaben: 4, brutwaben: 2, weiselzellen: 'nachschaffung', massnahmen: ['eingeengt'], notiz: 'Zwei schöne Nachschaffungszellen stehen lassen' });
  await e(v5, d('06-02'), { typ: 'fuetterung', futterart: 'Futterteig', menge: 1, zweck: 'Ableger / Jungvolk' });

  // Sommer
  await e(v1, d('07-12'), { typ: 'ernte', sorte: 'Linde', menge: 21, waben: 10, wassergehalt: 17.0, honigraumAb: true });
  await e(v2, d('07-12'), { typ: 'ernte', sorte: 'Sommertracht', menge: 9.5, waben: 6, wassergehalt: 17.6, honigraumAb: true });
  await e(v4, d('07-13'), { typ: 'ernte', sorte: 'Linde', menge: 16, waben: 9, wassergehalt: 17.3, honigraumAb: true });
  await e(v3, d('07-13'), { typ: 'ernte', sorte: 'Sommertracht', menge: 6, waben: 4, wassergehalt: 18.1, honigraumAb: true });
  const milben = { [v1.id]: 9, [v2.id]: 21, [v3.id]: 38, [v4.id]: 12, [v5.id]: 4 };
  for (const volk of voelker) {
    await e(volk, d('07-14'), { typ: 'varroa', methode: 'gemuell', milben: milben[volk.id], tage: 3 });
  }
  for (const volk of [v1, v2, v3, v4]) {
    await e(volk, d('07-20'), { typ: 'behandlung', art: 'arzneimittel', mittel: 'Ameisensäure 60 % ad us. vet.', wirkstoff: 'Ameisensäure', anwendung: 'Verdunster', menge: 200, einheit: 'ml', charge: `AS-${jahr}-0716`, bezugsquelle: 'Apotheke am Markt', beleg: `R-${jahr}-1182`, wartezeit: 0, bis: d('08-03'), anwender: 'Beispiel-Imkerei' });
  }
  await e(v5, d('07-20'), { typ: 'behandlung', art: 'biotechnisch', verfahren: 'brutpause', notiz: 'Brutfrei nach Umweiselung' });
  for (const volk of voelker) {
    await e(volk, d('08-05'), { typ: 'fuetterung', futterart: 'Sirup (Invertzucker)', menge: volk === v5 ? 5 : 8, zweck: 'Einfütterung' });
    await e(volk, d('08-26'), { typ: 'fuetterung', futterart: 'Sirup (Invertzucker)', menge: volk === v5 ? 5 : 8, zweck: 'Einfütterung' });
  }
  const spaet = { [v1.id]: 2, [v2.id]: 4, [v3.id]: 19, [v4.id]: 3, [v5.id]: 2 };
  for (const volk of voelker) {
    await e(volk, d('08-20'), { typ: 'varroa', methode: 'gemuell', milben: spaet[volk.id], tage: 3 });
  }
  await e(v3, d('08-22'), { typ: 'behandlung', art: 'arzneimittel', mittel: 'Formivar 60', wirkstoff: 'Ameisensäure', anwendung: 'Verdunster', menge: 130, einheit: 'ml', charge: `FV-${jahr}-22`, bezugsquelle: 'Imkereibedarf Müller', beleg: `R-${jahr}-1307`, wartezeit: 0, bis: d('09-05'), anwender: 'Beispiel-Imkerei' });
  for (const volk of voelker) {
    await ds(volk, d('09-10'), { besetzteWaben: volk === v5 ? 6 : volk === v3 ? 6 : 8, brutwaben: 3, futter: volk === v3 ? 'ausreichend' : 'reichlich', sanftmut: volk === v3 ? 2 : 4, wabensitz: volk === v3 ? 2 : 3, massnahmen: ['eingeengt'] });
    await e(volk, d('09-24'), { typ: 'varroa', methode: 'gemuell', milben: volk === v3 ? 9 : 3, tage: 4 });
  }

  // Herbst: Stockwaage (Futtervorrat vor dem Winter)
  const waage = { [v1.id]: [38.5, 37.2], [v2.id]: [35, 34.1], [v3.id]: [29.5, 27.8], [v4.id]: [33, 32.4], [v5.id]: [21.5, 20.8] };
  for (const volk of voelker) {
    await e(volk, d('09-28'), { typ: 'gewicht', kg: waage[volk.id][0] });
    await e(volk, d('10-18'), { typ: 'gewicht', kg: waage[volk.id][1] });
  }

  // Aufgaben
  const a = async (titel, faellig, volk, extra = {}) => speichere('aufgaben', { ...b, titel, faellig, volkId: volk ? volk.id : null, erledigt: false, ...extra });
  await a('Mäusegitter anbringen', addTage(heute, 2), null);
  await a('Futtervorrat wiegen', addTage(heute, 5), v3);
  await a('Wachs schmelzen und Mittelwände tauschen', addTage(heute, 12), null);
  await a('Honig abfüllen und etikettieren', addTage(heute, -1), null);
  await a('Varroa-Kontrolle Volk 3', addTage(heute, -3), v3, { erledigt: true, erledigtAm: addTage(heute, -2) });
  return voelker.length;
}

function volkLage() {
  const roh = new Map(rohdaten('voelker').map((v) => [v.id, v]));
  const beispielVolk = (id) => { const v = roh.get(id); return Boolean(v && !v.geloescht && v.beispiel); };
  // Waise: Das Volk fehlt, ist ein gelöschtes Beispielvolk oder ein alter Grabstein ohne Inhalt.
  // Behandlungen eines bewusst gelöschten eigenen Volkes bleiben fürs Bestandsbuch stehen.
  const waise = (id) => { const v = roh.get(id); return !v || Boolean(v.geloescht && (v.beispiel || v.nummer === undefined)); };
  return { beispielVolk, waise };
}

// Waise, die beim Entfernen mit weg darf. Eigene Arzneimittel-Behandlungen sind aufbewahrungspflichtig und bleiben.
function entfernbareWaise(r, waise) {
  if (!r.volkId || !waise(r.volkId)) return false;
  return Boolean(r.beispiel) || !(r.typ === 'behandlung' && r.art !== 'biotechnisch');
}

// Zahl der eigenen (nicht als Beispiel markierten) Einträge und Aufgaben an Beispielvölkern
export function beispielBetroffen() {
  const { beispielVolk } = volkLage();
  return ['eintraege', 'aufgaben'].reduce((n, s) => n + alle(s).filter((r) => !r.beispiel && r.volkId && beispielVolk(r.volkId)).length, 0);
}

export function beispieldatenVorhanden() {
  const { waise } = volkLage();
  return ['staende', 'voelker', 'eintraege', 'aufgaben'].some((s) => alle(s).some((r) => r.beispiel))
    || ['eintraege', 'aufgaben'].some((s) => alle(s).some((r) => entfernbareWaise(r, waise)));
}

// Entfernt Beispieldaten samt allem, was an Beispielvölkern hängt, und verwaiste Einträge.
// eigeneBehalten: Beispielvölker mit eigenen Einträgen bleiben als eigene Völker erhalten.
export async function beispieldatenEntfernen({ eigeneBehalten = false } = {}) {
  const { beispielVolk, waise } = volkLage();
  const behalten = new Set();
  if (eigeneBehalten) {
    for (const s of ['eintraege', 'aufgaben']) for (const r of alle(s)) if (!r.beispiel && r.volkId && beispielVolk(r.volkId)) behalten.add(r.volkId);
  }
  let n = 0;
  const wegIds = alle('voelker').filter((v) => v.beispiel && !behalten.has(v.id)).map((v) => v.id);
  for (const s of ['eintraege', 'aufgaben']) {
    for (const r of alle(s)) {
      const amBeispielVolk = r.volkId && beispielVolk(r.volkId) && !behalten.has(r.volkId);
      if (r.beispiel || amBeispielVolk || entfernbareWaise(r, waise)) { await loesche(s, r.id); n += 1; continue; }
      if (s !== 'aufgaben' || !Array.isArray(r.volkIds)) continue;
      // Sammelaufgabe: entfernte Beispielvölker streichen, ohne übrige Völker löschen
      const a = aufgabeOhneVolk(r, wegIds);
      if (a === null) { await loesche(s, r.id); n += 1; } else if (a) await speichere(s, a);
    }
  }
  for (const v of alle('voelker')) {
    if (!v.beispiel) continue;
    if (behalten.has(v.id)) { const { beispiel, ...rest } = v; await speichere('voelker', rest); }
    else { await loesche('voelker', v.id); n += 1; }
  }
  // Ein Beispielstand, an dem noch ein Volk steht, wird zum eigenen Stand
  for (const st of alle('staende')) {
    if (!st.beispiel) continue;
    if (alle('voelker').some((v) => v.standId === st.id)) { const { beispiel, ...rest } = st; await speichere('staende', rest); }
    else { await loesche('staende', st.id); n += 1; }
  }
  return n;
}
