import test from 'node:test';
import assert from 'node:assert/strict';

// Englische App vortäuschen, bevor i18n.js die Sprache festlegt
globalThis.document = {};
globalThis.localStorage = { getItem: () => 'en' };
const { parseBefehl, nachrichtDeuten, endeAbtrennen, faulbrutImText, rueckfrageAntwort, antwortKlein, mitSprache, BEISPIELE } = await import('../imker-app/js/englisch.js');

const voelker = Array.from({ length: 9 }, (_, i) => ({ id: `v${i + 1}`, nummer: String(i + 1), name: i === 1 ? 'Berta' : '', standId: i < 3 ? 'a' : 'b', status: 'aktiv', koenigin: {} }));
const staende = [{ id: 'a', name: 'Hausgarten' }, { id: 'b', name: 'Home Yard' }];
const optionen = { voelker, staende, heute: '2026-12-23' };
const deute = (t) => nachrichtDeuten(t, optionen);
const felder = (t) => deute(t).felder;

test('Durchsicht mit englischer Notiz', () => {
  const r = deute('Colony three queen not seen, no eggs or larvae, capped brood on four frames. The lid is loose.');
  assert.deepEqual([r.typ, r.volkIds], ['durchsicht', ['v3']]);
  assert.deepEqual(r.felder, { koeniginGesehen: false, stifte: false, offeneBrut: false, verdeckelteBrut: true, besetzteWaben: 4, notiz: 'Lid is loose' });
});

test('Mehrere Völker in einer Nachricht', () => {
  const r = deute('Colony 1 weighs 32 kilos, queen seen. Colony 2 28 kilos, low on stores');
  assert.equal(r.aktion, 'mehrere');
  const je = Object.fromEntries(r.abschnitte.map((a) => [a.volkIds[0], a.eintraege.map((e) => e.felder)]));
  assert.deepEqual(je.v1, [{ kg: 32 }, { koeniginGesehen: true }]);
  assert.deepEqual(je.v2, [{ kg: 28 }, { futter: 'knapp' }]);
});

test('Zahlen, Pfund und Milben', () => {
  assert.deepEqual(felder('Colony 1 weighs thirty one point five kilos'), { kg: 31.5 });
  assert.equal(felder('Colony 1 weighs 70 pounds').kg, 31.8);
  assert.deepEqual(felder('Varroa colony 1: 24 mites in 3 days'), { methode: 'gemuell', milben: 24, tage: 3 });
  assert.deepEqual(felder('Colony 1 daily mite drop is 4'), { methode: 'gemuell', milben: 4, tage: 1 });
});

test('Geplantes und Verneintes wird nie als erledigt eingetragen', () => {
  for (const t of ['Colony 5 not treated yet', 'Colony 5 no treatment needed', 'Colony 5 needs to be fed 5 litres', 'Colony 5 will be treated with oxalic acid tomorrow', 'I will treat colony 5 with formic acid next week']) {
    const r = deute(t);
    assert.ok(!['behandlung', 'fuetterung'].includes(r.typ) && r.aktion !== 'mehrere', `${t}: ${r.typ}`);
  }
  assert.equal(felder('Colony 3 did not see the queen').koeniginGesehen, false);
});

test('Faulbrut-Verdacht wird erkannt, auch in Umschreibungen', () => {
  assert.deepEqual(felder('Colony 5 maybe foulbrood').krankheit, ['faulbrut_verdacht']);
  assert.equal(faulbrutImText('looks like foulbrood to me'), true);
  assert.equal(faulbrutImText('queen seen, calm'), false);
});

test('Umsetzen zwischen Völkern ist kein Bereich und kein Eintrag', () => {
  const r = deute('Moved two frames of brood from colony 2 to colony 3');
  assert.deepEqual([r.aktion, r.volkIds], ['unbekannt', ['v2', 'v3']]);
});

test('Erinnerung, Name und typische Hörfehler', () => {
  const r = deute('Remind me tomorrow to feed colony 2');
  assert.deepEqual([r.aktion, r.aufgabe.titel, r.aufgabe.faellig], ['aufgabe', 'Feed', '2026-12-24']);
  assert.deepEqual(deute('Colony Berta weighs 28 kilos').volkIds, ['v2']);
  assert.equal(felder('Colony 1 capped queen sells').weiselzellen, 'verdeckelt');
});

test('Formular: speichern, weiter, überspringen', () => {
  const f = (t) => parseBefehl(t, { ...optionen, formular: 'durchsicht' }).aktion;
  assert.deepEqual([f('save'), f('done'), f('cancel')], ['speichern', 'stopp', 'abbrechen']);
  assert.equal(parseBefehl('queen seen', { ...optionen, formular: 'durchsicht' }).felder.koeniginGesehen, true);
});

test('Krankheitszeichen zurücknehmen setzt sie nicht', () => {
  for (const t of ['foulbrood no', 'no foulbrood', 'delete chalkbrood', 'chalkbrood no', 'no chalkbrood']) {
    const r = parseBefehl(t, { ...optionen, formular: 'durchsicht' });
    assert.equal(((r.felder || {}).krankheit || []).length, 0, `${t}: ${JSON.stringify(r)}`);
  }
});

test('Ende der Nachricht und Antworten', () => {
  assert.deepEqual(endeAbtrennen("queen seen, that's it"), { text: 'queen seen', ende: true });
  assert.equal(endeAbtrennen('inspection done yesterday').ende, false);
  assert.deepEqual(['yes', 'no', 'change'].map((x) => rueckfrageAntwort(x)), ['ja', 'nein', 'aendern']);
  assert.equal(antwortKlein('three days'), '3 tage');
  assert.equal(mitSprache('audio/webm;codecs=opus'), 'audio/webm;codecs=opus;lang=en');
});

test('Jedes Beispiel der Hilfe wird verstanden', () => {
  for (const g of BEISPIELE) for (const s of g.saetze) assert.notEqual(deute(s).aktion, 'unbekannt', s);
});
