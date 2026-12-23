import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { volkNeuBefehl } from '../imker-app/js/volkneu.js';
import { parseBefehl, zahlenNormalisieren, BEISPIELE } from '../imker-app/js/sprachbefehle.js';

const voelker = [
  { id: 'a', nummer: '1', status: 'aktiv' },
  { id: 'b', nummer: '2', status: 'aktiv' },
  { id: 'c', nummer: '3', name: 'Berta', status: 'aktiv' },
  { id: 'd', nummer: '4', status: 'aktiv' },
  { id: 'e', nummer: '5', status: 'aktiv' },
  { id: 'x', nummer: '9', status: 'aufgeloest' },
];
const ctx = { voelker, heute: '2026-05-12' };
const p = (s, extra = {}) => parseBefehl(s, { ...ctx, ...extra });

test('Zahlwörter', () => {
  assert.equal(zahlenNormalisieren('acht Waben'), '8 Waben');
  assert.equal(zahlenNormalisieren('einundzwanzig Milben'), '21 Milben');
  assert.equal(zahlenNormalisieren('zweieinhalb Kilo'), '2.5 Kilo');
  assert.equal(zahlenNormalisieren('Wassergehalt 17,2'), 'Wassergehalt 17.2');
  assert.equal(zahlenNormalisieren('drei komma fünf'), '3.5');
});

test('Volle Durchsicht per Sprache', () => {
  const r = p('Durchsicht Volk 3, Königin gesehen, Stifte, acht Waben besetzt, fünf Brutwaben, Futter ausreichend, sanft');
  assert.equal(r.aktion, 'erfassen');
  assert.equal(r.typ, 'durchsicht');
  assert.deepEqual(r.volkIds, ['c']);
  assert.equal(r.felder.koeniginGesehen, true);
  assert.equal(r.felder.stifte, true);
  assert.equal(r.felder.besetzteWaben, 8);
  assert.equal(r.felder.brutwaben, 5);
  assert.equal(r.felder.futter, 'ausreichend');
  assert.equal(r.felder.sanftmut, 3);
});

test('Komma nach der Volknummer wird nicht zur Dezimalzahl', () => {
  const r = p('Volk 3, 5 Brutwaben');
  assert.deepEqual(r.volkIds, ['c']);
  assert.equal(r.felder.brutwaben, 5);
});

test('Volk per Name', () => {
  assert.deepEqual(p('Durchsicht Volk Berta Futter knapp').volkIds, ['c']);
});

test('Schwarmzellen und Maßnahmen', () => {
  const r = p('Volk 2 verdeckelte Weiselzellen, Zwischenableger gebildet');
  assert.equal(r.typ, 'durchsicht');
  assert.equal(r.felder.weiselzellen, 'verdeckelt');
  assert.deepEqual(r.felder.massnahmen, ['zwischenableger']);
});

test('Zellen gebrochen ist eine Maßnahme, keine neue Zelle', () => {
  const r = p('Volk 1 Schwarmzellen gebrochen');
  assert.deepEqual(r.felder.massnahmen, ['weiselzellen_gebrochen']);
  assert.equal(r.felder.weiselzellen, undefined);
});

test('Negationen', () => {
  const r = p('Volk 1 Königin nicht gesehen, keine Stifte, keine offene Brut, keine Weiselzellen');
  assert.equal(r.felder.koeniginGesehen, false);
  assert.equal(r.felder.stifte, false);
  assert.equal(r.felder.offeneBrut, false);
  assert.equal(r.felder.weiselzellen, 'keine');
});

test('Notiz bleibt im Wortlaut erhalten', () => {
  const r = p('Volk 1 Honigraum aufgesetzt, Notiz ein bisschen nervös heute');
  assert.deepEqual(r.felder.massnahmen, ['honigraum_auf']);
  assert.equal(r.felder.notiz, 'Ein bisschen nervös heute');
  assert.equal(r.felder.sanftmut, undefined);
});

test('Reine Notiz mit Volk am Anfang', () => {
  const r = p('Notiz Volk 1: Beutendeckel undicht');
  assert.equal(r.typ, 'notiz');
  assert.deepEqual(r.volkIds, ['a']);
  assert.equal(r.felder.text, 'Beutendeckel undicht');
});

test('Varroa Gemülldiagnose', () => {
  const r = p('Varroa Volk 1: 24 Milben in 3 Tagen');
  assert.equal(r.typ, 'varroa');
  assert.equal(r.felder.methode, 'gemuell');
  assert.equal(r.felder.milben, 24);
  assert.equal(r.felder.tage, 3);
});

test('Varroa Puderzucker', () => {
  const r = p('Puderzucker Volk vier: sieben Milben');
  assert.equal(r.typ, 'varroa');
  assert.equal(r.felder.methode, 'puderzucker');
  assert.equal(r.felder.milben, 7);
  assert.deepEqual(r.volkIds, ['d']);
});

test('Milbenfall nach Behandlung ist Diagnose, keine Behandlung', () => {
  const r = p('Volk 2 Milbenfall nach Behandlung 120 Milben in 2 Tagen');
  assert.equal(r.typ, 'varroa');
  assert.equal(r.felder.methode, 'nachbehandlung');
});

test('Behandlung mit Arzneimittel', () => {
  const r = p('Volk 5 mit Ameisensäure behandelt, Verdunster, 130 ml');
  assert.equal(r.typ, 'behandlung');
  assert.equal(r.felder.art, 'arzneimittel');
  assert.equal(r.felder.wirkstoff, 'Ameisensäure');
  assert.equal(r.felder.anwendung, 'Verdunster');
  assert.equal(r.felder.menge, 130);
  assert.equal(r.felder.einheit, 'ml');
});

test('Varroabehandlung ohne Mittel ist Behandlung', () => {
  assert.equal(p('Varroabehandlung Volk 3 mit Oxalsäure träufeln').typ, 'behandlung');
});

test('Biotechnische Behandlung', () => {
  const r = p('Volk 1 totale Brutentnahme');
  assert.equal(r.typ, 'behandlung');
  assert.equal(r.felder.art, 'biotechnisch');
  assert.equal(r.felder.verfahren, 'brutentnahme');
});

test('Fütterung aller aktiven Völker, Liter in kg', () => {
  const r = p('Alle Völker mit 5 Liter Zuckerwasser gefüttert');
  assert.equal(r.typ, 'fuetterung');
  assert.equal(r.alle, true);
  assert.deepEqual(r.volkIds, ['a', 'b', 'c', 'd', 'e']);
  assert.equal(r.felder.menge, 6.5);
  assert.equal(r.felder.futterart, 'Zuckerlösung 3:2');
});

test('Ernte', () => {
  const r = p('Ernte Volk 2, 14 Kilo Raps, Wassergehalt 17,2');
  assert.equal(r.typ, 'ernte');
  assert.equal(r.felder.menge, 14);
  assert.equal(r.felder.sorte, 'Raps');
  assert.equal(r.felder.wassergehalt, 17.2);
});

test('Erinnerung mit Frist und Volk', () => {
  const r = p('Erinnere mich in 7 Tagen an Schwarmkontrolle Volk 3');
  assert.equal(r.aktion, 'aufgabe');
  assert.equal(r.aufgabe.titel, 'Schwarmkontrolle');
  assert.equal(r.aufgabe.faellig, '2026-05-19');
  assert.deepEqual(r.volkIds, ['c']);
});

