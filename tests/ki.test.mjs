// KI-Deutung in der App (js/ki.js): Anfrage, Prüfung der Antwort, Umwandlung in Karten, Vergleich mit den Regeln
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const warn = console.warn;
console.warn = () => {};
const db = await import('../imker-app/js/db.js');
await db.initDb();
console.warn = warn;
const sync = await import('../imker-app/js/sync.js');
const ki = await import('../imker-app/js/ki.js');
const { nachrichtDeuten } = await import('../imker-app/js/nachricht.js');
const { nurImFormular } = await import('../imker-app/js/sprachbefehle.js');
const { chargeFehlt } = await import('../imker-app/js/logik.js');

const schema = JSON.parse(readFileSync(new URL('../imker-app/ki-schema.json', import.meta.url), 'utf8'));
const heute = '2026-11-01';
const voelker = [1, 2, 3, 4, 5].map((n) => ({ id: `v${n}`, nummer: String(n), name: n === 4 ? 'Lotte' : '', status: n === 5 ? 'aufgeloest' : 'aktiv', standId: 's1' }));
const staende = [{ id: 's1', name: 'Hausgarten' }];
const opt = { voelker, staende, heute, volkId: null };
const antwort = (eintraege, unklar = []) => ({ ok: true, modell: 'Test-Modell', dauerMs: 1200, eintraege, unklar });
const kiErgebnis = (eintraege, unklar = [], o = opt, text = '') => ki.kiZuErgebnis(ki.kiAntwortPruefen(antwort(eintraege, unklar), schema, { ...o, text }), { ...o, text, schema });
const karten = (r) => r.abschnitte.flatMap((a) => a.eintraege.map((e) => ({ ids: a.volkIds, ...e })));

test('Anfrage: Völker mit Nummer, Name, aktiv und Stand; Kontextvolk nur, wenn bekannt', () => {
  const a = ki.kiAnfrage('  Volk 1 wiegt 32 Kilo ', { ...opt, volkId: 'v2' });
  assert.equal(a.text, 'Volk 1 wiegt 32 Kilo');
  assert.equal(a.heute, heute);
  assert.equal(a.kontextVolk, 'v2');
  assert.deepEqual(a.voelker[0], { id: 'v2', nummer: '2', name: null, aktiv: true, stand: 's1' });
  assert.deepEqual(a.voelker.find((v) => v.id === 'v5'), { id: 'v5', nummer: '5', name: null, aktiv: false, stand: 's1' });
  assert.equal(a.voelker.find((v) => v.id === 'v4').name, 'Lotte');
  assert.deepEqual(a.staende, [{ id: 's1', name: 'Hausgarten' }]);
  assert.equal(ki.kiAnfrage('x', { ...opt, volkId: 'fremd' }).kontextVolk, null);
  // Grenzen des Servers: 4000 Zeichen, 500 Völker (aktive zuerst), 100 Stände
  const viele = Array.from({ length: 600 }, (_, i) => ({ id: `x${i}`, nummer: String(i), status: i < 100 ? 'verkauft' : 'aktiv' }));
  const b = ki.kiAnfrage('y'.repeat(5000), { voelker: viele, staende: Array.from({ length: 150 }, (_, i) => ({ id: `s${i}`, name: `S${i}` })), heute });
  assert.equal(b.text.length, 4000);
  assert.equal(b.voelker.length, 500);
  assert.ok(b.voelker.every((v) => v.aktiv));
  assert.equal(b.staende.length, 100);
});

test('Antwort prüfen: erfundene Felder, Werte außerhalb des Schemas und Felder ohne KI fallen weg', () => {
  const g = ki.kiAntwortPruefen(antwort([
    { volkIds: ['v1'], typ: 'durchsicht', datum: null, beleg: 'Volk 1',
      felder: { koeniginGesehen: true, futter: 'sehr viel', besetzteWaben: 8.5, sanftmut: 3, krankheit: ['kalkbrut', 'erfunden'], farbe: 'blau' } },
    { volkIds: ['v2'], typ: 'behandlung', datum: '2026-10-31', beleg: 'Volk 2',
      felder: { mittel: 'Oxuvar 5,7 %', menge: 30, einheit: 'ml', wartezeit: 0, anwender: 'KI', charge: '  ' } },
    { volkIds: ['v1'], typ: 'gewicht', datum: null, beleg: 'Volk 1 wiegt 300 Kilo', felder: { kg: 300 } },
  ]), schema, { ...opt, text: 'Volk 2 Oxuvar 30 ml' });
  assert.equal(g.modell, 'Test-Modell');
  assert.deepEqual(g.eintraege[0].felder, { koeniginGesehen: true, sanftmut: 3, krankheit: ['kalkbrut'] });
  assert.deepEqual(g.eintraege[1].felder, { mittel: 'Oxuvar 5,7 %', menge: 30, einheit: 'ml' });
  assert.equal(g.eintraege[1].datum, '2026-10-31');
  // Gewicht ohne gültigen Wert bleibt als Karte (die App fragt nach dem Gewicht)
  assert.deepEqual(g.eintraege[2].felder, {});
});

