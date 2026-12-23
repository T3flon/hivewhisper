import test from 'node:test';
import assert from 'node:assert/strict';
import {
  koeniginFarbe, varroaPhase, varroaBewertung, empfehlungenFuerVolk, honigraumAktiv,
  addTage, tageZwischen, imZeitraum, folgeaufgabenFuer, bestandsbuch, naechsteVolkNummer, dezimalLesen,
  zahlEingabe, offenerVarroaBefund, standAm, winterbilanz, hoechstbesatz, alleEmpfehlungen, abgangsDatum, aktivAm, gruendungsDatum, tskHinweis, formatZahl,
} from '../imker-app/js/logik.js';

test('Königinnenfarbe nach Jahres-Endziffer', () => {
  assert.equal(koeniginFarbe(2026).name, 'weiß');
  assert.equal(koeniginFarbe(2027).name, 'gelb');
  assert.equal(koeniginFarbe(2028).name, 'rot');
  assert.equal(koeniginFarbe(2024).name, 'grün');
  assert.equal(koeniginFarbe(2025).name, 'blau');
  assert.equal(koeniginFarbe(2030).name, 'blau');
  assert.equal(koeniginFarbe(''), null);
});

test('Datumsrechnung', () => {
  assert.equal(addTage('2026-02-27', 3), '2026-03-02');
  assert.equal(addTage('2026-12-30', 5), '2027-01-04');
  assert.equal(tageZwischen('2026-03-29', '2026-03-30'), 1); // Zeitumstellung
  assert.equal(imZeitraum('2026-12-24', '11-01', '02-29'), true);
  assert.equal(imZeitraum('2026-03-01', '11-01', '02-29'), false);
});

test('Varroa-Phasen decken das ganze Jahr ab', () => {
  for (let d = '2026-01-01'; d < '2027-01-01'; d = addTage(d, 1)) {
    assert.ok(varroaPhase(d), `keine Phase für ${d}`);
  }
  assert.equal(varroaPhase('2026-05-10').id, 'trachtzeit');
  assert.equal(varroaPhase('2026-07-05').id, 'sommerpflege_beginn');
  assert.equal(varroaPhase('2026-09-10').id, 'sommerpflege_ende');
  assert.equal(varroaPhase('2026-10-10').id, 'reinvasion');
  assert.equal(varroaPhase('2026-12-10').id, 'restentmilbung');
  assert.equal(varroaPhase('2026-02-10').id, 'restentmilbung');
});

test('Gemülldiagnose: Milben pro Tag und Ampel', () => {
  const b = varroaBewertung({ datum: '2026-07-05', methode: 'gemuell', milben: 33, tage: 3 });
  assert.equal(b.wert, 11);
  assert.equal(b.stufe, 'rot');
  assert.equal(varroaBewertung({ datum: '2026-07-05', methode: 'gemuell', milben: 30, tage: 3 }).stufe, 'gelb');
  assert.equal(varroaBewertung({ datum: '2026-07-05', methode: 'gemuell', milben: 15, tage: 3 }).stufe, 'gelb');
  assert.equal(varroaBewertung({ datum: '2026-07-05', methode: 'gemuell', milben: 14, tage: 3 }).stufe, 'gruen');
});

test('Winter: Restentmilbung ab mehr als 0,5 Milben pro Tag', () => {
  assert.equal(varroaBewertung({ datum: '2026-12-01', methode: 'gemuell', milben: 4, tage: 7 }).stufe, 'rot');
  assert.equal(varroaBewertung({ datum: '2026-12-01', methode: 'gemuell', milben: 3, tage: 7 }).stufe, 'gruen');
});

test('Puderzucker: Befall in Prozent', () => {
  const b = varroaBewertung({ datum: '2026-07-10', methode: 'puderzucker', milben: 10, gramm: 50 });
  assert.equal(b.wert, 2);
  assert.equal(b.stufe, 'gelb');
  assert.equal(varroaBewertung({ datum: '2026-09-10', methode: 'puderzucker', milben: 10, gramm: 50 }).stufe, 'gelb');
  assert.equal(varroaBewertung({ datum: '2026-09-10', methode: 'puderzucker', milben: 9, gramm: 50 }).stufe, 'gruen');
  assert.equal(varroaBewertung({ datum: '2026-07-10', methode: 'puderzucker', milben: 25 }).stufe, 'rot');
  // In der Trachtzeit gibt es keine Prozent-Schwelle
  assert.equal(varroaBewertung({ datum: '2026-05-10', methode: 'puderzucker', milben: 25 }).stufe, null);
});

const volk = { id: 'v1', nummer: '1', status: 'aktiv', koenigin: { jahr: 2025 } };

test('Empfehlung: Schwarmkontrolle nach mehr als 9 Tagen', () => {
  const e = [{ id: 'a', volkId: 'v1', typ: 'durchsicht', datum: '2026-05-01' }];
  const liste = empfehlungenFuerVolk(volk, e, '2026-05-12');
  assert.ok(liste.some((x) => x.id === 'schwarmkontrolle'));
  assert.ok(!empfehlungenFuerVolk(volk, e, '2026-05-08').some((x) => x.id === 'schwarmkontrolle'));
});

test('Empfehlung: Schwarmzellen ohne Maßnahme sind dringend', () => {
  const e = [{ id: 'a', volkId: 'v1', typ: 'durchsicht', datum: '2026-05-10', weiselzellen: 'verdeckelt', massnahmen: [] }];
  const liste = empfehlungenFuerVolk(volk, e, '2026-05-11');
  assert.equal(liste[0].id, 'schwarmzellen');
  assert.equal(liste[0].stufe, 'dringend');
  e[0].massnahmen = ['zwischenableger'];
  assert.ok(!empfehlungenFuerVolk(volk, e, '2026-05-11').some((x) => x.id === 'schwarmzellen'));
});

test('Empfehlung: Varroa rot nur ohne nachfolgende Behandlung', () => {
  const e = [
    { id: 'a', volkId: 'v1', typ: 'durchsicht', datum: '2026-07-20' },
    { id: 'b', volkId: 'v1', typ: 'varroa', datum: '2026-07-21', methode: 'gemuell', milben: 40, tage: 3 },
  ];
  assert.ok(empfehlungenFuerVolk(volk, e, '2026-07-22').some((x) => x.id === 'varroa' && x.stufe === 'dringend'));
  e.push({ id: 'c', volkId: 'v1', typ: 'behandlung', datum: '2026-07-22', mittel: 'Formivar 60' });
  assert.ok(!empfehlungenFuerVolk(volk, e, '2026-07-23').some((x) => x.id === 'varroa'));
});

test('Empfehlung: inaktive Völker bekommen keine Hinweise', () => {
  assert.deepEqual(empfehlungenFuerVolk({ ...volk, status: 'aufgeloest' }, [], '2026-05-12'), []);
});