test('Erinnerung behält Groß-/Kleinschreibung', () => {
  const r = p('Aufgabe morgen Mittelwände und Futterteig kaufen');
  assert.equal(r.aufgabe.titel, 'Mittelwände und Futterteig kaufen');
  assert.equal(r.aufgabe.faellig, '2026-05-13');
});

test('Erinnerung am Wochentag', () => {
  // 12.05.2026 ist ein Dienstag
  assert.equal(p('Erinnere mich am Samstag an Honig abfüllen').aufgabe.faellig, '2026-05-16');
  assert.equal(p('Erinnere mich am Dienstag an Wachs schmelzen').aufgabe.faellig, '2026-05-19');
});

test('Gestern', () => {
  assert.equal(p('Durchsicht gestern Volk 1 Futter knapp').datum, '2026-05-11');
});

test('Navigation', () => {
  assert.deepEqual(p('Öffne Volk 4'), { aktion: 'navigiere', ziel: '/volk/d', text: 'Öffne Volk 4' });
  assert.equal(p('Zeige Aufgaben').ziel, '/aufgaben');
  assert.equal(p('Übersicht').ziel, '/heute');
  assert.equal(p('Volk 2').ziel, '/volk/b');
});

test('Kontext: Volk der aktuellen Seite', () => {
  assert.deepEqual(p('Futter knapp', { volkId: 'b' }).volkIds, ['b']);
});

test('Formular-Diktat', () => {
  const r = p('acht Waben, Königin gesehen und speichern', { formular: 'durchsicht' });
  assert.equal(r.aktion, 'felder');
  assert.equal(r.speichern, true);
  assert.equal(r.felder.besetzteWaben, 8);
  assert.equal(p('fertig', { formular: 'durchsicht' }).aktion, 'stopp');
  assert.equal(p('Speichern.', { formular: 'durchsicht' }).aktion, 'speichern');
  const v = p('dreißig Milben', { formular: 'varroa' });
  assert.equal(v.felder.milben, 30);
  assert.equal(v.felder.methode, undefined);
});

test('Alle Beispielsätze werden verstanden', () => {
  for (const g of BEISPIELE) {
    for (const s of g.saetze) {
      // „Neues Volk …“ erkennt nachrichtDeuten vor parseBefehl (volkneu.js)
      const r = volkNeuBefehl(s, ctx) || p(s);
      assert.notEqual(r.aktion, 'unbekannt', s);
      if (r.aktion === 'erfassen') assert.ok(r.volkIds.length, `kein Volk: ${s}`);
    }
  }
});

test('Unverständliches', () => {
  assert.equal(p('Wie ist das Wetter').aktion, 'unbekannt');
});

describe('Volkbezug', () => {
  const vs = [
    { id: 'a', nummer: '1', standId: 'hg', status: 'aktiv' },
    { id: 'b', nummer: '2', standId: 'hg', status: 'aktiv' },
    { id: 'c', nummer: '3', standId: 'hg', status: 'aktiv' },
    { id: 'd', nummer: '4', standId: 'ow', status: 'aktiv' },
    { id: 'e', nummer: '5', standId: 'ow', status: 'aktiv' },
    { id: 'k', nummer: '10', standId: 'ow', status: 'aktiv' },
  ];
  const staende = [{ id: 'hg', name: 'Hausgarten' }, { id: 'ow', name: 'Obstwiese' }];
  const q = (s, extra = {}) => parseBefehl(s, { voelker: vs, staende, heute: '2026-05-12', ...extra });

  test('Volknummer wird nicht als Milbenzahl gelesen', () => {
    const r = q('Varroa Volk 2 Milben 30 in 3 Tagen');
    assert.deepEqual(r.volkIds, ['b']);
    assert.equal(r.felder.milben, 30);
    assert.equal(r.felder.tage, 3);
    assert.equal(q('Varroa Volk 2 Milben 14').felder.milben, 14);
  });

  test('Volknummer wird nicht als Waben-, Gassen- oder Mengenwert gelesen', () => {
    assert.equal(q('Volk 3 Brutwaben 4').felder.brutwaben, 4);
    assert.equal(q('Durchsicht Volk 10 Gassen 7').felder.besetzteWaben, 7);
    assert.equal(q('Volk 2 Wabengassen 9').felder.besetzteWaben, 9);
    assert.equal(q('Ernte Volk 2 Waben 8').felder.waben, 8);
    assert.equal(q('Fütterung Volk 2 Kilo 5').felder.menge, 5);
  });

  test('Beide Reihenfolgen im selben Satz', () => {
    const r = q('Volk 1 Gassen 7 Brutwaben 4');
    assert.equal(r.felder.besetzteWaben, 7);
    assert.equal(r.felder.brutwaben, 4);
    const s = q('Volk 1 acht Waben fünf Brutwaben');
    assert.equal(s.felder.besetzteWaben, 8);
    assert.equal(s.felder.brutwaben, 5);
    assert.equal(q('Volk 2 14 Milben').felder.milben, 14);
    assert.equal(q('Varroa Volk 1 Milben 24 Tage 3').felder.tage, 3);
  });

  test('Brut entnommen setzt keine Brutwabenzahl', () => {
    const r = q('Volk 2 Brut entnommen');
    assert.equal(r.felder.brutwaben, undefined);
    assert.deepEqual(r.felder.massnahmen, ['brutwaben_entnommen']);
  });

  test('Völkerlisten mit Komma und Leerzeichen', () => {
    for (const s of ['Völker 1, 2 und 3 gefüttert 2 Liter', 'Völker 1,2,3 gefüttert 2 Liter', 'Völker 1 2 und 3 gefüttert 2 Liter', 'Völker 1,2 und 3 gefüttert 2 Liter']) {
      const r = q(s);
      assert.deepEqual(r.volkIds, ['a', 'b', 'c'], s);
      assert.equal(r.felder.menge, 2.6, s);
    }
    assert.deepEqual(q('Völker 1, 2 und 3 mit Ameisensäure behandelt').volkIds, ['a', 'b', 'c']);
    assert.deepEqual(q('Völker 1 und 2 5 kg gefüttert').volkIds, ['a', 'b']);
    assert.equal(q('Völker 1 und 2 5 kg gefüttert').felder.menge, 5);
  });

  test('Volk Nummer, Milbenfall, Rähmchen, sanftmütig', () => {
    assert.deepEqual(q('Durchsicht Volk Nummer 3 Futter knapp').volkIds, ['c']);
    assert.deepEqual(q('Durchsicht Volk Nr. 3 Futter knapp').volkIds, ['c']);
    assert.equal(q('Varroa Volk 2 Milbenfall 12 in 3 Tagen').felder.milben, 12);
    const r = q('Volk 1 acht Rähmchen besetzt');
    assert.equal(r.typ, 'durchsicht');
    assert.equal(r.felder.besetzteWaben, 8);
    assert.equal(q('Volk 1 sanftmütig').felder.sanftmut, 4);
  });

  test('Alle am Stand', () => {
    assert.deepEqual(q('Hausgarten alle am Stand mit Formivar behandelt').volkIds, ['a', 'b', 'c']);
    assert.deepEqual(q('alle am Stand Obstwiese gefüttert 3 kg').volkIds, ['d', 'e', 'k']);
    assert.deepEqual(q('alle im Hausgarten gefüttert 3 kg').volkIds, ['a', 'b', 'c']);
    assert.deepEqual(q('alle am Stand gefüttert 3 kg', { volkId: 'e' }).volkIds, ['d', 'e', 'k']);
    assert.deepEqual(q('alle am Stand gefüttert 3 kg').volkIds, []);
    const r = q('Alle Völker mit 5 Liter Zuckerwasser gefüttert');
    assert.equal(r.alle, true);
    assert.equal(r.volkIds.length, 6);
  });

  test('Unbekannte Volknummer wird gemeldet und nicht als Wert gelesen', () => {
    const r = q('Volk 7 Durchsicht Königin gesehen');
    assert.deepEqual(r.volkIds, []);
    assert.deepEqual(r.unbekannteVoelker, ['7']);
    assert.equal(r.felder.koeniginGesehen, true);
  });
});