test('Antwort prüfen: unbekanntes Volk, unbekannte Art, Volk fehlt → mit Beleg nach unklar', () => {
  const g = ki.kiAntwortPruefen(antwort([
    { volkIds: ['v9'], typ: 'gewicht', datum: null, felder: { kg: 30 }, beleg: 'Volk 9 wiegt 30 Kilo' },
    { volkIds: ['v1'], typ: 'schwarm', datum: null, felder: {}, beleg: 'Volk 1 ist geschwärmt' },
    { volkIds: [], typ: 'durchsicht', datum: null, felder: { futter: 'knapp' }, beleg: 'Futter knapp' },
    { volkIds: ['v1'], typ: 'gewicht', datum: '1.11.', felder: { kg: 30 }, beleg: 'gestern 30 Kilo' },
    { volkIds: ['v1'], typ: 'notiz', datum: null, felder: {}, beleg: 'leer' },
    { volkIds: [], typ: 'aufgabe', datum: null, felder: { titel: 'Futter kaufen', faellig: '2026-11-03' }, beleg: 'Futter kaufen' },
  ], ['Volk 9 wiegt 30 Kilo', 42]), schema, opt);
  assert.deepEqual(g.eintraege.map((e) => e.typ), ['aufgabe']);
  assert.deepEqual(g.unklar, ['Volk 9 wiegt 30 Kilo', 'Volk 1 ist geschwärmt', 'Futter knapp', 'gestern 30 Kilo', 'leer']);
  assert.throws(() => ki.kiAntwortPruefen({ ok: false, fehler: 'ki-zeit' }, schema, opt), (e) => e.code === 'ki-ungueltig');
  assert.throws(() => ki.kiAntwortPruefen({ ok: true, eintraege: 'x' }, schema, opt), (e) => e.code === 'ki-ungueltig');
});

test('Umwandlung: dieselbe Struktur wie nachrichtDeuten, Beschriftung wie bei den Regeln', () => {
  const r = kiErgebnis([
    { volkIds: ['v1'], typ: 'gewicht', datum: null, felder: { kg: 32.5 }, beleg: 'Volk 1 wiegt 32,5 Kilo' },
    { volkIds: ['v1'], typ: 'durchsicht', datum: null, felder: { koeniginGesehen: true, futter: 'knapp', weiselzellen: 'verdeckelt', massnahmen: ['honigraum_auf'] }, beleg: 'Königin gesehen' },
    { volkIds: ['v1'], typ: 'durchsicht', datum: null, felder: { platz: 'eng' }, beleg: 'braucht Platz' },
    { volkIds: ['v2'], typ: 'varroa', datum: null, felder: { methode: 'gemuell', milben: 12, tage: 3 }, beleg: 'Volk 2 zwölf Milben' },
    { volkIds: [], typ: 'aufgabe', datum: null, felder: { titel: 'Zucker kaufen', faellig: '2026-11-03' }, beleg: 'Zucker kaufen' },
  ], [], opt, 'Volk 1 wiegt 32,5 Kilo, Königin gesehen, braucht Platz. Volk 2 zwölf Milben. Zucker kaufen');
  assert.equal(r.aktion, 'mehrere');
  assert.equal(r.deutung, 'ki');
  assert.equal(r.datum, heute);
  const [a1, a2, a3] = r.abschnitte;
  assert.deepEqual(a1.volkIds, ['v1']);
  assert.deepEqual(a1.unbekannteVoelker, []);
  assert.equal(a1.text, 'Volk 1 wiegt 32,5 Kilo. Königin gesehen. braucht Platz');
  assert.deepEqual(a1.eintraege.map((e) => e.typ), ['gewicht', 'durchsicht']);
  assert.deepEqual(a1.eintraege[0].erkannt, ['32,5 kg']);
  // Zwei Durchsichten desselben Volks: eine Karte
  assert.deepEqual(a1.eintraege[1].erkannt, ['Königin gesehen', 'Futter knapp', 'Weiselzellen verdeckelt', 'Honigraum aufgesetzt', 'braucht Platz']);
  assert.deepEqual(a2.eintraege[0].erkannt, ['Gemülldiagnose', '12 Milben', '3 Tage']);
  assert.equal(a3.allgemein, true);
  assert.deepEqual(a3.eintraege[0].aufgabe, { titel: 'Zucker kaufen', faellig: '2026-11-03' });
  // Wie nachrichtDeuten: die Labels der Regeln für denselben Satz
  const regeln = nachrichtDeuten('Volk 2 Varroa 12 Milben in 3 Tagen', opt);
  assert.deepEqual(regeln.erkannt, a2.eintraege[0].erkannt);
});