test('Empfehlung: Einfütterung gegen Zielmenge', () => {
  const e = [
    { id: 'a', volkId: 'v1', typ: 'durchsicht', datum: '2026-08-20' },
    { id: 'b', volkId: 'v1', typ: 'varroa', datum: '2026-08-20', milben: 3, tage: 3 },
    { id: 'c', volkId: 'v1', typ: 'fuetterung', datum: '2026-08-01', menge: 6 },
  ];
  const liste = empfehlungenFuerVolk(volk, e, '2026-08-21', { einfuetterungZiel: 15 });
  const h = liste.find((x) => x.id === 'einfuetterung');
  assert.match(h.text, /6 kg von 15 kg/);
});

test('Honigraum-Status aus den Maßnahmen', () => {
  const e = [
    { typ: 'durchsicht', datum: '2026-04-20', massnahmen: ['honigraum_auf'] },
    { typ: 'durchsicht', datum: '2026-05-01', massnahmen: [] },
  ];
  assert.equal(honigraumAktiv(e), true);
  e.push({ typ: 'ernte', datum: '2026-06-01', honigraumAb: true });
  assert.equal(honigraumAktiv(e), false);
});

test('Folgeaufgaben ohne Dubletten', () => {
  const f = folgeaufgabenFuer(['drohnenrahmen_gegeben', 'drohnenrahmen_geschnitten', 'ableger_gebildet']);
  assert.equal(f.length, 2);
});

test('Bestandsbuch enthält nur Arzneimittel', () => {
  const voelker = [{ id: 'v1', nummer: '1', standId: 's1' }];
  const staende = [{ id: 's1', name: 'Garten' }];
  const e = [
    { typ: 'behandlung', art: 'arzneimittel', datum: '2026-07-25', volkId: 'v1', mittel: 'Formivar 60', menge: 130, einheit: 'ml', wartezeit: 0 },
    { typ: 'behandlung', art: 'biotechnisch', datum: '2026-07-10', volkId: 'v1', verfahren: 'brutentnahme' },
    { typ: 'behandlung', art: 'arzneimittel', datum: '2025-12-20', volkId: 'v1', mittel: 'Oxuvar 5,7 %' },
  ];
  const rows = bestandsbuch(e, voelker, staende, 2026);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].wirkstoff, 'Ameisensäure');
  assert.equal(rows[0].stand, 'Garten');
  assert.equal(rows[0].wartezeit, '0 Tage');
});

test('Bestandsbuch: Stand zum Zeitpunkt der Behandlung', () => {
  const voelker = [{ id: 'v1', standId: 'B' }];
  const staende = [{ id: 'A', name: 'Hausgarten' }, { id: 'B', name: 'Wanderplatz Raps' }];
  const e = { typ: 'behandlung', datum: '2026-08-01', volkId: 'v1', mittel: 'Formivar 60' };
  assert.equal(bestandsbuch([{ ...e, standId: 'A' }], voelker, staende, 2026)[0].stand, 'Hausgarten');
  // Ältere Einträge ohne gemerkten Stand: aktueller Stand des Volkes bzw. standAm()
  assert.equal(bestandsbuch([e], voelker, staende, 2026)[0].stand, 'Wanderplatz Raps');
  assert.equal(bestandsbuch([e], voelker, staende, 2026, () => 'A')[0].stand, 'Hausgarten');
  assert.equal(bestandsbuch([{ ...e, standId: 'B' }], voelker, staende, 2026, () => 'A')[0].stand, 'Wanderplatz Raps');
});

test('Bestandsbuch: gelöschter Stand bleibt über den gemerkten Namen nachweisbar', () => {
  const voelker = [{ id: 'v1', standId: 'B' }];
  const staende = [{ id: 'B', name: 'Wanderplatz Raps' }];
  const e = { typ: 'behandlung', datum: '2026-08-01', volkId: 'v1', mittel: 'Formivar 60', standId: 'A' };
  assert.equal(bestandsbuch([{ ...e, standName: 'Hausgarten' }], voelker, staende, 2026)[0].stand, 'Hausgarten');
  // Nicht der aktuelle Stand des Volkes – der wäre falsch
  assert.equal(bestandsbuch([e], voelker, staende, 2026)[0].stand, '');
  // Existiert der Stand noch, gilt sein aktueller Name (Umbenennung)
  assert.equal(bestandsbuch([{ ...e, standName: 'Alt' }], voelker, [...staende, { id: 'A', name: 'Hausgarten Süd' }], 2026)[0].stand, 'Hausgarten Süd');
});

test('Dezimalzahl mit Komma lesen', () => {
  assert.equal(dezimalLesen('17,2'), 17.2);
  assert.equal(dezimalLesen(' 17.2 % '), 17.2);
  assert.equal(dezimalLesen('172'), 172);
  assert.equal(dezimalLesen(''), null);
  assert.equal(dezimalLesen(null), null);
  assert.ok(Number.isNaN(dezimalLesen('17,2,1')));
  assert.ok(Number.isNaN(dezimalLesen('abc')));
});

test('Zahl für Eingabefelder ohne Tausenderpunkt', () => {
  assert.equal(zahlEingabe(1725), '1725');
  assert.equal(zahlEingabe(17.25), '17,25');
  assert.equal(zahlEingabe(17.2), '17,2');
  assert.equal(dezimalLesen(zahlEingabe(1725)), 1725);
  assert.equal(zahlEingabe('abc'), '');
});

test('Nächste freie Volknummer', () => {
  assert.equal(naechsteVolkNummer([]), '1');
  assert.equal(naechsteVolkNummer([{ nummer: '3' }, { nummer: 'A7' }, { nummer: '12' }]), '13');
});

test('Varroa-Ampel vergleicht die Schwellen ungerundet', () => {
  const g = (milben, tage, datum = '2026-07-20') => varroaBewertung({ datum, methode: 'gemuell', milben, tage });
  // Restentmilbung: Schwelle 0,5 Milben/Tag
  assert.equal(g(15, 28, '2026-12-10').stufe, 'rot'); // 0,536/Tag, angezeigt 0,5
  // Angezeigt wird an der Schwelle mit zwei Stellen, damit Zahl und Ampel zusammenpassen
  assert.equal(g(15, 28, '2026-12-10').wert, 0.54);
  assert.ok(Math.abs(g(15, 28, '2026-12-10').roh - 15 / 28) < 1e-9);
  assert.equal(g(14, 28, '2026-12-10').stufe, 'gruen'); // genau 0,5
  // Sommer: gelb ab 5, rot über 10
  assert.equal(g(89, 18).stufe, 'gruen'); // 4,94/Tag, angezeigt 4,9 – Gelb erst ab genau 5
  assert.equal(g(89, 18).wert, 4.9);
  assert.equal(g(99, 20).stufe, 'gruen'); // 4,95/Tag
  assert.equal(g(99, 20).wert, 4.95);
  assert.equal(g(100, 20).stufe, 'gelb'); // genau 5
  assert.equal(g(100, 10).stufe, 'gelb'); // genau 10
  assert.equal(g(251, 25).stufe, 'rot'); // 10,04/Tag
  assert.equal(g(251, 25).wert, 10.04);
  assert.equal(g(200, 20).wert, 10); // genau 10 bleibt 10 (gelb)
  // Leeres Milbenfeld ist keine 0: keine Ampel
  assert.equal(g(null, 3).wert, null);
  assert.equal(g(null, 3).stufe, null);
  assert.equal(g('', 3).stufe, null);
  assert.equal(g(0, 3).stufe, 'gruen');
  // Bienenprobe: Prozent ebenfalls ungerundet
  const p = (milben, gramm) => varroaBewertung({ datum: '2026-07-10', methode: 'puderzucker', milben, gramm });
  assert.equal(p(10, 50.2).stufe, 'gelb'); // 1,99 %, Schwelle 1
  assert.equal(p(5, 50.2).stufe, 'gruen'); // 0,996 % → angezeigt 1,0
  assert.equal(p(25, 50.2).stufe, 'gelb'); // 4,98 % → angezeigt 5,0
});