describe('Rückfall & Datum', () => {
  test('Unverstandener Satz mit Volk navigiert nicht stumm', () => {
    for (const s of ['Volk 3 tot', 'Volk 2 ist eingegangen', 'neue Königin Volk 3']) {
      const r = p(s);
      assert.equal(r.aktion, 'unbekannt', s);
      assert.equal(r.hinweis, 'volk-ohne-art', s);
      assert.ok(r.volkIds.length, s);
    }
    assert.notEqual(p('Volk 1 acht Rähmchen besetzt').aktion, 'navigiere');
    assert.deepEqual(p('Volk 7 tot').unbekannteVoelker, ['7']);
  });

  test('Reine Nennung oder ausdrückliches Verb navigiert', () => {
    assert.equal(p('Volk 3').ziel, '/volk/c');
    assert.equal(p('öffne Volk 3').ziel, '/volk/c');
    assert.equal(p('Zeige Volk Berta').ziel, '/volk/c');
  });

  test('Kalenderdatum in Erinnerungen', () => {
    const r = p('Erinnere mich am 20. Oktober an Varroakontrolle');
    assert.equal(r.aufgabe.faellig, '2026-10-20');
    assert.equal(r.aufgabe.titel, 'Varroakontrolle');
    const s = p('Erinnerung Volk 2 Futter wiegen am 20. Oktober', { heute: '2026-10-06' });
    assert.equal(s.aufgabe.faellig, '2026-10-20');
    assert.equal(s.aufgabe.titel, 'Futter wiegen');
    assert.deepEqual(s.volkIds, ['b']);
    assert.equal(p('Aufgabe 20.10. Gläser kaufen').aufgabe.faellig, '2026-10-20');
    assert.equal(p('Aufgabe 20.10.2027 Gläser kaufen').aufgabe.faellig, '2027-10-20');
    assert.equal(p('Aufgabe 20.10. Gläser kaufen').aufgabe.titel, 'Gläser kaufen');
    // Datum ohne Jahr, das schon vorbei ist → nächstes Jahr
    assert.equal(p('Erinnere mich am 5. Mai an Ableger').aufgabe.faellig, '2027-05-05');
  });

  test('Ohne erkanntes Datum kein stilles „morgen“', () => {
    const r = p('Erinnerung Volk 2 Beute reparieren');
    assert.equal(r.aufgabe.faellig, null);
    assert.equal(r.aufgabe.faelligUnsicher, true);
    assert.equal(r.aufgabe.titel, 'Beute reparieren');
    assert.equal(p('Erinnere mich morgen an Gläser').aufgabe.faelligUnsicher, undefined);
  });

  test('Navigationsziele', () => {
    assert.equal(p('Öffne Einstellungen').ziel, '/einstellungen');
    assert.equal(p('Zeige Sprachbefehle').ziel, '/sprache');
    assert.equal(p('Hilfe').ziel, '/sprache');
    assert.equal(p('Zeige Daten').ziel, '/daten');
  });

  test('Steuerwörter im Formular', () => {
    const f = { formular: 'durchsicht' };
    assert.equal(p('nächstes Volk', f).aktion, 'weiter');
    assert.equal(p('weiter', f).aktion, 'weiter');
    assert.equal(p('speichern und weiter', f).aktion, 'weiter');
    assert.equal(p('überspringen', f).aktion, 'ueberspringen');
    assert.equal(p('nächstes ohne speichern', f).aktion, 'ueberspringen');
    assert.equal(p('Rundgang beenden', f).aktion, 'rundgangEnde');
    const z = p('zurück zu Volk 2', f);
    assert.equal(z.aktion, 'zurueckZu');
    assert.deepEqual(z.volkIds, ['b']);
    assert.equal(p('Königin gesehen und speichern', f).speichern, true);
  });

  test('Standrundgang per Sprache', () => {
    const staende = [{ id: 's1', name: 'Hausgarten' }, { id: 's2', name: 'Obstwiese' }, { id: 's3', name: 'Obstwiese Nord' }];
    const vs = [{ id: 'a', nummer: '1', standId: 's1' }, { id: 'b', nummer: '2', standId: 's2', status: 'aktiv' }, { id: 'c', nummer: '3', standId: 's3', status: 'aufgeloest' }];
    const q = (s) => p(s, { voelker: vs, staende });
    assert.deepEqual([q('Rundgang Hausgarten').aktion, q('Rundgang Hausgarten').ziel], ['navigiere', '/rundgang/s1?freihand']);
    assert.equal(q('Starte den Rundgang Obstwiese').ziel, '/rundgang/s2?freihand');
    assert.equal(q('Standrundgang am Hausgarten freihändig').ziel, '/rundgang/s1?freihand');
    assert.equal(q('Rundgang starten Hausgarten').ziel, '/rundgang/s1?freihand');
    // der längere Standname gewinnt
    assert.equal(q('Rundgang Obstwiese Nord').ziel, '/rundgang/s3?freihand');
    // ohne Standname: Standwahl – außer es gibt nur einen Stand mit aktiven Völkern
    assert.equal(q('Rundgang').ziel, '/rundgang');
    assert.equal(q('Rundgang Bahndamm').ziel, '/rundgang');
    assert.equal(p('Rundgang', { voelker: vs.slice(0, 1), staende }).ziel, '/rundgang/s1?freihand');
    // „Rundgang beenden“ ist nur im Formular ein Steuerwort und startet keinen Rundgang
    assert.notEqual(q('Rundgang beenden').aktion, 'navigiere');
    // im offenen Formular kein Seitenwechsel
    assert.equal(p('Rundgang Hausgarten', { voelker: vs, staende, formular: 'durchsicht' }).aktion, 'felder');
    // „Stände“ bleibt die Navigation zur Standliste
    assert.equal(q('Zeige Stände').ziel, '/staende');
  });
});

