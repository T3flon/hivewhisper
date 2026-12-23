import test from 'node:test';
import assert from 'node:assert/strict';
import {
  empfehlungSchluessel, rueckstellungAktiv, zurueckgestellteFiltern, rueckstellungenBereinigen,
  koeniginWechselAnwenden, koeniginnenChronik, VOLK_AKTIONEN, volkAktion, koeniginBeginn, aufgabeBetrifftVolk,
  rueckstellungenAufgabeKuerzen, aufgabeOhneVolk, koeniginUntergrenze,
  rueckstellungenAusDatensaetzen, rueckstellungenSetzen, rueckstellungen, rueckstellungId, volkAktionenAufteilen,
} from '../imker-app/js/volkaktionen.js';
import * as db from '../imker-app/js/db.js';

const emp = (id, volkId, stufe = 'hinweis') => ({ id, volkId, stufe, titel: id, text: '' });

test('Rückstellung „Später“ gilt bis vor dem Datum', () => {
  assert.equal(rueckstellungAktiv('2026-10-11', '2026-10-08'), true);
  assert.equal(rueckstellungAktiv('2026-10-11', '2026-10-10'), true);
  assert.equal(rueckstellungAktiv('2026-10-11', '2026-10-11'), false);
  assert.equal(rueckstellungAktiv(undefined, '2026-10-08'), false);
  assert.equal(rueckstellungAktiv(null, '2026-10-08'), false);
});

test('Rückstellung „Als Aufgabe“ gilt, solange die Aufgabe offen ist', () => {
  const offen = new Set(['a1']);
  const istOffen = (id) => offen.has(id);
  assert.equal(rueckstellungAktiv({ aufgabe: 'a1' }, '2026-10-08', istOffen), true);
  offen.delete('a1');
  assert.equal(rueckstellungAktiv({ aufgabe: 'a1' }, '2026-10-08', istOffen), false);
  assert.equal(rueckstellungAktiv({ aufgabe: 'a1' }, '2026-10-08'), false);
});

test('Zurückgestellte Empfehlungen werden je Volk ausgefiltert und kommen wieder', () => {
  const liste = [emp('durchsicht', 'v1'), emp('durchsicht', 'v2'), emp('varroa-kontrolle', 'v1')];
  const r = { 'durchsicht|v1': '2026-10-11', 'varroa-kontrolle|v1': { aufgabe: 'a1' } };
  assert.equal(empfehlungSchluessel(liste[0]), 'durchsicht|v1');
  const offen = (id) => id === 'a1';
  assert.deepEqual(zurueckgestellteFiltern(liste, r, '2026-10-08', offen).map(empfehlungSchluessel), ['durchsicht|v2']);
  // drei Tage später ist „Später“ abgelaufen, die Aufgabe ist erledigt
  assert.equal(zurueckgestellteFiltern(liste, r, '2026-10-11', () => false).length, 3);
  // ohne Datensatz (alte Daten) bleibt alles sichtbar
  assert.equal(zurueckgestellteFiltern(liste, undefined, '2026-10-08').length, 3);
});