const varroaIds = (e, tag) => empfehlungenFuerVolk(volk, e, tag).filter((x) => x.id === 'varroa' || x.id === 'restentmilbung');

test('Rote Winterdiagnose ohne Behandlung bleibt offen (auch nach 21 Tagen)', () => {
  const e = [{ id: 'a', volkId: 'v1', typ: 'varroa', datum: '2026-11-20', methode: 'gemuell', milben: 14, tage: 7 }];
  for (const tag of ['2026-12-05', '2026-12-12', '2026-12-20', '2027-01-10']) {
    const liste = varroaIds(e, tag);
    assert.ok(liste.some((x) => x.id === 'varroa' && x.stufe === 'dringend'), `kein Varroa-Alarm am ${tag}`);
    assert.ok(liste.some((x) => x.id === 'restentmilbung' && x.stufe === 'dringend'), `keine Restentmilbung am ${tag}`);
  }
  assert.match(varroaIds(e, '2026-12-12').find((x) => x.id === 'varroa').titel, /Befund vom 20\.11\. noch offen – behandeln oder neu messen/);
  assert.doesNotMatch(varroaIds(e, '2026-12-05').find((x) => x.id === 'varroa').titel, /noch offen/);
  // Behandlung danach beendet beides
  const behandelt = [...e, { id: 'b', volkId: 'v1', typ: 'behandlung', art: 'arzneimittel', datum: '2026-12-15', mittel: 'Oxuvar 5,7 %' }];
  assert.deepEqual(varroaIds(behandelt, '2026-12-20'), []);
  // Neue grüne Messung beendet beides
  const neu = [...e, { id: 'c', volkId: 'v1', typ: 'varroa', datum: '2026-12-18', methode: 'gemuell', milben: 2, tage: 7 }];
  assert.deepEqual(varroaIds(neu, '2026-12-20'), []);
});

test('Restentmilbung: 15 Milben in 28 Tagen im Dezember sind nicht grün', () => {
  const e = [{ id: 'a', volkId: 'v1', typ: 'varroa', datum: '2026-12-10', methode: 'gemuell', milben: 15, tage: 28 }];
  const liste = varroaIds(e, '2026-12-12');
  assert.ok(liste.some((x) => x.id === 'restentmilbung' && x.stufe === 'dringend'));
  assert.ok(liste.some((x) => x.id === 'varroa'));
  // Ohne Diagnose und ohne Behandlung: normaler Hinweis
  assert.deepEqual(varroaIds([], '2026-12-12').map((x) => [x.id, x.stufe]), [['restentmilbung', 'hinweis']]);
  // Behandlung vor einer späteren roten Diagnose zählt nicht
  const spaet = [{ id: 'b', volkId: 'v1', typ: 'behandlung', datum: '2026-11-05', mittel: 'Oxuvar 5,7 %' }, ...e];
  assert.ok(varroaIds(spaet, '2026-12-12').some((x) => x.id === 'restentmilbung' && x.stufe === 'dringend'));
});

test('Drohnenbrutschnitt beendet einen roten Varroa-Alarm nicht', () => {
  const e = [
    { id: 'a', volkId: 'v1', typ: 'durchsicht', datum: '2026-07-14' },
    { id: 'b', volkId: 'v1', typ: 'varroa', datum: '2026-07-14', methode: 'gemuell', milben: 60, tage: 3 },
    { id: 'c', volkId: 'v1', typ: 'behandlung', art: 'biotechnisch', verfahren: 'drohnenbrut', datum: '2026-07-14' },
    { id: 'd', volkId: 'v1', typ: 'behandlung', art: 'biotechnisch', verfahren: 'teilentnahme', datum: '2026-07-15' },
  ];
  assert.ok(empfehlungenFuerVolk(volk, e, '2026-07-16').some((x) => x.id === 'varroa' && x.stufe === 'dringend'));
  const brutentnahme = [...e, { id: 'e', volkId: 'v1', typ: 'behandlung', art: 'biotechnisch', verfahren: 'brutentnahme', datum: '2026-07-15' }];
  assert.ok(!empfehlungenFuerVolk(volk, brutentnahme, '2026-07-16').some((x) => x.id === 'varroa'));
  const arznei = [...e, { id: 'f', volkId: 'v1', typ: 'behandlung', art: 'arzneimittel', mittel: 'Formivar 60', datum: '2026-07-15' }];
  assert.ok(!empfehlungenFuerVolk(volk, arznei, '2026-07-16').some((x) => x.id === 'varroa'));
});

test('Sommer: gelber Befund bleibt nach Tag 21 offen', () => {
  const e = [
    { id: 'a', volkId: 'v1', typ: 'durchsicht', datum: '2026-08-20' },
    { id: 'b', volkId: 'v1', typ: 'varroa', datum: '2026-07-20', methode: 'gemuell', milben: 21, tage: 3 },
  ];
  const v = empfehlungenFuerVolk(volk, e, '2026-08-15').find((x) => x.id === 'varroa');
  assert.equal(v.stufe, 'warnung');
  assert.match(v.titel, /Befund vom 20\.07\. noch offen/);
});

test('Offener Varroa-Befund: ohne Altersgrenze, endet mit wirksamer Behandlung oder neuer Messung', () => {
  const rot = { id: 'b', volkId: 'v1', typ: 'varroa', datum: '2026-11-20', methode: 'gemuell', milben: 14, tage: 7 };
  const offen = offenerVarroaBefund([rot], '2027-03-01');
  assert.equal(offen.bewertung.stufe, 'rot');
  assert.equal(offen.eintrag.id, 'b');
  assert.ok(offen.alter > 30);
  assert.equal(offenerVarroaBefund([rot, { id: 'c', volkId: 'v1', typ: 'behandlung', art: 'arzneimittel', mittel: 'Oxybee', datum: '2026-12-15' }], '2027-03-01'), null);
  assert.ok(offenerVarroaBefund([rot, { id: 'd', volkId: 'v1', typ: 'behandlung', art: 'biotechnisch', verfahren: 'drohnenbrut', datum: '2026-12-15' }], '2027-03-01'));
  assert.equal(offenerVarroaBefund([rot, { id: 'e', volkId: 'v1', typ: 'varroa', datum: '2027-02-01', methode: 'gemuell', milben: 1, tage: 7 }], '2027-03-01'), null);
  // Erfolgskontrolle nach der Behandlung ist keine neue Diagnose
  assert.ok(offenerVarroaBefund([rot, { id: 'f', volkId: 'v1', typ: 'varroa', datum: '2026-12-01', methode: 'nachbehandlung', milben: 1, tage: 1 }], '2027-03-01'));
  // Empfehlung und Völkerkarte stützen sich auf dieselbe Regel
  assert.ok(empfehlungenFuerVolk(volk, [rot], '2027-03-01').some((x) => x.id === 'varroa'));
});

