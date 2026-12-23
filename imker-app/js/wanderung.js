// Wanderung / Standortwechsel: Völker mit Datum und Anlass an einen anderen Stand umstellen.
// Je Volk ein Eintrag { typ: 'wanderung', volkId, datum, vonStandId, nachStandId, anlass?, gesundheitszeugnisBis? };
// das Bestandsbuch liest daraus den Stand zum Zeitpunkt einer Behandlung (logik.standAm).

import { h, icon, toast, dialog, feld, feldId, eingabe, auswahl, chips, dialogPrimaerText, fokusUeberschrift } from './ui.js';
import { hole, alle, speichere, loesche, wiederherstellen } from './db.js';
import { addTage, formatDatum, standAm, voelkerNachStand, volkBezeichnung, wanderungenVon, faulbrutVerdacht, eintraegeVon, TRACHTEN } from './logik.js';
import { heute, neuZeichnen, aktiveVoelker, faulbrutWarnung } from './kern.js';
import { vibrieren } from './haptik.js';
import { tr, trf } from './i18n.js';

export const WANDER_ANLAESSE = [...TRACHTEN, 'Bestäubung', 'Rückwanderung', 'Überwinterung'];
export const ZEUGNIS_AUFGABE = 'Gesundheitsbescheinigung erneuern';

// ---------------------------------------------------------------------------
// Reine Logik (getestet in tests/wanderung.test.mjs)
// ---------------------------------------------------------------------------

// Je Volk ein Eintrag; Völker, die an dem Tag schon am Ziel stehen, fallen heraus (ueberspringen).
// Der Ausgangsstand ist der Stand am Wanderungstag (auch bei nachgetragenen Wanderungen).
export function wanderungPlanen({ voelker, eintraege = [], datum, nachStandId, staende = [], anlass = '', gesundheitszeugnisBis = '' }) {
  const namen = new Map(staende.map((s) => [s.id, s.name]));
  const neu = [];
  const ueberspringen = [];
  for (const v of voelker) {
    const von = standAm(v.id, datum, eintraege, v);
    if ((von || null) === (nachStandId || null)) { ueberspringen.push(v); continue; }
    neu.push({
      typ: 'wanderung', volkId: v.id, datum,
      vonStandId: von || null, vonStandName: namen.get(von) || '',
      nachStandId: nachStandId || null, nachStandName: namen.get(nachStandId) || '',
      ...(anlass ? { anlass } : {}),
      ...(gesundheitszeugnisBis ? { gesundheitszeugnisBis } : {}),
      ...(v.beispiel ? { beispiel: true } : {}),
    });
  }
  return { eintraege: neu, ueberspringen };
}

// Stand eines Volkes nach allen Wanderungen bis heute (für volk.standId)
export function aktuellerStand(volk, eintraege, t) {
  return standAm(volk.id, t, eintraege, volk);
}

// Gesundheitsbescheinigung: leer oder gültig mindestens bis zum Wanderungstag
export function zeugnisFehler(bis, datum) {
  if (!bis) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(bis)) return 'Bitte ein gültiges Datum für die Gesundheitsbescheinigung wählen.';
  if (bis < datum) return trf`Die Gesundheitsbescheinigung wäre am Wanderungstag (${formatDatum(datum)}) schon abgelaufen – bitte das Datum prüfen.`;
  return null;
}

// Name eines Standes: aktueller Name, sonst der beim Eintrag gemerkte (Stand gelöscht)
export function standText(id, gemerkt = '') {
  if (!id) return 'ohne Stand';
  const s = hole('staende', id);
  return s ? s.name : gemerkt || 'unbekannter Stand';
}

export function wanderungTitel(e) {
  return trf`Wanderung ${standText(e.vonStandId, e.vonStandName)} → ${standText(e.nachStandId, e.nachStandName)}${e.anlass ? trf` (${e.anlass})` : ''}`;
}

// ---------------------------------------------------------------------------
// Dialog „Völker umstellen“
// ---------------------------------------------------------------------------

// Es gibt nur einen Dialog zur Zeit: „Neuer Stand“ schließt diesen, legt den Stand an und öffnet ihn mit den Eingaben wieder
async function neuerStand() {
  const { standDialog } = await import('./formulare.js');
  return standDialog();
}

