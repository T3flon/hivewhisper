// HiveWhisper – Einstieg, Navigation und Ansichten.

import { h, svg, icon, knopf, leer, toast, bestaetigen, dialog, eingabe, textfeld, auswahl, feld, gruppe, segmente, herunterladen, dateiWaehlen } from './ui.js';
import { initDb, istPersistent, alle, hole, speichere, loesche, wiederherstellen, rohdaten, beobachten, speicherDauerhaftAnfordern, allesLoeschen, offeneAenderungen, speicherStatus, metaSchreiben } from './db.js';
import {
  formatDatum, relativesDatum, tageZwischen, addTage, MONATE, varroaPhase, varroaBewertung, AMPEL_TEXT, VARROA_QUELLE,
  alleEmpfehlungen, empfehlungenFuerVolk, eintraegeVon, letzter, honigraumAktiv, summe, durchschnittBewertung,
  BEWERTUNGEN, WEISELZELLEN, MASSNAHMEN, BIOTECHNIK, VARROA_METHODEN, VOLK_STATUS, bestandsbuch, volkBezeichnung, formatZahl, koeniginFarbe, offenerVarroaBefund,
  winterbilanz, hoechstbesatz, ABGANG_URSACHEN,
  BRUTBILD, KRANKHEITSZEICHEN, faulbrutVerdacht, faulbrutMeldungOffen,
  letzteWaegung, gewichtAenderungText, WIEGEN_AUFGABE, istChargeAufgabe,
} from './logik.js';
import { BIENENJAHR, GESUNDHEIT, GLOSSAR } from './inhalte.js';
import {
  zustand, setzeZeichner, routeAusHash, gehe, zurueck, hashBeobachten, neuZeichnen, betrieb, betriebSpeichern, geraet, geraetSpeichern,
  themeAnwenden, heute, aktiveVoelker, nachNummer, beuteKachel, koeniginInfo, volkName, standName, mikroAnzeigen, kopfTitelSetzen,
  vetNummerPruefen, vetAenderung, vetGeaendertHinweis, geraetSichern, geraetZurueckholen,
} from './kern.js';
import { eintragFormular, volkFormular, standDialog, TYPEN } from './formulare.js';
import { sprachPanelOeffnen, sprachPanelOffen } from './sprachpanel.js';
import { sprachwarteLaden, sprachNachrichtenOffen, sprachNachrichtenWartend, sprachNachrichten, sprachNachrichtNochmal } from './sprachwarte.js';
import { diktateAnlegen, diktatZuNachricht, nachrichtVerwerfen } from './sprachdiktat.js';
import { sicherungErstellen, sicherungsDateiname, sicherungEinspielen, sicherungPruefen, csv, ics } from './export.js';
import { syncEinstellungen, syncEinstellungenSpeichern, syncStatus, syncAktiv, beiStatus, synchronisieren, verbindungTesten, autoSyncStarten, kiStatus,
  kopplungPruefen, wiederverbinden, kopplungAus, passwortSetzen } from './sync.js';
import { kiAn, kiStatusText } from './ki.js';
import { beispieldatenLaden, beispieldatenVorhanden, beispieldatenEntfernen, beispielBetroffen } from './beispieldaten.js';
import { erkennungsquelle, sprachausgabeVerfuegbar, sprechen, erkennungTipp, piSpracheAbfragen, piSpracheMerken } from './sprache.js';
import { BEISPIELE } from './englisch.js';
import { sichtbareEmpfehlungen, empfehlungSpaeter, empfehlungAlsAufgabe, volkAktionenKnoepfe, volkAktion, aktionSymbol, koeniginnenListe, aufgabeBetrifftVolk, gemerkteAufgabe, aufgabeVoelkerGeaendert,
  volkAufloesen, volkReaktivieren, letzterAbgang, abgangText } from './volkaktionen.js';
import { wanderungDialog, wanderungBearbeiten, wanderungTitel } from './wanderung.js';
import { vibrationVerfuegbar, vibrationAn, vibrieren, MUSTER } from './haptik.js';
import { ansichtRundgang, rundgangVerlassen, rundgangKnoepfe, rundgangWaehlen, rundgangMoeglich, rundgangReihenfolge, reihenfolgeDialog } from './rundgang.js';
import { wetterBand, wetterAn, kartenLink } from './wetter.js';
import { ansichtQr, ansichtQrDruck, qrZeile } from './qr.js';
import { chargeDialog, chargeFrageKarte, chargeAbgleichStarten } from './charge.js';
import { fotoReihe, fotosStarten, fotosLeeren } from './fotos.js';
import { scannerOeffnen, scannerOffen } from './scanner.js';
import { androidApp, androidVersion, androidErinnerungMoeglich, androidErinnerungenMelden, androidBenachrichtigungErlaubt,
  androidBenachrichtigungAnfragen, androidErinnerungJetzt, androidSpracheKlasse, androidSpracheOhneNetz, androidSicherungAutomatisch } from './android.js';
import { ansichtNachbearbeiten, diktateZuPruefen, diktate, selbstPlanen, selbstUngesehen, RUECKGAENGIG_MS } from './nachbearbeiten.js';
import { ENGLISCH, ORT, spracheGewaehlt, spracheWaehlen, tr, trd, trf } from './i18n.js';

export const VERSION = '1.30.0';

const $ = (sel) => document.querySelector(sel);

// ---------------------------------------------------------------------------
// Hilfen für Ansichten
// ---------------------------------------------------------------------------

// Geschützte Leerzeichen: Trennpunkt bleibt am vorigen Wort, Zahl bei ihrer Einheit
function festText(text) {
  return typeof text === 'string' ? text.replace(/ · /g, '\u00a0· ').replace(/(\d) (?=\S)/g, '$1\u00a0').replace(/(\d\.) (?=[A-ZÄÖÜ][a-zäöü]{2,4}\.?)/g, '$1\u00a0')
    .replace(/ ad us\. vet\./g, '\u00a0ad\u00a0us.\u00a0vet.') : text;
}

// Aufzählung „a · b · c“: jedes Teil bricht nur als Ganzes um, der Trennpunkt am Zeilenanfang wird
// weggeschnitten (.teile) – so hängt nie ein Punkt am Zeilenende oder -anfang.
function teileListe(teile, klasse = '') {
  // Kennungen wie „Charge AS-2026-0716“ nie am Bindestrich trennen
  return h('span', { class: `teile ${klasse}`.trim() }, teile.filter(Boolean).map((t) => (t instanceof Node ? t
    : h('span', { class: /^(Charge|Beleg|Los) \S*\d-\d/.test(String(t)) ? 'am-stueck' : null }, festText(String(t))))));
}

// Was am Volk als Nächstes zu tun ist → passende Erfassung
const AKTION_ZU = {
  varroa: 'behandlung', schwarmzellen: 'durchsicht', weisellos: 'durchsicht', futter: 'fuetterung', platz: 'durchsicht',
  schwarmkontrolle: 'durchsicht', durchsicht: 'durchsicht', 'erste-durchsicht': 'durchsicht', weiselrichtigkeit: 'durchsicht',
  'varroa-kontrolle': 'varroa', restentmilbung: 'varroa', einfuetterung: 'fuetterung',
  brutbild: 'varroa', dwv: 'varroa', varroose: 'behandlung',
};
// Rote Winterdiagnose: gemessen ist schon, jetzt wird behandelt
const aktionZu = (e) => (e.id === 'restentmilbung' && e.stufe === 'dringend' ? 'behandlung' : AKTION_ZU[e.id]);
const AKTION_TEXT = { durchsicht: 'Durchsicht erfassen', behandlung: 'Behandlung erfassen', fuetterung: 'Fütterung erfassen', varroa: 'Varroa messen' };

// Kurzfassungen für Fokus-Karte und Alarmzeilen: Titel und Handlung je eine Zeile; die Erklärung steht auf der Stockkarte
function kurzTitel(e) {
  if (e.id === 'varroa') return e.titel.replace(/^Varroa: /, 'Varroa ').replace(/\s*\(.*\)$/, '').replace(' Milben/Tag', '/Tag');
  if (e.id === 'schwarmzellen') return e.titel.replace(/\s*\((.+)\)/, ' $1');
  if (e.id === 'faulbrut') return e.abgang ? trf`Faulbrut-Verdacht (${VOLK_STATUS[e.abgang] || e.abgang})` : 'Faulbrut-Verdacht';
  return e.titel;
}
function kurzAktion(e) {
  const k = {
    schwarmzellen: 'Ableger bilden oder Zellen brechen', weisellos: e.ohneVereinigen ? 'Nicht vereinigen – Veterinäramt entscheidet' : 'Königin zusetzen oder vereinigen',
    varroa: e.stufe === 'dringend' ? 'Sofort behandeln' : 'Behandlung planen', futter: 'Futterwaben geben oder füttern',
    platz: 'Erweitern oder Honigraum geben', schwarmkontrolle: 'In der Schwarmzeit alle 7–9 Tage kontrollieren',
    weiselrichtigkeit: 'Bei der nächsten Durchsicht nach Stiften suchen',
    'tsk-meldung': trf`Vorschlag: ${e.vorschlag} ${e.vorschlag === 1 ? 'Volk' : 'Völker'} · Frist 31. Januar`,
    faulbrut: e.abgang ? 'Anzeigepflichtig: Veterinäramt informieren, dann als gemeldet vermerken' : 'Anzeigepflichtig: Veterinäramt informieren, nichts abgeben',
  }[e.id];
  return k || e.text;
}

// Beutenkachel(n) mit kleinem roten Warn-Badge: am Stand sucht man zuerst die farbige Beute
function beutenAlarm(gruppe, groesse = 'mittel', alarm = true) {
  return h('span.beuten-alarm', g2(gruppe).map((e) => beuteKachel(hole('voelker', e.volkId), groesse)),
    alarm ? h('span.alarm-badge', { 'aria-hidden': 'true' }, icon('warnung', 14)) : null);
}
function g2(gruppe) { return gruppe.slice(0, 3); }

function abschnitt(titel, inhalt, rechts = null) {
  const t = typeof titel === 'string' && titel.includes(' · ') ? teileListe(titel.split(' · ')) : festText(titel);
  return h('section.abschnitt', h('div.abschnitt-kopf', h('h2.abschnitt-titel', t), rechts), inhalt);
}

function ampelPille(b) {
  if (!b || !b.stufe) return null;
  const text = trf`Varroa ${formatZahl(b.wert, 2)}${b.einheit === '% Befall' ? '\u00a0%' : '/Tag'}`;
  if (b.stufe === 'rot') return alarmPille(text);
  const klasse = { gruen: 'pille-gut', gelb: 'pille-achtung' }[b.stufe];
  return h('span', { class: `pille ${klasse}` }, h('span', { class: `punkt punkt-${b.stufe}` }), text);
}

// Alarm: gefüllte rote Pille mit Warnsymbol – Farbe ist nie das einzige Signal
function alarmPille(text) {
  return h('span.pille.pille-alarm', icon('warnung', 15), text);
}

// Kurzlabel für den Zustand eines Volkes (Kachel auf „Heute“): Alarm vor Warnung vor Varroa-Ampel
const SIGNAL_KURZ = {
  // Weiches Trennzeichen: bei 320 px bricht das Label mit Strich statt abgeschnitten zu werden
  schwarmzellen: 'Schwarm\u00adzellen', weisellos: 'weisellos', varroa: 'Varroa', futter: 'Futter knapp', platz: 'braucht Platz',
  schwarmkontrolle: 'Schwarm\u00adkontrolle', weiselrichtigkeit: 'Weisel prüfen',
  faulbrut: 'Faulbrut-Verdacht', drohnenbruetig: 'drohnen\u00adbrütig', raeuberei: 'Räuberei',
};
function volkSignal(empV, b) {
  const kurz = (e) => (e.id === 'varroa' ? trf`Varroa ${e.stufe === 'dringend' ? 'rot' : 'gelb'}` : SIGNAL_KURZ[e.id] || e.titel);
  for (const [stufe, farbe] of [['dringend', 'rot'], ['warnung', 'gelb']]) {
    const liste = empV.filter((e) => e.stufe === stufe);
    if (liste.length) return { stufe: farbe, text: trf`${kurz(liste[0])}${liste.length > 1 ? trf` +${liste.length - 1}` : ''}` };
  }
  if (b && b.stufe === 'gruen') return { stufe: 'gruen', text: 'Varroa ok' };
  return null;
}

function eintragZusammenfassung(e) {
  const teile = [];
  const def = TYPEN[e.typ] || { titel: e.typ, icon: 'notiz' };
  let titel = def.titel;
  if (e.typ === 'durchsicht') {
    if (e.weiselrichtig === false) teile.push('weisellos');
    else if (e.weiselrichtig) teile.push('weiselrichtig');
    if (e.koeniginGesehen) teile.push('Königin gesehen');
    if (e.stifte) teile.push('Stifte');
    else if (e.stifte === false) teile.push('keine Stifte');
    if (e.brutbild) teile.push(trf`Brutbild ${BRUTBILD[e.brutbild] || e.brutbild}`);
    if (e.besetzteWaben) teile.push(trf`${e.besetzteWaben} Gassen`);
    if (e.brutwaben) teile.push(trf`${e.brutwaben} Brutwaben`);
    if (e.futter) teile.push(trf`Futter ${e.futter}`);
    if (e.platz === 'eng') teile.push('braucht Platz');
    if (e.weiselzellen && e.weiselzellen !== 'keine') teile.push(trf`Weiselzellen: ${WEISELZELLEN[e.weiselzellen]}`);
    for (const k of e.krankheit || []) teile.push(KRANKHEITSZEICHEN[k] || k);
    if (e.faulbrutAusgeraeumt) teile.push('Faulbrut-Verdacht ausgeräumt');
    if (e.sanftmut) teile.push(BEWERTUNGEN.sanftmut.stufen[e.sanftmut]);
    for (const m of e.massnahmen || []) teile.push(MASSNAHMEN[m] || m);
  } else if (e.typ === 'varroa') {
    const b = varroaBewertung(e);
    if (b.wert !== null) teile.push(trf`${formatZahl(b.wert, 2)} ${b.einheit}${b.stufe ? trf` · ${AMPEL_TEXT[b.stufe]}` : ''}`);
    teile.push(trf`${e.milben} Milben${e.methode === 'puderzucker' || e.methode === 'auswaschen' ? trf` in ${e.gramm || 50} g` : trf` in ${e.tage || 1} Tag${(e.tage || 1) > 1 ? 'en' : ''}`}`);
    titel = e.methode === 'nachbehandlung' ? 'Milbenfall nach Behandlung' : VARROA_METHODEN[e.methode] ? VARROA_METHODEN[e.methode].replace(' (natürlicher Milbenfall)', '') : 'Varroa';
  } else if (e.typ === 'behandlung') {
    if (e.art === 'biotechnisch') { titel = BIOTECHNIK[e.verfahren] || 'Biotechnische Maßnahme'; } else {
      titel = e.mittel || 'Behandlung';
      if (e.anwendung) teile.push(e.anwendung);
      if (e.menge) teile.push(trf`${formatZahl(e.menge)} ${e.einheit || ''}`.trim());
      if (e.charge) teile.push(trf`Charge ${e.charge}`);
      if (e.bis) teile.push(trf`bis ${formatDatum(e.bis, { jahr: false })}`);
    }
  } else if (e.typ === 'fuetterung') {
    teile.push(trf`${formatZahl(e.menge)} kg ${e.futterart || ''}`.trim());
    if (e.zweck) teile.push(e.zweck);
  } else if (e.typ === 'ernte') {
    teile.push(trf`${formatZahl(e.menge)} kg${e.sorte ? trf` ${e.sorte}` : ''}`);
    if (e.waben) teile.push(trf`${e.waben} Waben`);
    if (e.wassergehalt) teile.push(trf`${formatZahl(e.wassergehalt)} % Wasser`);
    if (e.los) teile.push(trf`Los ${e.los}`);
  } else if (e.typ === 'gewicht') {
    // „Gewicht 32,5 kg“ und darunter die Veränderung zur vorigen Wägung: „−1,2 kg seit 12.10.“
    if (Number(e.kg) > 0) {
      titel = trf`Gewicht ${formatZahl(e.kg)} kg`;
      const vorher = letzteWaegung(alle('eintraege'), e.volkId, { vor: e });
      if (vorher) teile.push(gewichtAenderungText(e.kg - vorher.kg, vorher.datum, e.datum));
    }
  } else if (e.typ === 'notiz') {
    teile.push(e.text);
  } else if (e.typ === 'wanderung') {
    titel = wanderungTitel(e);
    if (e.gesundheitszeugnisBis) teile.push(trf`Gesundheitsbescheinigung bis ${formatDatum(e.gesundheitszeugnisBis)}`);
    return { titel, text: teile.map((x) => tr(x)).join(' · '), icon: 'stand' };
  } else if (e.typ === 'abgang') {
    titel = trf`Volk ${VOLK_STATUS[e.status] || 'abgegangen'}`;
    teile.push(...abgangText(e));
  }
  if (e.notiz) teile.push(e.notiz);
  return { titel, text: teile.filter(Boolean).map((x) => tr(x)).join(' · '), icon: e.typ === 'abgang' ? 'info' : def.icon };
}

function faelligKlasse(a) {
  if (!a.faellig || a.erledigt) return '';
  const n = tageZwischen(heute(), a.faellig);
  return n < 0 ? 'faellig-ueber' : n === 0 ? 'faellig-heute' : '';
}

function aufgabeZeile(a) {
  const zeile = h('div.aufgabe', { 'data-erledigt': String(Boolean(a.erledigt)), 'data-id': a.id },
    h('button.haken-knopf', { type: 'button', 'aria-label': a.erledigt ? 'Als offen markieren' : 'Erledigt', onclick: async () => {
      await speichere('aufgaben', { ...a, erledigt: !a.erledigt, erledigtAm: a.erledigt ? null : heute() });
      if (!a.erledigt) vibrieren('doppelt');
      if (!a.erledigt) toast('Erledigt', { aktion: 'Rückgängig', nurHier: true, beiAktion: () => speichere('aufgaben', { ...hole('aufgaben', a.id), erledigt: false, erledigtAm: null }).then(neuZeichnen) });
      neuZeichnen();
    } }, h('span.haken-kasten', icon('haken', 18))),
    h('button.aufgabe-text', { type: 'button', onclick: () => aufgabeOeffnen(a) },
      h('span.aufgabe-titel', a.titel),
      h('span.aufgabe-meta.teile',
        a.faellig ? h('span', { class: faelligKlasse(a) }, relativesDatum(a.faellig, heute())) : h('span', 'ohne Termin'),
        a.volkId && hole('voelker', a.volkId) ? h('span', volkName(a.volkId)) : null)),
    aufgabeAktion(a));
  return zeile;
}

// „Futtervorrat wiegen“ & Co.: direkt zum Gewichtsformular (mit Volk, sonst Volk im Formular wählen).
// gross: Knopf über die volle Breite wie bei den Empfehlungen (Fokus-Karte auf „Heute“)
function aufgabeAktion(a, { gross = false } = {}) {
  if (a.erledigt || !WIEGEN_AUFGABE.test(a.titel || '')) return null;
  const v = a.volkId ? hole('voelker', a.volkId) : null;
  if (v && v.status && v.status !== 'aktiv') return null;
  const ziel = v ? `/erfassen/gewicht/${v.id}` : '/erfassen/gewicht';
  const label = trf`Gewicht erfassen: ${a.titel}${v ? trf` · ${volkBezeichnung(v)}` : ''}`;
  return gross
    ? h('button.todo-aktion', { type: 'button', 'aria-label': label, onclick: () => gehe(ziel) }, icon('gewicht', 20), h('span', 'Gewicht erfassen'), icon('weiter', 18))
    : h('button.aufgabe-aktion', { type: 'button', 'aria-label': label, onclick: () => gehe(ziel) }, icon('gewicht', 20), h('span', 'Wiegen'));
}

// „Charge nachtragen“ fragt nach der Charge statt den Aufgaben-Dialog zu öffnen
function aufgabeOeffnen(a) {
  return istChargeAufgabe(a) && !a.erledigt ? chargeDialog({ aufgabe: a }) : aufgabeBearbeiten(a);
}

async function aufgabeBearbeiten(a = null) {
  const titel = eingabe('aTitel', a && a.titel, { placeholder: 'Was ist zu tun?' });
  const datum = eingabe('aDatum', a ? a.faellig : addTage(heute(), 1), { type: 'date' });
  const volk = auswahl('aVolk', aktiveVoelker().map((v) => [v.id, volkBezeichnung(v)]), a && a.volkId, { leerText: 'kein bestimmtes Volk' });
  const notiz = textfeld('aNotiz', a && a.notiz, { rows: 2 });
  // Löschen steht dezent unten links; Rückgängig im Toast statt zweiter Rückfrage, Speichern ist die Hauptaktion
  const knoepfe = [{ text: 'Abbrechen', wert: null }, { text: 'Speichern', primaer: true, wert: 'speichern' }];
  if (a) knoepfe.push({ text: 'Aufgabe löschen', wert: 'loeschen', neben: true, icon: 'muell' });
  // Fehlt der Titel, bleibt der Dialog mit allen Eingaben offen
  const pruefen = (w) => { if (w !== 'speichern' || titel.value.trim()) return null; vibrieren('lang'); return { text: 'Die Aufgabe braucht einen Titel.', feld: titel }; };
  const r = await dialog({ titel: a ? 'Aufgabe bearbeiten' : 'Neue Aufgabe', inhalt: h('div.stapel', feld('Aufgabe', titel), feld('Fällig', datum), feld('Volk', volk), feld('Notiz', notiz)), knoepfe, fokusFeld: !a, pruefen });
  // Nach dem Neuzeichnen: Fokus auf die Aufgabe bzw. „Neue Aufgabe“, sonst die Überschrift
  const fokusDanach = (id) => fokusSetzen(
    id && document.querySelector(`#inhalt .aufgabe[data-id="${CSS.escape(id)}"] .aufgabe-text`),
    document.querySelector('#inhalt [data-aktion="neue-aufgabe"]'));
  if (r === 'loeschen') {
    await loesche('aufgaben', a.id);
    toast('Aufgabe gelöscht', { aktion: 'Rückgängig', dauer: 8000, nurHier: true, beiAktion: () => wiederherstellen('aufgaben', a.id).then(neuZeichnen) });
    neuZeichnen(); fokusDanach(null); return;
  }
  if (r !== 'speichern' || !titel.value.trim()) return;
  const neu = await speichere('aufgaben', { ...(a || { erledigt: false }), titel: titel.value.trim(), faellig: datum.value || null, volkId: volk.value || null, notiz: notiz.value.trim(),
    ...(volk.value && a && a.volkIds ? { volkIds: null } : {}) });
  if (a) await aufgabeVoelkerGeaendert(neu);
  toast('Aufgabe gespeichert');
  vibrieren('doppelt');
  neuZeichnen();
  fokusDanach(a ? neu.id : null);
}