// ---------------------------------------------------------------------------
// Wanderung (NEU-02)
// ---------------------------------------------------------------------------

const wandern = (datum, von, nach, extra = {}) => ({ typ: 'wanderung', volkId: 'v1', datum, vonStandId: von, nachStandId: nach, ...extra });

test('standAm: die Wanderung bestimmt den Stand am Tag', () => {
  const volk = { id: 'v1', standId: 'B' };
  const e = [wandern('2026-04-20', 'A', 'B')];
  assert.equal(standAm('v1', '2026-04-01', e, volk), 'A');
  assert.equal(standAm('v1', '2026-04-20', e, volk), 'B');
  assert.equal(standAm('v1', '2026-05-01', e, volk), 'B');
  // Ohne Wanderung: Stand des Volkes; Wanderungen anderer Völker zählen nicht
  assert.equal(standAm('v1', '2026-05-01', [], volk), 'B');
  assert.equal(standAm('v2', '2026-05-01', e, { id: 'v2', standId: 'C' }), 'C');
  // Hin und zurück
  const zurueck = [...e, wandern('2026-07-15', 'B', 'A')];
  assert.equal(standAm('v1', '2026-06-01', zurueck, { id: 'v1', standId: 'A' }), 'B');
  assert.equal(standAm('v1', '2026-08-01', zurueck, { id: 'v1', standId: 'A' }), 'A');
});

test('Bestandsbuch: Stand aus der Wanderung, wenn der Eintrag keinen gemerkt hat', () => {
  const staende = [{ id: 'A', name: 'Hausgarten' }, { id: 'B', name: 'Obstwiese' }];
  const voelker = [{ id: 'v1', nummer: '1', standId: 'A' }];
  const beh = { typ: 'behandlung', datum: '2026-08-01', volkId: 'v1', mittel: 'Formivar 60' };
  const e = [wandern('2026-04-20', 'A', 'B'), wandern('2026-07-15', 'B', 'A'), beh,
    { typ: 'behandlung', datum: '2026-05-10', volkId: 'v1', mittel: 'Oxuvar 5,7 %' }];
  const zeilen = bestandsbuch(e, voelker, staende, 2026);
  assert.deepEqual(zeilen.map((z) => [z.datum, z.stand]), [['2026-05-10', 'Obstwiese'], ['2026-08-01', 'Hausgarten']]);
  // Vor der ersten Wanderung gilt der beim Eintrag gemerkte Stand (z. B. Altbestand ohne Wanderungen)
  const frueh = { typ: 'behandlung', datum: '2026-03-01', volkId: 'v1', mittel: 'Oxuvar 5,7 %', standId: 'C', standName: 'Waldrand' };
  assert.equal(bestandsbuch([...e.slice(0, 2), frueh], voelker, staende, 2026)[0].stand, 'Waldrand');
});

test('Bestandsbuch: Nachtrag vor Wanderung und nachträglich eingetragene Wanderung', () => {
  const staende = [{ id: 'A', name: 'Hausgarten' }, { id: 'B', name: 'Obstwiese' }];
  // Volk am 19.10. umgestellt (volk.standId ist schon B), Behandlung vom 17.10. erst danach nachgetragen
  const voelker = [{ id: 'v1', nummer: '1', standId: 'B' }];
  const w = wandern('2026-10-19', 'A', 'B', { vonStandName: 'Hausgarten', nachStandName: 'Obstwiese' });
  assert.equal(standAm('v1', '2026-10-17', [w], voelker[0]), 'A');
  const nachtrag = { typ: 'behandlung', datum: '2026-10-17', volkId: 'v1', mittel: 'Oxuvar 5,7 %', standId: 'A', standName: 'Hausgarten' };
  assert.equal(bestandsbuch([w, nachtrag], voelker, staende, 2026)[0].stand, 'Hausgarten');
  // Behandlung am 15.10. mit gemerktem Stand A, die Wanderung vom 10.10. wird erst später eingetragen: Obstwiese
  const beh = { typ: 'behandlung', datum: '2026-10-15', volkId: 'v1', mittel: 'Oxuvar 5,7 %', standId: 'A', standName: 'Hausgarten' };
  const spaet = wandern('2026-10-10', 'A', 'B', { vonStandName: 'Hausgarten', nachStandName: 'Obstwiese' });
  assert.equal(bestandsbuch([beh, spaet], voelker, staende, 2026)[0].stand, 'Obstwiese');
  // Zielstand inzwischen gelöscht: der bei der Wanderung gemerkte Name bleibt Nachweis
  assert.equal(bestandsbuch([beh, spaet], voelker, [staende[0]], 2026)[0].stand, 'Obstwiese');
});

// ---------------------------------------------------------------------------
// Völkerverlust, Winterbilanz, Höchstbesatz, TSK-Meldung (NEU-03)
// ---------------------------------------------------------------------------

const volkNr = (n, extra = {}) => ({ id: `v${n}`, nummer: String(n), status: 'aktiv', gegruendet: '2024-05-01', ...extra });

test('Winterbilanz: 6 eingewintert, 1 eingegangen → 5 ausgewintert, 16,7 % Verlust', () => {
  const voelker = [1, 2, 3, 4, 5].map((n) => volkNr(n));
  voelker.push(volkNr(6, { status: 'eingegangen', statusDatum: '2026-02-10' }));
  // Ableger im Januar gegründet: weder eingewintert noch ausgewintert
  voelker.push(volkNr(7, { gegruendet: '2026-01-15' }));
  // Schon im Oktober eingegangen: nicht eingewintert
  voelker.push(volkNr(8, { status: 'eingegangen', statusDatum: '2025-10-20' }));
  const b = winterbilanz(voelker, [], 2025);
  assert.equal(b.titel, '2025/26');
  assert.equal(b.eingewintert, 6);
  assert.equal(b.ausgewintert, 5);
  assert.equal(b.verluste, 1);
  assert.equal(Math.round(b.quote * 1000) / 10, 16.7);
  // Verkauft ist kein Verlust
  const verkauft = winterbilanz([...voelker.slice(0, 5), volkNr(6, { status: 'verkauft', statusDatum: '2026-03-01' })], [], 2025);
  assert.deepEqual([verkauft.eingewintert, verkauft.ausgewintert, verkauft.verluste, verkauft.abgegeben, verkauft.quote], [6, 5, 0, 1, 0]);
  assert.equal(winterbilanz([], [], 2025).quote, null);
});

