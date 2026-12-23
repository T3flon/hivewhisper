// Zusammenspiel der Welle-3-Bahnen: Rundgang, Wanderung, Volk auflösen, Ableger, Gesundheit
import test from 'node:test';
import assert from 'node:assert/strict';
import { VOLK_AKTIONEN, volkAktion, aufgabenNachAbgang } from '../imker-app/js/volkaktionen.js';
import { rundgangReihenfolge } from '../imker-app/js/rundgang.js';
import { ablegerVoelker } from '../imker-app/js/ableger.js';
import { wanderungPlanen } from '../imker-app/js/wanderung.js';
import { ablegerAufgaben, empfehlungenFuerVolk } from '../imker-app/js/logik.js';

test('Stockkarte: Reihenfolge der Volk-Aktionen, inaktive Völker ohne Aktionen', () => {
  assert.deepEqual(VOLK_AKTIONEN.map((a) => a.id), ['koenigin', 'ableger', 'wandern', 'aufloesen']);
  for (const a of VOLK_AKTIONEN) {
    assert.equal(a.sichtbar({ status: 'aktiv' }), true, a.id);
    for (const status of ['eingegangen', 'aufgeloest', 'vereinigt', 'verkauft']) assert.equal(a.sichtbar({ status }), false, `${a.id} ${status}`);
  }
  assert.ok(volkAktion('ableger'));
});

test('Rundgang: Ableger sind dabei, aufgelöste und umgestellte Völker nicht', () => {
  const stand = { id: 's1', name: 'Hausgarten' };
  const mutter = { id: 'm', nummer: '2', standId: 's1', status: 'aktiv', koenigin: {} };
  const bestand = [mutter, { id: 'x', nummer: '1', standId: 's1', status: 'eingegangen' }, { id: 'y', nummer: '3', standId: 's1' }];
  const [ableger] = ablegerVoelker(mutter, bestand, { datum: '2026-05-10', standId: 's1' }).map((v, i) => ({ ...v, id: `a${i}` }));
  // Wanderung von Volk 3 auf die Obstwiese: der Stand des Volkes ändert sich
  const plan = wanderungPlanen({ voelker: [bestand[2]], datum: '2026-05-12', nachStandId: 's2', staende: [stand, { id: 's2', name: 'Obstwiese' }] });
  assert.equal(plan.eintraege[0].nachStandId, 's2');
  const umgestellt = { ...bestand[2], standId: 's2' };
  assert.deepEqual(rundgangReihenfolge([mutter, bestand[1], umgestellt, ableger], stand), ['m', 'a0']);
  assert.deepEqual(rundgangReihenfolge([umgestellt], { id: 's2' }), ['y']);
});

test('Volk auflösen schließt auch die Ableger-Erinnerungen des Volkes', () => {
  const aufgaben = ablegerAufgaben('nachschaffung', '2026-05-10').map((a, i) => ({ id: `t${i}`, titel: a.titel, faellig: a.faellig, volkId: 'a0', erledigt: false, quelle: 'ableger' }));
  const r = aufgabenNachAbgang(aufgaben, 'a0', '2026-05-20');
  assert.equal(r.length, aufgaben.length);
  assert.ok(r.every((a) => a.erledigt && a.erledigtAm === '2026-05-20'));
});

test('Faulbrut-Verdacht ist dringend (kein „Später“) und bietet den Anruf an', () => {
  const volk = { id: 'v1', nummer: '1', status: 'aktiv' };
  const e = [{ id: 'd', volkId: 'v1', typ: 'durchsicht', datum: '2026-06-01', krankheit: ['faulbrut_verdacht'] }];
  const f = empfehlungenFuerVolk(volk, e, '2026-06-02', { veterinaeramt: 'Tel. 05551 18-0' }).find((x) => x.id === 'faulbrut');
  assert.equal(f.stufe, 'dringend');
  assert.ok(f.aktionen.some((a) => a.href === 'tel:05551180'));
});

