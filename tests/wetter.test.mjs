// wetter.js: Flugwetter, Behandlungsfenster, Frostbeginn und Abruf – mit festen Beispieldaten, ohne Netz.
import test from 'node:test';
import assert from 'node:assert/strict';

const warn = console.warn;
console.warn = () => {};
const db = await import('../imker-app/js/db.js');
await db.initDb();
console.warn = warn;
const {
  flugwetter, behandlungsfenster, behandlungsArt, frostbeginn, restentmilbungHinweis, tageAus, koordinaten,
  wetterAdresse, tagKurz, standText, wetterHolen, wetterGespeichert, WETTER_MAX_ALTER,
  frostDerSaison, frostMerken, frostGemerkt, veraltet, WETTER_VERALTET,
} = await import('../imker-app/js/wetter.js');

// Aufbau wie die Antwort von api.open-meteo.com (gekürzt: drei Stunden je Tag für die Luftfeuchte)
function beispiel(tage, start = '2026-08-03') {
  const [j, m, d] = start.split('-').map(Number);
  const datum = (i) => {
    const x = new Date(j, m - 1, d + i);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };
  const zeiten = tage.map((_, i) => datum(i));
  return {
    latitude: 51.96, longitude: 7.63, timezone: 'Europe/Berlin',
    daily_units: { temperature_2m_max: '°C', temperature_2m_min: '°C', precipitation_sum: 'mm', wind_speed_10m_max: 'km/h' },
    daily: {
      time: zeiten,
      temperature_2m_max: tage.map((t) => t[0]),
      temperature_2m_min: tage.map((t) => t[1]),
      precipitation_sum: tage.map((t) => t[2] ?? 0),
      wind_speed_10m_max: tage.map((t) => t[3] ?? 10),
    },
    hourly: {
      time: zeiten.flatMap((z) => [`${z}T06:00`, `${z}T12:00`, `${z}T18:00`]),
      relative_humidity_2m: zeiten.flatMap(() => [90, 60, 75]),
    },
  };
}

// Montag, 3. August 2026: zehn Tage Sommer, am Donnerstag (Tag 4) 31 °C
const AUGUST_HITZE = tageAus(beispiel([[24, 14], [26, 15], [28, 16], [31, 19], [27, 16], [25, 15], [24, 14], [23, 13], [24, 14], [25, 15]]));
const AUGUST_GUT = tageAus(beispiel([[24, 14], [26, 15], [28, 16], [27, 17], [27, 16], [25, 15], [24, 14], [23, 13], [24, 14], [25, 15]]));
const HEUTE = '2026-08-03';

test('flugwetter: grün ab 15 °C, trocken, wenig Wind; gelb 12–15 °C oder etwas Regen/Wind; sonst rot', () => {
  assert.equal(flugwetter({ tmax: 18, regen: 0, wind: 12 }), 'gruen');
  assert.equal(flugwetter({ tmax: 15, regen: 0.9, wind: 29 }), 'gruen');
  assert.equal(flugwetter({ tmax: 13, regen: 0, wind: 5 }), 'gelb');
  assert.equal(flugwetter({ tmax: 12, regen: 0, wind: 5 }), 'gelb');
  assert.equal(flugwetter({ tmax: 18, regen: 4, wind: 5 }), 'gelb');
  assert.equal(flugwetter({ tmax: 18, regen: 0, wind: 35 }), 'gelb');
  assert.equal(flugwetter({ tmax: 11.9, regen: 0, wind: 5 }), 'rot');
  // Dauerregen oder starker Wind: auch warm kein Flugwetter
  assert.equal(flugwetter({ tmax: 20, regen: 25, wind: 60 }), 'rot');
  assert.equal(flugwetter({ tmax: 13, regen: 30, wind: 70 }), 'rot');
  assert.equal(flugwetter({ tmax: 20, regen: 5, wind: 10 }), 'rot');
  assert.equal(flugwetter({ tmax: 20, regen: 0, wind: 40 }), 'rot');
  assert.equal(flugwetter({ tmax: 20, regen: 4.9, wind: 39 }), 'gelb');
  assert.equal(flugwetter({}), 'rot');
});

