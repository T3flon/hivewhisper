// Jede erkannte Sprachnachricht geht sofort zur KI (seit 1.29.0): Am Stand werden oft
// fünf, sechs Nachrichten hintereinander gesprochen. Früher entstand das Diktat erst beim Speichern – was noch unter
// Aufgaben wartete, sah die KI nie. Jetzt legt die App das Diktat an, sobald der Text da ist; der Server deutet die
// Diktate nacheinander, älteste Aufnahme zuerst (erstellt = Zeit der Aufnahme, datum = Tag der Aufnahme).
//
// nachrichtId verbindet Diktat und Sprachnachricht. Solange nichts gespeichert ist (ungespeichert), macht die App mit dem
// Vorschlag nichts von selbst: Er steht unter „Nachbearbeiten“ und wird dort übernommen, selbst bearbeitet oder verworfen.

import { alle, hole, speichere, loesche } from './db.js';
import { geraet, heute } from './kern.js';
import { isoDatum, chargeAusSprache } from './logik.js';
import { nachrichtDeuten, zurDeutung } from './englisch.js';
import { sprachtextKuerzen } from './nachricht.js';
import { vorbereiten, zahlenNormalisieren } from './sprachbefehle.js';
import { offeneChargeAufgaben } from './charge.js';
import { kiStatus, syncAktiv } from './sync.js';
import { sprachNachrichten, sprachNachrichtLoeschen } from './sprachwarte.js';
import { ENGLISCH } from './i18n.js';

export const tagVon = (zeit) => (zeit ? isoDatum(new Date(zeit)) : heute());

export const diktatZuNachricht = (id) => (id ? alle('diktate').find((d) => d.nachrichtId === id) || null : null);

// Diktat einer Sprachnachricht, zu der noch nichts gespeichert wurde
export const ungespeichert = (d) => Boolean(d && d.nachrichtId && d.status !== 'erledigt'
  && !(d.eintragIds || []).length && !(d.aufgabeIds || []).length);

// Deutet der Server Diktate, und ist die KI hier nicht ausgeschaltet?
export const diktateMoeglich = () => Boolean(kiStatus().hintergrund && geraet().ki !== false && syncAktiv());

// Reine Befehle (Seite öffnen, Volk anlegen, Volkdaten, Ableger, Wanderung, Charge nachtragen) kennt die KI nicht: Die
// führt das Sprach-Fenster selbst aus.
const OHNE_KI = ['navigiere', 'zurueck', 'scannen', 'volkNeu', 'volkDaten', 'wanderung', 'ableger'];
export function fuerKi(n) {
  if (!String(n.text || '').trim()) return false;
  if (offeneChargeAufgaben().length && chargeAusSprache(zahlenNormalisieren(vorbereiten(zurDeutung(n.text))))) return false;
  const r = nachrichtDeuten(n.text, { voelker: alle('voelker'), staende: alle('staende'), heute: tagVon(n.zeit), volkId: n.volkId || null });
  return !OHNE_KI.includes(r.aktion);
}

// Zu jeder erkannten Nachricht ohne Diktat eins anlegen; liefert die Anzahl. Nie zweimal gleichzeitig.
let laeuft = null;
let nochmal = false;
export function diktateAnlegen() {
  if (laeuft) { nochmal = true; return laeuft; }
  laeuft = (async () => {
    let n = 0;
    try {
      do {
        nochmal = false;
        n += await anlegen();
      } while (nochmal);
    } finally { laeuft = null; }
    return n;
  })();
  return laeuft;
}

async function anlegen() {
  if (!diktateMoeglich()) return 0;
  let zahl = 0;
  for (const n of sprachNachrichten().filter((x) => x.zustand === 'erkannt').sort((a, b) => a.zeit - b.zeit)) {
    if (diktatZuNachricht(n.id)) continue;
    try {
      if (!fuerKi(n)) continue;
      const volk = n.volkId ? hole('voelker', n.volkId) : null;
      await speichere('diktate', { sprachtext: sprachtextKuerzen(n.text), datum: tagVon(n.zeit), erstellt: n.zeit, status: 'offen', nachrichtId: n.id, ...(ENGLISCH ? { sprache: 'en' } : {}),
        ...(volk ? { volkId: volk.id } : {}), ...(volk && volk.standId ? { standId: volk.standId } : {}) });
      zahl += 1;
    } catch (err) { /* die Nachricht bleibt unter Aufgaben, nächster Versuch beim nächsten Ereignis */ }
  }
  return zahl;
}

// Ab wann das Gespeicherte als „seit dem Stand geändert“ gilt: Das Diktat ist älter als seine Einträge
export const vergleichStempel = (eintragIds = [], aufgabeIds = []) => Math.max(Date.now(),
  ...eintragIds.map((id) => (hole('eintraege', id) || {}).geaendert || 0), ...aufgabeIds.map((id) => (hole('aufgaben', id) || {}).geaendert || 0));

// Die Nachricht wurde auf anderem Weg gespeichert (z. B. im Sprach-Fenster neu eingetippt): Das Diktat gehört jetzt zu
// diesen Einträgen. formular sperrt „Übernehmen“, sonst stünde alles doppelt da.
export async function diktatVerknuepfen(nachrichtId, eintragIds, aufgabeIds) {
  const d = diktatZuNachricht(nachrichtId);
  const e = eintragIds.filter((id) => hole('eintraege', id));
  const a = aufgabeIds.filter((id) => hole('aufgaben', id));
  if (!ungespeichert(d) || !(e.length || a.length)) return;
  await speichere('diktate', { ...d, ...(e.length ? { eintragIds: e.slice(0, 500) } : {}), ...(a.length ? { aufgabeIds: a.slice(0, 500) } : {}),
    formular: true, vergleichAb: vergleichStempel(e, a) });
}

// Sprachnachricht löschen, ohne etwas zu speichern: Die KI braucht sie dann auch nicht mehr zu deuten
export async function nachrichtVerwerfen(id) {
  await sprachNachrichtLoeschen(id);
  const d = diktatZuNachricht(id);
  if (ungespeichert(d)) await loesche('diktate', d.id);
}