test('Rückstellung verdeckt keine Eskalation (gelb → rot, Hinweis → dringend)', () => {
  const t = '2026-10-09';
  const r = {
    'varroa|v1': { bis: '2026-10-11', stufe: 'warnung' },
    'restentmilbung|v2': { aufgabe: 'a1', stufe: 'hinweis' },
    'durchsicht|v3': { bis: '2026-10-11', stufe: 'hinweis' },
  };
  const offen = () => true;
  // gleiche Stufe bleibt ausgeblendet
  assert.equal(zurueckgestellteFiltern([emp('varroa', 'v1', 'warnung')], r, t, offen).length, 0);
  // rote Varroa unter derselben id erscheint wieder, ebenso der dringende Restentmilbungs-Alarm trotz offener Aufgabe
  assert.deepEqual(zurueckgestellteFiltern([emp('varroa', 'v1', 'dringend'), emp('restentmilbung', 'v2', 'dringend')], r, t, offen)
    .map(empfehlungSchluessel), ['varroa|v1', 'restentmilbung|v2']);
  assert.equal(zurueckgestellteFiltern([emp('durchsicht', 'v3', 'warnung')], r, t, offen).length, 1);
  // leichter geworden: bleibt ausgeblendet
  assert.equal(zurueckgestellteFiltern([emp('varroa', 'v1', 'hinweis')], r, t, offen).length, 0);
  // alter Datensatz ohne Stufe gilt als Hinweis: nur Hinweise bleiben verborgen
  assert.equal(rueckstellungAktiv('2026-10-11', t, offen, 'hinweis'), true);
  assert.equal(rueckstellungAktiv('2026-10-11', t, offen, 'warnung'), false);
  assert.equal(rueckstellungAktiv({ bis: '2026-10-11', stufe: 'warnung' }, '2026-10-11', offen, 'warnung'), false);
});

test('Sammelaufgabe gehört zu jedem ihrer Völker', () => {
  assert.equal(aufgabeBetrifftVolk({ volkId: 'v1' }, 'v1'), true);
  assert.equal(aufgabeBetrifftVolk({ volkId: null, volkIds: ['v1', 'v2'] }, 'v2'), true);
  assert.equal(aufgabeBetrifftVolk({ volkId: null, volkIds: ['v1', 'v2'] }, 'v3'), false);
  assert.equal(aufgabeBetrifftVolk({ volkId: 'v4', volkIds: null }, 'v1'), false);
  assert.equal(aufgabeBetrifftVolk(null, 'v1'), false);
});

test('Abgelaufene Rückstellungen werden beim Speichern entfernt', () => {
  const r = { 'a|1': '2026-10-01', 'b|1': '2026-10-20', 'c|1': { aufgabe: 'x' }, 'd|1': { aufgabe: 'y' } };
  assert.deepEqual(rueckstellungenBereinigen(r, '2026-10-08', (id) => id === 'y'), { 'b|1': '2026-10-20', 'd|1': { aufgabe: 'y' } });
});

test('Königinwechsel archiviert die alte Königin und setzt die neue ab dem Datum', () => {
  const volk = { id: 'v3', nummer: '3', koenigin: { jahr: 2023, rasse: 'Buckfast', herkunft: 'Gekauft (begattet)', gezeichnet: true } };
  const { volk: neu, notiz } = koeniginWechselAnwenden(volk, {
    datum: '2026-06-10', grund: 'umgeweiselt', neu: { jahr: 2026, rasse: '', herkunft: 'Stille Umweiselung', gezeichnet: true, beschnitten: null },
  });
  assert.deepEqual(neu.koenigin, { jahr: 2026, herkunft: 'Stille Umweiselung', gezeichnet: true, von: '2026-06-10' });
  assert.equal(neu.koeniginnen.length, 1);
  assert.deepEqual(neu.koeniginnen[0], { ...volk.koenigin, bis: '2026-06-10', grund: 'umgeweiselt' });
  assert.equal(neu.id, 'v3');
  assert.match(notiz, /^Königinwechsel \(still umgeweiselt\): neue Königin 2026 \(weiß\)/);
  assert.match(notiz, /vorher 2023 \(rot\)/);
  // Merkmale der alten Königin werden nicht übernommen
  assert.equal(neu.koenigin.rasse, undefined);
  assert.equal(volk.koeniginnen, undefined, 'Eingabe bleibt unverändert');
  // zweiter Wechsel hängt an
  const zwei = koeniginWechselAnwenden(neu, { datum: '2027-05-01', grund: 'schwarm', neu: { jahr: 2027 } }).volk;
  assert.equal(zwei.koeniginnen.length, 2);
  assert.equal(zwei.koeniginnen[1].von, '2026-06-10');
  assert.equal(zwei.koeniginnen[1].bis, '2027-05-01');
});