test('Umwandlung: Messwert für mehrere Völker nie still kopiert (wie bei den Regeln)', () => {
  const r = kiErgebnis([{ volkIds: ['v1', 'v2'], typ: 'gewicht', datum: null, felder: { kg: 30 }, beleg: 'Volk 1 und 2 wiegen 30 Kilo' }], [], opt, 'Volk 1 und 2 wiegen 30 Kilo');
  assert.equal(r.abschnitte.length, 2);
  for (const a of r.abschnitte) {
    assert.equal(a.volkIds.length, 1);
    assert.deepEqual(a.eintraege[0].felder, {});
    assert.match(a.eintraege[0].hinweis, /Wert für Volk \d fehlt \(gesagt: 30 kg/);
  }
  // „je 30 Kilo“ gilt für jedes Volk
  const je = kiErgebnis([{ volkIds: ['v1', 'v2'], typ: 'gewicht', datum: null, felder: { kg: 30 }, beleg: 'Volk 1 und 2 wiegen je 30 Kilo' }], [], opt, 'Volk 1 und 2 wiegen je 30 Kilo');
  assert.equal(je.abschnitte.length, 1);
  assert.equal(je.abschnitte[0].eintraege[0].felder.kg, 30);
});

test('Unklares: beim Kontextvolk als Notiz, sonst eine Notiz, die nach dem Volk fragt', () => {
  const mit = kiErgebnis([{ volkIds: ['v3'], typ: 'durchsicht', datum: null, felder: { koeniginGesehen: true }, beleg: 'Königin gesehen' }],
    ['Deckel klemmt'], { ...opt, volkId: 'v3' }, 'Königin gesehen, Deckel klemmt');
  assert.equal(mit.abschnitte.length, 1);
  assert.equal(mit.abschnitte[0].eintraege[0].felder.notiz, 'Deckel klemmt');
  const nurUnklar = kiErgebnis([], ['Deckel klemmt'], { ...opt, volkId: 'v3' }, 'Deckel klemmt');
  assert.deepEqual(nurUnklar.abschnitte[0].volkIds, ['v3']);
  assert.deepEqual(nurUnklar.abschnitte[0].eintraege[0].felder, { text: 'Deckel klemmt' });
  const ohne = kiErgebnis([], ['Volk 9 wiegt 30 Kilo'], opt, 'Volk 9 wiegt 30 Kilo');
  assert.deepEqual(ohne.abschnitte[0].volkIds, []);
  assert.deepEqual(ohne.abschnitte[0].unbekannteVoelker, ['9']);
  assert.deepEqual(ohne.abschnitte[0].eintraege[0].felder, { text: 'Volk 9 wiegt 30 Kilo' });
});

test('Vergleich: gleich → KI bestätigt, Freitext und Standardwerte zählen nicht', () => {
  const regeln = nachrichtDeuten('Volk 1 Varroa 12 Milben in 3 Tagen, Windel war dreckig', opt);
  const r = kiErgebnis([{ volkIds: ['v1'], typ: 'varroa', datum: null, felder: { milben: 12, tage: 3, notiz: 'Windel verschmutzt' }, beleg: 'Volk 1' }]);
  const v = ki.kiVergleichen(regeln, r, schema);
  assert.equal(v.unterschiede.length, 0);
  assert.equal(v.gleich, 1);
  const behandlung = nachrichtDeuten('Volk 2 mit Oxuvar geträufelt, 30 Milliliter', opt);
  const kb = kiErgebnis([{ volkIds: ['v2'], typ: 'behandlung', datum: null, felder: { mittel: 'Oxuvar 5,7 %', anwendung: 'Träufeln', menge: 30 }, beleg: 'Volk 2' }], [], opt,
    'Volk 2 mit Oxuvar geträufelt, 30 Milliliter');
  assert.equal(ki.kiVergleichen(behandlung, kb, schema).unterschiede.length, 0);
});

test('Vergleich: anders, nur KI („Volk 4“ übersehen), nur Regeln, unklar', () => {
  const text = 'Volk 3 Königin gesehen, bei der Vier Futter knapp. Volk 1 wiegt 32 Kilo';
  const regeln = nachrichtDeuten(text, opt);
  const r = kiErgebnis([
    { volkIds: ['v3'], typ: 'durchsicht', datum: null, felder: { koeniginGesehen: true }, beleg: 'Volk 3 Königin gesehen' },
    { volkIds: ['v4'], typ: 'durchsicht', datum: null, felder: { futter: 'knapp' }, beleg: 'bei der Vier Futter knapp' },
  ], ['Volk 9 hat gestochen'], opt, text);
  const v = ki.kiVergleichen(regeln, r, schema);
  const je = (id, typ) => v.je.get(`${id}|${typ}`);
  assert.equal(je('v3', 'durchsicht').art, 'anders');
  assert.equal(je('v3', 'durchsicht').text, 'Regeln hatten zusätzlich: Futter knapp');
  assert.equal(je('v4', 'durchsicht').art, 'nurKi');
  assert.equal(je('v1', 'gewicht').art, 'nurRegeln');
  assert.equal(je('?', 'notiz').art, 'nurKi');
  assert.equal(v.unterschiede.length, 4);
  assert.equal(v.kiMehr, true);
  // Ansicht „KI“: markierte Karten, nur von den Regeln Erkanntes als eigene Karte ohne Haken dabei
  const an = ki.kiAnsicht(regeln, r, v);
  const k = karten(an);
  assert.equal(k.find((x) => x.ids[0] === 'v3').kiStand, 'anders');
  assert.match(k.find((x) => x.ids[0] === 'v3').kiHinweis, /Regeln hatten zusätzlich: Futter knapp/);
  assert.equal(k.find((x) => x.ids[0] === 'v4').kiStand, 'neu');
  const nurRegeln = k.find((x) => x.ids[0] === 'v1');
  assert.equal(nurRegeln.kiStand, 'nurRegeln');
  assert.equal(nurRegeln.deutung, 'regeln');
  assert.equal(nurRegeln.felder.kg, 32);
  assert.ok(k.filter((x) => x.kiStand !== 'nurRegeln').every((x) => x.deutung === 'ki'));
  const offen = an.abschnitte.find((a) => !a.volkIds.length);
  assert.deepEqual(offen.unbekannteVoelker, ['9']);
  // Fand die KI nur weniger, bleibt die Ansicht der Regeln vorn
  const weniger = ki.kiVergleichen(regeln, kiErgebnis([
    { volkIds: ['v3'], typ: 'durchsicht', datum: null, felder: { koeniginGesehen: true, futter: 'knapp' }, beleg: 'Volk 3' }]), schema);
  assert.deepEqual(weniger.unterschiede.map((x) => x.art), ['nurRegeln']);
  assert.equal(weniger.kiMehr, false);
});

test('Vergleich mit Erinnerung, Einzelergebnis und Unverstandenem der Regeln', () => {
  const erinnerung = nachrichtDeuten('Erinnere mich morgen ans Füttern', opt);
  assert.equal(erinnerung.aktion, 'aufgabe');
  const r = kiErgebnis([{ volkIds: [], typ: 'aufgabe', datum: null, felder: { titel: 'Füttern', faellig: '2026-11-02' }, beleg: 'morgen ans Füttern' }]);
  assert.equal(ki.kiVergleichen(erinnerung, r, schema).unterschiede.length, 0);
  const spaeter = kiErgebnis([{ volkIds: [], typ: 'aufgabe', datum: null, felder: { titel: 'Füttern', faellig: '2026-11-05' }, beleg: 'Füttern' }]);
  assert.equal(ki.kiVergleichen(erinnerung, spaeter, schema).unterschiede[0].art, 'anders');
  const nichts = ki.kiVergleichen({ aktion: 'unbekannt' }, r, schema);
  assert.deepEqual(nichts.unterschiede.map((x) => x.art), ['nurKi']);
});

test('Faulbrut-Verdacht der KI geht nur über das Formular; der der Regeln geht in der KI-Ansicht nie verloren', () => {
  const r = kiErgebnis([{ volkIds: ['v3'], typ: 'durchsicht', datum: null, felder: { krankheit: ['faulbrut_verdacht'] }, beleg: 'Volk 3 fadenziehend' }]);
  const k = r.abschnitte[0].eintraege[0];
  assert.deepEqual(k.erkannt, ['Faulbrut-Verdacht']);
  assert.match(nurImFormular(k), /anzeigepflichtig/);
  const regeln = nachrichtDeuten('Volk 3 fadenziehend, riecht faul', opt);
  const ohne = kiErgebnis([{ volkIds: ['v3'], typ: 'durchsicht', datum: null, felder: { koeniginGesehen: true }, beleg: 'Volk 3' }]);
  const an = ki.kiAnsicht(regeln, ohne, ki.kiVergleichen(regeln, ohne, schema));
  const karte = karten(an).find((x) => x.typ === 'durchsicht');
  assert.ok(karte.felder.krankheit.includes('faulbrut_verdacht'));
  assert.equal(karte.kiStand, 'anders');
  assert.match(karte.kiHinweis, /Faulbrut-Verdacht/);
  assert.match(nurImFormular(karte), /anzeigepflichtig/);
});

test('Behandlung der KI: Präparat wird nie erfunden, fehlende Charge bleibt eine Nachfrage', () => {
  const r = kiErgebnis([{ volkIds: ['v2'], typ: 'behandlung', datum: null, felder: { wirkstoff: 'Oxalsäure', anwendung: 'Träufeln' }, beleg: 'Volk 2 Oxalsäure geträufelt' }]);
  const k = r.abschnitte[0].eintraege[0];
  assert.equal(k.felder.mittel, undefined);
  assert.equal(chargeFehlt({ typ: k.typ, ...k.felder }), true);
  const mit = kiErgebnis([{ volkIds: ['v2'], typ: 'behandlung', datum: null, felder: { mittel: 'Oxybee', charge: 'AB12' }, beleg: 'Volk 2 Oxybee Charge AB12' }], [], opt,
    'Volk 2 Oxybee Charge AB12');
  assert.equal(chargeFehlt({ typ: 'behandlung', ...mit.abschnitte[0].eintraege[0].felder }), false);
  assert.deepEqual(mit.abschnitte[0].eintraege[0].erkannt, ['Oxybee', 'Charge AB12']);
});

test('Inaktives Volk bleibt erkennbar (die Karte fragt nach), Einstellung und Status', () => {
  const r = kiErgebnis([{ volkIds: ['v5'], typ: 'gewicht', datum: null, felder: { kg: 30 }, beleg: 'Volk 5' }]);
  assert.deepEqual(r.abschnitte[0].volkIds, ['v5']);
  assert.equal(ki.kiAn({}, { verfuegbar: true }), true);
  assert.equal(ki.kiAn({}, { verfuegbar: false }), false);
  assert.equal(ki.kiAn({ ki: false }, { verfuegbar: true }), false);
  assert.equal(ki.kiAn({ ki: true }, { verfuegbar: false }), true);
  assert.equal(ki.kiStatusText({ erreichbar: true, verfuegbar: true, modell: 'Qwen' }, true), 'bereit (Qwen)');
  assert.equal(ki.kiStatusText({ erreichbar: true, verfuegbar: false }, true), 'nicht eingerichtet');
  assert.equal(ki.kiStatusText({ erreichbar: false, verfuegbar: false }, true), 'nicht erreichbar');
});

test('Status: /api/status meldet die KI, ohne Antwort gilt sie als nicht erreichbar', async () => {
  await sync.syncEinstellungenSpeichern({ url: 'https://pi.example', token: 't'.repeat(24) });
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, angemeldet: true, ki: { verfuegbar: true, modell: 'Qwen2.5' } }) });
  await sync.piStatus();
  assert.deepEqual({ ...sync.kiStatus(), zeit: 0 }, { erreichbar: true, verfuegbar: true, modell: 'Qwen2.5', hintergrund: false, offen: 0, zeit: 0 });
  // Deutet der Server im Hintergrund, bleibt das gemerkt – auch wenn er am Stand nicht erreichbar ist
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, angemeldet: true, ki: { verfuegbar: true, modell: 'Qwen3.5', hintergrund: true, offen: 2 } }) });
  await sync.piStatus();
  assert.equal(sync.kiStatus().hintergrund, true);
  assert.equal(sync.kiStatus().offen, 2);
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  await sync.piStatus();
  assert.equal(sync.kiStatus().erreichbar, false);
  assert.equal(sync.kiStatus().hintergrund, true);
});