test('Abgangsdatum: statusDatum, sonst Abgang-Eintrag oder alte Status-Notiz', () => {
  assert.equal(abgangsDatum(volkNr(1)), null);
  assert.equal(abgangsDatum(volkNr(1, { status: 'eingegangen', statusDatum: '2026-02-10' })), '2026-02-10');
  const v = volkNr(1, { status: 'eingegangen' });
  assert.equal(abgangsDatum(v, [{ typ: 'notiz', volkId: 'v1', datum: '2026-03-05', text: 'Status geändert: eingegangen' }]), '2026-03-05');
  assert.equal(abgangsDatum(v, [{ typ: 'abgang', volkId: 'v1', datum: '2026-02-01' }]), '2026-02-01');
  // Am Tag des Abgangs zählt das Volk noch
  assert.equal(aktivAm(volkNr(1, { status: 'eingegangen', statusDatum: '2026-02-10' }), '2026-02-10'), true);
  assert.equal(aktivAm(volkNr(1, { status: 'eingegangen', statusDatum: '2026-02-10' }), '2026-02-11'), false);
});

test('Höchstbesatz: 5 Völker + 2 Ableger ab Mai, 1 Verlust im Juli → 7', () => {
  const voelker = [1, 2, 3, 4].map((n) => volkNr(n));
  voelker.push(volkNr(5, { status: 'eingegangen', statusDatum: '2026-07-12' }));
  voelker.push(volkNr(6, { gegruendet: '2026-05-10' }), volkNr(7, { gegruendet: '2026-05-24' }));
  assert.equal(hoechstbesatz(voelker, 2026), 7);
  assert.equal(hoechstbesatz(voelker, 2025), 5);
  assert.equal(hoechstbesatz(voelker, 2023), 0);
  // Ableger erst nach dem Verlust: nie mehr als 6 gleichzeitig
  const spaeter = [...voelker.slice(0, 5), volkNr(6, { gegruendet: '2026-08-01' }), volkNr(7, { gegruendet: '2026-08-02' })];
  assert.equal(hoechstbesatz(spaeter, 2026), 6);
});

test('TSK-Hinweis NRW nur im Januar, ab 20.1. dringend, nach Vermerk weg', () => {
  const voelker = [1, 2, 3, 4].map((n) => volkNr(n));
  voelker.push(volkNr(5, { status: 'eingegangen', statusDatum: '2026-07-12' }));
  voelker.push(volkNr(6, { gegruendet: '2026-05-10' }), volkNr(7, { gegruendet: '2026-05-24' }));
  const aktive = voelker.filter((v) => v.status === 'aktiv');
  const tsk = (t, e = {}) => alleEmpfehlungen(aktive, [], t, e, voelker).find((x) => x.id === 'tsk-meldung');
  const jan = tsk('2027-01-05');
  assert.ok(jan);
  assert.equal(jan.volkId, null);
  assert.equal(jan.stufe, 'hinweis');
  assert.equal(jan.vorschlag, 7);
  assert.match(jan.titel, /Höchstbesatz 2027 an die Tierseuchenkasse melden \(NRW: bis 31\.1\.\)/);
  assert.match(jan.text, /Vorschlag: 7 Völker/);
  assert.equal(tsk('2027-01-20').stufe, 'dringend');
  assert.equal(tsk('2027-01-31').stufe, 'dringend');
  assert.equal(tsk('2027-02-05'), undefined);
  assert.equal(tsk('2026-12-31'), undefined);
  assert.equal(tsk('2027-01-25', { tskGemeldet: '2027' }), undefined);
  assert.ok(tsk('2027-01-25', { tskGemeldet: '2026' }));
  // Ohne Völker kein Hinweis
  assert.equal(alleEmpfehlungen([], [], '2027-01-05', {}).length, 0);
});

test('Gründung ohne gültiges Datum: Tag der Anlage zählt (Winterbilanz, Höchstbesatz, TSK-Text)', () => {
  const alt = [1, 2, 3].map((n) => volkNr(n, { gegruendet: '' }));
  const neu = volkNr(4, { gegruendet: '', erstellt: new Date(2026, 11, 10, 12).getTime() });
  assert.equal(gruendungsDatum(neu), '2026-12-10');
  assert.equal(gruendungsDatum(volkNr(5)), '2024-05-01');
  assert.equal(gruendungsDatum(volkNr(6, { gegruendet: '' })), null);
  assert.equal(aktivAm(neu, '2026-11-01'), false);
  assert.equal(aktivAm(neu, '2026-12-10'), true);
  const voelker = [...alt, neu];
  assert.equal(winterbilanz(voelker, [], 2026).eingewintert, 3);
  assert.equal(hoechstbesatz(voelker, 2025), 3);
  assert.equal(hoechstbesatz(voelker, 2026), 4);
  const t = tskHinweis(voelker, [], '2027-01-10');
  assert.match(t.text, /2026 waren es höchstens 4 gleichzeitig/);
  assert.equal(tskHinweis(voelker, [], '2026-01-10').text.includes('2025 waren es höchstens 3'), true);
  // Ohne „Als Aufgabe merken“: erledigt wird über „Als gemeldet vermerken“
  assert.equal(t.merken, false);
});

// NEU-04: Brutbild und Krankheitszeichen
test('Gesundheit: Faulbrut-Verdacht ist dringend, mit Anruf beim Veterinäramt', async () => {
  const { telefonAus } = await import('../imker-app/js/logik.js');
  const e = [{ id: 'a', volkId: 'v1', typ: 'durchsicht', datum: '2026-06-01', krankheit: ['faulbrut_verdacht'] }];
  const betrieb = { veterinaeramt: 'Kreis Musterland, Veterinäramt\nTel. 05551 / 18-0', bienensachverstaendiger: 'H. Muster 0171 2345678' };
  const f = empfehlungenFuerVolk(volk, e, '2026-06-02', betrieb).find((x) => x.id === 'faulbrut');
  assert.equal(f.stufe, 'dringend');
  assert.equal(f.titel, 'Faulbrut-Verdacht – anzeigepflichtig');
  assert.match(f.text, /Veterinäramt informieren/);
  // Die angerufene Nummer steht sichtbar im Knopf (sie kann über Abgleich oder Sicherung gekommen sein)
  assert.deepEqual(f.aktionen[0], { text: 'Veterinäramt anrufen (05551\u00a0/\u00a018-0)', href: 'tel:05551180' });
  assert.equal(f.aktionen[1].href, 'tel:01712345678');
  assert.equal(f.aktionen[1].text, 'Bienensachverständige/n anrufen (0171\u00a02345678)');
  assert.ok(f.aktionen.some((a) => a.route === '/gesundheit'));
  // Ohne Nummer: Verweis auf die Einstellungen statt eines leeren tel:-Links
  const ohne = empfehlungenFuerVolk(volk, e, '2026-06-02', {}).find((x) => x.id === 'faulbrut');
  assert.equal(ohne.aktionen[0].route, '/einstellungen');
  assert.ok(!ohne.aktionen.some((a) => a.href));
  // Nach 60 Tagen ohne neue Durchsicht nicht mehr
  assert.ok(!empfehlungenFuerVolk(volk, e, '2026-08-05', betrieb).some((x) => x.id === 'faulbrut'));
  assert.equal(telefonAus('Amt, +49 2541 18-0'), '+49254118' + '0');
  assert.equal(telefonAus('Friedrich-Ebert-Str. 7, 12345 Musterstadt'), '');
  // Leerzeichen nach der führenden 0, zu kurze Ziffernfolgen zählen nicht
  assert.equal(telefonAus('Tel: 0 55 51 / 18 0'), '05551180');
  assert.equal(telefonAus('Zimmer 0 12, Tel. 05551 18-0'), '05551180');
  const mitLeer = empfehlungenFuerVolk(volk, e, '2026-06-02', { veterinaeramt: 'Tel: 0 55 51 / 18 0' }).find((x) => x.id === 'faulbrut');
  assert.equal(mitLeer.aktionen[0].href, 'tel:05551180');
});

