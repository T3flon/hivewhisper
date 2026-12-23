import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rundgangReihenfolge, reihenfolgeVerschieben, reihenfolgeWert, neuerRundgang, naechsterIndex, rundgangMarkieren, rundgangAnsage, vorgeschichte, beutenText, rundgangZusammenfassung, rundgangAktuell,
} from '../imker-app/js/rundgang.js';

const stand = { id: 's1', name: 'Hausgarten' };
const voelker = [
  { id: 'c', nummer: '10', standId: 's1', status: 'aktiv' },
  { id: 'a', nummer: '2', standId: 's1', status: 'aktiv', farbe: 'blau' },
  { id: 'b', nummer: '1', standId: 's1' },
  { id: 'x', nummer: '3', standId: 's1', status: 'aufgeloest' },
  { id: 'y', nummer: '4', standId: 's2', status: 'aktiv' },
];

test('Reihenfolge: aktive Völker des Standes nach Nummer', () => {
  assert.deepEqual(rundgangReihenfolge(voelker, stand), ['b', 'a', 'c']);
  assert.deepEqual(rundgangReihenfolge(voelker, null), []);
  assert.deepEqual(rundgangReihenfolge(voelker, { id: 'leer' }), []);
});

test('Reihenfolge: stand.reihenfolge zuerst, unbekannte und fremde Ids ignoriert, Rest nach Nummer', () => {
  assert.deepEqual(rundgangReihenfolge(voelker, { ...stand, reihenfolge: ['c', 'weg', 'y', 'a'] }), ['c', 'a', 'b']);
  assert.deepEqual(rundgangReihenfolge(voelker, { ...stand, reihenfolge: 'kaputt' }), ['b', 'a', 'c']);
  // aufgelöstes Volk bleibt draußen, auch wenn es in der Reihenfolge steht
  assert.deepEqual(rundgangReihenfolge(voelker, { ...stand, reihenfolge: ['x', 'a'] }), ['a', 'b', 'c']);
});

test('Nächstes Volk: gespeicherte werden übersprungen, übersprungene kommen wieder dran', () => {
  let rg = neuerRundgang(stand, voelker, { jetzt: 1000 });
  assert.equal(rg.start, 1000);
  assert.equal(naechsterIndex(rg, 0), 1);
  rg = rundgangMarkieren(rg, 'b', 'gespeichert');
  rg = rundgangMarkieren(rg, 'a', 'uebersprungen');
  rg = rundgangMarkieren(rg, 'c', 'gespeichert');
  assert.equal(naechsterIndex(rg, 2), null);
  assert.equal(naechsterIndex(rg, -1), 1); // „Übersprungene jetzt durchsehen“
  rg = rundgangMarkieren(rg, 'a', 'gespeichert');
  assert.equal(naechsterIndex(rg, -1), null);
});

test('Markieren: gespeichert bleibt gespeichert, fremde Völker ändern nichts', () => {
  let rg = neuerRundgang(stand, voelker);
  rg = rundgangMarkieren(rg, 'a', 'gespeichert');
  assert.equal(rundgangMarkieren(rg, 'a', 'uebersprungen').status.a, 'gespeichert');
  assert.equal(rundgangMarkieren(rg, 'y', 'gespeichert'), rg);
  assert.equal(rundgangMarkieren(rg, null, 'gespeichert'), rg);
});

test('Ansage und Vorgeschichte', () => {
  const ds = { datum: '2026-05-03', weiselzellen: 'bestiftet', futter: 'knapp' };
  assert.equal(rundgangAnsage({ nummer: '4', farbe: 'blau' }, ds, '2026-05-12'), 'Volk 4, blaue Beute, letzte Durchsicht vor 9 Tagen, damals Schwarmzellen bestiftet, Futter knapp.');
  assert.equal(rundgangAnsage({ nummer: '1', name: 'Frieda' }, null, '2026-05-12', { offeneAufgaben: 2 }), 'Volk 1 Frieda, noch keine Durchsicht erfasst, 2 offene Aufgaben.');
  assert.equal(rundgangAnsage({ nummer: '3' }, { datum: '2026-03-01', weiselzellen: 'keine' }, '2026-05-12'), 'Volk 3, letzte Durchsicht vor 72 Tagen.');
  assert.equal(rundgangAnsage({ nummer: '3', farbe: 'rot' }, { datum: '2026-05-11', weiselrichtig: false }, '2026-05-12'), 'Volk 3, rote Beute, letzte Durchsicht gestern, damals weisellos.');
  assert.deepEqual(vorgeschichte({ datum: '2026-03-01', weiselzellen: 'keine', weiselrichtig: false }, '2026-05-12'), { wann: 'am 1. März', befunde: ['weisellos'] });
  assert.deepEqual(vorgeschichte({ datum: '2026-05-11', weiselzellen: 'naepfchen' }, '2026-05-12'), { wann: 'gestern', befunde: ['Spielnäpfchen'] });
  // Brutbild und Krankheitszeichen (NEU-04); ein geschlossenes Brutbild ist kein Befund
  assert.deepEqual(vorgeschichte({ datum: '2026-05-11', brutbild: 'lueckig', krankheit: ['kalkbrut', 'faulbrut_verdacht'] }, '2026-05-12').befunde, ['Brutbild lückig', 'Kalkbrut', 'Faulbrut-Verdacht']);
  assert.deepEqual(vorgeschichte({ datum: '2026-05-11', brutbild: 'geschlossen' }, '2026-05-12').befunde, []);
  assert.equal(beutenText({ farbe: 'weiss' }), 'weiße Beute');
  assert.equal(beutenText({}), '');
});