// Direkte Aktionen einer Empfehlung (gruppe: dieselbe Empfehlung für ein oder mehrere Völker).
// emp.aktionen ([{ text, href | route | aktion, icon }]) erlaubt eigene Aktionen, z. B. tel:-Links;
// aktion nennt einen Eintrag aus EMP_AKTIONEN.
const EMP_AKTIONEN = {
  // TSK-Meldung erledigt: gilt für das Jahr der Empfehlung (synchronisiert über die Betriebsdaten)
  'tsk-gemeldet': async (e) => {
    const vorher = betrieb().tskGemeldet ?? null;
    await betriebSpeichern({ tskGemeldet: String(e.jahr) });
    vibrieren('doppelt');
    toast(trf`Meldung ${e.jahr} als erledigt vermerkt`, { aktion: 'Rückgängig', nurHier: true, beiAktion: () => betriebSpeichern({ tskGemeldet: vorher }).then(neuZeichnen) });
    neuZeichnen();
  },
  // Faulbrut-Verdacht eines abgegangenen Volkes ans Veterinäramt gemeldet: Datum der Verdachts-Durchsicht am Volk
  'faulbrut-gemeldet': async (e, gruppe = [e]) => {
    const vorher = [];
    for (const x of gruppe) {
      const v = hole('voelker', x.volkId);
      if (!v || !x.verdachtDatum) continue;
      vorher.push({ ...v });
      await speichere('voelker', { ...v, faulbrutGemeldet: x.verdachtDatum });
    }
    if (!vorher.length) return;
    vibrieren('doppelt');
    toast(trf`Faulbrut-Meldung vermerkt: ${vorher.map((v) => trf`Volk ${v.nummer}`).map((x) => tr(x)).join(', ')}`, { aktion: 'Rückgängig', dauer: 8000, nurHier: true,
      beiAktion: async () => { for (const v of vorher) await speichere('voelker', v); neuZeichnen(); } });
    neuZeichnen();
  },
};
function empfehlungAktionen(gruppe) {
  const e = gruppe[0];
  const ids = gruppe.map((x) => x.volkId);
  const liste = [];
  const typ = aktionZu(e);
  if (typ && TYPEN[typ]) liste.push({ text: AKTION_TEXT[typ], icon: icon(TYPEN[typ].icon, 20), onclick: () => erfassenFuer(typ, ids) });
  const koenigin = volkAktion('koenigin');
  if (e.id === 'koenigin-alt' && ids.length === 1 && koenigin && hole('voelker', ids[0])) {
    liste.push({ text: koenigin.titel, icon: aktionSymbol(koenigin.icon), onclick: () => koenigin.ausfuehren(hole('voelker', ids[0])) });
  }
  for (const a of e.aktionen || []) {
    if (a && a.text && (a.href || a.route)) liste.push({ text: a.text, icon: a.icon ? icon(a.icon, 20) : null, href: a.href || null, onclick: a.route ? () => gehe(a.route) : null });
    // Nur vermerken (z. B. „Als gemeldet vermerken“): ohne Weiter-Pfeil, es wird nicht navigiert
    else if (a && a.text && EMP_AKTIONEN[a.aktion]) liste.push({ text: a.text, icon: a.icon ? icon(a.icon, 20) : null, ohnePfeil: true, onclick: (ev) => mitFokusDanach(ev.currentTarget, () => EMP_AKTIONEN[a.aktion](e, gruppe)) });
  }
  return liste;
}

// Ein Volk → direkt ins Formular; mehrere: Mehrfach-Formulare vorbelegt, sonst erst das Volk wählen
async function erfassenFuer(typ, ids) {
  if (ids.length === 1) { gehe(`/erfassen/${typ}/${ids[0]}`); return; }
  if (TYPEN[typ].mehrere) {
    zustand.vorbelegung = { typ, volkIds: ids };
    gehe(`/erfassen/${typ}`);
    return;
  }
  const voelker = ids.map((id) => hole('voelker', id)).filter(Boolean).sort(nachNummer);
  const id = await dialog({
    titel: trf`${TYPEN[typ].titel} – welches Volk?`,
    knoepfe: [...voelker.map((v) => ({ text: volkBezeichnung(v), wert: v.id })), { text: 'Abbrechen', wert: null }],
  });
  if (id) gehe(`/erfassen/${typ}/${id}`);
}

// Knopfreihe einer Empfehlung: Hauptaktion, darunter „Später“ (nicht bei Alarmen) und „Als Aufgabe merken“
// (nicht bei emp.merken === false).
// Die Namen nennen die Empfehlung, damit Screenreader die Knöpfe mehrerer Karten unterscheiden.
function todoKnoepfe(gruppe) {
  const e = gruppe[0];
  const bezug = gruppe.length > 1 ? trf`${e.titel} · ${gruppe.length} Völker` : e.volkId ? trf`${e.titel} · ${volkName(e.volkId)}` : e.titel;
  const aktionen = empfehlungAktionen(gruppe).map((a) => (a.href
    ? h('a.todo-aktion', { href: a.href, 'aria-label': trf`${a.text}: ${bezug}` }, a.icon, h('span', a.text))
    : h('button.todo-aktion', { type: 'button', 'aria-label': trf`${a.text}: ${bezug}`, onclick: a.onclick }, a.icon, h('span', a.text), a.ohnePfeil ? null : icon('weiter', 18))));
  // Dringende Alarme bleiben trotz Aufgabe stehen: dann statt „Als Aufgabe merken“ der Verweis auf die Aufgabe
  const gemerkt = gemerkteAufgabe(gruppe);
  return h('div.todo-knoepfe.nicht-drucken', aktionen,
    e.stufe !== 'dringend' ? h('button.btn.todo-neben', { type: 'button', 'data-aktion': 'spaeter', 'aria-label': trf`Später: ${bezug}`, onclick: (ev) => mitFokusDanach(ev.currentTarget, () => empfehlungSpaeter(gruppe)) }, icon('kalender', 18), h('span', 'Später')) : null,
    e.merken === false ? null : gemerkt
      ? h('button.btn.todo-neben', { type: 'button', 'data-aktion': 'aufgabe-gemerkt', 'aria-label': trf`Als Aufgabe gemerkt, Aufgabe öffnen: ${bezug}`, onclick: () => aufgabeBearbeiten(gemerkt) }, icon('haken', 18), h('span.todo-neben-lang', 'Als Aufgabe gemerkt'), h('span.todo-neben-kurz', 'Gemerkt'))
      : h('button.btn.todo-neben', { type: 'button', 'data-aktion': 'aufgabe', 'aria-label': trf`Als Aufgabe merken: ${bezug}`, onclick: (ev) => mitFokusDanach(ev.currentTarget, () => empfehlungAlsAufgabe(gruppe, volkName)) }, icon('aufgaben', 18), h('span.todo-neben-lang', 'Als Aufgabe merken'), h('span.todo-neben-kurz', 'Merken')),
    e.id === 'faulbrut' ? vetGeaendertHinweis() : null);
}

// Nach dem Neuzeichnen landet der Fokus auf der Karte, die nachgerückt ist (sonst auf der Überschrift), nicht auf body
async function mitFokusDanach(knopf, aktion) {
  const KARTE = '.todo, .fokus-mit-knoepfen';
  const karten = [...document.querySelectorAll(`#inhalt :is(${KARTE})`)];
  const i = Math.max(0, karten.indexOf(knopf.closest(KARTE)));
  await aktion();
  const neu = document.querySelectorAll(`#inhalt :is(${KARTE})`);
  const karte = neu[Math.min(i, neu.length - 1)];
  fokusSetzen((karte && (karte.querySelector('.todo-aktion') || karte.querySelector('[data-aktion]') || karte.querySelector('button, a[href]'))) || document.querySelector('#inhalt h1, #inhalt h2'));
}

// Fokus nach dem Neuzeichnen gezielt setzen (der auslösende Knopf ist dann ersetzt, sonst landet er auf body)
function fokusSetzen(...ziele) {
  const ziel = ziele.find((z) => z && z.isConnected) || document.querySelector('#inhalt h1, #inhalt h2');
  if (!ziel) return;
  if (!ziel.matches('button, a[href], input, select, textarea')) ziel.setAttribute('tabindex', '-1');
  ziel.focus();
}

// modus 'heute': Beutenkachel und Titel öffnen die Stockkarte; 'volk': auf der Stockkarte, ohne Kachel
function todoKarte(emp, modus = 'heute') {
  // Empfehlung ohne Volk (z. B. Meldung an die Tierseuchenkasse) wie auf der Stockkarte
  if (modus === 'volk' || !emp.volkId) {
    return h('div.todo', { 'data-stufe': emp.stufe },
      icon(emp.stufe === 'hinweis' ? 'info' : 'warnung', 22),
      h('span.todo-titel', festText(emp.titel)),
      h('span.todo-text', festText(emp.text)),
      todoKnoepfe([emp]));
  }
  const v = hole('voelker', emp.volkId);
  const stockkarte = () => gehe(`/volk/${emp.volkId}`);
  // Alarm wie auf „Heute“: Beute mit Warn-Badge, Titel nennt zuerst das Volk, darunter eine Zeile Handlung
  const dringend = emp.stufe === 'dringend';
  return h('div.todo', { 'data-stufe': emp.stufe },
    h('button.beute-knopf', { type: 'button', 'aria-label': trf`Stockkarte ${volkName(emp.volkId)}`, onclick: stockkarte }, dringend ? beutenAlarm([emp], 'klein') : beuteKachel(v, 'klein')),
    h('button.todo-titel.todo-titel-knopf', { type: 'button', onclick: stockkarte }, festText(dringend ? trf`${volkName(emp.volkId)} – ${kurzTitel(emp)}` : emp.titel)),
    h('span.todo-text', festText(dringend ? kurzAktion(emp) : trf`${volkName(emp.volkId)} · ${emp.text}`)),
    todoKnoepfe([emp]));
}

// Gleiche Hinweise für mehrere Völker zu einer Karte zusammenfassen
function empfehlungenGruppiert(liste) {
  const gruppen = new Map();
  for (const e of liste) {
    const k = `${e.id}|${e.titel}`;
    if (!gruppen.has(k)) gruppen.set(k, []);
    gruppen.get(k).push(e);
  }
  return [...gruppen.values()].map((g) => {
    if (g.length === 1) return todoKarte(g[0]);
    const gleicherText = g.every((e) => e.text === g[0].text);
    return h('div.todo', { 'data-stufe': g[0].stufe },
      h('span.todo-voelker', g.map((e) => h('button', { type: 'button', class: 'beute-knopf', 'aria-label': volkName(e.volkId), onclick: () => gehe(`/volk/${e.volkId}`) }, beuteKachel(hole('voelker', e.volkId), 'klein')))),
      h('span.todo-titel', festText(trf`${g[0].titel} · ${g.length} Völker`)),
      h('span.todo-text', festText(gleicherText ? g[0].text : 'Tippe auf ein Volk, um die Stockkarte zu öffnen.')),
      todoKnoepfe(g));
  });
}

function offeneAufgaben() {
  return alle('aufgaben').filter((a) => !a.erledigt).sort((a, b) => (a.faellig || '9999') < (b.faellig || '9999') ? -1 : 1);
}

function vorschauBand() {
  if (window.IMKER_VORSCHAU) {
    return h('div.vorschau-band', icon('info', 20), h('span.wachsen', 'Vorschau mit Beispieldaten. Was du hier einträgst, bleibt nur in diesem Browser. Für den echten Einsatz die App vom eigenen Server öffnen.'));
  }
  if (!beispieldatenVorhanden()) return null;
  return h('div.vorschau-band', icon('info', 20), h('span.wachsen', 'Du siehst Beispieldaten. Unter Mehr → Daten kannst du sie entfernen.'));
}

// ---------------------------------------------------------------------------
// Heute
// ---------------------------------------------------------------------------

function ansichtHeute() {
  const t = heute();
  const d = new Date();
  const voelker = aktiveVoelker();
  const monat = BIENENJAHR[d.getMonth()];
  const phase = varroaPhase(t);

  if (!voelker.length && !alle('voelker').length) {
    return { titel: 'Heute', willkommen: true, inhalt: willkommen() };
  }

  // Kopf: Datum einzeilig, darunter die Phase des Bienenjahres – knapp, damit Alarme über den Falz passen
  const datum = trd`${d.toLocaleDateString(ORT, { weekday: 'long' })}, ${d.getDate()}. ${MONATE[d.getMonth()]}`;
  const held = (fokus) => h('section.held',
    h('div.held-flaeche',
      h('h1.held-datum', datum),
      h('p.held-phase', h('span.held-phase-punkt'), h('span', monat.phase),
        monat.phase.includes(phase.name) ? null : h('span.held-phase-leise', trf`Varroa: ${phase.name}`))),
    fokus.el);

  // Zurückgestellte Empfehlungen („Später“, „Als Aufgabe merken“) erscheinen hier nicht
  const emp = sichtbareEmpfehlungen(alleEmpfehlungen(voelker, alle('eintraege'), t, betrieb(), alle('voelker')), t);
  const auf = offeneAufgaben().filter((a) => a.faellig && tageZwischen(t, a.faellig) <= 3 && !istChargeAufgabe(a));
  // Fehlende Chargen stehen als Frage-Karten oben, solange sie offen sind
  const chargeFragen = offeneAufgaben().filter(istChargeAufgabe).map(chargeFrageKarte).filter(Boolean);
  // Das Dringendste steht oben in der Fokus-Karte, weitere Alarme direkt darunter; unten wird nichts wiederholt
  const fokus = heuteFokus(emp, auf, t);
  const schluessel = (e) => `${e.id}|${e.titel}`;
  const aufRest = auf.filter((a) => a.id !== fokus.aufgabeId);
  const empRest = emp.filter((e) => schluessel(e) !== fokus.gruppe && !fokus.alarme.includes(schluessel(e)));
  // Nach Schwere: Warnungen, dann Aufgaben, dann Hinweise
  const empWarn = empRest.filter((e) => e.stufe !== 'hinweis');
  const empHinweis = empRest.filter((e) => e.stufe === 'hinweis');
  const kartenWarn = empfehlungenGruppiert(empWarn);
  const kartenHinweis = empfehlungenGruppiert(empHinweis);
  // Die Zahl nennt, was sichtbar ist: Aufgaben plus Karten (gleiche Empfehlungen sind zusammengefasst)
  const anzahlRest = aufRest.length + kartenWarn.length + kartenHinweis.length;
  const zuTun = h('div.stapel',
    kartenWarn,
    aufRest.length ? h('div.liste-gruppiert', aufRest.map(aufgabeZeile)) : null,
    kartenHinweis);

  const raster = h('div.volk-raster', voelker.map((v) => {
    const ev = eintraegeVon(alle('eintraege'), v.id);
    const vd = letzter(ev.filter((e) => e.methode !== 'nachbehandlung'), 'varroa');
    const b = vd && tageZwischen(vd.datum, t) <= 30 ? varroaBewertung(vd) : null;
    const ds = letzter(ev, 'durchsicht');
    const sig = volkSignal(empfehlungenFuerVolk(v, ev, t, betrieb()), b);
    return h('button.volk-kachel', { type: 'button', 'data-stufe': sig ? sig.stufe : null, onclick: () => gehe(`/volk/${v.id}`) },
      h('span.volk-kachel-kopf',
        beuteKachel(v, 'mittel'),
        h('span.volk-name', v.name || trf`Volk ${v.nummer}`)),
      h('span.volk-kachel-info',
        h('span.volk-kachel-label', 'Durchsicht'),
        h('span.volk-kachel-wert', ds ? relativesDatum(ds.datum, t) : 'noch keine')),
      sig ? h('span', { class: `volk-signal volk-signal-${sig.stufe}` },
        sig.stufe === 'rot' ? icon('warnung', 16) : h('span', { class: `punkt punkt-${sig.stufe}` }), h('span', sig.text)) : null);
  }));

  const sicherung = sicherungsHinweis();

  return {
    titel: 'Heute',
    inhalt: h('div',
      // Nur Chargen offen: statt „Alles im grünen Bereich“ gleich die Frage
      held(fokus.ruhig && chargeFragen.length ? { el: null } : fokus),
      chargeFragen.length ? h('div.stapel.charge-fragen', chargeFragen) : null,
      vorschauBand(),
      sicherung,
      fokus.ruhig ? null : abschnitt(anzahlRest ? trf`Außerdem zu tun · ${anzahlRest}` : 'Außerdem zu tun',
        anzahlRest ? zuTun : h('p.leise.ohne-rand', 'Sonst steht gerade nichts an.'),
        h('button.abschnitt-link', { type: 'button', onclick: () => gehe('/aufgaben'), 'aria-label': 'Alle Aufgaben' }, h('span', 'Alle', h('span.breit-nur', '\u00a0Aufgaben')))),
      wetterHeute(voelker),
      abschnitt('Deine Völker', raster, h('span.abschnitt-links',
        voelker.length ? h('button.abschnitt-link.qr-link', { type: 'button', onclick: () => scannerOeffnen(), 'aria-label': 'QR-Aufkleber scannen' }, icon('qr', 20), h('span', 'QR')) : null,
        rundgangMoeglich() ? h('button.abschnitt-link', { type: 'button', onclick: () => rundgangWaehlen() }, 'Rundgang') : null,
        h('button.abschnitt-link', { type: 'button', onclick: () => gehe('/voelker') }, 'Liste'))),
      abschnitt(trf`Im ${monat ? MONATE[monat.monat - 1] : ''}`, h('button.karte.karte-klickbar.monat-karte', { type: 'button', onclick: () => gehe(`/bienenjahr/${d.getMonth() + 1}`) },
        h('p.monat-kern', monat.kern),
        h('ul.liste-punkte', monat.arbeiten.slice(0, 3).map((a) => h('li', a))),
        h('span.text-link', 'Ganzen Monat ansehen', icon('weiter', 18))))),
  };
}

// Wetter am Hauptstand (dem Stand mit den meisten aktiven Völkern), nur wenn „Wetter abrufen“ an ist
function wetterHeute(voelker) {
  if (!wetterAn()) return null;
  const zahl = (s) => voelker.filter((v) => v.standId === s.id).length;
  const stand = alle('staende').filter(zahl).sort((a, b) => zahl(b) - zahl(a) || a.name.localeCompare(b.name, 'de'))[0];
  if (!stand) return null;
  return abschnitt(trf`Wetter · ${stand.name}`, wetterBand(stand, { positionSpeichern: () => positionSpeichern(stand) }),
    h('button.abschnitt-link', { type: 'button', onclick: () => gehe('/staende') }, 'Stände'));
}

async function positionSpeichern(stand) {
  if (await standDialog(stand)) { toast('Stand gespeichert'); vibrieren('doppelt'); neuZeichnen(); }
}

function empGruppenZahl(liste) {
  return new Set(liste.map((e) => `${e.id}|${e.titel}`)).size;
}