test('Gesundheit: Faulbrut-Verdacht endet nicht mit der nächsten Durchsicht, nur ausdrücklich', async () => {
  const { faulbrutVerdacht } = await import('../imker-app/js/logik.js');
  const verdacht = { id: 'a', volkId: 'v1', typ: 'durchsicht', datum: '2026-10-10', krankheit: ['faulbrut_verdacht'] };
  const kurz = { id: 'b', volkId: 'v1', typ: 'durchsicht', datum: '2026-10-12', koeniginGesehen: true };
  const ids = (liste, t) => empfehlungenFuerVolk(volk, liste, t).map((x) => x.id);
  assert.ok(ids([verdacht, kurz], '2026-10-19').includes('faulbrut'));
  assert.equal(faulbrutVerdacht([verdacht, kurz], '2026-10-19').id, 'a');
  // Ausdrücklich ausgeräumt (übernommenen Chip abgewählt)
  const aus = { id: 'c', volkId: 'v1', typ: 'durchsicht', datum: '2026-10-15', krankheit: [], faulbrutAusgeraeumt: true };
  assert.ok(!ids([verdacht, kurz, aus], '2026-10-19').includes('faulbrut'));
  assert.equal(faulbrutVerdacht([verdacht, aus], '2026-10-19'), null);
  // Ein neuer Verdacht nach dem Ausräumen gilt wieder
  assert.equal(faulbrutVerdacht([verdacht, aus, { ...verdacht, id: 'd', datum: '2026-10-18' }], '2026-10-19').id, 'd');
  // 60 Tage nach der letzten Durchsicht mit dem Verdacht endet er
  assert.equal(faulbrutVerdacht([verdacht, kurz], '2026-12-10'), null);
});

test('Gesundheit: lückiges Brutbild bei Varroa gelb/rot → Verdacht auf Varroose', () => {
  const e = [
    { id: 'a', volkId: 'v1', typ: 'durchsicht', datum: '2026-07-20', brutbild: 'lueckig' },
    { id: 'b', volkId: 'v1', typ: 'varroa', datum: '2026-07-18', methode: 'gemuell', milben: 45, tage: 3 },
  ];
  const liste = empfehlungenFuerVolk(volk, e, '2026-07-21');
  const v = liste.find((x) => x.id === 'varroose');
  assert.ok(v);
  assert.equal(v.titel, 'Lückiges Brutbild bei hohem Befall');
  assert.match(v.text, /Verdacht auf Varroose/);
  // Grüne Ampel: kein Varroose-Verdacht, aber Hinweis auf das lückige Brutbild
  e[1].milben = 3;
  const gruen = empfehlungenFuerVolk(volk, e, '2026-07-21');
  assert.ok(!gruen.some((x) => x.id === 'varroose'));
  assert.ok(gruen.some((x) => x.id === 'brutbild'));
  // Geschlossenes Brutbild: nichts
  e[0].brutbild = 'geschlossen';
  assert.ok(!empfehlungenFuerVolk(volk, e, '2026-07-21').some((x) => ['varroose', 'brutbild'].includes(x.id)));
});

test('Gesundheit: Kalkbrut in zwei aufeinanderfolgenden Durchsichten → Umweiseln erwägen', () => {
  const e = [
    { id: 'a', volkId: 'v1', typ: 'durchsicht', datum: '2026-05-01', krankheit: ['kalkbrut'] },
    { id: 'b', volkId: 'v1', typ: 'durchsicht', datum: '2026-05-10', krankheit: ['kalkbrut', 'kotspuren'] },
  ];
  const k = empfehlungenFuerVolk(volk, e, '2026-05-11').find((x) => x.id === 'kalkbrut');
  assert.equal(k.titel, 'Kalkbrut wiederholt');
  assert.match(k.text, /Umweiseln erwägen, Volk trocken und stark halten/);
  // Einmal Kalkbrut oder eine Durchsicht ohne Kalkbrut dazwischen: kein Hinweis
  assert.ok(!empfehlungenFuerVolk(volk, [e[1]], '2026-05-11').some((x) => x.id === 'kalkbrut'));
  const dazwischen = [...e, { id: 'c', volkId: 'v1', typ: 'durchsicht', datum: '2026-05-05', krankheit: [] }];
  assert.ok(!empfehlungenFuerVolk(volk, dazwischen, '2026-05-11').some((x) => x.id === 'kalkbrut'));
  // Kalkbrut im Vorjahr und einmal jetzt ist nicht „wiederholt“
  const vorjahr = [{ ...e[0], datum: '2025-06-01' }, { ...e[1], datum: '2026-10-10' }];
  assert.ok(!empfehlungenFuerVolk(volk, vorjahr, '2026-10-19').some((x) => x.id === 'kalkbrut'));
  // Alte Durchsichten ohne die neuen Felder bleiben ohne Gesundheits-Hinweise
  assert.ok(!empfehlungenFuerVolk(volk, [{ id: 'd', volkId: 'v1', typ: 'durchsicht', datum: '2026-05-10' }], '2026-05-11')
    .some((x) => ['faulbrut', 'kalkbrut', 'varroose', 'brutbild'].includes(x.id)));
});

// NEU-06: Ableger mit Abstammung und eigener Zeitleiste
test('Ableger: Zeitleiste bei Nachschaffung mit Tag 9, 21–24 und 28–30', async () => {
  const { ablegerAufgaben } = await import('../imker-app/js/logik.js');
  const a = ablegerAufgaben('nachschaffung', '2026-05-10');
  assert.deepEqual(a.map((x) => [x.tage, x.faellig, x.faelligBis || null]), [
    [9, '2026-05-19', null],
    [21, '2026-05-31', '2026-06-03'],
    [28, '2026-06-07', '2026-06-09'],
  ]);
  assert.match(a[0].titel, /zellen auf 1–2 reduzieren/i);
  assert.match(a[1].titel, /[Bb]rutfrei.*Varroabehandlung.*Oxalsäure/);
  assert.match(a[2].titel, /Stifte prüfen.*begattet.*zeichnen/);
  // LWG: unbegattete Königin nach 3 Wochen auf Eilage prüfen, begattete nach 1 Woche Annahme
  assert.deepEqual(ablegerAufgaben('unbegattet', '2026-05-10').map((x) => [x.tage, x.faellig]), [[21, '2026-05-31']]);
  assert.match(ablegerAufgaben('unbegattet', '2026-05-10')[0].titel, /Eilage/);
  assert.deepEqual(ablegerAufgaben('begattet', '2026-05-10').map((x) => x.tage), [7]);
  assert.ok(ablegerAufgaben('reife_zelle', '2026-05-10').every((x) => x.tage >= 21));
  // Zwischenableger: zusätzlich Rückvereinigung
  assert.ok(ablegerAufgaben('nachschaffung', '2026-05-10', { art: 'zwischenableger' }).some((x) => /Rückvereinigung/.test(x.titel)));
  assert.ok(!a.some((x) => /Rückvereinigung/.test(x.titel)));
});

