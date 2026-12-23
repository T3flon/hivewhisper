// Ableger bilden: legt aus dem Muttervolk ein oder mehrere neue Völker mit Abstammung (muttervolkId),
// eigener Notiz und eigener Zeitleiste an (Wiedervorlagen nach ablegerAufgaben).

import { h, icon, toast, dialog, feld, eingabe, auswahl, segmente, zaehler, dialogPrimaerText } from './ui.js';
import { hole, alle, speichere, loesche, wiederherstellen } from './db.js';
import {
  addTage, formatDatum, naechsteVolkNummer, volkBezeichnung, ablegerAufgaben, ablegerNotiz, ablegerWaben, mutterAufgabenNachAbleger,
  ablegerErsatzOffen, koeniginFarbe, faulbrutVerdacht, ablegerBegattungUnsicher, eintraegeVon, BEWEISELUNG, ABLEGER_ARTEN, BEWEISELUNG_HERKUNFT,
} from './logik.js';
import { koeniginWechselAnwenden, koeniginBeginn } from './volkaktionen.js';
import { heute, neuZeichnen, BEUTENFARBEN, faulbrutWarnung } from './kern.js';
import { vibrieren } from './haptik.js';
import { tr, trf } from './i18n.js';

// Neue Völker (ohne id) für die Ableger: fortlaufende Nummern, Farbe und Beute wie die Mutter (änderbar),
// Königin passend zur Beweiselung; Schlupfjahr nur bei einer begatteten Königin, wenn es angegeben ist (jahr).
// mutterkoenigin: die Königin des Muttervolkes (Jahr, Rasse, Herkunft, Linie, Zeichen) zieht in den ersten Ableger.
export function ablegerVoelker(mutter, voelker, { anzahl = 1, datum, standId = null, farbe = null, art = 'ableger', beweiselung = 'nachschaffung', brutwaben = 0, futterwaben = 0, jahr = null } = {}) {
  const neu = [];
  for (let i = 0; i < anzahl; i += 1) {
    const mitMutterkoenigin = beweiselung === 'mutterkoenigin' && i === 0;
    const koenigin = mitMutterkoenigin ? { ...(mutter.koenigin || {}), von: datum } : { herkunft: BEWEISELUNG_HERKUNFT[beweiselung] || 'Nachschaffung', von: datum };
    if (beweiselung === 'begattet' && Number.isInteger(jahr)) koenigin.jahr = jahr;
    // Nachgeschaffte Königin: Tochter der Königin des Muttervolkes
    if ((beweiselung === 'nachschaffung' || (beweiselung === 'mutterkoenigin' && !mitMutterkoenigin)) && mutter.koenigin && mutter.koenigin.rasse) koenigin.rasse = mutter.koenigin.rasse;
    neu.push({
      nummer: naechsteVolkNummer([...voelker, ...neu]),
      name: '',
      standId: standId || null,
      farbe: farbe || mutter.farbe || 'natur',
      beute: mutter.beute || '',
      herkunft: 'Ableger',
      gegruendet: datum,
      status: 'aktiv',
      muttervolkId: mutter.id,
      ableger: { art, beweiselung: mitMutterkoenigin || beweiselung !== 'mutterkoenigin' ? beweiselung : 'nachschaffung', brutwaben, futterwaben },
      koenigin,
      ...(mutter.beispiel ? { beispiel: true } : {}),
    });
  }
  return neu;
}

// Muttervolk, dessen Königin in den Ableger zieht: die Königin kommt in die Chronik, das Volk zieht nach
export function mutterOhneKoenigin(mutter, datum, ablegerVolk) {
  const alt = mutter.koenigin || {};
  const { volk } = koeniginWechselAnwenden(mutter, { datum, grund: null, neu: { herkunft: 'Nachschaffung', rasse: alt.rasse } });
  const k = alt.jahr ? trf`${alt.jahr}${koeniginFarbe(alt.jahr) ? trf` (${koeniginFarbe(alt.jahr).name})` : ''}` : '';
  return { volk, notiz: trf`Königin ${k ? trf`${k} ` : ''}in den Ableger Volk ${ablegerVolk.nummer} umgesetzt – das Volk zieht eine neue Königin nach` };
}