test('Anfrage an den Server: Schlüssel, keine Weiterleitung, Fehlercodes, Zeitlimit', async () => {
  await sync.syncEinstellungenSpeichern({ url: 'https://pi.example', token: 't'.repeat(24) });
  const anfragen = [];
  globalThis.fetch = async (url, o) => { anfragen.push({ url, o }); return { ok: true, status: 200, json: async () => antwort([]) }; };
  const d = await ki.kiDeuten(ki.kiAnfrage('Volk 1', opt));
  assert.equal(d.ok, true);
  assert.equal(anfragen[0].url, 'https://pi.example/api/deuten');
  assert.equal(anfragen[0].o.method, 'POST');
  assert.equal(anfragen[0].o.redirect, 'error');
  assert.equal(anfragen[0].o.headers.Authorization, `Bearer ${'t'.repeat(24)}`);
  assert.equal(JSON.parse(anfragen[0].o.body).text, 'Volk 1');
  globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({ ok: false, fehler: 'ki-beschaeftigt', meldung: '…' }) });
  await assert.rejects(ki.kiDeuten({}), (e) => e.code === 'ki-beschaeftigt');
  globalThis.fetch = async () => ({ ok: false, status: 504, json: async () => { throw new SyntaxError('x'); } });
  await assert.rejects(ki.kiDeuten({}), (e) => e.code === 'ki-zeit');
  globalThis.fetch = (url, o) => new Promise((_, nein) => o.signal.addEventListener('abort', () => nein(new DOMException('ab', 'AbortError'))));
  await assert.rejects(ki.kiDeuten({}, { ms: 20 }), (e) => e.code === 'ki-zeit');
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(ki.kiDeuten({}), (e) => e.code === 'ki-nicht-erreichbar');
});