// Völker als Chips, bei mehreren Ständen gruppiert mit „alle am Stand …“
function voelkerChips(voelker, startIds, onchange = null) {
  const optionen = Object.fromEntries(voelker.map((v) => [v.id, volkBezeichnung(v)]));
  const wahl = chips('wVoelker', optionen, startIds, { onchange });
  const gruppen = voelkerNachStand(voelker, alle('staende'));
  if (gruppen.length > 1) {
    const knopfVon = new Map(Object.keys(optionen).map((id, i) => [id, wahl.children[i]]));
    wahl.classList.add('chips-gruppen');
    wahl.replaceChildren(...gruppen.map((g) => {
      const ids = g.voelker.map((v) => v.id);
      const umschalten = () => {
        const neu = new Set(wahl.werte);
        const alleDrin = ids.every((id) => neu.has(id));
        for (const id of ids) { if (alleDrin) neu.delete(id); else neu.add(id); }
        wahl.setze([...neu]);
      };
      return h('div.chips-gruppe', { role: 'group', 'aria-label': g.name },
        h('button.abschnitt-link.chips-gruppe-link', { type: 'button', onclick: umschalten }, icon('stand', 18), h('span', g.standId ? trf`alle am Stand ${g.name}` : 'alle ohne Stand')),
        h('div.chips', ids.map((id) => knopfVon.get(id))));
    }));
  }
  return wahl;
}

const zeugnisHinweis = 'Wer in einen anderen Landkreis wandert, braucht in der Regel eine amtstierärztliche Bescheinigung über die Freiheit von Amerikanischer Faulbrut und meldet den neuen Standort beim Veterinäramt. Einzelheiten beim zuständigen Veterinäramt.';