test('Ableger: Muttervolk bekommt nur noch die eigene Kontrolle', async () => {
  const { FOLGEAUFGABEN, durchsichtErledigt } = await import('../imker-app/js/logik.js');
  assert.deepEqual(FOLGEAUFGABEN.ableger_gebildet, [{ tage: 7, titel: 'Muttervolk: auf Nachschaffungs-/Schwarmzellen prüfen' }]);
  // Eine Durchsicht mit erfassten Weiselzellen erledigt diese Kontrolle
  const a = [{ id: 'k', volkId: 'v1', titel: FOLGEAUFGABEN.ableger_gebildet[0].titel, faellig: '2026-05-17', quelle: 'durchsicht', erledigt: false }];
  assert.equal(durchsichtErledigt(a, 'v1', '2026-05-16', { befund: { weiselzellen: 'keine' } }).length, 1);
  assert.equal(durchsichtErledigt(a, 'v1', '2026-05-16', { befund: {} }).length, 0);
});

test('Ableger: neue Völker mit Abstammung, fortlaufender Nummer und passender Königin', async () => {
  const { ablegerVoelker } = await import('../imker-app/js/ableger.js');
  const { ablegerNotiz } = await import('../imker-app/js/logik.js');
  const mutter = { id: 'm2', nummer: '2', name: 'Frieda', farbe: 'gelb', beute: 'Zander', standId: 's1', koenigin: { jahr: 2025, rasse: 'Carnica' } };
  const bestand = [mutter, { id: 'x', nummer: '5' }];
  const neu = ablegerVoelker(mutter, bestand, { anzahl: 2, datum: '2026-05-10', standId: 's2', beweiselung: 'nachschaffung', brutwaben: 3, futterwaben: 1 });
  assert.deepEqual(neu.map((v) => v.nummer), ['6', '7']);
  for (const v of neu) {
    assert.equal(v.muttervolkId, 'm2');
    assert.equal(v.herkunft, 'Ableger');
    assert.equal(v.gegruendet, '2026-05-10');
    assert.equal(v.standId, 's2');
    assert.equal(v.farbe, 'gelb');
    assert.equal(v.koenigin.herkunft, 'Nachschaffung');
    assert.equal(v.koenigin.jahr, undefined);
    assert.equal(v.koenigin.rasse, 'Carnica');
  }
  const begattet = ablegerVoelker(mutter, bestand, { anzahl: 1, datum: '2026-06-01', beweiselung: 'begattet', farbe: 'blau', jahr: 2025 })[0];
  assert.equal(begattet.koenigin.jahr, 2025);
  // Ohne angegebenes Schlupfjahr wird keins erfunden
  assert.equal(ablegerVoelker(mutter, bestand, { datum: '2026-06-01', beweiselung: 'begattet' })[0].koenigin.jahr, undefined);
  assert.equal(begattet.koenigin.herkunft, 'Gekauft (begattet)');
  assert.equal(begattet.farbe, 'blau');
  assert.equal(ablegerVoelker(mutter, bestand, { datum: '2026-06-01', beweiselung: 'unbegattet' })[0].koenigin.herkunft, 'Gekauft (unbegattet)');
  assert.equal(ablegerNotiz(mutter, { brutwaben: 3, futterwaben: 1 }), 'Gebildet aus Volk 2 (Frieda): 3 Brut-, 1 Futterwabe');
  assert.equal(ablegerNotiz({ nummer: '2' }, { brutwaben: 1, futterwaben: 0, art: 'zwischenableger', beweiselung: 'begattet' }), 'Zwischenableger aus Volk 2: 1 Brutwabe; begattete Königin');
});

test('Ableger: Königin des Muttervolkes zieht in den Zwischenableger, die Mutter zieht nach', async () => {
  const { ablegerVoelker, mutterOhneKoenigin } = await import('../imker-app/js/ableger.js');
  const { ablegerAufgaben, BEWEISELUNG } = await import('../imker-app/js/logik.js');
  const mutter = { id: 'm2', nummer: '2', koenigin: { jahr: 2025, rasse: 'Carnica', herkunft: 'Schwarm', gezeichnet: true, von: '2025-06-01' } };
  const [z] = ablegerVoelker(mutter, [mutter], { art: 'zwischenableger', beweiselung: 'mutterkoenigin', datum: '2026-05-10' });
  assert.equal(BEWEISELUNG.mutterkoenigin, 'Königin des Muttervolkes');
  assert.deepEqual(z.koenigin, { jahr: 2025, rasse: 'Carnica', herkunft: 'Schwarm', gezeichnet: true, von: '2026-05-10' });
  const { volk, notiz } = mutterOhneKoenigin(mutter, '2026-05-10', z);
  assert.deepEqual(volk.koenigin, { herkunft: 'Nachschaffung', rasse: 'Carnica', von: '2026-05-10' });
  assert.equal(volk.koeniginnen.length, 1);
  assert.equal(volk.koeniginnen[0].jahr, 2025);
  assert.equal(volk.koeniginnen[0].bis, '2026-05-10');
  assert.match(notiz, /2025.*Ableger Volk 3 umgesetzt/);
  // Zeitleiste: Eilage nach einer Woche, beim Zwischenableger die Rückvereinigung
  assert.deepEqual(ablegerAufgaben('mutterkoenigin', '2026-05-10', { art: 'zwischenableger' }).map((a) => a.tage), [7, 28]);
});

test('Ableger: Ersatz-Erinnerungen am Muttervolk, bis der Ableger ein eigenes Volk ist', async () => {
  const { ABLEGER_ERSATZ, ablegerErsatzOffen, wiedervorlagenFuer } = await import('../imker-app/js/logik.js');
  const titel = wiedervorlagenFuer({ massnahmen: ['ableger_gebildet'] }).map((f) => f.titel);
  assert.ok(titel.some((t) => /Ableger: Weiselzellen auf 1–2 reduzieren/.test(t)));
  assert.ok(titel.some((t) => /Ableger: brutfrei – Varroabehandlung/.test(t)));
  // Zwischenableger: keine Ersatz-Erinnerungen (die Königin bleibt bzw. zieht mit)
  assert.ok(!wiedervorlagenFuer({ massnahmen: ['zwischenableger'] }).some((f) => f.ersatz));
  const a = [
    { id: '1', volkId: 'm', titel: ABLEGER_ERSATZ[0].titel, faellig: '2026-05-19', erledigt: false },
    { id: '2', volkId: 'm', titel: ABLEGER_ERSATZ[1].titel, faellig: '2026-05-31', erledigt: true },
    { id: '3', volkId: 'x', titel: ABLEGER_ERSATZ[0].titel, faellig: '2026-05-19', erledigt: false },
    { id: '4', volkId: 'm', titel: 'Durchsicht', faellig: '2026-05-19', erledigt: false },
    { id: '5', volkId: 'm', titel: ABLEGER_ERSATZ[2].titel, faellig: '2025-06-07', erledigt: false },
  ];
  assert.deepEqual(ablegerErsatzOffen(a, 'm', '2026-05-10').map((x) => x.id), ['1']);
});