// Das Dringendste auf einen Blick: dringende Empfehlung > überfällige Aufgabe > Warnung > nächste Aufgabe > Hinweis.
// Weitere dringende Punkte erscheinen als kompakte rote Zeilen direkt unter der Fokus-Karte.
function heuteFokus(emp, auf, t) {
  const rang = { dringend: 0, warnung: 1, hinweis: 2 };
  const gruppen = new Map();
  for (const e of emp) {
    const k = `${e.id}|${e.titel}`;
    if (!gruppen.has(k)) gruppen.set(k, []);
    gruppen.get(k).push(e);
  }
  const liste = [...gruppen.entries()].sort((a, b) => (rang[a[1][0].stufe] ?? 3) - (rang[b[1][0].stufe] ?? 3));
  const [schluessel, g] = liste[0] || [null, null];
  const ueber = auf.filter((a) => a.faellig && a.faellig < t);
  const gruppenText = (gr) => (gr.length > 1 ? gr.map((e) => trf`Volk ${(hole('voelker', e.volkId) || {}).nummer || '?'}`).map((x) => tr(x)).join(', ') : volkName(gr[0].volkId));
  // Empfehlung ohne Volk (z. B. Meldung an die Tierseuchenkasse): Symbol statt Beute, Text statt Volkname
  const ohneVolk = (gr) => gr.length === 1 && !gr[0].volkId;
  const zeileTitel = (gr) => (gr.length > 1 ? trf`${kurzTitel(gr[0])} · ${gr.length} Völker` : ohneVolk(gr) ? kurzTitel(gr[0]) : trf`${volkName(gr[0].volkId)} – ${kurzTitel(gr[0])}`);
  const zeileLead = (gr, groesse, alarm) => (ohneVolk(gr) ? h('span.fokus-icon', icon(gr[0].stufe === 'hinweis' ? 'info' : 'warnung', 24)) : beutenAlarm(gr, groesse, alarm));
  const zeileZiel = (gr) => (gr.length > 1 || ohneVolk(gr) ? '/aufgaben' : `/volk/${gr[0].volkId}`);
  const ausGruppe = () => {
    const dringend = g[0].stufe === 'dringend';
    const ziel = zeileZiel(g);
    // Titel nennt zuerst das Volk, darunter eine Zeile Handlung – die Erklärung steht auf der Stockkarte
    return {
      gruppe: schluessel,
      stufe: g[0].stufe,
      label: dringend ? 'Jetzt wichtig' : 'Als Nächstes',
      titel: zeileTitel(g),
      text: g.length > 1 ? trf`${gruppenText(g)} · ${kurzAktion(g[0])}` : kurzAktion(g[0]),
      lead: zeileLead(g, 'mittel', dringend),
      onclick: () => gehe(ziel),
      // Wie die Zu-tun-Karten: direkt erfassen, „Später“, „Als Aufgabe merken“
      knoepfe: todoKnoepfe(g),
    };
  };
  const ausAufgabe = (a) => {
    const ueberfaellig = a.faellig && a.faellig < t;
    return {
      aufgabeId: a.id,
      stufe: ueberfaellig ? 'warnung' : 'hinweis',
      label: ueberfaellig ? 'Überfällig' : 'Als Nächstes',
      titel: a.titel,
      text: trf`Aufgabe · fällig ${relativesDatum(a.faellig, t)}${a.volkId && hole('voelker', a.volkId) ? trf` · ${volkName(a.volkId)}` : ''}`,
      lead: h('span.fokus-icon', icon(WIEGEN_AUFGABE.test(a.titel || '') ? 'gewicht' : 'aufgaben', 24)),
      onclick: () => aufgabeOeffnen(a),
      knoepfe: aufgabeAktion(a) ? h('div.todo-knoepfe.nicht-drucken', aufgabeAktion(a, { gross: true })) : null,
    };
  };
  let f = null;
  if (g && g[0].stufe === 'dringend') f = ausGruppe();
  else if (ueber.length) f = ausAufgabe(ueber[0]);
  else if (g && g[0].stufe === 'warnung') f = ausGruppe();
  else if (auf.length) f = ausAufgabe(auf[0]);
  else if (g) f = ausGruppe();
  if (!f) {
    return {
      ruhig: true,
      alarme: [],
      el: h('div.fokus.fokus-ruhig',
        h('span.fokus-label', 'Heute'),
        h('span.fokus-zeile', h('span.fokus-icon', icon('haken', 24)),
          h('span.fokus-text', h('strong', 'Alles im grünen Bereich'), h('span.fokus-unter', 'Keine fälligen Aufgaben und keine Warnungen.')))),
    };
  }
  const weitere = liste.filter(([k, gr]) => gr[0].stufe === 'dringend' && k !== f.gruppe);
  const koerper = [h('span.fokus-label', f.label),
    h('span.fokus-zeile', f.lead,
      h('span.fokus-text', h('strong', festText(f.titel)), f.text ? h('span.fokus-unter', festText(f.text)) : null),
      icon('weiter', 22))];
  // Mit Knöpfen ist die Karte kein einzelner Knopf mehr: der Körper bleibt der Sprung, die Knöpfe stehen darunter
  const karte = f.knoepfe
    ? h('div.fokus.fokus-mit-knoepfen', { 'data-stufe': f.stufe }, h('button.fokus-koerper', { type: 'button', onclick: f.onclick }, koerper), f.knoepfe)
    : h('button.fokus', { type: 'button', 'data-stufe': f.stufe, onclick: f.onclick }, koerper);
  const alarme = weitere.length ? h('div.alarm-liste',
    h('p.alarm-kopf', weitere.length === 1 ? '+1 weiterer Alarm' : trf`+${weitere.length} weitere Alarme`),
    weitere.map(([, gr]) => h('button.alarm-zeile', { type: 'button', onclick: () => gehe(zeileZiel(gr)) },
      ohneVolk(gr) ? icon('warnung', 22) : beutenAlarm(gr, 'klein'),
      h('span.alarm-text', h('strong', festText(zeileTitel(gr))),
        h('span', festText(gr.length > 1 ? trf`${gruppenText(gr)} · ${kurzAktion(gr[0])}` : kurzAktion(gr[0])))),
      icon('weiter', 20)))) : null;
  return {
    gruppe: f.gruppe || null,
    aufgabeId: f.aufgabeId || null,
    alarme: weitere.map(([k]) => k),
    el: h('div.fokus-bereich', karte, alarme),
  };
}

let speicherInfo = null;

function istIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// Android-Hinweise (Chrome, Samsung Internet) nur auf Android, nicht am PC
function istAndroid() {
  return /Android/i.test(navigator.userAgent);
}

// App installieren: Chrome (Android, PC) bietet „beforeinstallprompt“ an, die App zeigt dafür einen eigenen Eintrag.
// Samsung Internet und Safari kennen das Ereignis nicht – dort steht unter Einstellungen, wie es geht.
let installAngebot = null;
let installiert = false;

function istStandalone() {
  return androidApp() || (speicherInfo && speicherInfo.standalone) || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

// Platz für Install-Knopf/-Hinweis, der ohne Neuzeichnen ausgetauscht wird – ungespeicherte Eingaben bleiben
function installPlatz(bauen, titel = null) {
  const platz = h('div.install-platz', { style: { display: 'contents' } });
  platz.installBauen = bauen;
  // Mit Titel als eigener Abschnitt, der leer ganz verschwindet
  platz.installAussen = titel ? abschnitt(titel, platz) : platz;
  installPlatzFuellen(platz);
  return platz.installAussen;
}

function installPlatzFuellen(platz) {
  const inhalt = platz.installBauen();
  platz.replaceChildren(...(inhalt ? [inhalt] : []));
  platz.installAussen.hidden = !inhalt;
}

function installAnsichtAuffrischen() {
  for (const platz of document.querySelectorAll('.install-platz')) installPlatzFuellen(platz);
}

function installierenVorbereiten() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installAngebot = e;
    installAnsichtAuffrischen();
  });
  window.addEventListener('appinstalled', () => {
    installAngebot = null;
    installiert = true;
    toast('App installiert');
    installAnsichtAuffrischen();
  });
}

async function appInstallieren() {
  const angebot = installAngebot;
  // prompt() geht je Ereignis nur einmal; lehnt man ab, bietet Chrome es später neu an
  installAngebot = null;
  // Knopf sofort gegen den Menü-Hinweis tauschen – ein zweiter Tipp liefe sonst ins Leere
  installAnsichtAuffrischen();
  if (!angebot) return;
  try {
    await angebot.prompt();
    await angebot.userChoice;
  } catch { /* abgelehnt oder nicht mehr möglich */ }
}

function installPunkt() {
  if (!installAngebot || istStandalone()) return null;
  return menuePunkt('download', 'App installieren', 'Auf den Startbildschirm, startet ohne Browserleiste', appInstallieren);
}

// Bildschirmtastatur (Android): Das Feld mit dem Fokus darf nicht unter der Tastatur oder den festen Leisten
// (Speichern, Tab-Leiste) verschwinden. Samsung Internet verkleinert die Seite, Chrome nur den sichtbaren Bereich.
function tastaturFreihalten() {
  const vv = window.visualViewport;
  let feld = null;
  // Nur kurz nach dem Antippen nachführen (Tastatur fährt aus) – danach scrollt der Nutzer selbst
  let bis = 0;
  let hoehe = 0;
  const sichtHoehe = () => (vv ? vv.height : window.innerHeight);
  const pruefen = () => {
    if (!feld || Date.now() > bis || document.activeElement !== feld || !feld.isConnected) return;
    const sichtOben = vv ? vv.offsetTop : 0;
    const sichtUnten = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const kopfEl = document.querySelector('.kopf');
    const oben = Math.max(sichtOben, kopfEl ? kopfEl.getBoundingClientRect().bottom : 0) + 8;
    let unten = sichtUnten;
    for (const el of document.querySelectorAll('.tabs, #leiste > *')) {
      const r = el.getBoundingClientRect();
      if (r.height && r.top < sichtUnten && r.bottom > sichtOben) unten = Math.min(unten, r.top);
    }
    unten -= 8;
    const r = feld.getBoundingClientRect();
    let d = 0;
    if (r.bottom > unten) d = r.bottom - unten;
    if (r.top - d < oben) d = r.top - oben;
    if (Math.abs(d) >= 1) window.scrollBy({ top: d, behavior: 'auto' });
  };
  const beiGroesse = () => {
    const neu = sichtHoehe();
    // Nur wenn der sichtbare Bereich kleiner wird (Tastatur geht auf), nicht beim Schließen oder Ausblenden der Browserleiste
    if (neu < hoehe - 1) pruefen();
    hoehe = neu;
  };
  const merken = (e) => {
    const el = e.target;
    feld = el instanceof HTMLElement && el.closest('#inhalt') && el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]), textarea, select') ? el : null;
    if (!feld) return;
    bis = Date.now() + 1500;
    hoehe = sichtHoehe();
    // Die Tastatur fährt erst nach dem Fokus aus
    setTimeout(pruefen, 350);
  };
  document.addEventListener('focusin', merken);
  // Erneutes Antippen eines schon fokussierten Felds öffnet die Tastatur wieder (Android: Zurück-Geste schließt sie)
  document.addEventListener('click', (e) => { if (e.target === document.activeElement) merken(e); });
  const selbstGescrollt = () => { bis = 0; };
  document.addEventListener('touchmove', selbstGescrollt, { passive: true });
  document.addEventListener('wheel', selbstGescrollt, { passive: true });
  if (vv) vv.addEventListener('resize', beiGroesse);
  window.addEventListener('resize', beiGroesse);
}

// Hinweise auf Heute: Nummer des Veterinäramts von außen geändert, Abgleich klappt nicht, Safari-Tab ohne dauerhaften
// Speicher, Sicherung fällig
function sicherungsHinweis() {
  const s = syncEinstellungen();
  const hinweise = [];
  const vet = vetAenderung();
  if (vet) {
    hinweise.push(h('div.hinweis.hinweis-achtung', { style: { marginTop: '16px' } }, icon('warnung', 20),
      h('div.wachsen.stapel',
        h('p', h('strong', trf`Neue Nummer fürs Veterinäramt: ${vet.anzeige || vet.nummer}. `), trf`Am ${formatDatum(vet.am)} über Abgleich oder Sicherung geändert, vorher ${vet.alt}. Bitte prüfen.`),
        h('div.knopfreihe', knopf('Nummer prüfen', () => gehe('/einstellungen'), { icon: 'stift' })))));
  }
  // Von der KI selbst berichtigt (seit 1.10.0): einmal zeigen, bis „Nachbearbeiten“ geöffnet wurde
  const berichtigt = selbstUngesehen().length;
  if (berichtigt) {
    hinweise.push(h('div.hinweis', { style: { marginTop: '16px' } }, icon('haken', 20),
      h('div.wachsen.stapel',
        h('p', h('strong', trf`${berichtigt === 1 ? 'Ein Diktat' : trf`${berichtigt} Diktate`} hat die KI berichtigt. `), 'Vorher und nachher ansehen – und bei Bedarf zurücknehmen.'),
        h('div.knopfreihe', knopf('Ansehen', () => gehe('/nachbearbeiten'), { icon: 'weiter' })))));
  }
  // Diktate, die der Server gedeutet hat: zu Hause nachbearbeiten
  const nachbearbeiten = diktateZuPruefen().length;
  if (nachbearbeiten) {
    hinweise.push(h('div.hinweis', { style: { marginTop: '16px' } }, icon('mikro', 20),
      h('div.wachsen.stapel',
        h('p', h('strong', trf`${nachbearbeiten === 1 ? 'Ein Diktat' : trf`${nachbearbeiten} Diktate`} nachbearbeiten. `), 'Die KI hat deine Sprachnachrichten gedeutet – Vorschläge und Rückfragen prüfen.'),
        h('div.knopfreihe', knopf('Nachbearbeiten', () => gehe('/nachbearbeiten'), { icon: 'weiter' })))));
  }
  if (s.url && s.token && s.fehlerSeit && Date.now() - new Date(s.fehlerSeit).getTime() > 24 * 3600 * 1000) {
    const seit = new Date(s.fehlerSeit).toLocaleString(ORT, { dateStyle: 'short', timeStyle: 'short' });
    hinweise.push(h('div.hinweis.hinweis-achtung', { style: { marginTop: '16px' } }, icon('warnung', 20),
      h('div.wachsen.stapel',
        h('p', h('strong', trf`Abgleich mit dem Server klappt seit ${seit} nicht. `), s.fehler || 'Änderungen liegen nur auf diesem Gerät.'),
        h('div.knopfreihe', knopf('Server-Verbindung prüfen', () => gehe('/daten'), { icon: 'sync' })))));
  }
  if (speicherInfo && !window.IMKER_VORSCHAU && istIOS() && !speicherInfo.standalone && !speicherInfo.persistiert) {
    hinweise.push(h('div.hinweis.hinweis-achtung', { style: { marginTop: '16px' } }, icon('warnung', 20),
      h('p.wachsen', h('strong', 'Zum Home-Bildschirm hinzufügen, '), 'sonst löscht Safari die Daten nach 7 Tagen ohne Nutzung. Teilen-Symbol → „Zum Home-Bildschirm“.')));
  }
  const eigene = alle('voelker').filter((v) => !v.beispiel);
  if (!s.url && !beispieldatenVorhanden() && eigene.length) {
    const g = geraet();
    const tage = g.letzteSicherung
      ? tageZwischen(g.letzteSicherung, heute())
      : (Date.now() - Math.min(...eigene.map((v) => v.erstellt || Date.now()))) / 864e5;
    if (tage >= 7) {
      hinweise.push(h('div.hinweis.hinweis-achtung', { style: { marginTop: '16px' } }, icon('download', 20),
        h('div.wachsen.stapel',
          h('p', h('strong', 'Sicherung empfohlen. '), 'Deine Daten liegen nur auf diesem Gerät. Lade eine Sicherung herunter oder richte den Server ein.'),
          h('div.knopfreihe.knopfreihe-voll', knopf('Sicherung laden', sicherungLaden, { icon: 'download' }), knopf('Server einrichten', () => gehe('/daten'), { icon: 'weiter' })))));
    }
  }
  return hinweise.length ? hinweise : null;
}

// Erster Eindruck ohne Daten: große Marke, ein Satz, drei Stichpunkte, zwei klare Wege
function willkommen() {
  return h('div',
    h('section.held.held-willkommen',
      h('div.held-flaeche',
        h('span.marke-plakette.marke-plakette-gross', h('img', { src: 'icons/biene.svg', alt: '', width: 60, height: 60 })),
        h('h1.willkommen-titel', h('span.willkommen-zeile', 'Willkommen'), ' ', h('span.willkommen-zeile', 'bei ', h('span.marke-name', 'HiveWhisper'))),
        h('p.willkommen-unter', h('span.willkommen-zeile', 'Deine digitale Stockkarte'))),
      h('div.fokus.willkommen-karte',
        h('p.willkommen-text', 'Lege deine Völker an und halte jede Durchsicht fest – per Fingertipp oder per Sprache.'),
        h('ul.willkommen-punkte',
          [['durchsicht', 'Durchsicht'], ['varroa', 'Varroa'], ['mikro', 'Sprache']].map(([ic, t]) => h('li', h('span.willkommen-icon', icon(ic, 22)), h('span', t)))),
        h('div.stapel',
          knopf('Erstes Volk anlegen', () => gehe('/volk-neu'), { art: 'btn-primaer btn-voll', icon: 'plus' }),
          knopf('Beispieldaten ansehen', async () => { await beispieldatenLaden(heute()); toast('Beispieldaten geladen'); neuZeichnen(); }, { art: 'btn-voll', icon: 'voelker' })))),
    abschnitt('Schon Daten vorhanden?', h('div.menue',
      menuePunkt('upload', 'Sicherung einspielen', 'Daten von einem anderen Gerät übernehmen', sicherungEinspielenDialog),
      menuePunkt('wolke', 'Mit dem Server verbinden', 'Daten zwischen Handy und PC abgleichen', () => gehe('/daten')),
      menuePunkt('mikro', 'Sprachbefehle', 'So bedienst du die App mit der Stimme', () => gehe('/sprache')))),
    installPlatz(() => (installPunkt() ? h('div.menue', installPunkt()) : null), 'Als App nutzen'));
}

// ---------------------------------------------------------------------------
// Völker
// ---------------------------------------------------------------------------

function volkKarte(v, t) {
  const ev = eintraegeVon(alle('eintraege'), v.id);
  const ds = letzter(ev, 'durchsicht');
  const vd = letzter(ev.filter((e) => e.methode !== 'nachbehandlung'), 'varroa');
  const b = vd ? varroaBewertung(vd) : null;
  // Pillen nach Schwere: Alarm (rot, mit Symbol) vor Warnung vor „alles gut“
  const pillen = [];
  const rang = { rot: 0, gelb: 1, gruen: 3 };
  if (v.status && v.status !== 'aktiv') {
    pillen.push([5, h('span.pille', VOLK_STATUS[v.status])]);
    // Ein gemeldeter oder ausgeräumter Verdacht ist erledigt; sonst bleibt der Alarm auch nach dem Abgang
    if (faulbrutMeldungOffen(v, ev, t)) pillen.push([0, alarmPille('Faulbrut-Verdacht')]);
  } else {
    if (ds && ['bestiftet', 'offen', 'verdeckelt'].includes(ds.weiselzellen) && tageZwischen(ds.datum, t) <= 10) pillen.push([0, alarmPille('Schwarmzellen')]);
    if (ds && ds.weiselrichtig === false) pillen.push([0, alarmPille('weisellos')]);
    if (faulbrutVerdacht(ev, t)) pillen.push([0, alarmPille('Faulbrut-Verdacht')]);
    // Rot/Gelb bleibt stehen, bis behandelt oder neu gemessen (wie in den Empfehlungen), Grün 30 Tage
    const offenerBefund = offenerVarroaBefund(ev, t);
    if (offenerBefund) pillen.push([rang[offenerBefund.bewertung.stufe], ampelPille(offenerBefund.bewertung)]);
    else if (b && b.stufe === 'gruen' && tageZwischen(vd.datum, t) <= 30) pillen.push([rang.gruen, ampelPille(b)]);
    if (ds && ds.futter === 'knapp' && tageZwischen(ds.datum, t) <= 14) pillen.push([1, h('span.pille.pille-achtung', 'Futter knapp')]);
    if (honigraumAktiv(ev)) pillen.push([4, h('span.pille.pille-honig', 'Honigraum')]);
  }
  pillen.sort((x, y) => x[0] - y[0]);
  const stufe = pillen.length && pillen[0][0] === 0 ? 'rot' : pillen.length && pillen[0][0] === 1 ? 'gelb' : null;
  return h('button.volk-karte', { type: 'button', 'data-stufe': stufe, onclick: () => gehe(`/volk/${v.id}`) },
    beuteKachel(v),
    h('span.wachsen',
      h('span.volk-name', festText(volkBezeichnung(v))),
      h('span.volk-meta.teile', koeniginInfo(v, { kurz: true }), v.beute ? h('span', v.beute) : null, h('span', festText(ds ? trf`Durchsicht ${relativesDatum(ds.datum, t)}` : 'keine Durchsicht'))),
      pillen.length ? h('span.volk-pillen', pillen.map(([, el]) => el)) : null),
    icon('weiter', 20));
}

let nurHandlung = false;
// Ein fehlerhafter Datensatz (z. B. per Sync oder Import) soll nicht die ganze Liste blockieren
function volkKarteSicher(v, t) {
  try {
    return volkKarte(v, t);
  } catch (err) {
    console.warn('Volk-Karte nicht darstellbar', v && v.id, err);
    return h('button.volk-karte', { type: 'button', onclick: () => gehe(`/volk/${v.id}/bearbeiten`) },
      h('span.wachsen', h('span.volk-name', trf`Volk ${v.nummer || '?'} – Daten fehlerhaft, tippen zum Bearbeiten`)),
      icon('weiter', 20));
  }
}

function ansichtVoelker() {
  const t = heute();
  const g = geraet();
  const alleV = alle('voelker').sort(nachNummer);
  // Abgegangene Völker mit offenem Faulbrut-Verdacht bleiben auch ohne „inaktive zeigen“ in der Liste
  const sichtbar = alleV.filter((v) => g.inaktiveZeigen || !v.status || v.status === 'aktiv' || faulbrutMeldungOffen(v, eintraegeVon(alle('eintraege'), v.id), t));
  const staende = alle('staende').sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const inaktiv = alleV.length - alleV.filter((v) => !v.status || v.status === 'aktiv').length;

  const karten = new Map(sichtbar.map((v) => [v.id, volkKarteSicher(v, t)]));
  const handlung = [...karten.values()].filter((k) => k.dataset.stufe).length;
  if (!handlung) nurHandlung = false;
  const zeigen = (v) => !nurHandlung || karten.get(v.id).dataset.stufe;
  const gruppen = [...staende.map((s) => [s, sichtbar.filter((v) => v.standId === s.id && zeigen(v))]), [null, sichtbar.filter((v) => (!v.standId || !hole('staende', v.standId)) && zeigen(v))]]
    .filter(([, liste]) => liste.length);

  const inhalt = h('div',
    vorschauBand(),
    h('div.knopfreihe.aktionszeile.voelker-aktionen', knopf('Volk anlegen', () => gehe('/volk-neu'), { art: 'btn-primaer', icon: 'plus' }), knopf('Stände', () => gehe('/staende'), { icon: 'stand' }),
      alleV.length ? knopf('QR-Aufkleber scannen', () => scannerOeffnen(), { icon: 'qr', art: 'voelker-qr' }) : null),
    handlung ? h('div.filter-zeile', h('button.filter-chip', { type: 'button', 'aria-pressed': String(nurHandlung), onclick: () => { nurHandlung = !nurHandlung; neuZeichnen(); } },
      icon('warnung', 18), h('span', trf`Handlungsbedarf · ${handlung}`))) : null,
    !alleV.length ? h('div', { style: { marginTop: '18px' } }, leer('Noch keine Völker', 'Lege dein erstes Volk an. Nummer und Beutenfarbe helfen dir, es am Stand wiederzufinden.')) : null,
    gruppen.map(([s, liste]) => abschnitt(s ? trf`${s.name} · ${liste.length}` : trf`Ohne Stand · ${liste.length}`, h('div.liste-gruppiert', liste.map((v) => karten.get(v.id))))),
    inaktiv ? h('div', { style: { marginTop: '18px' } }, knopf(g.inaktiveZeigen ? 'Inaktive ausblenden' : trf`${inaktiv} ${inaktiv === 1 ? 'inaktives Volk' : 'inaktive Völker'} zeigen`, async () => { await geraetSpeichern({ inaktiveZeigen: !g.inaktiveZeigen }); neuZeichnen(); }, { art: 'btn-leise' })) : null);
  return { titel: 'Völker', inhalt };
}