// standId: Völker dieses Standes vorwählen; volkIds: genau diese Völker; eingaben: Stand der Eingaben (nach „Neuer Stand“)
export async function wanderungDialog({ standId = null, volkIds = null, eingaben = null } = {}) {
  const voelker = aktiveVoelker();
  if (!voelker.length) { toast('Keine aktiven Völker zum Umstellen'); return null; }
  const t = heute();
  const startIds = eingaben ? eingaben.ids : volkIds && volkIds.length ? volkIds : standId ? voelker.filter((v) => v.standId === standId).map((v) => v.id) : [];
  const herkunft = new Set(startIds.map((id) => (hole('voelker', id) || {}).standId || null));
  const staende = alle('staende').sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const vorschlag = staende.length === 2 ? staende.find((s) => !herkunft.has(s.id)) : null;
  const datum = eingabe('wDatum', eingaben ? eingaben.datum : t, { type: 'date', max: t, required: true });
  const ziel = auswahl('wZiel', staende.map((s) => [s.id, s.name]), eingaben ? eingaben.ziel : vorschlag ? vorschlag.id : '', { leerText: 'Stand wählen …' });
  // Völker mit offenem Faulbrut-Verdacht dürfen nicht verstellt werden: Warnung je gewähltem Volk, Umstellen nur nach Bestätigung
  const verdachtVon = new Map(voelker.map((v) => [v.id, faulbrutVerdacht(eintraegeVon(alle('eintraege'), v.id), t)]).filter(([, e]) => e));
  const verdachtBox = h('div', { hidden: true });
  let bestaetigt = '';
  const verdachtGewaehlt = (ids) => voelker.filter((v) => ids.includes(v.id) && verdachtVon.has(v.id));
  const verdachtZeigen = (ids) => {
    const liste = verdachtGewaehlt(ids);
    const neu = verdachtBox.hidden && liste.length > 0;
    verdachtBox.hidden = !liste.length;
    verdachtBox.replaceChildren(...(liste.length ? [faulbrutWarnung(trf`Faulbrut-Verdacht: ${liste.map((v) => trf`Volk ${v.nummer} (seit ${formatDatum(verdachtVon.get(v.id).datum, { jahr: false })})`).map((x) => tr(x)).join(', ')}. `,
      trf`${liste.length === 1 ? 'Dieses Volk' : 'Diese Völker'} bis zur Klärung durch das Veterinäramt nicht verstellen – sonst wandern die Sporen mit an den neuen Stand.`)] : []));
    if (bestaetigt && bestaetigt !== liste.map((v) => v.id).join()) { bestaetigt = ''; dialogPrimaerText('Umstellen'); }
    // Warnung steht oben im Dialog; kommt sie durch einen Tipp weiter unten dazu, wird sie sichtbar gemacht
    if (neu && verdachtBox.isConnected) verdachtBox.scrollIntoView({ block: 'nearest' });
  };
  const wahl = voelkerChips(voelker, startIds, verdachtZeigen);
  verdachtZeigen(startIds);
  const voelkerLabel = h('span.feld-label', { id: feldId('wVoelker') }, 'Völker');
  wahl.setAttribute('role', 'group');
  wahl.setAttribute('aria-labelledby', voelkerLabel.id);
  const anlass = auswahl('wAnlass', WANDER_ANLAESSE, eingaben ? eingaben.anlass : null, { leerText: 'ohne Angabe' });
  const zeugnis = eingabe('wZeugnis', eingaben ? eingaben.zeugnis : '', { type: 'date' });
  let plan = null;
  const pruefen = (w) => {
    plan = null;
    if (w !== 'umstellen') return null;
    let f = null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum.value) || datum.value > t) f = { text: 'Bitte ein gültiges Datum wählen (nicht in der Zukunft).', feld: datum };
    else if (!ziel.value) f = { text: 'Bitte den Stand wählen, an den die Völker kommen.', feld: ziel };
    else if (!wahl.werte.size) f = { text: 'Bitte mindestens ein Volk wählen.', feld: wahl.querySelector('button') };
    else if (zeugnisFehler(zeugnis.value, datum.value)) f = { text: zeugnisFehler(zeugnis.value, datum.value), feld: zeugnis };
    else {
      plan = wanderungPlanen({
        voelker: [...wahl.werte].map((id) => hole('voelker', id)).filter(Boolean), eintraege: alle('eintraege'), datum: datum.value,
        nachStandId: ziel.value, staende: alle('staende'), anlass: anlass.value, gesundheitszeugnisBis: zeugnis.value,
      });
      if (!plan.eintraege.length) f = { text: trf`${plan.ueberspringen.length === 1 ? 'Das Volk steht' : 'Die Völker stehen'} an diesem Tag schon dort.`, feld: ziel };
      else {
        const liste = verdachtGewaehlt(plan.eintraege.map((e) => e.volkId));
        const sig = liste.map((v) => v.id).join();
        if (liste.length && bestaetigt !== sig) {
          bestaetigt = sig;
          dialogPrimaerText('Trotzdem umstellen');
          f = { text: trf`Faulbrut-Verdacht bei ${liste.map((v) => trf`Volk ${v.nummer}`).map((x) => tr(x)).join(', ')}. Nur umstellen, wenn das Veterinäramt es erlaubt hat – dann „Trotzdem umstellen“ tippen.` };
        }
      }
    }
    if (f) vibrieren('lang');
    return f;
  };
  // Die Gefahrenmeldung steht wie bei Ableger und Auflösen ganz oben
  const inhalt = h('div.stapel',
    verdachtBox,
    feld('Datum', datum),
    feld('Nach Stand', ziel),
    h('div.feld', voelkerLabel, wahl),
    feld('Anlass', anlass),
    feld('Gesundheitsbescheinigung gültig bis', zeugnis, zeugnisHinweis));
  const r = await dialog({
    titel: 'Völker umstellen',
    inhalt,
    pruefen,
    // Ziel und Völker sind oft vorgewählt: ein Enter beim Öffnen legt noch keine Wanderung an
    fokusAnfang: true,
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Umstellen', primaer: true, wert: 'umstellen' }, { text: 'Neuer Stand', wert: 'neu', neben: true, neutral: true, icon: 'plus' }],
  });
  if (r === 'neu') {
    const neu = await neuerStand();
    return wanderungDialog({ eingaben: { datum: datum.value, ids: [...wahl.werte], ziel: neu ? neu.id : ziel.value, anlass: anlass.value, zeugnis: zeugnis.value } });
  }
  if (r !== 'umstellen' || !plan) return null;
  return wanderungSpeichern(plan, { zeugnisBis: zeugnis.value });
}

// stand: fester Stand statt aus den Wanderungen (nach dem Löschen der letzten Wanderung eines Volkes)
async function standNachziehen(volkIds, stand = undefined) {
  const vorher = [];
  for (const id of new Set(volkIds)) {
    const v = hole('voelker', id);
    if (!v) continue;
    const s = stand !== undefined ? stand : aktuellerStand(v, alle('eintraege'), heute());
    if ((v.standId || null) === (s || null)) continue;
    vorher.push({ ...v });
    await speichere('voelker', { ...v, standId: s });
  }
  return vorher;
}