const nummernText = (liste) => liste.map((v) => trf`Volk ${v.nummer}`).join(liste.length === 2 ? ' und ' : ', ');

// art: 'ableger' | 'zwischenableger' | 'brutableger'; ausDurchsicht: die Durchsicht des Muttervolkes hat Maßnahme
// und Wiedervorlage schon festgehalten, dann bekommt die Mutter keine eigene Notiz/Aufgabe.
// eingaben: Vorbelegung aus dem Sprachbefehl (anzahl, brutwaben, futterwaben, standId, beweiselung)
export async function ablegerDialog(mutter, { art = 'ableger', datum: datumStart = null, ausDurchsicht = false, eingaben = {} } = {}) {
  const t = heute();
  const staende = alle('staende').sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const anzahl = zaehler('abAnzahl', eingaben.anzahl ?? 1, { min: 1, max: 4, vorschlaege: [1, 2, 3, 4] });
  const brut = zaehler('abBrut', eingaben.brutwaben ?? 2, { min: 0, max: 10 });
  const futter = zaehler('abFutter', eingaben.futterwaben ?? 1, { min: 0, max: 10 });
  // Beim Zwischenableger zieht meist die Königin des Muttervolkes mit um; folgt der Art, bis man selbst wählt
  const startArt = ABLEGER_ARTEN[art] ? art : 'ableger';
  const vorschlagBeweiselung = (a) => (a === 'zwischenableger' ? 'mutterkoenigin' : 'nachschaffung');
  let beweiselungVonHand = Boolean(BEWEISELUNG[eingaben.beweiselung]);
  const artWahl = segmente('abArt', Object.entries(ABLEGER_ARTEN), startArt, { art: 'segmente-umbruch', onchange: (a) => {
    if (!beweiselungVonHand) beweiselung.setze(vorschlagBeweiselung(a));
    jahrZeigen();
  } });
  const beweiselung = segmente('abBeweiselung', Object.entries(BEWEISELUNG), beweiselungVonHand ? eingaben.beweiselung : vorschlagBeweiselung(startArt), { art: 'segmente-raster', onchange: () => { beweiselungVonHand = true; jahrZeigen(); } });
  const stand = auswahl('abStand', staende.map((s) => [s.id, s.name]), eingaben.standId && hole('staende', eingaben.standId) ? eingaben.standId : mutter.standId, { leerText: 'ohne Stand' });
  const datum = eingabe('abDatum', datumStart || t, { type: 'date', max: addTage(t, 1), required: true });
  // Schlupfjahr nur bei einer gekauften begatteten Königin – vorgeschlagen, aber sichtbar und änderbar
  const jahrMax = Number(t.slice(0, 4)) + 1;
  const jahr = zaehler('abJahr', Number((datumStart || t).slice(0, 4)), { min: 2000, max: jahrMax });
  const feldJahr = feld('Schlupfjahr der Königin', jahr);
  const mk = mutter.koenigin || {};
  const mutterHinweis = h('p.feld-hinweis', trf`Die Königin${mk.jahr ? trf` (${mk.jahr})` : ''} zieht in den Ableger, das Muttervolk zieht eine neue nach. Sie bleibt in seiner Königinnen-Chronik vermerkt.`);
  const jahrZeigen = () => {
    feldJahr.hidden = beweiselung.wert !== 'begattet';
    mutterHinweis.hidden = beweiselung.wert !== 'mutterkoenigin';
  };
  jahrZeigen();
  const farbe = segmente('abFarbe', Object.entries(BEUTENFARBEN).map(([key, f]) => [key, [h('span.farb-feld', { style: { '--farbe': f.farbe }, 'aria-hidden': 'true' }), f.name]]),
    mutter.farbe || 'natur', { art: 'segmente-umbruch segmente-farben' });
  // Offener Faulbrut-Verdacht: Brutwaben in neue Völker tragen die Sporen weiter
  const verdacht = faulbrutVerdacht(eintraegeVon(alle('eintraege'), mutter.id), t);
  const seit = verdacht ? formatDatum(verdacht.datum, { jahr: verdacht.datum.slice(0, 4) !== t.slice(0, 4) }) : '';
  const verdachtHinweis = verdacht ? faulbrutWarnung(trf`Faulbrut-Verdacht bei Volk ${mutter.nummer} seit ${seit}${seit.endsWith('.') ? '' : '.'} `,
    'Keine Ableger aus einem Verdachtsvolk bilden – mit den Waben gelangen die Sporen in die neuen Völker. Erst das Veterinäramt informieren und den Befund abwarten.') : null;
  // Spät oder früh im Jahr: Für eine Nachschaffung oder unbegattete Königin fehlen oft die Drohnen
  const saisonText = h('p.wachsen');
  const saisonHinweis = h('div.hinweis.hinweis-achtung', { hidden: true }, icon('warnung', 20), saisonText);
  const vorschau = h('p.dialog-text', { 'aria-live': 'polite' });
  const plan = h('ul.liste-punkte.klein');
  const werte = () => ({
    anzahl: anzahl.wert, brutwaben: brut.wert || 0, futterwaben: futter.wert || 0, art: artWahl.wert || 'ableger',
    beweiselung: beweiselung.wert || 'nachschaffung', standId: stand.value || null, datum: datum.value, farbe: farbe.wert || mutter.farbe || 'natur',
    jahr: beweiselung.wert === 'begattet' ? jahr.wert : null,
  });
  const zeichnen = () => {
    const w = werte();
    const n = Number.isInteger(w.anzahl) && w.anzahl >= 1 && w.anzahl <= 4 ? w.anzahl : 1;
    const neu = ablegerVoelker(mutter, alle('voelker'), { ...w, anzahl: n, datum: /^\d{4}-\d{2}-\d{2}$/.test(w.datum) ? w.datum : t });
    const standText = w.standId && hole('staende', w.standId) ? trf` am Stand ${hole('staende', w.standId).name}` : '';
    vorschau.textContent = tr(trf`Neu: ${nummernText(neu)}${standText}. Jeder Ableger bekommt eine eigene Stockkarte mit diesen Erinnerungen:`);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(w.datum) ? w.datum : t;
    const saison = ablegerBegattungUnsicher(d, w.beweiselung);
    saisonHinweis.hidden = !saison;
    saisonText.textContent = tr(saison === 'spaet'
      ? 'Spät im Jahr fehlen oft Drohnen für die Begattung – bleibt die Königin unbegattet, wird das Volk drohnenbrütig. Besser einen Ableger mit begatteter Königin bilden oder die Bienen mit einem Volk vereinigen. (Richtwert der App: Ableger mit eigener Königinnenaufzucht etwa bis Ende Juli.)'
      : saison === 'frueh' ? 'So früh im Jahr fliegen oft noch keine Drohnen für die Begattung. Besser mit dem Ableger warten oder eine begattete Königin zusetzen. (Richtwert der App: etwa ab Mitte April.)' : '');
    plan.replaceChildren(...ablegerAufgaben(w.beweiselung, d, { art: w.art }).map((a) => h('li', h('strong', trf`${formatDatum(a.faellig, { jahr: false })}${a.faelligBis ? trf`–${formatDatum(a.faelligBis, { jahr: false })}` : ''}: `), a.titel)));
  };
  for (const el of [anzahl, artWahl, beweiselung, stand, datum]) {
    el.addEventListener('click', zeichnen);
    el.addEventListener('input', zeichnen);
    el.addEventListener('change', zeichnen);
  }
  zeichnen();
  const inhalt = h('div.stapel',
    h('p.dialog-text', trf`Aus ${volkBezeichnung(mutter)}.`),
    verdachtHinweis,
    feld('Anzahl Ableger', anzahl),
    feld('Brutwaben je Ableger', brut),
    feld('Futterwaben je Ableger', futter),
    feld('Art', artWahl),
    feld('Beweiselung', beweiselung),
    mutterHinweis,
    feldJahr,
    h('div.feld-paar', feld('Ziel-Stand', stand), feld('Datum', datum)),
    feld('Beutenfarbe', farbe),
    saisonHinweis,
    vorschau,
    plan);
  const pruefen = () => {
    const w = werte();
    let f = null;
    if (!(Number.isInteger(w.anzahl) && w.anzahl >= 1 && w.anzahl <= 4)) f = { text: 'Bitte 1 bis 4 Ableger angeben.', feld: anzahl };
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(w.datum) || w.datum > addTage(t, 1)) f = { text: 'Bitte ein gültiges Datum wählen.', feld: datum };
    else if (w.brutwaben > 10 || w.futterwaben > 10) f = { text: 'Bitte höchstens 10 Waben je Ableger angeben.', feld: w.brutwaben > 10 ? brut : futter };
    else if (w.beweiselung === 'begattet' && !(Number.isInteger(w.jahr) && w.jahr >= 2000 && w.jahr <= jahrMax)) f = { text: trf`Schlupfjahr bitte zwischen 2000 und ${jahrMax} angeben.`, feld: jahr };
    else if (w.beweiselung === 'mutterkoenigin' && w.anzahl > 1) f = { text: 'Die Königin des Muttervolkes kann nur in einen Ableger – bitte 1 Ableger oder eine andere Beweiselung wählen.', feld: anzahl };
    else if (w.beweiselung === 'mutterkoenigin' && koeniginBeginn(hole('voelker', mutter.id) || mutter) > w.datum) f = { text: 'Das Datum liegt vor dem letzten Königinwechsel des Muttervolkes.', feld: datum };
    // Verdachtsvolk: nur nach ausdrücklicher Bestätigung (zweites Tippen)
    else if (verdacht && !bestaetigt) {
      bestaetigt = true;
      dialogPrimaerText('Trotzdem anlegen');
      f = { text: trf`Volk ${mutter.nummer} hat einen offenen Faulbrut-Verdacht. Nur anlegen, wenn das Veterinäramt den Ableger erlaubt hat – dann „Trotzdem anlegen“ tippen.` };
    }
    if (f) vibrieren('lang');
    return f;
  };
  let bestaetigt = false;
  const r = await dialog({ titel: trf`Ableger bilden · Volk ${mutter.nummer}`, inhalt, pruefen, knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Anlegen', primaer: true, wert: 'ok' }] });
  if (r !== 'ok') return null;
  return ablegerSpeichern(hole('voelker', mutter.id) || mutter, werte(), { ausDurchsicht });
}

async function ablegerSpeichern(mutter, w, { ausDurchsicht }) {
  const angelegt = [];
  const merken = (sammlung, x) => { angelegt.push([sammlung, x.id]); return x; };
  const voelker = [];
  // Ersatz-Erinnerungen am Muttervolk (aus einer Durchsicht mit „Ableger gebildet“) ziehen ans neue Volk um
  const ersatz = [];
  let mutterVorher = null;
  const zuruecknehmen = async () => {
    for (const [s, id] of [...angelegt].reverse()) await loesche(s, id).catch(() => {});
    for (const id of ersatz) await wiederherstellen('aufgaben', id).catch(() => {});
    if (mutterVorher) await speichere('voelker', mutterVorher).catch(() => {});
  };
  try {
    for (const v of ablegerVoelker(mutter, alle('voelker'), w)) {
      const volk = merken('voelker', await speichere('voelker', v));
      voelker.push(volk);
      const stand = volk.standId ? hole('staende', volk.standId) : null;
      merken('eintraege', await speichere('eintraege', { typ: 'notiz', volkId: volk.id, datum: w.datum, text: ablegerNotiz(mutter, w),
        ...(stand ? { standId: stand.id, standName: stand.name } : {}), ...(volk.beispiel ? { beispiel: true } : {}) }));
      for (const a of ablegerAufgaben(w.beweiselung, w.datum, { art: w.art })) {
        merken('aufgaben', await speichere('aufgaben', { titel: a.titel, faellig: a.faellig, volkId: volk.id, erledigt: false, quelle: 'ableger',
          notiz: a.faelligBis ? trf`Zeitfenster bis ${formatDatum(a.faelligBis, { jahr: false })} (Tag ${a.tage}–${a.bis} nach der Bildung)` : '', ...(volk.beispiel ? { beispiel: true } : {}) }));
      }
    }
    if (w.beweiselung === 'mutterkoenigin' && voelker.length) {
      const aktuell = hole('voelker', mutter.id) || mutter;
      const { volk, notiz } = mutterOhneKoenigin(aktuell, w.datum, voelker[0]);
      mutterVorher = { ...aktuell };
      await speichere('voelker', volk);
      merken('eintraege', await speichere('eintraege', { typ: 'notiz', volkId: mutter.id, datum: w.datum, text: notiz, ...(mutter.beispiel ? { beispiel: true } : {}) }));
    }
    for (const a of ablegerErsatzOffen(alle('aufgaben'), mutter.id, w.datum)) {
      await loesche('aufgaben', a.id);
      ersatz.push(a.id);
    }
    if (!ausDurchsicht) {
      const je = ablegerWaben(w.brutwaben, w.futterwaben);
      merken('eintraege', await speichere('eintraege', { typ: 'notiz', volkId: mutter.id, datum: w.datum,
        text: trf`${w.art === 'zwischenableger' ? 'Zwischenableger' : 'Ableger'} gebildet: ${nummernText(voelker)}${je ? trf` (je ${je})` : ''}`, ...(mutter.beispiel ? { beispiel: true } : {}) }));
      // Steht die Kontrolle schon aus der Durchsicht mit „Ableger gebildet“ an, nicht doppelt anlegen
      for (const f of mutterAufgabenNachAbleger(alle('aufgaben'), mutter.id, w.datum, w.art)) {
        merken('aufgaben', await speichere('aufgaben', { titel: f.titel, faellig: f.faellig, volkId: mutter.id, erledigt: false, quelle: 'durchsicht', ...(mutter.beispiel ? { beispiel: true } : {}) }));
      }
    }
  } catch (err) {
    console.error(err);
    // Halb Angelegtes wieder entfernen, damit ein erneuter Versuch nichts doppelt anlegt
    await zuruecknehmen();
    toast('Nicht gespeichert – bitte erneut versuchen');
    vibrieren('lang');
    neuZeichnen();
    return null;
  }
  vibrieren('doppelt');
  toast(trf`${voelker.length === 1 ? 'Ableger' : trf`${voelker.length} Ableger`} angelegt: ${nummernText(voelker)}`, {
    aktion: 'Rückgängig',
    dauer: 8000,
    nurHier: true,
    beiAktion: async () => {
      await zuruecknehmen();
      neuZeichnen();
    },
  });
  neuZeichnen();
  const ziel = document.querySelector('#inhalt [data-aktion="ableger"]') || document.querySelector('#inhalt .volk-abstammung button') || document.querySelector('#inhalt h1');
  if (ziel) { if (!ziel.matches('button')) ziel.setAttribute('tabindex', '-1'); ziel.focus(); }
  return voelker;
}

// Nach dem Speichern einer Durchsicht mit „Ableger gebildet“/„Zwischenableger“: das neue Volk gleich anlegen?
// danach: läuft, wenn kein Ableger angelegt wurde (z. B. der Toast „Durchsicht gespeichert“).
export async function ablegerAnbieten(mutter, { art = 'ableger', datum = null } = {}, danach = null) {
  // Erst die Stockkarte zeichnen lassen, auf die das Formular zurückkehrt
  await new Promise((r) => setTimeout(r, 450));
  if (!mutter) { if (danach) danach(); return null; }
  const ja = await dialog({
    titel: trf`${art === 'zwischenableger' ? 'Zwischenableger' : 'Ableger'} jetzt als Volk anlegen?`,
    text: 'Durchsicht gespeichert. Als eigenes Volk stehen Aufgaben, Behandlungen und Abstammung auf der richtigen Stockkarte. Das geht auch später mit „Ableger bilden“ auf der Stockkarte – bis dahin stehen die Ableger-Erinnerungen am Muttervolk.',
    knoepfe: [{ text: 'Später', wert: false }, { text: 'Anlegen', wert: true, primaer: true }],
  });
  const neu = ja ? await ablegerDialog(mutter, { art, datum, ausDurchsicht: true }) : null;
  if (!neu && danach) danach();
  return neu;
}