describe('Typ & Präparat', () => {
  test('Diagnose mit „Behandlung nötig“ bleibt Varroa-Diagnose', () => {
    const r = p('Volk 3 Gemülldiagnose 12 Milben, Behandlung mit Ameisensäure nötig');
    assert.equal(r.typ, 'varroa');
    assert.equal(r.felder.milben, 12);
    assert.equal(r.hinweis, 'behandlung-geplant');
  });

  test('Geplante Behandlung ohne Diagnose ist eine Notiz', () => {
    for (const s of ['Volk 2 Behandlung geplant', 'Volk 2 muss behandelt werden']) {
      const r = p(s);
      assert.equal(r.typ, 'notiz', s);
      assert.equal(r.hinweis, 'behandlung-geplant', s);
      assert.equal(r.felder.text, s);
    }
  });

  test('Wirkstoff ohne erfundenes Präparat', () => {
    const r = p('Volk 3 mit Ameisensäure behandelt');
    assert.equal(r.typ, 'behandlung');
    assert.equal(r.felder.wirkstoff, 'Ameisensäure');
    assert.equal(r.felder.mittel, undefined);
    const o = p('Volk 2 Oxalsäure geträufelt 30 ml');
    assert.equal(o.felder.wirkstoff, 'Oxalsäure');
    assert.equal(o.felder.mittel, undefined);
    assert.equal(o.felder.menge, 30);
    assert.equal(o.felder.einheit, 'ml');
    const f = p('Volk 1 Formivar eingesetzt');
    assert.equal(f.felder.mittel, undefined);
    assert.equal(f.felder.wirkstoff, 'Ameisensäure');
  });

  test('Eindeutiger Handelsname setzt das Präparat', () => {
    assert.equal(p('Volk 1 Formivar 60 eingesetzt').felder.mittel, 'Formivar 60');
    assert.equal(p('Volk 1 Formivar 85 eingesetzt').felder.mittel, 'Formivar 85');
    const r = p('Volk 1 Oxybee geträufelt');
    assert.equal(r.felder.mittel, 'Oxybee');
    assert.equal(r.felder.wirkstoff, 'Oxalsäure');
  });

  test('Menge je Wabe geht nicht verloren', () => {
    const r = p('Volk 3 Ameisensäure behandelt 2 ml pro Wabe');
    assert.equal(r.felder.menge, 2);
    assert.equal(r.felder.mengeBezug, 'wabe');
    assert.match(r.felder.notiz, /je Wabe/);
  });

  test('Erfolgskontrolle nach Behandlung bleibt Varroa', () => {
    const r = p('Varroa nach der Behandlung Volk 2 40 Milben');
    assert.equal(r.typ, 'varroa');
    assert.equal(r.felder.methode, 'nachbehandlung');
    assert.equal(r.felder.milben, 40);
  });
});

describe('Nachbesserung nach der Prüfung', () => {
  test('Unbekanntes Volk ersetzt nicht still das Kontext-Volk', () => {
    const r = p('Varroa Volk 7 Milben 30 in 3 Tagen', { volkId: 'c' });
    assert.equal(r.typ, 'varroa');
    assert.deepEqual(r.volkIds, []);
    assert.deepEqual(r.unbekannteVoelker, ['7']);
    assert.equal(r.felder.milben, 30);
    // ohne Volknennung gilt weiter das Kontext-Volk
    assert.deepEqual(p('Varroa Milben 30 in 3 Tagen', { volkId: 'c' }).volkIds, ['c']);
  });

  test('Unbekannte Nummer in einer Völkerliste wird gemeldet', () => {
    const r = p('Völker 1, 2 und 7 gefüttert 5 kg');
    assert.deepEqual(r.volkIds, ['a', 'b']);
    assert.deepEqual(r.unbekannteVoelker, ['7']);
    assert.equal(r.felder.menge, 5);
  });

  test('Listenzahl vor einem Wert-Wort bleibt Messwert', () => {
    const d = p('Durchsicht Volk 3 und 8 Waben besetzt');
    assert.deepEqual(d.volkIds, ['c']);
    assert.equal(d.felder.besetzteWaben, 8);
    assert.equal(d.unbekannteVoelker, undefined);
    const b = p('Volk 3 und 5 Brutwaben');
    assert.equal(b.typ, 'durchsicht');
    assert.deepEqual(b.volkIds, ['c']);
    assert.equal(b.felder.brutwaben, 5);
    const f = p('Völker 1, 2, 5 Kilo gefüttert');
    assert.deepEqual(f.volkIds, ['a', 'b']);
    assert.equal(f.felder.menge, 5);
    // Wert-Wort mit eigener Zahl dahinter: die Liste bleibt
    const v = p('Varroa Völker 1 und 2 Milben 30');
    assert.deepEqual(v.volkIds, ['a', 'b']);
    assert.equal(v.felder.milben, 30);
  });

  test('Durchgeführte Behandlung mit Nachsatz „nötig“ bleibt Behandlung', () => {
    const r = p('Volk 2 mit Oxalsäure behandelt, Wiederholung nötig');
    assert.equal(r.typ, 'behandlung');
    assert.equal(r.felder.wirkstoff, 'Oxalsäure');
    assert.equal(r.felder.notiz, 'Wiederholung nötig');
    const a = p('Volk 2 Ameisensäure behandelt, muss in 7 Tagen wiederholt werden');
    assert.equal(a.typ, 'behandlung');
    assert.equal(a.felder.wirkstoff, 'Ameisensäure');
    assert.match(a.felder.notiz, /7 Tagen wiederholt/);
    assert.equal(a.felder.bis, undefined);
    assert.equal(p('Volk 2 Oxalsäure behandelt Wiederholung nötig').felder.notiz, 'Wiederholung nötig');
    // ohne durchgeführte Behandlung weiter Notiz bzw. Varroa
    assert.equal(p('Volk 2 muss behandelt werden').typ, 'notiz');
    assert.equal(p('Volk 2 Behandlung nötig').typ, 'notiz');
    assert.equal(p('Varroa Volk 2 40 Milben in 3 Tagen, Behandlung nötig').typ, 'varroa');
  });

  test('Api-Bioxal und ApiLife Var in allen Schreibweisen', () => {
    for (const s of ['Volk 2 Api-Bioxal geträufelt', 'Volk 2 mit Api-Bioxal behandelt', 'Volk 2 mit Api Bioxal behandelt', 'Volk 2 Bioxal geträufelt']) {
      const r = p(s);
      assert.equal(r.typ, 'behandlung', s);
      assert.equal(r.felder.mittel, 'Api-Bioxal', s);
      assert.equal(r.felder.wirkstoff, 'Oxalsäure', s);
    }
    const l = p('Volk 2 Apilife Var eingelegt');
    assert.equal(l.typ, 'behandlung');
    assert.equal(l.felder.mittel, 'ApiLife Var');
    assert.equal(l.felder.wirkstoff, 'Thymol');
  });
});

test('Erinnerung: „Völker“ ohne Nummer ist Teil des Titels', () => {
  let r = p('Erinnerung Völker wiegen am 20. Oktober');
  assert.equal(r.aufgabe.titel, 'Völker wiegen');
  assert.equal(r.aufgabe.faellig, '2026-10-20');
  assert.deepEqual(r.volkIds, []);
  r = p('Erinnerung alle Völker einfüttern morgen');
  assert.equal(r.aufgabe.titel, 'Einfüttern');
  assert.equal(r.alle, true);
  r = p('Erinnerung am 5.3. Völker wiegen');
  assert.equal(r.aufgabe.titel, 'Völker wiegen');
  // Nummern und bekannte Namen werden weiterhin entfernt
  r = p('Erinnere mich am Montag an Winterbehandlung Völker 1, 2 und 3');
  assert.equal(r.aufgabe.titel, 'Winterbehandlung');
  assert.deepEqual(r.volkIds, ['a', 'b', 'c']);
  r = p('Erinnerung Volk Berta wiegen morgen');
  assert.equal(r.aufgabe.titel, 'Wiegen');
  assert.deepEqual(r.volkIds, ['c']);
});