test('Speichern vor der Antwort: Anfrage wird abgebrochen, die Antwort zählt nicht', async () => {
  const regeln = nachrichtDeuten('Volk 1 wiegt 32 Kilo', opt);
  let signal = null;
  let antworten;
  const abrufen = (anfrage, o) => { signal = o.signal; assert.equal(o.ms, ki.KI_ZEITLIMIT); return new Promise((ja) => { antworten = ja; }); };
  const lauf = ki.kiStarten('Volk 1 wiegt 32 Kilo', opt, { regeln, schema, abrufen });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(lauf.laeuft, true);
  lauf.abbrechen();
  assert.equal(signal.aborted, true);
  assert.equal(lauf.laeuft, false);
  antworten(antwort([{ volkIds: ['v1'], typ: 'gewicht', datum: null, felder: { kg: 30 }, beleg: 'Volk 1' }]));
  assert.equal(await lauf.ergebnis, null);
  // Ohne Abbruch: Vergleich und Ansicht kommen zusammen
  const fertig = ki.kiStarten('Volk 1 wiegt 32 Kilo', opt, { regeln, schema, abrufen: async () => antwort([{ volkIds: ['v1'], typ: 'gewicht', datum: null, felder: { kg: 30 }, beleg: 'Volk 1 wiegt 32 Kilo' }]) });
  const x = await fertig.ergebnis;
  assert.equal(x.vergleich.unterschiede[0].art, 'anders');
  assert.equal(x.vergleich.unterschiede[0].text, 'KI 30 kg statt 32 kg');
  assert.equal(x.modell, 'Test-Modell');
  // Fehler des Servers kommen als Code an
  const fehl = ki.kiStarten('x', opt, { regeln, schema, abrufen: async () => { throw new ki.KiFehler('ki-beschaeftigt'); } });
  await assert.rejects(fehl.ergebnis, (e) => e.code === 'ki-beschaeftigt');
});

test('Eintrag mit deutung: nur ki oder regeln', () => {
  const e = { id: 'e1', typ: 'gewicht', datum: heute, kg: 30, volkId: 'v1', geaendert: Date.now() };
  assert.equal(db.datensatzPruefen('eintraege', { ...e, deutung: 'ki' }), null);
  assert.equal(db.datensatzPruefen('eintraege', { ...e, deutung: 'regeln' }), null);
  assert.match(db.datensatzPruefen('eintraege', { ...e, deutung: 'raten' }), /deutung/);
  assert.match(db.datensatzPruefen('eintraege', { ...e, deutung: 1 }), /deutung/);
});

