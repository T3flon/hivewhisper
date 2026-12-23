// Speichern aus dem Sprach-Fenster und aus „Nachbearbeiten“: ein Eintrag je Volk samt Wiedervorlagen wie im Formular.

import { alle, hole, speichere } from './db.js';
import { addTage, wiedervorlagenFuer, durchsichtErledigt, wiegenErledigt } from './logik.js';

// Speichert einen Eintrag je Volk samt Wiedervorlagen wie im Formular; protokoll sammelt alles für „Rückgängig“
export async function eintragSpeichern({ typ, felder: f0, datum, sprachtext, deutung }, ids, protokoll = { neu: [], erledigt: [] }) {
  const felder = { ...f0 };
  if (typ === 'behandlung' && felder.art !== 'biotechnisch' && !felder.anwender) felder.anwender = (hole('einstellungen', 'betrieb') || {}).imkerName || '';
  for (const id of ids) {
    // Stand zum Zeitpunkt des Eintrags merken (wie im Formular, für das Bestandsbuch)
    const standId = (hole('voelker', id) || {}).standId;
    const stand = standId ? hole('staende', standId) : null;
    const e = await speichere('eintraege', { ...felder, typ, volkId: id, datum, quelle: 'sprache', ...(sprachtext ? { sprachtext } : {}), ...(deutung ? { deutung } : {}), ...(standId ? { standId } : {}), ...(stand ? { standName: stand.name } : {}) });
    protokoll.neu.push(['eintraege', e.id]);
    (protokoll.eintraege ||= []).push(e);
  }
  const aufgabe = async (daten) => { const a = await speichere('aufgaben', daten); protokoll.neu.push(['aufgaben', a.id]); };
  const erledigen = async (a) => { protokoll.erledigt.push(a); await speichere('aufgaben', { ...a, erledigt: true, erledigtAm: datum }); };
  let aufgaben = 0;
  let erledigt = 0;
  const erinnerungen = [];
  // Wie im Formular: Wiedervorlage auch zu Schwarmzellen und Weisellosigkeit, frühere Kontrollen sind erledigt
  if (typ === 'durchsicht') {
    const vorlagen = wiedervorlagenFuer({ massnahmen: felder.massnahmen || [], weiselzellen: felder.weiselzellen ?? null, weiselrichtig: felder.weiselrichtig ?? null });
    for (const id of ids) {
      for (const a of durchsichtErledigt(alle('aufgaben'), id, datum, { befund: felder })) { await erledigen(a); erledigt += 1; }
      for (const f of vorlagen) { await aufgabe({ titel: f.titel, faellig: addTage(datum, f.tage), volkId: id, erledigt: false, quelle: 'durchsicht' }); aufgaben += 1; }
    }
    erinnerungen.push(...vorlagen.map((f) => f.titel));
  }
  if (typ === 'behandlung' && felder.art !== 'biotechnisch') {
    for (const id of ids) { await aufgabe({ titel: 'Behandlungserfolg kontrollieren (Gemülldiagnose)', faellig: addTage(felder.bis || datum, 14), volkId: id, erledigt: false, quelle: 'behandlung' }); aufgaben += 1; }
  }
  // „Futtervorrat wiegen“ & Co. sind mit der Wägung erledigt
  if (typ === 'gewicht') for (const id of ids) for (const a of wiegenErledigt(alle('aufgaben'), id, datum)) { await erledigen(a); erledigt += 1; }
  return { aufgaben, erledigt, erinnerungen, aufgabe, eintraege: protokoll.eintraege || [] };
}