test('tageAus liest die Tageswerte und mittelt die Luftfeuchte je Tag', () => {
  const tage = tageAus(beispiel([[18, 9, 0.4, 12], [14, 6, 3, 31]]));
  assert.deepEqual(tage[0], { datum: '2026-08-03', tmax: 18, tmin: 9, regen: 0.4, wind: 12, feuchte: 75 });
  assert.equal(tage[1].datum, '2026-08-04');
  assert.deepEqual(tageAus({}), []);
  assert.deepEqual(tageAus(null), []);
});

test('koordinaten aus stand.lage, Adresse auf etwa 1 km gerundet', () => {
  assert.deepEqual(koordinaten('51.96012, 7.62571'), { lat: 51.96012, lon: 7.62571 });
  assert.deepEqual(koordinaten('51,96 7,63'), { lat: 51.96, lon: 7.63 });
  assert.deepEqual(koordinaten('51.96;7.63'), { lat: 51.96, lon: 7.63 });
  assert.equal(koordinaten(''), null);
  assert.equal(koordinaten('Hausgarten'), null);
  assert.equal(koordinaten('151.9, 7.6'), null);
  const url = new URL(wetterAdresse({ lat: 51.96012, lon: 7.62571 }));
  assert.equal(url.origin, 'https://api.open-meteo.com');
  assert.equal(url.searchParams.get('latitude'), '51.96');
  assert.equal(url.searchParams.get('longitude'), '7.63');
  assert.equal(url.searchParams.get('daily'), 'temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max');
  assert.equal(url.searchParams.get('hourly'), 'relative_humidity_2m');
  assert.equal(url.searchParams.get('forecast_days'), '10');
  assert.equal(url.searchParams.get('past_days'), '7');
  assert.equal(url.searchParams.get('timezone'), 'Europe/Berlin');
});

test('tagKurz: heute, morgen, sonst Wochentag mit Datum', () => {
  assert.equal(tagKurz('2026-08-03', HEUTE), 'heute');
  assert.equal(tagKurz('2026-08-04', HEUTE), 'morgen');
  assert.equal(tagKurz('2026-08-06', HEUTE), 'Do 06.08.');
});

test('behandlungsfenster Langzeit: ein Tag mit 31 °C in Tag 1–10 → nicht OK, mit Datum', () => {
  const f = behandlungsfenster(AUGUST_HITZE, 'langzeit', { heute: HEUTE });
  assert.equal(f.ok, false);
  assert.equal(f.tag, '2026-08-06');
  assert.match(f.text, /^Achtung: Do 06\.08\. 31 °C erwartet/);
});

test('behandlungsfenster Langzeit: zehn Tage ohne 30 °C und warm genug → gut bis zum letzten Tag', () => {
  const f = behandlungsfenster(AUGUST_GUT, 'langzeit', { heute: HEUTE });
  assert.equal(f.ok, true);
  assert.equal(f.bis, '2026-08-12');
  assert.equal(f.text, 'Behandlungsfenster: gut bis Mi 12.08. (keine 30 °C erwartet)');
});

test('behandlungsfenster Langzeit: übliches Septemberwetter ist gut; viele kühle Tage nur als Hinweis', () => {
  const september = tageAus(beispiel(Array.from({ length: 10 }, () => [20, 9]), '2026-09-07'));
  const f = behandlungsfenster(september, 'langzeit', { heute: '2026-09-07' });
  assert.equal(f.ok, true);
  assert.equal(f.text, 'Behandlungsfenster: gut bis Mi 16.09. (keine 30 °C erwartet)');
  const kuehl = tageAus(beispiel([[11, 4], [10, 3], [13, 5], [11, 6], [9, 2], [14, 7], [10, 4], [12, 5], [13, 6], [15, 8]], '2026-09-28'));
  const g = behandlungsfenster(kuehl, 'langzeit', { heute: '2026-09-28' });
  assert.equal(g.ok, true);
  assert.equal(g.kuehl, 5);
  assert.equal(g.text, 'Bis Mi 07.10. keine 30 °C erwartet. An 5 von 10 Tagen unter 12 °C – Verdunstungsmenge laut Verdunster prüfen.');
});

