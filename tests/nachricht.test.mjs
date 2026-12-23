// Längere Sprachnachrichten: Zerlegung je Volk und Thema, nichts geht verloren
import test from 'node:test';
import assert from 'node:assert/strict';
import { nachrichtDeuten, nachrichtZerlegen, endeAbtrennen, sprachtextKuerzen, rueckfrageAntwort } from '../imker-app/js/nachricht.js';
import { parseBefehl, nurImFormular } from '../imker-app/js/sprachbefehle.js';

const voelker = [
  { id: 'a', nummer: '1', name: 'Frieda', status: 'aktiv', standId: 's1' },
  { id: 'b', nummer: '2', name: 'Berta', status: 'aktiv', standId: 's1' },
  { id: 'c', nummer: '3', status: 'aktiv', standId: 's1' },
  { id: 'd', nummer: '4', name: 'Lotte', status: 'aktiv', standId: 's2' },
  { id: 'e', nummer: '5', status: 'aktiv', standId: 's2' },
  { id: 'x', nummer: '6', status: 'aufgeloest', standId: 's2' },
];
const staende = [{ id: 's1', name: 'Hausgarten' }, { id: 's2', name: 'Obstwiese' }];
const ctx = { voelker, staende, heute: '2026-10-27' };
const n = (s, extra = {}) => nachrichtDeuten(s, { ...ctx, ...extra });

// Kurzform zum Vergleichen: [[volkIds, [[typ, felder]…]]…]
const kurz = (r) => r.abschnitte.map((a) => [a.volkIds, a.eintraege.map((e) => [e.typ, e.typ === 'aufgabe' ? e.aufgabe : e.felder])]);

test('Beispiel aus der Aufgabe: drei Völker, Gewicht, Durchsicht, Behandlung', () => {
  const r = n('Volk 1 wiegt 32 Kilo, Königin gesehen, ruhig. Volk 2 28 Kilo, Futter knapp. Volk 3 mit Oxalsäure geträufelt, 30 Milliliter, Charge 12345');
  assert.equal(r.aktion, 'mehrere');
  assert.equal(r.datum, '2026-10-27');
  assert.deepEqual(kurz(r), [
    [['a'], [['gewicht', { kg: 32 }], ['durchsicht', { koeniginGesehen: true, notiz: 'Ruhig' }]]],
    [['b'], [['gewicht', { kg: 28 }], ['durchsicht', { futter: 'knapp' }]]],
    [['c'], [['behandlung', { art: 'arzneimittel', wirkstoff: 'Oxalsäure', anwendung: 'Träufeln', menge: 30, einheit: 'ml', charge: '12345' }]]],
  ]);
  // „ruhig“ hat keine Regel verbraucht: als Notiz sichtbar
  assert.deepEqual(r.abschnitte[0].eintraege[1].rest, ['ruhig']);
  assert.equal(r.abschnitte[2].text, 'Volk 3 mit Oxalsäure geträufelt, 30 Milliliter, Charge 12345');
});

test('Dieselbe Nachricht ohne Satzzeichen (Browser-Erkennung) ergibt dieselben Einträge', () => {
  const r = n('Volk 1 wiegt 32 Kilo Königin gesehen ruhig Volk 2 28 Kilo Futter knapp Volk 3 mit Oxalsäure geträufelt 30 Milliliter Charge 12345');
  assert.deepEqual(kurz(r), kurz(n('Volk 1 wiegt 32 Kilo, Königin gesehen, ruhig. Volk 2 28 Kilo, Futter knapp. Volk 3 mit Oxalsäure geträufelt, 30 Milliliter, Charge 12345')));
});

test('Der verlorene Inhalt: Behandlung, Gewicht und Beobachtungen bleiben alle erhalten', () => {
  const satz = 'Volk 3, Behandlung mit Oxalsäure, verdampft, 2 Gramm. Das Volk wiegt jetzt 31,5 Kilo, Futter reicht noch. Beutendeckel ist undicht, muss ich austauschen.';
  // Früher: nur die Behandlung, alles andere fiel weg
  assert.equal(parseBefehl(satz, ctx).typ, 'behandlung');
  const r = n(satz);
  assert.deepEqual(kurz(r), [[['c'], [
    ['behandlung', { art: 'arzneimittel', wirkstoff: 'Oxalsäure', anwendung: 'Verdampfen', menge: 2, einheit: 'g' }],
    ['gewicht', { kg: 31.5 }],
    ['durchsicht', { futter: 'ausreichend', notiz: 'Beutendeckel ist undicht. Muss ich austauschen' }],
  ]]]);
  // Im Stockkarten-Kontext ohne Volknummer, in Pausen gesprochen (Punkt je Pause)
  const p = n('Oxalsäure. Verdampft. 2 Gramm. Das Volk wiegt 31 Kilo. Beutendeckel undicht.', { volkId: 'c' });
  assert.deepEqual(kurz(p), [[['c'], [
    ['behandlung', { art: 'arzneimittel', wirkstoff: 'Oxalsäure', anwendung: 'Verdampfen', menge: 2, einheit: 'g' }],
    ['gewicht', { kg: 31 }],
    ['notiz', { text: 'Beutendeckel undicht' }],
  ]]]);
});

test('Standfütterung, Gewicht mit Begleitwort, Rest als eigene Notiz', () => {
  const r = n('Alle Völker mit 5 Liter Zuckerwasser gefüttert. Volk 3 wiegt nur 22 Kilo, Notfütterung nötig.');
  assert.deepEqual(kurz(r), [
    [['a', 'b', 'c', 'd', 'e'], [['fuetterung', { menge: 6.5, futterart: 'Zuckerlösung 3:2' }]]],
    [['c'], [['gewicht', { kg: 22 }], ['notiz', { text: 'Notfütterung nötig' }]]],
  ]);
  assert.equal(r.abschnitte[0].alle, true);
});

test('Durchsicht, Ernte und Volk per Name; ein Ableger-Satz bleibt Durchsicht', () => {
  const r = n('Volk 1 Frieda sehr sanft, acht Waben, Honigraum runter. 14 Kilo Raps geschleudert. Volk 2 Schwarmzellen verdeckelt, Zwischenableger gebildet. Lotte wiegt 33 Kilo.');
  assert.deepEqual(kurz(r), [
    [['a'], [['ernte', { menge: 14, sorte: 'Raps' }], ['durchsicht', { sanftmut: 4, besetzteWaben: 8, massnahmen: ['honigraum_ab'] }]]],
    [['b'], [['durchsicht', { weiselzellen: 'verdeckelt', massnahmen: ['zwischenableger'] }]]],
    [['d'], [['gewicht', { kg: 33 }]]],
  ]);
});