test('Datum mit Ordinalzahlwort (Whisper)', () => {
  const r = p('Erinnere mich am zwanzigsten Oktober an die Wintereinfütterung');
  assert.equal(r.aufgabe.faellig, '2026-10-20');
  assert.equal(r.aufgabe.titel, 'Wintereinfütterung');
  assert.equal(p('Erinnerung am ersten März Völker wiegen').aufgabe.faellig, '2027-03-01');
  assert.equal(p('Erinnerung am einunddreißigsten Mai Ernte').aufgabe.faellig, '2026-05-31');
  // „erste Wabe“ ohne Monat bleibt ein Wort
  assert.equal(p('Durchsicht Volk 1 erste Wabe leer').felder.besetzteWaben, undefined);
});

test('Notiz: Text sichtbar, Volklisten', () => {
  const r = p('Notiz Völker 1, 2 und 3: Mäusegitter angebracht');
  assert.deepEqual(r.volkIds, ['a', 'b', 'c']);
  assert.equal(r.felder.text, 'Mäusegitter angebracht');
  assert.deepEqual(r.erkannt, ['Notiz: „Mäusegitter angebracht“']);
  assert.deepEqual(p('Notiz Volk 1: Beutendeckel undicht').erkannt, ['Notiz: „Beutendeckel undicht“']);
  assert.deepEqual(p('Königin gesehen Notiz sehr ruhig', { formular: 'durchsicht' }).erkannt, ['Königin gesehen', 'Notiz: „Sehr ruhig“']);
});

test('Varroa mit „Behandlung nötig“: Nachsatz als Notiz und Erinnerungsvorschlag', () => {
  const r = p('Volk 3 Gemülldiagnose 12 Milben in 3 Tagen, Behandlung mit Ameisensäure nötig');
  assert.equal(r.typ, 'varroa');
  assert.equal(r.felder.milben, 12);
  assert.equal(r.felder.tage, 3);
  assert.equal(r.felder.notiz, 'Behandlung mit Ameisensäure nötig');
  assert.equal(r.behandlungPlanen, 'Behandlung mit Ameisensäure nötig');
});

test('Behandlung: Anwendungsart auch als Partizip', () => {
  assert.equal(p('Volk 2 mit Oxuvar geträufelt').felder.anwendung, 'Träufeln');
  assert.equal(p('Volk 1 mit Oxuvar gesprüht, Charge X1').felder.anwendung, 'Sprühen');
  assert.equal(p('Volk 1 Oxalsäure verdampft').felder.anwendung, 'Verdampfen');
  const sub = p('Volk 1 Oxalsäure sublimiert, 2,3 Gramm').felder;
  assert.deepEqual([sub.wirkstoff, sub.anwendung, sub.menge, sub.einheit], ['Oxalsäure', 'Verdampfen', 2.3, 'g']);
});

test('Navigation: Datensicherung und zurück', () => {
  assert.equal(p('Datensicherung').ziel, '/daten');
  assert.equal(p('Zurück').aktion, 'zurueck');
  assert.equal(p('geh zurück').aktion, 'zurueck');
});

test('Völkerbereiche „1 bis 4“ / „2–3“ gehen nicht still verloren', () => {
  assert.deepEqual(p('Fütterung Völker 1 bis 4 je 5 Liter Sirup').volkIds, ['a', 'b', 'c', 'd']);
  assert.deepEqual(p('Fütterung Völker 2–3 5 Liter Sirup').volkIds, ['b', 'c']);
  assert.deepEqual(p('Erinnerung Völker 1 bis 3 wiegen morgen').volkIds, ['a', 'b', 'c']);
  assert.equal(p('Erinnerung Völker 1 bis 3 wiegen morgen').aufgabe.titel, 'Wiegen');
  // Mit Einheit dahinter ist es ein Messwert, kein Bereich
  const d = p('Volk 3 bis 5 Waben besetzt');
  assert.deepEqual(d.volkIds, ['c']);
  assert.equal(d.felder.besetzteWaben, 5);
});

test('Tipp ohne Spracherkennung passt zum Gerät (Samsung/Android ohne Safari-Hinweis)', async () => {
  const { erkennungTipp } = await import('../imker-app/js/sprache.js');
  const samsung = 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36';
  assert.match(erkennungTipp(samsung, false), /Chrome/);
  assert.doesNotMatch(erkennungTipp(samsung, false), /Safari|iOS/);
  assert.match(erkennungTipp('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', false), /Safari/);
  assert.match(erkennungTipp('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', true), /Safari/);
  assert.doesNotMatch(erkennungTipp('Mozilla/5.0 (X11; Linux x86_64) Firefox/130.0', false), /iOS|Safari/);
});

test('Wanderung per Sprache: „Volk 3 und 4 auf Obstwiese gewandert“', () => {
  const staende = [{ id: 'sO', name: 'Obstwiese' }, { id: 'sH', name: 'Hausgarten' }];
  const nr = (n) => voelker.find((v) => v.nummer === n).id;
  const r = p('Volk 3 und 4 auf Obstwiese gewandert', { staende });
  assert.equal(r.aktion, 'wanderung');
  assert.deepEqual(r.volkIds, [nr('3'), nr('4')]);
  assert.equal(r.standId, 'sO');
  assert.equal(r.datum, '2026-05-12');
  // Datum und zuletzt genannter Stand als Ziel; ohne Volk das Kontext-Volk
  const g = p('Volk 1 gestern vom Hausgarten auf die Obstwiese umgestellt', { staende });
  assert.deepEqual([g.aktion, g.standId, g.datum], ['wanderung', 'sO', '2026-05-11']);
  assert.deepEqual(p('auf Obstwiese gewandert', { staende, volkId: nr('2') }).volkIds, [nr('2')]);
  // Unbekannter Stand: Wanderung ohne Ziel (wird im Dialog gewählt)
  assert.equal(p('Volk 3 zum Waldrand gewandert', { staende }).standId, null);
  // Eine Durchsicht mit „umgestellt“ bleibt eine Durchsicht
  assert.equal(p('Durchsicht Volk 3, Honigraum umgestellt', { staende }).typ, 'durchsicht');
});

