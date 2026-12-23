// Entwurf eines einzelnen Eintragsformulars (außerhalb des Standrundgangs, der eigene Entwürfe führt):
// Geht die App mit ungespeicherten Eingaben in den Hintergrund (Anruf, Kamera), landen sie im sessionStorage –
// verwirft Chrome den Tab, setzt das Formular derselben Route sie beim Neuladen wieder ein. Reine Funktionen;
// der Speicher (sessionStorage) wird übergeben, damit sie ohne Browser testbar sind.

export const ENTWURF_DAUER = 12 * 60 * 60 * 1000;

// Schlüssel je Route, ohne Abfrageteil: „/erfassen/durchsicht/v1“ → „entwurf:/erfassen/durchsicht/v1“
export function entwurfSchluessel(route) {
  return `entwurf:${String(route || '').split('?')[0]}`;
}

// Gültig: zur Route passend, mit Werten und höchstens 12 Stunden alt
export function entwurfGueltig(e, route, jetzt = Date.now()) {
  if (!e || typeof e !== 'object' || !e.werte || typeof e.werte !== 'object' || Array.isArray(e.werte)) return false;
  if (e.route !== entwurfSchluessel(route).slice('entwurf:'.length)) return false;
  return Number.isFinite(e.zeit) && e.zeit <= jetzt && jetzt - e.zeit < ENTWURF_DAUER;
}

export function entwurfLesen(speicher, route, jetzt = Date.now()) {
  try {
    const roh = speicher && speicher.getItem(entwurfSchluessel(route));
    if (!roh) return null;
    const e = JSON.parse(roh);
    if (entwurfGueltig(e, route, jetzt)) return e;
  } catch { /* kaputt oder kein Speicher */ }
  entwurfLoeschen(speicher, route);
  return null;
}

export function entwurfSchreiben(speicher, route, werte, jetzt = Date.now()) {
  try {
    speicher.setItem(entwurfSchluessel(route), JSON.stringify({ route: entwurfSchluessel(route).slice('entwurf:'.length), zeit: jetzt, werte }));
    return true;
  } catch { return false; }
}

export function entwurfLoeschen(speicher, route) {
  try { if (speicher) speicher.removeItem(entwurfSchluessel(route)); } catch { /* egal */ }
}

// Felder des Entwurfs, die vom frisch geöffneten Formular abweichen (nur bekannte Felder)
export function entwurfAbweichend(werte, frisch = {}) {
  const r = {};
  for (const [k, v] of Object.entries(werte || {})) {
    if (!(k in frisch) || v === undefined) continue;
    if (JSON.stringify(v) !== JSON.stringify(frisch[k])) r[k] = v;
  }
  return r;
}