test('Varroa und Behandlung in einem Abschnitt; Fütterung und Gewicht trennen ihre Kilozahlen', () => {
  const r = n('Volk 4 Varroa 12 Milben in 3 Tagen, danach mit Ameisensäure 60 Prozent behandelt, Charge AS-2026. Volk 5 Futterteig 2,5 Kilo gegeben, wiegt jetzt 18 Kilo, Pollenwabe gegeben');
  assert.deepEqual(kurz(r), [
    [['d'], [['behandlung', { art: 'arzneimittel', mittel: 'Ameisensäure 60 % ad us. vet.', wirkstoff: 'Ameisensäure', charge: 'AS-2026' }], ['varroa', { methode: 'gemuell', milben: 12, tage: 3 }]]],
    [['e'], [['fuetterung', { menge: 2.5, futterart: 'Futterteig' }], ['gewicht', { kg: 18 }], ['notiz', { text: 'Pollenwabe gegeben' }]]],
  ]);
  // In einem Atemzug ohne Komma: jede Zahl gehört zum nächsten Stichwort
  const z = n('Volk 5 wiegt 30 Kilo mit 5 Kilo Futterteig gefüttert');
  assert.deepEqual(kurz(z), [[['e'], [['fuetterung', { menge: 5, futterart: 'Futterteig' }], ['gewicht', { kg: 30 }]]]]);
});

test('Zahlwörter, Bereich von Völkern, Erinnerung im Abschnitt', () => {
  const r = n('Volk eins wiegt zweiunddreißig Kilo. Völker 2 bis 3 Futter knapp, nicht vergessen, in drei Tagen füttern. Volk 4 mit Oxalsäure geträufelt');
  assert.deepEqual(kurz(r), [
    [['a'], [['gewicht', { kg: 32 }]]],
    [['b', 'c'], [['durchsicht', { futter: 'knapp' }], ['aufgabe', { titel: 'Füttern', faellig: '2026-10-30' }]]],
    [['d'], [['behandlung', { art: 'arzneimittel', wirkstoff: 'Oxalsäure', anwendung: 'Träufeln' }]]],
  ]);
});

test('Faulbrut-Verdacht, unbekanntes und aufgelöstes Volk bleiben erkennbar', () => {
  const r = n('Faulbrut-Verdacht bei Volk 3. Volk 9 wiegt 30 Kilo. Volk 6 Königin gesehen.');
  assert.deepEqual(r.abschnitte.map((a) => [a.volkIds, a.unbekannteVoelker, a.eintraege.map((e) => e.typ)]), [
    [['c'], [], ['durchsicht']],
    [[], ['9'], ['gewicht']],
    [['x'], [], ['durchsicht']],
  ]);
  assert.deepEqual(r.abschnitte[0].eintraege[0].felder.krankheit, ['faulbrut_verdacht']);
});

test('Dasselbe Volk zweimal genannt: ein Abschnitt; gestern gilt für die ganze Nachricht', () => {
  const r = n('Gestern Volk 1 Königin gesehen. Volk 2 wiegt 29 Kilo. Volk 1 wiegt 30 Kilo');
  assert.equal(r.datum, '2026-10-26');
  assert.deepEqual(kurz(r), [
    [['a'], [['gewicht', { kg: 30 }], ['durchsicht', { koeniginGesehen: true }]]],
    [['b'], [['gewicht', { kg: 29 }]]],
  ]);
});

test('Gegenstand statt Abschnitt: „mit Volk 5“, „aus Volk 2“', () => {
  const r = n('Volk 4 mit Volk 5 vereinigt, Volk 1 wiegt 30 Kilo');
  assert.deepEqual(r.abschnitte.map((a) => a.volkIds), [['d'], ['a']]);
  assert.deepEqual(r.abschnitte[0].eintraege[0].felder, { massnahmen: ['vereinigt'], notiz: 'Mit Volk 5' });
});

test('Ein Volk, ein Thema: genau wie bisher (parseBefehl), Übriges als Notiz', () => {
  for (const satz of [
    'Durchsicht Volk 3, Königin gesehen, Stifte, acht Waben besetzt, fünf Brutwaben, Futter ausreichend, sanft',
    'Volk 2 verdeckelte Weiselzellen, Zwischenableger gebildet',
    'Volk 1 Honigraum aufgesetzt, Notiz sehr ruhiges Volk',
    'Varroa Volk 1: 24 Milben in 3 Tagen',
    'Puderzucker Volk 4: 7 Milben',
    'Volk 5 mit Ameisensäure behandelt, Verdunster, 130 ml',
    'Alle Völker mit 5 Liter Zuckerwasser gefüttert',
    'Ernte Volk 2, 14 Kilo Raps, Wassergehalt 17,2',
    'Volk 3 und 4 auf Obstwiese gewandert',
    'Ableger aus Volk 2, drei Brutwaben, eine Futterwabe, auf Obstwiese',
    'Notiz Volk 1: Beutendeckel undicht',
    'Erinnere mich in 7 Tagen an Schwarmkontrolle Volk 3',
    'Öffne Volk 4',
    'Rundgang Hausgarten',
    'Zeige Aufgaben',
    'Volk 3 tot',
    'Volk 2 28 Kilo',
    '12 Milben in 3 Tagen, Behandlung mit Ameisensäure nötig',
    'Volk 2 behandelt, Wiederholung nötig',
    'Durchsicht Volk 2 und 3, Futter knapp',
    'Volk 2 Schwarmstimmung, schwer lenkbar',
    'Volk 1 wiegt 32 Kilo',
  ]) {
    assert.deepEqual(n(satz), parseBefehl(satz, ctx), satz);
  }
  const r = n('Durchsicht Volk 3 Königin gesehen Beutendeckel undicht');
  assert.equal(r.typ, 'durchsicht');
  assert.equal(r.felder.koeniginGesehen, true);
  assert.equal(r.felder.notiz, 'Beutendeckel undicht');
  assert.deepEqual(r.rest, ['Beutendeckel undicht']);
  assert.ok(r.erkannt.includes('Notiz: „Beutendeckel undicht“'));
});

test('„Volk 1 und Volk 3 …“: ein Bezug für alle genannten Völker, genau wie bisher (parseBefehl)', () => {
  for (const [satz, ids, aktion] of [
    ['Volk 1 und Volk 3 mit Oxuvar geträufelt, Charge 4711', ['a', 'c'], 'erfassen'],
    ['Volk 3 und Volk 4 auf Obstwiese gewandert', ['c', 'd'], 'wanderung'],
    ['Erinnere mich morgen Volk 1 und Volk 2 zu füttern', ['a', 'b'], 'aufgabe'],
    ['Volk 1 und äh Volk 2 je 5 Liter gefüttert', ['a', 'b'], 'erfassen'],
    ['Volk 1 sowie Volk 2 je 5 Liter gefüttert', ['a', 'b'], 'erfassen'],
    ['okay Volk 1 und Volk 2 Honigraum runter', ['a', 'b'], 'erfassen'],
    ['Volk 1, Volk 2 und Volk 3 je 5 Liter gefüttert', ['a', 'b', 'c'], 'erfassen'],
    ['Volk 1 und Volk 2 gefüttert mit je 5 Liter', ['a', 'b'], 'erfassen'],
    ['Varroa Volk 1 und Volk 2 je 10 Milben in 3 Tagen', ['a', 'b'], 'erfassen'],
    ['Durchsicht Volk 1 und Volk 2, Futter knapp', ['a', 'b'], 'erfassen'],
    ['Ernte Volk 1 und Volk 2, 14 Kilo Raps', ['a', 'b'], 'erfassen'],
    ['Volk 1 und Volk 2 Gewicht 30 Kilo', ['a', 'b'], 'erfassen'],
    ['Volk 1. Volk 2. Beide Königin gesehen', ['a', 'b'], 'erfassen'],
  ]) {
    const r = n(satz);
    const alt = parseBefehl(satz, ctx);
    assert.equal(r.aktion, aktion, satz);
    assert.deepEqual(r.volkIds, ids, satz);
    // Übriges („je“, „beide“) darf wie im Einzel-Pfad als Notiz dazukommen
    const ohneNotiz = ({ notiz, ...f } = {}) => f;
    assert.deepEqual([r.aktion, r.typ, r.volkIds, ohneNotiz(r.felder), r.aufgabe], [alt.aktion, alt.typ, alt.volkIds, ohneNotiz(alt.felder), alt.aufgabe], satz);
  }
  const b = n('Volk 1 und Volk 3 mit Oxuvar geträufelt, Charge 4711');
  assert.equal(b.typ, 'behandlung');
  assert.equal(b.felder.charge, '4711');
});