// ---------------------------------------------------------------------------
// Stockkarte eines Volkes
// ---------------------------------------------------------------------------

function ansichtVolk(id) {
  const v = hole('voelker', id);
  if (!v) return { titel: 'Volk', zurueck: '/voelker', inhalt: leer('Volk nicht gefunden', 'Es wurde gelöscht oder auf einem anderen Gerät entfernt.', knopf('Zur Liste', () => gehe('/voelker'))) };
  const t = heute();
  const jahr = t.slice(0, 4);
  const ev = eintraegeVon(alle('eintraege'), v.id);
  const ds = letzter(ev, 'durchsicht');
  const vd = letzter(ev.filter((e) => e.methode !== 'nachbehandlung'), 'varroa');
  const b = vd ? varroaBewertung(vd) : null;
  const emp = empfehlungenFuerVolk(v, ev, t, betrieb());
  const auf = offeneAufgaben().filter((a) => aufgabeBetrifftVolk(a, v.id));
  const inaktiv = Boolean(v.status && v.status !== 'aktiv');

  // Kopf: Nummer groß, Name darunter (bricht so auch bei 360 px sauber um), Königin über die volle Breite
  const kopf = h('div.volk-kopf-block',
    h('div.volk-kopf',
      beuteKachel(v, 'gross'),
      h('div.wachsen.stapel', { style: { gap: '4px' } },
        h('h1', h('span', trf`Volk\u00a0${v.nummer}`), v.name ? h('span.nur-sr', ' · ') : null, v.name ? h('span.volk-kopf-name', v.name) : null),
        h('div.volk-meta.teile', standName(v.standId) ? h('span', standName(v.standId)) : null, v.beute ? h('span', v.beute) : null, v.status && v.status !== 'aktiv' ? h('span', VOLK_STATUS[v.status]) : null)),
      knopf('', () => gehe(`/volk/${v.id}/bearbeiten`), { icon: 'stift', label: 'Volk bearbeiten', art: 'btn-leise' })),
    h('div.volk-koenigin', koeniginInfo(v)),
    volkAbstammung(v),
    qrZeile(v));

  // Hervorgehoben wird die Erfassung, die die dringendste Empfehlung verlangt (Varroa rot → Behandlung).
  // Sonst leuchtet die Durchsicht nur, wenn wirklich eine fällig ist.
  const rangE = { dringend: 0, warnung: 1, hinweis: 2 };
  const empSortiert = [...emp].sort((a, b) => (rangE[a.stufe] ?? 3) - (rangE[b.stufe] ?? 3));
  const durchsichtFaellig = emp.some((e) => ['durchsicht', 'schwarmkontrolle', 'erste-durchsicht'].includes(e.id))
    || auf.some((a) => /durchsicht|inspect/i.test(a.titel) && a.faellig && a.faellig <= t);
  const zielE = empSortiert.find((e) => e.stufe !== 'hinweis' && aktionZu(e));
  const haupt = zielE ? { typ: aktionZu(zielE), alarm: zielE.stufe === 'dringend' } : durchsichtFaellig ? { typ: 'durchsicht', alarm: false } : null;
  const schnell = h('div.schnell', Object.entries(TYPEN).map(([typ, def]) => {
    const hier = haupt && haupt.typ === typ;
    // Notiz als schmale Zeile über die volle Breite: so bleibt das Raster mit sieben Arten aufgeräumt
    const klasse = [hier ? (haupt.alarm ? 'schnell-alarm' : 'schnell-haupt') : '', typ === 'notiz' ? 'schnell-breit' : ''].filter(Boolean).join(' ');
    return h('button.schnell-knopf', { type: 'button', class: klasse || null, onclick: () => gehe(`/erfassen/${typ}/${v.id}`) },
      h('span.schnell-icon', icon(hier && haupt.alarm ? 'warnung' : def.icon, 24)), h('span.schnell-text', def.titel.replace('Varroa-Diagnose', 'Varroa').replace('Honigernte', 'Ernte')),
      hier ? h('span.schnell-marke', haupt.alarm ? 'jetzt' : 'fällig') : null);
  }));
  // Zu tun: jede Empfehlung mit direkter Aktion; zurückgestellte bleiben ausgeblendet
  const empZuTun = sichtbareEmpfehlungen(empSortiert, t);
  const empDringend = inaktiv ? [] : empZuTun.filter((e) => e.stufe === 'dringend');
  const empUebrig = empZuTun.filter((e) => !empDringend.includes(e));

  const bew = ['sanftmut', 'wabensitz', 'schwarmtrieb'].map((k) => [k, durchschnittBewertung(ev, k, jahr)]).filter(([, w]) => w);
  // Letzte Wägung mit Veränderung zur vorigen; erscheint erst, wenn das Volk einmal gewogen wurde
  const wg = letzteWaegung(ev, v.id);
  const wgVorher = wg ? letzteWaegung(ev, v.id, { vor: wg }) : null;
  const dsWert = ds ? tageWert(ds.datum, t) : ['–', ''];
  const kennzahlen = h('div.kennzahlen',
    kennzahl('Durchsicht', dsWert[0], ds ? [ds.besetzteWaben ? trf`${ds.besetzteWaben}\u00a0Gassen` : null, ds.brutwaben ? trf`${ds.brutwaben}\u00a0Brutwaben` : null].filter(Boolean).map((x) => tr(x)).join(' · ') : 'noch keine', { einheit: dsWert[1] }),
    kennzahl('Varroa', b && b.wert !== null ? formatZahl(b.wert, 2) : '–', b ? trf`${b.stufe ? AMPEL_TEXT[b.stufe] : b.phase} · ${relativesDatum(vd.datum, t)}` : 'keine Messung', { einheit: b && b.wert !== null ? (b.einheit === '% Befall' ? '%' : 'pro Tag') : '', stufe: b && b.stufe }),
    wg ? kennzahl('Gewicht', formatZahl(wg.kg), [wgVorher ? gewichtAenderungText(wg.kg - wgVorher.kg, wgVorher.datum, wg.datum) : null, relativesDatum(wg.datum, t)].filter(Boolean).map((x) => tr(x)).join(' · '), { einheit: 'kg' }) : null,
    kennzahl('Honigraum', honigraumAktiv(ev) ? 'aufgesetzt' : 'nicht auf', '', { text: true }),
    kennzahl(trf`Honig ${jahr}`, formatZahl(summe(ev, 'ernte', 'menge', `${jahr}-01-01`, `${jahr}-12-31`)), '', { einheit: 'kg' }),
    kennzahl('Futter seit Juli', formatZahl(summe(ev, 'fuetterung', 'menge', `${jahr}-07-01`, t)), '', { einheit: 'kg' }),
    kennzahl(trf`Beurteilung ${jahr}`, bew.length ? bew.map(([, w]) => formatZahl(w)).join('\u202f/\u202f') : '–', bew.length ? bew.map(([k]) => BEWERTUNGEN[k].titel).map((x) => tr(x)).join(' · ') : 'Sanftmut · Wabensitz · Schwarmtrieb', { text: true }));

  const varroaWerte = ev.filter((e) => e.typ === 'varroa' && (e.methode || 'gemuell') === 'gemuell' && tageZwischen(e.datum, t) <= 365).reverse();
  // Inaktives Volk: Band mit Datum und Ursache statt Schnellerfassung
  const abgang = inaktiv ? letzterAbgang(v.id) : null;
  const seit = v.statusDatum || (abgang && abgang.datum);
  const inaktivBand = inaktiv ? h('div.hinweis.volk-inaktiv', { role: 'status' }, icon('info', 20),
    h('p.wachsen', h('strong', festText(trf`${(VOLK_STATUS[v.status] || v.status).replace(/^./, (c) => c.toUpperCase())} ${seit ? trf`am ${formatDatum(seit)}` : '– Datum unbekannt'}`)),
      abgang && abgang.ursache ? trf` (${ABGANG_URSACHEN[abgang.ursache] || abgang.ursache})` : ''),
    knopf('Wieder aktivieren', () => volkReaktivieren(v), { aktion: 'reaktivieren' })) : null;

  const inhalt = h('div',
    kopf,
    inaktivBand,
    // Dringendes (Faulbrut-Verdacht, akute Varroa) steht vor Schnellerfassung und Aktionen
    empDringend.length ? h('div.stapel.volk-dringend', empDringend.map((e) => todoKarte(e, 'volk'))) : null,
    inaktiv ? null : h('div', { style: { marginTop: '16px' } }, schnell),
    empUebrig.length || auf.length ? abschnitt('Zu tun', h('div.stapel', empUebrig.map((e) => todoKarte(e, 'volk')), auf.length ? h('div.liste-gruppiert', auf.map(aufgabeZeile)) : null)) : null,
    volkAktionenKnoepfe(v),
    abschnitt('Stand der Dinge', kennzahlen),
    varroaWerte.length >= 2 ? abschnitt('Varroa-Verlauf (Milben pro Tag)', h('div.karte.diagramm', varroaDiagramm(varroaWerte))) : null,
    v.notiz ? abschnitt('Notiz zum Volk', h('p.karte', { style: { margin: 0, whiteSpace: 'pre-wrap' } }, v.notiz)) : null,
    Array.isArray(v.koeniginnen) && v.koeniginnen.length ? abschnitt('Königinnen', koeniginnenListe(v, ev)) : null,
    abschnitt(trf`Stockkarte · ${ev.length}`, ev.length ? h('div.chronik', ev.map((e) => {
      const z = eintragZusammenfassung(e);
      // Wanderung und Abgang haben kein Eintragsformular, sondern ihren Dialog
      const oeffnen = e.typ === 'wanderung' ? () => wanderungBearbeiten(e) : e.typ === 'abgang' ? () => volkAufloesen(v, { eintrag: e }) : () => gehe(`/eintrag/${e.id}`);
      return h('button.chronik-eintrag', { type: 'button', onclick: oeffnen },
        h('span.chronik-icon', icon(z.icon, 20)),
        h('span.chronik-titel', festText(z.titel)),
        h('span.chronik-datum', formatDatum(e.datum, { jahr: !e.datum.startsWith(jahr) })),
        z.text ? h('span.chronik-text', teileListe(z.text.split(' · '))) : null,
        e.sprachtext ? h('span.chronik-gesprochen', icon('mikro', 14), h('span', trf`Gesprochen: „${kuerzen(e.sprachtext, 140)}“`,
          e.deutung ? h('span.chronik-deutung', trf` · gedeutet: ${e.deutung === 'ki' ? 'KI' : 'Regeln'}`) : null)) : null,
        Array.isArray(e.fotos) && e.fotos.length ? fotoReihe(e.fotos) : null);
    })) : leer('Noch keine Einträge', 'Tippe oben auf „Durchsicht“ oder sprich einfach los: „Durchsicht, Königin gesehen, acht Waben“.')));
  return { titel: 'Stockkarte', zurueck: '/voelker', inhalt, volkId: v.id };
}

function kuerzen(text, max) {
  const t = String(text || '');
  return t.length <= max ? t : trf`${t.slice(0, max - 1).replace(/\s+\S*$/, '')} …`;
}

// Kopf der Stockkarte: „Abstammung: aus Volk 2 (Frieda)“ und „Ableger: Volk 7, Volk 8“ als Links
function volkAbstammung(v) {
  const link = (x) => h('button.text-link', { type: 'button', onclick: () => gehe(`/volk/${x.id}`) }, trf`Volk\u00a0${x.nummer}${x.name ? trf` (${x.name})` : ''}`);
  // Gelöschtes Muttervolk: die Nummer bleibt als Text lesbar
  const mutter = v.muttervolkId ? hole('voelker', v.muttervolkId) || rohdaten('voelker').find((x) => x.id === v.muttervolkId) || null : null;
  const ableger = alle('voelker').filter((x) => x.muttervolkId === v.id).sort(nachNummer);
  if (!mutter && !ableger.length) return null;
  return h('div.volk-abstammung',
    mutter ? h('p', h('span.leise', 'Abstammung:'), h('span', 'aus'), mutter.geloescht ? h('span', trf`Volk ${mutter.nummer} (gelöscht)`) : link(mutter)) : null,
    ableger.length ? h('p', h('span.leise', 'Ableger:'), ableger.map((x, i) => h('span', link(x), i < ableger.length - 1 ? ',' : ''))) : null);
}

// Kennzahl-Kachel: große Ziffer, kleine Einheit; optional Ampelstufe (Punkt + Tönung) oder Text statt Zahl
function kennzahl(label, wert, zusatz, { einheit = '', stufe = '', text = false } = {}) {
  return h('div.kennzahl', { 'data-stufe': stufe || null },
    h('div.kennzahl-label', stufe ? h('span', { class: `punkt punkt-${stufe}` }) : null, h('span', label)),
    h('div', { class: `kennzahl-wert${text ? ' kennzahl-wert-text' : ''}` }, h('span.kennzahl-zahl', festText(wert)), einheit ? h('span.kennzahl-einheit', einheit) : null),
    zusatz ? h('div.kennzahl-zusatz', teileListe(String(zusatz).split(' · '))) : null);
}

// „vor 12 Tagen“ als große Zahl mit kleiner Einheit; ältere Daten als Datum
function tageWert(iso, t) {
  const n = tageZwischen(iso, t);
  if (n === 0) return ['heute', ''];
  if (n === 1) return ['gestern', ''];
  if (n > 1 && n < 14) return [String(n), 'Tage her'];
  return [formatDatum(iso, { jahr: iso.slice(0, 4) !== t.slice(0, 4) }).replace(/ /g, '\u00a0'), ''];
}

function varroaDiagramm(werte) {
  const B = 340; const H = 170; const L = 30; const R = 10; const O = 12; const U = 24;
  const punkte = werte.map((e) => ({ e, b: varroaBewertung(e) })).filter((p) => p.b.wert !== null);
  const t0 = punkte[0].e.datum;
  const spanne = Math.max(1, tageZwischen(t0, punkte[punkte.length - 1].e.datum));
  const yMax = Math.max(12, Math.ceil(Math.max(...punkte.map((p) => p.b.wert)) / 5) * 5);
  const x = (d) => L + (tageZwischen(t0, d) / spanne) * (B - L - R);
  const y = (w) => O + (1 - w / yMax) * (H - O - U);
  const ticks = [0, 5, 10, ...(yMax > 15 ? [yMax] : [])];
  const linie = punkte.map((p, i) => `${i ? 'L' : 'M'}${x(p.e.datum).toFixed(1)} ${y(p.b.wert).toFixed(1)}`).join(' ');
  const flaeche = `${linie} L${x(punkte[punkte.length - 1].e.datum).toFixed(1)} ${y(0)} L${x(t0).toFixed(1)} ${y(0)} Z`;
  const farbe = { rot: 'var(--gefahr)', gelb: 'var(--honig)', gruen: 'var(--gut)' };
  return svg('svg', { viewBox: `0 0 ${B} ${H}`, role: 'img', 'aria-label': 'Varroa-Verlauf' },
    ticks.map((w) => svg('g', {},
      svg('line', { x1: L, x2: B - R, y1: y(w), y2: y(w), stroke: w === 10 ? 'var(--gefahr)' : w === 5 ? 'var(--honig)' : 'var(--linie)', 'stroke-dasharray': w === 5 || w === 10 ? '4 4' : null, 'stroke-width': 1 }),
      svg('text', { x: L - 6, y: y(w) + 4, 'text-anchor': 'end' }, String(w)))),
    svg('path', { d: flaeche, fill: 'var(--honig-zart)', stroke: 'none' }),
    svg('path', { d: linie, fill: 'none', stroke: 'var(--tinte)', 'stroke-width': 1.8, 'stroke-linejoin': 'round' }),
    punkte.map((p, i) => svg('circle', { cx: x(p.e.datum), cy: y(p.b.wert), r: i === punkte.length - 1 ? 5.5 : 4, fill: farbe[p.b.stufe] || 'var(--leise)', stroke: 'var(--karte)', 'stroke-width': 1.5 })),
    svg('text', { x: L, y: H - 6 }, formatDatum(t0, { jahr: false })),
    svg('text', { x: B - R, y: H - 6, 'text-anchor': 'end' }, formatDatum(punkte[punkte.length - 1].e.datum, { jahr: false })));
}

// ---------------------------------------------------------------------------
// Aufgaben
// ---------------------------------------------------------------------------