async function wanderungSpeichern(plan, { zeugnisBis = '' } = {}) {
  const neu = [];
  let vorher = [];
  let aufgabe = null;
  try {
    for (const e of plan.eintraege) neu.push(await speichere('eintraege', e));
    vorher = await standNachziehen(plan.eintraege.map((e) => e.volkId));
    // Erinnerung 14 Tage vor Ablauf der Bescheinigung (eine je Termin, nicht je Volk; nicht für schon abgelaufene)
    if (zeugnisBis && zeugnisBis >= heute()) {
      const faellig = addTage(zeugnisBis, -14);
      if (!alle('aufgaben').some((a) => !a.erledigt && a.titel === ZEUGNIS_AUFGABE && a.faellig === faellig)) {
        aufgabe = await speichere('aufgaben', {
          titel: ZEUGNIS_AUFGABE, faellig, volkId: null, erledigt: false, quelle: 'wanderung',
          notiz: trf`Amtstierärztliche Gesundheitsbescheinigung gültig bis ${formatDatum(zeugnisBis)}.`,
          ...(plan.eintraege.every((e) => e.beispiel) ? { beispiel: true } : {}),
        });
      }
    }
  } catch (err) {
    console.error(err);
    toast('Nicht gespeichert – bitte erneut versuchen');
    vibrieren('lang');
    return null;
  }
  const nummern = plan.eintraege.map((e) => (hole('voelker', e.volkId) || {}).nummer).filter(Boolean);
  const ziel = standText(plan.eintraege[0].nachStandId, plan.eintraege[0].nachStandName);
  vibrieren('doppelt');
  toast(trf`Wanderung gespeichert: ${nummern.length === 1 ? 'Volk' : 'Völker'} ${nummern.map((x) => tr(x)).join(', ')} → ${ziel}`, {
    aktion: 'Rückgängig',
    dauer: 8000,
    nurHier: true,
    beiAktion: async () => {
      for (const e of neu) await loesche('eintraege', e.id);
      for (const v of vorher) await speichere('voelker', v);
      if (aufgabe) await loesche('aufgaben', aufgabe.id);
      neuZeichnen();
    },
  });
  neuZeichnen();
  fokusUeberschrift();
  return neu;
}

// ---------------------------------------------------------------------------
// Wanderung aus der Stockkarte bearbeiten oder löschen
// ---------------------------------------------------------------------------

export async function wanderungBearbeiten(e) {
  const t = heute();
  const datum = eingabe('wbDatum', e.datum, { type: 'date', max: t, required: true });
  const anlass = auswahl('wbAnlass', e.anlass && !WANDER_ANLAESSE.includes(e.anlass) ? [...WANDER_ANLAESSE, e.anlass] : WANDER_ANLAESSE, e.anlass || null, { leerText: 'ohne Angabe' });
  const zeugnis = eingabe('wbZeugnis', e.gesundheitszeugnisBis || '', { type: 'date' });
  const pruefen = (w) => {
    if (w !== 'speichern') return null;
    let f = null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum.value) || datum.value > t) f = { text: 'Bitte ein gültiges Datum wählen (nicht in der Zukunft).', feld: datum };
    else if (zeugnisFehler(zeugnis.value, datum.value)) f = { text: zeugnisFehler(zeugnis.value, datum.value), feld: zeugnis };
    if (f) vibrieren('lang');
    return f;
  };
  const r = await dialog({
    titel: trf`${standText(e.vonStandId, e.vonStandName)} → ${standText(e.nachStandId, e.nachStandName)}`,
    text: trf`Wanderung von ${volkBezeichnung(hole('voelker', e.volkId)) || 'Volk'}`,
    inhalt: h('div.stapel', feld('Datum', datum), feld('Anlass', anlass), feld('Gesundheitsbescheinigung gültig bis', zeugnis)),
    pruefen,
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Speichern', primaer: true, wert: 'speichern' }, { text: 'Eintrag löschen', wert: 'loeschen', neben: true, icon: 'muell' }],
  });
  if (r === 'loeschen') {
    await loesche('eintraege', e.id);
    // War es die einzige Wanderung, steht das Volk wieder am Ausgangsstand
    const rest = wanderungenVon(alle('eintraege'), e.volkId);
    const vorher = await standNachziehen([e.volkId], rest.length ? undefined : e.vonStandId || null);
    vibrieren('doppelt');
    toast('Wanderung gelöscht', {
      aktion: 'Rückgängig', dauer: 8000, nurHier: true,
      beiAktion: async () => { await wiederherstellen('eintraege', e.id); for (const v of vorher) await speichere('voelker', v); neuZeichnen(); },
    });
    neuZeichnen();
    return;
  }
  if (r !== 'speichern') return;
  const neu = { ...e, datum: datum.value };
  if (anlass.value) neu.anlass = anlass.value; else delete neu.anlass;
  if (zeugnis.value) neu.gesundheitszeugnisBis = zeugnis.value; else delete neu.gesundheitszeugnisBis;
  await speichere('eintraege', neu);
  await standNachziehen([e.volkId]);
  vibrieren('doppelt');
  toast('Wanderung gespeichert');
  neuZeichnen();
  fokusUeberschrift();
}