test('Kein Volk geht still verloren: ein Abschnitt ohne Erkanntes wird eine sichtbare Notiz', () => {
  assert.deepEqual(kurz(n('Volk 1 wiegt 33 und Volk 2 auch')), [
    [['a'], [['gewicht', { kg: 33 }]]],
    [['b'], [['notiz', { text: 'Auch' }]]],
  ]);
  assert.deepEqual(kurz(n('Volk 1 mit 5 Kilo Futterteig gefüttert. Volk 2.')), [
    [['a'], [['fuetterung', { menge: 5, futterart: 'Futterteig' }]]],
    [['b'], [['notiz', { text: 'Volk 2' }]]],
  ]);
  // Satzende nach eigenem Inhalt trennt weiter („bei Volk 3.“ gehört nur zu Volk 3)
  assert.deepEqual(n('Faulbrut-Verdacht bei Volk 3. Volk 4 wiegt 30 Kilo.').abschnitte.map((a) => a.volkIds), [['c'], ['d']]);
  for (const satz of ['Volk 1 wiegt 33 und Volk 2 auch', 'Volk 1 okay Volk 2 gefüttert', 'Volk 1 gefüttert. Volk 2. Volk 3 wiegt 30 Kilo']) {
    const r = n(satz);
    assert.equal(r.aktion, 'mehrere', satz);
    for (const a of r.abschnitte) assert.ok(a.eintraege.length > 0, `${satz}: ${a.volkIds}`);
  }
});

test('Keine Kollision: Kilo bei Fütterung und Ernte, „schwer“ beim Schwarmtrieb', () => {
  const r = n('Volk 1 mit 5 Kilo Futterteig gefüttert. Volk 2 14 Kilo Raps. Volk 3 schwer lenkbar.');
  assert.deepEqual(kurz(r), [
    [['a'], [['fuetterung', { menge: 5, futterart: 'Futterteig' }]]],
    [['b'], [['ernte', { menge: 14, sorte: 'Raps' }]]],
    [['c'], [['durchsicht', { schwarmtrieb: 2 }]]],
  ]);
  // Ohne Gewicht in der Nachricht ist eine bloße Kilozahl kein Gewicht, sondern Notiz
  const o = n('Volk 1 Königin gesehen. Volk 2 28 Kilo.');
  assert.deepEqual(kurz(o), [[['a'], [['durchsicht', { koeniginGesehen: true }]]], [['b'], [['notiz', { text: '28 Kilo' }]]]]);
});

test('Füllwörter gehen nicht in die Notiz, Inhalt schon', () => {
  const r = n('Volk 1 wiegt ungefähr 32 Kilo und äh das ist gut so. Volk 2 also ja Königin gesehen und dann Mäusegitter angebracht');
  assert.deepEqual(kurz(r), [
    [['a'], [['gewicht', { kg: 32, notiz: 'Gut' }]]],
    [['b'], [['durchsicht', { koeniginGesehen: true, notiz: 'Mäusegitter angebracht' }]]],
  ]);
});

test('Befund mit „gesehen“: kein Rest; „nichts Besonderes gesehen“ bleibt ganz', () => {
  const r = n('Volk 3 wiegt 26 Kilo, Kalkbrut gesehen. Volk 1 wiegt 30 Kilo, nichts Besonderes gesehen');
  assert.deepEqual(kurz(r), [
    [['c'], [['gewicht', { kg: 26 }], ['durchsicht', { krankheit: ['kalkbrut'] }]]],
    [['a'], [['gewicht', { kg: 30 }], ['notiz', { text: 'Nichts Besonderes gesehen' }]]],
  ]);
});

test('Stand als Gruppe, Erinnerung neben Befund: nichts geht an die Erinnerung verloren', () => {
  const r = n('Alle am Stand Obstwiese mit Oxuvar geträufelt, Charge 2026-77. Volk 2 Futter knapp, erinnere mich morgen ans Füttern.');
  assert.deepEqual(kurz(r), [
    [['d', 'e'], [['behandlung', { art: 'arzneimittel', mittel: 'Oxuvar 5,7 %', wirkstoff: 'Oxalsäure', anwendung: 'Träufeln', charge: '2026-77' }]]],
    [['b'], [['durchsicht', { futter: 'knapp' }], ['aufgabe', { titel: 'Füttern', faellig: '2026-10-28' }]]],
  ]);
  assert.equal(r.abschnitte[0].standId, 's2');
  // Nur eine Erinnerung: wie bisher eine Aufgabe (parseBefehl)
  assert.equal(n('Volk 2 erinnere mich morgen ans Füttern').aktion, 'aufgabe');
});

test('Abschluss „fertig“ / „das war’s“ und Wortlaut kürzen', () => {
  assert.deepEqual(endeAbtrennen('Volk 1 wiegt 32 Kilo, fertig'), { text: 'Volk 1 wiegt 32 Kilo', ende: true });
  assert.deepEqual(endeAbtrennen('Volk 1 wiegt 32 Kilo. Das war\'s.'), { text: 'Volk 1 wiegt 32 Kilo.', ende: true });
  assert.deepEqual(endeAbtrennen('Ende'), { text: '', ende: true });
  assert.deepEqual(endeAbtrennen('Speichern'), { text: '', ende: true });
  assert.equal(endeAbtrennen('Behandlung bis Ende Oktober').ende, false);
  assert.equal(endeAbtrennen('Volk 2 fertig machen für den Winter').ende, false);
  const lang = 'Volk 1 wiegt 32 Kilo. '.repeat(200);
  assert.ok(sprachtextKuerzen(lang).length <= 2000);
  assert.ok(sprachtextKuerzen(lang).endsWith('…'));
  assert.equal(sprachtextKuerzen('  Volk 1   wiegt 32 Kilo '), 'Volk 1 wiegt 32 Kilo');
});