test('behandlungsfenster: zu kurze Vorhersage sagt nicht „gut bis …“', () => {
  const f = behandlungsfenster(AUGUST_GUT.slice(0, 2), 'langzeit', { heute: HEUTE });
  assert.equal(f.ok, true);
  assert.equal(f.kurz, true);
  assert.equal(f.text, 'Vorhersage reicht nur bis morgen: bis dahin keine 30 °C erwartet (Langzeitverdunster: etwa 10 Tage).');
  const p = behandlungsfenster(AUGUST_GUT.slice(0, 2), behandlungsArt({ mittel: 'Formicpro' }), { heute: HEUTE });
  assert.equal(p.kurz, true);
  assert.equal(p.text, 'Vorhersage reicht nur bis morgen: bis dahin im Bereich 10–29,5 °C (Packungsbeilage Formicpro: die ersten 3 Tage)');
});

test('behandlungsfenster beginnt am gewählten Tag; ohne Vorhersage ab dann → null', () => {
  const f = behandlungsfenster(AUGUST_HITZE, 'langzeit', { heute: HEUTE, ab: '2026-08-07' });
  assert.equal(f.ok, true);
  assert.match(f.text, /^Vorhersage reicht nur bis Mi 12\.08\./);
  assert.equal(behandlungsfenster(AUGUST_HITZE, 'langzeit', { heute: HEUTE, ab: '2026-09-01' }), null);
  assert.equal(behandlungsfenster([], 'langzeit'), null);
  assert.equal(behandlungsfenster(undefined, 'langzeit'), null);
});

test('behandlungsfenster Kurzzeit/Schwammtuch markiert Tage mit 12–25 °C', () => {
  const tage = tageAus(beispiel([[11, 4], [14, 6], [26, 15], [25, 14], [19, 10], [10, 3], [12, 5], [22, 12]]));
  const f = behandlungsfenster(tage, 'kurzzeit', { heute: HEUTE });
  assert.equal(f.ok, true);
  assert.deepEqual(f.geeignet, ['2026-08-04', '2026-08-06', '2026-08-07', '2026-08-09']);
  assert.match(f.text, /^Behandlungsfenster \(Höchstwert 12–25 °C\): morgen, Do 06\.08\., Fr 07\.08\., So 09\.08\./);
  const heiss = tageAus(beispiel(Array.from({ length: 7 }, () => [28, 17])));
  assert.equal(behandlungsfenster(heiss, 'kurzzeit', { heute: HEUTE }).ok, false);
});

test('Präparat mit Packungsbeilage (Formicpro, MAQS): 10–29,5 °C in den ersten 3 Tagen', () => {
  const art = behandlungsArt({ mittel: 'Formicpro' });
  assert.equal(art.name, 'Formicpro');
  assert.equal(behandlungsArt({ mittel: 'MAQS' }).name, 'MAQS');
  const gut = behandlungsfenster(AUGUST_GUT, art, { heute: HEUTE });
  assert.equal(gut.ok, true);
  assert.equal(gut.text, 'Behandlungsfenster: gut – heute bis Mi 05.08. im Bereich 10–29,5\u00a0°C (Packungsbeilage Formicpro)');
  // Ab Sonntag: 30 °C am Montag → nicht beginnen, frühester Beginn nach der Hitze
  const tage = tageAus(beispiel([[24, 14], [30, 18], [27, 16], [25, 15], [24, 14], [23, 13]], '2026-08-02'));
  const f = behandlungsfenster(tage, art, { heute: '2026-08-02' });
  assert.equal(f.ok, false);
  assert.equal(f.tag, '2026-08-03');
  assert.match(f.text, /^Achtung: morgen 30 °C erwartet – Formicpro laut Packungsbeilage nur bei 10–29,5 °C in den ersten 3 Tagen; Beginn ab Di 04\.08\. möglich$/);
});

test('behandlungsArt: ohne Beilagen-Werte allgemeine Regel nach Anwendung', () => {
  assert.equal(behandlungsArt({ mittel: 'Ameisensäure 60 % ad us. vet.', anwendung: 'Verdunster' }), 'langzeit');
  assert.equal(behandlungsArt({ mittel: 'Ameisensäure 85 % ad us. vet.', anwendung: 'Schwammtuch' }), 'kurzzeit');
  assert.equal(behandlungsArt({ mittel: 'Formivar 60' }), 'langzeit');
  assert.equal(behandlungsArt(), 'langzeit');
});

