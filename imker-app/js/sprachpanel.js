// Sprach-Panel: Befehl oder ganze Nachricht sprechen (oder tippen), Ergebnis prüfen, speichern oder ins Formular übernehmen.
// Gesprochen wird am Stück: Das Blatt hört über Pausen hinweg zu, bis „fertig“ (oder Stopp), und deutet dann alles.

import { h, icon, knopf, eingabe, textfeld, feld, toast, dialog, segmente, bestaetigen } from './ui.js';
import { alle, hole, speichere, loesche, beobachten } from './db.js';
import {
  addTage, formatDatum, relativesDatum, volkBezeichnung, wiedervorlagenFuer, durchsichtErledigt, varroaBewertung, AMPEL_TEXT, formatZahl, empfehlungenFuerVolk, vereinigenGesperrt,
  gewichtPlausibel, GEWICHT_MIN, GEWICHT_MAX, wiegenErledigt, dezimalLesen, zahlEingabe, ARZNEIMITTEL, wirkstoffZuMittel, VOLK_STATUS,
  chargeFehlt, chargeAusSprache,
} from './logik.js';
import { parseBefehl, BEISPIELE, nachrichtDeuten, endeAbtrennen, rueckfrageAntwort, faulbrutImText, antwortKlein, sofortWort, zurDeutung } from './englisch.js';
import { zahlenNormalisieren, notizLabel, nurImFormular, vorbereiten, BEHANDLUNGS_WORT, BEHANDELT_WORT, GEPLANT_WORT } from './sprachbefehle.js';
import { sprachtextKuerzen } from './nachricht.js';
import { zuhoeren, sprechen, signal, erkennungsquelle, zuhoerenErlaubt, piSpracheAbfragen, endeImText, whisperAufServer } from './sprache.js';
import { sprachwarteLaden, aufnahmeAblegen, sprachNachrichten, sprachNachrichtNochmal, jetztSenden, sprachNachrichtAusleihen, sprachNachrichtZurueck, sprachNachrichtErledigt } from './sprachwarte.js';
import { diktatZuNachricht, diktatVerknuepfen, nachrichtVerwerfen, tagVon, vergleichStempel } from './sprachdiktat.js';
import { vibrieren } from './haptik.js';
import { zustand, gehe, zurueck, geraet, heute, aktiveVoelker, beuteKachel, neuZeichnen } from './kern.js';
import { TYPEN, letzteBehandlungMit } from './formulare.js';
import { chargeAufgabenAnlegen, offeneChargeAufgaben, chargeEintragen, chargeMeldung, chargeDialog, CHARGE_GEMERKT } from './charge.js';
import { qrSymbol } from './qr.js';
import { kiStarten, kiAn, kiSelbstUmschalten, regelnSchwach } from './ki.js';
import { kiStatus, kiStatusMerken, syncAktiv } from './sync.js';
import { scannerOeffnen } from './scanner.js';
import { eintragSpeichern } from './sprachspeichern.js';
import { volkVorlage, volkNeuSatz, aktivMitNummer } from './volkneu.js';
import { volkDatenLabel, volkMitDaten } from './volkdaten.js';
import { ENGLISCH, ORT, tr, trf } from './i18n.js';

let offen = null;

const PFLICHT = {
  varroa: (f) => (f.milben === undefined ? 'die Milbenzahl' : tageFehlen(f) ? 'die Zahl der Tage' : null),
  fuetterung: (f) => (!(f.menge > 0) ? 'die Futtermenge' : null),
  ernte: (f) => (!(f.menge > 0) ? 'die Erntemenge' : null),
  // Die Charge darf fehlen: Eine Aufgabe fragt später danach (Bestandsbuch)
  behandlung: (f) => (f.art === 'biotechnisch' ? null : !f.mittel ? 'das Arzneimittel' : null),
  notiz: (f) => (!f.text ? 'der Notiztext' : null),
  gewicht: (f) => (gewichtPlausibel(f.kg) ? null : f.kg ? trf`ein Gewicht zwischen ${GEWICHT_MIN} und ${GEWICHT_MAX}\u00a0kg` : 'das Gewicht'),
};

const tageFehlen = (f) => !f.tage && (f.methode === 'gemuell' || f.methode === 'nachbehandlung');
const ohneCharge = (typ, f) => typ === 'behandlung' && chargeFehlt({ typ, ...f });
const chargeHinweis = () => h('div.hinweis', icon('info', 20), h('p', 'Charge fehlt – wird als Aufgabe gemerkt, du trägst sie später nach.'));

// Wie im Formular: Präparat, Charge, Bezugsquelle, Beleg … von der letzten Behandlung übernehmen.
// Nur ein Wirkstoff genannt → das zuletzt verwendete Präparat mit diesem Wirkstoff vorschlagen.
function behandlungVorbelegen(r) {
  if (r.typ !== 'behandlung' || r.felder.art === 'biotechnisch' || r.vorbelegt) return r;
  const f = { ...r.felder };
  const erkannt = [...(r.erkannt || [])];
  if (!f.mittel && f.wirkstoff) {
    const z = alle('eintraege').filter((e) => e.typ === 'behandlung' && e.mittel && e.wirkstoff === f.wirkstoff).sort((a, b) => (a.datum < b.datum ? 1 : -1))[0];
    if (z) { f.mittel = z.mittel; erkannt.push(trf`${z.mittel} (zuletzt verwendet)`); }
  }
  const vorher = f.mittel ? letzteBehandlungMit(f.mittel) : null;
  if (vorher) {
    const uebernommen = [];
    for (const k of ['charge', 'bezugsquelle', 'beleg', 'anwendung', 'anwender']) if (!f[k] && vorher[k]) { f[k] = vorher[k]; uebernommen.push(k); }
    // Übernommenes für das Bestandsbuch sichtbar (und im Freihand-Modus hörbar) machen
    if (uebernommen.includes('anwendung')) erkannt.push(trf`${f.anwendung} (von letzter Behandlung)`);
    if (uebernommen.includes('charge')) erkannt.push(trf`Charge ${f.charge} (von letzter Behandlung)`);
  }
  return { ...r, felder: f, erkannt, vorbelegt: true };
}

// Ids nach Volknummer sortiert (nicht in Datenbank-Reihenfolge)
const nachNummerIds = (ids) => ids.map((id) => hole('voelker', id)).filter(Boolean)
  .sort((a, b) => String(a.nummer).localeCompare(String(b.nummer), 'de', { numeric: true })).map((v) => v.id);

// Volk aus einer gesprochenen Antwort („Volk 2“, „zwei“, „Berta“)
function volkAusAntwort(antwort, voelker) {
  const t = ` ${zahlenNormalisieren(antwortKlein(antwort)).replace(/[.,!?;:]/g, ' ').replace(/\s+/g, ' ')} `;
  const nr = t.match(/ (\d+[a-z]?) /);
  if (nr) {
    const v = voelker.find((x) => String(x.nummer).toLowerCase() === nr[1]);
    if (v) return v;
  }
  return voelker.find((x) => x.name && t.includes(` ${x.name.toLowerCase()} `)) || null;
}

// Wort, mit dem ein Satz ohne Artangabe beim nächsten Volk der Reihe gedeutet wird
const TYP_WORT = { durchsicht: 'Durchsicht', varroa: 'Varroa', ernte: 'Ernte', notiz: 'Notiz', fuetterung: 'Fütterung', behandlung: 'Behandlung', gewicht: 'Gewicht' };
const NEIN = /^(?:nein|abbrechen|falsch|stopp|stop|verwerfen)\b/;

// Vorlesen: bei einer Notiz nicht „Notiz für …: Notiz: …“, sondern gleich den Inhalt
const vorleseListe = (r) => (r.erkannt || []).map((e) => (r.typ === 'notiz' ? e.replace(/^Notiz: /, '') : e)).map((x) => tr(x)).join(', ') || 'keine Angaben';

const volkListe = (ids) => {
  const vs = ids.map((id) => hole('voelker', id)).filter(Boolean).sort((a, b) => String(a.nummer).localeCompare(String(b.nummer), 'de', { numeric: true }));
  return vs.length > 1 ? trf`Völker ${vs.map((v) => v.nummer).map((x) => tr(x)).join(', ')}` : volkBezeichnung(vs[0]);
};

// Rückfrage im Ergebnis: Achtung-Hinweis im Design-System, optional mit Auswahl-Chips darunter
function frageHinweis(text, chips = []) {
  return h('div.hinweis.hinweis-achtung.sprach-frage', icon('warnung', 20),
    h('div.stapel', h('p', text), chips.length ? h('div.chips', chips) : null));
}

// Schwere eines erkannten Befunds – dieselbe Logik wie die Farben im Durchsicht-Formular:
// Schwarmzellen und weisellos sind Alarm (rot, „!“), Futter knapp, Platzmangel und schwache Beurteilung Achtung (orange).
const SCHWARMZELLEN = ['bestiftet', 'offen', 'verdeckelt'];
const ACHTUNG_LABELS = ['Futter knapp', 'braucht Platz', 'bösartig', 'nervös', 'Wabensitz laufend', 'Wabensitz flüchtig', 'starker Schwarmtrieb', 'Schwarmstimmung'];
function befundStufe(label, f) {
  if (label === 'weisellos' || label === 'Faulbrut-Verdacht') return 'gefahr';
  if (/^Weiselzellen/.test(label) && SCHWARMZELLEN.includes(f.weiselzellen)) return 'gefahr';
  if (ACHTUNG_LABELS.includes(label) || /^(Sanftmut|Wabensitz|Schwarmtrieb) [12]$/.test(label)) return 'achtung';
  return '';
}

// Alarmzeile über „Speichern“ – analog zur Varroa-Ampel, damit niemand an einem Alarm vorbei speichert
const ALARM_SATZ = {
  schwarmzellen: ['Schwarmstimmung', 'Ableger bilden oder Zellen brechen'],
  weisellos: ['Weisellos', 'Königin zusetzen oder vereinigen'],
};
const ALARM_WEISELLOS_FAULBRUT = ['Weisellos', 'bei Faulbrut-Verdacht nicht vereinigen, Veterinäramt entscheidet'];

// Alarm zur Durchsicht (Weisellos, Schwarmzellen) wie auf der Stockkarte → { kurz, tun } oder null
function alarmFuer(id, felder, datum) {
  const volk = hole('voelker', id);
  const probe = { ...felder, typ: 'durchsicht', volkId: id, datum };
  const treffer = volk ? empfehlungenFuerVolk(volk, [probe], datum).filter((e) => ALARM_SATZ[e.id]) : [];
  if (!treffer.length) return null;
  // Faulbrut-Verdacht (gesprochen oder offen von früher): nie zum Vereinigen raten
  const ohneVereinigen = treffer[0].id === 'weisellos' && (treffer[0].ohneVereinigen || vereinigenGesperrt(volk, alle('eintraege'), datum));
  const [kurz, tun] = ohneVereinigen ? ALARM_WEISELLOS_FAULBRUT : ALARM_SATZ[treffer[0].id];
  return { kurz, tun };
}
const alarmEl = ({ kurz, tun }, wer = '') => h('div.sprach-alarm', { role: 'alert' }, icon('warnung', 22), h('span', h('strong', trf`${wer}${kurz}`), trf` – ${tun}`));

// Varroa-Ampel wie im Formular (ohne Tagesangabe keine Bewertung) → Bewertung oder null
function ampelFuer(felder, datum) {
  if (felder.milben === undefined || tageFehlen(felder)) return null;
  const b = varroaBewertung({ datum, ...felder });
  return b.wert === null ? null : b;
}
// Kompakte Ampelfläche wie im Formular, damit niemand an der Ampel vorbei speichert
const ampelEl = (b) => h('div.ergebnis.ergebnis-kompakt', { 'data-stufe': b.stufe || '' },
  h('div.ergebnis-kopf',
    h('span.ergebnis-ampel', { 'aria-hidden': 'true' }, h('i.ampel-rot'), h('i.ampel-gelb'), h('i.ampel-gruen')),
    h('div.ergebnis-zahl', h('span.ergebnis-wert', formatZahl(b.wert, 2)), h('span.ergebnis-einheit', b.einheit))),
  b.stufe ? h('strong.ergebnis-stufe', icon(b.stufe === 'gruen' ? 'haken' : 'warnung', 20), h('span', trf`Ampel: ${AMPEL_TEXT[b.stufe]}`)) : null,
  b.stufe === 'rot' && b.empfehlung ? h('span.ergebnis-empfehlung', b.empfehlung) : null);
const ampelWorte = (b) => trf`${formatZahl(b.wert, 2)} ${b.einheit.replace('/', ' pro ')}${b.stufe ? trf`, ${AMPEL_TEXT[b.stufe]}` : ''}`;

// „Behandlung nötig“ (im Mehrfach-Pfad eine eigene Notiz neben der Varroa-Diagnose) → Erinnerung vorschlagen
const behandlungGeplant = (text) => { const t = vorbereiten(text || ''); return BEHANDLUNGS_WORT.test(t) && GEPLANT_WORT.test(t) && !BEHANDELT_WORT.test(t); };

export function sprachPanelOffen() {
  return Boolean(offen);
}

export function sprachPanelSchliessen() {
  if (offen) offen.schliessen();
}