test('Zerlegen liefert den Wortlaut je Abschnitt (für sprachtext)', () => {
  const a = nachrichtZerlegen('Durchsicht Volk 1, Königin gesehen. Volk 2 wiegt 30 Kilo.', ctx);
  assert.deepEqual(a.map((x) => x.text), ['Durchsicht Volk 1, Königin gesehen.', 'Volk 2 wiegt 30 Kilo.']);
});

// Review 1.6.0, H1: Gewicht und Fütterung teilen sich keine Zahl

test('H1: die Zahl am Gewichtswort wird nie Futtermenge', () => {
  // So kommen Android-Pausen an: „Volk 2 wiegt 22 Kilo“ ‖ „muss dringend gefüttert werden“
  const r = n('Volk 2 wiegt 22 Kilo. muss dringend gefüttert werden');
  assert.deepEqual(kurz(r), [[['b'], [['gewicht', { kg: 22 }], ['notiz', { text: 'Muss dringend gefüttert werden' }]]]]);
  // Ohne Satzzeichen: derselbe Rest als Notiz am Gewicht
  assert.deepEqual(kurz(n('Volk 2 wiegt 22 Kilo muss dringend gefüttert werden')), [[['b'], [['gewicht', { kg: 22, notiz: 'Muss dringend gefüttert werden' }]]]]);
  // Gefüttert ohne eigene Menge: Fütterung ohne Menge (Formular), das Gewicht bleibt
  assert.deepEqual(kurz(n('Volk 1 wiegt nur noch 18 Kilo gefüttert')), [[['a'], [['fuetterung', {}], ['gewicht', { kg: 18 }]]]]);
  assert.deepEqual(kurz(n('Volk 1 wiegt nur noch 18 Kilo deshalb Futterteig gegeben')),
    [[['a'], [['fuetterung', { futterart: 'Futterteig' }], ['gewicht', { kg: 18 }]]]]);
  for (const s of ['Volk 2 Gewicht 22 Kilo, gefüttert', 'Volk 2 Stockwaage zeigt 22 Kilo gefüttert', 'Volk 2 ist 22 Kilo schwer und gefüttert']) {
    assert.deepEqual(kurz(n(s)), [[['b'], [['fuetterung', {}], ['gewicht', { kg: 22 }]]]], s);
  }
  // Eigene Futtermenge neben dem Gewicht bleibt erhalten
  assert.deepEqual(kurz(n('Volk 2 wiegt 30 Kilo, 5 Kilo Futterteig gegeben')), [[['b'], [['fuetterung', { menge: 5, futterart: 'Futterteig' }], ['gewicht', { kg: 30 }]]]]);
  assert.deepEqual(kurz(n('Volk 2 22 Kilo schwer mit 3 Liter gefüttert')), [[['b'], [['fuetterung', { menge: 3.9 }], ['gewicht', { kg: 22 }]]]]);
});

test('H1: „muss gefüttert werden“, „Futter knapp“ ohne Menge sind keine Fütterung', () => {
  const r = n('Volk 2 muss gefüttert werden');
  assert.equal(r.aktion, 'erfassen');
  assert.equal(r.typ, 'notiz');
  assert.deepEqual(r.felder, { text: 'Muss gefüttert werden' });
  assert.deepEqual(r.volkIds, ['b']);
  assert.deepEqual(kurz(n('Volk 2 wiegt 22 Kilo, Futter knapp')), [[['b'], [['gewicht', { kg: 22 }], ['durchsicht', { futter: 'knapp' }]]]]);
  // Einzelbefehl unverändert
  assert.equal(parseBefehl('Volk 2 wiegt 22 Kilo', ctx).typ, 'gewicht');
  assert.deepEqual(n('Volk 2 mit 5 Liter gefüttert').felder, { menge: 6.5 });
});

// Review 1.6.0, H3: auf der Stockkarte gehört der Vorspann zum Kontextvolk
test('H3: Vorspann vor dem ersten „Volk N“ gehört auf der Stockkarte zum Kontextvolk', () => {
  const r = n('Wiegt 30 Kilo, Futter knapp. Volk 1 Königin gesehen', { volkId: 'c' });
  assert.deepEqual(kurz(r), [
    [['c'], [['gewicht', { kg: 30 }], ['durchsicht', { futter: 'knapp' }]]],
    [['a'], [['durchsicht', { koeniginGesehen: true }]]],
  ]);
  // „aus Volk 2“ ist nur Gegenstand und beginnt keinen Abschnitt
  assert.deepEqual(kurz(n('Ableger aus Volk 2 gebildet, drei Brutwaben. Volk 1 wiegt 30 Kilo', { volkId: 'c' })), [
    [['c'], [['durchsicht', { brutwaben: 3, notiz: 'Ableger aus Volk 2 gebildet' }]]],
    [['a'], [['gewicht', { kg: 30 }]]],
  ]);
  // Kontextvolk selbst genannt: ein Abschnitt
  assert.deepEqual(kurz(n('Wiegt 30 Kilo. Volk 3 Königin gesehen', { volkId: 'c' })), [[['c'], [['gewicht', { kg: 30 }], ['durchsicht', { koeniginGesehen: true }]]]]);
  // Nur Artwort, „bei Volk 1“ oder eine Erinnerung davor: gehört weiter zum genannten Volk
  assert.deepEqual(kurz(n('Durchsicht Volk 1 Königin gesehen. Volk 2 wiegt 30 Kilo', { volkId: 'c' })), [
    [['a'], [['durchsicht', { koeniginGesehen: true }]]], [['b'], [['gewicht', { kg: 30 }]]],
  ]);
  assert.deepEqual(n('Faulbrut-Verdacht bei Volk 1. Volk 2 wiegt 30 Kilo', { volkId: 'c' }).abschnitte.map((a) => a.volkIds), [['a'], ['b']]);
  assert.deepEqual(n('Erinnere mich morgen Volk 2 füttern', { volkId: 'c' }).volkIds, ['b']);
  // Ohne Kontext wie bisher beim ersten Volk
  assert.deepEqual(n('Wiegt 30 Kilo. Volk 1 Königin gesehen').abschnitte.map((a) => a.volkIds), [['a']]);
});