test('Zusammenfassung: Status, Handlungsbedarf, im Rundgang angelegte Erinnerungen', () => {
  let rg = neuerRundgang(stand, voelker, { jetzt: 5000 });
  rg = rundgangMarkieren(rg, 'b', 'gespeichert');
  rg = rundgangMarkieren(rg, 'a', 'uebersprungen');
  const eintraege = [
    { id: 'e1', typ: 'durchsicht', volkId: 'b', datum: '2026-05-12', weiselrichtig: false, weiselzellen: 'keine', futter: 'ausreichend' },
    // übersprungenes Volk: kein Handlungsbedarf aus dem Rundgang
    { id: 'e2', typ: 'durchsicht', volkId: 'a', datum: '2026-05-01', weiselzellen: 'verdeckelt' },
  ];
  const aufgaben = [
    { id: 't1', titel: 'Weiselrichtigkeit prüfen', volkId: 'b', faellig: '2026-05-19', erstellt: 6000 },
    { id: 't2', titel: 'Alt', volkId: 'b', faellig: '2026-05-13', erstellt: 4000 },
    { id: 't3', titel: 'Anderer Stand', volkId: 'y', erstellt: 7000 },
    { id: 't4', titel: 'Mehrere', volkIds: ['y', 'c'], faellig: '2026-05-15', erstellt: 7000 },
    { id: 't5', titel: 'Gelöscht', volkId: 'b', erstellt: 7000, geloescht: true },
  ];
  const z = rundgangZusammenfassung(rg, { voelker, eintraege, aufgaben, heute: '2026-05-12' });
  assert.deepEqual(z.liste.map((x) => [x.volkId, x.status]), [['b', 'gespeichert'], ['a', 'uebersprungen'], ['c', 'offen']]);
  assert.deepEqual([z.gespeichert, z.uebersprungen, z.offen], [1, 1, 1]);
  assert.deepEqual(z.handlungsbedarf.map((x) => x.volkId), ['b']);
  assert.equal(z.handlungsbedarf[0].empfehlungen[0].stufe, 'dringend');
  assert.ok(z.handlungsbedarf[0].empfehlungen.every((e) => e.stufe !== 'hinweis'));
  assert.deepEqual(z.erinnerungen.map((a) => a.id), ['t4', 't1']);
  // Zurückgestellte Empfehlungen filtert die Ansicht über sichtbar heraus
  const ruhig = rundgangZusammenfassung(rg, { voelker, eintraege, aufgaben, heute: '2026-05-12', sichtbar: () => [] });
  assert.deepEqual(ruhig.handlungsbedarf, []);
});

test('Markieren: gespeicherte Durchsicht wird gemerkt (Zurückspringen bearbeitet sie)', () => {
  let rg = neuerRundgang(stand, voelker);
  rg = rundgangMarkieren(rg, 'a', 'gespeichert', 'e7');
  assert.deepEqual(rg.eintraege, { a: 'e7' });
  rg = rundgangMarkieren(rg, 'b', 'gespeichert');
  assert.deepEqual(rg.eintraege, { a: 'e7' });
  rg = rundgangMarkieren(rg, 'a', 'gespeichert', 'e7');
  assert.deepEqual(rg.eintraege, { a: 'e7' });
});

