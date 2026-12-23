// Charge später nachtragen: Behandlungen ohne Chargen-Nr. merkt eine Aufgabe je Präparat und Tag; der Dialog
// „Welche Charge hatte …?“ trägt sie in alle verknüpften Behandlungen ein und erledigt die Aufgabe.

import { h, icon, toast, dialog, eingabe, feld } from './ui.js';
import { alle, hole, speichere, loesche, rohdaten, beobachten } from './db.js';
import { chargeFehlt, chargeFrage, chargeBezug, chargeVoelkerText, chargeAufgabenPlanen, chargeAufgabeAbgleich, istChargeAufgabe } from './logik.js';
import { heute, neuZeichnen } from './kern.js';
import { vibrieren } from './haptik.js';
import { trf } from './i18n.js';

export const CHARGE_GEMERKT = 'Charge fehlt – als Aufgabe gemerkt';

const volkNummer = (id) => { const v = rohdaten('voelker').find((x) => x.id === id); return v ? v.nummer : null; };
const eintragNach = () => { const m = new Map(rohdaten('eintraege').map((e) => [e.id, e])); return (id) => m.get(id); };

export function offeneChargeAufgaben() {
  return alle('aufgaben').filter((a) => istChargeAufgabe(a) && !a.erledigt)
    .sort((a, b) => (a.faellig || '').localeCompare(b.faellig || '') || (a.erstellt || 0) - (b.erstellt || 0));
}

// Nach dem Speichern: Aufgaben anlegen bzw. ergänzen. protokoll (Sprach-Fenster) nimmt neue für „Rückgängig“ auf.
// Liefert die Zahl der Behandlungen ohne Charge.
export async function chargeAufgabenAnlegen(gespeichert, protokoll = null) {
  const ohne = gespeichert.filter(chargeFehlt);
  if (!ohne.length) return 0;
  for (const daten of chargeAufgabenPlanen(ohne, alle('aufgaben'), eintragNach(), volkNummer, heute())) {
    const a = await speichere('aufgaben', daten);
    if (protokoll && !daten.id) protokoll.neu.push(['aufgaben', a.id]);
  }
  return ohne.length;
}

// Charge eingetragen, Behandlung gelöscht: Aufgaben erledigen, kürzen oder entfernen. Liefert die Zahl der Änderungen.
export async function chargeAufgabenAbgleichen() {
  const nach = eintragNach();
  let n = 0;
  for (const a of alle('aufgaben')) {
    const r = chargeAufgabeAbgleich(a, nach, volkNummer, heute());
    if (!r) continue;
    if (r.loeschen) await loesche('aufgaben', a.id);
    else await speichere('aufgaben', r);
    n += 1;
  }
  return n;
}

// Auch Änderungen von außen (Abgleich mit dem Server, Sicherung) halten die Aufgaben aktuell
let geplant = false;
export function chargeAbgleichStarten() {
  beobachten(({ art, sammlung }) => {
    if ((art !== 'extern' && sammlung !== 'eintraege') || geplant) return;
    geplant = true;
    setTimeout(() => { geplant = false; chargeAufgabenAbgleichen().catch(() => {}); }, 0);
  });
}

// Die Behandlungen, nach deren Charge gefragt wird: die der offenen Aufgabe, sonst gleiches Präparat am selben Tag
function zugehoerige(e) {
  const a = offeneChargeAufgaben().find((x) => x.eintragIds.includes(e.id));
  if (a) return { aufgabe: a, eintraege: a.eintragIds.map((id) => hole('eintraege', id)).filter(chargeFehlt) };
  const gleich = (x) => chargeFehlt(x) && x.datum === e.datum && (x.mittel || x.wirkstoff) === (e.mittel || e.wirkstoff);
  return { aufgabe: null, eintraege: alle('eintraege').filter(gleich) };
}