// ---------- Prüfung (Review: Faulbrut, Präparat, Datum, Ansicht) ----------

const ansichtVon = (text, eintraege, unklar = []) => {
  const regeln = nachrichtDeuten(text, opt);
  const k = kiErgebnis(eintraege, unklar, opt, text);
  const v = ki.kiVergleichen(regeln, k, schema);
  return { regeln, k, v, a: ki.kiAnsicht(regeln, k, v) };
};
const kartenVon = (a) => a.abschnitte.flatMap((s) => s.eintraege.map((e) => ({ ids: s.volkIds, ...e })));

test('Faulbrut-Hinweis im Freitext der KI: Durchsicht mit Faulbrut-Verdacht, nur über das Formular', () => {
  for (const [text, e] of [
    ['Volk 1 Streichholzprobe positiv', { typ: 'notiz', felder: { text: 'Streichholzprobe positiv' } }],
    ['Volk 1 Brut ist fadenziehend', { typ: 'notiz', felder: { text: 'Brut ist fadenziehend' } }],
    ['Volk 1 AFB', { typ: 'notiz', felder: { text: 'AFB' } }],
    ['Volk 1 Brut riecht komisch, Königin gesehen', { typ: 'durchsicht', felder: { koeniginGesehen: true, notiz: 'Verdacht auf Faulbrut' } }],
    ['Volk 1 Königin gesehen', { typ: 'durchsicht', felder: { koeniginGesehen: true }, beleg: 'Volk 1 EFB-Verdacht' }],
  ]) {
    const { a } = ansichtVon(text, [{ volkIds: ['v1'], datum: null, beleg: text, ...e }]);
    const ks = kartenVon(a);
    assert.ok(ks.every((k) => k.typ !== 'notiz'), text);
    const d = ks.find((k) => k.typ === 'durchsicht' && k.deutung === 'ki');
    assert.ok(d && d.felder.krankheit.includes('faulbrut_verdacht'), text);
    assert.match(nurImFormular(d), /anzeigepflichtig/);
  }
  // Erinnerung „wegen Faulbrut“: Erinnerung bleibt, dazu die Durchsicht fürs Formular (wie bei den Regeln)
  const { a } = ansichtVon('Volk 2 erinnere mich morgen wegen Faulbrut beim Amt anzurufen',
    [{ volkIds: ['v2'], typ: 'aufgabe', datum: null, beleg: 'Volk 2', felder: { titel: 'Wegen Faulbrut beim Amt anrufen', faellig: '2026-11-02' } }]);
  assert.deepEqual(kartenVon(a).map((k) => k.typ).sort(), ['aufgabe', 'durchsicht']);
  // Verneint: kein Verdacht
  const ohne = kiErgebnis([{ volkIds: ['v1'], typ: 'notiz', datum: null, beleg: 'Volk 1', felder: { text: 'Streichholzprobe negativ, keine Faulbrut' } }], [], opt, 'Volk 1 Streichholzprobe negativ, keine Faulbrut');
  assert.deepEqual(karten(ohne).map((k) => k.typ), ['notiz']);
});

test('Faulbrut der Regeln: keine vorgewählte Notiz der KI für dieses Volk', () => {
  const text = 'Volk 1 Streichholzprobe positiv';
  const regeln = nachrichtDeuten(text, opt);
  // KI erkennt nur eine harmlose Notiz (ohne Faulbrut-Wort)
  const k = kiErgebnis([{ volkIds: ['v1'], typ: 'notiz', datum: null, beleg: 'Volk 1', felder: { text: 'Probe gemacht' } }], [], opt, text);
  const a = ki.kiAnsicht(regeln, k, ki.kiVergleichen(regeln, k, schema));
  const notiz = kartenVon(a).find((x) => x.typ === 'notiz');
  assert.equal(notiz.ohneHaken, true);
  assert.equal(notiz.kiStand, 'anders');
  const fb = kartenVon(a).find((x) => x.typ === 'durchsicht');
  assert.ok(nurImFormular(fb));
});

test('Behandlung „biotechnisch“ nur mit Verfahren und ohne Arzneimittel-Angaben', () => {
  const pr = (felder, text = 'Volk 1 Oxalsäure geträufelt 30 ml Drohnenbrut') => ki.kiAntwortPruefen(antwort([{ volkIds: ['v1'], typ: 'behandlung', datum: null, beleg: 'Volk 1', felder }]), schema, { ...opt, text }).eintraege[0].felder;
  assert.equal(pr({ art: 'biotechnisch', wirkstoff: 'Oxalsäure', anwendung: 'Träufeln', menge: 30, einheit: 'ml' }).art, 'arzneimittel');
  assert.equal(pr({ art: 'biotechnisch' }).art, 'arzneimittel');
  assert.equal(pr({ art: 'biotechnisch', verfahren: 'drohnenbrut', charge: 'X1' }).art, 'arzneimittel');
  assert.equal(pr({ art: 'biotechnisch', verfahren: 'drohnenbrut' }).art, 'biotechnisch');
});