// Sprachnachrichten aus dem Hintergrund (sprachwarte.js): erkannte hier kurz bearbeiten – „Bearbeiten“ öffnet das
// Sprach-Fenster mit dem Text, dort wird wie gesprochen gedeutet und gespeichert
function sprachNachrichtenAbschnitt() {
  const alleN = sprachNachrichten();
  if (!alleN.length) return null;
  const fertig = alleN.filter((n) => n.zustand !== 'wartet');
  const wartend = alleN.length - fertig.length;
  const wartendText = wartend ? h('p.feld-hinweis', trf`${wartend === 1 ? 'Eine Sprachnachricht wartet' : trf`${wartend} Sprachnachrichten warten`} noch auf den Server.`) : null;
  if (!fertig.length) return abschnitt('Sprachnachrichten', wartendText);
  const uhrzeit = (n) => new Date(n.zeit).toLocaleString(ORT, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  const volkText = (n) => { const v = n.volkId && hole('voelker', n.volkId); return v ? trf` · Volk ${v.nummer}` : ''; };
  const bearbeiten = (n) => sprachPanelOeffnen({ volkId: n.volkId || null, text: n.text, zuhoeren: false, gesprochen: true, sprachNachricht: n.id, aufgenommen: n.zeit });
  // Jede erkannte Nachricht ist schon bei der KI (sprachdiktat.js): Stand zeigen, fertige Vorschläge anbieten
  const ki = (n) => { const d = n.zustand === 'erkannt' ? diktatZuNachricht(n.id) : null; return d ? d.status : null; };
  const KI_TEXT = { offen: 'Die KI bearbeitet sie noch, älteste Aufnahme zuerst.', gedeutet: 'Der Vorschlag der KI ist fertig.', fehler: 'Die KI konnte sie nicht deuten – bitte selbst bearbeiten.' };
  const loeschen = async (n) => {
    if (n.zustand !== 'leer' && !(await bestaetigen('Sprachnachricht löschen?', n.text ? trf`„${n.text.slice(0, 120)}“ wird nicht übernommen.` : 'Die Aufnahme wird nicht mehr erkannt.'))) return;
    await nachrichtVerwerfen(n.id);
  };
  const zeile = (n) => h('div.sprach-warte-eintrag', { 'data-zustand': n.zustand },
    h('div.sprach-warte-zeile', h('strong', { erkannt: 'Erkannt', leer: 'Nichts erkannt', fehler: 'Abgelehnt' }[n.zustand]), h('span.sprach-warte-zeit', trf`${uhrzeit(n)}${volkText(n)}`)),
    n.text ? h('p.sprach-warte-text', trf`„${n.text}“`) : null,
    n.zustand === 'fehler' && n.fehler ? h('p.feld-hinweis', n.fehler) : null,
    KI_TEXT[ki(n)] ? h('p.feld-hinweis', { 'data-ki': ki(n) }, KI_TEXT[ki(n)]) : null,
    h('div.knopfreihe',
      ki(n) === 'gedeutet' ? knopf('KI-Vorschlag ansehen', () => gehe('/nachbearbeiten'), { art: 'btn-primaer', icon: 'haken' }) : null,
      n.zustand === 'erkannt' ? knopf('Bearbeiten', () => bearbeiten(n), { ...(ki(n) === 'gedeutet' ? {} : { art: 'btn-primaer' }), icon: 'stift' }) : null,
      n.zustand === 'fehler' ? knopf('Nochmal', () => sprachNachrichtNochmal(n.id), { icon: 'sync' }) : null,
      knopf('Löschen', () => loeschen(n), { icon: 'muell' })));
  return abschnitt(trf`Sprachnachrichten · ${fertig.length}`, h('div.stapel', wartendText, ...fertig.map(zeile)));
}

function ansichtAufgaben() {
  const t = heute();
  const offen = offeneAufgaben();
  const ueber = offen.filter((a) => a.faellig && a.faellig < t);
  const heuteL = offen.filter((a) => a.faellig === t);
  const bald = offen.filter((a) => a.faellig && a.faellig > t);
  const ohne = offen.filter((a) => !a.faellig);
  const erledigt = alle('aufgaben').filter((a) => a.erledigt).sort((a, b) => (b.erledigtAm || '') < (a.erledigtAm || '') ? -1 : 1).slice(0, 15);
  const emp = sichtbareEmpfehlungen(alleEmpfehlungen(aktiveVoelker(), alle('eintraege'), t, betrieb(), alle('voelker')), t);
  const empDringend = emp.filter((e) => e.stufe === 'dringend');
  const empRest = emp.filter((e) => e.stufe !== 'dringend');
  const liste = (titel, l) => (l.length ? abschnitt(trf`${titel} · ${l.length}`, h('div.liste-gruppiert', l.map(aufgabeZeile))) : null);

  return {
    titel: 'Aufgaben',
    inhalt: h('div',
      h('div.knopfreihe.aktionszeile', knopf('Neue Aufgabe', () => aufgabeBearbeiten(), { art: 'btn-primaer', icon: 'plus', aktion: 'neue-aufgabe' }),
        offen.some((a) => a.faellig) ? knopf('Kalender', () => {
          herunterladen('imker-aufgaben.ics', ics(offen, volkName), 'text/calendar');
          toast('Kalenderdatei erstellt – öffnen, um die Termine zu übernehmen');
        }, { icon: 'kalender' }) : null),
      !offen.length && !emp.length && !sprachNachrichten().length ? h('div', { style: { marginTop: '18px' } }, leer('Keine offenen Aufgaben', 'Erinnerungen entstehen automatisch aus Durchsichten und Behandlungen – oder per Sprache: „Erinnere mich in 7 Tagen an Schwarmkontrolle“.')) : null,
      sprachNachrichtenAbschnitt(),
      empDringend.length ? abschnitt(trf`Jetzt wichtig · ${empGruppenZahl(empDringend)}`, h('div.stapel', empfehlungenGruppiert(empDringend))) : null,
      liste('Überfällig', ueber), liste('Heute', heuteL),
      empRest.length ? abschnitt(trf`Empfehlungen · ${empGruppenZahl(empRest)}`, h('div.stapel', empfehlungenGruppiert(empRest))) : null,
      liste('Demnächst', bald), liste('Ohne Termin', ohne),
      erledigt.length ? h('details.erledigt-liste', h('summary.abschnitt-titel', h('span', trf`Erledigt · ${erledigt.length}`), h('span.aufklapp-pfeil', icon('weiter', 20))), h('div.liste-gruppiert', erledigt.map(aufgabeZeile))) : null),
  };
}

// ---------------------------------------------------------------------------
// Bienenjahr
// ---------------------------------------------------------------------------

function ansichtBienenjahr(monatParam) {
  const jetzt = new Date().getMonth() + 1;
  const m = Math.min(12, Math.max(1, Number(monatParam) || jetzt));
  const info = BIENENJAHR[m - 1];
  const stichtag = `${new Date().getFullYear()}-${String(m).padStart(2, '0')}-15`;
  const phase = varroaPhase(stichtag);
  const monate = h('div.monate', { role: 'tablist' }, BIENENJAHR.map((x) => h('button.monat-knopf', {
    type: 'button', 'aria-pressed': String(x.monat === m), 'data-jetzt': String(x.monat === jetzt), onclick: () => gehe(`/bienenjahr/${x.monat}`, { ersetzen: true }),
  }, MONATE[x.monat - 1].slice(0, 3))));
  setTimeout(() => { const akt = document.querySelector('.monat-knopf[aria-pressed="true"]'); if (akt) akt.scrollIntoView({ inline: 'center', block: 'nearest' }); });

  const schwellen = varroaSchwellenTabelle(phase);
  return {
    titel: 'Bienenjahr',
    zurueck: '/mehr',
    inhalt: h('div',
      h('div.monate-rahmen', monate),
      h('div.monat-kopf',
        h('span.abschnitt-titel', trf`${MONATE[m - 1]} · ${info.phase}`),
        h('p.monat-kern', info.kern)),
      abschnitt('Arbeiten', h('ul.liste-punkte.karte', { style: { paddingLeft: '2.2em' } }, info.arbeiten.map((a) => h('li', a)))),
      info.tracht.length ? abschnitt('Was blüht', h('div.zeile', info.tracht.map((tr) => h('span.pille', tr)))) : null,
      abschnitt(trf`Varroa-Schadschwellen · ${phase.name}`, h('div.stapel', schwellen, h('p.klein.leise', { style: { margin: 0 } }, VARROA_QUELLE))),
      h('p.klein.leise', { style: { marginTop: '18px' } }, 'Die Zeiträume verschieben sich je nach Region, Höhenlage und Witterung um einige Wochen.')),
  };
}

function varroaSchwellenTabelle(phase) {
  const zeilen = [];
  const daten = { trachtzeit: [['> 10', null, 'rot'], ['5 – 10', null, 'gelb'], ['< 5', null, 'gruen']],
    sommerpflege_beginn: [['> 10', '≥ 5 %', 'rot'], ['5 – 10', '1 – 5 %', 'gelb'], ['< 5', '< 1 %', 'gruen']],
    sommerpflege_ende: [['> 10', '≥ 5 %', 'rot'], ['5 – 10', '2 – 5 %', 'gelb'], ['< 5', '< 2 %', 'gruen']],
    reinvasion: [['> 10', null, 'rot'], ['5 – 10', null, 'gelb'], ['< 5', null, 'gruen']],
    restentmilbung: [['> 0,5', null, 'rot'], ['≤ 0,5', null, 'gruen']] }[phase.id];
  const mitProzent = daten.some((z) => z[1]);
  for (const [gemuell, proz, stufe] of daten) {
    const b = varroaBewertung({ datum: `2026-${phase.von}`, methode: 'gemuell', milben: stufe === 'rot' ? 1000 : stufe === 'gelb' ? (phase.gemuell.gelb || 0) : 0, tage: 1 });
    zeilen.push(h('tr', h('td', h('span', { class: `punkt punkt-${stufe}` }), ' ', gemuell), mitProzent ? h('td', proz) : null, h('td', b.empfehlung)));
  }
  return h('div.tabelle-rahmen', h('table.ampel-tabelle',
    h('thead', h('tr', h('th', 'Milben/Tag'), mitProzent ? h('th', 'Bienenprobe') : null, h('th', 'Maßnahme'))),
    h('tbody', zeilen)));
}

// ---------------------------------------------------------------------------
// Mehr
// ---------------------------------------------------------------------------

function menuePunkt(ic, titel, untertitel, onclick) {
  return h('button.menue-punkt', { type: 'button', onclick }, h('span.menue-icon', icon(ic, 22)), h('span.menue-text', h('span', titel), untertitel ? h('small', untertitel) : null), icon('weiter', 18));
}

function markePlakette(groesse = 30) {
  return h('span.marke-plakette', h('img', { src: 'icons/biene.svg', alt: '', width: groesse, height: groesse }));
}

function ansichtMehr() {
  const st = syncStatus();
  const m = new Date().getMonth();
  return {
    titel: 'Mehr',
    inhalt: h('div.stapel',
      h('div.marke-karte',
        markePlakette(40),
        h('div.wachsen',
          h('p.marke-name', 'HiveWhisper'),
          h('p.marke-zusatz', 'Digitale Stockkarte'),
          h('a.text-link.marke-link', { href: 'https://github.com/T3flon/hivewhisper', target: '_blank', rel: 'noopener' }, 'Quellcode auf GitHub', icon('weiter', 16)))),
      installPlatz(() => (installPunkt() ? h('div.menue', installPunkt()) : null)),
      h('div.menue',
        menuePunkt('jahr', 'Bienenjahr', trf`${MONATE[m]} · ${BIENENJAHR[m].phase}`, () => gehe('/bienenjahr')),
        menuePunkt('herz', 'Bienengesundheit', 'Krankheiten erkennen, Glossar, Kontakte', () => gehe('/gesundheit')),
        menuePunkt('buch', 'Bestandsbuch', 'Nachweis der Tierarzneimittel', () => gehe('/bestandsbuch')),
        menuePunkt('diagramm', 'Auswertung', 'Honig, Futter, Beurteilung je Volk', () => gehe('/auswertung')),
        menuePunkt('stand', 'Stände', trf`${alle('staende').length} Bienenstände`, () => gehe('/staende'))),
      h('div.menue',
        diktate().length ? menuePunkt('mikro', trf`Nachbearbeiten${diktateZuPruefen().length ? trf` (${diktateZuPruefen().length})` : ''}`,
          diktateZuPruefen().length ? 'Diktate mit Vorschlag der KI prüfen' : 'Alle Diktate geprüft', () => gehe('/nachbearbeiten')) : null,
        menuePunkt('mikro', 'Sprachbefehle', 'Beispiele und Tipps zur Sprachsteuerung', () => gehe('/sprache')),
        menuePunkt('wolke', 'Daten, Sicherung & Server', st.text, () => gehe('/daten')),
        menuePunkt('zahnrad', 'Einstellungen', 'Betrieb, Darstellung, Sprache', () => gehe('/einstellungen'))),
      h('footer.mehr-fuss',
        h('p', trf`HiveWhisper · Version ${VERSION}${androidVersion() ? trf` · Android-App ${androidVersion()}` : ''}`),
        h('p.mehr-lizenz', 'Lizenzen: Bienen-Grafik Twemoji (CC-BY 4.0), Schrift Geist (SIL OFL), QR-Code-Erzeugung qrcode-generator von Kazuhiko Arase (MIT)'))),
  };
}

// ---------------------------------------------------------------------------
// Bienengesundheit
// ---------------------------------------------------------------------------

function ansichtGesundheit() {
  const b = betrieb();
  const suche = eingabe('glossarSuche', '', { type: 'search', placeholder: 'Begriff suchen …' });
  const liste = h('dl.stapel', { style: { margin: 0 } });
  const filtern = () => {
    const q = suche.value.trim().toLowerCase();
    liste.replaceChildren(...GLOSSAR.filter(([w, e]) => !q || w.toLowerCase().includes(q) || e.toLowerCase().includes(q))
      .map(([w, e]) => h('div', h('dt', h('strong', w)), h('dd', { style: { margin: 0 } }, e))));
  };
  suche.addEventListener('input', filtern);
  filtern();
  const kontakte = [['Veterinäramt', b.veterinaeramt], ['Bienensachverständige/r', b.bienensachverstaendiger]].filter(([, w]) => w);
  return {
    titel: 'Gesundheit',
    zurueck: '/mehr',
    inhalt: h('div',
      h('div.hinweis', icon('info', 20), h('p', 'Diese Übersicht ersetzt keine Diagnose. Bei Verdacht auf eine anzeigepflichtige Seuche sofort das Veterinäramt informieren und nichts aus dem Bestand abgeben.')),
      abschnitt('Wichtige Kontakte', kontakte.length
        ? h('div.karte.stapel', kontakte.map(([k, w]) => h('div', h('div.kennzahl-label', k), h('div', { style: { whiteSpace: 'pre-wrap', userSelect: 'text' } }, w),
          k === 'Veterinäramt' ? vetGeaendertHinweis() : null)))
        : h('p.leise', 'Trage Veterinäramt und Bienensachverständige unter Einstellungen ein – dann stehen sie hier griffbereit.'),
      h('button.abschnitt-link', { type: 'button', onclick: () => gehe('/einstellungen') }, 'Bearbeiten')),
      abschnitt('Krankheiten & Schädlinge', h('div.stapel', GESUNDHEIT.map((k) => h('details.karte.aufklapp',
        h('summary.aufklapp-kopf', h('span.aufklapp-titel', k.titel.includes(' · ') ? teileListe(k.titel.split(' · ')) : h('span', k.titel), k.anzeige ? alarmPille('anzeigepflichtig') : null), h('span.aufklapp-pfeil', icon('weiter', 20))),
        h('div.aufklapp-inhalt.stapel', h('div', h('div.kennzahl-label', 'Erkennen'), h('p', { style: { margin: '4px 0 0' } }, k.erkennen)), h('div', h('div.kennzahl-label', 'Was tun'), h('p', { style: { margin: '4px 0 0' } }, k.tun))))))),
      abschnitt('Glossar', h('div.stapel', suche, h('div.karte', liste)))),
  };
}

// ---------------------------------------------------------------------------
// Bestandsbuch
// ---------------------------------------------------------------------------

function datumZahl(iso) {
  return iso && !ENGLISCH ? iso.split('-').reverse().join('.') : iso || '';
}

function jahreMitDaten() {
  const jahre = new Set(alle('eintraege').map((e) => e.datum.slice(0, 4)));
  jahre.add(heute().slice(0, 4));
  return [...jahre].sort().reverse();
}

// Fehlende Charge: als Text markiert (auch gedruckt), antippen fragt nach der Charge
const CHARGE_FEHLT = 'Charge fehlt';
function chargeFehltKnopf(z) {
  const e = hole('eintraege', z.id);
  return h('button.charge-fehlt', { type: 'button', 'aria-label': trf`${CHARGE_FEHLT} – nachtragen: ${z.mittel || z.wirkstoff} vom ${datumZahl(z.datum)}, ${z.volk}`, disabled: !e,
    onclick: () => chargeDialog({ eintrag: e }) }, icon('warnung', 16), h('span', CHARGE_FEHLT));
}

let bbJahr = null;
function ansichtBestandsbuch() {
  const jahre = jahreMitDaten();
  if (!bbJahr || !jahre.includes(bbJahr)) bbJahr = jahre[0];
  const b = betrieb();
  const zeilen = bestandsbuch(alle('eintraege'), rohdaten('voelker').filter((v) => !v.geloescht || v.nummer !== undefined).map((v) => (v.geloescht ? { ...v, name: '', nummer: trf`${v.nummer} (gelöscht)` } : v)), alle('staende'), bbJahr);
  const spalten = [['datum', 'Datum'], ['bis', 'Bis'], ['volk', 'Volk'], ['stand', 'Stand'], ['mittel', 'Arzneimittel'], ['wirkstoff', 'Wirkstoff'], ['anwendung', 'Anwendung'], ['menge', 'Menge'], ['charge', 'Charge'], ['bezugsquelle', 'Bezugsquelle'], ['beleg', 'Beleg'], ['wartezeit', 'Wartezeit'], ['anwender', 'Anwender/in']];
  const ohneCharge = zeilen.filter((z) => z.chargeFehlt).length;
  const jahrWahl = auswahl('bbJahr', jahre, bbJahr, { leer: false });
  jahrWahl.addEventListener('change', () => { bbJahr = jahrWahl.value; neuZeichnen(); });
  return {
    titel: 'Bestandsbuch',
    zurueck: '/mehr',
    inhalt: h('div.stapel',
      h('div.werkzeug-zeile.nicht-drucken', h('div.jahr-wahl', jahrWahl),
        knopf('CSV', () => herunterladen(trf`bestandsbuch-${bbJahr}.csv`, csv(zeilen.map((z) => ({ ...z, datum: datumZahl(z.datum), bis: datumZahl(z.bis), charge: z.chargeFehlt ? CHARGE_FEHLT : z.charge })), spalten), 'text/csv'), { icon: 'download' }),
        knopf('Drucken', () => window.print(), { icon: 'drucker' })),
      h('div.druck-kopf', markePlakette(30), h('div', h('p.marke-name', 'HiveWhisper'), h('p.marke-zusatz', 'Digitale Stockkarte'))),
      h('div.karte.stapel.bb-kopf', { style: { gap: '2px' } },
        h('strong', trf`Bestandsbuch über die Anwendung von Arzneimitteln bei Bienen · ${bbJahr}`),
        b.imkerName ? h('span', b.imkerName) : h('span.leise.nicht-drucken', 'Name in den Einstellungen eintragen'),
        b.anschrift ? h('span', { style: { whiteSpace: 'pre-wrap' } }, b.anschrift) : null,
        b.registriernummer ? h('span', trf`Registriernummer: ${b.registriernummer}`) : null),
      ohneCharge ? h('div.hinweis.hinweis-achtung.nicht-drucken', icon('warnung', 20),
        h('p', trf`${ohneCharge === 1 ? '1 Behandlung' : trf`${ohneCharge} Behandlungen`} ohne Charge: Die Chargen-Nr. gehört ins Bestandsbuch – „Charge fehlt“ antippen und nachtragen.`)) : null,
      zeilen.length ? h('div.tabelle-rahmen', h('table.tabelle-eng',
        h('thead', h('tr', spalten.map(([, t]) => h('th', t)))),
        h('tbody', zeilen.map((z) => h('tr', spalten.map(([k]) => h('td', k === 'datum' || k === 'bis' ? datumZahl(z[k]) : k === 'charge' && z.chargeFehlt ? chargeFehltKnopf(z) : z[k]))))))) : leer(trf`Keine Arzneimittel-Anwendungen ${bbJahr}`, 'Behandlungen mit Tierarzneimitteln erscheinen hier automatisch, sobald du sie in einer Stockkarte erfasst.'),
      h('p.klein.leise', 'Tierhalter müssen Erwerb und Anwendung von Tierarzneimitteln nachweisen. Bewahre Belege und diese Aufstellung auf – in der Regel fünf Jahre. Biotechnische Verfahren gehören nicht ins Bestandsbuch und stehen nur in der Stockkarte.')),
  };
}

// ---------------------------------------------------------------------------
// Auswertung
// ---------------------------------------------------------------------------

let awJahr = null;
function ansichtAuswertung() {
  const jahre = jahreMitDaten();
  if (!awJahr || !jahre.includes(awJahr)) awJahr = jahre[0];
  const von = `${awJahr}-01-01`;
  const bis = `${awJahr}-12-31`;
  const eintraege = alle('eintraege').filter((e) => e.datum >= von && e.datum <= bis);
  const voelker = alle('voelker').filter((v) => (!v.status || v.status === 'aktiv') || eintraege.some((e) => e.volkId === v.id)).sort(nachNummer);
  const proVolk = voelker.map((v) => {
    const ev = eintraege.filter((e) => e.volkId === v.id);
    const varroa = ev.filter((e) => e.typ === 'varroa' && (e.methode || 'gemuell') === 'gemuell').map((e) => varroaBewertung(e).wert).filter((w) => w !== null);
    return {
      v, honig: summe(ev, 'ernte', 'menge'), futter: summe(ev, 'fuetterung', 'menge'),
      durchsichten: ev.filter((e) => e.typ === 'durchsicht').length,
      sanftmut: durchschnittBewertung(ev, 'sanftmut'), wabensitz: durchschnittBewertung(ev, 'wabensitz'), schwarmtrieb: durchschnittBewertung(ev, 'schwarmtrieb'),
      varroaMax: varroa.length ? Math.max(...varroa) : null,
      // Durchsichten mit Krankheitszeichen (für die Zuchtauswahl)
      krankheit: ev.filter((e) => e.typ === 'durchsicht' && Array.isArray(e.krankheit) && e.krankheit.length).length,
      // Letzte Wägung im Jahr und Veränderung seit der ersten
      gewicht: letzteWaegung(ev, v.id),
      gewichtErste: ev.filter((e) => e.typ === 'gewicht' && Number(e.kg) > 0).sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : (a.erstellt || 0) - (b.erstellt || 0)))[0] || null,
    };
  });
  const gewichtZelle = (x) => {
    if (!x.gewicht) return '–';
    const diff = x.gewichtErste && x.gewichtErste.id !== x.gewicht.id ? Math.round((x.gewicht.kg - x.gewichtErste.kg) * 10) / 10 : null;
    return trf`${formatZahl(x.gewicht.kg)}${diff === null ? '' : trf` (${diff > 0 ? '+' : diff < 0 ? '\u2212' : '±'}${formatZahl(Math.abs(diff))})`}`;
  };
  const mitGewicht = proVolk.some((x) => x.gewicht);
  const honig = proVolk.reduce((s, x) => s + x.honig, 0);
  const mitHonig = proVolk.filter((x) => x.honig > 0).length;
  const maxHonig = Math.max(1, ...proVolk.map((x) => x.honig));
  const jahrWahl = auswahl('awJahr', jahre, awJahr, { leer: false });
  jahrWahl.addEventListener('change', () => { awJahr = jahrWahl.value; neuZeichnen(); });
  const spalten = [[(e) => datumZahl(e.datum), 'Datum'], [(e) => volkName(e.volkId), 'Volk'], ['typ', 'Art'], [(e) => eintragZusammenfassung(e).titel, 'Titel'], [(e) => eintragZusammenfassung(e).text, 'Details']];
  // Winter, der im gewählten Jahr endet; vor dem 1.4. läuft er noch
  const alleEintraege = alle('eintraege');
  const winter = winterbilanz(alle('voelker'), alleEintraege, Number(awJahr) - 1);
  const winterLaeuft = heute() < `${awJahr}-04-01`;
  const besatz = hoechstbesatz(alle('voelker'), awJahr, alleEintraege);

  return {
    titel: 'Auswertung',
    zurueck: '/mehr',
    inhalt: h('div',
      h('div.werkzeug-zeile', h('div.jahr-wahl', jahrWahl),
        knopf('CSV-Export', () => herunterladen(trf`imker-eintraege-${awJahr}.csv`, csv([...eintraege].sort((a, b) => (a.datum < b.datum ? -1 : 1)), spalten), 'text/csv'), { icon: 'download' })),
      abschnitt('Überblick', h('div.kennzahlen',
        kennzahl('Völker', String(proVolk.filter((x) => !x.v.status || x.v.status === 'aktiv').length), 'aktiv'),
        kennzahl('Honig gesamt', formatZahl(honig), mitHonig ? trf`Ø ${formatZahl(honig / mitHonig)}\u00a0kg je Volk mit Ernte` : '', { einheit: 'kg' }),
        kennzahl('Futter gesamt', formatZahl(proVolk.reduce((s, x) => s + x.futter, 0)), '', { einheit: 'kg' }),
        kennzahl('Durchsichten', String(eintraege.filter((e) => e.typ === 'durchsicht').length), 'erfasst'),
        kennzahl('Behandlungen', String(eintraege.filter((e) => e.typ === 'behandlung').length), 'Tierarzneimittel & Biotechnik'),
        kennzahl('Varroa', String(eintraege.filter((e) => e.typ === 'varroa').length), 'Kontrollen'),
        kennzahl('Höchstbesatz', String(besatz), 'Völker gleichzeitig · für die Tierseuchenkasse'))),
      winter.eingewintert && heute() >= `${winter.winterJahr}-11-01` ? abschnitt(trf`Winter ${winter.titel}`, h('div.stapel',
        h('div.kennzahlen',
          kennzahl('Eingewintert', String(winter.eingewintert), trf`Stand 1.11.${winter.winterJahr}`),
          winterLaeuft ? kennzahl('Ausgewintert', 'offen', trf`Stichtag 1.4.${winter.winterJahr + 1}`, { text: true })
            : kennzahl('Ausgewintert', String(winter.ausgewintert), trf`Stand 1.4.${winter.winterJahr + 1}`),
          winterLaeuft ? null : kennzahl('Verlust', winter.quote === null ? '–' : formatZahl(winter.quote * 100), winter.abgegeben ? trf`${winter.verluste} Völker · ${winter.abgegeben} verkauft, zählt nicht` : trf`${winter.verluste} ${winter.verluste === 1 ? 'Volk' : 'Völker'}`, { einheit: '%' })),
        h('p.klein.leise.ohne-rand', 'Verlust: eingegangen, aufgelöst oder vereinigt. Zum Vergleich: Die bundesweite Umfrage des Fachzentrums Bienen und Imkerei Mayen ergab für den Winter 2022/23 11,6 % Verlust, im Mittel der Jahre davor rund 15 % (',
          h('a', { href: 'https://www.spektrum.de/news/imkerei-honigbienen-sind-gut-durch-den-winter-gekommen/2147169', target: '_blank', rel: 'noopener' }, 'Spektrum.de, 2023'), ').'))) : null,
      honig > 0 ? abschnitt('Honig je Volk', h('div.karte.balken', proVolk.filter((x) => x.honig > 0).sort((a, b) => b.honig - a.honig).map((x) =>
        h('div.balken-zeile', h('span', trf`Volk ${x.v.nummer}`), h('div.balken-spur', h('div.balken-wert', { style: { width: `${(x.honig / maxHonig) * 100}%` } })), h('span.zahl', { style: { textAlign: 'right' } }, trf`${formatZahl(x.honig)} kg`))))) : null,
      proVolk.length ? abschnitt('Völker im Vergleich', h('div.tabelle-rahmen', h('table.tabelle-vergleich',
        h('thead', h('tr', h('th', 'Volk'), h('th.zahl', 'Honig kg'), h('th.zahl', 'Futter kg'), mitGewicht ? h('th.zahl', 'Gewicht kg') : null, h('th.zahl', 'Sanftmut'), h('th.zahl', 'Wabensitz'), h('th.zahl', 'Schwarmtr.'), h('th.zahl', 'Varroa max'), h('th.zahl', 'Krankh.\u00adzeichen'))),
        h('tbody', proVolk.map((x) => h('tr', h('td', festText(volkBezeichnung(x.v))), h('td.zahl', formatZahl(x.honig)), h('td.zahl', formatZahl(x.futter)),
          mitGewicht ? h('td.zahl.am-stueck', gewichtZelle(x)) : null,
          h('td.zahl', x.sanftmut ? formatZahl(x.sanftmut) : '–'), h('td.zahl', x.wabensitz ? formatZahl(x.wabensitz) : '–'), h('td.zahl', x.schwarmtrieb ? formatZahl(x.schwarmtrieb) : '–'),
          h('td.zahl', x.varroaMax !== null ? formatZahl(x.varroaMax) : '–'), h('td.zahl', String(x.krankheit)))))))) : null,
      h('p.klein.leise', { style: { marginTop: '14px' } }, 'Beurteilung: Durchschnitt der Durchsichten, 4 = beste Stufe (D.I.B.). Gewicht: letzte Wägung des Jahres, in Klammern die Veränderung seit der ersten. Varroa max: höchster natürlicher Milbenfall pro Tag. Krankheitszeichen: Zahl der Durchsichten mit Krankheitszeichen. Völker mit hohem Ertrag, guter Sanftmut und geringem Befall sind Kandidaten für die eigene Nachzucht.')),
  };
}