test('Königinwechsel ohne bekannte Vorgängerin legt keinen leeren Archiveintrag an', () => {
  const { volk } = koeniginWechselAnwenden({ id: 'v', koenigin: {} }, { datum: '2026-06-10', neu: { jahr: 2026 } });
  assert.deepEqual(volk.koeniginnen, []);
  assert.equal(volk.koenigin.von, '2026-06-10');
});

test('Königinwechsel vor dem Beginn der aktuellen Königin wird abgelehnt', () => {
  const volk = { id: 'v3', koenigin: { jahr: 2023 } };
  const eins = koeniginWechselAnwenden(volk, { datum: '2026-10-08', grund: 'umgeweiselt', neu: { jahr: 2026 } }).volk;
  assert.equal(koeniginBeginn(eins), '2026-10-08');
  assert.throws(() => koeniginWechselAnwenden(eins, { datum: '2026-06-01', neu: { jahr: 2026 } }), RangeError);
  // Beginn aus dem Archiv, wenn der aktuellen Königin das „von“ fehlt (z. B. alte Daten)
  const ohneVon = { ...eins, koenigin: { jahr: 2026 } };
  assert.equal(koeniginBeginn(ohneVon), '2026-10-08');
  assert.throws(() => koeniginWechselAnwenden(ohneVon, { datum: '2026-10-07', neu: {} }), RangeError);
  const zwei = koeniginWechselAnwenden(ohneVon, { datum: '2026-10-08', neu: { jahr: 2026 } }).volk;
  assert.deepEqual(zwei.koeniginnen.map((k) => [k.von, k.bis]), [[undefined, '2026-10-08'], ['2026-10-08', '2026-10-08']]);
  assert.equal(koeniginBeginn({ koenigin: { jahr: 2025 } }), null);
});

test('Königin verloren: keine erfundene neue Königin in der Notiz', () => {
  const volk = { id: 'v3', koenigin: { jahr: 2023 } };
  const { volk: neu, notiz } = koeniginWechselAnwenden(volk, { datum: '2026-10-08', grund: 'verloren', neu: { jahr: null, rasse: '', gezeichnet: null } });
  assert.deepEqual(neu.koenigin, { von: '2026-10-08' });
  assert.equal(notiz, 'Königin 2023 (rot) verloren, noch keine neue Königin');
  assert.equal(neu.koeniginnen[0].grund, 'verloren');
  // die neue Königin kommt später: kein leerer Archiveintrag für die Zeit ohne Königin
  const spaeter = koeniginWechselAnwenden(neu, { datum: '2026-10-20', grund: 'nachschaffung', neu: { jahr: 2026 } });
  assert.deepEqual(spaeter.volk.koeniginnen.map((k) => k.grund), ['verloren']);
  assert.deepEqual(spaeter.volk.koenigin, { jahr: 2026, von: '2026-10-20' });
  assert.throws(() => koeniginWechselAnwenden(neu, { datum: '2026-10-01', neu: { jahr: 2026 } }), RangeError);
  // mit bereits vorhandener neuer Königin bleibt es ein Wechsel
  assert.match(koeniginWechselAnwenden(volk, { datum: '2026-10-08', grund: 'verloren', neu: { jahr: 2026 } }).notiz, /^Königinwechsel \(verloren\): neue Königin 2026/);
});

test('Bewertungsdurchschnitte je Königin-Zeitraum', () => {
  const ds = (datum, sanftmut) => ({ typ: 'durchsicht', datum, sanftmut });
  const volk = { koenigin: { jahr: 2026, von: '2026-06-10' }, koeniginnen: [{ jahr: 2023, bis: '2026-06-10', grund: 'umgeweiselt' }] };
  const ev = [ds('2026-05-01', 2), ds('2026-05-20', 1), ds('2026-06-10', 4), ds('2026-07-01', 3)];
  const chronik = koeniginnenChronik(volk, ev);
  assert.equal(chronik.length, 2);
  assert.equal(chronik[0].aktuell, true);
  assert.equal(chronik[0].bewertung.sanftmut, 3.5);
  assert.equal(chronik[1].bewertung.sanftmut, 1.5);
  assert.equal(chronik[1].bewertung.wabensitz, null);
  // ohne Historie: nur die aktuelle Königin über den ganzen Zeitraum
  assert.equal(koeniginnenChronik({ koenigin: { jahr: 2025 } }, ev)[0].bewertung.sanftmut, 2.5);
});