// Review 1.6.0, H4: „außer / ohne / bis auf Volk N“ schließt aus
test('H4: „Alle Völker außer Volk 3 …“ nimmt Volk 3 aus, kein eigener Abschnitt', () => {
  const r = n('Alle Völker außer Volk 3 mit 5 Liter gefüttert. Volk 3 wiegt 30 Kilo');
  assert.deepEqual(kurz(r), [[['a', 'b', 'd', 'e'], [['fuetterung', { menge: 6.5 }]]], [['c'], [['gewicht', { kg: 30 }]]]]);
  assert.equal(r.abschnitte[0].alle, false);
  assert.deepEqual(r.abschnitte[0].ausgenommen, ['c']);
  assert.deepEqual(kurz(n('Alle Völker ohne Volk 3 und Volk 4 mit 5 Liter gefüttert. Volk 3 wiegt 30 Kilo')),
    [[['a', 'b', 'e'], [['fuetterung', { menge: 6.5 }]]], [['c'], [['gewicht', { kg: 30 }]]]]);
  // Ein Abschnitt: Ergebnis von parseBefehl, aber mit den Völkern der Zerlegung
  for (const [s, ids] of [
    ['Alle Völker außer Volk 3 mit 5 Liter gefüttert', ['a', 'b', 'd', 'e']],
    ['Alle Völker bis auf Volk 3 und 4 mit 5 Liter gefüttert', ['a', 'b', 'e']],
    ['Alle Völker mit 5 Liter gefüttert außer Volk 3', ['a', 'b', 'd', 'e']],
    ['Alle am Stand Hausgarten außer Volk 2 mit Oxuvar geträufelt, Charge 7', ['a', 'c']],
    ['Volk 1 Königin gesehen ohne Volk 3', ['a']],
  ]) {
    const e = n(s);
    assert.equal(e.aktion, 'erfassen', s);
    assert.deepEqual(e.volkIds, ids, s);
    assert.equal(e.alle, false, s);
  }
  const a = n('Erinnere mich morgen alle Völker außer Volk 3 füttern');
  assert.equal(a.aktion, 'aufgabe');
  assert.deepEqual([a.volkIds, a.alle, a.aufgabe.titel], [['a', 'b', 'd', 'e'], false, 'Füttern']);
  // Ausschluss vor der Gruppe
  assert.deepEqual(kurz(n('Volk 1 Königin gesehen. Außer Volk 3 alle Völker mit 5 Liter gefüttert')),
    [[['a'], [['durchsicht', { koeniginGesehen: true }]]], [['a', 'b', 'd', 'e'], [['fuetterung', { menge: 6.5 }]]]]);
});

// Review 1.6.0, H5: Sicherheitsrelevantes nie still als Notiz oder Aufgabe
const karten = (r) => r.abschnitte.flatMap((a) => a.eintraege.map((e) => ({ ...e, volkIds: a.volkIds })));
const faulbrut = (e) => Boolean(nurImFormular(e));

test('H5: Faulbrut-Schreibweisen und Faulbrut in der Erinnerung sperren wie im Einzelpfad (nur Formular)', () => {
  for (const s of ['Volk 1 wiegt 30 Kilo. Volk 2 Faul-Brut Verdacht', 'Volk 1 wiegt 30 Kilo. Volk 2 Faul Brut Verdacht',
    'Volk 1 wiegt 30 Kilo. Volk 2 AFB Verdacht', 'Volk 1 wiegt 30 Kilo. Volk 2 AFB-Verdacht', 'Volk 1 wiegt 30 Kilo. Volk 2 Verdacht auf Faulbrut',
    'Volk 1 wiegt 30 Kilo. Volk 2 Brut riecht faulig, Streichholzprobe positiv', 'Volk 1 wiegt 30 Kilo. Volk 2 Notiz Verdacht auf Faulbrut']) {
    const k = karten(n(s)).filter((e) => e.volkIds[0] === 'b');
    assert.ok(k.some(faulbrut), s);
    assert.ok(!k.some((e) => e.typ === 'notiz'), s);
  }
  // Einzeln gesprochen: ebenfalls gesperrt statt Notiz
  assert.ok(karten(n('Volk 2 Faul-Brut Verdacht')).every(faulbrut));
  assert.ok(faulbrut(n('Volk 2 Faulbrut Verdacht')));
  // In einer Erinnerung (mit und ohne Satzzeichen)
  const r = n('Volk 1 wiegt 30 Kilo. Volk 2 erinnere mich morgen ans Füttern, Brut lückig, Verdacht auf Faulbrut.');
  assert.deepEqual(kurz(r), [
    [['a'], [['gewicht', { kg: 30 }]]],
    [['b'], [['durchsicht', { krankheit: ['faulbrut_verdacht'], notiz: 'Brut lückig' }], ['aufgabe', { titel: 'Füttern', faellig: '2026-10-28' }]]],
  ]);
  assert.ok(karten(n('Volk 1 wiegt 30 Kilo. Volk 2 erinnere mich morgen ans Füttern Brut lückig Verdacht auf Faulbrut')).some(faulbrut));
  assert.equal(n('Volk 2 erinnere mich morgen ans Füttern, Verdacht auf Faulbrut').aktion, 'mehrere');
  // Verneint bleibt es eine Notiz
  assert.ok(!karten(n('Volk 1 wiegt 30 Kilo. Volk 2 keine Faulbrut')).some(faulbrut));
});

test('H5: Behandlungsmittel werden eine Behandlung (Präparat-Pflicht, Charge später), nie eine Notiz', () => {
  const beh = (s) => karten(n(`Volk 1 wiegt 30 Kilo. Volk 2 ${s}`)).filter((e) => e.volkIds[0] === 'b');
  assert.deepEqual(beh('Apivar Streifen eingehängt').map((e) => [e.typ, e.felder]),
    [['behandlung', { art: 'arzneimittel', anwendung: 'Streifen', mittel: 'Apivar', wirkstoff: 'Amitraz' }]]);
  for (const [s, mittel, wirkstoff] of [
    ['Bayvarol eingehängt', 'Bayvarol', 'Flumethrin'], ['Polyvar eingesetzt', 'PolyVar Yellow', 'Flumethrin'], ['Perizin geträufelt', 'Perizin', 'Coumaphos'],
    ['Oxuvar geträufelt', 'Oxuvar 5,7 %', 'Oxalsäure'], ['Ameisensäure verdunstet', undefined, 'Ameisensäure'], ['Oxalsäure geträufelt', undefined, 'Oxalsäure'],
    ['Thymol eingelegt', undefined, 'Thymol'], ['Apiguard aufgelegt', 'Apiguard', 'Thymol'], ['Streifen eingehängt', undefined, undefined],
  ]) {
    const k = beh(s);
    assert.deepEqual(k.map((e) => e.typ), ['behandlung'], s);
    assert.deepEqual([k[0].felder.mittel, k[0].felder.wirkstoff, k[0].felder.charge], [mittel, wirkstoff, undefined], s);
  }
  // Einzeln gesprochen ebenfalls eine Behandlung
  assert.deepEqual(karten(n('Volk 2 Apivar Streifen eingehängt')).map((e) => e.typ), ['behandlung']);
  // Einzelbefehl unverändert
  assert.equal(parseBefehl('Volk 2 Apivar Streifen eingehängt', ctx).aktion, 'unbekannt');
  // Kein Arzneimittel: Drohnenrahmen eingehängt bleibt Durchsicht
  assert.deepEqual(beh('Drohnenrahmen eingehängt').map((e) => e.typ), ['durchsicht']);
});