// NEU-04: Brutbild und Krankheitszeichen per Sprache
test('Krankheitszeichen und Brutbild per Sprache', async () => {
  const { nurImFormular } = await import('../imker-app/js/sprachbefehle.js');
  const r = p('Kalkbrut gesehen Volk 1');
  assert.equal(r.aktion, 'erfassen');
  assert.equal(r.typ, 'durchsicht');
  assert.deepEqual(r.volkIds, ['a']);
  assert.deepEqual(r.felder.krankheit, ['kalkbrut']);
  assert.ok(r.erkannt.includes('Kalkbrut'));
  assert.equal(p('Volk 2 lückiges Brutbild').felder.brutbild, 'lueckig');
  assert.equal(p('Volk 2 geschlossenes Brutbild').felder.brutbild, 'geschlossen');
  assert.equal(p('Volk 2 Brutbild leicht lückig').felder.brutbild, 'leicht_lueckig');
  assert.deepEqual(p('Volk 2 Sackbrut, verkrüppelte Flügel, Räuberei, Wachsmotte, drohnenbrütig').felder.krankheit,
    ['sackbrut', 'verkrueppelte_fluegel', 'raeuberei', 'wachsmotte', 'drohnenbruetig']);
  // Verneint zählt nicht
  assert.equal(p('Volk 2 keine Kalkbrut, geschlossenes Brutbild').felder.krankheit, undefined);
  // Faulbrut-Verdacht: erkannt, aber das Sprach-Panel darf ihn nie direkt speichern
  const f = p('Volk 1 Faulbrutverdacht');
  assert.deepEqual(f.felder.krankheit, ['faulbrut_verdacht']);
  assert.match(nurImFormular(f), /anzeigepflichtig/);
  assert.deepEqual(p('Verdacht auf Faulbrut Volk 3').felder.krankheit, ['faulbrut_verdacht']);
  assert.equal(nurImFormular(r), null);
  // Im Formular per Diktat
  const d = p('Faulbrut-Verdacht', { formular: 'durchsicht' });
  assert.deepEqual(d.felder.krankheit, ['faulbrut_verdacht']);
});

test('Krankheitszeichen: Verneinung davor und dahinter zählt nicht als Befund', () => {
  const k = (s) => p(s).felder.krankheit;
  assert.equal(k('Durchsicht Volk 1 nicht drohnenbrütig'), undefined);
  assert.equal(k('Durchsicht Volk 1 keine Anzeichen von Kalkbrut'), undefined);
  assert.equal(k('Durchsicht Volk 1 keine Anzeichen für eine Faulbrut'), undefined);
  assert.equal(k('Durchsicht Volk 1 kein Verdacht auf Faulbrut'), undefined);
  assert.equal(k('Durchsicht Volk 1 Kalkbrut nicht gesehen'), undefined);
  assert.equal(k('Durchsicht Volk 1 Kalkbrut war nicht zu sehen'), undefined);
  assert.equal(k('Durchsicht Volk 1 Faulbrut negativ'), undefined);
  assert.equal(k('Durchsicht Volk 1 Faulbrutverdacht ausgeräumt'), undefined);
  // Die Verneinung gilt nur für ihr eigenes Zeichen
  assert.deepEqual(k('Durchsicht Volk 1 Kalkbrut, nicht drohnenbrütig'), ['kalkbrut']);
  assert.deepEqual(k('Durchsicht Volk 1 keine Stifte, Kalkbrut'), ['kalkbrut']);
  assert.deepEqual(k('Durchsicht Volk 1 keine Kalkbrut aber Sackbrut'), ['sackbrut']);
  assert.deepEqual(k('Durchsicht Volk 1 Königin gesehen, Faulbrutverdacht'), ['faulbrut_verdacht']);
});

test('Diktat-Korrektur: verneinte Krankheitszeichen wählen im Formular ab (Faulbrut nein)', () => {
  const f = { formular: 'durchsicht' };
  for (const s of ['Faulbrut nein', 'Faulbrut doch nicht', 'Faulbrut weg', 'Faulbrut entfernen', 'Faulbrut streichen', 'kein Faulbrutverdacht', 'Faulbrut-Verdacht nein', 'Faulbrut negativ']) {
    const r = p(s, f);
    assert.equal(r.felder.krankheit, undefined, s);
    assert.deepEqual(r.felder.krankheitOhne, ['faulbrut_verdacht'], s);
  }
  assert.deepEqual(p('Kalkbrut nein', f).felder, { krankheitOhne: ['kalkbrut'] });
  // Bejahte Nennung bleibt Befund, die verneinte daneben wird abgewählt
  const r = p('keine Kalkbrut aber Sackbrut', f);
  assert.deepEqual([r.felder.krankheit, r.felder.krankheitOhne], [['sackbrut'], ['kalkbrut']]);
  assert.deepEqual(p('Faulbrut', f).felder.krankheit, ['faulbrut_verdacht']);
  assert.equal(p('Faulbrut', f).felder.krankheitOhne, undefined);
  // Außerhalb des Formulars (Sprach-Panel) gibt es keine Abwahl und keine neue Eintragsart
  assert.equal(p('Durchsicht Volk 1 Faulbrut nein').felder.krankheitOhne, undefined);
  assert.equal(p('Volk 1 keine Kalkbrut').aktion, 'unbekannt');
});

test('Steuerwörter im Rundgang: weitere Formulierungen, „verwerfen“ getrennt von „abbrechen“', () => {
  const f = { formular: 'durchsicht' };
  assert.equal(p('nächste Volk', f).aktion, 'weiter');
  assert.equal(p('beende den Rundgang', f).aktion, 'rundgangEnde');
  assert.equal(p('Rundgang abbrechen', f).aktion, 'rundgangEnde');
  assert.equal(p('Standrundgang beenden', f).aktion, 'rundgangEnde');
  assert.deepEqual([p('verwerfen', f).aktion, p('verwerfen', f).verwerfen], ['abbrechen', true]);
  assert.deepEqual([p('abbrechen', f).aktion, p('abbrechen', f).verwerfen], ['abbrechen', undefined]);
  // Außerhalb des Formulars startet „Rundgang abbrechen“ keinen Rundgang
  const staende = [{ id: 's1', name: 'Hausgarten' }];
  assert.notEqual(p('Rundgang abbrechen', { staende, voelker: [{ id: 'a', nummer: '1', standId: 's1' }] }).aktion, 'navigiere');
});

test('Wanderung per Sprache: Nomen und „stellen“', () => {
  const staende = [{ id: 'sO', name: 'Obstwiese' }, { id: 'sH', name: 'Hausgarten' }];
  const w = p('Wanderung Volk 1 zur Obstwiese', { staende });
  assert.deepEqual([w.aktion, w.volkIds, w.standId], ['wanderung', ['a'], 'sO']);
  assert.deepEqual([p('Volk 1 auf die Obstwiese stellen', { staende }).aktion, p('Volk 1 auf die Obstwiese stellen', { staende }).standId], ['wanderung', 'sO']);
  assert.equal(p('Volk 2 an den Hausgarten gestellt', { staende }).standId, 'sH');
  // „gestellt“ ohne Stand ist keine Wanderung
  assert.notEqual(p('Volk 1 Schied gestellt', { staende }).aktion, 'wanderung');
  // Der Wanderungsbefehl steht in den Beispielen (Seite „Sprachbefehle“, Sprach-Panel)
  assert.ok(BEISPIELE.some((g) => g.saetze.some((s) => /gewandert/.test(s))));
});