test('Unterbrochener Rundgang gilt nur am selben Tag bzw. bis 12 Stunden', () => {
  const um = (tag, std) => new Date(2026, 9, tag, std).getTime();
  assert.equal(rundgangAktuell({ start: um(15, 7) }, um(15, 21)), true); // selber Tag, 14 h
  assert.equal(rundgangAktuell({ start: um(15, 23) }, um(16, 1)), true); // über Mitternacht, 2 h
  assert.equal(rundgangAktuell({ start: um(15, 7) }, um(16, 7)), false);
  assert.equal(rundgangAktuell({ start: um(8, 10) }, um(15, 10)), false);
  assert.equal(rundgangAktuell({}, um(15, 10)), false);
  assert.equal(rundgangAktuell(null), false);
});

// Folgearbeit 2: Aufstellungsreihenfolge auf der Stände-Seite festlegen
test('Reihenfolge: Volk nach oben/unten verschieben', () => {
  const ids = ['b', 'a', 'c'];
  assert.deepEqual(reihenfolgeVerschieben(ids, 'a', -1), ['a', 'b', 'c']);
  assert.deepEqual(reihenfolgeVerschieben(ids, 'a', 1), ['b', 'c', 'a']);
  // am Rand und bei unbekannter Id unverändert, die Eingabe bleibt unangetastet
  assert.deepEqual(reihenfolgeVerschieben(ids, 'b', -1), ['b', 'a', 'c']);
  assert.deepEqual(reihenfolgeVerschieben(ids, 'c', 1), ['b', 'a', 'c']);
  assert.deepEqual(reihenfolgeVerschieben(ids, 'zz', 1), ['b', 'a', 'c']);
  assert.deepEqual(ids, ['b', 'a', 'c']);
});

test('Reihenfolge: gespeicherter Wert, Nummernfolge bleibt leer, neue Völker hinten nach Nummer', () => {
  assert.deepEqual(reihenfolgeWert(['b', 'a', 'c'], voelker, stand), []);
  assert.deepEqual(reihenfolgeWert(['c', 'b', 'a'], voelker, stand), ['c', 'b', 'a']);
  // Gespeicherte Reihenfolge, danach kommt ein Ableger (Nummer 0) dazu: er steht hinten, nicht nach Nummer vorn
  const mitAbleger = [...voelker, { id: 'n', nummer: '0', standId: 's1', status: 'aktiv' }];
  assert.deepEqual(rundgangReihenfolge(mitAbleger, { ...stand, reihenfolge: reihenfolgeWert(['c', 'b', 'a'], voelker, stand) }), ['c', 'b', 'a', 'n']);
});

// Nachbesserung Folgearbeit 2: nicht angezeigte Völker behalten ihren Platz
test('Reihenfolge: inaktive oder weggewanderte Völker behalten ihren Platz, „Nach Nummer“ leert', () => {
  const st = { ...stand, reihenfolge: ['c', 'x', 'b', 'a'] };
  // x ist aufgelöst und wird nicht angezeigt; nach dem Verschieben steht es weiter hinter c
  assert.deepEqual(reihenfolgeWert(['b', 'c', 'a'], voelker, st), ['b', 'c', 'x', 'a']);
  // Vorne in der alten Liste: bleibt vorn
  assert.deepEqual(reihenfolgeWert(['c', 'a', 'b'], voelker, { ...stand, reihenfolge: ['x', 'c', 'b', 'a'] }), ['x', 'c', 'a', 'b']);
  // Gelöschte Völker fallen heraus, doppelte Ids auch
  assert.deepEqual(reihenfolgeWert(['c', 'a', 'b'], voelker, { ...stand, reihenfolge: ['weg', 'c', 'c', 'a'] }), ['c', 'a', 'b']);
  // Sichtbar in Nummernfolge, aber mit gemerktem Platz: bleibt gespeichert; ausdrücklich „Nach Nummer“: leer
  assert.deepEqual(reihenfolgeWert(['b', 'a', 'c'], voelker, { ...stand, reihenfolge: ['x', 'c'] }), ['x', 'b', 'a', 'c']);
  assert.deepEqual(reihenfolgeWert(['b', 'a', 'c'], voelker, { ...stand, reihenfolge: ['x', 'c'] }, { nachNummer: true }), []);
  // Wieder aktiv: x steht an seinem alten Platz
  const zurueck = voelker.map((v) => (v.id === 'x' ? { ...v, status: 'aktiv' } : v));
  assert.deepEqual(rundgangReihenfolge(zurueck, { ...stand, reihenfolge: reihenfolgeWert(['b', 'c', 'a'], voelker, st) }), ['b', 'c', 'x', 'a']);
});