test('H5: die Erinnerung nimmt nur ihren eigenen Teilsatz', () => {
  assert.deepEqual(kurz(n('Volk 2 Futter knapp, erinnere mich morgen ans Füttern, Königin gesehen, wiegt 30 Kilo')), [
    [['b'], [['gewicht', { kg: 30 }], ['durchsicht', { futter: 'knapp', koeniginGesehen: true }], ['aufgabe', { titel: 'Füttern', faellig: '2026-10-28' }]]],
  ]);
  // „nicht vergessen,“ ohne eigenen Inhalt nimmt den nächsten Teilsatz dazu
  const r = n('Volk 1 wiegt 30 Kilo. Volk 2 Futter knapp, nicht vergessen, in drei Tagen füttern. Volk 3 Königin gesehen');
  assert.deepEqual(kurz(r)[1], [['b'], [['durchsicht', { futter: 'knapp' }], ['aufgabe', { titel: 'Füttern', faellig: '2026-10-30' }]]]);
});

// Review 1.6.0, H2: Freihand-Rückfrage im Mehrfach-Ergebnis verwirft nur auf ausdrückliches Nein
test('H2: beiläufige Antwort auf „… Einträge speichern?“ verwirft nie die ganze Nachricht', () => {
  const m = (a) => rueckfrageAntwort(a, { mehrere: true });
  for (const a of ['Moment, warte mal', 'warte', 'Stopp, Moment', 'falsch verstanden?', 'nicht speichern', 'äh', '', 'Volk 2 wiegt 30 Kilo']) assert.equal(m(a), 'unklar', a);
  for (const a of ['Nein', 'nein danke', 'Abbrechen', 'verwerfen']) assert.equal(m(a), 'nein', a);
  for (const a of ['Ja', ' ja bitte', 'Speichern', 'passt']) assert.equal(m(a), 'ja', a);
  assert.equal(m('ändern'), 'aendern');
  // Einzelergebnis wie bisher: eine andere Antwort ist ein neuer Befehl, „stopp“ verwirft
  assert.equal(rueckfrageAntwort('Volk 2 wiegt 30 Kilo'), 'neu');
  assert.equal(rueckfrageAntwort('stopp'), 'nein');
  assert.equal(rueckfrageAntwort('ja'), 'ja');
});

test('M1: „fertig“/„Ende“ nur alleinstehend als Abschluss, als Inhalt bleibt das Wort stehen', () => {
  for (const s of ['Volk 2 Einfütterung fertig', 'Wabenbau fertig', 'Volk 1 Behandlung Ende', 'Varroa Windel bis Ende', 'Honigraum fertig', 'Behandlung ist fertig', 'Rähmchen fertiggestellt', 'Behandlung bis Ende Oktober']) {
    assert.deepEqual(endeAbtrennen(s), { text: s, ende: false }, s);
  }
  for (const [s, text] of [['fertig', ''], ['Ich bin fertig.', ''], ['Das war\'s', ''], ['Ende', ''], ['speichern', ''], ['Volk 1 wiegt 30 Kilo ich bin fertig', 'Volk 1 wiegt 30 Kilo'],
    ['Volk 1 Stockwaage 30 fertig', 'Volk 1 Stockwaage 30'], ['Volk 2 gefüttert und fertig', 'Volk 2 gefüttert'], ['Volk 3 Königin gesehen, Ende', 'Volk 3 Königin gesehen']]) {
    assert.deepEqual(endeAbtrennen(s), { text, ende: true }, s);
  }
  // Repro: die Aussage „fertig“ bleibt in der Notiz von Volk 2
  const r = n(`Volk 1 wiegt 34 Kilo. ${endeAbtrennen('Volk 2 Einfütterung fertig').text}. Volk 3 wiegt 30 Kilo`);
  assert.deepEqual(kurz(r), [[['a'], [['gewicht', { kg: 34 }]]], [['b'], [['notiz', { text: 'Einfütterung fertig' }]]], [['c'], [['gewicht', { kg: 30 }]]]]);
});

test('M6: maskierte Gewichtszahl nimmt ihre Einheit mit, Liter werden umgerechnet, „je“ bleibt keine Notiz', () => {
  const sirup = [['fuetterung', { menge: 6.5, futterart: 'Sirup (Invertzucker)' }], ['gewicht', { kg: 32 }]];
  assert.deepEqual(kurz(n('Volk 1 wiegt 32 Kilo 5 Liter Sirup gefüttert. Volk 2 Königin gesehen'))[0], [['a'], sirup]);
  assert.deepEqual(kurz(n('Volk 1 wiegt 32 Kilo 5 Liter Sirup gefüttert')), [[['a'], sirup]]);
  assert.deepEqual(kurz(n('Volk 1 5 Liter Sirup gefüttert, wiegt 32 Kilo')), [[['a'], sirup]]);
  assert.deepEqual(kurz(n('Volk 3 wiegt 30 Kilo 2 Kilo Futterteig gegeben')), [[['c'], [['fuetterung', { menge: 2, futterart: 'Futterteig' }], ['gewicht', { kg: 30 }]]]]);
  assert.deepEqual(kurz(n('Volk 1 und 2 je 5 Liter Sirup gefüttert. Volk 3 wiegt 30 Kilo')),
    [[['a', 'b'], [['fuetterung', { menge: 6.5, futterart: 'Sirup (Invertzucker)' }]]], [['c'], [['gewicht', { kg: 30 }]]]]);
  const je = n('Volk 1 und 2 jeweils 5 Liter Sirup gefüttert, Königin gesehen');
  assert.ok(je.abschnitte[0].eintraege.every((e) => !e.felder.notiz && !e.felder.text));
  assert.deepEqual(n('Volk 1 und 2 je 5 Liter Sirup gefüttert').felder, { menge: 6.5, futterart: 'Sirup (Invertzucker)' });
});

test('M5: Kilozahl mit Futterwort ist Fütterung, bloße Kilozahl nur ab Beutengewicht und nie vor „Honigraum“', () => {
  const zweites = (s) => kurz(n(`Volk 1 wiegt 32 Kilo. ${s}`))[1];
  assert.deepEqual(zweites('Volk 2 5 Kilo Zucker'), [['b'], [['fuetterung', { menge: 5, notiz: 'Zucker' }]]]);
  assert.deepEqual(zweites('Volk 2 Zucker 5 Kilo'), [['b'], [['fuetterung', { menge: 5, notiz: 'Zucker' }]]]);
  assert.deepEqual(zweites('Volk 2 6 Kilo Apifonda'), [['b'], [['fuetterung', { menge: 6, futterart: 'Futterteig' }]]]);
  assert.deepEqual(zweites('Volk 2 2 Kilo Fondant'), [['b'], [['fuetterung', { menge: 2, futterart: 'Futterteig' }]]]);
  assert.deepEqual(zweites('Volk 2 3 Kilo Ambrosia gefüttert'), [['b'], [['fuetterung', { menge: 3, futterart: 'Sirup (Invertzucker)' }]]]);
  assert.deepEqual(zweites('Volk 2 12 Kilo Honigraum'), [['b'], [['notiz', { text: '12 Kilo Honigraum' }]]]);
  assert.deepEqual(zweites('Volk 2 8 Kilo'), [['b'], [['notiz', { text: '8 Kilo' }]]]);
  // Bisherige Regel bleibt: Kilozahl hinter dem Volk ist ein Gewicht, wenn die Nachricht eines nennt, sonst Notiz
  assert.deepEqual(zweites('Volk 2 28 Kilo'), [['b'], [['gewicht', { kg: 28 }]]]);
  assert.deepEqual(kurz(n('Volk 1 Königin gesehen. Volk 2 28 Kilo.'))[1], [['b'], [['notiz', { text: '28 Kilo' }]]]);
  assert.deepEqual(zweites('Volk 2 Puderzucker 12 Milben'), [['b'], [['varroa', { methode: 'puderzucker', milben: 12 }]]]);
});

