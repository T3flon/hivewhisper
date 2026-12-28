// Sicherung (JSON), CSV-Export und Kalenderdateien (ICS).

import { SAMMLUNGEN, alle, rohdaten, uebernehme, benachrichtigen, loesche, metaLesen, metaSchreiben, datensatzPruefen, zeitstempel, naechsterStempel } from './db.js';
import { isoDatum } from './logik.js';
import { KOMMA, tr, trf } from './i18n.js';

export const FORMAT = 'hivewhisper-imker-app';

export function sicherungErstellen() {
  const daten = {};
  for (const s of SAMMLUNGEN) daten[s] = alle(s).map(({ _sync, ...r }) => r);
  // Grabsteine gelöschter Völker, auf die noch Einträge zeigen (Bestandsbuch), gehören mit in die Sicherung –
  // ebenso gelöschte Muttervölker von Ablegern und Zielvölker einer Vereinigung
  const verwiesen = new Set([...daten.eintraege, ...daten.aufgaben].flatMap((r) => [r.volkId, r.zielVolkId])
    .concat(daten.voelker.map((v) => v.muttervolkId)).filter(Boolean));
  for (const { _sync, _lokal, ...v } of rohdaten('voelker')) if (v.geloescht && v.nummer !== undefined && verwiesen.has(v.id)) daten.voelker.push(v);
  return { format: FORMAT, version: 1, erstellt: new Date().toISOString(), daten };
}

export function sicherungsDateiname() {
  return trf`imker-sicherung-${isoDatum()}.json`;
}

function lesen(json) {
  let obj;
  try {
    obj = typeof json === 'string' ? JSON.parse(json) : json;
  } catch {
    throw new Error('Die Datei ist keine gültige Sicherung (kein JSON).');
  }
  if (!obj || obj.format !== FORMAT || !obj.daten || typeof obj.daten !== 'object') {
    throw new Error('Die Datei ist keine Sicherung dieser App.');
  }
  return obj;
}

// Datensätze einer Sammlung aus der Sicherung. Unplausible Zeitstempel werden ersetzt (zeitstempel), Datensätze mit
// falschen Typen (datensatzPruefen) nicht eingespielt, aber gezählt. ids: alle Ids der Datei, auch der ungültigen –
// „Wiederherstellen“ löscht deren lokale Fassung nicht.
function liste(obj, s, jetzt = Date.now()) {
  const gueltig = [];
  const ids = new Set();
  let ungueltig = 0;
  for (const roh of Array.isArray(obj.daten[s]) ? obj.daten[s] : []) {
    let r = roh;
    if (roh && typeof roh === 'object' && !Array.isArray(roh)) {
      const { _sync, _lokal, ...rest } = roh;
      r = { ...rest, geaendert: zeitstempel(rest.geaendert, jetzt) };
      if (typeof r.id === 'string') ids.add(r.id);
    }
    if (datensatzPruefen(s, r, { jetzt })) ungueltig += 1;
    else gueltig.push(r);
  }
  return { gueltig, ids, ungueltig };
}

// Prüft eine Sicherung und fasst sie zusammen, ohne etwas zu verändern. Wirft bei falscher Datei.
export function sicherungPruefen(json) {
  const obj = lesen(json);
  const listen = Object.fromEntries(SAMMLUNGEN.map((s) => [s, liste(obj, s)]));
  const anzahl = (s) => listen[s].gueltig.filter((r) => !r.geloescht).length;
  return {
    erstellt: obj.erstellt || null, voelker: anzahl('voelker'), eintraege: anzahl('eintraege'), aufgaben: anzahl('aufgaben'), staende: anzahl('staende'),
    ungueltig: SAMMLUNGEN.reduce((n, s) => n + listen[s].ungueltig, 0),
  };
}