// zuhoeren: false öffnet nur das Panel (Verknüpfung, Link) – zugehört wird erst nach einem Tippen aufs Mikrofon.
// erkannt: Volk aus dem QR-Scan – steht oben im Blatt, mit „Stockkarte öffnen“ statt Sprechen
// gesprochen: text ist erkannte Sprache (Sprachnachricht aus dem Hintergrund) – wird mit dem Eintrag gespeichert
// sprachNachricht: id der Sprachnachricht, die hier bearbeitet wird – gelöscht erst, wenn etwas gespeichert wurde
// aufgenommen: Zeit der Aufnahme – wird sie erst am nächsten Tag bearbeitet, gilt trotzdem der Tag am Stand
export function sprachPanelOeffnen({ volkId = null, text = null, zuhoeren: sofort = true, erkannt = null, gesprochen = false, sprachNachricht = null, aufgenommen = null } = {}) {
  if (offen) offen.schliessen();
  const wurzel = document.getElementById('sprach-wurzel');
  const g = geraet();
  const quelle = erkennungsquelle(g.sprachquelle);
  // Für das nächste Mal: ist Whisper auf dem Server (noch) bereit?
  piSpracheAbfragen();
  let hoerer = null;
  // Laufende ganze Nachricht: { teile, zwischen, abgeschlossen }
  let nachricht = null;
  let speichertGerade = false;
  // Mehrere Völker bei einer Art „je Volk“: die übrigen nacheinander, mit dem nächsten als Kontext
  let warteschlange = [];
  let kontext = null;
  let planenEl = null;
  // „Volk 10 bis 13 sind Ableger …, Buckfast“: Angaben für die Volkdaten, mit Haken abwählbar
  let volkDatenOffen = null;
  let volkDatenHaken = null;
  // KI-Deutung neben den Regeln: laufende Anfrage, Bestätigung, ob am Ergebnis schon etwas getan wurde
  let kiLauf = null;
  let kiUhr = null;
  let kiBestaetigt = false;
  // Diktat der gerade gedeuteten Nachricht: wird sie in mehreren Schritten gespeichert, bleibt es ein Diktat
  let diktatId = null;
  // Gerade gedeutet wird die Sprachnachricht selbst (nicht etwas, das danach im selben Fenster gesagt oder getippt wurde)
  let istNachricht = false;
  const tag = () => (istNachricht ? tagVon(aufgenommen) : heute());
  let beruehrt = false;
  // Eingetippt oder geändert: dann ersetzt auch eine KI-Deutung nach schwachem Regel-Ergebnis nichts mehr von selbst
  let bearbeitet = false;
  // Freihand: eine neue Vorlese-Runde (oder die KI) beendet das Warten der vorigen auf „ja“
  let vorleseNr = 0;
  const nachrichtText = text;
  const vorherFokus = document.activeElement;
  const hintergrund = [...document.querySelectorAll('main, header, nav')].filter((el) => !el.inert && !wurzel.contains(el));

  // Jede Sitzung hat ihren eigenen Hörer: Meldungen einer älteren Sitzung (Stopp und gleich wieder tippen)
  // ändern den Zustand nicht mehr. laufende: alle noch nicht beendeten, Schließen stoppt sie alle.
  const laufende = new Set();
  let letzte = null;
  const mikro = h('button.sprach-mikro', { type: 'button', 'aria-label': 'Zuhören starten', onclick: () => mikroTippen() }, icon('mikro', 34));
  // Beim Zuhören zeigt das Mikrofon ein Stopp-Quadrat – der Zustand ist auch ohne Farbe eindeutig
  const mikroSymbol = (hoert) => { mikro.dataset.hoert = String(hoert); mikro.replaceChildren(icon(hoert ? 'stopp' : 'mikro', hoert ? 30 : 34)); };
  // Zustand immer sichtbar unter dem Mikrofon: „Tippen zum Sprechen“, „Ich höre zu …“ oder „Verarbeite …“
  const status = h('span.sprach-status', { 'data-zustand': 'bereit' }, 'Tippen zum Sprechen');
  const statusSetzen = (z) => {
    status.dataset.zustand = z;
    status.textContent = tr({ bereit: 'Tippen zum Sprechen', hoert: 'Ich höre zu …', verarbeitet: 'Verarbeite …', fertig: 'Nochmal sprechen: Mikrofon tippen' }[z]);
    mikro.setAttribute('aria-label', tr(z === 'hoert' ? 'Zuhören beenden' : z === 'verarbeitet' ? 'Wird verarbeitet' : 'Zuhören starten'));
    mikro.setAttribute('aria-disabled', String(z === 'verarbeitet'));
  };
  const live = h('div.sprach-live', { 'aria-live': 'polite' });
  // QR-Aufkleber scannen: gleich neben dem Mikrofon, mit Handschuhen gut zu treffen
  const qrKnopf = h('button.btn.sprach-qr', { type: 'button', 'aria-label': 'QR-Aufkleber scannen', onclick: () => scannerOeffnen() }, qrSymbol(24), h('span', 'QR'));
  const erkanntText = h('strong.wachsen');
  const erkanntEl = erkannt && erkannt.volk ? h('div.sprach-erkannt', { role: 'status' },
    h('div.zeile-fest', beuteKachel(erkannt.volk, 'klein'), erkanntText),
    knopf('Stockkarte öffnen', () => gehe(`/volk/${erkannt.volk.id}`), { icon: 'buch' })) : null;
  // Mitschrift einer ganzen Nachricht: Erkanntes, das noch nicht Endgültige heller
  const mitschrift = h('p.sprach-mitschrift', { 'aria-live': 'polite' });
  const tipp = h('p.sprach-tipp');
  // Server: nach „fertig“ Gesagtes wird nicht gedeutet, bleibt aber sichtbar
  const abgeschnitten = h('p.sprach-tipp', { hidden: true });
  const abgeschnittenZeigen = (x) => { abgeschnitten.hidden = !x; abgeschnitten.textContent = tr(x ? trf`Nach „${x.wort}“ nicht ausgewertet: „${x.rest}“` : ''); };
  const ergebnis = h('div.sprach-ergebnis', { 'aria-live': 'polite' });
  for (const art of ['input', 'change', 'click']) ergebnis.addEventListener(art, () => { beruehrt = true; });
  for (const art of ['input', 'change']) ergebnis.addEventListener(art, () => { bearbeitet = true; });
  const inhalt = h('div.sprach-inhalt');
  // Lesen und Scrollen zählen auch: dann wird nicht mehr von selbst umgeschaltet
  for (const art of ['scroll', 'wheel', 'touchstart', 'pointerdown', 'keydown']) inhalt.addEventListener(art, () => { beruehrt = true; }, { passive: true });
  const kiZeile = h('div.ki-zeile', { hidden: true });
  const eingabeEl = eingabe('sprachbefehl', '', { placeholder: 'Befehl eintippen …', autocomplete: 'off', enterkeyhint: 'go' });
  const tippForm = h('form.tipp-zeile', { onsubmit: (e) => {
    e.preventDefault();
    if (eingabeEl.value.trim()) verarbeiten(eingabeEl.value.trim());
    else pfeilOhneText();
  } },
    eingabeEl, knopf('', null, { typ: 'submit', icon: 'weiter', label: 'Befehl ausführen' }));
  const beispiele = h('details.sprach-beispiele',
    h('summary.abschnitt-link', 'Beispiele für Sprachbefehle'),
    h('div.stapel', { style: { marginTop: '10px' } }, BEISPIELE.map((b) => h('div.stapel',
      h('span.abschnitt-titel', b.gruppe),
      h('ul.beispiel-liste', b.saetze.map((s) => h('li', h('button', { type: 'button', onclick: () => { eingabeEl.value = s; verarbeiten(s); } }, trf`„${s}“`))))))));

  // Aufbau: Kopf, scrollbarer Mittelteil (Mikrofon, Ergebnis, Beispiele), Eingabezeile immer sichtbar unten
  const blatt = h('div.sprach-blatt', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Sprachbefehl' },
    h('div.sprach-griff'),
    h('div.sprach-kopf', h('h2.wachsen', 'Sprachbefehl'), knopf('', () => schliessen(), { icon: 'x', label: 'Schließen', art: 'btn-leise' })),
    inhalt,
    h('div.sprach-fuss', tippForm));

  // Sprachnachrichten aus dem Hintergrund (sprachwarte.js): warten auf den Server oder auf „Übernehmen“
  const warteEl = h('section.sprach-warte', { 'aria-label': 'Sprachnachrichten', hidden: true });
  inhalt.append(h('div.sprach-mitte', erkanntEl, h('div.sprach-mikro-reihe', h('span'), mikro, qrKnopf), status, live, mitschrift, tipp, abgeschnitten),
    kiZeile, ergebnis, warteEl, beispiele);
  wurzel.replaceChildren(h('div.sprach-panel', h('div.sprach-schleier', { onclick: () => schliessen() }), blatt));
  wurzel.hidden = false;
  for (const el of hintergrund) el.inert = true;
  const taste = (e) => {
    if (e.key === 'Escape') schliessen();
    // Fokus bleibt im Blatt
    if (e.key === 'Tab') {
      const ziele = [...blatt.querySelectorAll('button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled && el.getClientRects().length);
      if (!ziele.length) return;
      const erstes = ziele[0];
      const letztes = ziele[ziele.length - 1];
      const a = document.activeElement;
      if (e.shiftKey && (a === erstes || !blatt.contains(a))) { e.preventDefault(); letztes.focus(); }
      else if (!e.shiftKey && (a === letztes || !blatt.contains(a))) { e.preventDefault(); erstes.focus(); }
    }
  };
  document.addEventListener('keydown', taste);
  // Seitenwechsel bei offenem Fenster (Zurück-Taste): schließt wie der Schließen-Knopf, Mikrofon aus
  const routeWechsel = () => schliessen();
  window.addEventListener('hashchange', routeWechsel);
  // Bildschirm aus oder App im Hintergrund: Mikrofon aus, das schon Gesagte wird gedeutet und bleibt stehen
  const sichtbarkeit = () => { if (document.visibilityState === 'hidden') { stopp(); for (const x of laufende) x.stopp(); } };
  document.addEventListener('visibilitychange', sichtbarkeit);
  // Bearbeitete Sprachnachricht: gespeichert ist, sobald hier ein Eintrag, eine Aufgabe, ein Volk oder ein Stand
  // neu angelegt oder geändert wurde
  let nachrichtGespeichert = false;
  const nachrichtNeu = { eintraege: [], aufgaben: [] };
  const nachrichtBeobachten = sprachNachricht ? beobachten(({ art, sammlung, datensatz }) => {
    if (art === 'neu' && nachrichtNeu[sammlung]) nachrichtNeu[sammlung].push(datensatz.id);
    if ((art === 'neu' || art === 'geaendert') && ['eintraege', 'aufgaben', 'voelker', 'staende'].includes(sammlung)) nachrichtGespeichert = true;
  }) : null;
  if (sprachNachricht) sprachNachrichtAusleihen(sprachNachricht);
  const warteGeaendert = () => warteZeigen();
  window.addEventListener('sprachwarte', warteGeaendert);
  sprachwarteLaden().then(warteZeigen);

  // Im Hintergrund erkennen: ganze Nachrichten gehen als Aufnahme in die Warteschlange, sobald ein Server eingerichtet
  // ist und Whisper hat (außer „Browser/Handy“ ist ausdrücklich gewählt). Rückfragen („Speichern?“) brauchen die Antwort sofort.
  const imHintergrund = () => g.sprachHintergrund !== false && g.sprachquelle !== 'browser' && whisperAufServer();

  // Erkannte Sprachnachricht deuten wie gesprochen (Karte zum Speichern); sie verlässt dabei die Liste
  function uebernehmen(n) {
    sprachPanelOeffnen({ volkId: n.volkId || null, text: n.text, zuhoeren: false, gesprochen: true, sprachNachricht: n.id, aufgenommen: n.zeit });
  }

  // Blauer Pfeil bei leerem Feld = abschicken: läuft die Aufnahme, wird sie beendet und geht in die Warteschlange
  // (aufnahmeWeg); wartende Nachrichten werden gleich gesendet. Bearbeitet wird später unter Aufgaben.
  // Danach schließt sich das Fenster: abgeschickt ist abgeschickt, weiter geht's in der App.
  function pfeilOhneText() {
    if (hoerer && nachricht && !nachricht.abgeschlossen && imHintergrund()) { nachSendenZu = true; stopp(); return; }
    if (hoerer) { stopp(); return; }
    const alleN = sprachNachrichten();
    if (alleN.some((n) => n.zustand === 'wartet')) { jetztSenden(); schliessen(); toast(ABGESCHICKT, { dauer: 5000 }); return; }
    if (alleN.length) { schliessen(); toast('Schon erkannt – steht unter Aufgaben zum Bearbeiten.', { dauer: 5000 }); return; }
    tipp.textContent = tr('Befehl eintippen oder aufs Mikrofon tippen.');
    eingabeEl.focus();
  }
  let nachSendenZu = false;
  const ABGESCHICKT = 'Abgeschickt – wird im Hintergrund erkannt, danach unter Aufgaben.';

  function warteZeigen() {
    if (offen !== ich) return;
    const alleN = sprachNachrichten();
    warteEl.hidden = !alleN.length;
    if (!alleN.length) { warteEl.replaceChildren(); return; }
    const wartend = alleN.filter((n) => n.zustand === 'wartet');
    const uhrzeit = (n) => new Date(n.zeit).toLocaleString(ORT, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
    const zustandText = (n) => ({ wartet: n.phase === 'pruefen' ? 'Verbindet …' : n.phase === 'senden' ? 'Wird erkannt …' : n.phase === 'android' ? 'Wird im Hintergrund gesendet' : 'Wartet auf den Server', erkannt: 'Erkannt', leer: 'Nichts erkannt', fehler: 'Abgelehnt' }[n.zustand]);
    const volkText = (n) => { const v = n.volkId && hole('voelker', n.volkId); return v ? trf` · Volk ${v.nummer}` : ''; };
    const loeschen = async (n) => {
      if (n.zustand !== 'leer' && !(await bestaetigen('Sprachnachricht löschen?', n.text ? trf`„${n.text.slice(0, 120)}“ wird nicht übernommen.` : 'Die Aufnahme wird nicht mehr erkannt.'))) return;
      await nachrichtVerwerfen(n.id);
    };
    const knoepfe = (n) => [
      n.zustand === 'erkannt' ? knopf('Bearbeiten', () => uebernehmen(n), { icon: 'stift' }) : null,
      n.zustand === 'fehler' ? h('button.chip', { type: 'button', onclick: () => sprachNachrichtNochmal(n.id) }, icon('sync', 18), 'Nochmal') : null,
      h('button.chip', { type: 'button', onclick: () => loeschen(n) }, icon('muell', 18), 'Löschen'),
    ].filter(Boolean);
    warteEl.replaceChildren(
      h('div.sprach-warte-kopf', h('h3.abschnitt-titel.wachsen', trf`Sprachnachrichten · ${alleN.length}`),
        wartend.length ? h('button.chip', { type: 'button', onclick: () => jetztSenden() }, icon('sync', 18), 'Jetzt senden') : null),
      h('ul.sprach-warte-liste', alleN.map((n) => h('li.sprach-warte-eintrag', { 'data-zustand': n.zustand },
        h('div.sprach-warte-zeile', h('strong.sprach-warte-zustand', zustandText(n)), h('span.sprach-warte-zeit', trf`${uhrzeit(n)}${volkText(n)}`)),
        n.text ? h('p.sprach-warte-text', trf`„${n.text.length > 220 ? trf`${n.text.slice(0, 220)} …` : n.text}“`) : null,
        n.fehler && n.zustand !== 'erkannt' ? h('p.feld-hinweis', n.fehler) : null,
        h('div.knopfreihe', ...knoepfe(n))))));
  }

  // Aufnahme fertig: in die Warteschlange, das Fenster ist gleich wieder frei. Auch nach dem Schließen oder bei
  // ausgeschaltetem Bildschirm wird sie aufgehoben – Gesagtes geht nicht verloren.
  function aufnahmeWeg(n, blob) {
    n.abgeschlossen = true;
    aufnahmeAblegen({ blob, volkId: kontext ? kontext.volkId : volkId })
      .catch(() => { if (offen === ich) tipp.textContent = tr('Die Aufnahme konnte auf diesem Gerät nicht gespeichert werden.'); });
    if (nachricht !== n || offen !== ich) return;
    if (nachSendenZu) { nachSendenZu = false; schliessen(); toast(ABGESCHICKT, { dauer: 5000 }); return; }
    mikroSymbol(false);
    statusSetzen('bereit');
    mitschrift.replaceChildren();
    tipp.textContent = tr('Abgeschickt – wird im Hintergrund erkannt, danach unter Aufgaben. Du kannst gleich weitersprechen.');
    vibrieren('kurz');
  }

  function schliessen() {
    kiAbbrechen();
    nachricht = null;
    stopp();
    // Auch Hörer älterer Sitzungen: nach dem Schließen ist das Mikrofon immer aus und startet nicht neu
    for (const x of laufende) x.stopp();
    wurzel.hidden = true;
    wurzel.replaceChildren();
    document.removeEventListener('keydown', taste);
    window.removeEventListener('hashchange', routeWechsel);
    document.removeEventListener('visibilitychange', sichtbarkeit);
    window.removeEventListener('sprachwarte', warteGeaendert);
    for (const el of hintergrund) el.inert = false;
    offen = null;
    // Nach offen = null: die Aufgaben-Ansicht zeichnet sich dann neu (app.js, Ereignis „sprachwarte“)
    if (sprachNachricht) {
      nachrichtBeobachten();
      if (nachrichtGespeichert) {
        sprachNachrichtErledigt(sprachNachricht).catch(() => {});
        diktatVerknuepfen(sprachNachricht, nachrichtNeu.eintraege, nachrichtNeu.aufgaben).catch(() => {});
      }
      else { sprachNachrichtZurueck(sprachNachricht); toast('Nicht gespeichert – die Sprachnachricht steht wieder unter Aufgaben.', { dauer: 5000 }); }
    }
    if (vorherFokus && vorherFokus.isConnected && typeof vorherFokus.focus === 'function') vorherFokus.focus();
  }

  function stopp() {
    const lief = Boolean(hoerer);
    if (hoerer) { hoerer.stopp(); hoerer = null; }
    mikroSymbol(false);
    // Ganze Nachricht: nach dem Stopp kommt noch das letzte Stück (beim Server die Erkennung), dann wird gedeutet
    if (lief && nachricht && !nachricht.abgeschlossen) { nachricht.wartet = true; statusSetzen('verarbeitet'); return; }
    if (status.dataset.zustand === 'hoert') statusSetzen(ergebnis.childElementCount ? 'fertig' : 'bereit');
  }

  // Solange eine gestoppte Nachricht noch ihr Ende oder die Server-Erkennung abwartet, startet ein Tipp nichts Neues –
  // sonst ginge sie verloren und der neue Hörer liefe verwaist weiter
  function mikroTippen() {
    if (nachricht && nachricht.wartet && !nachricht.abgeschlossen) {
      tipp.textContent = tr('Einen Moment – das Gesagte wird noch erkannt. Abbrechen: Fenster schließen.');
      return;
    }
    if (hoerer) stopp(); else hoeren();
  }

  // Startet zuhoeren() als eigene Sitzung; onEnde gibt hoerer nur frei, wenn es noch dieselbe Sitzung ist
  function hoererStarten(meiner, optionen) {
    laufende.add(meiner);
    hoerer = meiner;
    letzte = meiner;
    meiner.h = zuhoeren({ ...optionen, onEnde: () => { laufende.delete(meiner); if (hoerer === meiner) hoerer = null; optionen.onEnde(); } });
  }
  const neueSitzung = () => ({ h: null, stopp() { if (this.h) this.h.stopp(); } });

  // beiSatz: Antwort auf eine Rückfrage (ein Satz, wie bisher); ohne beiSatz eine ganze Nachricht
  function hoeren(beiSatz = null) {
    // Im Hintergrund (Bildschirm aus) nie das Mikrofon einschalten, auch nicht nach dem Vorlesen
    if (document.visibilityState === 'hidden') return;
    if (!quelle) {
      tipp.textContent = tr('Dieser Browser hat keine Spracherkennung. Tippe den Befehl unten ein – oder nutze das Mikrofon deiner Tastatur.');
      eingabeEl.focus();
      return;
    }
    stopp();
    if (!beiSatz || beiSatz === verarbeiten) kiAus();
    if (!beiSatz) { nachrichtHoeren(); return; }
    nachricht = null;
    // Bei einer Rückfrage („Speichern?“) bleibt das Ergebnis sichtbar
    if (beiSatz === verarbeiten) { ergebnis.replaceChildren(); mitschrift.replaceChildren(); }
    mikroSymbol(true);
    statusSetzen('hoert');
    live.textContent = tr('');
    tipp.textContent = tr('Zum Beispiel: „Durchsicht Volk 2, Königin gesehen, acht Waben“');
    // Kein Vibrieren beim Start: „kurz“ heißt „erkannt“, den Start meldet der Signalton
    if (g.signalton) signal(true);
    const meiner = neueSitzung();
    hoererStarten(meiner, {
      quelle: g.sprachquelle,
      onZwischen: (t) => { if (letzte === meiner && t) live.textContent = tr(t); },
      onStatus: (z) => { if (letzte === meiner) live.textContent = tr(z === 'erkennt' ? 'Wird erkannt …' : ''); },
      onSatz: (t) => { if (letzte !== meiner) return; live.textContent = tr(trf`„${t}“`); stopp(); if (beiSatz === verarbeiten) verarbeiten(t, { gesprochen: true }); else beiSatz(t); },
      onFehler: (m, code) => { if (letzte !== meiner) return; tipp.textContent = tr(m); if (code !== 'pi-ersatz' && code !== 'antippen') vibrieren('lang'); },
      onEnde: () => { if (letzte !== meiner || hoerer) return; mikroSymbol(false); if (status.dataset.zustand === 'hoert') statusSetzen(ergebnis.childElementCount ? 'fertig' : 'bereit'); },
    });
  }

  // Ganze Nachricht: zuhören über Pausen hinweg, Teile sammeln und live zeigen; „fertig“, „das war's“, „Ende“,
  // „speichern“ oder Stopp beenden – erst dann wird alles gedeutet. Jede Pause zählt als Satzende.
  function nachrichtHoeren() {
    ergebnis.replaceChildren();
    beispiele.open = false;
    const n = { teile: [], zwischen: '', abgeschlossen: false };
    nachricht = n;
    abgeschnittenZeigen(null);
    mitschrift.classList.remove('sprach-mitschrift-fertig');
    mikroSymbol(true);
    statusSetzen('hoert');
    live.textContent = tr('');
    mitschrift.replaceChildren();
    const hinweis = 'Sprich in Ruhe, Pausen sind kein Problem. Zum Schluss „fertig“ sagen oder Stopp tippen.';
    tipp.textContent = tr(hinweis);
    if (g.signalton) signal(true);
    const zeigen = () => {
      mitschrift.replaceChildren(...n.teile.map((x) => h('span', trf`${x} `)), ...(n.zwischen ? [h('span.sprach-mitschrift-zwischen', n.zwischen)] : []));
      mitschrift.scrollTop = mitschrift.scrollHeight;
    };
    const hinten = imHintergrund();
    hoererStarten(neueSitzung(), {
      quelle: hinten ? 'server' : g.sprachquelle,
      lang: true,
      ...(hinten ? { onAufnahme: (blob) => aufnahmeWeg(n, blob) } : {}),
      onZwischen: (t) => { if (nachricht !== n || n.abgeschlossen) return; n.zwischen = t; zeigen(); },
      onStatus: (z) => { if (nachricht === n && z === 'erkennt') { n.wartet = true; tipp.textContent = tr('Wird erkannt (Server) …'); statusSetzen('verarbeitet'); } },
      onRest: (sek) => {
        if (nachricht !== n || n.abgeschlossen) return;
        tipp.textContent = tr(trf`Aufnahme läuft (Server) · noch ${Math.floor(sek / 60)}:${String(sek % 60).padStart(2, '0')} · ${hinten ? 'Stopp oder blauen Pfeil tippen zum Abschicken.' : 'Stopp tippen, wenn du fertig bist.'}`);
      },
      onSatz: (t) => {
        if (nachricht !== n || n.abgeschlossen) return;
        n.zwischen = '';
        const { text, ende, wort, rest } = endeImText(t);
        if (text) n.teile.push(text);
        if (rest) n.abgeschnitten = { wort, rest };
        zeigen();
        // Kurzer Befehl als erster Satz („Öffne Volk 4“, „Zeige Aufgaben“): gleich ausführen
        if (ende || (n.teile.length === 1 && sofortBefehl(text))) abschliessen(n);
      },
      onFehler: (m, code, extra) => {
        if (nachricht === n) tipp.textContent = tr(m);
        if (code !== 'pi-ersatz' && code !== 'antippen') vibrieren('lang');
        // Erkennung auf dem Server fehlgeschlagen: die Aufnahme ist noch da und lässt sich erneut senden
        if (code === 'pi-fehler' && extra && extra.nochmal && nachricht === n) nochmalSenden(n, m, extra.nochmal);
      },
      onEnde: () => {
        n.wartet = false;
        // Ende einer älteren Sitzung: der aktuelle Hörer und die Anzeige bleiben unberührt
        if (nachricht !== n) return;
        if (!n.abgeschlossen) {
          // Mitten im Satz gestoppt: das zuletzt Gehörte zählt mit
          if (n.zwischen) { n.teile.push(endeAbtrennen(n.zwischen).text); n.zwischen = ''; }
          if (n.teile.some(Boolean)) { abschliessen(n); return; }
          if (tipp.textContent === hinweis) tipp.textContent = tr('');
        }
        if (hoerer) return;
        mikroSymbol(false);
        if (['hoert', 'verarbeitet'].includes(status.dataset.zustand)) statusSetzen(ergebnis.childElementCount ? 'fertig' : 'bereit');
      },
    });
  }

  function nochmalSenden(n, meldung, nochmal) {
    const senden = () => {
      ergebnis.replaceChildren();
      n.wartet = true;
      statusSetzen('verarbeitet');
      tipp.textContent = tr('Wird erkannt (Server) …');
      nochmal().finally(() => { n.wartet = false; }).then((text) => {
        if (nachricht !== n) return;
        const e = endeImText(text);
        if (e.rest) n.abgeschnitten = { wort: e.wort, rest: e.rest };
        if (e.text || e.rest) { n.teile.push(e.text); abschliessen(n); } else { tipp.textContent = tr('Auf der Aufnahme wurde nichts erkannt.'); statusSetzen('bereit'); }
      }).catch((err) => { if (nachricht === n) nochmalSenden(n, err.message, nochmal); });
    };
    statusSetzen('bereit');
    ergebnis.replaceChildren(frageHinweis(trf`${meldung} Die Aufnahme ist noch da.`, [h('button.chip', { type: 'button', onclick: senden }, icon('sync', 18), 'Erneut senden')]));
  }

  // Nur mit ausdrücklichem Befehlswort – „Volk 1“ oder „Heute“ vor einer Pause sind der Anfang einer Nachricht
  function sofortBefehl(text) {
    if (!/^(?:öffne|öffnen|zeige?|zeigen|gehe?|zurück|(?:starte?|beginne?|mache?) (?:den |einen )?(?:stand)?rundgang|(?:stand)?rundgang)(?=\s|$)/i.test(text.trim()) && !/^(?:qr|scan)/i.test(text.trim()) && !sofortWort(text)) return false;
    const r = parseBefehl(text, { voelker: alle('voelker'), heute: heute(), volkId, staende: alle('staende') });
    return ['navigiere', 'zurueck', 'scannen'].includes(r.aktion);
  }

  function abschliessen(n) {
    n.abgeschlossen = true;
    if (hoerer) { const x = hoerer; hoerer = null; x.stopp(); }
    mikroSymbol(false);
    // Jede Sprechpause als Satzende, damit die Teilsätze getrennt bleiben
    const teile = n.teile.map((x) => x.trim().replace(/[\s,;:–-]+$/, '')).filter(Boolean);
    const text = teile.map((x, i) => (i < teile.length - 1 && !/[.!?…]$/.test(x) ? trf`${x}.` : x)).join(' ');
    if (!text) { statusSetzen('bereit'); tipp.textContent = tr(''); } else verarbeiten(text, { gesprochen: true });
    if (n.abgeschnitten) abgeschnittenZeigen(n.abgeschnitten);
  }

  function verarbeiten(text, { gesprochen = false } = {}) {
    // Ein eingetippter Befehl beendet das Zuhören, sonst überschreibt die nächste Äußerung das Ergebnis
    if (nachricht && !nachricht.abgeschlossen) nachricht = null;
    stopp();
    kiAus();
    diktatId = null;
    istNachricht = Boolean(sprachNachricht && gesprochen && text === nachrichtText);
    abgeschnittenZeigen(null);
    statusSetzen('verarbeitet');
    const optionen = { voelker: alle('voelker'), heute: tag(), volkId: kontext ? kontext.volkId : volkId, staende: alle('staende') };
    let r = nachrichtDeuten(text, optionen);
    // Reihe „je Volk“: „acht Milben in zwei Tagen“ gilt für das nächste Volk und dieselbe Art
    if (kontext && !['erfassen', 'aufgabe', 'navigiere', 'zurueck', 'ableger', 'mehrere', 'volkNeu'].includes(r.aktion)) {
      const mitArt = parseBefehl(`${tr(TYP_WORT[kontext.typ] || '')} ${text}`, optionen);
      if (mitArt.aktion === 'erfassen') r = mitArt;
    }
    // Der erkannte Wortlaut wird mit dem Eintrag gespeichert (sprachtext)
    if (gesprochen) r = { ...r, sprachtext: sprachtextKuerzen(text), ...(r.diktatText !== undefined ? { diktatText: sprachtextKuerzen(r.diktatText) } : {}) };
    volkDatenOffen = r.volkDaten || null;
    volkDatenHaken = null;
    // Kurzes steht groß da, eine lange Nachricht in der Mitschrift
    const kurz = text.length <= 90;
    live.textContent = tr(kurz ? trf`„${text}“` : '');
    mitschrift.classList.toggle('sprach-mitschrift-fertig', !kurz);
    if (kurz) mitschrift.replaceChildren();
    else mitschrift.replaceChildren(h('span', trf`„${text}“`));
    tipp.textContent = tr('');
    eingabeEl.value = '';
    queueMicrotask(() => { if (status.dataset.zustand === 'verarbeitet') statusSetzen('fertig'); });
    // „Charge 4711“ ohne weiteren Inhalt: die offene Frage nach der Charge beantworten
    const chargeWert = kontext ? null : chargeAusSprache(zahlenNormalisieren(vorbereiten(zurDeutung(text))));
    const chargeOffen = chargeWert ? offeneChargeAufgaben().map((a) => [a, a.eintragIds.map((id) => hole('eintraege', id)).filter(chargeFehlt)]).filter(([, l]) => l.length) : [];
    if (chargeOffen.length) { chargeBeantworten(chargeWert, chargeOffen); return; }
    if (['navigiere', 'zurueck', 'aufgabe', 'erfassen'].includes(r.aktion) || (r.hinweis === 'volk-ohne-art' && r.volkIds && r.volkIds.length)) vibrieren(r.aktion === 'erfassen' && r.unbekannteVoelker && r.unbekannteVoelker.length ? 'lang' : 'kurz');
    if (r.aktion === 'navigiere') {
      schliessen();
      gehe(r.ziel);
      return;
    }
    if (r.aktion === 'zurueck') {
      schliessen();
      zurueck('/heute');
      return;
    }
    if (r.aktion === 'scannen') {
      vibrieren('kurz');
      scannerOeffnen();
      return;
    }
    // Wanderung: der Dialog „Völker umstellen“ öffnet vorbelegt, gespeichert wird erst dort
    if (r.aktion === 'wanderung' && !(r.unbekannteVoelker && r.unbekannteVoelker.length)) {
      vibrieren('kurz');
      schliessen();
      import('./wanderung.js').then((m) => m.wanderungDialog({ eingaben: { datum: r.datum, ids: r.volkIds, ziel: r.standId || '', anlass: '', zeugnis: '' } }));
      return;
    }
    // Ableger: der Dialog „Ableger bilden“ öffnet vorbelegt; Faulbrut-Warnung und Speichern liegen dort
    if (r.aktion === 'ableger' && !(r.unbekannteVoelker && r.unbekannteVoelker.length)) {
      const mutter = r.volkId ? hole('voelker', r.volkId) : null;
      if (!mutter || (mutter.status && mutter.status !== 'aktiv')) {
        const satz = mutter ? trf`${volkBezeichnung(mutter)} ist nicht mehr aktiv – aus welchem Volk soll der Ableger kommen?`
          : r.volkIds.length > 1 ? 'Bitte nur ein Muttervolk nennen, z. B. „Ableger aus Volk 2“.' : 'Aus welchem Volk? Zum Beispiel „Ableger aus Volk 2, drei Brutwaben“.';
        ergebnis.replaceChildren(h('div.hinweis.hinweis-achtung', icon('warnung', 20), h('p', satz)));
        vibrieren('lang');
        if (g.sprachausgabe) sprechen(satz);
        return;
      }
      vibrieren('kurz');
      schliessen();
      const eingaben = { anzahl: r.anzahl, brutwaben: r.brutwaben, futterwaben: r.futterwaben, standId: r.standId, beweiselung: r.beweiselung };
      import('./ableger.js').then((m) => m.ablegerDialog(mutter, { art: r.art, datum: r.datum, eingaben }));
      return;
    }
    // Neues Volk: gleich anlegen (ohne KI), mit „Rückgängig“ und „Bearbeiten“
    if (r.aktion === 'volkNeu') { volkNeuAnlegen(r); return; }
    if (r.aktion === 'volkDaten') { volkDatenZeigen(); return; }
    regelnZeigen(r);
    // Die KI deutet daneben; Wanderung und Ableger mit unbekanntem Volk und die Reihe „je Volk“ bleiben bei den Regeln
    if (!kontext && !['wanderung', 'ableger'].includes(r.aktion)) kiPruefen(r.volkDaten ? r.diktatText : text, r, optionen);
  }

  // Ein Volk wieder entfernen – nur, solange noch nichts für es gespeichert ist
  async function volkZuruecknehmen(v) {
    const belegt = alle('eintraege').some((e) => e.volkId === v.id) || alle('aufgaben').some((a) => a.volkId === v.id);
    if (belegt) { toast(trf`Volk ${v.nummer} hat schon Einträge – bitte auf der Stockkarte löschen`); vibrieren('lang'); return false; }
    await loesche('voelker', v.id);
    vibrieren('kurz');
    toast(trf`Volk ${v.nummer} wieder entfernt`);
    return true;
  }

  async function volkNeuAnlegen(r) {
    const vergeben = r.vorhanden || aktivMitNummer(alle('voelker'), r.volk.nummer);
    if (vergeben) {
      const satz = trf`Volk ${r.volk.nummer} gibt es schon. Nenne eine andere Nummer, zum Beispiel „Neues Volk ${volkVorlage(null, { voelker: alle('voelker'), heute: heute() }).nummer}“.`;
      ergebnis.replaceChildren(h('div.hinweis.hinweis-achtung', icon('warnung', 20), h('p', satz)));
      vibrieren('lang');
      if (g.sprachausgabe) sprechen(satz);
      return;
    }
    let v;
    try {
      v = await speichere('voelker', { ...r.volk, ...(r.sprachtext ? { sprachtext: r.sprachtext } : {}) });
    } catch (err) {
      console.error(err);
      toast('Nicht gespeichert – bitte erneut versuchen');
      vibrieren('lang');
      return;
    }
    vibrieren('doppelt');
    const satz = volkNeuSatz(r, alle('staende'));
    const zuruecknehmen = () => volkZuruecknehmen(v).then((ok) => { if (ok) { ergebnis.replaceChildren(); live.textContent = tr(trf`Volk ${v.nummer} entfernt.`); } })
      .catch(() => toast('Rückgängig ging nicht – bitte das Volk auf der Stockkarte löschen'));
    ergebnis.replaceChildren(h('div.karte.stapel',
      h('div.zeile-fest', beuteKachel(v), h('strong.wachsen', trf`Volk ${v.nummer} angelegt`)),
      r.erkannt.length ? h('div.erkannt-liste', r.erkannt.map((e) => h('span.pille.pille-honig', e))) : null,
      r.vermutet.length ? h('p.leise.klein', trf`Nicht genannt, übernommen: ${r.vermutet.map((x) => tr(x)).join(' · ')}`) : null,
      v.notiz ? h('p.klein', trf`Notiz: ${v.notiz}`) : null,
      h('div.knopfreihe',
        knopf('Stockkarte', () => { schliessen(); gehe(`/volk/${v.id}`); }, { icon: 'weiter' }),
        knopf('Bearbeiten', () => { schliessen(); gehe(`/volk/${v.id}/bearbeiten`); }, { icon: 'stift' }),
        knopf('Rückgängig', zuruecknehmen, { icon: 'zurueck' }))));
    if (g.sprachausgabe) sprechen(satz);
  }

  const volkDatenText = () => volkDatenOffen.map((d) => trf`${volkListe(d.volkIds)}: ${volkDatenLabel(d.felder)}`).map((x) => tr(x)).join(' · ');
  function volkDatenZeile() {
    if (!volkDatenOffen) return null;
    if (!volkDatenHaken) volkDatenHaken = h('input', { type: 'checkbox', checked: true });
    return h('label.haken-zeile.sprach-volkdaten', volkDatenHaken, h('span', h('strong', 'Volkdaten: '), volkDatenText()));
  }
  // Schreibt die Angaben in die Völker; die alten Stände kommen ins Protokoll (Rückgängig)
  async function volkDatenUebernehmen(protokoll) {
    if (!volkDatenOffen || (volkDatenHaken && !volkDatenHaken.checked)) return 0;
    let n = 0;
    for (const d of volkDatenOffen) {
      for (const id of d.volkIds) {
        const v = hole('voelker', id);
        if (!v) continue;
        protokoll.volkAlt = [...(protokoll.volkAlt || []), v];
        await speichere('voelker', volkMitDaten(v, d.felder));
        n += 1;
      }
    }
    volkDatenOffen = null;
    return n;
  }
  async function volkDatenZuruecknehmen(protokoll) {
    for (const v of (protokoll.volkAlt || []).slice().reverse()) await speichere('voelker', v);
  }
  // Nur Volkdaten, keine Einträge („Volk 3 ist ein Kunstschwarm“)
  function volkDatenZeigen() {
    const satz = trf`${volkDatenText()}. Übernehmen?`;
    const uebernehmen = async () => {
      if (speichertGerade) return;
      speichertGerade = true;
      const protokoll = { neu: [], erledigt: [] };
      try {
        const n = await volkDatenUebernehmen(protokoll);
        vibrieren('doppelt');
        toast(trf`${n === 1 ? 'Volkdaten' : trf`Daten von ${n} Völkern`} gespeichert`, { aktion: 'Rückgängig', dauer: 8000,
          beiAktion: () => volkDatenZuruecknehmen(protokoll).then(() => toast('Rückgängig: Volkdaten wie vorher')).catch(() => toast('Rückgängig ging nicht')) });
        if (g.sprachausgabe) sprechen('Gespeichert.');
        schliessen();
      } catch (err) {
        console.error(err);
        toast('Nicht gespeichert – bitte erneut versuchen');
        vibrieren('lang');
      } finally {
        speichertGerade = false;
      }
    };
    ergebnis.replaceChildren(h('div.karte.stapel',
      h('div.zeile-fest', icon('voelker', 28), h('strong.wachsen', 'Volkdaten')),
      h('p', volkDatenText()),
      h('div.sprach-aktionen', knopf('Übernehmen', uebernehmen, { art: 'btn-primaer', icon: 'haken' }),
        h('div.knopf-paar', knopf('Nochmal', () => hoeren(), { icon: 'mikro' }), knopf('Verwerfen', () => verwerfen(), { icon: 'x' })))));
    vibrieren('kurz');
    if (g.sprachausgabe) rueckfrage(satz, uebernehmen, () => verwerfen());
  }

  // „Volk 6 wiegt 30 Kilo“, Volk 6 gibt es noch nicht: auf Knopfdruck anlegen, dann gilt der Eintrag gleich für es
  // Legt die genannten, noch unbekannten Völker an. Rückgabe: die neuen Völker, null bei Fehler
  async function voelkerAnlegen(nummern) {
    const opt = { voelker: alle('voelker'), staende: alle('staende'), heute: tag(), volkId };
    const neu = [];
    try {
      for (const n of nummern) if (!aktivMitNummer(alle('voelker'), n)) neu.push(await speichere('voelker', volkVorlage(n, opt)));
    } catch (err) {
      console.error(err);
      toast('Nicht gespeichert – bitte erneut versuchen');
      vibrieren('lang');
      return null;
    }
    vibrieren('doppelt');
    if (neu.length) {
      toast(trf`${neu.map((v) => trf`Volk ${v.nummer}`).map((x) => tr(x)).join(', ')} angelegt – Königin und Herkunft auf der Stockkarte ergänzen`, {
        aktion: 'Rückgängig', dauer: 8000,
        beiAktion: async () => { for (const v of neu) await volkZuruecknehmen(v); },
      });
    }
    return neu;
  }
  async function unbekannteAnlegen(r, ids) {
    const neu = await voelkerAnlegen(r.unbekannteVoelker);
    if (!neu) return;
    erfassenZeigen({ ...r, volkIds: [...ids, ...neu.map((v) => v.id)], unbekannteVoelker: [] });
  }
  const anlegenChip = (r, ids) => h('button.chip', { type: 'button', onclick: () => unbekannteAnlegen(r, ids) }, icon('plus', 18),
    trf`${r.unbekannteVoelker.map((n) => trf`Volk ${n}`).map((x) => tr(x)).join(', ')} anlegen`);

  // Ergebnis der Regeln zeigen (auch beim Umschalten von „KI“ zurück auf „Regeln“)
  function regelnZeigen(r) {
    if (r.aktion === 'aufgabe') return aufgabeZeigen(r);
    if (r.aktion === 'mehrere') { vibrieren('kurz'); return mehrereZeigen(r); }
    if (r.aktion === 'erfassen') return erfassenZeigen(r);
    if (r.hinweis === 'volk-ohne-art' && r.volkIds && r.volkIds.length) return ohneArtZeigen(r);
    if (r.unbekannteVoelker && r.unbekannteVoelker.length) {
      const satz = trf`${unbekanntText(r.unbekannteVoelker)} Nenne ein vorhandenes Volk und die Art – oder sieh dir die Beispiele an.`;
      ergebnis.replaceChildren(h('div.hinweis.hinweis-achtung', icon('warnung', 20), h('p', satz)));
      vibrieren('lang');
      if (g.sprachausgabe) sprechen(satz);
      return;
    }
    ergebnis.replaceChildren(h('div.hinweis.hinweis-achtung', icon('warnung', 20),
      h('p', 'Das habe ich nicht verstanden. Nenne die Art (Durchsicht, Varroa, Fütterung, Ernte, Notiz, Erinnerung) und das Volk – oder sieh dir die Beispiele an.')));
    beispiele.open = true;
    if (g.sprachausgabe) sprechen('Das habe ich nicht verstanden.');
    vibrieren('lang');
  }

  // ---------------- KI-Deutung ----------------
  const stumm = (fn) => { const v = g.sprachausgabe; g.sprachausgabe = false; try { fn(); } finally { g.sprachausgabe = v; } };
  function kiZeigen(zustand, inhalt = []) {
    kiZeile.hidden = !zustand;
    kiZeile.dataset.zustand = zustand || '';
    kiZeile.replaceChildren(...inhalt);
  }
  function kiAbbrechen() {
    if (kiLauf) { kiLauf.abbrechen(); kiLauf = null; }
    clearInterval(kiUhr);
    kiUhr = null;
    if (kiZeile.dataset.zustand === 'laeuft') kiZeigen(null);
  }
  // Neues Diktat, Verwerfen: alles von der vorigen Deutung weg
  function kiAus() {
    kiAbbrechen();
    kiZeigen(null);
    kiBestaetigt = false;
    beruehrt = false;
    bearbeitet = false;
  }
  // Speichern: eine noch laufende Deutung zählt nicht mehr, umgeschaltet wird danach nicht mehr
  function kiFestlegen() {
    kiAbbrechen();
    const wahl = kiZeile.querySelector('.segmente');
    if (wahl) wahl.remove();
  }
  const kiLeise = (text) => kiZeigen('leise', [h('p.ki-leise', icon('info', 16), h('span', text))]);
  const KI_FEHLERTEXT = { 'ki-beschaeftigt': 'KI ist gerade beschäftigt – Regeln verwendet', 'ki-zeit': 'KI hat zu lange gebraucht – Regeln verwendet',
    'ki-zu-lang': 'Zu viel Text für die KI – Regeln verwendet' };

  function kiPruefen(text, r, optionen) {
    const st = kiStatus();
    // Deutet der Server die Diktate im Hintergrund, bleibt es am Stand bei den Regeln: kein Warten, keine Unterschiede
    if (!kiAn(g, st) || st.hintergrund) return;
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!syncAktiv() || !online || st.erreichbar === false || (st.erreichbar && !st.verfuegbar)) { kiLeise('KI nicht erreichbar – Regeln verwendet'); return; }
    const lauf = kiStarten(text, optionen, { regeln: r });
    kiLauf = lauf;
    const zeit = h('span', 'KI prüft …');
    const ticken = () => { zeit.textContent = tr(trf`KI prüft … ${Math.round((Date.now() - lauf.start) / 1000)} s`); };
    ticken();
    kiUhr = setInterval(ticken, 1000);
    kiZeigen('laeuft', [h('div.ki-laeuft', h('span.ki-punkt', { 'aria-hidden': 'true' }), zeit),
      knopf('Ohne KI weiter', () => kiAbbrechen(), { art: 'btn-leise' })]);
    lauf.ergebnis.then((x) => {
      if (!x || kiLauf !== lauf || speichertGerade || offen !== ich) return;
      kiAbbrechen();
      const n = x.vergleich.unterschiede.length;
      if (!n) {
        kiBestaetigt = true;
        kiZeigen('bestaetigt', [h('p.ki-marke', { role: 'status' }, icon('haken', 16), h('span', 'KI bestätigt'), x.modell ? h('span.leise', trf` · ${x.modell}`) : null)]);
        return;
      }
      // Von selbst nur gleich nach dem Ergebnis der Regeln und solange nichts berührt wurde, sonst nur anbieten
      kiUnterschiede(r, x, kiSelbstUmschalten(x.vergleich, { start: lauf.start, beruehrt, schwach: regelnSchwach(r), bearbeitet }) ? 'ki' : 'regeln');
      // Freihand: kein „ja“ mehr auf das Vorgelesene – erst am Bildschirm prüfen
      if (g.sprachausgabe) {
        vorleseNr += 1;
        if (hoerer) stopp();
        tipp.textContent = tr('Nicht gespeichert – bitte am Bildschirm prüfen.');
        sprechen(trf`Die KI sieht ${n === 1 ? 'einen Unterschied' : trf`${n} Unterschiede`} – bitte auf dem Bildschirm prüfen.`);
      }
    }, (err) => {
      if (kiLauf !== lauf) return;
      kiAbbrechen();
      if (err && err.code === 'ki-aus') kiStatusMerken(null, { verfuegbar: false });
      kiLeise(KI_FEHLERTEXT[err && err.code] || 'KI nicht erreichbar – Regeln verwendet');
    });
  }

  // Unterschiede: Hinweis mit Umschalter „Regeln | KI“; die gewählte Ansicht steht auch als Text da
  function kiUnterschiede(r, x, ansicht) {
    const n = x.vergleich.unterschiede.length;
    let jetzt = 'regeln';
    const angezeigt = h('p.ki-angezeigt');
    const zeigen = (w) => {
      jetzt = w;
      if (w === 'ki') stumm(() => mehrereZeigen(x.ansicht));
      else stumm(() => regelnZeigen(r));
      angezeigt.textContent = tr(w === 'ki' ? 'Angezeigt: Deutung der KI – Abweichungen stehen an den Karten.' : 'Angezeigt: Deutung der Regeln.');
    };
    const wahl = segmente('ki-ansicht', [['regeln', 'Regeln'], ['ki', 'KI']], ansicht, { spalten: 2, art: 'segmente-haken', label: 'Welche Deutung anzeigen',
      onchange: (w) => { if (!w) wahl.setze(jetzt); else if (w !== jetzt) zeigen(w); } });
    kiZeigen('unterschiede', [h('div.hinweis.ki-unterschiede', { role: 'status' }, icon('info', 20),
      h('div.stapel.wachsen', h('p', h('strong', trf`KI hat ${n === 1 ? 'einen Unterschied' : trf`${n} Unterschiede`} gefunden`)), wahl, angezeigt))]);
    if (ansicht === 'ki') zeigen('ki');
    else angezeigt.textContent = tr('Angezeigt: Deutung der Regeln.');
  }

  const unbekanntText = (nummern) => trf`${nummern.map((n) => trf`Volk ${n}`).map((x) => tr(x)).join(', ')} gibt es nicht.`;

  // Volk erkannt, aber keine Art („Volk 3 tot“)
  function ohneArtZeigen(r) {
    const ids = nachNummerIds(r.volkIds);
    const name = volkListe(ids);
    const satz = trf`Zu ${name} habe ich keine Art erkannt. Als Notiz speichern, Durchsicht oder Stockkarte öffnen?`;
    const alsNotiz = () => erfassenZeigen({ aktion: 'erfassen', typ: 'notiz', volkIds: ids, datum: tag(), felder: { text: r.text }, erkannt: [notizLabel(r.text)], text: r.text });
    const durchsicht = () => insFormular({ typ: 'durchsicht', felder: {}, datum: tag(), erkannt: [] }, ids.slice(0, 1));
    const varroa = () => insFormular({ typ: 'varroa', felder: {}, datum: tag(), erkannt: [] }, ids.slice(0, 1));
    const stockkarte = () => { schliessen(); gehe(`/volk/${ids[0]}`); };
    ergebnis.replaceChildren(frageHinweis(satz, [
      h('button.chip', { type: 'button', onclick: alsNotiz }, icon('notiz', 18), 'Als Notiz'),
      h('button.chip', { type: 'button', onclick: durchsicht }, icon('durchsicht', 18), 'Durchsicht'),
      h('button.chip', { type: 'button', onclick: stockkarte }, icon('weiter', 18), 'Stockkarte öffnen'),
    ]));
    beispiele.open = true;
    if (g.sprachausgabe) {
      nachVorlesen(satz, (antwort) => {
        const a = antwortKlein(antwort);
        if (NEIN.test(a)) verwerfen();
        else if (/notiz/.test(a)) alsNotiz();
        else if (/durchsicht/.test(a)) durchsicht();
        else if (/varroa|milben|diagnose/.test(a) && !/\d/.test(a)) varroa();
        else if (/stockkarte|öffne|zeige?/.test(a)) stockkarte();
        else verarbeiten(antwort, { gesprochen: true });
      });
    }
  }

  // Freihand: nach dem Vorlesen zuhören und die Antwort auswerten
  function nachVorlesen(satz, beiAntwort) {
    sprechen(satz);
    if (!quelle || typeof speechSynthesis === 'undefined') return;
    const start = Date.now();
    vorleseNr += 1;
    const nr = vorleseNr;
    const warten = () => {
      if (offen !== ich || nr !== vorleseNr) return;
      if (speechSynthesis.speaking && Date.now() - start < 15000) { setTimeout(warten, 250); return; }
      // Die Antwort („drei“, „ja“) ist erkannt: wie jeder erkannte Befehl kurz quittieren
      hoeren(beiAntwort === verarbeiten ? verarbeiten : (antwort) => { vibrieren('kurz'); beiAntwort(antwort); });
    };
    setTimeout(warten, 400);
  }

  function verwerfen() {
    kiAus();
    ergebnis.replaceChildren();
    warteschlange = [];
    kontext = null;
    live.textContent = tr('Verworfen.');
    statusSetzen('bereit');
    sprechen('Verworfen.');
  }

  // Art gilt je Volk (Durchsicht, Varroa, Ernte, Notiz), genannt sind aber mehrere: nachfragen statt still kürzen
  function mehrereFragen(r, def, ids) {
    const [erstes, ...rest] = ids;
    const erstText = volkListe([erstes]);
    const restText = volkListe(rest);
    const nurErstes = () => { warteschlange = rest.slice(); erfassenZeigen({ ...r, volkIds: [erstes], alle: false }); };
    const fuerAlle = r.typ === 'notiz' ? () => erfassenZeigen({ ...r, volkIds: ids, jeVolk: true }) : null;
    const frage = trf`${def.titel} gilt je Volk. Erst ${erstText} erfassen und ${restText} danach einzeln sprechen?`;
    const chips = [
      h('button.chip', { type: 'button', onclick: nurErstes }, trf`Erst ${erstText}`),
      fuerAlle ? h('button.chip', { type: 'button', onclick: fuerAlle }, trf`Gleiche Notiz für alle ${ids.length}`) : null,
    ].filter(Boolean);
    const speichernKnopf = knopf('Speichern', null, { art: 'btn-primaer', icon: 'haken' });
    speichernKnopf.disabled = true;
    ergebnis.replaceChildren(h('div.karte.stapel',
      h('div.zeile-fest', icon(def.icon, 28),
        h('div.wachsen', h('strong', def.titel), h('div.leise.klein', trf`${volkListe(ids)} · ${relativesDatum(r.datum, heute())}`))),
      (r.erkannt || []).length ? h('div.erkannt-liste', r.erkannt.map((e) => h('span.pille.pille-honig', e))) : null,
      frageHinweis(frage, chips),
      h('div.sprach-aktionen', speichernKnopf,
        h('div.knopf-paar', knopf('Prüfen', () => insFormular(r, [erstes]), { icon: 'stift' }), knopf('Nochmal', () => hoeren(), { icon: 'mikro' })))));
    if (g.sprachausgabe) {
      const satz = trf`${def.titel} für ${volkListe(ids)}: ${vorleseListe(r)}. ${frage}${fuerAlle ? ' Oder für alle?' : ''}`;
      nachVorlesen(satz, (antwort) => {
        const a = antwortKlein(antwort);
        if (fuerAlle && /\balle\b|jede/.test(a)) fuerAlle();
        else if (/^(?:ja|jawohl|ok|okay|passt|genau|richtig|erst)\b/.test(a)) nurErstes();
        else if (/(ändern|bearbeiten|prüfen|formular)/.test(a)) insFormular(r, [erstes]);
        else if (NEIN.test(a)) verwerfen();
        else verarbeiten(antwort, { gesprochen: true });
      });
    }
  }

  // ---------------- Erfassen ----------------
  // Befunde nach Schwere: Alarm zuerst, rot mit Warnsymbol; Achtung orange; alles andere neutral
  function befundPillen(erkannt, felder) {
    const rang = { gefahr: 0, achtung: 1, '': 2 };
    return (erkannt || []).map((e) => [e, befundStufe(e, felder || {})]).sort((a, b) => rang[a[1]] - rang[b[1]])
      .map(([e, st]) => (st === 'gefahr' ? h('span.pille.pille-alarm', icon('warnung', 15), e)
        : st === 'achtung' ? h('span.pille.pille-achtung-voll', icon('warnung', 15), e) : h('span.pille.pille-honig', e)));
  }

  function restHinweis(text) {
    return h('div.sprach-rest', icon('notiz', 18), h('p', h('span.sprach-rest-titel', 'Wird als Notiz gespeichert: '), trf`„${text}“`));
  }

  // Diktat für die Deutung im Hintergrund: Wortlaut, Tag, Volk, bei dem das Fenster offen war, und was gespeichert wurde.
  // Nur gesprochene Nachrichten, nur mit Server und KI im Hintergrund; ein Fehler hier hält das Speichern nie auf.
  // Reihe „je Volk“: Die KI bekommt die gesprochene Nachricht, aber nicht die Antworten danach (sie ergeben ohne die Frage
  // keinen Sinn). Weil diese Einträge im Diktat fehlen, ist „Übernehmen“ dann gesperrt wie bei formular.
  // Eine Sprachnachricht hat ihr Diktat schon seit der Erkennung (sprachdiktat.js): Es bekommt hier seine Einträge.
  // formular: ein Teil der Nachricht ging ins Formular – „Übernehmen“ ist dann gesperrt.
  async function diktatMerken(sprachtext, protokoll, { formular: teils = false } = {}) {
    const st = kiStatus();
    // Nicht von kiAn abhängig: Meldet der Server die KI gerade als nicht verfügbar (z. B. Antwort nach langer Pause zu
    // langsam), wartet er mit dem Deuten ohnehin, bis sie bereit ist – nur ein ausdrücklich ausgeschaltetes „KI“ zählt
    if (!sprachtext || !st.hintergrund || g.ki === false || !syncAktiv() || kontext) return;
    const formular = teils || warteschlange.length > 0;
    try {
      const ids = (s, alt = []) => [...new Set([...alt, ...protokoll.neu.filter(([x]) => x === s).map(([, id]) => id)])].slice(0, 500);
      const vonNachricht = !diktatId && istNachricht ? diktatZuNachricht(sprachNachricht) : null;
      const vorher = diktatId ? hole('diktate', diktatId) : vonNachricht;
      if (vorher) {
        const eintragIds = ids('eintraege', vorher.eintragIds || []);
        const aufgabeIds = ids('aufgaben', vorher.aufgabeIds || []);
        // Volkdaten stehen nicht mehr im Text („sind Buckfast“ ist gespeichert): der Rest wird neu gedeutet
        const rest = sprachtextKuerzen(sprachtext);
        const { ki, ...ohneKi } = vorher;
        await speichere('diktate', { ...(rest === vorher.sprachtext ? vorher : { ...ohneKi, sprachtext: rest, status: 'offen' }),
          ...(eintragIds.length ? { eintragIds } : {}), ...(aufgabeIds.length ? { aufgabeIds } : {}),
          ...(formular || vorher.formular ? { formular: true } : {}), vergleichAb: vergleichStempel(eintragIds, aufgabeIds) });
        diktatId = vorher.id;
        if (vonNachricht) protokoll.neu.push(['diktate', vorher.id]);
        return;
      }
      const eintragIds = ids('eintraege');
      const aufgabeIds = ids('aufgaben');
      const volk = volkId ? hole('voelker', volkId) : null;
      const d = await speichere('diktate', { sprachtext: sprachtextKuerzen(sprachtext), datum: tag(), status: 'offen', ...(ENGLISCH ? { sprache: 'en' } : {}),
        ...(istNachricht ? { nachrichtId: sprachNachricht, erstellt: aufgenommen || Date.now(), vergleichAb: vergleichStempel(eintragIds, aufgabeIds) } : {}),
        ...(volk ? { volkId: volk.id } : {}), ...(volk && volk.standId ? { standId: volk.standId } : {}),
        ...(eintragIds.length ? { eintragIds } : {}), ...(aufgabeIds.length ? { aufgabeIds } : {}), ...(formular ? { formular: true } : {}) });
      diktatId = d.id;
      protokoll.neu.push(['diktate', d.id]);
    } catch (err) { /* die Einträge sind gespeichert */ }
  }

  function erfassenZeigen(r) {
    r = behandlungVorbelegen(r);
    const def = TYPEN[r.typ];
    const voelker = aktiveVoelker();
    const genannt = nachNummerIds(r.volkIds);
    if (!def.mehrere && !r.jeVolk && genannt.length > 1) return mehrereFragen(r, def, genannt);
    let ids = def.mehrere || r.jeVolk ? r.volkIds.slice() : genannt.slice(0, 1);
    if (!ids.length && r.volkIds.length) ids = r.volkIds.slice(0, def.mehrere ? undefined : 1);
    if (!ids.length && voelker.length === 1 && !(r.unbekannteVoelker && r.unbekannteVoelker.length)) ids = [voelker[0].id];
    const unbekannt = r.unbekannteVoelker && r.unbekannteVoelker.length ? unbekanntText(r.unbekannteVoelker) : '';

    if (!ids.length) {
      // Unbekanntes oder fehlendes Volk: Volkwahl als Chips, Speichern erst nach der Wahl
      const wahl = [
        unbekannt ? anlegenChip(r, []) : null,
        ...voelker.map((v) => h('button.chip', { type: 'button', onclick: () => erfassenZeigen({ ...r, volkIds: [v.id], unbekannteVoelker: [] }) }, volkBezeichnung(v))),
        def.mehrere ? h('button.chip', { type: 'button', onclick: () => erfassenZeigen({ ...r, volkIds: voelker.map((v) => v.id), alle: true, unbekannteVoelker: [] }) }, 'Alle Völker') : null,
      ].filter(Boolean);
      const frage = unbekannt ? trf`${unbekannt} Anlegen oder welches Volk meintest du?` : trf`${def.titel} – für welches Volk?`;
      ergebnis.replaceChildren(h('div.karte.stapel',
        h('div.zeile-fest', icon(def.icon, 28), h('strong.wachsen', def.titel)),
        (r.erkannt || []).length ? h('div.erkannt-liste', r.erkannt.map((e) => h('span.pille.pille-honig', e))) : null,
        unbekannt ? frageHinweis(frage, wahl) : h('div.stapel', h('p', frage), h('div.chips', wahl))));
      if (g.sprachausgabe) {
        // Freihand: auf „Volk 2“, „zwei“ oder einen Namen hören
        nachVorlesen(trf`${unbekannt ? trf`${unbekannt} ` : ''}${def.titel}. ${unbekannt ? 'Anlegen oder welches Volk?' : 'Für welches Volk?'}`, (antwort) => {
          const a = antwortKlein(antwort);
          const v = volkAusAntwort(antwort, voelker);
          if (NEIN.test(a)) verwerfen();
          else if (unbekannt && /\b(?:anlegen|neu|ja)\b/.test(a)) unbekannteAnlegen(r, []);
          else if (def.mehrere && /\balle\b/.test(a)) erfassenZeigen({ ...r, volkIds: voelker.map((x) => x.id), alle: true, unbekannteVoelker: [] });
          else if (v) erfassenZeigen({ ...r, volkIds: [v.id], unbekannteVoelker: [] });
          else verarbeiten(antwort, { gesprochen: true });
        });
      }
      return;
    }

    // Faulbrut-Verdacht nie direkt speichern: wie eine fehlende Pflichtangabe nur ins Formular
    const nurFormular = nurImFormular(r);
    const fehlt = PFLICHT[r.typ] ? PFLICHT[r.typ](r.felder) : null;
    const volkText = volkListe(ids);
    // Aufgelöste oder abgegebene Völker wie im Mehrfach-Pfad nur nach ausdrücklicher Bestätigung
    const inaktiv = ids.map((id) => hole('voelker', id)).filter((v) => v && v.status && v.status !== 'aktiv');
    const inaktivText = inaktiv.map((x) => trf`${volkBezeichnung(x)} ist ${VOLK_STATUS[x.status] || 'nicht aktiv'}`).map((x) => tr(x)).join(', ');
    // Befunde nach Schwere: Alarm zuerst, rot mit Warnsymbol; Achtung orange; alles andere neutral
    // Übrig Gebliebenes steht nicht als Pille, sondern ausdrücklich als „Wird als Notiz gespeichert“
    const mitRest = Boolean(r.rest && r.rest.length);
    const pillen = befundPillen(mitRest ? (r.erkannt || []).filter((e) => !/^Notiz/.test(e)) : r.erkannt, r.felder);
    const alarmA = r.typ === 'durchsicht' && ids.length === 1 ? alarmFuer(ids[0], r.felder, r.datum) : null;
    const alarm = alarmA ? alarmEl(alarmA) : null;
    const alarmSatz = alarmA ? trf` Achtung: ${alarmA.kurz}.` : '';
    const ampel = r.typ === 'varroa' ? ampelFuer(r.felder, r.datum) : null;
    const zusatz = ampel ? ampelEl(ampel) : null;
    const ampelSatz = ampel ? trf` Ergebnis: ${ampelWorte(ampel)}.` : '';
    // Varroa ohne Tagesangabe: nachfragen statt 1 Tag anzunehmen
    const mitTagen = (tage) => erfassenZeigen({ ...r, felder: { ...r.felder, tage }, erkannt: [...(r.erkannt || []), trf`${tage} ${tage === 1 ? 'Tag' : 'Tage'}`] });
    const tageWahl = r.typ === 'varroa' && r.felder.milben !== undefined && tageFehlen(r.felder)
      ? frageHinweis('Tage auf der Windel?', [1, 3, 7].map((n) => h('button.chip', { type: 'button', onclick: () => mitTagen(n) }, trf`${n} ${n === 1 ? 'Tag' : 'Tage'}`)))
      : null;
    // Ein Teil der genannten Völker fehlt: erst nach Bestätigung speichern
    const ohneUnbekannte = () => erfassenZeigen({ ...r, volkIds: ids, unbekannteVoelker: [] });
    const unbekanntWahl = unbekannt
      ? frageHinweis(trf`${unbekannt} Nur für ${volkText} weiter?`,
        [anlegenChip(r, ids), h('button.chip', { type: 'button', onclick: ohneUnbekannte }, trf`Ohne ${r.unbekannteVoelker.map((n) => trf`Volk ${n}`).map((x) => tr(x)).join(', ')} weiter`)])
      : null;
    // „…, Behandlung nötig“: Erinnerung zur Behandlungsplanung vorschlagen (abwählbar)
    planenEl = r.behandlungPlanen ? h('input', { type: 'checkbox', checked: true }) : null;
    const planenZeile = planenEl ? h('label.haken-zeile.sprach-planen', planenEl, h('span', h('strong', 'Erinnerung: '), 'Varroa-Behandlung planen (heute)')) : null;
    const inaktivHaken = inaktiv.length ? h('input', { type: 'checkbox', onchange: () => { speichernKnopf.disabled = gesperrt || !inaktivHaken.checked; } }) : null;
    const inaktivZeile = inaktivHaken ? h('div.hinweis.hinweis-achtung.sprach-frage', icon('warnung', 20),
      h('div.stapel', h('p', trf`${inaktivText}. Nur speichern, wenn das so gemeint ist.`), h('label.haken-zeile', inaktivHaken, h('span', 'Trotzdem speichern')))) : null;
    const speichernKnopf = knopf('Speichern', () => direktSpeichern(inaktivHaken && inaktivHaken.checked ? { ...r, inaktivOk: true } : r, ids, speichernKnopf), { art: 'btn-primaer', icon: 'haken' });
    const gesperrt = Boolean(fehlt || unbekannt || nurFormular);
    if (gesperrt || inaktivHaken) speichernKnopf.disabled = true;

    // Gegenkontrolle der Volksnummer: große Beutenkachel, Nummer groß daneben („Volk 2“ und „Volk 3“ klingen ähnlich)
    const einVolk = ids.length === 1 ? hole('voelker', ids[0]) : null;
    const kopf = einVolk
      ? h('div.sprach-volk', beuteKachel(einVolk),
        h('div.wachsen', h('span.sprach-volk-nummer', trf`Volk\u00a0${einVolk.nummer}`),
          h('span.sprach-volk-zusatz', [def.titel, einVolk.name, relativesDatum(r.datum, heute())].filter(Boolean).map((x) => tr(x)).join(' · '))))
      : h('div.zeile-fest', icon(def.icon, 28),
        h('div.wachsen', h('strong', def.titel), h('div.leise.klein', trf`${volkText} · ${relativesDatum(r.datum, heute())}`)));
    ergebnis.replaceChildren(h('div.karte.stapel',
      kopf,
      inaktivZeile,
      pillen.length ? h('div.erkannt-liste', pillen) : mitRest ? null : h('p.leise.klein', 'Noch keine Angaben erkannt – im Formular ergänzen.'),
      mitRest ? restHinweis(r.typ === 'notiz' ? r.felder.text : r.felder.notiz) : null,
      unbekanntWahl,
      zusatz,
      tageWahl,
      alarm,
      planenZeile,
      volkDatenZeile(),
      ohneCharge(r.typ, r.felder) && !fehlt ? chargeHinweis() : null,
      fehlt && !tageWahl ? frageHinweis(trf`Es fehlt noch ${fehlt} – bitte im Formular ergänzen.`) : null,
      nurFormular ? h('div.hinweis.hinweis-gefahr.sprach-frage', { role: 'alert' }, icon('warnung', 20), h('p', nurFormular)) : null,
      h('div.sprach-aktionen', speichernKnopf,
        h('div.knopf-paar', knopf('Prüfen', () => insFormular(r, ids), { icon: 'stift' }), knopf('Nochmal', () => hoeren(), { icon: 'mikro' })))));

    if (g.sprachausgabe && inaktivHaken && !gesperrt && !tageWahl) {
      rueckfrage(trf`${def.titel} für ${volkText}: ${vorleseListe(r)}.${ampelSatz}${alarmSatz} ${inaktivText}. Trotzdem speichern?`,
        () => direktSpeichern({ ...r, inaktivOk: true }, ids, speichernKnopf), () => insFormular(r, ids));
      return;
    }
    if (g.sprachausgabe) {
      const planenSatz = planenEl ? ' Eine Erinnerung zur Behandlung wird angelegt.' : '';
      const chargeSatz = ohneCharge(r.typ, r.felder) && !fehlt ? ' Charge fehlt – wird als Aufgabe gemerkt.' : '';
      const satz = trf`${def.titel} für ${volkText}: ${vorleseListe(r)}.${ampelSatz}${alarmSatz}${planenSatz}${chargeSatz}`;
      if (unbekannt) rueckfrage(trf`${unbekannt} ${satz} Nur für ${volkText} weiter?`, ohneUnbekannte, () => insFormular(r, ids));
      else if (tageWahl) tageFragen(satz, mitTagen, () => insFormular(r, ids));
      else if (nurFormular) rueckfrage(trf`${satz} ${nurFormular.replace(/ – .*$/, '.')} Ins Formular?`, () => insFormular(r, ids), () => insFormular(r, ids));
      else if (fehlt) rueckfrage(trf`${satz} ${fehlt.replace(/^(?:die|das|der) /, '')} fehlt. Ins Formular?`, () => insFormular(r, ids), () => insFormular(r, ids));
      else rueckfrage(trf`${satz} Speichern?`, () => direktSpeichern(r, ids, speichernKnopf), () => insFormular(r, ids));
    }
  }

  // „Charge 4711“: bei einer offenen Frage nachfragen und eintragen, bei mehreren zuerst wählen lassen
  function chargeBeantworten(wert, offen) {
    const bezug = ([a]) => a.titel.replace(/^Charge nachtragen: /, '');
    const pruefen = ([a]) => { schliessen(); chargeDialog({ aufgabe: a, vorschlag: wert }); };
    const eintragen = async ([a, l]) => {
      if (speichertGerade) return;
      speichertGerade = true;
      try {
        const { anzahl } = await chargeEintragen(l, wert, a);
        const meldung = chargeMeldung(wert, l[0], anzahl, l);
        vibrieren('doppelt');
        toast(meldung);
        if (g.sprachausgabe) sprechen(meldung);
        schliessen();
        neuZeichnen();
      } catch (e) {
        toast('Nicht gespeichert – bitte erneut versuchen');
        vibrieren('lang');
      } finally {
        speichertGerade = false;
      }
    };
    const kopf = h('div.zeile-fest', icon('behandlung', 28), h('strong.wachsen', 'Charge nachtragen'));
    if (offen.length === 1) {
      const frage = trf`Charge ${wert} für ${bezug(offen[0])} eintragen?`;
      ergebnis.replaceChildren(h('div.karte.stapel', kopf, h('p', frage),
        h('div.sprach-aktionen', knopf('Eintragen', () => eintragen(offen[0]), { art: 'btn-primaer', icon: 'haken' }),
          h('div.knopf-paar', knopf('Prüfen', () => pruefen(offen[0]), { icon: 'stift' }), knopf('Nochmal', () => hoeren(), { icon: 'mikro' })))));
      if (g.sprachausgabe) rueckfrage(frage, () => eintragen(offen[0]), () => pruefen(offen[0]));
      return;
    }
    const frage = trf`Charge ${wert} – für welche Behandlung?`;
    ergebnis.replaceChildren(h('div.karte.stapel', kopf,
      frageHinweis(frage, offen.map((x) => h('button.chip', { type: 'button', onclick: () => eintragen(x) }, bezug(x)))),
      h('div.sprach-aktionen', h('div.knopf-paar', knopf('Nochmal', () => hoeren(), { icon: 'mikro' }), knopf('Verwerfen', () => verwerfen(), { icon: 'x' })))));
    if (g.sprachausgabe) sprechen(trf`${offen.length} Chargen fehlen noch. Für welche Behandlung ist Charge ${wert}? Bitte am Bildschirm wählen.`);
  }

  // Freihand: „Wie viele Tage lag die Windel?“
  function tageFragen(satz, mitTagen, beiAendern) {
    nachVorlesen(trf`${satz} Wie viele Tage lag die Windel?`, (antwort) => {
      const a = antwortKlein(antwort);
      const nur = zahlenNormalisieren(a).match(/^\s*(\d+)\s*(?:tage?n?)?\s*$/);
      const tage = nur ? Number(nur[1]) : parseBefehl(antwort, { formular: 'varroa' }).felder?.tage;
      if (tage > 0) mitTagen(tage);
      else if (NEIN.test(a)) verwerfen();
      // Unsicher: ins Formular, dort stehen die Tage zum Einstellen bereit
      else if (/(ändern|bearbeiten|prüfen|formular|weiß nicht|weiss nicht|keine ahnung|unklar)/.test(a)) beiAendern();
      else verarbeiten(antwort, { gesprochen: true });
    });
  }

  // Freihand: vorlesen, dann auf „ja“ / „nein“ / „ändern“ hören.
  // nachfragen (Mehrfach-Ergebnis): eine andere Antwort („Moment, warte mal“, Gespräch am Stand) verwirft nie still –
  // einmal nachfragen (nachfragen.nochmal liefert die kurze Frage), danach bleiben die Karten ungespeichert stehen
  function rueckfrage(satz, beiJa, beiAendern, nachfragen = null) {
    nachVorlesen(satz, (antwort) => {
      const art = rueckfrageAntwort(antwort, { mehrere: Boolean(nachfragen) });
      if (art === 'ja') beiJa();
      else if (art === 'aendern') beiAendern();
      else if (art === 'nein') verwerfen();
      else if (art === 'neu') verarbeiten(antwort, { gesprochen: true });
      else if (nachfragen.nochmal) rueckfrage(trf`Bitte ja, nein oder ändern sagen. ${nachfragen.nochmal()}`, beiJa, beiAendern, { nochmal: null });
      else {
        live.textContent = tr('Nicht gespeichert – bitte am Bildschirm prüfen.');
        sprechen('Nicht gespeichert. Die Einträge bleiben zum Prüfen am Bildschirm.');
      }
    });
  }

  async function direktSpeichern(r, ids, knopfEl = null) {
    const felder = { ...r.felder };
    if (speichertGerade || (r.unbekannteVoelker && r.unbekannteVoelker.length) || (PFLICHT[r.typ] && PFLICHT[r.typ](felder)) || nurImFormular(r)) return;
    if (!r.inaktivOk && ids.some((id) => { const v = hole('voelker', id); return v && v.status && v.status !== 'aktiv'; })) return;
    kiFestlegen();
    speichertGerade = true;
    if (knopfEl) knopfEl.disabled = true;
    let gespeichert = false;
    try {
      const protokoll = { neu: [], erledigt: [] };
      const ergebnisS = await eintragSpeichern({ typ: r.typ, felder, datum: r.datum, sprachtext: r.sprachtext, deutung: kiBestaetigt ? 'ki' : 'regeln' }, ids, protokoll);
      let { aufgaben } = ergebnisS;
      const { erinnerungen, erledigt } = ergebnisS;
      const chargeText = (await chargeAufgabenAnlegen(ergebnisS.eintraege, protokoll)) ? trf` · ${CHARGE_GEMERKT}` : '';
      if (r.behandlungPlanen && planenEl && planenEl.checked) {
        for (const id of ids) {
          await ergebnisS.aufgabe({ titel: 'Varroa-Behandlung planen', notiz: r.behandlungPlanen, faellig: r.datum, volkId: id, erledigt: false, quelle: 'sprache' });
          aufgaben += 1;
        }
      }
      gespeichert = true;
      const volkDatenN = await volkDatenUebernehmen(protokoll);
      await diktatMerken(r.diktatText !== undefined ? r.diktatText : r.sprachtext, protokoll);
      const def = TYPEN[r.typ];
      const text = trf`${def.titel} für ${volkListe(ids)} gespeichert`;
      const erledigtText = erledigt ? trf`${erledigt} frühere Erinnerung${erledigt > 1 ? 'en' : ''} erledigt` : '';
      toast((aufgaben === 1 && erinnerungen.length === 1 ? trf`${text} · Erinnerung: ${erinnerungen[0]}` : aufgaben ? trf`${text} · ${aufgaben} Erinnerung${aufgaben > 1 ? 'en' : ''}` : text)
        + chargeText + (erledigtText ? trf` · ${erledigtText}` : '') + (volkDatenN ? ' · Volkdaten ergänzt' : ''));
      const ansage = (erinnerungen.length ? trf`${text}. Erinnerung: ${erinnerungen.map((x) => tr(x)).join(', ')}` : text) + (chargeText ? trf`. ${CHARGE_GEMERKT}` : '') + (erledigtText ? trf`. ${erledigtText}` : '');
      vibrieren('doppelt');
      if (warteschlange.length) { naechstesInReihe(r, ansage); return; }
      kontext = null;
      if (g.sprachausgabe) sprechen(ansage);
      schliessen();
      gehe(ids.length === 1 ? `/volk/${ids[0]}` : '/voelker');
    } catch (e) {
      if (!gespeichert) toast('Nicht gespeichert – bitte erneut versuchen');
      if (!gespeichert) vibrieren('lang');
    } finally {
      speichertGerade = false;
      if (knopfEl) knopfEl.disabled = false;
    }
  }

  // Nach dem Speichern bei „je Volk“: das nächste genannte Volk ansagen und zuhören
  function naechstesInReihe(r, text) {
    const id = warteschlange.shift();
    kontext = { volkId: id, typ: r.typ };
    const volk = hole('voelker', id);
    const vtext = volkListe([id]);
    const offenText = warteschlange.length ? trf` Danach noch ${volkListe(warteschlange)}.` : '';
    const satz = trf`${text}. Jetzt ${vtext}: bitte die Werte sprechen.${offenText}`;
    statusSetzen('fertig');
    live.textContent = tr('');
    ergebnis.replaceChildren(h('div.karte.stapel',
      h('div.hinweis', icon('haken', 20), h('p', h('strong', trf`${text}.`), trf` Jetzt ${vtext}: Werte sprechen oder tippen.${offenText}`)),
      volk ? h('div.sprach-volk', beuteKachel(volk), h('div.wachsen', h('span.sprach-volk-nummer', trf`Volk\u00a0${volk.nummer}`),
        h('span.sprach-volk-zusatz', [TYPEN[r.typ].titel, volk.name].filter(Boolean).map((x) => tr(x)).join(' · ')))) : null,
      h('div.sprach-aktionen', knopf('Werte sprechen', () => hoeren(verarbeiten), { art: 'btn-primaer', icon: 'mikro' }),
        h('div.knopf-paar',
          knopf('Formular', () => insFormular({ typ: r.typ, felder: {}, datum: r.datum, erkannt: [] }, [id]), { icon: 'stift' }),
          knopf('Fertig', () => { warteschlange = []; kontext = null; schliessen(); gehe('/voelker'); }, { icon: 'haken' })))));
    if (g.sprachausgabe) nachVorlesen(satz, verarbeiten);
  }

  // ---------------- Mehrere Völker und Themen ----------------
  // Karten je Volk und Thema, einzeln abwählbar und änderbar. „Speichern“ legt alle gewählten an, „Rückgängig“ nimmt
  // sie gemeinsam zurück. Faulbrut-Verdacht und fehlende Pflichtangaben werden nie ungeprüft gespeichert.
  function mehrereZeigen(r) {
    const datum = r.datum;
    const pflichtFehlt = (k) => (k.typ === 'aufgabe' ? (!k.aufgabe.titel ? 'der Text der Erinnerung' : null) : PFLICHT[k.typ] ? PFLICHT[k.typ](k.felder) : null);
    const kartenProblem = (gr, k) => {
      // Erinnerung ohne Volk (KI): allgemein
      if (!gr.ids.length && !(k.typ === 'aufgabe' && gr.a.allgemein)) return { art: 'volk' };
      if (gr.unbekannt.length) return { art: 'volk' };
      // KI: auch ein Faulbrut-Hinweis im Freitext („Streichholzprobe positiv“) geht nur über das Formular
      const nurFormular = k.typ === 'aufgabe' ? null : nurImFormular(k)
        || (k.deutung === 'ki' && [k.felder.text, k.felder.notiz].some(faulbrutImText) ? 'Faulbrut-Hinweis im Text – bitte im Formular prüfen und speichern.' : null);
      if (nurFormular) return { art: 'formular', text: nurFormular };
      const fehlt = pflichtFehlt(k);
      return fehlt ? { art: 'fehlt', text: k.hinweis || trf`Es fehlt noch ${fehlt}.`, fehlt } : null;
    };
    const gruppen = r.abschnitte.map((a) => {
      const vs = a.volkIds.map((id) => hole('voelker', id)).filter(Boolean);
      const gr = { a, ids: vs.map((v) => v.id), unbekannt: a.unbekannteVoelker.slice(), inaktiv: vs.filter((v) => v.status && v.status !== 'aktiv') };
      gr.karten = a.eintraege.map((e) => {
        const k = { typ: e.typ, felder: { ...e.felder }, erkannt: [...e.erkannt], aufgabe: e.aufgabe ? { ...e.aufgabe } : null, hinweis: e.hinweis,
          datum: e.datum || null, deutung: e.deutung, kiStand: e.kiStand, kiHinweis: e.kiHinweis, ohneHaken: Boolean(e.ohneHaken) };
        // Präparat und Charge wie im Formular von der letzten Behandlung
        if (k.typ === 'behandlung') Object.assign(k, behandlungVorbelegen({ typ: 'behandlung', felder: k.felder, erkannt: k.erkannt }));
        // Inaktive Völker nur auf ausdrücklichen Wunsch (Haken setzen)
        // Nur von den Regeln Erkanntes (Ansicht KI), abweichende Behandlung der KI: ohne Haken, sichtbar
        k.gewaehlt = !gr.inaktiv.length && !kartenProblem(gr, k) && k.kiStand !== 'nurRegeln' && !k.ohneHaken;
        k.bearbeiten = Boolean(pflichtFehlt(k));
        return k;
      });
      // „…, Behandlung nötig“ zur Varroa-Diagnose: Erinnerung wie beim einzelnen Ergebnis (abwählbar)
      const planen = gr.karten.map((k) => (k.typ === 'notiz' ? k.felder.text : k.felder.notiz)).find(behandlungGeplant);
      const varroa = planen && gr.karten.find((k) => k.typ === 'varroa');
      if (varroa) Object.assign(varroa, { planen, planenAn: true });
      return gr;
    });
    const titelVon = (k) => (k.typ === 'aufgabe' ? 'Erinnerung' : { varroa: 'Varroa', ernte: 'Ernte' }[k.typ] || TYPEN[k.typ].titel);
    const iconVon = (k) => (k.typ === 'aufgabe' ? 'aufgaben' : TYPEN[k.typ].icon);
    const offen = () => gruppen.filter((gr) => gr.karten.some((k) => !k.gespeichert));
    const gewaehlte = (ausser = null) => gruppen.flatMap((gr) => gr.karten.filter((k) => k !== ausser && !k.gespeichert && k.gewaehlt && !kartenProblem(gr, k)).map((k) => [gr, k]));
    const anzahl = (n, eins, mehr) => trf`${n} ${n === 1 ? eins : mehr}`;
    const zusammenText = () => {
      const og = offen();
      const voelkerZahl = new Set(og.flatMap((gr) => (gr.ids.length ? gr.ids : [gr]))).size;
      return trf`${anzahl(voelkerZahl, 'Volk', 'Völker')}, ${anzahl(og.reduce((n, gr) => n + gr.karten.filter((k) => !k.gespeichert).length, 0), 'Eintrag', 'Einträge')}`;
    };
    // Nach einer Änderung in der Karte: die Werte als Pillen neu zusammenstellen
    const labelsAus = (k) => {
      const f = k.felder;
      const zahl = (x) => formatZahl(x, 2);
      if (k.typ === 'gewicht') return f.kg ? [trf`${zahl(f.kg)} kg`] : [];
      if (k.typ === 'fuetterung' || k.typ === 'ernte') return [f.menge ? trf`${zahl(f.menge)} kg` : null, f.futterart, f.sorte, f.zweck].filter(Boolean);
      if (k.typ === 'varroa') return [f.milben !== undefined ? `${f.milben} Milben` : null, f.tage ? anzahl(f.tage, 'Tag', 'Tage') : null].filter(Boolean);
      if (k.typ === 'behandlung') return [f.mittel || f.wirkstoff, f.anwendung, f.menge ? trf`${zahl(f.menge)} ${f.einheit || ''}`.trim() : null, f.charge ? trf`Charge ${f.charge}` : null].filter(Boolean);
      return k.erkannt.filter((e) => !/^Notiz/.test(e));
    };
    const kartenPillen = (k) => {
      if (k.typ === 'aufgabe') return [h('span.pille.pille-honig', k.aufgabe.titel || '–'), h('span.pille.pille-honig', icon('kalender', 15), k.aufgabe.faellig ? relativesDatum(k.aufgabe.faellig, heute()) : 'ohne Termin')];
      if (k.typ === 'notiz') return [];
      return befundPillen(k.geaendert ? labelsAus(k) : k.erkannt.filter((e) => !/^Notiz/.test(e)), k.felder);
    };
    const KI_MARKE = { gleich: ['haken', 'KI bestätigt'], neu: ['info', 'Nur KI erkannt'], nurRegeln: ['info', 'Nur Regeln erkannt – zum Speichern Haken setzen'] };
    const kiMarke = (k) => {
      const tag = k.datum && k.datum !== datum ? h('p.ki-marke', icon('kalender', 16), h('span', trf`Datum: ${relativesDatum(k.datum, heute())}`)) : null;
      if (k.kiStand === 'anders') return [h('p.ki-anders', icon('info', 16), h('span', h('strong', 'Anders als Regeln: '), k.kiHinweis || '')), tag];
      const m = KI_MARKE[k.kiStand];
      return [m ? h('p.ki-marke', icon(m[0], 16), h('span', m[1])) : null, tag];
    };
    const notizVon = (k) => (k.typ === 'notiz' ? k.felder.text : k.typ === 'aufgabe' ? '' : k.felder.notiz);
    // Wie beim einzelnen Ergebnis: Varroa-Ampel, Alarm (Weisellos, Schwarmzellen), Erinnerung „Behandlung planen“
    const alarmeVon = (gr, k) => (k.typ === 'durchsicht' ? gr.ids.map((id) => [id, alarmFuer(id, k.felder, datum)]).filter(([, a]) => a) : []);
    const kartenFolgen = (gr, k) => {
      const ampel = k.typ === 'varroa' ? ampelFuer(k.felder, datum) : null;
      const alarme = alarmeVon(gr, k);
      const planen = k.planen ? h('label.haken-zeile.sprach-planen', h('input', { type: 'checkbox', checked: k.planenAn, onchange: (e) => { k.planenAn = e.target.checked; } }),
        h('span', h('strong', 'Erinnerung: '), 'Varroa-Behandlung planen (heute)')) : null;
      const charge = ohneCharge(k.typ, k.felder) && !pflichtFehlt(k);
      const els = [ampel ? ampelEl(ampel) : null, ...alarme.map(([id, a]) => alarmEl(a, gr.ids.length > 1 ? trf`${volkListe([id])}: ` : '')), planen, charge ? chargeHinweis() : null].filter(Boolean);
      return { els, schluessel: JSON.stringify([ampel && [ampel.wert, ampel.stufe], alarme.map(([id, a]) => [id, a.kurz]), Boolean(k.planen), charge]) };
    };
    // Für Vorlesen und Toast, je Volk nur einmal; nurAlarm: grüne und gelbe Ampel weglassen
    const folgenSaetze = (liste, { nurAlarm = false } = {}) => {
      const s = new Set();
      for (const [gr, k] of liste) {
        const ampel = k.typ === 'varroa' ? ampelFuer(k.felder, datum) : null;
        if (ampel && (!nurAlarm || ampel.stufe === 'rot')) s.add(trf`Varroa ${volkListe(gr.ids)}: ${ampelWorte(ampel)}.`);
        for (const [id, a] of alarmeVon(gr, k)) s.add(trf`Achtung, ${volkListe([id])}: ${a.kurz}.`);
        if (!nurAlarm && k.planen && k.planenAn) s.add('Eine Erinnerung zur Behandlung wird angelegt.');
        if (!nurAlarm && ohneCharge(k.typ, k.felder) && !pflichtFehlt(k)) s.add('Charge fehlt – wird als Aufgabe gemerkt.');
      }
      return [...s];
    };

    const listeId = `sprach-mittel-${Date.now()}`;
    const mittelListe = h('datalist', { id: listeId }, ARZNEIMITTEL.map((a) => h('option', { value: tr(a.name) })));
    const speichernKnopf = knopf('Speichern', () => alleSpeichern(), { art: 'btn-primaer', icon: 'haken' });
    const zaehlen = () => {
      const n = gewaehlte().length;
      speichernKnopf.disabled = !n || speichertGerade;
      speichernKnopf.querySelector('span').textContent = tr(n ? trf`${anzahl(n, 'Eintrag', 'Einträge')} speichern` : 'Nichts gewählt');
    };

    // Felder zum Ändern direkt in der Karte: die Werte des Themas und die Notiz; alles Weitere im Formular
    const editorInhalt = (gr, k, nachher) => {
      const f = k.felder;
      const teile = [];
      const geaendert = () => { k.geaendert = true; if (!kartenProblem(gr, k) && !gr.inaktiv.length) k.gewaehlt = true; nachher(); };
      const zahl = (name, label) => {
        const el = eingabe(`sprach-${name}`, f[name] === undefined ? '' : zahlEingabe(f[name]), { inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done' });
        el.addEventListener('input', () => { const v = dezimalLesen(el.value); if (v === null || !Number.isFinite(v)) delete f[name]; else f[name] = v; geaendert(); });
        return feld(label, el);
      };
      const text = (name, label, attrs = {}, ziel = f) => {
        const el = eingabe(`sprach-${name}`, ziel[name] || '', { autocomplete: 'off', ...attrs });
        el.addEventListener('input', () => { const v = el.value.trim(); if (v) ziel[name] = name === 'charge' ? v.toUpperCase() : v; else delete ziel[name]; geaendert(); });
        return feld(label, el);
      };
      if (k.typ === 'gewicht') teile.push(zahl('kg', 'Gewicht in kg'));
      if (k.typ === 'fuetterung' || k.typ === 'ernte') teile.push(zahl('menge', 'Menge in kg'));
      if (k.typ === 'varroa') teile.push(h('div.feld-paar', zahl('milben', 'Milben'), zahl('tage', 'Tage')));
      if (k.typ === 'behandlung' && f.art !== 'biotechnisch') {
        const mittel = text('mittel', 'Arzneimittel', { list: listeId });
        mittel.querySelector('input').addEventListener('change', () => { if (f.mittel && wirkstoffZuMittel(f.mittel)) f.wirkstoff = wirkstoffZuMittel(f.mittel); });
        teile.push(mittel, h('div.feld-paar', text('charge', 'Chargen-Nr.', { autocapitalize: 'characters' }), zahl('menge', trf`Menge in ${f.einheit || 'ml'}`)));
      }
      if (k.typ === 'aufgabe') {
        const termin = eingabe('sprach-faellig', k.aufgabe.faellig || '', { type: 'date' });
        termin.addEventListener('change', () => { k.aufgabe.faellig = termin.value || null; geaendert(); });
        teile.push(text('titel', 'Erinnerung', {}, k.aufgabe), feld('Fällig', termin));
      } else {
        const name = k.typ === 'notiz' ? 'text' : 'notiz';
        const notiz = textfeld(`sprach-${name}`, f[name] || '', { rows: 2, placeholder: 'Notiz' });
        notiz.addEventListener('input', () => { const v = notiz.value.trim(); if (v) f[name] = v; else delete f[name]; geaendert(); });
        teile.push(feld('Notiz', notiz));
        teile.push(knopf('Im Formular öffnen', () => imFormularOeffnen(gr, k), { icon: 'stift', art: 'btn-leise' }));
      }
      return teile;
    };

    const problemEl = (gr, k, p) => {
      if (p.art === 'formular') {
        return h('div.hinweis.hinweis-gefahr.sprach-frage', { role: 'alert' }, icon('warnung', 20),
          h('div.stapel', h('p', p.text), h('div.chips', h('button.chip', { type: 'button', onclick: () => imFormularOeffnen(gr, k) }, icon('stift', 18), 'Im Formular prüfen'))));
      }
      // Varroa ohne Tage: wie beim einzelnen Ergebnis die üblichen Liegezeiten anbieten
      if (k.typ === 'varroa' && k.felder.milben !== undefined && !k.felder.tage && p.fehlt === 'die Zahl der Tage') {
        return frageHinweis('Tage auf der Windel?', [1, 3, 7].map((n) => h('button.chip', { type: 'button', onclick: () => { k.felder.tage = n; k.geaendert = true; k.gewaehlt = !gr.inaktiv.length; zeichnen(); } }, anzahl(n, 'Tag', 'Tage'))));
      }
      return frageHinweis(trf`${p.text} Hier unter „Ändern“ ergänzen oder im Formular – sonst wird dieser Eintrag nicht gespeichert.`);
    };

    const karteEl = (gr, k) => {
      const cb = h('input', { type: 'checkbox', onchange: (e) => { k.gewaehlt = e.target.checked; aktualisieren(); zaehlen(); } });
      const pillenBox = h('div.erkannt-liste');
      const restBox = h('div.sprach-eintrag-notiz');
      const problemBox = h('div.sprach-eintrag-problem');
      const folgeBox = h('div.stapel');
      const editor = h('div.sprach-eintrag-bearbeiten.stapel', { hidden: !k.bearbeiten }, editorInhalt(gr, k, () => { aktualisieren(); zaehlen(); }));
      const aendern = h('button.sprach-eintrag-aendern', { type: 'button', 'aria-label': trf`${titelVon(k)} ändern`, 'aria-expanded': String(Boolean(k.bearbeiten)), onclick: () => {
        k.bearbeiten = !k.bearbeiten;
        editor.hidden = !k.bearbeiten;
        aendern.setAttribute('aria-expanded', String(k.bearbeiten));
      } }, icon('stift', 20));
      const el = h('div.sprach-eintrag', { 'data-ki': k.kiStand || null },
        h('div.sprach-eintrag-kopf',
          h('label.haken-zeile.sprach-eintrag-wahl', cb, h('span.sprach-eintrag-icon', icon(iconVon(k), 20)), h('strong', titelVon(k))),
          aendern),
        kiMarke(k), pillenBox, restBox, folgeBox, problemBox, editor);
      function aktualisieren() {
        const p = kartenProblem(gr, k);
        cb.disabled = Boolean(p);
        cb.checked = Boolean(k.gewaehlt && !p);
        cb.setAttribute('aria-label', tr(trf`${titelVon(k)} speichern`));
        el.dataset.gewaehlt = String(cb.checked);
        pillenBox.replaceChildren(...kartenPillen(k));
        pillenBox.hidden = !pillenBox.childElementCount;
        const notiz = notizVon(k);
        restBox.replaceChildren(...(notiz ? [restHinweis(notiz)] : []));
        problemBox.replaceChildren(...(p && p.art !== 'volk' ? [problemEl(gr, k, p)] : []));
        // Nur bei neuem Inhalt neu zeichnen: role=alert soll nicht bei jedem Tastendruck erneut ansagen
        const folgen = kartenFolgen(gr, k);
        if (folgeBox.dataset.schluessel !== folgen.schluessel) { folgeBox.dataset.schluessel = folgen.schluessel; folgeBox.replaceChildren(...folgen.els); }
        folgeBox.hidden = !folgen.els.length;
      }
      aktualisieren();
      return el;
    };

    // Unbekanntes Volk: wählen (oder nur die bekannten nehmen); inaktives Volk: Hinweis, Haken bleibt aus
    const volkFrage = (gr) => {
      const neuBewerten = () => { for (const k of gr.karten) k.gewaehlt = !gr.inaktiv.length && !kartenProblem(gr, k); zeichnen(); };
      // „Volk 14 anlegen“: die unbekannten Völker neu anlegen, dann gilt dieser Teil der Nachricht auch für sie
      const anlegen = gr.unbekannt.length ? h('button.chip', { type: 'button', onclick: async () => {
        const neu = await voelkerAnlegen(gr.unbekannt);
        if (!neu) return;
        gr.ids = [...gr.ids, ...neu.map((v) => v.id)];
        gr.unbekannt = [];
        neuBewerten();
      } }, icon('plus', 18), trf`${gr.unbekannt.map((x) => trf`Volk ${x}`).map((x) => tr(x)).join(', ')} anlegen`) : null;
      if (gr.ids.length && gr.unbekannt.length) {
        return frageHinweis(trf`${unbekanntText(gr.unbekannt)} Nur für ${volkListe(gr.ids)} speichern?`,
          [anlegen, h('button.chip', { type: 'button', onclick: () => { gr.unbekannt = []; neuBewerten(); } }, trf`Ohne ${gr.unbekannt.map((x) => trf`Volk ${x}`).map((x) => tr(x)).join(', ')} weiter`)]);
      }
      if (gr.ids.length || gr.a.allgemein) return null;
      const wahl = aktiveVoelker().map((v) => h('button.chip', { type: 'button', onclick: () => { gr.ids = [v.id]; gr.unbekannt = []; gr.inaktiv = []; neuBewerten(); } }, volkBezeichnung(v)));
      return frageHinweis(gr.unbekannt.length ? trf`${unbekanntText(gr.unbekannt)} Welches Volk meintest du?` : 'Für welches Volk?', anlegen ? [anlegen, ...wahl] : wahl);
    };

    const gruppeEl = (gr) => {
      const vs = gr.ids.map((id) => hole('voelker', id)).filter(Boolean);
      const v = vs.length === 1 ? vs[0] : null;
      const kopf = v
        ? h('div.sprach-volk.sprach-gruppe-volk', beuteKachel(v),
          h('div.wachsen', h('span.sprach-volk-nummer', trf`Volk\u00a0${v.nummer}`),
            v.name || gr.inaktiv.length ? h('span.sprach-volk-zusatz', [v.name, gr.inaktiv.length ? VOLK_STATUS[v.status] || v.status : null].filter(Boolean).map((x) => tr(x)).join(' · ')) : null))
        : h('div.zeile-fest.sprach-gruppe-kopf', icon('voelker', 26),
          h('div.wachsen', h('strong', gr.a.alle ? trf`Alle Völker (${vs.length})` : vs.length ? volkListe(gr.ids) : gr.a.allgemein ? 'Ohne Volk' : 'Volk unbekannt'),
            vs.length > 1 ? h('div.leise.klein', 'Je Volk ein Eintrag') : null));
      const inaktiv = gr.inaktiv.length ? h('div.hinweis.hinweis-achtung.sprach-frage', icon('warnung', 20),
        h('p', trf`${gr.inaktiv.map((x) => trf`${volkBezeichnung(x)} ist ${VOLK_STATUS[x.status] || 'nicht aktiv'}`).map((x) => tr(x)).join(', ')}. Nur speichern, wenn das so gemeint ist – dann Haken setzen.`)) : null;
      return h('section.sprach-gruppe', { 'aria-label': v ? volkBezeichnung(v) : gr.a.alle ? 'Alle Völker' : vs.length ? volkListe(gr.ids) : gr.a.allgemein ? 'Ohne Volk' : 'Volk unbekannt' },
        kopf, volkFrage(gr), inaktiv, gr.karten.filter((k) => !k.gespeichert).map((k) => karteEl(gr, k)));
    };

    let gespeichertText = '';
    function zeichnen() {
      ergebnis.replaceChildren(h('div.karte.stapel.sprach-mehrere',
        gespeichertText ? h('div.hinweis', icon('haken', 20), h('p', h('strong', trf`${gespeichertText}.`), ' Noch offen:')) : null,
        h('div.zeile-fest', h('span.sprach-mehrere-icon', icon('mikro', 22)),
          h('div.wachsen', h('strong', zusammenText()), h('div.leise.klein', trf`${relativesDatum(datum, heute())} · ohne Haken wird nichts gespeichert`))),
        mittelListe,
        volkDatenZeile(),
        offen().map(gruppeEl),
        h('div.sprach-aktionen', speichernKnopf,
          h('div.knopf-paar', knopf('Nochmal', () => hoeren(), { icon: 'mikro' }), knopf('Verwerfen', () => verwerfen(), { icon: 'x' })))));
      zaehlen();
    }

    // ausser: diese Karte nicht speichern (sie geht danach ins Formular); zusatz: weitere [Gruppe, Karte];
    // danach: statt zu schließen
    async function alleSpeichern({ ausser = null, zusatz = [], danach = null } = {}) {
      const liste = [...gewaehlte(ausser), ...zusatz];
      if (speichertGerade || !liste.length) return false;
      kiFestlegen();
      speichertGerade = true;
      speichernKnopf.disabled = true;
      const protokoll = { neu: [], erledigt: [] };
      let fehler = false;
      let erinnerungen = 0;
      const geplant = new Set();
      for (const [gr, k] of liste) {
        try {
          if (k.typ === 'aufgabe') {
            for (const vid of gr.ids.length ? gr.ids : [null]) {
              const a = await speichere('aufgaben', { titel: k.aufgabe.titel, faellig: k.aufgabe.faellig || null, volkId: vid, ...(k.aufgabe.notiz ? { notiz: k.aufgabe.notiz } : {}), erledigt: false, quelle: 'sprache' });
              protokoll.neu.push(['aufgaben', a.id]);
            }
          } else {
            const e = await eintragSpeichern({ typ: k.typ, felder: k.felder, datum: k.datum || datum, sprachtext: r.sprachtext ? sprachtextKuerzen(gr.a.text) : null,
              deutung: k.deutung || (kiBestaetigt ? 'ki' : 'regeln') }, gr.ids, protokoll);
            erinnerungen += e.aufgaben;
            if (k.typ === 'varroa' && k.planen && k.planenAn) {
              for (const id of gr.ids.filter((x) => !geplant.has(x))) {
                geplant.add(id);
                await e.aufgabe({ titel: 'Varroa-Behandlung planen', notiz: k.planen, faellig: datum, volkId: id, erledigt: false, quelle: 'sprache' });
                erinnerungen += 1;
              }
            }
          }
          k.gespeichert = true;
        } catch (err) {
          fehler = true;
          break;
        }
      }
      // Je Präparat und Tag eine Aufgabe „Charge nachtragen“ (Rückgängig nimmt sie mit)
      let chargeText = '';
      try { if (await chargeAufgabenAnlegen(protokoll.eintraege || [], protokoll)) chargeText = trf` · ${CHARGE_GEMERKT}`; } catch (err) { /* Einträge sind gespeichert */ }
      const volkDatenN = liste.some(([, k]) => k.gespeichert) ? await volkDatenUebernehmen(protokoll).catch(() => 0) : 0;
      if (liste.some(([, k]) => k.gespeichert)) await diktatMerken(r.diktatText !== undefined ? r.diktatText : r.sprachtext, protokoll, { formular: Boolean(ausser) });
      speichertGerade = false;
      const fertig = liste.filter(([, k]) => k.gespeichert);
      if (!fertig.length) { toast('Nicht gespeichert – bitte erneut versuchen'); vibrieren('lang'); zaehlen(); return false; }
      const voelkerZahl = new Set(fertig.flatMap(([gr]) => gr.ids)).size;
      const text = trf`${anzahl(fertig.length, 'Eintrag', 'Einträge')} für ${anzahl(voelkerZahl, 'Volk', 'Völker')} gespeichert`;
      const rueckgaengig = async () => {
        for (const [sammlung, id] of protokoll.neu.slice().reverse()) await loesche(sammlung, id);
        for (const a of protokoll.erledigt) await speichere('aufgaben', { ...(hole('aufgaben', a.id) || a), erledigt: false, erledigtAm: null });
        await volkDatenZuruecknehmen(protokoll);
        vibrieren('kurz');
        toast(trf`Rückgängig: ${anzahl(fertig.length, 'Eintrag', 'Einträge')} entfernt`);
      };
      const achtung = folgenSaetze(fertig, { nurAlarm: true });
      vibrieren('doppelt');
      toast(trf`${text}${erinnerungen ? trf` · ${anzahl(erinnerungen, 'Erinnerung', 'Erinnerungen')}` : ''}${volkDatenN ? ' · Volkdaten ergänzt' : ''}${chargeText}${fehler ? ' · Rest nicht gespeichert' : ''}${achtung.length ? trf` · ${achtung.join(' ')}` : ''}`,
        { aktion: 'Rückgängig', dauer: 8000, beiAktion: () => { rueckgaengig().then(() => { if (!sprachPanelOffen()) neuZeichnen(); }).catch(() => toast('Rückgängig ging nicht – bitte die Einträge einzeln löschen')); } });
      if (g.sprachausgabe && !danach) sprechen([trf`${text}.`, ...achtung, chargeText ? trf`${CHARGE_GEMERKT}.` : ''].join(' ').trim());
      if (danach) { danach(); return true; }
      // Nicht Gespeichertes mit offener Frage (z. B. Faulbrut-Verdacht, fehlende Charge) bleibt zum Nacharbeiten stehen
      const bleibt = (gr, k) => !k.gespeichert && (fehler || kartenProblem(gr, k));
      if (gruppen.some((gr) => gr.karten.some((k) => bleibt(gr, k)))) {
        for (const gr of gruppen) gr.karten = gr.karten.filter((k) => bleibt(gr, k));
        gespeichertText = text;
        zeichnen();
        return true;
      }
      schliessen();
      const ids = [...new Set(fertig.flatMap(([gr]) => gr.ids))];
      gehe(ids.length === 1 ? `/volk/${ids[0]}` : '/voelker');
      return true;
    }

    // Eine Karte ins Formular: die übrigen gewählten werden vorher gespeichert (sonst gingen sie verloren).
    // Gilt die Karte für mehrere Völker, das Formular aber je Volk: das erste ins Formular, die übrigen wie gesprochen.
    async function imFormularOeffnen(gr, k) {
      if (!gr.ids.length) return;
      const ids = gr.ids.length > 1 && !TYPEN[k.typ].mehrere ? gr.ids.slice(0, 1) : gr.ids;
      const restIds = gr.ids.filter((id) => !ids.includes(id));
      const restSpeichern = restIds.length && !kartenProblem(gr, k);
      const zusatz = restSpeichern ? [[{ ...gr, ids: restIds }, k]] : [];
      const oeffnen = () => insFormular({ typ: k.typ, felder: k.felder, datum, erkannt: k.geaendert ? labelsAus(k) : k.erkannt, sprachtext: r.sprachtext ? sprachtextKuerzen(gr.a.text) : null }, ids);
      const andere = gewaehlte(k);
      if (!andere.length && !restIds.length) { oeffnen(); return; }
      const teile = [
        andere.length ? trf`${anzahl(andere.length, 'weiterer Eintrag ist', 'weitere Einträge sind')} noch nicht gespeichert und wird jetzt gespeichert.` : '',
        restSpeichern ? trf`${titelVon(k)} für ${volkListe(restIds)} wird wie gesprochen gespeichert, ins Formular kommt ${volkListe(ids)}.` : '',
        restIds.length && !restSpeichern ? trf`Ins Formular kommt ${volkListe(ids)} – ${volkListe(restIds)} danach bitte einzeln erfassen.` : '',
      ].filter(Boolean);
      const ok = await dialog({
        titel: andere.length || restSpeichern ? 'Erst die anderen speichern?' : 'Ins Formular',
        text: trf`${teile.join(' ')} Dann öffnet sich das Formular.`,
        knoepfe: [{ text: 'Abbrechen', wert: false }, { text: andere.length || restSpeichern ? 'Speichern und öffnen' : 'Öffnen', wert: true, primaer: true }],
      });
      if (!ok) return;
      if (andere.length || restSpeichern) await alleSpeichern({ ausser: k, zusatz, danach: oeffnen });
      else oeffnen();
    }

    zeichnen();
    if (g.sprachausgabe) {
      // Freihand: Zusammenfassung mit allem, was gespeichert wird (auch Notizen), und was offen bleibt
      const saetze = [trf`${zusammenText()}.`];
      for (const gr of gruppen) {
        const name = gr.ids.length ? (gr.a.alle ? 'Alle Völker' : volkListe(gr.ids)) : unbekanntText(gr.unbekannt);
        const teile = gr.karten.map((k) => {
          const werte = k.typ === 'aufgabe' ? [k.aufgabe.titel, k.aufgabe.faellig ? relativesDatum(k.aufgabe.faellig, heute()) : 'ohne Termin'] : k.typ === 'notiz' ? [] : labelsAus(k);
          const notiz = notizVon(k);
          const p = kartenProblem(gr, k);
          const satz = k.typ === 'notiz' ? trf`Notiz: ${notiz}` : trf`${titelVon(k)}${werte.length ? trf` ${werte.map((x) => tr(x)).join(', ')}` : ''}${notiz ? trf`, als Notiz: ${notiz}` : ''}`;
          return trf`${satz.replace(/ ad us\. vet\./g, '')}${p && p.text ? trf` – ${p.text.replace(/ – .*$/, '')}` : ''}`;
        });
        saetze.push(trf`${name}: ${teile.map((x) => tr(x)).join('; ')}.`);
        if (gr.inaktiv.length) saetze.push(trf`${volkListe(gr.inaktiv.map((x) => x.id))} ist nicht aktiv und wird nur mit Haken gespeichert.`);
      }
      saetze.push(...folgenSaetze(gruppen.flatMap((gr) => gr.karten.map((k) => [gr, k]))));
      const n = gewaehlte().length;
      const frage = () => trf`${anzahl(gewaehlte().length, 'Eintrag', 'Einträge')} speichern?`;
      if (n) rueckfrage(trf`${saetze.join(' ')} ${frage()}`, () => alleSpeichern(), () => {}, { nochmal: frage });
      else sprechen(trf`${saetze.join(' ')} Bitte am Bildschirm prüfen.`);
    }
  }

  function insFormular(r, ids) {
    zustand.vorbelegung = { typ: r.typ, felder: r.felder, volkIds: ids, datum: r.datum, erkannt: r.erkannt, sprache: true, ...(r.sprachtext ? { sprachtext: r.sprachtext } : {}) };
    schliessen();
    gehe(`/erfassen/${r.typ}${ids.length === 1 ? `/${ids[0]}` : ''}`);
  }

  // ---------------- Aufgabe ----------------
  function aufgabeZeigen(r) {
    const titel = eingabe('aufgabeTitel', r.aufgabe.titel || '', { placeholder: 'Was ist zu tun?' });
    const unsicher = Boolean(r.aufgabe.faelligUnsicher || !r.aufgabe.faellig);
    const datum = eingabe('aufgabeDatum', r.aufgabe.faellig || '', { type: 'date', ...(unsicher ? { 'aria-invalid': 'true', 'aria-describedby': 'aufgabe-termin-hinweis' } : {}) });
    // „alle Völker“: eine allgemeine Erinnerung; mehrere genannte Völker: je Volk eine
    const ids = r.alle ? [] : nachNummerIds(r.volkIds);
    const volk = ids.length === 1 ? hole('voelker', ids[0]) : null;
    const volkZiele = ids.length ? ids : [null];
    const speichern = async () => {
      if (speichertGerade) return;
      if (!titel.value.trim()) { toast('Bitte beschreiben, woran erinnert werden soll.'); vibrieren('lang'); return; }
      kiFestlegen();
      speichertGerade = true;
      speichernKnopf.disabled = true;
      let gespeichert = false;
      try {
        for (const vid of volkZiele) {
          await speichere('aufgaben', { titel: titel.value.trim(), faellig: datum.value || null, volkId: vid, notiz: r.aufgabe.notiz || '', erledigt: false, quelle: 'sprache' });
        }
        gespeichert = true;
        const wer = ids.length > 1 ? trf` für ${volkListe(ids)}` : '';
        const text = trf`${ids.length > 1 ? trf`${ids.length} Erinnerungen` : 'Erinnerung'}${wer} ${datum.value ? trf`zum ${formatDatum(datum.value, { jahr: false })}` : 'ohne Termin'} gespeichert`;
        vibrieren('doppelt');
        toast(text);
        if (g.sprachausgabe) sprechen(text);
        schliessen();
        gehe('/aufgaben');
      } catch (e) {
        if (!gespeichert) toast('Nicht gespeichert – bitte erneut versuchen');
        if (!gespeichert) vibrieren('lang');
      } finally {
        speichertGerade = false;
        speichernKnopf.disabled = false;
      }
    };
    const speichernKnopf = knopf('Speichern', speichern, { art: 'btn-primaer', icon: 'haken' });
    const terminHinweis = unsicher ? h('div.hinweis.hinweis-achtung.sprach-frage', { id: 'aufgabe-termin-hinweis' }, icon('kalender', 20), h('p', 'Kein Termin erkannt – Datum wählen oder ohne Termin speichern.')) : null;
    datum.addEventListener('change', () => {
      if (!datum.value || !terminHinweis) return;
      datum.removeAttribute('aria-invalid');
      datum.removeAttribute('aria-describedby');
      terminHinweis.remove();
    });
    ergebnis.replaceChildren(h('div.karte.stapel',
      h('div.zeile-fest', icon('aufgaben', 26), h('strong.wachsen', 'Erinnerung'), volk ? beuteKachel(volk, 'klein') : null),
      ids.length > 1 || r.alle ? h('p.leise', ids.length > 1 ? trf`Für ${volkListe(ids)} – je Volk eine Erinnerung` : 'Für alle Völker (allgemeine Erinnerung)') : null,
      titel, datum,
      terminHinweis,
      h('div.sprach-aktionen', speichernKnopf, knopf('Nochmal', () => hoeren(), { icon: 'mikro' }))));
    if (g.sprachausgabe) {
      const wann = datum.value ? relativesDatum(datum.value, heute()) : 'ohne Termin';
      const fuer = ids.length > 1 ? trf` für ${volkListe(ids)}` : r.alle ? ' für alle Völker' : '';
      if (!titel.value.trim()) {
        nachVorlesen(trf`Erinnerung${fuer}: Woran soll ich erinnern?`, (antwort) => { titel.value = antwort.trim().replace(/^./, (c) => c.toUpperCase()); aufgabeZeigen({ ...r, aufgabe: { ...r.aufgabe, titel: titel.value } }); });
      } else {
        rueckfrage(unsicher ? trf`Erinnerung${fuer}: ${titel.value}. Kein Termin erkannt – ohne Termin speichern?` : trf`Erinnerung${fuer} ${wann}: ${titel.value}. Speichern?`, speichern, () => titel.focus());
      }
    }
  }

  const ich = { schliessen };
  offen = ich;
  if (quelle) mikro.focus();
  const gleichHoeren = !text && quelle && sofort && zuhoerenErlaubt();
  if (erkanntEl) erkanntText.textContent = tr(trf`${volkBezeichnung(erkannt.volk)} erkannt${gleichHoeren ? ' – sprich los' : ''}`);
  if (text) verarbeiten(text, { gesprochen });
  else if (gleichHoeren) hoeren();
  else if (quelle) statusSetzen('bereit');
  else {
    tipp.textContent = tr('Keine Spracherkennung in diesem Browser – Befehl unten eintippen.');
    status.hidden = true;
    setTimeout(() => eingabeEl.focus(), 50);
  }
}
