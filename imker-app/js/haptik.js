// Vibration als Rückmeldung (Android) – mit Handschuhen am Stand spürbarer als ein Ton.
// kurz: Befehl erkannt / Feld übernommen · doppelt: gespeichert · lang: Fehler / nicht verstanden
// iPhone und PC haben kein navigator.vibrate – dann passiert nichts.

import { geraet } from './kern.js';

export const MUSTER = { kurz: 30, doppelt: [30, 60, 30], lang: 200 };

export function vibrationVerfuegbar() {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

// Geräte-Einstellung „Vibration“, Standard an (ältere Einstellungen ohne das Feld zählen als an)
export function vibrationAn() {
  return geraet().vibration !== false;
}

export function vibrieren(muster = 'kurz') {
  try {
    if (!vibrationVerfuegbar() || !vibrationAn()) return false;
    return navigator.vibrate(MUSTER[muster] ?? muster) === true;
  } catch {
    return false;
  }
}
