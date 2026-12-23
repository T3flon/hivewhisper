import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { volkNeuBefehl, volkVorlage, volkNeuSatz } from '../imker-app/js/volkneu.js';
import { nachrichtDeuten } from '../imker-app/js/nachricht.js';

const staende = [{ id: 's1', name: 'Lindenhof' }, { id: 's2', name: 'Hausgarten' }];
const voelker = [1, 2, 3, 4, 5].map((n) => ({ id: `v${n}`, nummer: String(n), status: 'aktiv', standId: n < 3 ? 's2' : 's1', beute: 'Dadant', erstellt: n, koenigin: { rasse: 'Carnica' } }));
const o = { voelker, staende, heute: '2026-11-22' };

describe('Neues Volk per Sprache', () => {
  test('alles in einem Satz: Nummer, Stand, Herkunft, Beute, Farbe, Königin', () => {
    const r = volkNeuBefehl('Neues Volk 7 am Hausgarten, Kunstschwarm, Zander, blaue Beute. Die Königin ist von 2025, Carnica, gezeichnet.', o);
    assert.equal(r.aktion, 'volkNeu');
    assert.deepEqual({ ...r.volk, koenigin: undefined }, { nummer: '7', name: '', standId: 's2', farbe: 'blau', beute: 'Zander', herkunft: 'Kunstschwarm',
      gegruendet: '2026-11-22', status: 'aktiv', koenigin: undefined, notiz: '', quelle: 'sprache' });
    assert.deepEqual(r.volk.koenigin, { jahr: 2025, rasse: 'Carnica', gezeichnet: true });
    assert.deepEqual(r.vermutet, []);
    assert.equal(volkNeuSatz(r, staende), 'Volk 7 angelegt: Stand Hausgarten, Kunstschwarm, Zander, Königin 2025 Carnica.');
  });

  test('„Lege Volk Nummer 12 an“: gekaufte Königin, Jahr aus der Zeichenfarbe, beschnitten', () => {
    const r = volkNeuBefehl('Lege Volk Nummer zwölf an, Segeberger, gelb, Königin gekauft, Buckfast, blau gezeichnet, Flügel beschnitten', o);
    assert.equal(r.volk.nummer, '12');
    assert.equal(r.volk.farbe, 'gelb');
    assert.equal(r.volk.beute, 'Segeberger');
    assert.equal(r.volk.herkunft, '');
    assert.deepEqual(r.volk.koenigin, { herkunft: 'Gekauft (begattet)', rasse: 'Buckfast', gezeichnet: true, jahr: 2025, beschnitten: true });
    assert.ok(r.vermutet.includes('Jahr 2025 (nach der Zeichenfarbe)'));
  });

  test('Ableger aus einem Volk: Muttervolk, Nachschaffung, Rasse der Mutter, Rest als Notiz', () => {
    const r = volkNeuBefehl('Volk 8 anlegen. Ableger aus Volk 2. Sitzt auf vier Waben.', o);
    assert.equal(r.volk.nummer, '8');
    assert.equal(r.volk.herkunft, 'Ableger');
    assert.equal(r.volk.muttervolkId, 'v2');
    assert.deepEqual(r.volk.koenigin, { rasse: 'Carnica', herkunft: 'Nachschaffung' });
    assert.equal(r.volk.notiz, 'Sitzt auf vier Waben');
  });

  test('Schwarm: Königin ist Schwarmkönigin; „nicht gezeichnet“; Name; gestern', () => {
    assert.deepEqual(volkNeuBefehl('Neues Volk 9, Schwarm eingefangen, sehr sanftmütig', o).volk.koenigin, { herkunft: 'Schwarm' });
    const r = volkNeuBefehl('Neues Volk 11 Lindenhof Kunstschwarm Königin 2026 Carnica nicht gezeichnet', o);
    assert.equal(r.volk.standId, 's1');
    assert.equal(r.volk.koenigin.gezeichnet, false);
    const b = volkNeuBefehl('Ich habe gestern ein neues Volk angelegt, Nummer 10, Name Berta, Begattungsvolk, Königin unbegattet, Linie Troiseck', o);
    assert.equal(b.volk.nummer, '10');
    assert.equal(b.volk.name, 'Berta');
    assert.equal(b.volk.herkunft, 'Begattungsvolk');
    assert.equal(b.volk.gegruendet, '2026-11-21');
    assert.deepEqual(b.volk.koenigin, { herkunft: 'Gekauft (unbegattet)', linie: 'Troiseck' });
  });

  test('ohne Angaben: nächste Nummer, Stand und Beute wie zuletzt, Königin unbekannt', () => {
    const r = volkNeuBefehl('Neues Volk', o);
    assert.equal(r.volk.nummer, '6');
    assert.equal(r.volk.standId, 's1');
    assert.equal(r.volk.beute, 'Dadant');
    assert.deepEqual(r.volk.koenigin, {});
    assert.deepEqual(r.vermutet, ['Nummer 6 (nächste freie)', 'Stand Lindenhof', 'Beute Dadant']);
    // Am Stockkarten-Kontext: Stand des Volkes, bei dem man gerade ist
    assert.equal(volkNeuBefehl('Neues Volk', { ...o, volkId: 'v1' }).volk.standId, 's2');
  });

  test('vergebene Nummer wird gemeldet, aufgelöste darf neu vergeben werden', () => {
    assert.equal(volkNeuBefehl('Neues Volk 3', o).vorhanden, 'v3');
    const mitAlt = [...voelker, { id: 'alt', nummer: '6', status: 'aufgeloest' }];
    assert.equal(volkNeuBefehl('Neues Volk 6', { ...o, voelker: mitAlt }).vorhanden, undefined);
  });

  test('keine Verwechslung mit Einträgen', () => {
    for (const s of ['Volk 6 wiegt 30 Kilo', 'Neue Königin bei Volk 3', 'Volk 2 neue Mittelwände gegeben', 'Ableger aus Volk 2, drei Brutwaben', 'Volk 3 und 4 auf Obstwiese gewandert']) {
      assert.equal(volkNeuBefehl(s, o), null, s);
    }
    assert.equal(volkNeuBefehl('Neues Volk 7', { ...o, formular: 'durchsicht' }), null);
  });

  test('nachrichtDeuten liefert den Befehl, auch bei mehreren Sätzen', () => {
    const r = nachrichtDeuten('Neues Volk 7. Das ist ein Kunstschwarm. Die Königin ist von 2025.', o);
    assert.equal(r.aktion, 'volkNeu');
    assert.equal(r.volk.herkunft, 'Kunstschwarm');
    assert.equal(r.volk.koenigin.jahr, 2025);
    assert.equal(r.volk.notiz, '');
    assert.equal(nachrichtDeuten('Volk 6 wiegt 30 Kilo', o).aktion, 'erfassen');
  });

  test('Vorlage für „Volk 6 anlegen“ beim Eintrag', () => {
    const v = volkVorlage('6', o);
    assert.equal(v.nummer, '6');
    assert.equal(v.status, 'aktiv');
    assert.equal(v.standId, 's1');
    assert.equal(v.quelle, 'sprache');
  });
});