// QA Gesamttest Funktion: Faulbrut-Verdacht bei Abgang, Ableger-Doppelung, Jahreszeit, Rundgang-Entwurf
test('Faulbrut-Verdacht verschwindet nicht mit dem Abgang des Volkes', async () => {
  const { alleEmpfehlungen, faulbrutMeldungOffen } = await import('../imker-app/js/logik.js');
  const ds = { id: 'd1', volkId: 'v2', typ: 'durchsicht', datum: '2026-10-20', krankheit: ['faulbrut_verdacht'] };
  const abgang = { id: 'a1', volkId: 'v2', typ: 'abgang', datum: '2026-10-20', status: 'vereinigt', zielVolkId: 'v1' };
  const v1 = { id: 'v1', nummer: '1', status: 'aktiv' };
  const v2 = { id: 'v2', nummer: '2', status: 'vereinigt', statusDatum: '2026-10-20' };
  const betrieb = { veterinaeramt: 'Kreis Musterland, Tel. 05551 18-0' };
  const [k] = empfehlungenFuerVolk(v2, [ds, abgang], '2026-10-20', betrieb);
  assert.equal(k.id, 'faulbrut');
  assert.equal(k.stufe, 'dringend');
  assert.equal(k.verdachtDatum, '2026-10-20');
  assert.match(k.titel, /vereinigt, Meldung offen/);
  assert.match(k.text, /vereinigt wurde, kann ebenfalls betroffen sein/);
  assert.deepEqual(k.aktionen.slice(0, 2).map((a) => a.href || a.aktion), ['tel:05551180', 'faulbrut-gemeldet']);
  // Auf Heute und unter Aufgaben: abgegangene Völker kommen über alleVoelker dazu, ohne weitere Empfehlungen
  const alle = alleEmpfehlungen([v1], [ds, abgang], '2026-10-20', betrieb, [v1, v2]);
  assert.deepEqual(alle.filter((e) => e.volkId === 'v2').map((e) => e.id), ['faulbrut']);
  // Auch nach mehr als 60 Tagen offen, bis gemeldet oder ausgeräumt
  assert.ok(faulbrutMeldungOffen(v2, [ds], '2027-03-01'));
  assert.equal(faulbrutMeldungOffen({ ...v2, faulbrutGemeldet: '2026-10-20' }, [ds], '2026-10-21'), null);
  assert.deepEqual(empfehlungenFuerVolk({ ...v2, faulbrutGemeldet: '2026-10-20' }, [ds], '2026-10-21', betrieb), []);
  // Ein späterer Verdacht nach einer älteren Meldung ist wieder offen
  assert.ok(faulbrutMeldungOffen({ ...v2, faulbrutGemeldet: '2026-08-01' }, [ds], '2026-10-21'));
  const aus = { id: 'd2', volkId: 'v2', typ: 'durchsicht', datum: '2026-10-19', krankheit: [], faulbrutAusgeraeumt: true };
  assert.equal(faulbrutMeldungOffen(v2, [{ ...ds, datum: '2026-10-01' }, aus], '2026-10-20'), null);
  // Ohne Verdacht bleibt ein abgegangenes Volk ohne Empfehlungen; aktive Völker unverändert
  assert.deepEqual(empfehlungenFuerVolk(v2, [abgang], '2026-10-20', betrieb), []);
  assert.equal(faulbrutMeldungOffen(v1, [ds], '2026-10-20'), null);
});