test('frostbeginn findet den ersten Tag mit Tmin < 0', () => {
  const tage = tageAus(beispiel([[8, 2], [6, 0], [5, -1.5], [4, -3]], '2026-11-10'));
  assert.equal(frostbeginn(tage).datum, '2026-11-12');
  assert.equal(frostbeginn(tage).tmin, -1.5);
  assert.equal(frostbeginn(tageAus(beispiel([[8, 2], [6, 0]]))), null);
  assert.equal(frostbeginn([]), null);
});

test('Restentmilbung: Hinweis nur im November/Dezember, etwa 3 Wochen nach Frostbeginn', () => {
  // Frost nur vorhergesagt: vorsichtig formuliert
  const tage = tageAus(beispiel([[8, 2], [6, 0], [5, -1.5]], '2026-11-10'));
  assert.equal(restentmilbungHinweis(tage, '2026-11-10'),
    'Frost erwartet am Do 12.11. (-1,5 °C). Tritt er ein: Brutfreiheit etwa 3 Wochen danach – Restentmilbung ab ca. 03.12.');
  const oktober = tageAus(beispiel([[8, 2], [5, -1]], '2026-10-20'));
  assert.equal(restentmilbungHinweis(oktober, '2026-10-20'), null);
  assert.equal(restentmilbungHinweis(tageAus(beispiel([[8, 2]], '2026-11-10')), '2026-11-10'), null);
});

test('Restentmilbung: die erste Frostnacht bleibt der Startpunkt, auch an den Tagen danach', () => {
  // Vorhersage vom 10.11.: -2 °C am 10.11., -1 °C am 13.11.
  const vom10 = tageAus(beispiel([[5, -2], [6, 1], [7, 2], [4, -1], [5, 0]], '2026-11-10'));
  const erwartet = (tag) => `Erste Frostnacht ${tag} (-2 °C). Brutfreiheit etwa 3 Wochen nach Frostbeginn – Restentmilbung ab ca. 01.12.`;
  assert.equal(restentmilbungHinweis(vom10, '2026-11-10'), erwartet('heute'));
  // Am Tag danach, noch mit der gespeicherten Vorhersage: nicht die Frostnacht vom 13.11.
  assert.equal(restentmilbungHinweis(vom10, '2026-11-11'), erwartet('Di 10.11.'));
  // Neue Vorhersage ab 14.11. ohne den Frosttag: der gemerkte Frost gilt weiter
  const vom14 = tageAus(beispiel([[6, 1], [7, 2], [5, -3]], '2026-11-14'));
  const gemerkt = frostDerSaison(vom10, '2026-11-10');
  assert.deepEqual(gemerkt, { datum: '2026-11-10', tmin: -2 });
  assert.equal(restentmilbungHinweis(vom14, '2026-11-14', gemerkt), erwartet('Di 10.11.'));
  assert.equal(restentmilbungHinweis(vom14, '2026-12-20', gemerkt), erwartet('Di 10.11.'));
  // Ohne gemerkten Frost nur „erwartet“; ein gemerkter Frost aus dem Vorjahr zählt nicht
  assert.match(restentmilbungHinweis(vom14, '2026-11-14'), /^Frost erwartet am Mo 16\.11\./);
  assert.match(restentmilbungHinweis(vom14, '2027-11-14', gemerkt) || '', /^$/);
});

test('frostDerSaison: nur eingetretene Frostnächte ab 1. Oktober; frostMerken behält die früheste', async () => {
  const tage = tageAus(beispiel([[10, -1], [12, 3], [9, -2], [8, -4]], '2026-09-29'));
  assert.equal(frostDerSaison(tage, '2026-09-30'), null);
  assert.deepEqual(frostDerSaison(tage, '2026-10-01'), { datum: '2026-10-01', tmin: -2 });
  const stand = { id: 's9' };
  await frostMerken(stand, tage, '2026-10-02');
  assert.deepEqual(frostGemerkt(stand, '2026-11-20'), { datum: '2026-10-01', tmin: -2 });
  await frostMerken(stand, [{ datum: '2026-10-20', tmin: -3 }], '2026-10-20');
  assert.deepEqual(frostGemerkt(stand, '2026-11-20'), { datum: '2026-10-01', tmin: -2 });
  assert.equal(frostGemerkt(stand, '2027-11-20'), null);
});