test('Präparat und Charge der KI nur, wenn sie im Diktat vorkommen; abweichende Behandlung nicht vorgewählt', () => {
  const text = 'Volk 1 mit Oxalsäure geträufelt 30 ml';
  const { a } = ansichtVon(text, [{ volkIds: ['v1'], typ: 'behandlung', datum: null, beleg: text,
    felder: { art: 'arzneimittel', mittel: 'Apivar', charge: '4711', wirkstoff: 'Oxalsäure', anwendung: 'Träufeln', menge: 30, einheit: 'ml' } }]);
  const b = kartenVon(a).find((x) => x.typ === 'behandlung');
  assert.equal(b.felder.mittel, undefined);
  assert.equal(b.felder.charge, undefined);
  assert.equal(chargeFehlt({ typ: 'behandlung', ...b.felder }), true);
  // Im Diktat genannt: bleibt
  const g = ki.kiAntwortPruefen(antwort([{ volkIds: ['v1'], typ: 'behandlung', datum: null, beleg: 'Volk 1', felder: { mittel: 'Oxuvar 5,7 %', charge: 'AB12' } }]), schema,
    { ...opt, text: 'Volk 1 Oxuvar geträufelt, Charge AB12' });
  assert.deepEqual(g.eintraege[0].felder, { mittel: 'Oxuvar 5,7 %', charge: 'AB12' });
  // Anders als die Regeln → ohne Haken
  const t2 = 'Volk 2 mit Oxuvar geträufelt, 30 Milliliter';
  const x = ansichtVon(t2, [{ volkIds: ['v2'], typ: 'behandlung', datum: null, beleg: t2, felder: { mittel: 'Oxuvar 5,7 %', anwendung: 'Träufeln', menge: 40 } }]);
  const kb = kartenVon(x.a).find((k) => k.typ === 'behandlung');
  assert.equal(kb.kiStand, 'anders');
  assert.equal(kb.ohneHaken, true);
});

test('Datum: Regeln und KI werden verglichen, nur von den Regeln Erkanntes behält sein Datum', () => {
  const t = 'Gestern Volk 1 wiegt 32 Kilo';
  const { v } = ansichtVon(t, [{ volkIds: ['v1'], typ: 'gewicht', datum: null, beleg: t, felder: { kg: 32 } }]);
  assert.equal(v.unterschiede.length, 1);
  assert.equal(v.unterschiede[0].text, 'Datum: KI 01.11.2026 statt 31.10.2026');
  const t2 = 'Gestern Volk 1 wiegt 32 Kilo, Volk 2 Königin gesehen';
  const { a } = ansichtVon(t2, [{ volkIds: ['v1'], typ: 'gewicht', datum: null, beleg: 'Volk 1 wiegt 32 Kilo', felder: { kg: 30 } }]);
  const nurR = kartenVon(a).find((k) => k.kiStand === 'nurRegeln');
  assert.equal(nurR.datum, '2026-10-31');
  const gewicht = ki.kiVergleichen(nachrichtDeuten(t2, opt), kiErgebnis([{ volkIds: ['v1'], typ: 'gewicht', datum: null, beleg: 'x', felder: { kg: 30 } }], [], opt, t2), schema)
    .unterschiede.find((x) => x.typ === 'gewicht');
  assert.equal(gewicht.text, 'KI 30 kg statt 32 kg; Datum: KI 01.11.2026 statt 31.10.2026');
  // Gleiches Datum: bestätigt
  assert.equal(ansichtVon(t, [{ volkIds: ['v1'], typ: 'gewicht', datum: '2026-10-31', beleg: t, felder: { kg: 32 } }]).v.unterschiede.length, 0);
});

test('Antwort prüfen so streng wie der Server: Kalenderdaten, Zeitraum, Steuerzeichen, nur bekannte Völker', () => {
  const vs = [...voelker, { id: 'v9', nummer: '9', status: 'aktiv', geloescht: true }];
  const g = ki.kiAntwortPruefen(antwort([
    { volkIds: ['v1'], typ: 'gewicht', datum: '2026-99-99', beleg: 'A', felder: { kg: 30 } },
    { volkIds: ['v1'], typ: 'gewicht', datum: '2026-02-30', beleg: 'B', felder: { kg: 30 } },
    { volkIds: ['v1'], typ: 'gewicht', datum: '2025-01-01', beleg: 'C', felder: { kg: 30 } },
    { volkIds: ['v1'], typ: 'gewicht', datum: '2026-11-03', beleg: 'D', felder: { kg: 30 } },
    { volkIds: ['v9'], typ: 'gewicht', datum: null, beleg: 'E', felder: { kg: 30 } },
    { volkIds: [], typ: 'aufgabe', datum: null, beleg: 'F', felder: { titel: 'T\u0007itel\u0000 x', faellig: '1999-02-31' } },
    { volkIds: ['v5'], typ: 'notiz', datum: '2026-11-02', beleg: 'G\u001b[31m', felder: { text: 'Text\nmit  Umbruch' } },
  ], ['U\u0000nklar']), schema, { ...opt, voelker: vs });
  assert.deepEqual(g.unklar, ['U nklar', 'A', 'B', 'C', 'D', 'E']);
  assert.deepEqual(g.eintraege[0].felder, { titel: 'T itel x' });
  assert.deepEqual(g.eintraege[1].felder, { text: 'Text mit Umbruch' });
  assert.equal(g.eintraege[1].beleg, 'G [31m');
  assert.equal(g.eintraege[1].datum, '2026-11-02');
});