// Trägt die Charge ein (normale Änderung, wird abgeglichen) und erledigt die Aufgabe. Liefert die Zahl der Einträge.
export async function chargeEintragen(eintraege, charge, aufgabe = null) {
  const vorher = [];
  for (const e of eintraege) {
    const akt = hole('eintraege', e.id);
    if (!chargeFehlt(akt)) continue;
    vorher.push(akt);
    await speichere('eintraege', { ...akt, charge });
  }
  const offen = aufgabe && hole('aufgaben', aufgabe.id);
  if (offen && !offen.erledigt) await speichere('aufgaben', { ...offen, erledigt: true, erledigtAm: heute() });
  await chargeAufgabenAbgleichen();
  return { anzahl: vorher.length, rueckgaengig: async () => {
    for (const e of vorher) { const { charge: _c, ...rest } = hole('eintraege', e.id) || e; await speichere('eintraege', rest); }
    if (offen) await speichere('aufgaben', { ...(hole('aufgaben', offen.id) || offen), erledigt: false, erledigtAm: null });
  } };
}

export function chargeMeldung(charge, e, anzahl, eintraege) {
  const wer = chargeVoelkerText(eintraege, volkNummer);
  return trf`Charge ${charge} eingetragen: ${chargeBezug(e, heute())}${wer ? trf` (${wer})` : ''}`
    + (anzahl > 1 ? trf` · ${anzahl} Behandlungen` : '');
}

// Dialog „Welche Charge hatte Oxuvar 5,7 % vom 29.10.?“ – zur Aufgabe oder zu einer Behandlung (Bestandsbuch)
export async function chargeDialog({ aufgabe = null, eintrag = null, vorschlag = '' } = {}) {
  const z = aufgabe ? { aufgabe, eintraege: aufgabe.eintragIds.map((id) => hole('eintraege', id)).filter(chargeFehlt) } : zugehoerige(eintrag);
  if (!z.eintraege.length) {
    // Schon nachgetragen (z. B. auf einem anderen Gerät): Aufgabe aufräumen
    await chargeAufgabenAbgleichen();
    toast('Die Charge ist schon eingetragen');
    neuZeichnen();
    return false;
  }
  const e = z.eintraege[0];
  const wer = chargeVoelkerText(z.eintraege, volkNummer);
  const charge = eingabe('chargeNachtrag', vorschlag, { autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', maxlength: '60', enterkeyhint: 'done' });
  const pruefen = () => (charge.value.trim() ? null : { text: 'Bitte die Chargen-Nr. eingeben – oder „Später“.', feld: charge });
  const r = await dialog({
    titel: 'Charge nachtragen',
    text: chargeFrage(e, heute()),
    inhalt: h('div.stapel',
      wer ? h('p.leise.klein', trf`${wer} · ${z.eintraege.length === 1 ? '1 Behandlung' : trf`${z.eintraege.length} Behandlungen`}`) : null,
      feld('Chargen-Nr.', charge, 'Steht auf der Packung, oft neben „Ch.-B.“ oder „Lot“.')),
    knoepfe: [{ text: 'Später', wert: null }, { text: 'Speichern', wert: 'speichern', primaer: true }],
    fokusFeld: true,
    pruefen,
  });
  if (r !== 'speichern') return false;
  const wert = charge.value.trim();
  const { anzahl, rueckgaengig } = await chargeEintragen(z.eintraege, wert, z.aufgabe);
  vibrieren('doppelt');
  toast(chargeMeldung(wert, e, anzahl, z.eintraege), { aktion: 'Rückgängig', dauer: 8000, nurHier: true, beiAktion: () => rueckgaengig().then(neuZeichnen) });
  neuZeichnen();
  return true;
}

// Frage-Karte auf „Heute“: solange eine Charge fehlt, steht die Frage sichtbar oben
export function chargeFrageKarte(a) {
  const eintraege = a.eintragIds.map((id) => hole('eintraege', id)).filter(chargeFehlt);
  if (!eintraege.length) return null;
  const wer = chargeVoelkerText(eintraege, volkNummer);
  const frage = chargeFrage(eintraege[0], heute());
  return h('div.todo.charge-frage', { 'data-stufe': 'warnung', 'data-id': a.id },
    icon('warnung', 22),
    h('span.todo-titel', 'Charge fehlt'),
    h('span.todo-text', trf`${frage}${wer ? trf` · ${wer}` : ''} · fürs Bestandsbuch`),
    h('div.todo-knoepfe.nicht-drucken',
      h('button.todo-aktion', { type: 'button', 'aria-label': trf`Charge eintragen: ${frage}`, onclick: () => chargeDialog({ aufgabe: a }) },
        icon('stift', 20), h('span', 'Charge eintragen'), icon('weiter', 18))));
}