test('veraltet: gespeicherte Vorhersage älter als 2 Tage', () => {
  assert.equal(veraltet({ zeit: Date.now() - WETTER_VERALTET - 1000 }), true);
  assert.equal(veraltet({ zeit: Date.now() - WETTER_MAX_ALTER }), false);
  assert.equal(veraltet(null), false);
});

test('standText: „Stand: heute 7:12“', () => {
  const jetzt = new Date(2026, 9, 13, 9, 30);
  assert.equal(standText(new Date(2026, 9, 13, 7, 12).getTime(), jetzt), 'Stand: heute 7:12');
  assert.equal(standText(new Date(2026, 9, 12, 18, 5).getTime(), jetzt), 'Stand: gestern 18:05');
  assert.equal(standText(new Date(2026, 9, 11, 7, 2).getTime(), jetzt), 'Stand: 11.10. 7:02');
});

test('wetterHolen: Schalter aus → keine Anfrage; an → laden, 3 h zwischenspeichern, offline aus dem Speicher', async () => {
  const anfragen = [];
  const antwort = beispiel([[18, 9], [16, 7]]);
  globalThis.fetch = async (url) => { anfragen.push(String(url)); return { ok: true, json: async () => antwort }; };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true, writable: true });
  const stand = { id: 's1', name: 'Hausgarten', lage: '51.96012, 7.62571' };

  assert.equal(await wetterHolen(stand), null);
  assert.equal(anfragen.length, 0);

  await db.metaSchreiben('geraet', { wetter: true });
  assert.equal(await wetterHolen({ id: 's2', name: 'ohne', lage: '' }), null);
  assert.equal(anfragen.length, 0);

  const erst = await wetterHolen(stand);
  assert.equal(anfragen.length, 1);
  assert.match(anfragen[0], /latitude=51\.96&longitude=7\.63/);
  assert.equal(erst.tage.length, 2);
  assert.deepEqual(wetterGespeichert(stand), erst);

  // Jünger als 3 Stunden: aus dem Speicher
  assert.equal(await wetterHolen(stand), erst);
  assert.equal(anfragen.length, 1);

  // Älter als 3 Stunden, aber offline: der gespeicherte Stand
  await db.metaSchreiben('wetter:s1', { ...erst, zeit: Date.now() - WETTER_MAX_ALTER - 1 });
  globalThis.navigator.onLine = false;
  assert.equal((await wetterHolen(stand)).zeit < Date.now() - WETTER_MAX_ALTER, true);
  assert.equal(anfragen.length, 1);

  // Wieder online: neu laden
  globalThis.navigator.onLine = true;
  const neu = await wetterHolen(stand);
  assert.equal(anfragen.length, 2);
  assert.ok(Date.now() - neu.zeit < 1000);

  // Andere Koordinaten am Stand: der alte Speicher gilt nicht mehr
  assert.equal(wetterGespeichert({ ...stand, lage: '52.5, 13.4' }), null);

  // Mit past_days: eine Frostnacht von gestern wird ab Oktober für den Stand gemerkt
  const { isoDatum, addTage } = await import('../imker-app/js/logik.js');
  const heute = isoDatum();
  const mitFrost = beispiel([[6, 2], [5, -1], [7, 3]], addTage(heute, -2));
  globalThis.fetch = async () => ({ ok: true, json: async () => mitFrost });
  const s4 = { id: 's4', name: 'Feld', lage: '51.9, 7.6' };
  await wetterHolen(s4);
  const gestern = addTage(heute, -1);
  assert.deepEqual(frostGemerkt(s4), gestern >= `${heute.slice(0, 4)}-10-01` ? { datum: gestern, tmin: -1 } : null);
  await db.metaSchreiben('geraet', { wetter: false });
});