test('VOLK_AKTIONEN ist erweiterbar und blendet bei inaktiven Völkern aus', () => {
  const k = volkAktion('koenigin');
  assert.ok(k && k.titel === 'Königin wechseln' && typeof k.ausfuehren === 'function');
  assert.equal(k.sichtbar({ status: 'aktiv' }), true);
  assert.equal(k.sichtbar({}), true);
  assert.equal(k.sichtbar({ status: 'aufgeloest' }), false);
  VOLK_AKTIONEN.push({ id: 'test', titel: 'Test', icon: 'notiz', sichtbar: () => true, ausfuehren: () => {} });
  assert.equal(volkAktion('test').titel, 'Test');
  VOLK_AKTIONEN.pop();
});

test('Dringende Alarme bleiben trotz „Als Aufgabe merken“ sichtbar', () => {
  const t = '2026-05-20';
  const r = { 'schwarmzellen|v2': { aufgabe: 'a1', stufe: 'dringend' }, 'varroa|v4': { aufgabe: 'a2', stufe: 'dringend' }, 'durchsicht|v1': { aufgabe: 'a3', stufe: 'hinweis' } };
  const offen = () => true;
  assert.deepEqual(zurueckgestellteFiltern([emp('schwarmzellen', 'v2', 'dringend'), emp('varroa', 'v4', 'dringend'), emp('durchsicht', 'v1')], r, t, offen)
    .map(empfehlungSchluessel), ['schwarmzellen|v2', 'varroa|v4']);
  assert.equal(rueckstellungAktiv({ bis: '2026-05-23', stufe: 'dringend' }, t, offen, 'dringend'), false);
  // der Datensatz bleibt erhalten, solange die Aufgabe offen ist (für den Verweis „Als Aufgabe gemerkt“)
  assert.deepEqual(Object.keys(rueckstellungenBereinigen(r, t, offen)), Object.keys(r));
});

test('Sammelaufgabe einem Volk zugeordnet: Rückstellungen der übrigen Völker lösen sich', () => {
  const r = { 'durchsicht|v1': { aufgabe: 'a1' }, 'durchsicht|v2': { aufgabe: 'a1' }, 'durchsicht|v3': { aufgabe: 'a9' }, 'futter|v2': '2026-10-12' };
  assert.deepEqual(Object.keys(rueckstellungenAufgabeKuerzen(r, 'a1', ['v2'])), ['durchsicht|v2', 'durchsicht|v3', 'futter|v2']);
  assert.deepEqual(Object.keys(rueckstellungenAufgabeKuerzen(r, 'a1', [])), ['durchsicht|v3', 'futter|v2']);
  assert.deepEqual(rueckstellungenAufgabeKuerzen(undefined, 'a1'), {});
});

test('Volk aus Sammelaufgabe streichen', () => {
  const a = { id: 'a', titel: 'x', volkId: null, volkIds: ['v1', 'v2', 'v3'] };
  assert.deepEqual(aufgabeOhneVolk(a, 'v2').volkIds, ['v1', 'v3']);
  const zwei = { ...a, volkIds: ['v1', 'v2'] };
  assert.deepEqual([aufgabeOhneVolk(zwei, 'v1').volkId, aufgabeOhneVolk(zwei, 'v1').volkIds], ['v2', null]);
  assert.equal(aufgabeOhneVolk({ ...a, volkIds: ['v1'] }, 'v1'), null);
  assert.equal(aufgabeOhneVolk({ id: 'b', volkId: 'v1' }, 'v1'), undefined);
  assert.equal(aufgabeOhneVolk(a, 'v9'), undefined);
  assert.equal(aufgabeOhneVolk(a, ['v1', 'v2', 'v3']), null);
  assert.deepEqual(aufgabeOhneVolk(a, ['v1', 'v3']).volkId, 'v2');
});