function stabil(v) {
  if (Array.isArray(v)) return `[${v.map(stabil).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stabil(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

function gleicherInhalt(a, b) {
  const ohne = ({ geaendert, _sync, ...r }) => r;
  return stabil(ohne(a)) === stabil(ohne(b));
}

// Spielt eine Sicherung ein. modus:
// 'zusammenfuehren' – der neuere Stand gewinnt, Fehlendes kommt dazu
// 'wiederherstellen' (früher 'ersetzen') – der Bestand wird durch die Sicherung ersetzt. Die Datensätze
//   werden neu gestempelt und lokal Überzähliges wird gelöscht, damit sich das auch beim Server-Abgleich durchsetzt.
export async function sicherungEinspielen(json, modus = 'zusammenfuehren') {
  const obj = lesen(json);
  const ersetzen = modus === 'wiederherstellen' || modus === 'ersetzen';
  // lokalGeloescht: beim Zusammenführen nicht zurückgeholt, weil hier später gelöscht
  // ungueltig: Datensätze mit falschen Typen, nicht eingespielt
  const ergebnis = { neu: 0, aktualisiert: 0, unveraendert: 0, entfernt: 0, lokalGeloescht: 0, ungueltig: 0 };
  for (const s of SAMMLUNGEN) {
    const lokal = new Map(rohdaten(s).map((r) => [r.id, r]));
    const { gueltig, ids, ungueltig } = liste(obj, s);
    ergebnis.ungueltig += ungueltig;
    for (const r of gueltig) {
      const alt = lokal.get(r.id);
      const lebt = alt && !alt.geloescht;
      if (r.geloescht) {
        // Grabstein aus der Sicherung (gelöschtes Volk mit Bestandsbuch-Einträgen): nur ergänzen
        if (!alt) await uebernehme(s, r, { alsOffen: true });
        else if (ersetzen && lebt) { await loesche(s, r.id); ergebnis.entfernt += 1; }
        continue;
      }
      if (ersetzen) {
        // Auch Unverändertes neu stempeln, damit beim Abgleich die Sicherung gewinnt (auch wenn die Uhr nachgeht)
        const gleich = lebt && gleicherInhalt(alt, r);
        const geaendert = naechsterStempel(alt);
        await uebernehme(s, { ...r, geaendert }, { alsOffen: true, jetzt: geaendert });
        ergebnis[gleich ? 'unveraendert' : alt ? 'aktualisiert' : 'neu'] += 1;
      } else if (await uebernehme(s, r, { alsOffen: true })) {
        ergebnis[lebt ? 'aktualisiert' : 'neu'] += 1;
      } else {
        ergebnis[alt && alt.geloescht ? 'lokalGeloescht' : 'unveraendert'] += 1;
      }
    }
    if (ersetzen) {
      for (const r of alle(s)) if (!ids.has(r.id)) { await loesche(s, r.id); ergebnis.entfernt += 1; }
    }
  }
  // Server-Verbindung bleibt; der nächste Abgleich gleicht den ganzen Bestand von vorn ab
  const sync = metaLesen('sync');
  if (ersetzen && sync) await metaSchreiben('sync', { ...sync, seq: 0 });
  benachrichtigen();
  return ergebnis;
}

// ---------------------------------------------------------------------------
// CSV (Semikolon, UTF-8 mit BOM – öffnet sauber in Excel/LibreOffice)
// ---------------------------------------------------------------------------

function zelle(v) {
  if (v === null || v === undefined) return '';
  let s = Array.isArray(v) ? v.map((x) => tr(x)).join(', ') : typeof v === 'boolean' ? tr(v ? 'ja' : 'nein') : tr(String(v));
  if (typeof v === 'number') s = s.replace('.', KOMMA);
  // Formeln in Tabellenprogrammen entschärfen
  if (/^[=+\-@]/.test(s) && typeof v !== 'number') s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csv(zeilen, spalten) {
  const kopf = spalten.map(([, titel]) => zelle(titel)).join(';');
  const rumpf = zeilen.map((z) => spalten.map(([k]) => zelle(typeof k === 'function' ? k(z) : z[k])).join(';'));
  return '\ufeff' + [kopf, ...rumpf].join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------------------
// Kalender (ICS) für Aufgaben – Termine landen so im Handy-Kalender mit Erinnerung.
// ---------------------------------------------------------------------------

function icsText(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function falten(zeile) {
  // Höchstens 75 Bytes je Zeile (RFC 5545), nicht 75 Zeichen: „ü“ zählt zwei; Emojis nie in der Mitte trennen
  const bytes = new TextEncoder();
  const teile = [];
  let teil = '';
  let n = 0;
  for (const z of zeile) {
    const b = bytes.encode(z).length;
    if (n + b > 75) { teile.push(teil); teil = ' '; n = 1; }
    teil += z;
    n += b;
  }
  teile.push(teil);
  return teile.join('\r\n');
}

export function ics(aufgaben, volkName = () => '') {
  const stempel = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const zeilen = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HiveWhisper//Imker-App//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const a of aufgaben) {
    if (!a.faellig) continue;
    const tag = a.faellig.replace(/-/g, '');
    const [j, m, t] = a.faellig.split('-').map(Number);
    const naechster = isoDatum(new Date(j, m - 1, t + 1, 12)).replace(/-/g, '');
    const v = a.volkId ? volkName(a.volkId) : '';
    zeilen.push(
      'BEGIN:VEVENT',
      `UID:${a.id}@hivewhisper-imker-app`,
      `DTSTAMP:${stempel}`,
      `DTSTART;VALUE=DATE:${tag}`,
      `DTEND;VALUE=DATE:${naechster}`,
      falten(trf`SUMMARY:${icsText(v ? `${tr(a.titel)} (${v})` : tr(a.titel))}`),
      a.notiz ? falten(trf`DESCRIPTION:${icsText(a.notiz)}`) : null,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT8H', falten(trf`DESCRIPTION:${icsText(tr(a.titel))}`), 'END:VALARM',
      'END:VEVENT',
    );
  }
  zeilen.push('END:VCALENDAR');
  return zeilen.filter(Boolean).join('\r\n') + '\r\n';
}

export { rohdaten };