// ---------------------------------------------------------------------------
// Stände
// ---------------------------------------------------------------------------

function ansichtStaende() {
  const staende = alle('staende').sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return {
    titel: 'Stände',
    zurueck: '/mehr',
    inhalt: h('div.stapel',
      h('div.knopfreihe.aktionszeile', knopf('Stand anlegen', async () => { if (await standDialog()) { toast('Stand angelegt'); vibrieren('doppelt'); neuZeichnen(); } }, { art: 'btn-primaer', icon: 'plus' })),
      staende.length ? staende.map((s) => {
        // In der Aufstellungsreihenfolge (stand.reihenfolge), sonst nach Nummer
        const voelker = rundgangReihenfolge(aktiveVoelker(), s).map((id) => hole('voelker', id));
        const osm = kartenLink(s.lage);
        const karte = h('div.karte.stapel',
          h('div.zeile-fest', h('span.menue-icon', icon('stand', 22)), h('div.wachsen', h('strong', s.name), s.ort ? h('div.leise.klein', s.ort) : null),
            knopf('', async () => { if (await standDialog(s)) { toast('Stand gespeichert'); vibrieren('doppelt'); neuZeichnen(); } }, { icon: 'stift', label: 'Stand bearbeiten', art: 'btn-leise' })),
          voelker.length ? h('div.beuten-reihe', voelker.map((v) => h('button.beute-knopf', { type: 'button', onclick: () => gehe(`/volk/${v.id}`), 'aria-label': volkBezeichnung(v) }, beuteKachel(v, 'klein')))) : h('span.leise.klein', 'Keine aktiven Völker'),
          wetterBand(s, { positionSpeichern: () => positionSpeichern(s) }),
          voelker.length ? rundgangKnoepfe(s) : null,
          // Seltenes als Textlinks in einer Zeile: Umstellen, Reihenfolge und Karte
          voelker.length || osm ? h('div.stand-links',
            voelker.length ? h('button.text-link', { type: 'button', 'data-aktion': 'umstellen', 'aria-label': trf`Völker umstellen: ${s.name}`, onclick: () => wanderungDialog({ standId: s.id }) }, icon('stand', 18), h('span', 'Völker umstellen')) : null,
            voelker.length > 1 ? h('button.text-link', { type: 'button', 'data-aktion': 'reihenfolge', 'aria-label': trf`Reihenfolge der Völker: ${s.name}`, onclick: () => reihenfolgeDialog(s) }, 'Reihenfolge') : null,
            osm ? h('a.text-link', { href: osm, target: '_blank', rel: 'noopener noreferrer', 'aria-label': trf`Auf der Karte zeigen (${s.lage})` }, 'Auf der Karte') : null) : null,
          s.notiz ? h('p.klein', { style: { margin: 0, whiteSpace: 'pre-wrap' } }, s.notiz) : null,
          !alle('voelker').some((v) => v.standId === s.id) ? knopf('Stand löschen', async () => {
            if (await bestaetigen(trf`${s.name} löschen?`, 'Der Stand hat keine Völker und wird entfernt.')) { await loesche('staende', s.id); neuZeichnen(); }
          }, { icon: 'muell', art: 'btn-leise' }) : null);
        return karte;
      }) : leer('Noch keine Stände', 'Ein Stand ist der Ort, an dem deine Völker stehen – z. B. Hausgarten oder Wanderplatz.')),
  };
}

// ---------------------------------------------------------------------------
// Sprachbefehle
// ---------------------------------------------------------------------------

const BROWSER_DATENSCHUTZ = 'Chrome schickt die Aufnahme dafür an Google (Safari an Apple) – mit Whisper auf dem Server bleibt sie in deinem Netz.';

function ansichtSprache() {
  const quelle = erkennungsquelle(geraet().sprachquelle);
  const quelleText = (q) => (q === 'server' ? 'Die Spracherkennung läuft über deinen Server (Whisper) – die Aufnahme bleibt in deinem Netz.'
    : q === 'browser' && androidSpracheKlasse() ? trf`Gerade erkennt das Handy die Sprache${androidSpracheOhneNetz() ? ' – auf dem Gerät, auch ohne Netz' : ''}. Ist dein Server erreichbar, übernimmt wieder Whisper.`
    : q === 'browser' ? trf`Dieser Browser hat eine eingebaute Spracherkennung. Tippe auf das Mikrofon und sprich los. ${BROWSER_DATENSCHUTZ}`
      : trf`Dieser Browser hat keine eingebaute Spracherkennung. ${erkennungTipp()} Befehle lassen sich auch eintippen.`);
  const quelleP = h('p', quelleText(quelle));
  // Die Antwort des Servers (Whisper bereit?) kann noch unterwegs sein
  piSpracheAbfragen().then(() => { const q = erkennungsquelle(geraet().sprachquelle); if (q) quelleP.textContent = tr(quelleText(q)); });
  return {
    titel: 'Sprachbefehle',
    zurueck: '/mehr',
    inhalt: h('div',
      h('div.hinweis', { class: quelle ? 'hinweis' : 'hinweis hinweis-achtung' }, icon(quelle ? 'mikro' : 'warnung', 20), quelleP),
      abschnitt('So funktioniert es', h('ul.liste-punkte.karte', { style: { paddingLeft: '2.2em' } },
        h('li', 'Mikrofon in der Mitte der Leiste unten antippen und alles in einem Rutsch sprechen – Pausen sind kein Problem, die App schreibt mit. Zum Schluss „fertig“ (oder „das war’s“) sagen oder Stopp tippen.'),
        h('li', 'Mehrere Völker in einer Nachricht: „Volk 1 wiegt 32 Kilo, Königin gesehen. Volk 2 28 Kilo, Futter knapp.“ Jedes neue Volk beginnt einen Abschnitt; die App zeigt je Volk und Thema eine Karte.'),
        h('li', 'Was keiner Angabe zugeordnet werden kann, geht als Notiz mit („Wird als Notiz gespeichert“) – nichts Gesagtes geht verloren. Der Wortlaut steht später als „Gesprochen“ im Eintrag.'),
        h('li', '„Speichern“ legt alle Einträge mit Haken an („Rückgängig“ nimmt sie gemeinsam zurück), „Ändern“ bzw. „Prüfen“ öffnet die Werte oder das Formular.'),
        h('li', 'Im Formular startet dasselbe Mikrofon das Diktat. Es hört dauerhaft zu: Sag nacheinander, was du siehst. „Speichern“ sichert, „fertig“ beendet.'),
        h('li', 'Im Freihand-Modus (Einstellungen) liest die App das Ergebnis vor und wartet auf „ja“, „nein“ oder „ändern“.'),
        h('li', 'Die Spracherkennung von Chrome braucht Internet. Ohne Netz: Befehl eintippen oder den Server mit Whisper nutzen.'))),
      !istAndroid() || androidApp() ? null : abschnitt('Android & Samsung', h('ul.liste-punkte.karte', { style: { paddingLeft: '2.2em' } },
        h('li', h('strong', 'Chrome empfohlen: '), 'Dort klappt die Spracherkennung zuverlässig. Am besten die App aus Chrome installieren.'),
        h('li', h('strong', 'Samsung Internet '), 'unterstützt die Spracherkennung nur teilweise. Reagiert das Mikrofon nicht, die Seite in Chrome öffnen.'),
        h('li', h('strong', 'Browser wechseln? '), 'Jeder Browser hat seine eigenen Daten. Vorher unter Mehr → Daten eine Sicherung erstellen und im neuen Browser einspielen – oder den Server-Abgleich nutzen. ',
          h('button.text-link', { type: 'button', onclick: () => gehe('/daten') }, 'Zu Daten & Sicherung')),
        h('li', h('strong', 'Ausweg: '), 'Ins Eingabefeld tippen und das Mikrofon der Samsung-Tastatur nutzen – der diktierte Text wird wie ein Befehl ausgewertet.'),
        h('li', h('strong', 'Mikrofon gesperrt? '), 'Schloss-Symbol neben der Adresse → Berechtigungen → Mikrofon erlauben.'))),
      BEISPIELE.map((g) => abschnitt(g.gruppe, h('ul.beispiel-liste', g.saetze.map((s) => h('li', h('button', { type: 'button', onclick: () => sprachPanelOeffnen({ text: s }) }, trf`„${s}“`)))))),
      abschnitt('Was die App versteht', h('div.karte.stapel', { style: { gap: '6px' } },
        h('p', { style: { margin: 0 } }, h('strong', 'Brut & Königin: '), 'weiselrichtig, weisellos, Königin gesehen, Stifte, offene/verdeckelte Brut, Brut in allen Stadien'),
        h('p', { style: { margin: 0 } }, h('strong', 'Stärke: '), '„acht Waben besetzt“, „fünf Brutwaben“, „Futter knapp/ausreichend/reichlich“, „braucht Platz“'),
        h('p', { style: { margin: 0 } }, h('strong', 'Weiselzellen: '), 'keine, Spielnäpfchen, bestiftete/offene/verdeckelte Weiselzellen, Nachschaffungszellen'),
        h('p', { style: { margin: 0 } }, h('strong', 'Beurteilung: '), 'sehr sanft, sanft, nervös, bösartig · sitzt fest/ruhig · keine/leichte/starke Schwarmstimmung'),
        h('p', { style: { margin: 0 } }, h('strong', 'Maßnahmen: '), 'Honigraum auf/ab, erweitert, Mittelwände, Drohnenrahmen gegeben/geschnitten, Zellen gebrochen, Zwischenableger, Ableger gebildet, Königin zugesetzt, eingeengt'),
        h('p', { style: { margin: 0 } }, h('strong', 'Zeit: '), 'gestern, vorgestern · Erinnerungen: morgen, übermorgen, in 7 Tagen, in 2 Wochen, am Samstag'),
        h('p', { style: { margin: 0 } }, h('strong', 'Gesundheit: '), 'lückiges Brutbild, Kalkbrut, Faulbrut-Verdacht … · zurücknehmen: „Faulbrut nein“, „Kalkbrut streichen“'),
        h('p', { style: { margin: 0 } }, h('strong', 'Im Rundgang: '), '„weiter“, „überspringen“, „zurück zu Volk 2“, „verwerfen“ (Eingaben zum Volk), „Rundgang beenden“'),
        h('p', { style: { margin: 0 } }, h('strong', 'Gewicht: '), '„Volk 1 wiegt 32 Kilo“, „Gewicht 32,5 kg“, „Stockwaage 32 kg“, „32 Kilo schwer“'),
        h('p', { style: { margin: 0 } }, h('strong', 'Völker: '), '„Volk 3“, „Volk Berta“, „Völker 1 und 2“, „alle Völker“, „alle am Stand Obstwiese“')))),
  };
}

// ---------------------------------------------------------------------------
// Daten, Sicherung & Server
// ---------------------------------------------------------------------------

// Android-App: einmal pro Woche eine Sicherung nach Download/HiveWhisper (immer dieselbe Datei, still).
// So gibt es auf dem Handy einen Stand, auch wenn Server und Netz einmal weg sind.
const AUTO_SICHERUNG_TAGE = 7;
async function autoSicherungAndroid() {
  const g = geraet();
  if (!alle('voelker').length || beispieldatenVorhanden()) return false;
  if (Date.now() - (Number(g.autoSicherung) || 0) < AUTO_SICHERUNG_TAGE * 24 * 3600 * 1000) return false;
  const blob = new Blob([JSON.stringify(sicherungErstellen(), null, 1)], { type: 'application/json' });
  const ort = await androidSicherungAutomatisch(blob);
  if (ort) await geraetSpeichern({ autoSicherung: Date.now() });
  return Boolean(ort);
}

async function sicherungLaden() {
  const daten = sicherungErstellen();
  herunterladen(sicherungsDateiname(), JSON.stringify(daten, null, 1), 'application/json');
  await geraetSpeichern({ letzteSicherung: heute() });
  // In der Android-App meldet herunterladen() den Speicherort (mit „Teilen“) – nicht überdecken
  if (!androidApp()) toast('Sicherung erstellt');
}

function nichtAbgeglichen(n) {
  return trf`${n} Änderung${n === 1 ? ' ist' : 'en sind'} noch nicht mit dem Server abgeglichen`;
}

function ungueltigText(n) {
  return trf`${n} ${n === 1 ? 'Datensatz ist' : 'Datensätze sind'} beschädigt`;
}

async function sicherungEinspielenDialog() {
  const datei = await dateiWaehlen('application/json,.json');
  if (!datei) return;
  const text = await datei.text();
  let info;
  try {
    info = sicherungPruefen(text);
  } catch (err) {
    dialog({ titel: 'Einspielen nicht möglich', text: err.message });
    return;
  }
  const d = info.erstellt ? new Date(info.erstellt) : null;
  const vom = d && !Number.isNaN(d.getTime()) ? trf`vom ${d.toLocaleDateString(ORT, { day: '2-digit', month: '2-digit', year: 'numeric' })}` : trf`„${datei.name}“`;
  for (;;) {
    const offen = syncAktiv() ? offeneAenderungen().length : 0;
    const modus = await dialog({
      titel: 'Sicherung einspielen',
      text: trf`Sicherung ${vom}: ${info.voelker} Völker, ${info.eintraege} Einträge, ${info.aufgaben} Aufgaben, ${info.staende} Stände.`,
      inhalt: h('div.stapel',
        h('p.klein', { style: { margin: 0 } }, 'Zusammenführen: Fehlendes kommt dazu, der jeweils neuere Stand bleibt. Wiederherstellen: Der aktuelle Bestand wird durch die Sicherung ersetzt.'),
        info.ungueltig ? h('p.klein', { style: { margin: 0 } }, h('strong', trf`${ungueltigText(info.ungueltig)} – ${info.ungueltig === 1 ? 'er wird' : 'sie werden'} übersprungen.`)) : null,
        offen ? h('p.klein', { style: { margin: 0 } }, h('strong', trf`${nichtAbgeglichen(offen)}.`)) : null),
      knoepfe: [
        { text: 'Abbrechen', wert: null },
        offen ? { text: 'Erst abgleichen', wert: 'abgleichen' } : null,
        { text: 'Wiederherstellen', wert: 'wiederherstellen', gefahr: true },
        { text: 'Zusammenführen', wert: 'zusammenfuehren', primaer: true },
      ].filter(Boolean),
    });
    if (modus === 'abgleichen') {
      const r = await synchronisieren();
      toast(r.ok ? trf`Abgeglichen: ${r.text}` : r.text);
      continue;
    }
    if (!modus) return;
    try {
      const e = await sicherungEinspielen(text, modus);
      const weg = e.lokalGeloescht ? trf`, ${e.lokalGeloescht} hier gelöscht – zum Zurückholen „Wiederherstellen“ wählen` : '';
      const kaputt = e.ungueltig ? trf`, ${e.ungueltig} ungültig und übersprungen` : '';
      toast(trf`${e.neu} neu, ${e.aktualisiert} aktualisiert, ${e.unveraendert} bereits aktuell${e.entfernt ? trf`, ${e.entfernt} entfernt` : ''}${weg}${kaputt}`, weg || kaputt ? { dauer: 9000 } : undefined);
      neuZeichnen();
    } catch (err) {
      dialog({ titel: 'Einspielen nicht möglich', text: err.message });
    }
    return;
  }
}

async function beispieldatenEntfernenDialog() {
  const anzahl = ['staende', 'voelker', 'eintraege', 'aufgaben'].reduce((n, s2) => n + alle(s2).filter((r) => r.beispiel).length, 0);
  const eigene = beispielBetroffen();
  let wahl;
  if (eigene) {
    wahl = await dialog({
      titel: trf`${anzahl} Beispiel-Datensätze entfernen?`,
      text: trf`Du hast ${eigene} eigene${eigene === 1 ? 'n Eintrag' : ' Einträge'} an Beispielvölkern angelegt – mitlöschen? Oder die betroffenen Völker als eigene behalten.`,
      knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Völker behalten', wert: 'behalten' }, { text: 'Mitlöschen', wert: 'alle', gefahr: true }],
    });
  } else {
    wahl = (await bestaetigen(trf`${anzahl} Beispiel-Datensätze entfernen?`, 'Beispielvölker, ihre Einträge, Aufgaben und Stände werden entfernt.', { ja: 'Entfernen' })) ? 'alle' : null;
  }
  if (!wahl) return;
  const n = await beispieldatenEntfernen({ eigeneBehalten: wahl === 'behalten' });
  toast(trf`${n} Beispiel-Datensätze entfernt`);
  neuZeichnen();
}