test('M8: Korrektur hinter einem Volk ersetzt den Bezug, hinter einer Zahl die Zahl – keine Notiz „Nee“', () => {
  const ohneNee = (r) => assert.ok(!JSON.stringify(r).match(/"(?:Nee|Nein)\b/), JSON.stringify(r));
  const a = n('Volk 2 äh nee Volk 4 hat Weiselzellen verdeckelt. Volk 1 wiegt 30 Kilo');
  assert.deepEqual(kurz(a), [[['d'], [['durchsicht', { weiselzellen: 'verdeckelt' }]]], [['a'], [['gewicht', { kg: 30 }]]]]);
  ohneNee(a);
  assert.deepEqual(kurz(n('Volk 2, nein, Volk 3 Königin gesehen. Volk 1 wiegt 30 Kilo'))[0], [['c'], [['durchsicht', { koeniginGesehen: true }]]]);
  assert.deepEqual(kurz(n('Volk 4 nee Volk 5 Futterteig 2 Kilo gegeben. Volk 1 Königin gesehen'))[0], [['e'], [['fuetterung', { menge: 2, futterart: 'Futterteig' }]]]);
  // Einzelbefehl: parseBefehl bekommt den korrigierten Wortlaut
  for (const [s, id] of [['Volk 2 äh nee Volk 4 Königin gesehen', 'd'], ['Volk 2 ich meine Volk 4 Königin gesehen', 'd'], ['Volk 1 Quatsch Volk 3 Königin gesehen', 'c'], ['Volk 2 nee 3 Königin gesehen', 'c']]) {
    const r = n(s);
    assert.deepEqual([r.typ, r.volkIds, r.felder], ['durchsicht', [id], { koeniginGesehen: true }], s);
  }
  for (const s of ['Volk 2 wiegt 30 Kilo, nee, 31 Kilo', 'Volk 2 wiegt 30 Kilo, nee, 31', 'Volk 2 wiegt dreißig Kilo, nein, einunddreißig', 'Volk 2 wiegt 30 Kilo. Korrektur: 31 Kilo.']) {
    const r = n(s);
    assert.deepEqual([r.typ, r.volkIds, r.felder], ['gewicht', ['b'], { kg: 31 }], s);
    ohneNee(r);
  }
  assert.deepEqual(kurz(n('Volk 2 wiegt 30 Kilo, nee, 31. Volk 1 Königin gesehen'))[0], [['b'], [['gewicht', { kg: 31 }]]]);
  // „nein“ als Befund (nicht hinter einer Zahl oder einem Volk) bleibt Inhalt
  assert.deepEqual(kurz(n('Volk 3 wiegt 30 Kilo. Volk 1 Weiselzellen nein, 2 Waben Brut'))[1], [['a'], [['durchsicht', { weiselzellen: 'keine', besetzteWaben: 2, notiz: 'Brut' }]]]);
  // Unverändert: ohne Korrekturwort sind zwei Völker zwei Bezüge
  assert.deepEqual(nachrichtZerlegen('Volk 1 und Volk 2 Königin gesehen', ctx).map((x) => x.volkIds), [['a', 'b']]);
});

test('M4: Messwerte (Gewicht, Milben, Erntemenge) für mehrere Völker werden nie kopiert, Fütterung schon', () => {
  const r = n('Volk 1 und 2 Gewicht 30 Kilo. Volk 3 Königin gesehen');
  assert.deepEqual(kurz(r), [[['a'], [['gewicht', {}]]], [['b'], [['gewicht', {}]]], [['c'], [['durchsicht', { koeniginGesehen: true }]]]]);
  assert.equal(r.abschnitte[1].eintraege[0].hinweis, 'Wert für Volk 2 fehlt (gesagt: 30 kg für Volk 1 und 2).');
  assert.deepEqual(r.abschnitte[0].eintraege[0].erkannt, []);
  const v = n('Volk 1 und 2 12 Milben in 3 Tagen, mit 5 Kilo Futterteig gefüttert');
  assert.deepEqual(kurz(v), [
    [['a', 'b'], [['fuetterung', { menge: 5, futterart: 'Futterteig' }]]],
    [['a'], [['varroa', { methode: 'gemuell', tage: 3 }]]],
    [['b'], [['varroa', { methode: 'gemuell', tage: 3 }]]],
  ]);
  assert.match(v.abschnitte[2].eintraege[0].hinweis, /^Wert für Volk 2 fehlt \(gesagt: 12 Milben/);
  const e = n('Alle am Hausgarten 20 Kilo Raps geerntet. Volk 4 Königin gesehen');
  assert.deepEqual(kurz(e).slice(0, 3).map(([ids, l]) => [ids, l.map(([typ, f]) => [typ, f.menge])]), [[['a'], [['ernte', undefined]]], [['b'], [['ernte', undefined]]], [['c'], [['ernte', undefined]]]]);
  assert.equal(e.abschnitte[0].eintraege[0].hinweis, 'Wert für Volk 1 fehlt (gesagt: 20 kg für Volk 1, 2 und 3).');
  const alle = n('Alle Völker Gewicht 30 Kilo. Volk 3 Königin gesehen');
  assert.deepEqual(alle.abschnitte.map((x) => [x.volkIds, x.eintraege.map((y) => y.typ)]), [...'abcde'].map((id) => [[id], ['gewicht']]).concat([[['c'], ['durchsicht']]]));
  assert.equal(alle.abschnitte[4].eintraege[0].hinweis, 'Wert für Volk 5 fehlt (gesagt: 30 kg für alle Völker).');
  // „je“ gilt ausdrücklich für jedes Volk; Fütterung für mehrere bleibt aufgefächert; Einzelbefehl fragt wie bisher
  assert.deepEqual(kurz(n('Volk 1 und 2 Gewicht je 30 Kilo. Volk 3 Königin gesehen'))[0], [['a', 'b'], [['gewicht', { kg: 30 }]]]);
  assert.deepEqual(kurz(n('Volk 1 und 2 mit 5 Liter Sirup gefüttert. Volk 3 wiegt 30 Kilo'))[0], [['a', 'b'], [['fuetterung', { menge: 6.5, futterart: 'Sirup (Invertzucker)' }]]]);
  const einzel = n('Volk 1 und 2 Gewicht 30 Kilo');
  assert.deepEqual([einzel.aktion, einzel.typ, einzel.volkIds, einzel.felder], ['erfassen', 'gewicht', ['a', 'b'], { kg: 30 }]);
});

test('Volkliste ohne Satzzeichen (Browser-Erkennung): „Volk 1 2 3 und 4 mit Oxalsäure behandelt“', () => {
  const abcd = ['a', 'b', 'c', 'd'];
  for (const s of ['Volk 1 2 3 und 4 mit Oxalsäure behandelt', 'Volk 1 2 3 4 mit Oxalsäure behandelt']) {
    const r = n(s);
    assert.deepEqual([r.volkIds, r.typ, r.felder], [abcd, 'behandlung', { art: 'arzneimittel', wirkstoff: 'Oxalsäure' }], s);
  }
  const w = n('Volk eins zwei drei und vier behandelt');
  assert.deepEqual([w.volkIds, w.felder], [abcd, { art: 'arzneimittel' }]);
  for (const s of ['Volk 1, 2, 3 und 4 wurden behandelt', 'Völker 1, 2, 3 und 4 behandelt', 'Volk 1 Volk 2 Volk 3 und Volk 4 behandelt', 'Volk 1 bis 4 behandelt']) {
    assert.deepEqual(n(s).volkIds, abcd, s);
  }
  assert.deepEqual(n('Volk 1 und 2 und 3 behandelt').volkIds, ['a', 'b', 'c']);
  assert.deepEqual(kurz(n('Volk 1 2 3 und 4 mit Oxalsäure geträufelt Charge 4711. Volk 5 wiegt 30 Kilo')), [
    [abcd, [['behandlung', { art: 'arzneimittel', wirkstoff: 'Oxalsäure', anwendung: 'Träufeln', charge: '4711' }]]],
    [['e'], [['gewicht', { kg: 30 }]]],
  ]);
  // Unbekannte Nummer: Rückfrage; ohne „und“ bleibt sie mit den übrigen Zahlen als Notiz sichtbar
  const u = n('Volk 1 2 3 und 9 behandelt');
  assert.deepEqual([u.volkIds, u.unbekannteVoelker], [['a', 'b', 'c'], ['9']]);
  const v = n('Volk 1 2 9 behandelt');
  assert.deepEqual([v.volkIds, v.felder.notiz], [['a'], '2 9']);
});

test('„wiegen“ als Gewichtswort; mehrere Völker ohne „je“ nach M4', () => {
  const e = n('Volk 1 2 und 3 wiegen 30 Kilo');
  assert.deepEqual([e.aktion, e.typ, e.volkIds, e.felder], ['erfassen', 'gewicht', ['a', 'b', 'c'], { kg: 30 }]);
  const r = n('Volk 1 2 und 3 wiegen 30 Kilo. Volk 4 Königin gesehen');
  assert.deepEqual(kurz(r), [[['a'], [['gewicht', {}]]], [['b'], [['gewicht', {}]]], [['c'], [['gewicht', {}]]], [['d'], [['durchsicht', { koeniginGesehen: true }]]]]);
  assert.equal(r.abschnitte[1].eintraege[0].hinweis, 'Wert für Volk 2 fehlt (gesagt: 30 kg für Volk 1, 2 und 3).');
  assert.deepEqual(kurz(n('Volk 1 und 2 wiegen je 30 Kilo. Volk 3 Königin gesehen'))[0], [['a', 'b'], [['gewicht', { kg: 30 }]]]);
  const je = n('Volk 1 und 2 wiegen je 30 Kilo');
  assert.deepEqual([je.typ, je.volkIds, je.felder], ['gewicht', ['a', 'b'], { kg: 30 }]);
  assert.equal(n('Volk 3 wiegen').aktion, 'unbekannt');
});

test('Volkliste ohne Satzzeichen: Zahl vor Mengen- und Zeitwort bleibt Messwert', () => {
  const r = (s) => { const x = n(s); return [x.volkIds, x.typ, x.felder]; };
  assert.deepEqual(r('Volk 1 2 Brutwaben'), [['a'], 'durchsicht', { brutwaben: 2 }]);
  assert.deepEqual(r('Volk 3 12 Milben in 3 Tagen'), [['c'], 'varroa', { methode: 'gemuell', milben: 12, tage: 3 }]);
  assert.deepEqual(r('Volk 2 wiegt 30 Kilo, nee, 31'), [['b'], 'gewicht', { kg: 31 }]);
  assert.deepEqual(r('Volk 1 2 Liter Zuckerwasser'), [['a'], 'fuetterung', { menge: 2.6, futterart: 'Zuckerlösung 3:2' }]);
  assert.deepEqual(kurz(n('Volk 2 5 Kilo Zucker')), [[['b'], [['fuetterung', { menge: 5, notiz: 'Zucker' }]]]]);
  for (const [s, ids] of [['Volk 2 28 Kilo', ['b']], ['Volk 1 morgen 8 Uhr', ['a']]]) {
    const x = n(s);
    assert.deepEqual([x.aktion, x.volkIds], ['unbekannt', ids], s);
  }
});

test('Faulbrut-Zeichen im Einzelpfad: „fadenziehend“ setzt den Verdacht, Speichern nur im Formular', () => {
  const r = n('Volk 3 fadenziehend, Königin gesehen');
  assert.equal(r.aktion, 'erfassen');
  assert.ok(r.felder.krankheit.includes('faulbrut_verdacht'));
  assert.ok(nurImFormular(r));
  const nein = n('Volk 3 nicht fadenziehend, Königin gesehen');
  assert.ok(!(nein.felder.krankheit || []).includes('faulbrut_verdacht'));
});

test('Diktat aus der Praxis: nur die Art erkannt – der ganze Wortlaut wird die Notiz, nicht lauter Bruchstücke', () => {
  const r = n('Heute Kontrolle bei den Völkern gemacht. Alle Völker haben gutes Gewicht, Milbenfall nicht kontrolliert.');
  assert.equal(r.aktion, 'mehrere');
  assert.deepEqual(kurz(r), [[['a', 'b', 'c', 'd', 'e'], [['durchsicht',
    { notiz: 'Heute Kontrolle bei den Völkern gemacht. Alle Völker haben gutes Gewicht, Milbenfall nicht kontrolliert' }]]]]);
  // Mit erkannten Feldern bleibt es bei den Resten (die Felder sagen schon das Wesentliche)
  const mit = n('Volk 1 Königin gesehen, ruhig, schöne Brut');
  assert.ok(mit.felder.koeniginGesehen);
  assert.ok(!/Königin gesehen/.test(mit.felder.notiz || ''));
});

test('Diktat aus der Praxis: „Zuckersirup“ ist die Futterart Sirup, keine Notiz', () => {
  const r = n('Alle Völker heute mit 5 kg Zuckersirup gefüttert.');
  assert.equal(r.typ, 'fuetterung');
  assert.deepEqual(r.felder, { menge: 5, futterart: 'Sirup (Invertzucker)' });
  for (const s of ['Volk 1 3 Kilo Apiinvert gefüttert', 'Volk 1 3 Kilo Futtersirup gefüttert', 'Volk 1 3 Kilo Invertzucker gefüttert']) {
    assert.equal(n(s).felder.futterart, 'Sirup (Invertzucker)', s);
  }
});
