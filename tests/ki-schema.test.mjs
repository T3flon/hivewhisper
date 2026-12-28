// imker-app/ki-schema.json (KI-Deutung auf dem Server) muss zu den Feldern passen, die die App wirklich speichert
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BRUTBILD, WEISELZELLEN, KRANKHEITSZEICHEN, MASSNAHMEN, BEWERTUNGEN, FUTTERSTAND, PLATZ, VARROA_METHODEN, FUTTERARTEN, FUTTERZWECK,
  TRACHTEN, ARZNEIMITTEL, ANWENDUNGEN, BIOTECHNIK, GEWICHT_MIN, GEWICHT_MAX,
} from '../imker-app/js/logik.js';
import { datensatzPruefen } from '../imker-app/js/db.js';
import { nachrichtDeuten } from '../imker-app/js/nachricht.js';
import { parseBefehl } from '../imker-app/js/sprachbefehle.js';

const schema = JSON.parse(readFileSync(new URL('../imker-app/ki-schema.json', import.meta.url), 'utf8'));
const formulare = readFileSync(new URL('../imker-app/js/formulare.js', import.meta.url), 'utf8');
const { typen } = schema;
const eintragTypen = Object.keys(typen).filter((t) => t !== 'aufgabe');

// Feldnamen je Eintragsart aus eintragFormular: modell.reg('…'), jn('…') und bewertungsFeld(modell, '…')
function formularFelder() {
  const start = formulare.indexOf('export function eintragFormular');
  const ende = formulare.indexOf('\n}\n', start);
  const quelle = formulare.slice(start, ende);
  const namen = (s) => [...s.matchAll(/(?:modell\.reg|\bjn|bewertungsFeld)\((?:modell, )?'(\w+)'/g)].map((m) => m[1]);
  const bloecke = [...quelle.matchAll(/\n {2}if \(typ === '(\w+)'\) \{\n/g)];
  const gemeinsam = namen(quelle.slice(0, bloecke[0].index));
  const je = {};
  const text = {};
  bloecke.forEach((b, i) => {
    const bis = i + 1 < bloecke.length ? bloecke[i + 1].index : quelle.length;
    je[b[1]] = new Set([...(je[b[1]] || []), ...namen(quelle.slice(b.index, bis))]);
    text[b[1]] = (text[b[1]] || '') + quelle.slice(b.index, bis);
  });
  return { gemeinsam, je, text };
}

test('KI-Schema: Eintragsarten wie TYPEN in formulare.js, dazu die Erinnerung', () => {
  const block = formulare.slice(formulare.indexOf('export const TYPEN = {'), formulare.indexOf('};', formulare.indexOf('export const TYPEN = {')));
  const appTypen = [...block.matchAll(/^ {2}(\w+): \{ titel: '([^']+)'/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(eintragTypen, appTypen.map(([t]) => t));
  for (const [t, titel] of appTypen) assert.equal(typen[t].titel, titel, t);
  assert.ok(typen.aufgabe);
});

test('KI-Schema: Feldnamen wie im Eintragsformular – nichts fehlt, nichts erfunden', () => {
  const { gemeinsam, je } = formularFelder();
  assert.deepEqual(gemeinsam, ['datum', 'notiz']);
  for (const t of eintragTypen) {
    const app = new Set(je[t] || []);
    // Fotos gibt es in jedem Formular, aber nicht per Sprache
    app.delete('fotos');
    // notiz gilt für alle Arten; die Art „notiz“ hat stattdessen nur text
    if (t !== 'notiz') app.add('notiz');
    else app.delete('notiz');
    assert.deepEqual(Object.keys(typen[t].felder).sort(), [...app].sort(), t);
  }
});

test('KI-Schema: Felder der Erinnerung wie im Sprachbefehl', () => {
  const r = parseBefehl('Volk 2 erinnere mich morgen ans Füttern, Wabenhonig mitnehmen', {
    voelker: [{ id: 'b', nummer: '2', status: 'aktiv' }], heute: '2026-10-27',
  });
  assert.equal(r.aktion, 'aufgabe');
  const felder = Object.keys(typen.aufgabe.felder);
  for (const k of Object.keys(r.aufgabe)) if (k !== 'faelligUnsicher') assert.ok(felder.includes(k), k);
  assert.deepEqual(felder.sort(), ['faellig', 'notiz', 'titel']);
});

test('KI-Schema: erlaubte Werte und Grenzen wie in der App', () => {
  const f = (t) => typen[t].felder;
  const d = f('durchsicht');
  assert.deepEqual(d.brutbild.werte, Object.keys(BRUTBILD));
  assert.deepEqual(d.weiselzellen.werte, Object.keys(WEISELZELLEN));
  assert.deepEqual(d.weiselzellen.namen, WEISELZELLEN);
  assert.deepEqual(d.krankheit.werte, Object.keys(KRANKHEITSZEICHEN));
  assert.deepEqual(d.krankheit.namen, KRANKHEITSZEICHEN);
  assert.deepEqual(d.massnahmen.werte, Object.keys(MASSNAHMEN));
  assert.deepEqual(d.massnahmen.namen, MASSNAHMEN);
  assert.deepEqual(d.futter.werte, Object.keys(FUTTERSTAND));
  assert.deepEqual(d.platz.werte, Object.keys(PLATZ));
  for (const [k, b] of Object.entries(BEWERTUNGEN)) {
    assert.deepEqual([d[k].min, d[k].max], [1, 4]);
    assert.equal(d[k].beschreibung, [4, 3, 2, 1].map((s) => `${s} ${b.stufen[s]}`).join(', '));
  }
  assert.deepEqual(f('varroa').methode.werte, Object.keys(VARROA_METHODEN));
  assert.deepEqual(f('fuetterung').futterart.werte, FUTTERARTEN);
  assert.deepEqual(f('fuetterung').zweck.werte, FUTTERZWECK);
  assert.deepEqual(f('ernte').sorte.vorschlaege, TRACHTEN);
  assert.deepEqual(f('behandlung').mittel.vorschlaege, ARZNEIMITTEL.map((a) => a.name));
  assert.deepEqual(f('behandlung').anwendung.werte, ANWENDUNGEN);
  assert.deepEqual(f('behandlung').verfahren.werte, Object.keys(BIOTECHNIK));
  assert.deepEqual(f('behandlung').verfahren.namen, BIOTECHNIK);
  assert.deepEqual(f('behandlung').einheit.werte, JSON.parse(formulare.match(/auswahl\('einheit', (\[[^\]]+\])/)[1].replaceAll("'", '"')));
  assert.deepEqual([f('gewicht').kg.min, f('gewicht').kg.max], [GEWICHT_MIN, GEWICHT_MAX]);
  // Grenzen der Zähler im Formular (zaehler('…', …, { min, max })) stimmen mit dem Schema überein
  const { text } = formularFelder();
  for (const t of eintragTypen) {
    for (const m of (text[t] || '').matchAll(/zaehler\('(\w+)', [^{]*\{([^}]*)\}/g)) {
      const feld = typen[t].felder[m[1]];
      const max = m[2].match(/max: (\w+)/);
      const min = m[2].match(/min: (\w+)/);
      if (max && /^\d+$/.test(max[1])) assert.equal(feld.max, Number(max[1]), `${t}.${m[1]} max`);
      if (min && /^\d+$/.test(min[1])) assert.equal(feld.min, Number(min[1]), `${t}.${m[1]} min`);
    }
  }
});

// Ein Beispielwert je Feld, wie ihn der Server nach der Prüfung liefern kann
function beispielWert(feld) {
  if (feld.art === 'janein') return true;
  if (feld.art === 'zahl') return feld.min;
  if (feld.art === 'auswahl') return feld.werte[0];
  if (feld.art === 'liste') return [feld.werte[0]];
  if (feld.art === 'datum') return '2026-10-27';
  return 'x';
}

test('KI-Schema: jede Art und jedes Feld besteht die Prüfung der Datenbank (datensatzPruefen)', () => {
  const arten = new Set(['janein', 'zahl', 'auswahl', 'liste', 'text', 'datum']);
  for (const t of eintragTypen) {
    const r = { id: 'e1', geaendert: Date.now(), typ: t, volkId: 'a', datum: '2026-10-27' };
    for (const [name, feld] of Object.entries(typen[t].felder)) {
      assert.ok(arten.has(feld.art), `${t}.${name}`);
      assert.ok(typeof feld.beschreibung === 'string' && feld.beschreibung, `${t}.${name}`);
      if (feld.art === 'text') assert.ok(feld.max > 0 && feld.max <= 500, `${t}.${name}`);
      if (feld.art === 'zahl') assert.ok(feld.min <= feld.max, `${t}.${name}`);
      r[name] = beispielWert(feld);
    }
    for (const p of typen[t].pflicht || []) assert.ok(typen[t].felder[p], `${t}: Pflichtfeld ${p}`);
    assert.equal(datensatzPruefen('eintraege', r), null, t);
  }
  const a = { id: 'g1', geaendert: Date.now(), volkIds: ['a'] };
  for (const [name, feld] of Object.entries(typen.aufgabe.felder)) a[name] = beispielWert(feld);
  assert.equal(datensatzPruefen('aufgaben', a), null);
});

function gueltig(e, ids) {
  const def = typen[e.typ];
  assert.ok(def, e.typ);
  assert.ok(e.volkIds.length && e.volkIds.every((id) => ids.has(id)), JSON.stringify(e));
  assert.ok(typeof e.beleg === 'string' && e.beleg, JSON.stringify(e));
  for (const [k, v] of Object.entries(e.felder)) {
    const feld = def.felder[k];
    assert.ok(feld && feld.ki !== false, `${e.typ}.${k}`);
    if (feld.art === 'auswahl') assert.ok(feld.werte.includes(v), `${e.typ}.${k}=${v}`);
    if (feld.art === 'liste') assert.ok(v.every((x) => feld.werte.includes(x)), `${e.typ}.${k}`);
    if (feld.art === 'zahl') assert.ok(v >= feld.min && v <= feld.max && (!feld.ganz || Number.isInteger(v)), `${e.typ}.${k}`);
    if (feld.art === 'janein') assert.equal(typeof v, 'boolean');
  }
}

test('KI-Schema: Beispiele für die KI sind gültig und deuten wie die App (nachrichtDeuten)', () => {
  const { heute, voelker, staende, liste } = schema.beispiele;
  assert.ok(liste.length >= 6 && liste.length <= 10);
  const appVoelker = voelker.map((v) => ({ id: v.id, nummer: v.nummer, name: v.name || undefined, status: v.aktiv ? 'aktiv' : 'aufgeloest', standId: v.stand }));
  const ids = new Set(voelker.map((v) => v.id));
  const sortiert = (l) => l.map((x) => JSON.stringify(x)).sort();
  for (const b of liste) {
    const erwartet = b.antwort.eintraege;
    for (const e of erwartet) {
      gueltig(e, ids);
      assert.ok(b.text.includes(e.beleg), `Beleg steht nicht im Text: ${e.beleg}`);
    }
    for (const u of b.antwort.unklar) assert.ok(b.text.includes(u), u);
    // Rückfragen: auf einen Eintrag der Antwort, ein Feld mit Zahl, Auswahl oder ja/nein, nur erlaubte Werte
    assert.ok(Array.isArray(b.antwort.rueckfragen) && b.antwort.rueckfragen.length <= 2, b.text);
    for (const q of b.antwort.rueckfragen) {
      const e = erwartet[q.eintrag];
      assert.ok(e && q.frage, b.text);
      const f = schema.typen[e.typ].felder[q.feld];
      assert.ok(f && ['zahl', 'auswahl', 'janein'].includes(f.art), `${b.text}: ${q.feld}`);
      for (const w of q.werte) gueltig({ ...e, felder: { [q.feld]: w } }, ids);
    }
    const r = nachrichtDeuten(b.text, { voelker: appVoelker, staende, heute, volkId: b.kontextVolk });
    const app = r.aktion === 'mehrere'
      ? r.abschnitte.filter((a) => a.volkIds.length).flatMap((a) => a.eintraege.map((e) => ({ volkIds: a.volkIds, typ: e.typ, felder: e.typ === 'aufgabe' ? e.aufgabe : e.felder })))
      : [{ volkIds: r.volkIds, typ: r.typ, felder: r.felder }];
    const ohneUnsicher = (f) => Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'faelligUnsicher'));
    assert.deepEqual(
      sortiert(app.map((e) => [e.volkIds, e.typ, ohneUnsicher(e.felder)])),
      sortiert(erwartet.map((e) => [e.volkIds, e.typ, e.felder])),
      b.text,
    );
    for (const e of erwartet) assert.equal(e.datum ?? heute, r.datum, b.text);
  }
});