// Folgearbeit 1: Ableger per Sprache öffnet den Dialog „Ableger bilden“ vorbelegt
test('Ableger per Sprache: „Ableger aus Volk 2, drei Brutwaben, auf Obstwiese“', () => {
  const staende = [{ id: 'sO', name: 'Obstwiese' }, { id: 'sH', name: 'Hausgarten' }];
  const r = p('Ableger aus Volk 2, drei Brutwaben, auf Obstwiese', { staende });
  assert.equal(r.aktion, 'ableger');
  assert.deepEqual([r.volkId, r.art, r.brutwaben, r.standId, r.datum], ['b', 'ableger', 3, 'sO', '2026-05-12']);
  assert.equal(r.anzahl, undefined);
  assert.equal(r.futterwaben, undefined);
  assert.equal(r.beweiselung, undefined);

  const z = p('Zwei Ableger aus Volk 2 mit je drei Brutwaben und einer Futterwabe, Nachschaffung', { staende });
  assert.deepEqual([z.aktion, z.volkId, z.anzahl, z.brutwaben, z.futterwaben, z.beweiselung], ['ableger', 'b', 2, 3, 1, 'nachschaffung']);
  assert.equal(p('Ableger von Volk 2, eine Futterwabe, gestern').futterwaben, 1);
  assert.equal(p('Ableger von Volk 2, eine Futterwabe, gestern').datum, '2026-05-11');
  assert.equal(p('Ableger aus Volk 1 vorgestern').datum, '2026-05-10');
  // Beweiselung
  assert.equal(p('Ableger aus Volk 2 mit begatteter Königin').beweiselung, 'begattet');
  assert.equal(p('Ableger aus Volk 2, begattete Königin').beweiselung, 'begattet');
  assert.equal(p('Ableger aus Volk 2, unbegattete Königin').beweiselung, 'unbegattet');
  assert.equal(p('Ableger aus Volk 2 mit reifer Zelle').beweiselung, 'reife_zelle');
  assert.equal(p('Ableger aus Volk 2, reife Weiselzelle').beweiselung, 'reife_zelle');
  assert.equal(p('Ableger aus Volk 2, Nachschaffung').beweiselung, 'nachschaffung');
  const zw = p('Zwischenableger aus Volk 1 mit der alten Königin');
  assert.deepEqual([zw.aktion, zw.art, zw.beweiselung, zw.volkId], ['ableger', 'zwischenableger', 'mutterkoenigin', 'a']);
  // Verb statt „aus“; Muttervolk aus dem Kontext (Stockkarte)
  assert.deepEqual([p('Bilde einen Ableger aus Volk 3').volkId, p('Bilde einen Ableger aus Volk 3').anzahl], ['c', 1]);
  assert.deepEqual([p('Volk 2 Ableger bilden, eine Brutwabe').aktion, p('Volk 2 Ableger bilden, eine Brutwabe').brutwaben], ['ableger', 1]);
  assert.equal(p('Ableger bilden, drei Brutwaben', { volkId: 'd' }).volkId, 'd');
  // Stand: der zuletzt genannte ist das Ziel
  assert.equal(p('Ableger aus Volk 2 vom Hausgarten auf die Obstwiese', { staende }).standId, 'sO');
  // Unbekanntes Volk / mehrere Völker: kein Muttervolk
  const u = p('Ableger aus Volk 7');
  assert.deepEqual([u.aktion, u.volkId, u.unbekannteVoelker], ['ableger', null, ['7']]);
  assert.equal(p('Ableger aus Volk 2 und 3').volkId, null);
  assert.ok(BEISPIELE.some((g) => g.saetze.some((s) => /^Ableger aus Volk/.test(s))));
});

test('Ableger per Sprache: was kein Ablegerbefehl ist', () => {
  const staende = [{ id: 'sO', name: 'Obstwiese' }];
  // Die Maßnahme „Ableger gebildet“ in einer Durchsicht bleibt eine Durchsicht
  for (const s of ['Durchsicht Volk 2, Ableger gebildet', 'Volk 2 Ableger gebildet', 'Volk 2 Zwischenableger gebildet, drei Brutwaben',
    'Durchsicht Volk 2, Ableger aus Volk 2 gemacht', 'Volk 2 Ableger gemacht, Königin gesehen']) {
    const r = p(s, { staende });
    assert.equal(r.aktion, 'erfassen', s);
    assert.equal(r.typ, 'durchsicht', s);
  }
  assert.deepEqual(p('Volk 2 Ableger gebildet').felder.massnahmen, ['ableger_gebildet']);
  // Erinnerungen, Wanderungen und Notizen mit dem Wort „Ableger“
  assert.equal(p('Erinnere mich in 9 Tagen an Ableger aus Volk 2').aktion, 'aufgabe');
  assert.equal(p('Volk 6 auf Obstwiese gewandert', { staende, voelker: [...voelker, { id: 'f', nummer: '6', status: 'aktiv' }] }).aktion, 'wanderung');
  assert.notEqual(p('Notiz Volk 2: Ableger sieht gut aus').aktion, 'ableger');
  assert.notEqual(p('Ableger Volk 2 Königin gesehen').aktion, 'ableger');
  // Im geöffneten Formular gibt es keinen Ablegerbefehl
  assert.equal(p('Ableger aus Volk 2', { formular: 'durchsicht' }).aktion, 'felder');
});

// Nachbesserung: „Ableger bilden“ am Satzende oder mit weiteren Befunden bleibt Durchsicht bzw. Varroa
test('Ableger per Sprache: mitgesprochene Befunde gehen nicht verloren', () => {
  const r1 = p('Volk 2 Futter knapp, Ableger bilden');
  assert.deepEqual([r1.aktion, r1.typ, r1.felder.futter], ['erfassen', 'durchsicht', 'knapp']);
  const r2 = p('Volk 2 Varroa 5 Milben Ableger bilden');
  assert.deepEqual([r2.aktion, r2.typ, r2.felder.milben], ['erfassen', 'varroa', 5]);
  const r3 = p('Volk 2 zehn Waben besetzt, Königin gesehen, Ableger bilden');
  assert.deepEqual([r3.aktion, r3.typ, r3.felder.koeniginGesehen, r3.felder.besetzteWaben], ['erfassen', 'durchsicht', true, 10]);
  const r4 = p('Volk 2 weiselzellen bestiftet, ableger bilden');
  assert.deepEqual([r4.aktion, r4.typ, r4.felder.weiselzellen], ['erfassen', 'durchsicht', 'bestiftet']);
  assert.notEqual(p('Volk 3 eine Brutwabe an Ableger aus Volk 2 gegeben').aktion, 'ableger');
  const r5 = p('Ableger aus Volk 2, Königin gesehen');
  assert.deepEqual([r5.aktion, r5.typ, r5.felder.koeniginGesehen], ['erfassen', 'durchsicht', true]);
  // Am Satzanfang mit Wabenzahlen bleibt es ein Ableger
  assert.equal(p('Volk 2 mach einen Ableger').aktion, 'ableger');
  assert.equal(p('Aus Volk 2 einen Ableger bilden').aktion, 'ableger');
  assert.equal(p('Gestern Ableger aus Volk 2, drei Brutwaben').datum, '2026-05-11');
});