test('formatZahl: auf null Gerundetes ohne Vorzeichen (Wetterband „-0°“)', () => {
  assert.equal(formatZahl(-0.4, 0), '0');
  assert.equal(formatZahl(Math.round(-0.4), 0), '0');
  assert.equal(formatZahl(-0.04, 1), '0');
  assert.equal(formatZahl(-0.6, 0), '-1');
  assert.equal(formatZahl(-1.25, 1), '-1,3');
  assert.equal(formatZahl(0.4, 0), '0');
});

// Folgearbeit 4: Vereinigen bei offenem Faulbrut-Verdacht gesperrt
test('Vereinigen: bei offenem Faulbrut-Verdacht gesperrt, solche Völker sind kein Ziel', async () => {
  const { vereinigenGesperrt, vereinigungsZiele, VEREINIGEN_GESPERRT } = await import('../imker-app/js/logik.js');
  const voelker = [
    { id: 'v1', nummer: '1', status: 'aktiv' },
    { id: 'v2', nummer: '2', status: 'aktiv' },
    { id: 'v3', nummer: '3' },
    { id: 'v4', nummer: '4', status: 'aufgeloest' },
    { id: 'v5', nummer: '5', status: 'vereinigt' },
  ];
  const fb = (volkId, datum, extra = {}) => ({ id: `${volkId}-${datum}`, volkId, typ: 'durchsicht', datum, krankheit: ['faulbrut_verdacht'], ...extra });
  const eintraege = [fb('v2', '2026-10-01'), { id: 'n', volkId: 'v1', typ: 'durchsicht', datum: '2026-10-01', krankheit: ['kalkbrut'] }, fb('v5', '2026-01-10')];
  assert.match(VEREINIGEN_GESPERRT, /Faulbrut-Verdacht/);
  assert.equal(vereinigenGesperrt(voelker[1], eintraege, '2026-10-19').id, 'v2-2026-10-01');
  assert.equal(vereinigenGesperrt(voelker[0], eintraege, '2026-10-19'), null);
  assert.equal(vereinigenGesperrt(null, eintraege, '2026-10-19'), null);
  // Aktives Volk: Verdacht ohne neuen Befund endet nach 60 Tagen; abgegangenes Volk: ohne Frist
  assert.equal(vereinigenGesperrt(voelker[1], eintraege, '2026-12-15'), null);
  assert.ok(vereinigenGesperrt(voelker[4], eintraege, '2026-10-19'));
  // Ausgeräumt: wieder frei
  const aus = [...eintraege, { id: 'x', volkId: 'v2', typ: 'durchsicht', datum: '2026-10-05', faulbrutAusgeraeumt: true }];
  assert.equal(vereinigenGesperrt(voelker[1], aus, '2026-10-19'), null);
  // Ziele: aktive andere ohne Verdacht (Status fehlt = aktiv); ein gespeichertes Ziel bleibt wählbar
  assert.deepEqual(vereinigungsZiele(voelker, eintraege, 'v1', '2026-10-19').map((v) => v.id), ['v3']);
  assert.deepEqual(vereinigungsZiele(voelker, eintraege, 'v3', '2026-10-19').map((v) => v.id), ['v1']);
  assert.deepEqual(vereinigungsZiele(voelker, eintraege, 'v1', '2026-10-19', 'v2').map((v) => v.id), ['v2', 'v3']);
  assert.deepEqual(vereinigungsZiele(voelker, aus, 'v1', '2026-10-19').map((v) => v.id), ['v2', 'v3']);
});

// Nachbesserung Folgearbeit 4: bei Faulbrut-Verdacht nirgends zum Vereinigen raten, Maßnahme „Vereinigt“ gesperrt
test('Faulbrut-Verdacht: Empfehlungen ohne Vereinigen, Durchsicht-Maßnahme „Vereinigt“ gesperrt', async () => {
  const { empfehlungenFuerVolk, vereinigtBeiFaulbrut, VEREINIGEN_GESPERRT } = await import('../imker-app/js/logik.js');
  const volk = { id: 'v1', nummer: '1', status: 'aktiv' };
  const ds = (extra) => ({ id: 'd1', volkId: 'v1', typ: 'durchsicht', datum: '2026-06-01', ...extra });
  const ohne = empfehlungenFuerVolk(volk, [ds({ weiselrichtig: false, krankheit: ['drohnenbruetig'] })], '2026-06-03');
  assert.match(ohne.find((e) => e.id === 'weisellos').text, /vereinigen/);
  assert.equal(ohne.find((e) => e.id === 'weisellos').ohneVereinigen, undefined);
  const mit = empfehlungenFuerVolk(volk, [ds({ weiselrichtig: false, krankheit: ['drohnenbruetig', 'faulbrut_verdacht'] })], '2026-06-03');
  const w = mit.find((e) => e.id === 'weisellos');
  assert.ok(w.text.startsWith(VEREINIGEN_GESPERRT));
  assert.equal(w.ohneVereinigen, true);
  assert.doesNotMatch(w.text, /mit einem weiselrichtigen Volk vereinigen/);
  assert.doesNotMatch(mit.find((e) => e.id === 'drohnenbruetig').text, /Auflösen oder Vereinigen/);
  assert.ok(mit.some((e) => e.id === 'faulbrut'));
  // Verdacht aus einer früheren Durchsicht, die neue sagt nur „weisellos“
  const frueher = empfehlungenFuerVolk(volk, [ds({ id: 'd0', datum: '2026-05-25', krankheit: ['faulbrut_verdacht'] }), ds({ weiselrichtig: false })], '2026-06-03');
  assert.equal(frueher.find((e) => e.id === 'weisellos').ohneVereinigen, true);

  assert.equal(vereinigtBeiFaulbrut({ massnahmen: ['vereinigt'], krankheit: ['faulbrut_verdacht'] }), true);
  assert.equal(vereinigtBeiFaulbrut({ massnahmen: ['vereinigt'], krankheit: ['kalkbrut'] }), false);
  assert.equal(vereinigtBeiFaulbrut({ massnahmen: ['eingeengt'], krankheit: ['faulbrut_verdacht'] }), false);
  assert.equal(vereinigtBeiFaulbrut({}), false);
  // Ein schon so gespeicherter Eintrag bleibt bearbeitbar
  const alt = { massnahmen: ['vereinigt'], krankheit: ['faulbrut_verdacht'] };
  assert.equal(vereinigtBeiFaulbrut({ massnahmen: ['vereinigt'], krankheit: ['faulbrut_verdacht'] }, alt), false);
  assert.equal(vereinigtBeiFaulbrut({ massnahmen: ['vereinigt'], krankheit: ['faulbrut_verdacht'] }, { massnahmen: [] }), true);
});