test('Erste erfasste Königin: Zeitraum beginnt frühestens im Schlupfjahr bzw. bei der Gründung', () => {
  const ds = (datum, sanftmut) => ({ typ: 'durchsicht', datum, sanftmut });
  const volk = { id: 'v', koenigin: { jahr: 2025 } };
  const { volk: neu } = koeniginWechselAnwenden(volk, { datum: '2026-07-01', grund: 'ausgetauscht', neu: { jahr: 2026 } });
  const ev = [ds('2023-05-01', 1), ds('2024-05-01', 1), ds('2026-05-01', 4), ds('2026-08-01', 3)];
  const [aktuell, alt] = koeniginnenChronik(neu, ev);
  assert.equal(alt.von, '2025-01-01');
  assert.equal(alt.vonGeschaetzt, true);
  assert.equal(alt.vonJahr, true);
  assert.equal(alt.bewertung.sanftmut, 4);
  assert.equal(aktuell.bewertung.sanftmut, 3);
  // später gegründetes Volk: Gründung ist die Grenze
  assert.deepEqual(koeniginUntergrenze({ jahr: 2023 }, { gegruendet: '2024-05-20' }, '2026-07-01'), { von: '2024-05-20', vonJahr: false });
  assert.deepEqual(koeniginUntergrenze({ jahr: 2025 }, { gegruendet: '2024-05-20' }), { von: '2025-01-01', vonJahr: true });
  // unstimmige Angaben (Grenze nach dem Wechsel) und fehlende Angaben: keine Grenze
  assert.equal(koeniginUntergrenze({ jahr: 2027 }, {}, '2026-07-01'), null);
  assert.equal(koeniginUntergrenze({}, {}), null);
  // gespeichertes „von“ hat Vorrang
  assert.equal(koeniginnenChronik({ koenigin: { jahr: 2026, von: '2026-07-01' }, koeniginnen: [{ jahr: 2025, von: '2025-06-01', bis: '2026-07-01' }] }, ev)[1].vonGeschaetzt, undefined);
});

test('Rückstellungen je Datensatz: zwei Geräte überschreiben sich nicht', () => {
  // Gerät A stellt Volk 1 zurück, Gerät B Volk 2 – beide Datensätze kommen per Abgleich zusammen
  const a = { id: 'zurueckgestellt|durchsicht|v1', geaendert: 100, bis: '2026-10-12', stufe: 'warnung' };
  const b = { id: 'zurueckgestellt|durchsicht|v2', geaendert: 200, aufgabe: 'a7', stufe: 'hinweis' };
  assert.deepEqual(rueckstellungenAusDatensaetzen([a, b, { id: 'betrieb', geaendert: 5 }]), {
    'durchsicht|v1': { bis: '2026-10-12', stufe: 'warnung' }, 'durchsicht|v2': { aufgabe: 'a7', stufe: 'hinweis' },
  });
  // Aufgehoben (Grabstein) zählt nicht mehr
  assert.deepEqual(Object.keys(rueckstellungenAusDatensaetzen([a, { ...b, geloescht: true, geaendert: 300 }])), ['durchsicht|v1']);
  assert.deepEqual(rueckstellungenAusDatensaetzen([]), {});
});