test('Ableger per Sprache: nur reife Zellen als „reife Weiselzelle“, Ziel-Stand nach „auf“', () => {
  const staende = [{ id: 'sO', name: 'Obstwiese' }, { id: 'sH', name: 'Hausgarten' }];
  for (const s of ['Ableger aus Volk 2 mit bestifteter Weiselzelle', 'Ableger aus Volk 2 mit offener Weiselzelle', 'Ableger aus Volk 2 mit Weiselzelle']) {
    const r = p(s);
    assert.equal(r.aktion, 'ableger', s);
    assert.equal(r.beweiselung, undefined, s);
  }
  assert.equal(p('Ableger aus Volk 2 mit verdeckelter Weiselzelle').beweiselung, 'reife_zelle');
  assert.equal(p('Ableger aus Volk 2 mit schlupfreifer Zelle').beweiselung, 'reife_zelle');
  assert.equal(p('Ableger aus Volk 2 auf Obstwiese vom Hausgarten', { staende }).standId, 'sO');
  assert.equal(p('Ableger aus Volk 2 vom Hausgarten zur Obstwiese', { staende }).standId, 'sO');
  assert.equal(p('Ableger aus Volk 2 Hausgarten', { staende }).standId, 'sH');
});

test('Volkliste ohne Satzzeichen (Browser-Erkennung): „Volk 1 2 3 und 4 behandelt“', () => {
  const abcd = ['a', 'b', 'c', 'd'];
  for (const s of ['Volk 1 2 3 und 4 mit Oxalsäure behandelt', 'Volk 1 2 3 4 mit Oxalsäure behandelt', 'Völker 1 2 3 4 mit Oxalsäure behandelt']) {
    const r = p(s);
    assert.deepEqual([r.volkIds, r.typ, r.felder], [abcd, 'behandlung', { art: 'arzneimittel', wirkstoff: 'Oxalsäure' }], s);
  }
  assert.deepEqual(p('Volk eins zwei drei und vier behandelt').volkIds, abcd);
  for (const s of ['Volk 1, 2, 3 und 4 wurden behandelt', 'Völker 1, 2, 3 und 4 behandelt', 'Volk 1 Volk 2 Volk 3 und Volk 4 behandelt', 'Volk 1 bis 4 behandelt']) {
    assert.deepEqual(p(s).volkIds, abcd, s);
  }
  assert.deepEqual(p('Volk 1 und 2 und 3 behandelt').volkIds, ['a', 'b', 'c']);
  // „wiegen“ als Gewichtswort; für mehrere Völker ohne „je“ fragt die App wie bisher nach
  const w = p('Volk 1 2 und 3 wiegen 30 Kilo');
  assert.deepEqual([w.volkIds, w.typ, w.felder], [['a', 'b', 'c'], 'gewicht', { kg: 30 }]);
  const je = p('Volk 1 und 2 wiegen je 30 Kilo');
  assert.deepEqual([je.volkIds, je.typ, je.felder], [['a', 'b'], 'gewicht', { kg: 30 }]);
  assert.equal(p('Volk 3 wiegen').aktion, 'unbekannt');
  assert.equal(p('Völker wiegen').ziel, '/voelker');
  // Unbekannte Nummer in der Liste: Rückfrage statt still weg
  const u = p('Volk 1 2 3 und 7 behandelt');
  assert.deepEqual([u.volkIds, u.unbekannteVoelker], [['a', 'b', 'c'], ['7']]);
  // Notiz und Erinnerung mit Liste
  const nz = p('Notiz Volk 1 2 und 3: Mäusegitter angebracht');
  assert.deepEqual([nz.volkIds, nz.felder.text], [['a', 'b', 'c'], 'Mäusegitter angebracht']);
  const e = p('Erinnere mich Volk 1 2 und 3 morgen füttern');
  assert.deepEqual([e.volkIds, e.aufgabe.titel], [['a', 'b', 'c'], 'Füttern']);
});

test('Volkliste ohne Satzzeichen: Zahl vor Mengen- und Zeitwort bleibt Messwert', () => {
  const r = (s) => { const x = p(s); return [x.volkIds, x.typ, x.felder]; };
  assert.deepEqual(r('Volk 1 2 Brutwaben'), [['a'], 'durchsicht', { brutwaben: 2 }]);
  assert.deepEqual(r('Volk 3 12 Milben in 3 Tagen'), [['c'], 'varroa', { methode: 'gemuell', milben: 12, tage: 3 }]);
  assert.deepEqual(r('Volk 1 2 Liter Zuckerwasser'), [['a'], 'fuetterung', { menge: 2.6, futterart: 'Zuckerlösung 3:2' }]);
  assert.deepEqual(r('Volk 3, 5 Brutwaben'), [['c'], 'durchsicht', { brutwaben: 5 }]);
  for (const [s, ids] of [['Volk 2 28 Kilo', ['b']], ['Volk 2 5 Kilo Zucker', ['b']], ['Volk 2 wiegt 30 Kilo, nee, 31', ['b']],
    ['Volk 1 morgen 8 Uhr', ['a']], ['Volk 1 3. Oktober behandelt', ['a']], ['Volk 1 2,5 Kilo Futterteig gegeben', ['a']],
    ['Volk 2 3 neue Mittelwände gegeben', ['b']], ['Volk 4 5 besetzt', ['d']], ['Volk 1 2 mal behandelt', ['a']]]) {
    assert.deepEqual(p(s).volkIds, ids, s);
  }
});

test('„QR scannen“ öffnet den Scanner, auch als ganze Nachricht', async () => {
  const { nachrichtDeuten } = await import('../imker-app/js/nachricht.js');
  for (const s of ['QR scannen', 'Scannen', 'QR-Code scannen', 'Qr Code scannen.', 'Scanne den QR-Code', 'scanne den Aufkleber', 'Beute scannen', 'QR-Scanner', 'Öffne den Scanner']) {
    assert.equal(p(s).aktion, 'scannen', s);
    assert.equal(nachrichtDeuten(s, ctx).aktion, 'scannen', s);
  }
  // Mitten in einer Nachricht oder als Notiztext kein Scanner
  for (const s of ['Notiz Volk 1: QR scannen geht nicht', 'Volk 1 scannen', 'Volk 1 Königin gesehen. QR scannen']) {
    assert.notEqual(nachrichtDeuten(s, ctx).aktion, 'scannen', s);
  }
  assert.equal(p('scannen', { formular: 'durchsicht' }).aktion, 'felder');
});

test('Hörfehler der Spracherkennung: „Melbe“ wird „Milbe“, echte Wörter bleiben', async () => {
  const { hoerfehlerBerichtigen } = await import('../imker-app/js/sprachbefehle.js');
  const { nachrichtDeuten } = await import('../imker-app/js/nachricht.js');
  assert.equal(hoerfehlerBerichtigen('Melben, Melbenfall, eine Melbe, Warroa'), 'Milben, Milbenfall, eine Milbe, Varroa');
  assert.equal(hoerfehlerBerichtigen('Melbourne, Varroamilbe, Milben'), 'Melbourne, Varroamilbe, Milben');
  // Praxisfall: wurde als Notiz gespeichert, ist aber eine Gemülldiagnose für vier Völker
  const r = nachrichtDeuten('Volk 1, 2, 3 und 4 sind jeweils nur eine Melbe in den letzten drei Tagen gefallen. Also drei Melben in den letzten drei Tagen.',
    { voelker, heute: '2026-11-06' });
  assert.equal(r.typ, 'varroa');
  assert.equal(r.volkIds.length, 4);
  assert.equal(r.felder.tage, 3);
});