test('KI-Ansicht schaltet nur kurz nach dem Ergebnis und ohne Berühren von selbst um', () => {
  const v = { kiMehr: true };
  assert.equal(ki.kiSelbstUmschalten(v, { start: 1000, jetzt: 1000 + ki.KI_UMSCHALTEN_MS }), true);
  assert.equal(ki.kiSelbstUmschalten(v, { start: 1000, jetzt: 1001 + ki.KI_UMSCHALTEN_MS }), false);
  assert.equal(ki.kiSelbstUmschalten(v, { start: 1000, jetzt: 2000, beruehrt: true }), false);
  assert.equal(ki.kiSelbstUmschalten({ kiMehr: false }, { start: 1000, jetzt: 1000 }), false);
});

test('Nach schwachem Regel-Ergebnis (nur Notiz, keine Art) schaltet die KI auch später von selbst um', () => {
  const v = { kiMehr: true };
  const spaet = { start: 1000, jetzt: 61000, beruehrt: true, schwach: true };
  assert.equal(ki.kiSelbstUmschalten(v, spaet), true);
  assert.equal(ki.kiSelbstUmschalten(v, { ...spaet, bearbeitet: true }), false);
  assert.equal(ki.kiSelbstUmschalten(v, { ...spaet, schwach: false }), false);
  assert.equal(ki.kiSelbstUmschalten({ kiMehr: false }, spaet), false);
  assert.equal(ki.regelnSchwach({ aktion: 'unbekannt', volkIds: ['v1'], hinweis: 'volk-ohne-art' }), true);
  assert.equal(ki.regelnSchwach({ aktion: 'erfassen', typ: 'notiz', volkIds: ['v1'], felder: { text: 'x' } }), true);
  assert.equal(ki.regelnSchwach({ aktion: 'erfassen', typ: 'varroa', volkIds: ['v1'], felder: { milben: 3 } }), false);
  assert.equal(ki.regelnSchwach({ aktion: 'mehrere', abschnitte: [{ volkIds: ['v1'], eintraege: [{ typ: 'notiz', felder: {} }, { typ: 'gewicht', felder: { kg: 30 } }] }] }), false);
  assert.equal(ki.regelnSchwach(null), false);
});

test('Anfrage an die KI: Hörfehler „Melbe“ ist schon berichtigt', () => {
  assert.equal(ki.kiAnfrage('Volk 1 eine Melbe in drei Tagen', opt).text, 'Volk 1 eine Milbe in drei Tagen');
});

test('Fehlercode ki-zu-lang wird erkannt', async () => {
  assert.ok(ki.KI_FEHLER.has('ki-zu-lang'));
});

test('Vergleich: verlust – nur wenn Gespeichertes im Vorschlag fehlte (1.10.0, Grundlage fürs Selbst-Berichtigen)', () => {
  const text = 'Volk 3 Königin gesehen, bei der Vier Futter knapp. Volk 1 wiegt 32 Kilo';
  const regeln = nachrichtDeuten(text, opt);
  const r = kiErgebnis([
    { volkIds: ['v3'], typ: 'durchsicht', datum: null, felder: { koeniginGesehen: true }, beleg: 'Volk 3 Königin gesehen' },
    { volkIds: ['v4'], typ: 'durchsicht', datum: null, felder: { futter: 'knapp' }, beleg: 'bei der Vier Futter knapp' },
  ], [], opt, text);
  const je = (v, id, typ) => v.je.get(`${id}|${typ}`);
  const v = ki.kiVergleichen(regeln, r, schema);
  assert.equal(je(v, 'v3', 'durchsicht').verlust, true, 'Futter knapp fiele weg');
  assert.equal(je(v, 'v1', 'gewicht').verlust, true, 'Gewicht fiele weg');
  assert.ok(!je(v, 'v4', 'durchsicht').verlust, 'nur KI ist kein Verlust');
  // Anderer Wert im selben Feld: Berichtigung, kein Verlust; eine Notiz der Regeln zählt nicht
  const fuetterung = nachrichtDeuten('Volk 1 5 Kilo Zucker gefüttert', opt);
  const kf = kiErgebnis([{ volkIds: ['v1'], typ: 'fuetterung', datum: null, felder: { menge: 5, futterart: 'Zuckerlösung 3:2' }, beleg: 'Volk 1' }], [], opt, 'Volk 1 5 Kilo Zucker gefüttert');
  const vf = ki.kiVergleichen(fuetterung, kf, schema);
  assert.ok(vf.unterschiede.length >= 1);
  assert.ok(vf.unterschiede.every((x) => !x.verlust), JSON.stringify(vf.unterschiede));
  const kg = kiErgebnis([{ volkIds: ['v1'], typ: 'fuetterung', datum: null, felder: { menge: 4 }, beleg: 'Volk 1' }], [], opt, 'Volk 1 5 Kilo Zucker gefüttert');
  assert.ok(ki.kiVergleichen(fuetterung, kg, schema).unterschiede.every((x) => !x.verlust), '4 statt 5 kg ist eine Berichtigung');
});