test('Rückstellungen im alten Ein-Datensatz-Format gelten weiter, neuere Einzel-Datensätze haben Vorrang', () => {
  const alt = { id: 'zurueckgestellt', geaendert: 150, liste: { 'varroa|v1': '2026-10-11', 'durchsicht|v1': { aufgabe: 'x', stufe: 'hinweis' }, 'futter|v3': '2026-10-20' } };
  const neuer = { id: 'zurueckgestellt|varroa|v1', geaendert: 160, bis: '2026-10-30', stufe: 'hinweis' };
  const aelter = { id: 'zurueckgestellt|futter|v3', geaendert: 100, geloescht: true };
  const aufgehoben = { id: 'zurueckgestellt|durchsicht|v1', geaendert: 170, geloescht: true };
  assert.deepEqual(rueckstellungenAusDatensaetzen([alt, neuer, aelter, aufgehoben]), {
    'varroa|v1': { bis: '2026-10-30', stufe: 'hinweis' }, 'futter|v3': '2026-10-20',
  });
  // gelöschter Alt-Datensatz (übertragen) zählt nicht
  assert.deepEqual(rueckstellungenAusDatensaetzen([{ ...alt, geloescht: true }]), {});
});

test('Rückstellungen setzen: Einzel-Datensätze, Aufheben, Übernahme vom Altbestand und von anderen Geräten', async () => {
  await db.speichere('einstellungen', { id: 'zurueckgestellt', liste: { 'schwarm|v9': { bis: '2099-01-01', stufe: 'hinweis' }, 'alt|v9': '2000-01-01' } });
  await rueckstellungenSetzen({ 'durchsicht|v1': { bis: '2099-01-02', stufe: 'warnung' } });
  // Der Altbestand ist übertragen (nur Wirksames) und gelöscht
  assert.equal(db.hole('einstellungen', 'zurueckgestellt'), null);
  assert.deepEqual(db.hole('einstellungen', rueckstellungId('schwarm|v9')).bis, '2099-01-01');
  assert.equal(db.hole('einstellungen', rueckstellungId('alt|v9')), null);
  assert.deepEqual(Object.keys(rueckstellungen()).sort(), ['durchsicht|v1', 'schwarm|v9']);
  // Ein anderes Gerät stellt Volk 2 zurück: der Abgleich ergänzt, statt die Liste zu ersetzen
  await db.uebernehme('einstellungen', { id: rueckstellungId('durchsicht|v2'), geaendert: Date.now() + 5000, aufgabe: 'a1', stufe: 'hinweis' });
  assert.deepEqual(Object.keys(rueckstellungen()).sort(), ['durchsicht|v1', 'durchsicht|v2', 'schwarm|v9']);
  await rueckstellungenSetzen({ 'durchsicht|v1': null });
  assert.deepEqual(Object.keys(rueckstellungen()).sort(), ['durchsicht|v2', 'schwarm|v9']);
  assert.ok(db.rohdaten('einstellungen').find((r) => r.id === rueckstellungId('durchsicht|v1')).geloescht);
  // Die Datensätze stehen zum Abgleich an und gehen in die Sicherung
  assert.ok(db.offeneAenderungen().some((o) => o.id === rueckstellungId('schwarm|v9')));
});

test('Stockkarte: seltene Volk-Aktionen hinter „Weitere Aktionen …“, Königin wechseln direkt', () => {
  const v = { id: 'v1', nummer: 1, status: 'aktiv' };
  const { direkt, weitere } = volkAktionenAufteilen(v);
  assert.deepEqual(direkt.map((a) => a.id), ['koenigin']);
  assert.deepEqual(weitere.map((a) => a.id), ['ableger', 'wandern', 'aufloesen']);
  // Auflösen ist als Gefahr abgesetzt; vor der Ellipse ein geschütztes Leerzeichen
  assert.equal(volkAktion('aufloesen').gefahr, true);
  assert.match(volkAktion('aufloesen').titel, /auflösen\u00a0…$/);
  // Inaktives Volk: keine Aktionen
  assert.deepEqual(volkAktionenAufteilen({ ...v, status: 'eingegangen' }), { direkt: [], weitere: [] });
  // Eine einzelne seltene Aktion braucht kein Auswahlfenster
  const eine = [{ id: 'a', selten: true }, { id: 'b' }];
  assert.deepEqual(volkAktionenAufteilen(v, eine).direkt.map((a) => a.id), ['a', 'b']);
});