function speicherGroesse(bytes) {
  if (!(bytes >= 0)) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString(ORT, { maximumFractionDigits: 1 })} MB`;
}

function ansichtDaten() {
  const s = syncEinstellungen();
  const st = syncStatus();
  const url = eingabe('syncUrl', s.url, { type: 'url', placeholder: 'https://imker-pi.dein-tailnet.ts.net', autocomplete: 'off', inputmode: 'url' });
  const token = eingabe('syncToken', s.token, { type: 'password', placeholder: 'Zugangsschlüssel vom Server', autocomplete: 'off' });
  const auto = h('input', { type: 'checkbox', checked: s.auto });
  const meldung = h('p.klein', { id: 'sync-meldung', 'aria-live': 'polite', style: { margin: 0 } }, st.text + (s.zuletzt ? trf` · zuletzt ${new Date(s.zuletzt).toLocaleString(ORT, { dateStyle: 'short', timeStyle: 'short' })}` : ''));
  const speichernSync = async () => syncEinstellungenSpeichern({ url: url.value, token: token.value.trim(), auto: auto.checked, fehler: null });
  // Läuft während des Abgleichs ein Neuzeichnen (empfangene Daten), steht die Meldung in einem neuen Element
  const meldungZiel = () => document.getElementById('sync-meldung') || meldung;
  const abmelden = beiStatus((st2) => {
    if (!meldung.isConnected) { abmelden(); return; }
    if (st2.zustand === 'laeuft') meldung.textContent = tr(st2.text);
    else if (meldung.textContent === tr('Gleiche ab …')) meldung.textContent = tr(st2.text);
  });

  // Auffälligkeit des letzten Abgleichs (ungültige Datensätze vom Server, Uhr des Geräts)
  const syncHinweis = h('div.hinweis.hinweis-achtung', { role: 'status' }, icon('warnung', 20), h('p'));
  const hinweisZeigen = () => {
    const t = syncEinstellungen().hinweis;
    syncHinweis.hidden = !t;
    syncHinweis.querySelector('p').textContent = tr(t || '');
  };
  hinweisZeigen();
  const zaehlen = (s2) => alle(s2).length;
  const speicherZeile = h('p.klein.leise', { style: { margin: 0 } });
  const speicherAnzeigen = () => speicherStatus().then((st) => {
    const teile = [];
    if (st.persistiert !== null) teile.push(trf`dauerhaft: ${st.persistiert ? 'ja' : 'nein'}`);
    if (st.schaetzung && st.schaetzung.usage >= 0) teile.push(trf`belegt ${speicherGroesse(st.schaetzung.usage)}`);
    speicherZeile.textContent = tr(teile.length ? trf`Speicher ${teile.map((x) => tr(x)).join(', ')}` : '');
  });
  speicherAnzeigen();
  return {
    titel: 'Daten',
    zurueck: '/mehr',
    inhalt: h('div',
      vorschauBand(),
      abschnitt('Server (Abgleich zwischen Geräten)', h('div.karte.stapel',
        h('p', { style: { margin: 0 } }, 'Mit deinem eigenen Server gleicht die App alle Daten zwischen Handy, Tablet und PC ab und sichert sie jede Nacht. Ohne Netz arbeitest du normal weiter – der Abgleich folgt automatisch.'),
        feld('Adresse des Servers', url, 'Muss mit https:// beginnen (z. B. über Tailscale). Siehe Anleitung pi-server/README.md.'),
        feld('Zugangsschlüssel', token, 'Steht nach der Installation auf dem Server in /etc/imker-app/token (anzeigen mit: sudo cat /etc/imker-app/token).'),
        h('label.haken-zeile', auto, h('span', 'Automatisch abgleichen')),
        meldung,
        syncHinweis,
        h('div.knopfreihe.knopf-stapel',
          knopf('Verbindung testen', async () => {
            meldungZiel().textContent = tr('Teste …');
            const r = await verbindungTesten(url.value, token.value.trim());
            meldung.textContent = tr(r.text);
            if (r.ok) { await speichernSync(); piSpracheMerken(r.info && r.info.sprache === true); }
          }, { icon: 'wolke' }),
          knopf('Jetzt abgleichen', async () => {
            const g = await speichernSync();
            if (g.ok === false) { meldung.textContent = tr(g.text); return; }
            meldungZiel().textContent = tr('Gleiche ab …');
            const r = await synchronisieren();
            // Auffälligkeiten stehen im Hinweis darunter
            meldungZiel().textContent = tr(r.ok ? trf`${r.gesendet} gesendet, ${r.empfangen} empfangen.` : r.text);
            hinweisZeigen();
            if (r.ok) toast(trf`Abgeglichen: ${r.text}`, r.uebersprungen ? { dauer: 9000 } : undefined);
          }, { art: 'btn-primaer', icon: 'sync' }),
          s.url ? knopf('Trennen', async () => {
            await syncEinstellungenSpeichern({ url: '', token: '', seq: 0, zuletzt: null, fehler: null, hinweis: null });
            await metaSchreiben('kopplungAus', true); // nicht beim nächsten Start von selbst wiederverbinden
            toast('Verbindung entfernt'); neuZeichnen();
          }, { art: 'btn-leise' }) : null),
        // Die App vom Server darf nur ihre eigene Adresse ansprechen (CSP-Kopf connect-src 'self'): nach einem Umzug
        // mit neuer Adresse also dort neu installieren, Offenes per Sicherung mitnehmen
        h('p.klein.leise', { style: { margin: 0 } }, 'Server umgezogen? Die neue Adresse im Browser öffnen, App installieren, dort Adresse und denselben Schlüssel eintragen, dann abgleichen. Steht oben „noch nicht abgeglichen“: vorher hier „Sicherung herunterladen“ und in der neuen App einspielen (Zusammenführen).'))),
      syncAktiv() ? abschnitt('Nach gelöschten Browserdaten', wiederverbindenKarte()) : null,
      abschnitt('Sicherung', h('div.karte.stapel',
        h('p', { style: { margin: 0 } }, trf`Auf diesem Gerät: ${zaehlen('voelker')} Völker, ${zaehlen('eintraege')} Einträge, ${zaehlen('aufgaben')} Aufgaben, ${zaehlen('staende')} Stände.`),
        alle('eintraege').some((e) => (e.fotos || []).length) ? h('p.leise.klein', { style: { margin: 0 } }, syncAktiv()
          ? 'Fotos sind in dieser Datei nicht enthalten. Sie liegen auf dem Server und in seiner nächtlichen Sicherung.'
          : 'Fotos sind in dieser Datei nicht enthalten. Ohne Server liegen sie nur auf diesem Gerät.') : null,
        geraet().letzteSicherung ? h('p.leise.klein', { style: { margin: 0 } }, trf`Letzte Sicherung: ${formatDatum(geraet().letzteSicherung)}`) : null,
        h('div.knopfreihe.knopf-stapel',
          knopf('Sicherung herunterladen', sicherungLaden, { icon: 'download' }),
          knopf('Sicherung einspielen', sicherungEinspielenDialog, { icon: 'upload' })))),
      abschnitt('QR-Codes für die Beuten', h('div.karte.stapel',
        h('p', { style: { margin: 0 } }, 'Ein Aufkleber je Beute: Mit der Handy-Kamera gescannt, öffnet er die Stockkarte des Volkes.'),
        knopf('QR-Codes drucken', () => gehe('/qr-druck'), { icon: 'drucker' }))),
      abschnitt('Speicher', h('div.karte.stapel',
        h('p', { style: { margin: 0 } }, istPersistent() ? 'Die Daten liegen in der Datenbank dieses Browsers.' : 'Achtung: Dieser Browser erlaubt keine dauerhafte Speicherung. Änderungen gehen beim Schließen verloren.'),
        speicherZeile,
        knopf('Speicher dauerhaft sichern', async () => {
          const ok = await speicherDauerhaftAnfordern();
          toast(ok ? 'Der Browser hält die Daten dauerhaft vor.' : 'Der Browser hat die Anfrage abgelehnt – bitte die App zum Startbildschirm hinzufügen.');
          speicherAnzeigen();
        }, { icon: 'schloss' }))),
      abschnitt('Beispieldaten & Zurücksetzen', h('div.karte.stapel',
        beispieldatenVorhanden()
          ? knopf('Beispieldaten entfernen', beispieldatenEntfernenDialog, { icon: 'muell' })
          : knopf('Beispieldaten laden', async () => { await beispieldatenLaden(heute()); toast('Beispieldaten geladen'); gehe('/heute'); }, { icon: 'voelker' }),
        knopf('Alle Daten löschen', async () => {
          const pi = syncAktiv();
          const offen = pi ? offeneAenderungen().length : 0;
          const auchEinstellungen = h('input', { type: 'checkbox' });
          const ok = await dialog({
            titel: 'Alle Daten löschen?',
            text: trf`Völker, Einträge, Aufgaben, Stände und Betriebsangaben werden von diesem Gerät entfernt.${offen ? trf` ${nichtAbgeglichen(offen)} und gehen verloren.` : ''}${pi ? ' Die Server-Verbindung bleibt erhalten – beim nächsten Abgleich kommen die Daten vom Server zurück.' : ''} Eine heruntergeladene Sicherung bleibt unberührt.`,
            inhalt: h('label.haken-zeile', auchEinstellungen, h('span', 'Auch Geräte-Einstellungen und Server-Verbindung entfernen')),
            knoepfe: [{ text: 'Abbrechen', wert: false }, { text: 'Alles löschen', wert: true, gefahr: true }],
          });
          if (!ok) return;
          await allesLoeschen({ einstellungen: auchEinstellungen.checked });
          await fotosLeeren({ alles: auchEinstellungen.checked || !pi }).catch(() => {});
          try { localStorage.removeItem('imker-hatDaten'); } catch { /* ohne Marker */ }
          toast('Alle Daten gelöscht');
          gehe('/heute', { ersetzen: true });
        }, { art: 'btn-gefahr-rand', icon: 'warnung' })))),
  };
}

// ---------------------------------------------------------------------------
// Einstellungen
// ---------------------------------------------------------------------------

// Ohne Install-Ereignis (Samsung Internet, Safari) bleibt nur der Weg über das Browsermenü
function installHinweis() {
  if (installiert) return h('div.hinweis', icon('haken', 20), h('p', 'Installiert – die App startest du jetzt vom Startbildschirm.'));
  if (installAngebot) return h('div.stapel', h('p.leise', { style: { margin: 0 } }, 'Startet dann wie eine App, ohne Browserleiste.'), h('div.knopfreihe', knopf('App installieren', appInstallieren, { icon: 'download' })));
  if (istIOS()) return h('div.hinweis', icon('info', 20), h('p', 'Safari: Teilen-Symbol → „Zum Home-Bildschirm“.'));
  if (!istAndroid()) return h('div.hinweis', icon('info', 20), h('p', h('strong', 'Chrome oder Edge: '), 'Symbol „Installieren“ rechts in der Adressleiste oder Menü ⋮ → „App installieren“'));
  return h('div.hinweis', icon('info', 20), h('div.wachsen.stapel', { style: { gap: '6px' } },
    h('p', h('strong', 'Chrome: '), 'Menü ⋮ → „App installieren“'),
    h('p', h('strong', 'Samsung Internet: '), 'Menü ≡ → „Seite hinzufügen zu“ → „Startbildschirm“')));
}

function ansichtEinstellungen() {
  const b = betrieb();
  const g = geraet();
  const name = eingabe('imkerName', b.imkerName, { placeholder: 'Vor- und Nachname', autocomplete: 'name' });
  const anschrift = textfeld('anschrift', b.anschrift, { rows: 2, placeholder: 'Straße, PLZ Ort' });
  const reg = eingabe('registriernummer', b.registriernummer, { placeholder: 'z. B. 276 05 …' });
  const ziel = eingabe('einfuetterungZiel', b.einfuetterungZiel, { type: 'number', inputmode: 'decimal', min: 0, max: 50, step: 0.5 });
  const vet = textfeld('veterinaeramt', b.veterinaeramt, { rows: 2, placeholder: 'Name, Telefon' });
  const bsv = textfeld('bienensachverstaendiger', b.bienensachverstaendiger, { rows: 2, placeholder: 'Name, Telefon' });
  const sprachwahl = segmente('sprache', [['auto', 'Auto'], ['de', 'Deutsch'], ['en', 'English']], spracheGewaehlt());
  const theme = segmente('theme', [['system', 'System'], ['hell', 'Hell'], ['dunkel', 'Dunkel']], g.theme);
  // In der Android-App heißt die „Browser“-Erkennung „Handy“ (android.js, HandyErkennung)
  const handy = Boolean(androidSpracheKlasse());
  const quelle = segmente('sprachquelle', [['auto', 'Auto'], ['browser', handy ? 'Handy' : 'Browser'], ['server', 'Server']], g.sprachquelle, { onchange: () => quelleZeigen() });
  // Datenschutz der Erkennung und welche gerade gilt – die Antwort des Servers kann noch unterwegs sein
  const quelleText = () => (handy
    ? trf`Auto nimmt Whisper auf deinem Server, wenn er erreichbar ist, sonst die Erkennung des Handys ${androidSpracheOhneNetz() ? '(auf dem Gerät, auch ohne Netz)' : '(braucht auf diesem Handy Internet)'}.`
    : trf`Auto nimmt Whisper auf deinem Server, wenn er erreichbar ist, sonst die Erkennung des Browsers. ${BROWSER_DATENSCHUTZ}`)
    + trf` Gerade aktiv: ${{ server: 'Server (Whisper)', browser: handy ? 'Handy' : 'Browser' }[erkennungsquelle(quelle.wert || 'auto')] || 'keine Spracherkennung'}.`;
  const quelleFeld = feld('Spracherkennung', quelle, quelleText());
  const quelleZeigen = () => { const el = quelleFeld.querySelector('.feld-hinweis'); if (el) el.textContent = tr(quelleText()); };
  // KI-Deutung: ohne eigene Wahl an, sobald der Server sie meldet; der Status kommt mit derselben Abfrage
  let kiGewaehlt = false;
  const ki = h('input', { type: 'checkbox', checked: kiAn(g, kiStatus()), onchange: () => { kiGewaehlt = true; } });
  const kiInfo = h('span');
  const kiZeigen = () => {
    const st = kiStatus();
    kiInfo.textContent = tr(trf`KI: ${kiStatusText(st, syncAktiv())}. `);
    if (!kiGewaehlt) ki.checked = kiAn(g, st);
  };
  kiZeigen();
  piSpracheAbfragen().then(() => { quelleZeigen(); kiZeigen(); });
  const ausgabe = h('input', { type: 'checkbox', checked: g.sprachausgabe, disabled: !sprachausgabeVerfuegbar() });
  const ton = h('input', { type: 'checkbox', checked: g.signalton });
  const hintergrundSprache = h('input', { type: 'checkbox', checked: g.sprachHintergrund !== false });
  const vib = h('input', { type: 'checkbox', checked: vibrationAn(), disabled: !vibrationVerfuegbar(), onchange: () => { if (vib.checked) try { navigator.vibrate(MUSTER.kurz); } catch { /* ohne Vibration */ } } });
  // Wetter: aus, bis man es einschaltet; beim ersten Einschalten erklärt ein Hinweis, was gesendet wird
  const wetter = h('input', { type: 'checkbox', checked: Boolean(g.wetter), onchange: async () => {
    if (!wetter.checked || geraet().wetterHinweis) return;
    const ja = await dialog({
      titel: 'Wetter abrufen?',
      text: 'Die Koordinaten des Standes werden an open-⁠meteo.com gesendet (auf etwa 1 km gerundet), um die Vorhersage zu laden. Wie bei jedem Abruf im Internet sieht open-⁠meteo dabei auch die IP-Adresse dieses Geräts. Sonst nichts – keine Namen, keine Völker.',
      knoepfe: [{ text: 'Abbrechen', wert: false }, { text: 'Einschalten', wert: true, primaer: true }],
    });
    if (ja) await geraetSpeichern({ wetterHinweis: true });
    else wetter.checked = false;
  } });
  // Android-App: tägliche Erinnerung an fällige Aufgaben
  const erinnerung = h('input', { type: 'checkbox', checked: g.erinnerung === true });
  const erinnerungZeit = h('select', { 'aria-label': 'Uhrzeit der Erinnerung' },
    Array.from({ length: 16 }, (_, i) => `${String(i + 6).padStart(2, '0')}:00`).map((z) => h('option', { value: z }, trf`${z} Uhr`)));
  erinnerungZeit.value = g.erinnerungZeit || '08:00';
  const erinnerungProbe = async () => {
    if (!androidBenachrichtigungErlaubt() && !(await androidBenachrichtigungAnfragen())) {
      toast('Benachrichtigungen sind nicht erlaubt: Android-Einstellungen → Apps → HiveWhisper → Benachrichtigungen.', { dauer: 8000 });
      return;
    }
    // Mit der aktuellen Liste, auch wenn die Erinnerung noch aus ist; danach wieder wie gespeichert
    androidErinnerungenMelden({ an: true, zeit: erinnerungZeit.value, aufgaben: alle('aufgaben'), voelker: alle('voelker') });
    const n = androidErinnerungJetzt();
    erinnerungenMelden();
    toast(n ? 'Erinnerung gezeigt – schau in die Benachrichtigungen.' : 'Heute ist keine Aufgabe fällig – dann kommt auch keine Erinnerung.', { dauer: 6000 });
  };
  const erinnerungGruppe = !androidApp() ? null : androidErinnerungMoeglich()
    ? gruppe('Erinnerung aufs Handy',
      h('label.haken-zeile', erinnerung, h('span', h('strong', 'Tägliche Erinnerung: '), 'einmal am Tag eine Benachrichtigung mit allen fälligen Aufgaben')),
      feld('Uhrzeit', erinnerungZeit),
      h('p.feld-hinweis', 'Die Erinnerung kennt die Aufgaben vom letzten Öffnen der App. Was am PC neu dazukommt, erscheint, nachdem die App auf dem Handy einmal offen war.'),
      h('div.knopfreihe', knopf('Probe-Erinnerung', erinnerungProbe, { icon: 'aufgaben' })))
    : gruppe('Erinnerung aufs Handy', h('div.hinweis', icon('info', 20), h('p', 'Für Erinnerungen braucht es die neue Android-App (ab Version 1.1.0).')));
  const fallbackHinweis = g.sprachFallback === 'pi'
    ? h('div.hinweis', icon('info', 20), h('p', 'Die Browser-Erkennung war auf diesem Gerät nicht nutzbar, „Automatisch“ nutzt deshalb den Server. Speichern probiert den Browser wieder.'))
    : null;

  const speichern = async () => {
    await betriebSpeichern({
      imkerName: name.value.trim(), anschrift: anschrift.value.trim(), registriernummer: reg.value.trim(),
      einfuetterungZiel: Number(ziel.value) || 0, veterinaeramt: vet.value.trim(), bienensachverstaendiger: bsv.value.trim(),
    });
    await geraetSpeichern({ theme: theme.wert || 'system', sprachquelle: quelle.wert || 'auto', sprachFallback: null, sprachausgabe: ausgabe.checked, signalton: ton.checked, sprachHintergrund: hintergrundSprache.checked,
      ...(kiGewaehlt ? { ki: ki.checked } : {}) });
    if (vib.checked !== vibrationAn()) await geraetSpeichern({ vibration: vib.checked });
    if (wetter.checked !== wetterAn()) await geraetSpeichern({ wetter: wetter.checked });
    if (androidErinnerungMoeglich()) {
      let an = erinnerung.checked;
      // Erst einschalten, wenn Android Benachrichtigungen erlaubt
      if (an && !androidBenachrichtigungErlaubt() && !(await androidBenachrichtigungAnfragen())) {
        an = false;
        toast('Ohne Erlaubnis für Benachrichtigungen bleibt die Erinnerung aus: Android-Einstellungen → Apps → HiveWhisper → Benachrichtigungen.', { dauer: 8000 });
      }
      await geraetSpeichern({ erinnerung: an, erinnerungZeit: erinnerungZeit.value });
      erinnerungenMelden();
    }
    // Andere Sprache: neu laden, damit alle Ansichten sie übernehmen
    if (spracheWaehlen(sprachwahl.wert || 'auto')) { location.hash = '/mehr'; location.reload(); return; }
    toast('Einstellungen gespeichert');
    vibrieren('doppelt');
    if (ausgabe.checked && !g.sprachausgabe) sprechen('Freihand-Modus ist an.');
    zurueck('/mehr');
  };
  theme.addEventListener('click', () => themeAnwenden(theme.wert || 'system'));

  return {
    titel: 'Einstellungen',
    zurueck: '/mehr',
    inhalt: h('form.formular', { onsubmit: (e) => { e.preventDefault(); speichern(); } },
      gruppe('Imkerei (für das Bestandsbuch)', feld('Name', name), feld('Anschrift', anschrift), feld('Registriernummer', reg, 'Nummer aus der Registrierung beim Veterinäramt bzw. der Tierseuchenkasse.')),
      gruppe('Völkerführung', feld('Ziel Einfütterung je Volk (kg)', ziel, 'Ab August erinnert die App, bis diese Menge seit dem 1. Juli gefüttert ist. 0 schaltet den Hinweis ab.')),
      erinnerungGruppe,
      gruppe('Wetter je Stand',
        h('label.haken-zeile', wetter, h('span', h('strong', 'Wetter abrufen: '), 'Flugwetter und Behandlungsfenster für Stände mit Koordinaten')),
        h('p.feld-hinweis', 'Sendet die Koordinaten der Stände (gerundet) an open-⁠meteo.com, dabei sieht der Dienst auch die IP-Adresse des Geräts. Die letzte Vorhersage bleibt auf diesem Gerät, auch ohne Netz.')),
      gruppe('Kontakte für den Notfall', feld('Veterinäramt', vet), vetGeaendertHinweis(), feld('Bienensachverständige/r', bsv)),
      gruppe('Sprache',
        quelleFeld,
        h('label.haken-zeile', hintergrundSprache, h('span', h('strong', 'Im Hintergrund erkennen (Server): '), 'nach dem Sprechen gleich weiter – Whisper erkennt nebenbei, ohne Netz sobald der Server wieder erreichbar ist. Übernehmen im Sprach-Fenster.')),
        h('label.haken-zeile', ausgabe, h('span', h('strong', 'Freihand-Modus: '), 'Ergebnis vorlesen und per „ja“ / „nein“ bestätigen')),
        h('label.haken-zeile', ki, h('span', h('strong', 'Mit KI verstehen (Server): '), 'die Nachricht zusätzlich auf deinem Server deuten lassen')),
        h('p.feld-hinweis', kiInfo, 'Die Regeln der App antworten sofort; die KI prüft daneben (bis zu 1–2 Minuten) und zeigt Unterschiede. Der Text geht nur an deinen eigenen Server.'),
        h('label.haken-zeile', ton, h('span', 'Signalton beim Zuhören')),
        h('label.haken-zeile', vib, h('span', h('strong', 'Vibration: '), vibrationVerfuegbar() ? 'kurz bei erkannt, doppelt bei gespeichert, lang bei Fehler' : 'auf diesem Gerät nicht verfügbar')),
        fallbackHinweis),
      gruppe('Darstellung', feld('Sprache der App', sprachwahl, 'Gilt auch für Sprachbefehle und Diktat.'), feld('Farbschema', theme)),
      istStandalone() ? null : gruppe('App auf dem Startbildschirm', installPlatz(installHinweis))),
    leiste: h('div.formular-leiste', h('div.formular-leiste-innen', knopf('Speichern', speichern, { art: 'btn-primaer', icon: 'haken' }))),
    formular: true,
  };
}

// ---------------------------------------------------------------------------
// Router & Gerüst
// ---------------------------------------------------------------------------

function aufloesen(route) {
  const t = route.split('?')[0].split('/').filter(Boolean);
  // Wer den Standrundgang verlässt (Zurück, Tab, Sprachbefehl), beendet dessen Ablauf und gibt den Bildschirm frei
  if (t[0] !== 'rundgang') rundgangVerlassen();
  switch (t[0]) {
    case 'voelker': return { ...ansichtVoelker(), tab: 'voelker' };
    case 'volk': return { ...(t[2] === 'bearbeiten' ? volkFormular(t[1]) : ansichtVolk(t[1])), tab: 'voelker' };
    case 'volk-neu': return { ...volkFormular(null), tab: 'voelker' };
    case 'qr': return { ...ansichtQr(t[1], route.split('?')[1] || ''), tab: 'voelker' };
    case 'qr-druck': return { ...ansichtQrDruck(t[1], t[2]), tab: 'mehr' };
    case 'rundgang': return { ...ansichtRundgang(t[1], t[2], { freihand: /(?:^|&)freihand\b/.test(route.split('?')[1] || '') }), tab: 'voelker' };
    case 'erfassen': return { ...eintragFormular({ typ: t[1], volkId: t[2] }), tab: 'voelker' };
    case 'eintrag': return { ...eintragFormular({ eintragId: t[1] }), tab: 'voelker' };
    case 'aufgaben': return { ...ansichtAufgaben(), tab: 'aufgaben' };
    case 'bienenjahr': return { ...ansichtBienenjahr(t[1]), tab: 'mehr' };
    case 'mehr': return { ...ansichtMehr(), tab: 'mehr' };
    case 'nachbearbeiten': return { ...ansichtNachbearbeiten(), tab: 'mehr' };
    case 'gesundheit': return { ...ansichtGesundheit(), tab: 'mehr' };
    case 'bestandsbuch': return { ...ansichtBestandsbuch(), tab: 'mehr' };
    case 'auswertung': return { ...ansichtAuswertung(), tab: 'mehr' };
    case 'staende': return { ...ansichtStaende(), tab: 'mehr' };
    case 'sprache': return { ...ansichtSprache(), tab: 'mehr' };
    case 'daten': return { ...ansichtDaten(), tab: 'mehr' };
    case 'einstellungen': return { ...ansichtEinstellungen(), tab: 'mehr' };
    default: return { ...ansichtHeute(), tab: 'heute' };
  }
}

let letzteRoute = null;
let aktuelleAnsicht = null;
// Eingaben in der aktuellen Ansicht, die beim Neuzeichnen verloren gingen (z. B. Server-Adresse unter Daten)
let eingabeOffen = false;

function zeichnen() {
  if (zustand.aufraeumen) zustand.aufraeumen();
  const route = zustand.route;
  let v;
  try {
    v = aufloesen(route);
  } catch (err) {
    console.error(err);
    v = { titel: 'Fehler', inhalt: h('div.hinweis.hinweis-gefahr', icon('warnung', 20), h('p', trf`Diese Ansicht konnte nicht angezeigt werden: ${err.message}`)), tab: 'heute', zurueck: '/heute' };
  }
  aktuelleAnsicht = v;
  eingabeOffen = false;
  document.title = tr(v.titel && v.titel !== 'Heute' ? `${v.titel} · HiveWhisper` : 'HiveWhisper · Imker-App');
  if (v.kopfVolk || v.kopfZusatz) kopfTitelSetzen(v.kopfTitel || v.titel, v.kopfVolk, v.kopfZusatz, { kompakt: v.kopfKompakt });
  else kopfTitelSetzen(v.titel || '');
  const zk = $('#zurueck');
  zk.hidden = !v.zurueck;
  zk.onclick = () => zurueck(v.zurueck);
  $('#inhalt').replaceChildren(v.inhalt);
  $('#leiste').replaceChildren(...(v.leiste ? [v.leiste] : []));
  tabellenRaender();
  document.body.classList.toggle('formular-seite', Boolean(v.formular));
  document.body.classList.toggle('seite-heute', v.tab === 'heute' && !v.zurueck);
  document.body.classList.toggle('seite-willkommen', Boolean(v.willkommen));
  mikroAnzeigen({ modus: zustand.diktatUmschalten ? 'diktat' : 'befehl', hoert: false });
  for (const tab of document.querySelectorAll('.tab')) {
    if (tab.dataset.tab === v.tab) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  tabZahlen();
  if (route !== letzteRoute) {
    window.scrollTo(0, 0);
    letzteRoute = route;
  }
  kopfSchatten();
  erinnerungenMelden();
}

// Android-App: offene Aufgaben und Einstellung für die tägliche Erinnerung an Android geben (nur bei Änderungen)
function erinnerungenMelden(g = geraet()) {
  if (!androidApp()) return;
  androidErinnerungenMelden({ an: g.erinnerung === true, zeit: g.erinnerungZeit || '08:00', aufgaben: alle('aufgaben'), voelker: alle('voelker'),
    zugang: syncAktiv() ? syncEinstellungen() : null });
}

// Breite Tabellen: ausgeblendeter Rand zeigt, auf welcher Seite noch Spalten folgen
function tabellenRaender() {
  for (const r of document.querySelectorAll('#inhalt .tabelle-rahmen')) {
    const pruefen = () => {
      r.dataset.mehrRechts = String(r.scrollLeft + r.clientWidth < r.scrollWidth - 2);
      r.dataset.mehrLinks = String(r.scrollLeft > 2);
    };
    r.addEventListener('scroll', pruefen, { passive: true });
    requestAnimationFrame(pruefen);
  }
}

// Kopfleiste bekommt beim Scrollen eine Trennlinie (auf „Heute“ ist sie oben bewusst unsichtbar)
function kopfSchatten() {
  document.body.classList.toggle('gescrollt', window.scrollY > 4);
}

function tabZahlen() {
  const t = heute();
  const n = alle('aufgaben').filter((a) => !a.erledigt && a.faellig && a.faellig <= t).length + sprachNachrichtenOffen();
  const el = $('#tab-zahl-aufgaben');
  el.textContent = tr(n > 99 ? '99+' : String(n));
  el.hidden = n === 0;
}

// Sprachnachrichten: erkannte zählen bei den Aufgaben mit (dort werden sie bearbeitet), wartende stehen im Namen des Mikrofons
function sprachZahl() {
  const w = sprachNachrichtenWartend();
  $('#mikro').setAttribute('aria-label', tr(trf`Sprachbefehl (Taste M)${w ? trf` · ${w} Sprachnachricht${w === 1 ? '' : 'en'} wartend` : ''}`));
  tabZahlen();
}

function syncAnzeige(st = syncStatus()) {
  const k = $('#sync-knopf');
  k.dataset.zustand = st.zustand;
  k.title = tr(st.text);
  k.setAttribute('aria-label', tr(trf`Abgleich: ${st.text}`));
}

function geruestVerdrahten() {
  for (const el of document.querySelectorAll('[data-icon]')) el.replaceWith(icon(el.dataset.icon, el.closest('.tab-mikro') ? 28 : 24));
  for (const tab of document.querySelectorAll('.tab')) {
    tab.addEventListener('click', () => gehe(tab.dataset.ziel));
  }
  $('#mikro').addEventListener('click', mikroTippen);
  // Sprachnachrichten aus dem Hintergrund: Zahl am Mikrofon, kurze Meldung, wenn welche erkannt sind
  window.addEventListener('sprachwarte', (e) => {
    sprachZahl();
    diktateAnlegen().catch(() => {});
    const neu = (e.detail && e.detail.neuErkannt) || 0;
    // Aufgaben neu zeichnen (dort stehen sie), aber kein offenes Formular und keine angefangene Eingabe überschreiben
    const aufAufgaben = /^#\/aufgaben/.test(location.hash);
    if (aufAufgaben && !(aktuelleAnsicht && aktuelleAnsicht.formular) && !eingabeOffen && !sprachPanelOffen()) zeichnen();
    if (neu && !sprachPanelOffen()) {
      toast(neu === 1 ? 'Sprachnachricht erkannt – unter Aufgaben bearbeiten.' : trf`${neu} Sprachnachrichten erkannt – unter Aufgaben bearbeiten.`,
        aufAufgaben ? { dauer: 6000 } : { aktion: 'Ansehen', beiAktion: () => gehe('/aufgaben'), dauer: 8000 });
    }
  });
  sprachwarteLaden();
  $('#sync-knopf').addEventListener('click', async () => {
    if (!syncEinstellungen().url) { gehe('/daten'); return; }
    const r = await synchronisieren();
    toast(r.ok ? trf`Abgeglichen: ${r.text}` : r.text);
  });
  beiStatus(syncAnzeige);
  syncAnzeige();
  window.addEventListener('scroll', kopfSchatten, { passive: true });

  // Daten von außen (Abgleich, Import, anderer Tab) → Ansicht auffrischen, aber kein offenes Formular
  // und keine angefangenen Eingaben überschreiben
  $('#inhalt').addEventListener('input', () => { eingabeOffen = true; });
  const frei = () => !(aktuelleAnsicht && aktuelleAnsicht.formular) && !eingabeOffen && !sprachPanelOffen();
  chargeAbgleichStarten();
  beobachten(({ art, sammlung, datensatz }) => {
    // Neue Nummer des Veterinäramts von außen: Hinweis auf Heute und in den Notfallkarten
    if (art === 'extern') vetNummerPruefen().then((v) => { if (v && frei()) zeichnen(); }).catch(() => {});
    if (art === 'extern' && frei()) zeichnen();
    else tabZahlen();
    // Gedeutete Diktate vom Server: gut Verstandenes selbst berichtigen
    if (art === 'extern') { selbstPlanen(() => { if (frei()) zeichnen(); else tabZahlen(); }); diktateAnlegen().catch(() => {}); }
    // Schon gedeutet, bevor gespeichert wurde: erst nach der Zeit für „Rückgängig“ berichtigen
    if (sammlung === 'diktate' && art === 'geaendert' && datensatz.nachrichtId && datensatz.status === 'gedeutet') selbstPlanen(() => { if (frei()) zeichnen(); else tabZahlen(); }, RUECKGAENGIG_MS + 500);
  });

  // Tastenkürzel am PC: Leertaste halten nicht nötig – „M“ öffnet das Mikrofon
  document.addEventListener('keydown', (e) => {
    if (e.key === 'm' && !e.ctrlKey && !e.metaKey && !e.altKey && !/input|textarea|select/i.test(document.activeElement.tagName)
      && (zustand.diktatUmschalten || !(aktuelleAnsicht && aktuelleAnsicht.formular)) && !sprachPanelOffen() && !scannerOffen() && $('#dialog-wurzel').hidden) {
      e.preventDefault();
      mikroTippen();
    }
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => themeAnwenden());
}

// Mikrofon in der Tab-Leiste: im Eintragsformular das Freihand-Diktat, sonst ein Sprachbefehl
function mikroTippen() {
  if (zustand.diktatUmschalten) { zustand.diktatUmschalten(); return; }
  sprachPanelOeffnen({ volkId: aktuelleAnsicht && aktuelleAnsicht.volkId });
}

function serviceWorker() {
  if (!('serviceWorker' in navigator) || window.IMKER_VORSCHAU) return;
  try {
    let vorher = navigator.serviceWorker.controller;
    const imFormular = () => Boolean(aktuelleAnsicht && aktuelleAnsicht.formular);
    let gewuenscht = false;
    let neuGeladen = false;
    const neuLaden = () => { if (!neuGeladen) { neuGeladen = true; location.reload(); } };
    // Dauerhaftes Band statt Toast: bleibt stehen, bis neu geladen wird
    const band = () => {
      if (document.getElementById('update-band')) return;
      $('#inhalt').before(h('div.hinweis.update-band.nicht-drucken', { id: 'update-band', role: 'status' },
        icon('info', 20), h('p', 'Neue Version bereit – jetzt neu laden'),
        knopf('Neu laden', async () => {
          if (imFormular() && !(await bestaetigen('Jetzt neu laden?', 'Nicht gespeicherte Eingaben in diesem Formular gehen verloren.', { ja: 'Neu laden' }))) return;
          gewuenscht = true;
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && reg.waiting) reg.waiting.postMessage('aktivieren');
          else neuLaden();
        }, { art: 'btn-primaer' })));
    };
    navigator.serviceWorker.register('sw.js').then((reg) => {
      const pruefen = () => { if (reg.waiting && navigator.serviceWorker.controller) band(); };
      pruefen();
      reg.addEventListener('updatefound', () => {
        const neu = reg.installing;
        if (neu) neu.addEventListener('statechange', () => { if (neu.state === 'installed') pruefen(); });
      });
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
    // Neue Version aktiv (auch aus einem anderen Fenster): kein offenes Formular zerstören
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const ersteUebernahme = !vorher;
      vorher = navigator.serviceWorker.controller;
      if (ersteUebernahme && !gewuenscht) return;
      if (gewuenscht || !imFormular()) { neuLaden(); return; }
      band();
      window.addEventListener('hashchange', () => setTimeout(() => { if (!imFormular()) neuLaden(); }));
    });
  } catch { /* ohne Offline-Modus weiter */ }
}

// Dauerhaften Speicher einmalig anfordern, sobald es ein eigenes Volk gibt (auch aus Sicherung oder vom Server),
// und merken, dass Daten da waren
function speicherSchuetzen() {
  const anfordern = async () => {
    try { localStorage.setItem('imker-hatDaten', '1'); } catch { /* ohne Marker */ }
    if (geraet().speicherAngefragt) return;
    const ok = await speicherDauerhaftAnfordern();
    console.info(trf`Dauerhafter Speicher ${ok ? 'gewährt' : 'abgelehnt'}`);
    await geraetSpeichern({ speicherAngefragt: true, speicherDauerhaft: ok });
    speicherInfo = await speicherStatus();
  };
  if (alle('voelker').some((v) => !v.beispiel)) { anfordern(); return; }
  const weg = beobachten(({ art, sammlung, datensatz }) => {
    const eigenesVolk = art === 'extern' ? alle('voelker').some((v) => !v.beispiel) : sammlung === 'voelker' && art === 'neu' && datensatz && !datensatz.beispiel;
    if (eigenesVolk) { weg(); anfordern(); }
  });
}

// Leerer Bestand, obwohl hier schon Daten waren: Der Browser hat sie gelöscht.
// Grenze: Safari löscht nach 7 Tagen ohne Besuch (ITP) auch den localStorage samt Marker – dann bleibt
// der Hinweis aus. Dagegen helfen nur „Zum Home-Bildschirm“, Sicherungen und der Server.
// ---------------------------------------------------------------------------
// Wiederverbinden nach gelöschten Browserdaten (1.12.0)
// ---------------------------------------------------------------------------

function wiederverbindenKarte() {
  const zeile = h('p.klein', { style: { margin: 0 } }, 'Prüfe …');
  const pw = eingabe('kopplungPasswortNeu', '', { type: 'password', autocomplete: 'new-password', placeholder: 'mindestens 6 Zeichen' });
  const meldung = h('p.klein', { 'aria-live': 'polite', style: { margin: 0 } });
  const pruefen = () => kopplungPruefen().then((k) => {
    if (!k) { zeile.textContent = tr('Nur möglich, wenn die App direkt vom Server geöffnet wird.'); return; }
    zeile.textContent = tr(trf`Ohne Eingabe über Tailscale: ${k.konto ? 'ja, dieses Konto ist bekannt' : 'nein'} · Passwort: ${k.passwort ? 'festgelegt' : 'noch keins'}`);
  });
  const karte = h('div.karte.stapel',
    h('p', { style: { margin: 0 } }, 'Löschst du im Browser „Cookies und Websitedaten“, sind Verbindung und Einstellungen auf diesem Gerät weg. Die App verbindet sich dann beim nächsten Öffnen von selbst wieder – über dein Tailscale-Konto oder mit deinem eigenen Passwort. Deine Daten kommen vom Server zurück.'),
    zeile,
    feld('Eigenes Passwort zum Wiederverbinden', pw, 'Statt des langen Zugangsschlüssels. Der Server speichert nur eine Prüfsumme.'),
    h('div.knopfreihe.knopf-stapel',
      knopf('Passwort speichern', async () => {
        if (pw.value.length < 6) { meldung.textContent = tr('Das Passwort braucht mindestens 6 Zeichen.'); return; }
        const r = await passwortSetzen(pw.value);
        meldung.textContent = tr(r.ok ? 'Passwort gespeichert.' : r.text);
        if (r.ok) { pw.value = ''; toast('Passwort zum Wiederverbinden gespeichert'); pruefen(); }
      }, { art: 'btn-primaer', icon: 'schloss' })),
    meldung);
  pruefen();
  return karte;
}

async function passwortAbfragen(k, fehlerText = '') {
  const pw = eingabe('kopplungPasswort', '', { type: 'password', autocomplete: 'current-password' });
  const wahl = await dialog({
    titel: 'Wieder mit dem Server verbinden',
    text: trf`${fehlerText ? trf`${fehlerText} ` : ''}Die gespeicherte Verbindung ist weg (Browserdaten gelöscht?). Mit deinem Passwort verbindet sich die App wieder mit ${k.name} – deine Daten kommen zurück.`,
    inhalt: feld('Passwort', pw),
    knoepfe: [{ text: 'Später', wert: false }, { text: 'Verbinden', wert: () => pw.value, primaer: true }],
    fokusFeld: true,
  });
  if (!wahl) return false;
  const r = await wiederverbinden(k, wahl);
  if (r.ok) { await nachWiederverbinden(r); return true; }
  if (r.fehler === 'falsch') return passwortAbfragen(k, r.text);
  toast(r.text, { dauer: 8000 });
  return false;
}

async function nachWiederverbinden(r) {
  toast(trf`${r.text} Deine Daten werden geladen …`);
  const s = await synchronisieren();
  await geraetZurueckholen().catch(() => false);
  piSpracheAbfragen();
  neuZeichnen();
  toast(s.ok ? trf`${r.text} Deine Daten sind wieder da.` : trf`${r.text} ${s.text}`, { dauer: 6000 });
}

// Beim Start ohne Verbindung: Kommt die App vom eigenen Server, ohne Eingabe (Tailscale-Konto) oder mit Passwort wiederverbinden
async function wiederverbindenBeimStart() {
  if (syncAktiv() || kopplungAus() || window.IMKER_VORSCHAU) return false;
  const k = await kopplungPruefen();
  if (!k) return false;
  if (k.konto) {
    const r = await wiederverbinden(k);
    if (r.ok) { await nachWiederverbinden(r); return true; }
  }
  return k.passwort ? passwortAbfragen(k) : false;
}

async function datenVerlustPruefen() {
  let marker = null;
  try { marker = localStorage.getItem('imker-hatDaten'); } catch { return; }
  if (!marker || !istPersistent() || window.IMKER_VORSCHAU || rohdaten('voelker').length) return;
  const wahl = await dialog({
    titel: 'Deine Daten sind nicht mehr da',
    text: 'Der Browser hat die gespeicherten Daten gelöscht. Spiele eine Sicherung ein oder verbinde den Server, um sie zurückzuholen.',
    knoepfe: [{ text: 'Neu beginnen', wert: 'neu' }, { text: 'Server verbinden', wert: 'pi' }, { text: 'Sicherung einspielen', wert: 'sicherung', primaer: true }],
  });
  if (wahl === 'sicherung') sicherungEinspielenDialog();
  else if (wahl === 'pi') gehe('/daten');
  else if (wahl === 'neu') { try { localStorage.removeItem('imker-hatDaten'); } catch { /* ohne Marker */ } }
}

function fehlerAnzeigen() {
  const melden = (fehler) => {
    console.error(fehler);
    const text = fehler && fehler.message ? fehler.message : String(fehler);
    toast(fehler && fehler.name === 'SpeicherFehler' ? text : trf`Etwas ist schiefgelaufen: ${text}`, { dauer: 6000 });
  };
  window.addEventListener('unhandledrejection', (e) => melden(e.reason));
  // Ohne Fehlerobjekt (fremde Skripte, ResizeObserver) nur in der Konsole
  window.addEventListener('error', (e) => { if (e.error) melden(e.error); });
}

async function start() {
  fehlerAnzeigen();
  installierenVorbereiten();
  tastaturFreihalten();
  await initDb();
  try { await vetNummerPruefen(); } catch { /* Hinweis beim nächsten Abgleich */ }
  speicherInfo = await speicherStatus();
  themeAnwenden();
  if (window.IMKER_VORSCHAU && !alle('voelker').length) await beispieldatenLaden(heute());
  geruestVerdrahten();
  setzeZeichner(zeichnen);
  hashBeobachten();
  zustand.route = routeAusHash();
  zeichnen();
  fotosStarten();
  autoSyncStarten();
  selbstPlanen(() => { if (frei()) zeichnen(); else tabZahlen(); }, 3000);
  // Whisper auf dem Server bereit? Dann nimmt „Auto“ ihn statt der Browser-Erkennung
  piSpracheAbfragen();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') piSpracheAbfragen(); });
  serviceWorker();
  // Verknüpfung „Sprachbefehl“ vom Startbildschirm
  try {
    const p = new URLSearchParams(location.search);
    if (p.get('aktion') === 'sprache') {
      history.replaceState(null, '', location.pathname + location.hash);
      // Auch fremde Links und QR-Codes können so öffnen: nur das Panel, kein Mikrofon ohne Tippen
      sprachPanelOeffnen({ zuhoeren: false });
    }
  } catch { /* ohne Verknüpfung weiter */ }
  if (!istPersistent()) toast('Speichern nicht möglich: Dieser Browser blockiert die Datenbank (privates Fenster?).', { dauer: 8000 });
  speicherSchuetzen();
  // Erst wiederverbinden – gelingt das, kommen die Daten vom Server und die Frage nach der Sicherung entfällt
  wiederverbindenBeimStart().catch(() => false).then((ok) => { if (!ok) datenVerlustPruefen(); });
  // Android-App: nach dem Start (und dem Abgleich) die wöchentliche Sicherung aufs Handy
  if (androidApp()) setTimeout(() => { autoSicherungAndroid().catch(() => {}); }, 8000);
  if (syncAktiv()) geraetSichern(geraet()).catch(() => {});
}

start();