test('Ableger über „Später“ und Stockkarte: Muttervolk-Kontrolle nicht doppelt', async () => {
  const { mutterAufgabenNachAbleger } = await import('../imker-app/js/logik.js');
  const titel = 'Muttervolk: auf Nachschaffungs-/Schwarmzellen prüfen';
  assert.deepEqual(mutterAufgabenNachAbleger([], 'm', '2026-10-20'), [{ titel, faellig: '2026-10-27' }]);
  const ausDurchsicht = [{ id: 't', volkId: 'm', titel, faellig: '2026-10-27', erledigt: false }];
  assert.deepEqual(mutterAufgabenNachAbleger(ausDurchsicht, 'm', '2026-10-20'), []);
  // Erledigt, älter als die Bildung oder an einem anderen Volk: neu anlegen
  assert.equal(mutterAufgabenNachAbleger([{ ...ausDurchsicht[0], erledigt: true }], 'm', '2026-10-20').length, 1);
  assert.equal(mutterAufgabenNachAbleger([{ ...ausDurchsicht[0], faellig: '2026-06-01' }], 'm', '2026-10-20').length, 1);
  assert.equal(mutterAufgabenNachAbleger([{ ...ausDurchsicht[0], volkId: 'x' }], 'm', '2026-10-20').length, 1);
  assert.deepEqual(mutterAufgabenNachAbleger([], 'm', '2026-05-10', 'zwischenableger').map((a) => a.titel), ['Auf neue Schwarmzellen kontrollieren']);
});

test('Ableger: Hinweis auf fehlende Drohnen außerhalb der Ablegerzeit (Richtwert)', async () => {
  const { ablegerBegattungUnsicher } = await import('../imker-app/js/logik.js');
  assert.equal(ablegerBegattungUnsicher('2026-10-20', 'nachschaffung'), 'spaet');
  assert.equal(ablegerBegattungUnsicher('2026-08-01', 'reife_zelle'), 'spaet');
  assert.equal(ablegerBegattungUnsicher('2026-07-31', 'unbegattet'), null);
  assert.equal(ablegerBegattungUnsicher('2026-05-20', 'nachschaffung'), null);
  assert.equal(ablegerBegattungUnsicher('2026-03-20', 'nachschaffung'), 'frueh');
  // Begattete Königin oder die des Muttervolkes: kein Hinweis
  assert.equal(ablegerBegattungUnsicher('2026-10-20', 'begattet'), null);
  assert.equal(ablegerBegattungUnsicher('2026-10-20', 'mutterkoenigin'), null);
  assert.equal(ablegerBegattungUnsicher('', 'nachschaffung'), null);
});

test('Rundgang: Entwurf beim Verlassen ohne Speichern, beim Fortsetzen nur abweichende Felder', async () => {
  const { neuerRundgang, rundgangEntwurf, entwurfAbweichungen, rundgangMarkieren } = await import('../imker-app/js/rundgang.js');
  const rg = neuerRundgang({ id: 's1' }, [{ id: 'a', nummer: '1', standId: 's1' }, { id: 'b', nummer: '2', standId: 's1' }], { jetzt: 1 });
  const werte = { datum: '2026-10-20', volkId: 'b', futter: 'knapp', weiselzellen: 'bestiftet', krankheit: [], notiz: '' };
  const mit = rundgangEntwurf(rg, 'b', werte);
  assert.deepEqual(mit.entwuerfe, { b: werte });
  assert.equal(rg.entwuerfe, undefined);
  // Markieren und andere Änderungen am Rundgang behalten den Entwurf
  assert.deepEqual(rundgangMarkieren(mit, 'a', 'gespeichert', 'e1').entwuerfe, { b: werte });
  assert.deepEqual(rundgangEntwurf(mit, 'b', null).entwuerfe, {});
  const frisch = { datum: '2026-10-20', volkId: 'b', futter: null, weiselzellen: 'keine', krankheit: [], notiz: '' };
  assert.deepEqual(entwurfAbweichungen(werte, frisch), { futter: 'knapp', weiselzellen: 'bestiftet' });
  // Felder, die das Formular nicht kennt, und das Volk selbst bleiben außen vor
  assert.deepEqual(entwurfAbweichungen({ ...werte, volkId: 'x', unbekannt: 1 }, frisch), { futter: 'knapp', weiselzellen: 'bestiftet' });
  assert.deepEqual(entwurfAbweichungen(null, frisch), {});
});
