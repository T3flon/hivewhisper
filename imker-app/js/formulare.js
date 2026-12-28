// Erfassungsformulare (Durchsicht, Varroa, Behandlung, Fütterung, Ernte, Notiz) und Volk-Formular.

import {
  h, icon, feld, feldId, gruppe, eingabe, textfeld, auswahl, segmente, jaNeinFeld, chips, zaehler, knopf, toast, toastAus, bestaetigen, dialog, jaNeinZeile,
} from './ui.js';
import { hole, alle, speichere, loesche, neueId, wiederherstellen, benachrichtigen } from './db.js';
import {
  addTage, formatDatum, koeniginFarbe, varroaBewertung, varroaPhase, AMPEL_TEXT, VARROA_METHODEN, VARROA_QUELLE,
  BEWERTUNGEN, WEISELZELLEN, MASSNAHMEN_KURZ, wiedervorlagenFuer, durchsichtErledigt, durchsichtVorwahl, letzterFeldwert, naechstesVolkAmStand, voelkerNachStand, FUTTERARTEN, FUTTERZWECK, TRACHTEN,
  ARZNEIMITTEL, ANWENDUNGEN, BIOTECHNIK, wirkstoffZuMittel, BEUTEN, RASSEN, VOLK_HERKUNFT, KOENIGIN_HERKUNFT, VOLK_STATUS,
  naechsteVolkNummer, volkBezeichnung, formatZahl, imZeitraum, dezimalLesen, zahlEingabe, standAm,
  BRUTBILD, KRANKHEITSZEICHEN, faulbrutVerdacht, vereinigtBeiFaulbrut, VEREINIGEN_GESPERRT,
  GEWICHT_MIN, GEWICHT_MAX, gewichtPlausibel, letzteWaegung, gewichtAenderungText, wiegenErledigt,
  ernteNachBehandlung, honigraumBeiBehandlung,
} from './logik.js';
import {
  zustand, gehe, zurueck, betrieb, geraet, geraetSpeichern, heute, aktiveVoelker, beuteKachel, BEUTENFARBEN, nachNummer, mikroAnzeigen, kopfTitelSetzen, neuZeichnen, vetAnruf,
} from './kern.js';
import { parseBefehl } from './englisch.js';
import { sprachtextKuerzen } from './nachricht.js';
import { zuhoeren, sprechen, signal, erkennungsquelle, zuhoerenErlaubt } from './sprache.js';
import { volkAusSammelaufgaben, volkAufloesen } from './volkaktionen.js';
import { ablegerAnbieten } from './ableger.js';
import { vibrieren } from './haptik.js';
import { behandlungsHinweis } from './wetter.js';
import { entwurfLesen, entwurfSchreiben, entwurfLoeschen, entwurfAbweichend } from './entwurf.js';
import { fotoFeld } from './fotos.js';
import { chargeAufgabenAnlegen, chargeAufgabenAbgleichen, CHARGE_GEMERKT } from './charge.js';
import { tr, trf } from './i18n.js';

// Kurze Knopf-Beschriftungen; die Erklärung steht als Hinweis unter der Auswahl.
// Weiches Trennzeichen: bei 320 px bricht „Gemüll-diagnose“ mit Strich statt mitten im Wort.
const METHODE_KURZ = { gemuell: 'Gemüll\u00addiagnose', puderzucker: 'Puderzucker', auswaschen: 'Auswaschen', nachbehandlung: 'Nach Behandlung' };

// Kurzer Titel im Seitenkopf, wenn daneben noch das Volk steht
const KOPF_KURZ = { varroa: 'Varroa', ernte: 'Ernte' };

// Vorlagen für die üblichen Varroa-Mittel: füllen Wirkstoff, Anwendung, Einheit und Wartezeit vor
// Reihenfolge = Knöpfe; Oxalsäure sublimiert zuerst (am häufigsten). Api-Bioxal ist das in
// Deutschland für die Sublimation zugelassene Oxalsäure-Mittel; Menge in g je Volk.
const BEHANDLUNG_VORLAGEN = {
  oxsub: { label: 'Oxalsäure sublimiert', mittel: 'Api-Bioxal', wirkstoff: 'Oxalsäure', anwendung: 'Verdampfen', einheit: 'g', wartezeit: 0 },
  as60: { label: 'Ameisen\u00adsäure 60\u00a0%', mittel: 'Ameisensäure 60 % ad us. vet.', wirkstoff: 'Ameisensäure', anwendung: 'Verdunster', einheit: 'ml', wartezeit: 0 },
  ox35: { label: 'Oxalsäure 3,5\u00a0%', mittel: 'Oxalsäuredihydrat-Lösung 3,5 % ad us. vet.', wirkstoff: 'Oxalsäure', anwendung: 'Träufeln', einheit: 'ml', wartezeit: 0 },
  ms15: { label: 'Milch\u00adsäure 15\u00a0%', mittel: 'Milchsäure 15 % ad us. vet.', wirkstoff: 'Milchsäure', anwendung: 'Sprühen', einheit: 'ml', wartezeit: 0 },
  thymol: { label: 'Thymol', mittel: 'Thymovar', wirkstoff: 'Thymol', anwendung: 'Streifen', einheit: 'Streifen', wartezeit: 0 },
};

export const TYPEN = {
  durchsicht: { titel: 'Durchsicht', icon: 'durchsicht', mehrere: false },
  varroa: { titel: 'Varroa-Diagnose', icon: 'varroa', mehrere: false },
  behandlung: { titel: 'Behandlung', icon: 'behandlung', mehrere: true },
  fuetterung: { titel: 'Fütterung', icon: 'fuetterung', mehrere: true },
  ernte: { titel: 'Honigernte', icon: 'ernte', mehrere: false },
  gewicht: { titel: 'Gewicht', icon: 'gewicht', mehrere: false },
  notiz: { titel: 'Notiz', icon: 'notiz', mehrere: false },
};

// ---------------------------------------------------------------------------
// Formular-Modell: verbindet Feldnamen mit Bedienelementen (auch für das Diktat)
// ---------------------------------------------------------------------------

function formModell() {
  const felder = new Map();
  const m = {
    reg(name, el, art = 'text') {
      let get;
      let set;
      if (art === 'segmente') { get = () => el.wert; set = (v) => el.setze(v); }
      else if (art === 'chips') { get = () => [...el.werte]; set = (v, mischen) => el.setze(mischen ? [...new Set([...el.werte, ...v])] : v); }
      else if (art === 'zaehler') { get = () => el.wert; set = (v) => el.setze(v); }
      else if (art === 'zahl') { get = () => (el.value === '' ? null : Number(el.value)); set = (v) => { el.value = v ?? ''; }; }
      else if (art === 'dezimal') { get = () => dezimalLesen(el.value); set = (v) => { el.value = v === null || v === undefined || v === '' ? '' : zahlEingabe(v); }; }
      else if (art === 'haken') { get = () => el.checked; set = (v) => { el.checked = Boolean(v); }; }
      else if (art === 'notiz') { get = () => el.value.trim(); set = (v, mischen) => { el.value = mischen && el.value.trim() ? `${el.value.trim()}\n${v}` : v; }; }
      else { get = () => el.value.trim(); set = (v) => { el.value = v ?? ''; }; }
      felder.set(name, { el, get, set });
      return el;
    },
    wert(name) { const f = felder.get(name); return f ? f.get() : undefined; },
    feldElement(name) { const f = felder.get(name); return f ? f.el.closest('.feld, .ja-nein-zeile, .gruppe') || f.el : null; },
    werte() { const o = {}; for (const [n, f] of felder) o[n] = f.get(); return o; },
    anwenden(daten, { mischen = true } = {}) {
      const geaendert = [];
      for (const [k, v] of Object.entries(daten || {})) {
        // Abwahl per Diktat („Faulbrut nein“): diese Krankheitszeichen aus den Chips nehmen
        const f = k === 'krankheitOhne' ? felder.get('krankheit') : felder.get(k);
        if (!f || v === undefined) continue;
        if (k === 'krankheitOhne') f.set(f.get().filter((x) => !v.includes(x)), false);
        else f.set(v, mischen);
        f.el.dispatchEvent(new Event('change', { bubbles: true }));
        const ziel = f.el.closest('.feld, .ja-nein-zeile') || f.el;
        ziel.classList.remove('geaendert-blitz');
        void ziel.offsetWidth;
        ziel.classList.add('geaendert-blitz');
        geaendert.push(k);
      }
      return geaendert;
    },
  };
  return m;
}

function bewertungsFeld(modell, name, wert) {
  const b = BEWERTUNGEN[name];
  const el = modell.reg(name, segmente(name, [4, 3, 2, 1].map((s) => [s, b.stufen[s], s <= 2 ? 'seg-achtung' : '']), wert ?? null, { art: 'segmente-raster' }), 'segmente');
  return feld(b.titel, el);
}

export function letzteBehandlungMit(mittel) {
  return alle('eintraege').filter((e) => e.typ === 'behandlung' && e.mittel === mittel).sort((a, b) => (a.datum < b.datum ? 1 : -1))[0];
}

function letzterWert(typ, feldname) {
  const e = alle('eintraege').filter((x) => x.typ === typ && x[feldname]).sort((a, b) => (a.datum < b.datum ? 1 : -1))[0];
  return e ? e[feldname] : null;
}

// Zähler mit dem Wert des letzten passenden Eintrags vorbelegen und als „übernommen“ kennzeichnen,
// bis man ihn ändert. quelle() → { wert, datum } | null, sonst gilt standard.
// Liefert eine Funktion zum Auffrischen (z. B. wenn ein anderes Volk gewählt wird).
// Vorbelegt wird nur aus Einträgen der letzten VORBELEGUNG_TAGE (keine Volksstärke vom letzten Herbst im Frühjahr).
const VORBELEGUNG_TAGE = 60;
const vorbelegungSeit = () => addTage(heute(), -VORBELEGUNG_TAGE);

function vorbelegen(z, feldEl, quelle, standard = null) {
  const hinweis = h('p.feld-hinweis.uebernommen-hinweis', { id: feldId('uebernommen'), hidden: true });
  feldEl.append(hinweis);
  z.input.setAttribute('aria-describedby', hinweis.id);
  let uebernommen = false;
  const markieren = (r) => {
    uebernommen = Boolean(r);
    z.classList.toggle('zaehler-uebernommen', uebernommen);
    hinweis.hidden = !uebernommen;
    hinweis.textContent = tr(r ? trf`Wie am ${formatDatum(r.datum, { jahr: String(r.datum).slice(0, 4) !== heute().slice(0, 4) })} – übernommen` : '');
  };
  const auffrischen = () => {
    if (z.wert !== null && !uebernommen) return;
    const r = quelle();
    z.setze(r ? r.wert : standard);
    markieren(r);
  };
  z.addEventListener('input', () => markieren(null));
  z.addEventListener('change', () => markieren(null));
  auffrischen();
  return auffrischen;
}

// ---------------------------------------------------------------------------
// Eintrags-Formular
// ---------------------------------------------------------------------------

// Offenes Einzelformular mit Entwurfsschutz ({ sichern }); siehe entwurf.js
let einzelformular = null;
const sitzungsSpeicher = () => { try { return sessionStorage; } catch { return null; } };
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  const vorsorglich = () => { if (einzelformular) einzelformular.sichern(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') vorsorglich(); });
  window.addEventListener('pagehide', vorsorglich);
}

export function eintragFormular({ typ: typRoute, volkId, eintragId }) {
  const alt = eintragId ? hole('eintraege', eintragId) : null;
  if (eintragId && !alt) return { titel: 'Eintrag', zurueck: '/voelker', inhalt: h('p', 'Dieser Eintrag existiert nicht mehr.') };
  const typ = alt ? alt.typ : typRoute;
  const def = TYPEN[typ];
  if (!def) return { titel: 'Unbekannt', zurueck: '/heute', inhalt: h('p', 'Unbekannte Eintragsart.') };

  const vb = zustand.vorbelegung && zustand.vorbelegung.typ === typ ? zustand.vorbelegung : null;
  zustand.vorbelegung = null;
  const d = { ...(alt || {}), ...((vb && vb.felder) || {}) };
  const voelker = aktiveVoelker();
  const startIds = alt ? [alt.volkId] : vb && vb.volkIds && vb.volkIds.length ? vb.volkIds : volkId ? [volkId] : voelker.length === 1 ? [voelker[0].id] : [];
  const modell = formModell();
  const teile = [];
  // Gesprochener Wortlaut: aus dem Sprach-Fenster und jedes Diktat in diesem Formular (Feld sprachtext)
  const diktiert = vb && vb.sprachtext ? [vb.sprachtext] : [];

  // Datum & Volk
  const datumEl = modell.reg('datum', eingabe('datum', d.datum || (vb && vb.datum) || heute(), { type: 'date', max: addTage(heute(), 1), required: true }));
  let volkWahl;
  let wannGruppe;
  const mehrfach = def.mehrere && !alt;
  if (mehrfach) {
    const optionen = Object.fromEntries(voelker.map((v) => [v.id, volkBezeichnung(v)]));
    volkWahl = chips('volkIds', optionen, startIds);
    const alleKnopf = h('button.abschnitt-link', { type: 'button', onclick: () => { volkWahl.setze(volkWahl.werte.size === voelker.length ? [] : voelker.map((v) => v.id)); kopfAktualisieren(); } }, 'alle / keins');
    // Mehrere Stände: Chips je Stand, mit „alle am Stand …“ für die Standbehandlung
    const gruppen = voelkerNachStand(voelker, alle('staende'));
    if (gruppen.length > 1) {
      const knopfVon = new Map(Object.keys(optionen).map((id, i) => [id, volkWahl.children[i]]));
      volkWahl.classList.add('chips-gruppen');
      volkWahl.replaceChildren(...gruppen.map((g) => {
        const gIds = g.voelker.map((v) => v.id);
        const umschalten = () => {
          const neu = new Set(volkWahl.werte);
          const alleDrin = gIds.every((id) => neu.has(id));
          for (const id of gIds) { if (alleDrin) neu.delete(id); else neu.add(id); }
          volkWahl.setze([...neu]);
        };
        return h('div.chips-gruppe', { role: 'group', 'aria-label': g.name },
          h('button.abschnitt-link.chips-gruppe-link', { type: 'button', onclick: umschalten }, icon('stand', 18), h('span', g.standId ? trf`alle am Stand ${g.name}` : 'alle ohne Stand')),
          h('div.chips', gIds.map((id) => knopfVon.get(id))));
      }));
    }
    const voelkerLabel = h('span.feld-label.wachsen', { id: feldId('voelker') }, 'Völker');
    volkWahl.setAttribute('role', 'group');
    volkWahl.setAttribute('aria-labelledby', voelkerLabel.id);
    wannGruppe = gruppe('Wann & welche Völker', feld('Datum', datumEl), h('div.feld', h('div.zeile', voelkerLabel, alleKnopf), volkWahl));
  } else {
    const liste = alt && !voelker.some((v) => v.id === alt.volkId) ? [...voelker, hole('voelker', alt.volkId)].filter(Boolean) : voelker;
    volkWahl = auswahl('volkId', liste.map((v) => [v.id, volkBezeichnung(v)]), startIds[0], { leerText: 'Volk wählen …' });
    wannGruppe = gruppe('Wann & welches Volk', h('div.feld-paar', feld('Datum', datumEl), feld('Volk', volkWahl)));
  }
  const gewaehlteIds = () => (mehrfach ? [...volkWahl.werte] : [volkWahl.value].filter(Boolean));

  // Steht das Volk schon fest, schrumpft „Wann & welches Volk“ auf eine Zeile; ein Tipp klappt sie auf.
  const kopfTitel = alt ? trf`${KOPF_KURZ[typ] || def.titel} bearbeiten` : (KOPF_KURZ[typ] || def.titel);
  const wannKachel = h('span.wann-kachel');
  const wannText = h('span.wann-text');
  const kopfDaten = () => {
    const ids = gewaehlteIds();
    return { volk: ids.length === 1 ? hole('voelker', ids[0]) : null, zusatz: ids.length > 1 ? trf`${ids.length} Völker` : '' };
  };
  // Im Standrundgang gibt der Rundgang das Volk vor: die Zeile erscheint nur, wenn das Datum nicht heute ist
  const imRundgang = Boolean(zustand.folge && zustand.folge.rundgang && (!alt || zustand.folge.eintragId === alt.id));
  function kopfAktualisieren() {
    const { volk, zusatz } = kopfDaten();
    if (imRundgang && wannZeile && wannGruppe.hidden) wannZeile.hidden = datumEl.value === heute();
    if (document.body.contains(wannGruppe)) kopfTitelSetzen(kopfTitel, volk, zusatz, { kompakt: Boolean(alt) });
    const datumText = !datumEl.value ? 'ohne Datum' : datumEl.value === heute() ? 'Heute' : formatDatum(datumEl.value, { jahr: false });
    wannKachel.replaceChildren(volk ? beuteKachel(volk, 'mini') : icon('voelker', 22));
    wannText.replaceChildren(h('strong', datumText), h('span', volk ? volkBezeichnung(volk) : zusatz || 'kein Volk gewählt'));
  }
  let wannZeile = null;
  const wannAufklappen = () => {
    if (!wannZeile) return;
    wannZeile.hidden = true;
    wannGruppe.hidden = false;
  };
  if (startIds.length === 1 && hole('voelker', startIds[0])) {
    wannZeile = h('button.wann-zeile', { type: 'button', 'aria-label': 'Datum und Volk ändern', onclick: () => { wannAufklappen(); datumEl.focus({ preventScroll: true }); } },
      wannKachel, wannText, h('span.wann-aendern', 'ändern'));
    wannGruppe.hidden = true;
    teile.push(wannZeile, wannGruppe);
  } else {
    teile.push(wannGruppe);
  }
  datumEl.addEventListener('change', kopfAktualisieren);
  datumEl.addEventListener('input', kopfAktualisieren);
  volkWahl.addEventListener(mehrfach ? 'click' : 'change', kopfAktualisieren);
  kopfAktualisieren();

  const notizEl = modell.reg('notiz', textfeld('notiz', d.notiz, { placeholder: 'Beobachtungen, Besonderheiten …', 'aria-label': 'Notiz' }), 'notiz');
  let folgeBox = null;
  let folgeAuswahl = new Set();
  const folgeAbgewaehlt = new Set();
  let naechsteDurchsicht = null;
  let naechsteManuell = false;
  let erfolgskontrolle = null;
  let leisteAmpel = null;
  // Faulbrut-Verdacht aus einer früheren Durchsicht: bleibt vorgewählt, Abwählen räumt ihn aus
  let faulbrutFrueher = null;
  // Maßnahme „Vereinigt“ bei Faulbrut-Verdacht sperren (wird bei den Maßnahmen gesetzt)
  let vereinigtSperren = () => {};
  const aufraeumListe = [];
  // Der laufende Ablauf (zustand.folge) gilt für neue Einzel-Einträge und für den Eintrag, den er selbst zum Bearbeiten öffnet
  const ablauf = () => (zustand.folge && (!alt || zustand.folge.eintragId === alt.id) ? zustand.folge : null);
  // Entwurfsschutz nur für Einzelformulare; der Standrundgang (Ablauf) führt eigene Entwürfe
  const entwurfRoute = ablauf() ? null : zustand.route;
  let entwurfErledigt = false;
  const entwurfWeg = () => { if (entwurfRoute) { entwurfLoeschen(sitzungsSpeicher(), entwurfRoute); entwurfErledigt = true; } };
  // Vorbelegungen, die vom gewählten Volk abhängen
  const volkAuffrischen = [];

  // Hinweis, der von Datum und gewählten Völkern abhängt: text(Einträge des Volkes, Datum, Volk) → Text oder null
  const honigHinweis = (text) => {
    const p = h('p');
    const el = h('div.hinweis.hinweis-achtung', { hidden: true, 'aria-live': 'polite', 'data-hinweis': 'honig' }, icon('warnung', 20), p);
    const pruefen = () => {
      const zeilen = gewaehlteIds().map((id) => text(alle('eintraege').filter((e) => e.volkId === id), datumEl.value, hole('voelker', id))).filter(Boolean);
      el.hidden = !zeilen.length;
      p.textContent = tr(zeilen.join(' '));
    };
    for (const art of ['change', 'input']) datumEl.addEventListener(art, pruefen);
    // Auch „alle am Stand“ und Diktat ändern die Völkerwahl: danach rechnen
    wannGruppe.addEventListener('click', () => setTimeout(pruefen));
    wannGruppe.addEventListener('change', () => setTimeout(pruefen));
    pruefen();
    return el;
  };

  // ---------------- Durchsicht ----------------
  if (typ === 'durchsicht') {
    // Farbe nur, wo sie etwas bedeutet: „weisellos“ ist ein Alarm, „Königin nicht gesehen“ ist normal
    // Gewählt ist neutral; nur „weiselrichtig: nein“ (= weisellos) ist ein Alarm und wird rot
    const jn = (name, label, alarmBeiNein = false) => jaNeinZeile(label, modell.reg(name, jaNeinFeld(name, d[name] ?? null, ['ja', 'nein'], { alarmBeiNein }), 'segmente'));
    const gKoenigin = gruppe('Königin & Brut',
      jn('weiselrichtig', 'Weiselrichtig', true),
      jn('koeniginGesehen', 'Königin gesehen'),
      jn('stifte', 'Stifte (Eier)'),
      jn('offeneBrut', 'Offene Brut'),
      jn('verdeckelteBrut', 'Verdeckelte Brut'),
      feld('Brutbild', modell.reg('brutbild', segmente('brutbild', Object.entries(BRUTBILD).map(([k, v]) => [k, v, k === 'lueckig' ? 'seg-achtung' : '']), d.brutbild ?? null), 'segmente')));
    teile.push(gKoenigin);

    const staerke = modell.reg('besetzteWaben', zaehler('besetzteWaben', d.besetzteWaben, { max: 40, vorschlaege: [6, 8, 10, 12] }), 'zaehler');
    const brut = modell.reg('brutwaben', zaehler('brutwaben', d.brutwaben, { max: 30 }), 'zaehler');
    const feldStaerke = feld('Besetzte Wabengassen', staerke);
    const feldBrut = feld('Brutwaben', brut);
    if (!alt) {
      // Neue Durchsicht: Gassen und Brutwaben wie bei der letzten Durchsicht dieses Volkes
      const letzteDurchsicht = (name) => () => {
        const id = gewaehlteIds()[0];
        return id ? letzterFeldwert(alle('eintraege'), 'durchsicht', name, { volkId: id, seit: vorbelegungSeit() }) : null;
      };
      volkAuffrischen.push(vorbelegen(staerke, feldStaerke, letzteDurchsicht('besetzteWaben')), vorbelegen(brut, feldBrut, letzteDurchsicht('brutwaben')));
    }
    teile.push(gruppe('Volk',
      feldStaerke,
      feldBrut,
      feld('Futter', modell.reg('futter', segmente('futter', [['knapp', 'knapp', 'seg-achtung'], ['ausreichend', 'ausreichend'], ['reichlich', 'reichlich']], d.futter ?? null), 'segmente')),
      feld('Platz', modell.reg('platz', segmente('platz', [['ausreichend', 'ausreichend'], ['eng', 'braucht Platz', 'seg-achtung']], d.platz ?? null), 'segmente'))));

    const gWeisel = gruppe('Weiselzellen',
      modell.reg('weiselzellen', segmente('weiselzellen', Object.entries(WEISELZELLEN).map(([k, v]) => [k, v, ['bestiftet', 'offen', 'verdeckelt'].includes(k) ? 'seg-gefahr' : '']), d.weiselzellen ?? null, { art: 'segmente-umbruch', label: 'Weiselzellen' }), 'segmente'),
      h('p.feld-hinweis', 'Bestiftete, offene oder verdeckelte Zellen bedeuten Schwarmstimmung.'));
    teile.push(gWeisel);

    // Gesundheit: Faulbrut-Verdacht ist anzeigepflichtig – sofort zeigen, was zu tun ist
    const faulbrutHinweis = h('div.hinweis.hinweis-gefahr', { role: 'alert', hidden: true }, icon('warnung', 20),
      h('div.stapel.wachsen',
        h('p', h('strong', 'Faulbrut-Verdacht ist anzeigepflichtig. '), 'Veterinäramt informieren. Keine Waben, Honig oder Geräte abgeben, Volk nicht verstellen, Flugloch einengen (Räuberei vermeiden).'),
        vetAnruf()));
    // Neue Durchsicht bei offenem Verdacht: Chip vorbelegen, damit eine Kurz-Durchsicht ihn nicht stillschweigend beendet
    const frueherHinweis = h('p.feld-hinweis', { hidden: true });
    const verdachtFuer = () => {
      const id = alt ? null : gewaehlteIds()[0];
      return id ? faulbrutVerdacht(alle('eintraege').filter((e) => e.volkId === id), heute()) : null;
    };
    faulbrutFrueher = verdachtFuer();
    const startZeichen = [...new Set([...(d.krankheit || []), ...(faulbrutFrueher ? ['faulbrut_verdacht'] : [])])];
    let faulbrutVorher = startZeichen.includes('faulbrut_verdacht');
    const krankheit = modell.reg('krankheit', chips('krankheit', KRANKHEITSZEICHEN, startZeichen, {
      onchange: (liste) => {
        const jetzt = liste.includes('faulbrut_verdacht');
        faulbrutHinweis.hidden = !jetzt;
        if (jetzt && !faulbrutVorher) {
          vibrieren('lang');
          sprechenImDiktat('Achtung: Faulbrut-Verdacht ist anzeigepflichtig. Veterinäramt informieren und nichts aus dem Volk abgeben.');
        }
        faulbrutVorher = jetzt;
        vereinigtSperren();
      },
    }), 'chips');
    krankheit.children[Object.keys(KRANKHEITSZEICHEN).indexOf('faulbrut_verdacht')].classList.add('chip-gefahr');
    const frueherZeigen = () => {
      frueherHinweis.hidden = !faulbrutFrueher;
      frueherHinweis.textContent = tr(faulbrutFrueher ? trf`Faulbrut-Verdacht seit der Durchsicht vom ${formatDatum(faulbrutFrueher.datum, { jahr: faulbrutFrueher.datum.slice(0, 4) !== heute().slice(0, 4) })} übernommen. Erst abwählen, wenn das Veterinäramt den Verdacht ausgeräumt hat.` : '');
    };
    frueherZeigen();
    if (!alt) {
      // Anderes Volk gewählt: den übernommenen Verdacht mitwechseln
      volkAuffrischen.push(() => {
        const vorher = Boolean(faulbrutFrueher);
        faulbrutFrueher = verdachtFuer();
        const liste = new Set(krankheit.werte);
        if (faulbrutFrueher) liste.add('faulbrut_verdacht');
        else if (vorher) liste.delete('faulbrut_verdacht');
        krankheit.setze([...liste]);
        faulbrutVorher = liste.has('faulbrut_verdacht');
        faulbrutHinweis.hidden = !faulbrutVorher;
        frueherZeigen();
      });
    }
    faulbrutHinweis.hidden = !faulbrutVorher;
    teile.push(gruppe('Gesundheit', feld('Krankheitszeichen', krankheit), frueherHinweis, faulbrutHinweis));

    teile.push(gruppe('Beurteilung nach D.I.B.',
      bewertungsFeld(modell, 'sanftmut', d.sanftmut),
      bewertungsFeld(modell, 'wabensitz', d.wabensitz),
      bewertungsFeld(modell, 'schwarmtrieb', d.schwarmtrieb),
      h('p.feld-hinweis', 'Vierstufige Bewertung wie in den Zuchtrichtlinien des D.I.B. Die Durchschnittswerte erscheinen in der Auswertung.')));

    if (!alt) {
      folgeBox = h('div.stapel');
      // Vorwahl nach Jahreszeit; Schwarmzellen oder Weisellosigkeit stellen auf 7 Tage, solange man nicht selbst wählt
      naechsteDurchsicht = segmente('naechste', [[0, 'keine'], [7, '7'], [9, '9'], [14, '14'], [21, '21']], naechsteVorwahl(), { art: 'segmente-zahlen', onchange: () => { naechsteManuell = true; } });
      const befundAktualisieren = () => {
        folgenZeichnen();
        if (!naechsteManuell) naechsteDurchsicht.setze(naechsteVorwahl());
      };
      for (const g of [gKoenigin, gWeisel]) {
        g.addEventListener('click', befundAktualisieren);
        g.addEventListener('change', befundAktualisieren);
      }
      datumEl.addEventListener('change', befundAktualisieren);
    }
    const massnahmen = modell.reg('massnahmen', chips('massnahmen', MASSNAHMEN_KURZ, d.massnahmen || [], {
      onchange: () => { folgenZeichnen(); vereinigtSperren(); },
    }), 'chips');
    // Bei Faulbrut-Verdacht nicht vereinigen: der Chip ist gesperrt; schon gewählt (Diktat) bleibt er abwählbar,
    // Speichern lehnt ab (vereinigtBeiFaulbrut)
    const vereinigtChip = massnahmen.children[Object.keys(MASSNAHMEN_KURZ).indexOf('vereinigt')];
    const vereinigtGrund = h('p.feld-hinweis.segment-sperre', { id: feldId('vereinigtGesperrt'), hidden: true }, icon('schloss', 18), h('span', trf`${VEREINIGEN_GESPERRT}.`));
    vereinigtSperren = () => {
      const verdacht = vereinigtBeiFaulbrut({ massnahmen: ['vereinigt'], krankheit: [...krankheit.werte] }, alt);
      const gewaehlt = massnahmen.werte.has('vereinigt');
      vereinigtChip.disabled = verdacht && !gewaehlt;
      vereinigtGrund.hidden = !verdacht;
      if (verdacht) vereinigtChip.setAttribute('aria-describedby', vereinigtGrund.id); else vereinigtChip.removeAttribute('aria-describedby');
    };
    vereinigtSperren();
    teile.push(gruppe('Maßnahmen', massnahmen, vereinigtGrund));
    if (!alt) {
      teile.push(gruppe('Erinnerungen', folgeBox, feld('Nächste Durchsicht in Tagen', naechsteDurchsicht)));
    }
  }

  function befundWerte() {
    return { massnahmen: modell.wert('massnahmen') || [], weiselzellen: modell.wert('weiselzellen') ?? null, weiselrichtig: modell.wert('weiselrichtig') ?? null };
  }
  function naechsteVorwahl() {
    return durchsichtVorwahl(datumEl.value || heute(), befundWerte());
  }
  // Wiedervorlagen zu Befunden und Maßnahmen; abgewählte bleiben abgewählt, auch wenn die Liste neu entsteht
  function folgenZeichnen() {
    if (!folgeBox) return;
    const folgen = wiedervorlagenFuer(befundWerte());
    folgeAuswahl = new Set(folgen.map((f) => f.titel).filter((t) => !folgeAbgewaehlt.has(t)));
    folgeBox.replaceChildren(...(folgen.length ? folgen.map((f) => {
      const cb = h('input', { type: 'checkbox', checked: folgeAuswahl.has(f.titel), onchange: (e) => {
        if (e.target.checked) { folgeAuswahl.add(f.titel); folgeAbgewaehlt.delete(f.titel); } else { folgeAuswahl.delete(f.titel); folgeAbgewaehlt.add(f.titel); }
      } });
      return h('label.haken-zeile', cb, h('span', h('strong', trf`in ${f.tage}\u00a0Tagen: `), f.titel));
    }) : [h('p.feld-hinweis', 'Zu Schwarmzellen, Weisellosigkeit und den gewählten Maßnahmen schlägt die App passende Wiedervorlagen vor.')]));
  }
  if (typ === 'durchsicht') folgenZeichnen();

  // ---------------- Varroa ----------------
  if (typ === 'varroa') {
    const methode = modell.reg('methode', segmente('methode', Object.keys(VARROA_METHODEN).map((k) => [k, METHODE_KURZ[k]]), d.methode || 'gemuell', { art: 'segmente-raster', label: 'Methode' }), 'segmente');
    const milben = modell.reg('milben', zaehler('milben', d.milben, { max: 50000 }), 'zaehler');
    const tage = modell.reg('tage', zaehler('tage', d.tage ?? (alt ? 3 : null), { min: 1, max: 30 }), 'zaehler');
    const gramm = modell.reg('gramm', zaehler('gramm', d.gramm ?? 50, { min: 10, max: 500, schritt: 5, einheit: 'g' }), 'zaehler');
    const feldTage = feld('Tage auf der Windel', tage, 'Windel 3–7 Tage einlegen, alle abgefallenen Milben zählen.');
    // Neue Diagnose: Tage wie bei der letzten Gemülldiagnose
    if (!alt) vorbelegen(tage, feldTage, () => letzterFeldwert(alle('eintraege'), 'varroa', 'tage', { seit: vorbelegungSeit(), bedingung: (e) => (e.methode || 'gemuell') === 'gemuell' }), 3);
    const feldGramm = feld('Bienenprobe', gramm, '50 g ≈ ein voller Probenbecher ≈ 500 Bienen (aus dem Honigraum oder von der Randwabe).');
    const ergebnis = h('div.ergebnis', { 'aria-live': 'polite' });
    const methodeHinweis = h('p.feld-hinweis');
    // Kompakte Live-Ampel in der Speichern-Leiste, solange die Ergebniskarte nicht im Bild ist
    leisteAmpel = h('button.leiste-ampel', { type: 'button', hidden: true, onclick: () => ergebnis.scrollIntoView({ block: 'center', behavior: 'smooth' }) });
    let ergebnisSichtbar = false;
    let ampelWert = false;
    const leisteAmpelZeigen = () => { leisteAmpel.hidden = ergebnisSichtbar || !ampelWert; };
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(([e]) => { ergebnisSichtbar = e.isIntersecting; leisteAmpelZeigen(); }, { rootMargin: '-70px 0px -190px 0px', threshold: 0.35 });
      io.observe(ergebnis);
      aufraeumListe.push(() => io.disconnect());
    }
    const aktualisieren = () => {
      const mth = methode.wert || 'gemuell';
      const proz = mth === 'puderzucker' || mth === 'auswaschen';
      feldTage.hidden = proz;
      feldGramm.hidden = !proz;
      methodeHinweis.textContent = tr({ gemuell: 'Natürlicher Milbenfall auf der Windel.', puderzucker: 'Puderzuckermethode: Milben aus einer Bienenprobe.', auswaschen: 'Auswaschmethode: Milben aus einer Bienenprobe.', nachbehandlung: 'Milbenfall nach einer Behandlung – zählt nicht für die Ampel.' }[mth] || '');
      const b = varroaBewertung({ datum: datumEl.value || heute(), methode: mth, milben: milben.wert, tage: tage.wert, gramm: gramm.wert });
      ergebnis.dataset.stufe = b.stufe || '';
      ampelWert = b.wert !== null;
      leisteAmpel.dataset.stufe = b.stufe || '';
      leisteAmpel.setAttribute('aria-label', tr(ampelWert ? trf`${formatZahl(b.wert, 2)} ${b.einheit}${b.stufe ? trf`, Ampel ${AMPEL_TEXT[b.stufe]}` : ''} – zum Ergebnis` : 'Zum Ergebnis'));
      leisteAmpel.replaceChildren(h('span.leiste-ampel-lampe', { 'aria-hidden': 'true' }),
        ...(ampelWert ? [h('span.leiste-ampel-wert', trf`${formatZahl(b.wert, 2)}${b.einheit === '% Befall' ? '\u00a0%' : '/Tag'}`)] : []));
      leisteAmpelZeigen();
      // Ohne Milbenzahl gibt es weder Stufe noch Empfehlung – null darf nicht als Text erscheinen
      ergebnis.replaceChildren(...[
        h('div.ergebnis-kopf',
          h('span.ergebnis-ampel', { 'aria-hidden': 'true' }, h('i.ampel-rot'), h('i.ampel-gelb'), h('i.ampel-gruen')),
          h('span.ergebnis-phase', trf`${b.phase}`)),
        b.wert === null ? h('span.ergebnis-leer', 'Milbenzahl eingeben – die Ampel erscheint sofort.')
          : h('div.ergebnis-zahl', h('span.ergebnis-wert', formatZahl(b.wert, 2)), h('span.ergebnis-einheit', b.einheit)),
        b.stufe ? h('strong.ergebnis-stufe', icon(b.stufe === 'gruen' ? 'haken' : 'warnung', 22), h('span', trf`Ampel: ${AMPEL_TEXT[b.stufe]}`)) : null,
        b.empfehlung ? h('span.ergebnis-empfehlung', b.empfehlung) : null,
        h('span.ergebnis-quelle', VARROA_QUELLE)].filter(Boolean));
    };
    for (const el of [methode, milben, tage, gramm, datumEl]) {
      el.addEventListener('click', aktualisieren);
      el.addEventListener('input', aktualisieren);
      el.addEventListener('change', aktualisieren);
    }
    teile.push(gruppe('Messung', h('div.feld', h('span.feld-label', 'Methode'), methode, methodeHinweis), feld('Gezählte Milben', milben), feldTage, feldGramm));
    teile.push(ergebnis);
    setTimeout(aktualisieren);
  }

  // ---------------- Behandlung ----------------
  if (typ === 'behandlung') {
    const art = modell.reg('art', segmente('art', [['arzneimittel', 'Tier\u00adarznei\u00admittel'], ['biotechnisch', 'Bio\u00adtechnisch']], d.art || 'arzneimittel', { spalten: 2, label: 'Art der Behandlung' }), 'segmente');
    const listeId = 'mittel-liste';
    const mittel = modell.reg('mittel', eingabe('mittel', d.mittel, { list: listeId, placeholder: 'z. B. Formivar 60', autocomplete: 'off' }));
    const datalist = h('datalist', { id: listeId }, ARZNEIMITTEL.map((a) => h('option', { value: tr(a.name) })));
    const wirkstoff = modell.reg('wirkstoff', eingabe('wirkstoff', d.wirkstoff));
    const anwendung = modell.reg('anwendung', auswahl('anwendung', ANWENDUNGEN, d.anwendung));
    const menge = modell.reg('menge', eingabe('menge', d.menge, { type: 'number', inputmode: 'decimal', step: 'any', min: 0 }), 'zahl');
    const einheit = modell.reg('einheit', auswahl('einheit', ['ml', 'g', 'Streifen', 'Stück'], d.einheit || 'ml', { leer: false }));
    const charge = modell.reg('charge', eingabe('charge', d.charge, { autocapitalize: 'characters', placeholder: 'auch später' }));
    // „Wie zuletzt“: Bezugsquelle und Anwender/in aus der vorigen Behandlung übernehmen
    const neu = !alt;
    const bezug = modell.reg('bezugsquelle', eingabe('bezugsquelle', d.bezugsquelle ?? (neu ? letzterWert('behandlung', 'bezugsquelle') : ''), { placeholder: 'z. B. Apotheke' }));
    const beleg = modell.reg('beleg', eingabe('beleg', d.beleg, { placeholder: 'Rechnungs-Nr.' }));
    const wartezeit = modell.reg('wartezeit', zaehler('wartezeit', d.wartezeit ?? 0, { max: 365, einheit: 'Tage' }), 'zaehler');
    const bis = modell.reg('bis', eingabe('bis', d.bis, { type: 'date' }));
    const anwender = modell.reg('anwender', eingabe('anwender', d.anwender ?? ((neu && letzterWert('behandlung', 'anwender')) || betrieb().imkerName)));
    // Mittel und Anwendung: Api-Bioxal geträufelt ist nicht „Oxalsäure sublimiert“
    const vorlageFuer = (name, anw) => (Object.entries(BEHANDLUNG_VORLAGEN).find(([, x]) => x.mittel === name && (!anw || x.anwendung === anw)) || [null])[0];
    const vorlagen = segmente('vorlage', Object.entries(BEHANDLUNG_VORLAGEN).map(([k, x]) => [k, x.label]), vorlageFuer(d.mittel, d.anwendung), {
      art: 'segmente-raster',
      label: 'Vorlage',
      onchange: (k) => {
        const x = BEHANDLUNG_VORLAGEN[k];
        if (!x) return;
        mittel.value = x.mittel;
        mittel.dispatchEvent(new Event('change'));
        wirkstoff.value = x.wirkstoff;
        anwendung.value = x.anwendung;
        einheit.value = x.einheit;
        wartezeit.setze(x.wartezeit);
        vorlagen.setze(k); // das change-Ereignis oben prüfte noch die alte Anwendung
        for (const el of [mittel, wirkstoff, anwendung, einheit, wartezeit]) {
          const z = el.closest('.feld') || el;
          z.classList.remove('geaendert-blitz'); void z.offsetWidth; z.classList.add('geaendert-blitz');
        }
      },
    });
    const vorlageZeigen = () => vorlagen.setze(vorlageFuer(mittel.value, anwendung.value));
    mittel.addEventListener('input', vorlageZeigen);
    mittel.addEventListener('change', vorlageZeigen);
    anwendung.addEventListener('change', vorlageZeigen);
    let wirkstoffAuto = !d.wirkstoff;
    wirkstoff.addEventListener('input', () => { wirkstoffAuto = false; });
    mittel.addEventListener('change', () => {
      if (wirkstoffAuto || !wirkstoff.value) { wirkstoff.value = wirkstoffZuMittel(mittel.value); wirkstoffAuto = true; }
      const vorher = letzteBehandlungMit(mittel.value);
      if (vorher) {
        if (!charge.value && vorher.charge) charge.value = vorher.charge;
        if (!bezug.value && vorher.bezugsquelle) bezug.value = vorher.bezugsquelle;
        if (!beleg.value && vorher.beleg) beleg.value = vorher.beleg;
        if (!anwendung.value && vorher.anwendung) anwendung.value = vorher.anwendung;
        if (!menge.value && vorher.menge) { menge.value = vorher.menge; einheit.value = vorher.einheit || 'ml'; }
      }
    });
    const verfahren = modell.reg('verfahren', auswahl('verfahren', Object.entries(BIOTECHNIK), d.verfahren));
    // Beleg und Bezugsquelle lassen sich später am Schreibtisch ergänzen
    const nachweis = h('details.nachweis', { open: Boolean(d.beleg) },
      h('summary.nachweis-kopf', h('span.wachsen', 'Nachweis', h('small', 'Bezugsquelle & Beleg – später ergänzen')), h('span.aufklapp-pfeil', icon('weiter', 20))),
      h('div.stapel.nachweis-inhalt', feld('Bezugsquelle', bezug), feld('Beleg', beleg)));
    const gArznei = gruppe('Tierarzneimittel (Bestandsbuch)',
      h('div.feld', h('span.feld-label', 'Vorlage'), vorlagen, h('p.feld-hinweis', 'Füllt Wirkstoff, Anwendung, Einheit und Wartezeit aus; Charge und Bezugsquelle wie zuletzt.')),
      feld('Arzneimittel', h('div', mittel, datalist)),
      behandlungsHinweis({ felder: { mittel, wirkstoff, anwendung, datum: datumEl }, volkIds: gewaehlteIds, beobachten: [volkWahl] }),
      honigHinweis((ev, datum, v) => (honigraumBeiBehandlung(ev, datum)
        ? trf`${volkBezeichnung(v)}: Laut Stockkarte ist der Honigraum aufgesetzt. In der Packungsbeilage prüfen, ob das Mittel dann erlaubt ist.` : null)),
      h('div.feld-paar', feld('Wirkstoff', wirkstoff), feld('Anwendung', anwendung)),
      h('div.feld-paar', feld('Menge je Volk', menge), feld('Einheit', einheit)),
      h('div.feld-paar', feld('Chargen-Nr.', charge), feld('Behandlung bis', bis)),
      feld('Wartezeit Honig', wartezeit),
      feld('Anwender/in', anwender),
      nachweis);
    const gBio = gruppe('Biotechnisches Verfahren', feld('Verfahren', verfahren));
    if (!alt) {
      erfolgskontrolle = h('input', { type: 'checkbox', checked: true });
      gArznei.append(h('label.haken-zeile', erfolgskontrolle, h('span', 'Erinnerung: Behandlungserfolg 14\u00a0Tage nach Behandlungsende kontrollieren')));
    }
    const sichtbar = () => { gArznei.hidden = art.wert === 'biotechnisch'; gBio.hidden = art.wert !== 'biotechnisch'; };
    art.addEventListener('click', sichtbar);
    art.addEventListener('change', sichtbar);
    sichtbar();
    teile.push(gruppe('Art', art), gArznei, gBio);
    if (!d.mittel && !alt) setTimeout(() => { if (vb && vb.felder && vb.felder.mittel) mittel.dispatchEvent(new Event('change')); });
  }

  // ---------------- Fütterung ----------------
  if (typ === 'fuetterung') {
    const art = modell.reg('futterart', auswahl('futterart', FUTTERARTEN, d.futterart || letzterWert('fuetterung', 'futterart') || 'Zuckerlösung 3:2', { leer: false }));
    const menge = modell.reg('menge', zaehler('menge', d.menge, { max: 50, schritt: 0.5, einheit: 'kg', vorschlaege: [2.5, 5, 8, 10] }), 'zaehler');
    const feldMenge = feld('Menge je Volk', menge, '1 Liter Zuckerlösung 3:2 wiegt etwa 1,3 kg.');
    // Neue Fütterung: Menge wie bei der letzten Fütterung
    if (!alt) vorbelegen(menge, feldMenge, () => letzterFeldwert(alle('eintraege'), 'fuetterung', 'menge', { seit: vorbelegungSeit() }));
    const standardZweck = imZeitraum(heute(), '07-15', '10-15') ? 'Einfütterung' : '';
    const zweck = modell.reg('zweck', auswahl('zweck', FUTTERZWECK, d.zweck ?? standardZweck));
    teile.push(gruppe('Futter', feld('Futterart', art), feldMenge, feld('Zweck', zweck)));
  }

  // ---------------- Ernte ----------------
  if (typ === 'ernte') {
    const sorte = modell.reg('sorte', eingabe('sorte', d.sorte, { list: 'tracht-liste', placeholder: 'z. B. Raps, Linde' }));
    const liste = h('datalist', { id: 'tracht-liste' }, TRACHTEN.map((t) => h('option', { value: tr(t) })));
    const menge = modell.reg('menge', zaehler('menge', d.menge, { max: 2000, schritt: 0.5, einheit: 'kg' }), 'zaehler');
    const waben = modell.reg('waben', zaehler('waben', d.waben, { max: 500 }), 'zaehler');
    const wasser = modell.reg('wassergehalt', eingabe('wassergehalt', typeof d.wassergehalt === 'number' ? zahlEingabe(d.wassergehalt) : d.wassergehalt, { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'z. B. 17,2' }), 'dezimal');
    const wasserHinweis = h('p.feld-hinweis');
    const pruefen = () => {
      const w = dezimalLesen(wasser.value);
      wasserHinweis.textContent = tr(w === null ? 'Für das Glas des D.I.B. höchstens 18 % (Honigverordnung: 20 %).'
        : !Number.isFinite(w) ? 'Bitte eine Zahl eingeben, z. B. 17,2.'
          : w < 10 || w > 30 ? 'Ungewöhnlicher Wert – bitte prüfen (üblich sind 15–20 %).'
            : w > 20 ? 'Über 20 %: Honig darf so nicht verkauft werden – Gärgefahr.'
              : w > 18 ? 'Über 18 %: zu feucht für das Glas des D.I.B.' : 'Wassergehalt in Ordnung.');
    };
    wasser.addEventListener('input', pruefen);
    wasser.addEventListener('change', pruefen);
    pruefen();
    const los = modell.reg('los', eingabe('los', d.los, { placeholder: 'z. B. L-2026-03' }));
    const ab = modell.reg('honigraumAb', h('input', { type: 'checkbox', checked: Boolean(d.honigraumAb) }), 'haken');
    teile.push(gruppe('Ernte',
      honigHinweis((ev, datum) => {
        const b = ernteNachBehandlung(ev, datum);
        if (!b) return null;
        const mittel = b.eintrag.mittel || b.eintrag.wirkstoff || 'einem Arzneimittel';
        const am = formatDatum(b.eintrag.datum);
        return b.grund === 'wartezeit' ? trf`Wartezeit läuft noch bis ${formatDatum(b.frei)}: Volk am ${am} mit ${mittel} behandelt.`
          : trf`Volk am ${am} mit ${mittel} behandelt. In der Packungsbeilage prüfen, ob dieser Honig geerntet werden darf.`;
      }),
      feld('Tracht / Sorte', h('div', sorte, liste)),
      feld('Menge', menge),
      feld('Honigwaben', waben),
      h('div.feld', h('label.feld-label', { for: wasser.id }, 'Wassergehalt in %'), wasser, wasserHinweis),
      feld('Los-Nummer', los),
      h('label.haken-zeile', ab, h('span', 'Honigraum dabei abgenommen'))));
  }

  // ---------------- Gewicht ----------------
  if (typ === 'gewicht') {
    // Vergleich mit der vorigen Wägung dieses Volkes (beim Bearbeiten: vor diesem Eintrag)
    const vorher = () => {
      const id = gewaehlteIds()[0];
      return id ? letzteWaegung(alle('eintraege'), id, { vor: alt || { datum: datumEl.value || heute() } }) : null;
    };
    const v0 = vorher();
    const kg = modell.reg('kg', zaehler('kg', d.kg, { min: GEWICHT_MIN, max: GEWICHT_MAX, schritt: 0.1, einheit: 'kg', start: v0 ? v0.kg : null }), 'zaehler');
    const vergleich = h('p.feld-hinweis.gewicht-vergleich', { 'aria-live': 'polite' });
    const feldKg = feld('Gewicht der Beute', kg);
    feldKg.append(vergleich);
    const vergleichen = () => {
      const v = vorher();
      const w = kg.wert;
      const datum = datumEl.value || heute();
      if (!v) vergleich.textContent = tr('Erste Wägung dieses Volkes.');
      else if (w > 0) vergleich.textContent = tr(trf`${gewichtAenderungText(w - v.kg, v.datum, datum)} (damals ${formatZahl(v.kg)}\u00a0kg)`);
      else vergleich.textContent = tr(trf`Zuletzt gewogen am ${formatDatum(v.datum, { jahr: v.datum.slice(0, 4) !== datum.slice(0, 4) })}: ${formatZahl(v.kg)}\u00a0kg`);
    };
    for (const art of ['input', 'change', 'click']) kg.addEventListener(art, vergleichen);
    datumEl.addEventListener('change', vergleichen);
    volkAuffrischen.push(vergleichen);
    vergleichen();
    teile.push(gruppe('Stockwaage', feldKg,
      h('p.feld-hinweis', trf`Ganze Beute samt Deckel, möglichst immer zur gleichen Tageszeit. Plausibel sind ${GEWICHT_MIN}–${GEWICHT_MAX}\u00a0kg.`)));
  }

  // ---------------- Notiz ----------------
  if (typ === 'notiz') {
    const text = modell.reg('text', textfeld('text', d.text, { rows: 6, placeholder: 'Was möchtest du festhalten?', 'aria-label': 'Notiz' }), 'notiz');
    teile.push(gruppe('Notiz', text));
  } else {
    teile.push(gruppe('Notiz', notizEl));
  }

  teile.push(gruppe('Fotos', modell.reg('fotos', fotoFeld(d.fotos), 'chips')));

  if (volkAuffrischen.length) volkWahl.addEventListener(mehrfach ? 'click' : 'change', () => { for (const f of volkAuffrischen) f(); });

  // ---------------- Speichern ----------------
  // Sperre gegen paralleles Auslösen (Doppeltipp, Enter, Diktat „speichern“)
  let speichertGerade = false;
  // Fehlende Pflichtangabe beim letzten Versuch (für das Diktat: melden und weiter zuhören)
  let pflichtFehler = null;
  // weiter: nach dem Speichern das Formular für das nächste Volk (nach Nummer) öffnen und weiter diktieren
  // folgeZiel: im Ablauf statt des nächsten Volks diese Route öffnen (z. B. „Rundgang beenden“ nach dem Speichern)
  async function speichern({ weiter = false, folgeZiel = null } = {}) {
    if (speichertGerade) return false;
    speichertGerade = true;
    pflichtFehler = null;
    speichernKnopf.disabled = true;
    let fertig = false;
    try {
      fertig = await speichernAusfuehren({ weiter, folgeZiel });
      return fertig;
    } catch (err) {
      console.error(err);
      const text = 'Nicht gespeichert – bitte erneut versuchen';
      toast(text);
      vibrieren('lang');
      if (geraet().sprachausgabe) sprechen(text);
      return false;
    } finally {
      // Nach Erfolg bleibt der Knopf gesperrt, bis die Ansicht wechselt (zurueck() kommt verzögert)
      if (!fertig) { speichertGerade = false; speichernKnopf.disabled = false; }
    }
  }

  // Bei einem erneuten Versuch nach einem Fehler dieselben Ids verwenden, damit nichts doppelt entsteht
  const neueIds = new Map();

  async function speichernAusfuehren({ weiter = false, folgeZiel = null } = {}) {
    const w = modell.werte();
    const ids = def.mehrere && !alt ? [...volkWahl.werte] : [volkWahl.value].filter(Boolean);
    const fehler = [];
    if (!ids.length) fehler.push(def.mehrere ? 'Bitte mindestens ein Volk wählen.' : 'Bitte ein Volk wählen.');
    if (!w.datum) fehler.push('Bitte ein Datum angeben.');
    if (typ === 'varroa' && (w.milben === null || w.milben === undefined)) fehler.push('Bitte die Zahl der Milben eingeben.');
    if (typ === 'fuetterung' && !(w.menge > 0)) fehler.push('Bitte die Futtermenge eingeben.');
    if (typ === 'ernte' && !(w.menge > 0)) fehler.push('Bitte die Erntemenge eingeben.');
    if (typ === 'gewicht' && !gewichtPlausibel(w.kg)) fehler.push(w.kg ? trf`Gewicht bitte zwischen ${GEWICHT_MIN} und ${GEWICHT_MAX} kg angeben.` : 'Bitte das Gewicht eingeben.');
    if (typ === 'notiz' && !w.text) fehler.push('Die Notiz ist leer.');
    if (typ === 'durchsicht' && vereinigtBeiFaulbrut(w, alt)) fehler.push(trf`${VEREINIGEN_GESPERRT}. Bitte „Vereinigt“ abwählen.`);
    if (typ === 'behandlung' && w.art !== 'biotechnisch' && !w.mittel) fehler.push('Bitte das Arzneimittel angeben (Pflicht für das Bestandsbuch).');
    if (typ === 'behandlung' && w.art === 'biotechnisch' && !w.verfahren) fehler.push('Bitte das Verfahren wählen.');
    const wasserOk = (x) => x >= 10 && x <= 30;
    const wg = typ === 'ernte' ? w.wassergehalt : null;
    if (wg !== null && wg !== undefined && !wasserOk(wg) && !(Number.isFinite(wg) && (wasserOk(wg / 10) || wasserOk(wg / 100)))) fehler.push('Wassergehalt bitte zwischen 10 und 30 % angeben, z. B. 17,2.');
    if (fehler.length) {
      pflichtFehler = fehler[0];
      if (!ids.length || !w.datum) wannAufklappen();
      toast(fehler[0]);
      vibrieren('lang');
      if (geraet().sprachausgabe) sprechen(fehler[0]);
      return false;
    }
    // „172“ statt „17,2“ (oder „1725“ statt „17,25“): Komma vergessen
    if (wg !== null && wg !== undefined && !wasserOk(wg)) {
      const vorschlag = wasserOk(wg / 10) ? Math.round(wg * 10) / 100 : Math.round(wg) / 100;
      const ok = await dialog({
        titel: 'Wassergehalt prüfen',
        text: trf`${zahlEingabe(wg)} % ist kein möglicher Wassergehalt. Meintest du ${zahlEingabe(vorschlag)} %?`,
        knoepfe: [{ text: 'Korrigieren', wert: false }, { text: 'Übernehmen', wert: true, primaer: true }],
      });
      if (!ok) return false;
      w.wassergehalt = vorschlag;
    }

    // Übernommenen Faulbrut-Verdacht abgewählt: ausdrücklich ausgeräumt (beendet Warnkarte und Signal)
    if (typ === 'durchsicht' && !alt && faulbrutFrueher && !(w.krankheit || []).includes('faulbrut_verdacht')) w.faulbrutAusgeraeumt = true;
    const felder = { ...w };
    delete felder.datum;
    const weg = [];
    if (!felder.fotos.length) weg.push('fotos');
    if (typ === 'behandlung') {
      if (felder.art === 'biotechnisch') weg.push('mittel', 'wirkstoff', 'anwendung', 'menge', 'einheit', 'charge', 'bezugsquelle', 'beleg', 'wartezeit', 'bis', 'anwender');
      else weg.push('verfahren');
    }
    for (const k of weg) delete felder[k];
    if (diktiert.length) felder.sprachtext = sprachtextKuerzen([alt && alt.sprachtext, ...diktiert].filter(Boolean).map((x) => tr(x)).join(' · '));
    const gespeichert = [];
    for (const id of ids) {
      // Beim Bearbeiten bleiben Metadaten wie beispiel, quelle und standId erhalten
      const datensatz = { ...(alt || {}), ...felder, typ, volkId: id, datum: w.datum };
      for (const k of weg) delete datensatz[k];
      // Stand zum Zeitpunkt des Eintrags merken (Bestandsbuch: Standort der Bienen bei der Behandlung);
      // bei nachgetragenen Einträgen der Stand an jenem Tag laut Wanderungen
      if (!alt || alt.volkId !== id || alt.datum !== w.datum) {
        const standId = standAm(id, w.datum, alle('eintraege'), hole('voelker', id));
        const stand = standId ? hole('staende', standId) : null;
        if (standId) datensatz.standId = standId;
        else delete datensatz.standId;
        // Name mitschreiben: bleibt im Bestandsbuch lesbar, auch wenn der Stand später gelöscht wird
        if (stand) datensatz.standName = stand.name;
        else delete datensatz.standName;
      } else if (datensatz.standId && !datensatz.standName) {
        const stand = hole('staende', datensatz.standId);
        if (stand) datensatz.standName = stand.name;
      }
      if (!alt) {
        if (!neueIds.has(id)) neueIds.set(id, neueId());
        datensatz.id = neueIds.get(id);
      }
      gespeichert.push(await speichere('eintraege', datensatz));
    }
    // Ohne Charge: eine Aufgabe fragt später danach; mit Charge nachgetragen ist sie erledigt
    const ohneCharge = typ === 'behandlung' ? await chargeAufgabenAnlegen(gespeichert) : 0;
    if (alt && typ === 'behandlung') await chargeAufgabenAbgleichen();

    // Wiedervorlagen
    let aufgaben = 0;
    const erledigte = [];
    if (!alt) {
      const neueAufgabe = async (titel, faellig, vId) => { await speichere('aufgaben', { titel, faellig, volkId: vId, erledigt: false, quelle: typ }); aufgaben += 1; };
      if (typ === 'durchsicht') {
        // Kontrollen aus früheren Durchsichten sind mit dieser erledigt, soweit sie den Befund erfasst (sonst häufen sich die Erinnerungen)
        for (const a of durchsichtErledigt(alle('aufgaben'), ids[0], w.datum, { befund: w })) {
          erledigte.push(a);
          await speichere('aufgaben', { ...a, erledigt: true, erledigtAm: w.datum });
        }
        for (const f of wiedervorlagenFuer({ massnahmen: w.massnahmen || [], weiselzellen: w.weiselzellen ?? null, weiselrichtig: w.weiselrichtig ?? null })) {
          if (folgeAuswahl.has(f.titel)) await neueAufgabe(f.titel, addTage(w.datum, f.tage), ids[0]);
        }
        if (naechsteDurchsicht && naechsteDurchsicht.wert) await neueAufgabe('Durchsicht', addTage(w.datum, naechsteDurchsicht.wert), ids[0]);
      }
      // „Futtervorrat wiegen“ & Co. sind mit der Wägung erledigt
      if (typ === 'gewicht') {
        for (const a of wiegenErledigt(alle('aufgaben'), ids[0], w.datum)) {
          erledigte.push(a);
          await speichere('aufgaben', { ...a, erledigt: true, erledigtAm: w.datum });
        }
      }
      if (typ === 'behandlung' && w.art !== 'biotechnisch' && erfolgskontrolle && erfolgskontrolle.checked) {
        for (const id of ids) await neueAufgabe('Behandlungserfolg kontrollieren (Gemülldiagnose)', addTage(w.bis || w.datum, 14), id);
      }
    }
    entwurfWeg();
    const was = ids.length > 1 ? trf`${def.titel} für ${ids.length} Völker gespeichert` : trf`${def.titel} gespeichert`;
    vibrieren('doppelt');
    const erinnert = (ohneCharge ? trf` · ${CHARGE_GEMERKT}` : '') + (aufgaben ? trf` · ${aufgaben} Erinnerung${aufgaben > 1 ? 'en' : ''} angelegt` : '')
      + (erledigte.length === 1 ? trf` · „${erledigte[0].titel}“ erledigt` : erledigte.length ? trf` · ${erledigte.length} Erinnerungen erledigt` : '');
    // Automatisch erledigte Erinnerungen lassen sich wieder öffnen, solange der Toast keine andere Aktion trägt
    const wiederOeffnen = erledigte.length ? {
      aktion: erledigte.length === 1 ? 'Erinnerung öffnen' : 'Erinnerungen öffnen',
      dauer: 6000,
      beiAktion: async () => {
        for (const a of erledigte) await speichere('aufgaben', { ...(hole('aufgaben', a.id) || a), erledigt: false, erledigtAm: null });
        toast(erledigte.length === 1 ? 'Erinnerung wieder offen' : 'Erinnerungen wieder offen');
      },
    } : undefined;
    const einzeln = !alt && ids.length === 1;
    const sprachausgabe = geraet().sprachausgabe;
    // Ablauf über mehrere Völker (Standrundgang): er bestimmt das nächste Formular
    const folge = ids.length === 1 ? ablauf() : null;
    // Faulbrut-Verdacht: nicht mit denselben Handschuhen und Geräten gleich ans nächste Volk (Verschleppung)
    const faulbrut = typ === 'durchsicht' && ids.length === 1 && (einzeln || folge) && (w.krankheit || []).includes('faulbrut_verdacht');
    const HYGIENE = 'Vor dem nächsten Volk Handschuhe wechseln, Stockmeißel und Geräte reinigen. Veterinäramt informieren.';
    if (faulbrut && folge) {
      vibrieren('lang');
      if (sprachausgabe) sprechen(trf`${was}. Faulbrut-Verdacht. ${HYGIENE}`);
      // Im Rundgang als gespeichert vermerken; „Zur Stockkarte“ unterbricht ihn (fortsetzen später über die Stand-Karte)
      const ziel = folge.naechste(ids[0], alt ? alt.id : neueIds.get(ids[0]));
      const r = folgeZiel ? 'weiter' : await dialog({
        titel: 'Faulbrut-Verdacht – Rundgang unterbrechen?',
        text: trf`${was}. ${HYGIENE}`,
        knoepfe: [{ text: 'Rundgang fortsetzen', wert: 'weiter' }, { text: 'Zur Stockkarte', wert: 'karte', primaer: true }],
      });
      toast(trf`${was}${erinnert}`);
      if (r === 'weiter') {
        folgeGehen(folgeZiel ? folgeZiel() : ziel, { sonst: `/volk/${ids[0]}` });
        return true;
      }
      if (zustand.folge === folge) zustand.folge = null;
      zustand.diktatFortsetzen = false;
      if (zustand.aufraeumen) zustand.aufraeumen();
      gehe(`/volk/${ids[0]}`, { ersetzen: true });
      return true;
    }
    if (faulbrut) {
      // Kein „weiter“ und keine Toast-Aktion zum nächsten Volk: zurück zur Stockkarte mit der Notfallkarte
      zustand.aufraeumen && zustand.aufraeumen();
      toast(trf`${was} · Faulbrut-Verdacht: Handschuhe wechseln, Geräte reinigen`, { dauer: 8000 });
      vibrieren('lang');
      if (sprachausgabe) sprechen(trf`${was}. Faulbrut-Verdacht. ${weiter ? 'Ich gehe nicht gleich zum nächsten Volk. ' : ''}${HYGIENE}`);
      zurueck(`/volk/${ids[0]}`);
      return true;
    }
    if (folge) {
      toast(trf`${was}${erinnert}`);
      if (sprachausgabe) sprechen(trf`${was}.`);
      const ziel = folge.naechste(ids[0], alt ? alt.id : neueIds.get(ids[0]));
      folgeGehen(folgeZiel ? folgeZiel() : ziel, { diktatWeiter: weiter, sonst: `/volk/${ids[0]}` });
      return true;
    }
    // Sonst: nächstes aktives Volk am selben Stand – per Diktat „weiter“ direkt, bei Varroa und Durchsicht als Toast-Aktion
    const naechstes = einzeln && (weiter || typ === 'varroa' || typ === 'durchsicht') ? naechstesVolkAmStand(aktiveVoelker(), ids[0]) : null;
    const weiterRoute = naechstes ? `/erfassen/${typ}/${naechstes.id}` : null;
    // Gleiche Methode, gleiche Tage und gleiches Datum für das nächste Volk
    const mitnehmen = () => {
      zustand.vorbelegung = { typ, felder: typ === 'varroa' ? { methode: w.methode, tage: w.tage, gramm: w.gramm } : {}, datum: w.datum !== heute() ? w.datum : undefined };
    };
    zustand.aufraeumen && zustand.aufraeumen();
    // Ableger gebildet: das neue Volk gleich mit Abstammung anlegen (nicht mitten im Diktat-„weiter“)
    const ablegerArt = typ === 'durchsicht' && einzeln && !weiter ? ['zwischenableger', 'ableger_gebildet'].find((m) => (w.massnahmen || []).includes(m)) : null;
    if (ablegerArt) {
      if (sprachausgabe) sprechen(trf`${was}.`);
      zurueck(`/volk/${ids[0]}`);
      ablegerAnbieten(hole('voelker', ids[0]), { art: ablegerArt === 'zwischenableger' ? 'zwischenableger' : 'ableger', datum: w.datum }, () => toast(trf`${was}${erinnert}`,
        naechstes ? { aktion: trf`Weiter mit Volk ${naechstes.nummer}`, dauer: 6000, nurHier: true, beiAktion: () => weiterMit(naechstes, weiterRoute, mitnehmen) } : { ...(wiederOeffnen || {}), nurHier: true }));
      return true;
    }
    if (weiter && einzeln) {
      toast(trf`${was}${erinnert}${naechstes ? trf` · weiter mit Volk ${naechstes.nummer}` : ' · das war das letzte Volk am Stand'}`);
      if (sprachausgabe) sprechen(trf`${was}.${naechstes ? trf` Weiter mit Volk ${naechstes.nummer}.` : ' Das war das letzte Volk am Stand.'}`);
      if (naechstes) {
        mitnehmen();
        zustand.diktatFortsetzen = true;
        gehe(weiterRoute, { ersetzen: true });
        return true;
      }
    } else {
      toast(trf`${was}${erinnert}`, naechstes ? { aktion: trf`Weiter mit Volk ${naechstes.nummer}`, dauer: 6000, beiAktion: () => weiterMit(naechstes, weiterRoute, mitnehmen) } : wiederOeffnen);
      if (sprachausgabe) sprechen(trf`${was}.`);
    }
    zurueck(ids.length === 1 ? `/volk/${ids[0]}` : '/voelker');
    if (naechstes) aktionNurHier(trf`Weiter mit Volk ${naechstes.nummer}`);
    return true;
  }

  // Toast-Aktion „Weiter mit Volk n“: Die Stockkarte von Volk n tritt an die Stelle der Ansicht, auf der man nach
  // dem Speichern gelandet ist, das Formular liegt darüber. Zurück führt so auf Volk n, der Verlauf schrumpft nicht.
  function weiterMit(naechstes, weiterRoute, mitnehmen) {
    mitnehmen();
    try { history.replaceState(history.state, '', `#/volk/${naechstes.id}`); } catch { /* eingebettet */ }
    gehe(weiterRoute);
  }

  // Die Toast-Aktion gilt nur für die Ansicht, auf der man nach dem Speichern landet: Wer weiterklickt
  // (z. B. in ein anderes Formular), soll sie nicht versehentlich treffen und dabei Eingaben verlieren.
  function aktionNurHier(aktion) {
    let ziel = null;
    let ende = null;
    const aufhoeren = () => { window.removeEventListener('hashchange', pruefen); clearTimeout(ende); };
    // Der erste Routenwechsel ist das Zurück nach dem Speichern, jeder weitere verlässt die Ansicht
    function pruefen() {
      const k = document.querySelector('#toast:not([hidden]) .toast-aktion');
      if (!k || k.textContent !== aktion) { aufhoeren(); return; }
      if (ziel === null) { ziel = zustand.route; return; }
      if (zustand.route !== ziel) { toastAus(); aufhoeren(); }
    }
    window.addEventListener('hashchange', pruefen);
    ende = setTimeout(aufhoeren, 10000);
  }

  // Route aus zustand.folge öffnen (Diktat läuft im nächsten Formular weiter) oder ohne Route zurück
  function folgeGehen(ziel, { diktatWeiter = false, sonst = startIds.length === 1 ? `/volk/${startIds[0]}` : '/heute' } = {}) {
    if (zustand.aufraeumen) zustand.aufraeumen();
    if (ziel) {
      if (diktatWeiter) zustand.diktatFortsetzen = true;
      gehe(ziel, { ersetzen: true });
    } else zurueck(sonst);
  }

  async function loeschen() {
    if (!(await bestaetigen(trf`${def.titel} löschen?`, trf`Eintrag vom ${formatDatum(alt.datum)} wird entfernt.`))) return;
    await loesche('eintraege', alt.id);
    if (typ === 'behandlung') await chargeAufgabenAbgleichen();
    entwurfWeg();
    toast(trf`${KOPF_KURZ[typ] || def.titel} gelöscht`, { aktion: 'Rückgängig', dauer: 8000, beiAktion: () => wiederherstellen('eintraege', alt.id).then((e) => e && chargeAufgabenAnlegen([e])).then(benachrichtigen) });
    zurueck(`/volk/${alt.volkId}`);
  }

  // ---------------- Diktat ----------------
  // Eine Zeile über der Speichern-Leiste: Statuspunkt, zuletzt Erkanntes, ×. Die Hilfe erscheint nur beim ersten Diktat.
  const HILFE = '„speichern“ sichert, „fertig“ beendet.';
  const diktatZeile = h('span.diktat-zeile');
  let ausblendTimer = null;
  const diktatBox = h('div.diktat', { hidden: true, 'aria-live': 'polite' },
    h('span.diktat-punkt', { 'aria-hidden': 'true' }),
    diktatZeile,
    h('button.diktat-zu', { type: 'button', 'aria-label': 'Diktat beenden und Hinweis schließen', onclick: () => { diktatStopp(); diktatBox.hidden = true; } }, icon('x', 20)));
  let diktat = null;

  function diktatMelden(text, { hilfe = false } = {}) {
    diktatZeile.textContent = tr(text);
    diktatBox.dataset.hilfe = String(hilfe);
  }

  function diktatZeigen() {
    clearTimeout(ausblendTimer);
    diktatBox.hidden = false;
  }

  let verwerfenGemeldet = null;
  function textAnwenden(text) {
    const r = parseBefehl(text, { voelker: alle('voelker'), heute: heute(), formular: typ });
    if (r.aktion === 'stopp' || r.aktion === 'rundgangEnde') vibrieren('kurz');
    if (r.aktion === 'speichern') { perDiktatSpeichern(); return; }
    if (r.aktion === 'stopp') { diktatStopp(); return; }
    // Im Ablauf (zustand.folge) entscheidet der Ablauf über „überspringen“, „zurück zu …“ und „Rundgang beenden“
    const folge = ablauf();
    if (r.aktion === 'abbrechen') {
      // Im Ablauf heißt „verwerfen“: nur die Eingaben zu diesem Volk verwerfen, das Diktat hört weiter zu
      if (r.verwerfen && folge && folge.verwerfen) {
        if (!ungespeichert()) {
          diktatMelden('Nichts zu verwerfen – noch keine Eingaben zu diesem Volk.');
          vibrieren('lang');
          sprechenImDiktat('Nichts zu verwerfen.');
          return;
        }
        const v = hole('voelker', gewaehlteIds()[0]);
        const m = trf`Eingaben${v ? trf` zu Volk ${v.nummer}` : ''} verworfen`;
        const hoerte = Boolean(diktat);
        folge.verwerfen();
        diktatStopp();
        vibrieren('kurz');
        toast(m);
        if (geraet().sprachausgabe) sprechen(trf`${m}.`);
        if (hoerte) zustand.diktatFortsetzen = true;
        neuZeichnen();
        return;
      }
      // Ausdrücklich abgebrochen: im Ablauf keinen Entwurf merken
      if (folge && folge.verwerfen && ungespeichert()) folge.verwerfen();
      entwurfWeg();
      diktatStopp();
      zurueck('/heute');
      return;
    }
    // „weiter“ / „speichern und weiter“ / „nächstes Volk“: speichern, dann das nächste Volk
    if (r.aktion === 'weiter') { perDiktatSpeichern({ weiter: true }); return; }
    const hook = folge && { ueberspringen: folge.ueberspringen, zurueckZu: folge.zurueckZu, rundgangEnde: folge.beenden }[r.aktion];
    if (hook) {
      const zurueckZiel = r.aktion === 'zurueckZu' ? folge.zurueckZu((r.volkIds || [])[0]) : null;
      // { bleiben: Meldung }: Formular und Diktat bleiben, wie sie sind (z. B. Volk ist schon offen)
      if (zurueckZiel && zurueckZiel.bleiben) {
        diktatMelden(zurueckZiel.bleiben);
        vibrieren('lang');
        sprechenImDiktat(zurueckZiel.bleiben);
        return;
      }
      // Diktierte Befunde gehen nicht stillschweigend verloren: „Rundgang beenden“ speichert vorher,
      // „überspringen“ und „zurück zu …“ verwerfen sie erst, wenn man den Befehl wiederholt
      if (ungespeichert()) {
        if (r.aktion === 'rundgangEnde') { perDiktatSpeichern({ folgeZiel: () => folge.beenden() }); return; }
        if (!verwerfenGemeldet || verwerfenGemeldet.aktion !== r.aktion || Date.now() - verwerfenGemeldet.zeit > 30000) {
          verwerfenGemeldet = { aktion: r.aktion, zeit: Date.now() };
          const m = 'Noch nicht gespeichert – „speichern“ sichert die Eingaben, den Befehl noch einmal sagen verwirft sie.';
          diktatMelden(m);
          vibrieren('lang');
          sprechenImDiktat(m);
          return;
        }
      }
      // Wiederholter Befehl: die Eingaben sind ausdrücklich verworfen (kein Entwurf im Rundgang)
      if (r.aktion !== 'rundgangEnde' && ungespeichert() && folge.verwerfen) folge.verwerfen();
      diktatStopp();
      const ziel = r.aktion === 'rundgangEnde' ? folge.beenden()
        : r.aktion === 'zurueckZu' ? zurueckZiel : folge.ueberspringen(gewaehlteIds()[0] || null);
      if (r.aktion !== 'rundgangEnde') vibrieren(ziel ? 'kurz' : 'lang');
      folgeGehen(ziel, { diktatWeiter: r.aktion !== 'rundgangEnde' });
      return;
    }
    if (r.aktion === 'rundgangEnde') { diktatStopp(); diktatMelden('Diktat beendet – „speichern“ sichert diesen Eintrag.'); return; }
    if (r.aktion === 'ueberspringen' || r.aktion === 'zurueckZu') {
      const m = folge ? 'Das geht in diesem Ablauf nicht – „weiter“ oder „überspringen“ sagen.' : 'Kein Rundgang aktiv – „speichern“ oder „weiter“ sagen.';
      diktatMelden(m);
      vibrieren('lang');
      sprechenImDiktat(m);
      return;
    }
    const faulbrutVorAnwenden = (modell.wert('krankheit') || []).includes('faulbrut_verdacht');
    // Inhalt (keine Steuerbefehle) kommt in den gespeicherten Wortlaut – auch was nicht zugeordnet wurde
    const inhalt = text.replace(/\s*(?:und\s+)?speichern\s*$/i, '').trim();
    if (inhalt) diktiert.push(inhalt);
    const geaendert = modell.anwenden(r.felder || {});
    // Faulbrut-Verdacht per Sprache abgewählt: deutlich bestätigen (der Befund ist anzeigepflichtig)
    if (faulbrutVorAnwenden && !(modell.wert('krankheit') || []).includes('faulbrut_verdacht')) {
      const m = faulbrutFrueher ? 'Faulbrut-Verdacht entfernt – gilt beim Speichern als ausgeräumt.' : 'Faulbrut-Verdacht entfernt.';
      const sonst = (r.erkannt || []).filter((x) => !/^Faulbrut/.test(x));
      diktatMelden(sonst.length ? trf`${m} Übernommen: ${sonst.map((x) => tr(x)).join(' · ')}` : m);
      vibrieren('kurz');
      sprechenImDiktat(m);
      if (r.speichern) perDiktatSpeichern();
      return;
    }
    if (geaendert.length) {
      diktatMelden(trf`Übernommen: ${r.erkannt.map((x) => tr(x)).join(' · ')}`);
      // Das gesetzte Feld ins Bild holen, damit man sein Aufblitzen sieht – oberhalb der festen Leiste
      const ziel = modell.feldElement(geaendert[geaendert.length - 1]);
      if (ziel && !(ziel.closest('[hidden]'))) insBild(ziel);
    } else diktatMelden(trf`Nicht zugeordnet: „${text}“ – sag es anders oder „Notiz …“`);
    if (geaendert.length && geraet().signalton) signal(true);
    vibrieren(geaendert.length ? 'kurz' : 'lang');
    if (r.speichern) perDiktatSpeichern();
  }

  // Speichern per Sprache: Fehlt eine Pflichtangabe, meldet die Diktatzeile sie und das Diktat hört danach
  // (nach der Sprachausgabe) weiter zu – mit Handschuhen am Stock soll niemand das Mikrofon antippen müssen.
  async function perDiktatSpeichern(opts) {
    diktatStopp();
    const ok = await speichern(opts);
    if (ok || !pflichtFehler || !leiste.isConnected) return;
    const meldung = trf`${pflichtFehler.replace(/\.$/, '')} – ich höre weiter zu.`;
    diktatZeigen();
    diktatMelden(meldung);
    const start = Date.now();
    const warten = () => {
      if (zustand.diktatUmschalten !== diktatUmschalten || !leiste.isConnected) return;
      const spricht = typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking;
      // erst wenn das alte Diktat beendet ist und die Sprachausgabe schweigt (sonst hört es sich selbst)
      if ((diktat || spricht) && Date.now() - start < 15000) { setTimeout(warten, 250); return; }
      if (!diktat) diktatUmschalten({ meldung });
    };
    setTimeout(warten, 400);
  }

  function diktatStopp() {
    if (diktat) diktat.stopp();
  }

  // Ansage, während das Dauer-Diktat zuhört: erst das Diktat anhalten, sprechen und danach (wenn die Sprachausgabe
  // schweigt) weiter zuhören – sonst nimmt das Mikrofon die Ansage auf und deutet sie als Befund oder Befehl
  function sprechenImDiktat(text) {
    if (!geraet().sprachausgabe || !text) return;
    const lief = Boolean(diktat);
    if (lief) diktatStopp();
    sprechen(text);
    if (!lief) return;
    const start = Date.now();
    const warten = () => {
      if (zustand.diktatUmschalten !== diktatUmschalten || !leiste.isConnected) return;
      const spricht = typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking;
      if ((diktat || spricht) && Date.now() - start < 15000) { setTimeout(warten, 250); return; }
      if (!diktat) diktatUmschalten({ meldung: diktatZeile.textContent });
    };
    setTimeout(warten, 400);
  }

  // Scrollt so, dass das Element zwischen Kopf und Formularleiste (Diktatzeile, Speichern, Tab-Leiste) steht
  function insBild(el) {
    const r = el.getBoundingClientRect();
    const kopfEl = document.querySelector('.kopf');
    const oben = (kopfEl ? kopfEl.getBoundingClientRect().bottom : 0) + 12;
    const unten = (leiste.isConnected ? leiste.getBoundingClientRect().top : window.innerHeight) - 12;
    let d = 0;
    if (r.bottom > unten) d = r.bottom - unten;
    if (r.top - d < oben) d = r.top - oben;
    if (Math.abs(d) < 1) return;
    const ruhig = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollBy({ top: d, behavior: ruhig ? 'auto' : 'smooth' });
  }

  // meldung: statt „Ich höre zu …“ anzeigen (z. B. die fehlende Pflichtangabe nach „speichern“)
  async function diktatUmschalten({ meldung = null } = {}) {
    if (diktat) { diktatStopp(); return; }
    const quelle = erkennungsquelle(geraet().sprachquelle);
    if (!quelle) {
      const eingabeEl = eingabe('befehl', '', { placeholder: 'z. B. Königin gesehen, acht Waben', autocomplete: 'off' });
      const text = await dialog({
        titel: 'Keine Spracherkennung',
        text: 'Dieser Browser bietet keine Spracherkennung. Du kannst den Befehl hier eintippen oder die Diktierfunktion deiner Tastatur nutzen.',
        inhalt: eingabeEl,
        fokusFeld: true,
        knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Übernehmen', wert: () => eingabeEl.value, primaer: true }],
      });
      if (text) { diktatZeigen(); diktatBox.dataset.hoert = 'false'; textAnwenden(text); }
      return;
    }
    // Von selbst (Freihand-Rundgang nach Neuladen, Link) nur, wenn auf dieser Seite schon getippt wurde
    if (!zuhoerenErlaubt()) {
      diktatZeigen();
      diktatBox.dataset.hoert = 'false';
      diktatMelden('Zum Diktieren das Mikrofon antippen.');
      return;
    }
    diktatZeigen();
    diktatBox.dataset.hoert = 'true';
    const ersteMal = !geraet().diktatHilfeGesehen;
    if (typeof meldung === 'string') diktatMelden(meldung);
    else if (ersteMal) {
      diktatMelden(trf`Ich höre zu – ${HILFE}`, { hilfe: true });
      geraetSpeichern({ diktatHilfeGesehen: true });
      // Die Hilfe steht nur kurz da, danach bleibt eine Zeile: mehr Platz für das Formular
      setTimeout(() => { if (diktat && diktatBox.dataset.hilfe === 'true') diktatMelden('Ich höre zu …'); }, 6000);
    }
    else diktatMelden('Ich höre zu …');
    mikroAnzeigen({ hoert: true });
    // Kein „kurz“ beim Start: das Muster heißt „erkannt“. Den Start meldet der Signalton.
    if (geraet().signalton) signal(true);
    // Hinweis „nutze den Server“ bleibt einige Sekunden stehen, bevor der Server-Status ihn ersetzt
    let meldungBis = 0;
    let statusTimer = null;
    const STATUS = { hoert: 'Ich höre zu (Server) …', erkennt: 'Wird erkannt (Server) …' };
    diktat = zuhoeren({
      quelle: geraet().sprachquelle,
      dauerhaft: true,
      onZwischen: (t) => { if (t) diktatMelden(trf`„${t}“`); },
      onStatus: (z) => {
        clearTimeout(statusTimer);
        const setzen = () => { if (diktat) diktatMelden(STATUS[z] || 'Ich höre zu …'); };
        const rest = meldungBis - Date.now();
        if (rest > 0) statusTimer = setTimeout(setzen, rest);
        else setzen();
      },
      onSatz: (t) => { clearTimeout(statusTimer); textAnwenden(t); },
      onFehler: (m, code) => {
        clearTimeout(statusTimer);
        diktatMelden(m);
        if (code === 'pi-ersatz') meldungBis = Date.now() + 3500;
        else toast(m);
        if (code !== 'pi-ersatz') vibrieren('lang');
      },
      onEnde: () => {
        clearTimeout(statusTimer);
        diktat = null;
        diktatBox.dataset.hoert = 'false';
        mikroAnzeigen({ hoert: false });
        if (diktatBox.dataset.hilfe === 'true' || /^(?:Ich höre zu|Wird erkannt|Browser-Erkennung)/.test(diktatZeile.textContent)) diktatMelden('Diktat beendet – zum Weitersprechen Mikrofon antippen.');
        if (geraet().signalton) signal(false);
        // Nach dem Stopp blendet sich die Zeile von selbst aus
        clearTimeout(ausblendTimer);
        ausblendTimer = setTimeout(() => { if (!diktat) diktatBox.hidden = true; }, 4000);
      },
    });
  }
  // Das Mikrofon in der Tab-Leiste schaltet auf Formularseiten das Freihand-Diktat um
  zustand.diktatUmschalten = diktatUmschalten;
  // Nach „weiter“ im Diktat geht es im Formular des nächsten Volks freihändig weiter
  if (zustand.diktatFortsetzen) {
    zustand.diktatFortsetzen = false;
    // erst wenn „… gespeichert“ verklungen ist – sonst hört das Diktat die Sprachausgabe
    const start = Date.now();
    const fortsetzen = () => {
      if (zustand.diktatUmschalten !== diktatUmschalten || diktat || !leiste.isConnected) return;
      const spricht = typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking;
      if (spricht && Date.now() - start < 12000) { setTimeout(fortsetzen, 250); return; }
      diktatUmschalten();
    };
    setTimeout(fortsetzen, 600);
  }
  zustand.aufraeumen = () => {
    diktatStopp(); clearTimeout(ausblendTimer);
    for (const f of aufraeumListe) f();
    zustand.diktatUmschalten = null; zustand.aufraeumen = null;
  };

  // Vorbelegung aus einem Sprachbefehl sichtbar machen
  if (vb && vb.erkannt && vb.erkannt.length) {
    teile.unshift(h('div.hinweis', icon('mikro', 20), h('p', h('strong', 'Aus deinem Sprachbefehl: '), vb.erkannt.map((x) => tr(x)).join(' · '), '. Bitte prüfen und speichern.')));
  }
  // Kopf des laufenden Ablaufs (z. B. Standrundgang „Volk 2 von 5“)
  if (ablauf() && ablauf().kopf) teile.unshift(ablauf().kopf);
  // Per Sprache erfasst: der erkannte Wortlaut, dezent unter dem Formular
  if (alt && alt.sprachtext) teile.push(h('p.gesprochen', icon('mikro', 16), h('span', trf`Gesprochen: „${alt.sprachtext}“`)));

  // Einzelformular: Entwurf von vorhin (App im Hintergrund, Tab verworfen) wieder einsetzen und für den
  // nächsten Wechsel in den Hintergrund anmelden. Ein frischer Sprachbefehl geht vor; seine diktierten Werte sind
  // selbst ungespeicherte Eingaben und werden auch ohne weitere Änderung gesichert. Andere Vorbelegungen
  // („weiter“ zum nächsten Volk, mehrere Völker) verdrängen keinen Entwurf.
  function entwurfEinrichten() {
    const speicher = sitzungsSpeicher();
    const diktiert = Boolean(vb && vb.sprache);
    const e = diktiert ? null : entwurfLesen(speicher, entwurfRoute);
    if (diktiert) entwurfLoeschen(speicher, entwurfRoute);
    if (e) {
      const ids = Array.isArray(e.werte._voelker) ? e.werte._voelker.filter((id) => voelker.some((v) => v.id === id)) : [];
      const volkAnders = !alt && ids.length && JSON.stringify(ids) !== JSON.stringify(gewaehlteIds());
      if (volkAnders) {
        if (mehrfach) volkWahl.setze(ids); else volkWahl.value = ids[0];
        volkWahl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const abweichend = entwurfAbweichend(e.werte, modell.werte());
      if (Object.keys(abweichend).length || volkAnders) {
        modell.anwenden(abweichend, { mischen: false });
        form.prepend(h('div.hinweis.formular-entwurf', { role: 'status' }, icon('info', 20),
          h('div.stapel.wachsen',
            h('p', h('strong', 'Eingaben von vorhin wiederhergestellt. '), 'Noch nicht gespeichert – bitte prüfen und speichern.'),
            knopf('Verwerfen', () => { entwurfWeg(); neuZeichnen(); }, { art: 'btn-leise', label: 'Verwerfen: wiederhergestellte Eingaben' }))));
      } else entwurfLoeschen(speicher, entwurfRoute);
    }
    const daten = () => ({ ...modell.werte(), _voelker: gewaehlteIds() });
    const eintrag = {
      sichern: () => {
        if (entwurfErledigt) return;
        if (ungespeichert() || (diktiert && leiste.isConnected)) entwurfSchreiben(sitzungsSpeicher(), entwurfRoute, daten());
        else entwurfLoeschen(sitzungsSpeicher(), entwurfRoute);
      },
    };
    einzelformular = eintrag;
    // Verlassen ohne Speichern: ein schon gesicherter Entwurf bekommt den letzten Stand (oder entfällt)
    aufraeumListe.push(() => {
      if (einzelformular === eintrag) einzelformular = null;
      if (!entwurfErledigt && entwurfLesen(sitzungsSpeicher(), entwurfRoute)) eintrag.sichern();
    });
  }

  const speichernKnopf = knopf('Speichern', () => speichern(), { art: 'btn-primaer', icon: 'haken' });
  const leiste = h('div.formular-leiste',
    diktatBox,
    h('div.formular-leiste-innen',
      alt ? knopf('', loeschen, { icon: 'muell', label: 'Eintrag löschen', art: 'btn-leise' }) : null,
      leisteAmpel,
      speichernKnopf));

  const form = h('form.formular', { onsubmit: (e) => { e.preventDefault(); speichern(); }, novalidate: true }, teile);
  const titel = alt ? trf`${def.titel} bearbeiten` : def.titel;
  const kopf = kopfDaten();
  const anfangsWerte = JSON.stringify(modell.werte());
  // Eingaben seit dem Öffnen geändert (Tippen oder Diktat)?
  function ungespeichert() { return leiste.isConnected && JSON.stringify(modell.werte()) !== anfangsWerte; }
  if (entwurfRoute) entwurfEinrichten();
  return {
    titel, kopfTitel, kopfVolk: kopf.volk, kopfZusatz: kopf.zusatz, kopfKompakt: Boolean(alt),
    zurueck: startIds.length === 1 ? `/volk/${startIds[0]}` : '/heute', inhalt: form, leiste, formular: true,
    ungespeichert, speichern,
    // Entwurf (Standrundgang): Eingabestand lesen und wieder einsetzen; bleibt ungespeichert, bis man speichert
    werte: () => modell.werte(),
    entwurfAnwenden: (daten) => modell.anwenden(daten, { mischen: false }),
  };
}

// ---------------------------------------------------------------------------
// Volk anlegen / bearbeiten
// ---------------------------------------------------------------------------

export function volkFormular(id) {
  const alt = id ? hole('voelker', id) : null;
  if (id && !alt) return { titel: 'Volk', zurueck: '/voelker', inhalt: h('p', 'Dieses Volk existiert nicht mehr.') };
  const alleV = alle('voelker');
  const d = alt || { nummer: naechsteVolkNummer(alleV), status: 'aktiv', beute: letzterBeutentyp(alleV), gegruendet: heute(), farbe: 'natur', koenigin: { jahr: Number(heute().slice(0, 4)) } };
  const k = d.koenigin || {};
  const modell = formModell();
  const staende = alle('staende').sort((a, b) => a.name.localeCompare(b.name, 'de'));

  const nummer = modell.reg('nummer', eingabe('nummer', d.nummer, { required: true, inputmode: 'text', maxlength: 8 }));
  const name = modell.reg('name', eingabe('name', d.name, { placeholder: 'optional' }));
  const standWahl = modell.reg('standId', auswahl('standId', [...staende.map((s) => [s.id, s.name]), ['__neu', '+ Neuer Stand …']], d.standId || (staende[0] && staende[0].id), { leerText: 'ohne Stand' }));
  standWahl.addEventListener('change', async () => {
    if (standWahl.value !== '__neu') return;
    const neu = await standDialog();
    if (neu) {
      standWahl.insertBefore(h('option', { value: neu.id }, neu.name), standWahl.lastElementChild);
      standWahl.value = neu.id;
    } else standWahl.value = '';
  });
  // Jede Farbe mit echtem Farbfeld: man sieht die Beute, statt das Wort zu lesen
  const farbe = modell.reg('farbe', segmente('farbe', Object.entries(BEUTENFARBEN).map(([key, f]) => [key, [h('span.farb-feld', { style: { '--farbe': f.farbe }, 'aria-hidden': 'true' }), f.name]]), d.farbe || 'natur', { art: 'segmente-umbruch segmente-farben' }), 'segmente');
  const vorschau = h('div.zeile-fest');
  const vorschauZeichnen = () => vorschau.replaceChildren(beuteKachel({ nummer: nummer.value || '?', farbe: farbe.wert }, 'gross'), h('p.leise.klein', 'So erscheint das Volk in der Liste – passend zur Farbe der Beute am Stand.'));
  nummer.addEventListener('input', vorschauZeichnen);
  farbe.addEventListener('click', vorschauZeichnen);
  vorschauZeichnen();

  const beute = modell.reg('beute', auswahl('beute', BEUTEN, d.beute));
  const herkunft = modell.reg('herkunft', auswahl('herkunft', VOLK_HERKUNFT, d.herkunft));
  const gegruendet = modell.reg('gegruendet', eingabe('gegruendet', d.gegruendet, { type: 'date' }));
  // Bestehende Völker: Abgang über „Volk auflösen …“ auf der Stockkarte (mit Datum und Ursache), hier nur der Hinweis
  const status = alt ? null : modell.reg('status', auswahl('status', Object.entries(VOLK_STATUS), d.status || 'aktiv', { leer: false }));
  const inaktiv = Boolean(alt && alt.status && alt.status !== 'aktiv');
  const statusHinweis = alt ? h('div.hinweis', icon('info', 20), h('p.wachsen', inaktiv
    ? trf`Status: ${VOLK_STATUS[alt.status] || alt.status}${alt.statusDatum ? trf` seit ${formatDatum(alt.statusDatum)}` : ''}. Zurückholen mit „Wieder aktivieren“ auf der Stockkarte.`
    : 'Ist das Volk eingegangen, aufgelöst, vereinigt oder verkauft? Dafür „Volk auflösen …“ auf der Stockkarte nutzen – mit Datum und Ursache.')) : null;

  const kJahr = modell.reg('kJahr', zaehler('kJahr', k.jahr, { min: 2000, max: 2100, start: Number(heute().slice(0, 4)) }), 'zaehler');
  const kFarbe = h('span.koenigin');
  const kFarbeZeichnen = () => {
    const f = koeniginFarbe(kJahr.wert);
    kFarbe.replaceChildren(...(f ? [h('span.koenigin-punkt', { style: { background: f.hex } }), trf`Zeichenfarbe ${f.name}`] : ['Jahr eingeben']));
  };
  kJahr.addEventListener('input', kFarbeZeichnen);
  kJahr.addEventListener('click', kFarbeZeichnen);
  kFarbeZeichnen();
  const kRasse = modell.reg('kRasse', auswahl('kRasse', RASSEN, k.rasse));
  const kHerkunft = modell.reg('kHerkunft', auswahl('kHerkunft', KOENIGIN_HERKUNFT, k.herkunft));
  const kGez = modell.reg('kGezeichnet', jaNeinFeld('kGezeichnet', k.gezeichnet ?? null), 'segmente');
  const kClip = modell.reg('kBeschnitten', jaNeinFeld('kBeschnitten', k.beschnitten ?? null), 'segmente');
  const kLinie = modell.reg('kLinie', eingabe('kLinie', k.linie, { placeholder: 'z. B. Zuchtlinie, Belegstelle' }));
  const notiz = modell.reg('notiz', textfeld('notiz', d.notiz, { 'aria-label': 'Notiz' }), 'notiz');

  let speichertGerade = false;
  async function speichern() {
    if (speichertGerade) return;
    const w = modell.werte();
    if (!w.nummer) { toast('Bitte eine Volknummer angeben.'); vibrieren('lang'); return; }
    if (w.kJahr !== null && !(Number.isInteger(w.kJahr) && w.kJahr >= 2000 && w.kJahr <= Number(heute().slice(0, 4)) + 1)) {
      toast('Schlupfjahr bitte vierstellig, z. B. 2025');
      vibrieren('lang');
      return;
    }
    // Gegen den aktuellen Bestand prüfen – er kann sich seit dem Öffnen geändert haben (Sync, zweites Formular)
    const neuerStatus = alt ? alt.status || 'aktiv' : w.status || 'aktiv';
    const doppelt = alle('voelker').find((v) => v.id !== (alt && alt.id) && String(v.nummer).toLowerCase() === w.nummer.toLowerCase() && (!v.status || v.status === 'aktiv'));
    if (doppelt && neuerStatus === 'aktiv') { toast(trf`Nummer ${w.nummer} ist schon vergeben.`); vibrieren('lang'); return; }
    // Nur Korrekturen: weitere Angaben der Königin (z. B. „von“ aus einem Wechsel) bleiben erhalten, es entsteht keine Notiz
    const koenigin = { ...k, jahr: w.kJahr, rasse: w.kRasse, herkunft: w.kHerkunft, gezeichnet: w.kGezeichnet, beschnitten: w.kBeschnitten, linie: w.kLinie };
    speichertGerade = true;
    speichernKnopf.disabled = true;
    let r;
    let wanderung = null;
    let fertig = false;
    try {
      const standId = w.standId && w.standId !== '__neu' ? w.standId : null;
      r = await speichere('voelker', {
        ...(alt || {}), nummer: w.nummer, name: w.name, standId, farbe: w.farbe,
        beute: w.beute, herkunft: w.herkunft, gegruendet: w.gegruendet, status: neuerStatus, koenigin, notiz: w.notiz,
      });
      // Neuer Stand bei einem bestehenden Volk: als Wanderung mit Datum heute vermerken (Bestandsbuch, Stockkarte)
      if (alt && alt.standId && alt.standId !== standId) {
        const von = hole('staende', alt.standId);
        const nach = standId ? hole('staende', standId) : null;
        wanderung = await speichere('eintraege', {
          typ: 'wanderung', volkId: r.id, datum: heute(), vonStandId: alt.standId, vonStandName: von ? von.name : '',
          nachStandId: standId, nachStandName: nach ? nach.name : '', ...(r.beispiel ? { beispiel: true } : {}),
        });
      }
      fertig = true;
    } catch (err) {
      console.error(err);
      toast('Nicht gespeichert – bitte erneut versuchen');
      vibrieren('lang');
      return;
    } finally {
      // Nach Erfolg bleibt der Knopf gesperrt, bis die Ansicht wechselt (zurueck() kommt verzögert)
      if (!fertig) { speichertGerade = false; speichernKnopf.disabled = false; }
    }
    if (wanderung) toast(trf`Als Wanderung ${wanderung.vonStandName || 'unbekannter Stand'} → ${wanderung.nachStandName || 'ohne Stand'} vermerkt – Volk gespeichert`);
    else toast(alt ? 'Volk gespeichert' : trf`Volk ${r.nummer} angelegt`);
    vibrieren('doppelt');
    if (alt) zurueck(`/volk/${r.id}`);
    else gehe(`/volk/${r.id}`, { ersetzen: true });
  }

  async function loeschen() {
    const eintraege = alle('eintraege').filter((e) => e.volkId === alt.id);
    // Arzneimittel-Behandlungen gehören ins Bestandsbuch und bleiben beim Löschen erhalten
    const behandlungen = eintraege.filter((e) => e.typ === 'behandlung' && e.art !== 'biotechnisch');
    const nb = behandlungen.length;
    if (nb) {
      const bText = trf`${nb} Behandlung${nb === 1 ? ' steht' : 'en stehen'} im Bestandsbuch (Aufbewahrungspflicht).`;
      if ((alt.status || 'aktiv') === 'aktiv') {
        const wahl = await dialog({
          titel: trf`Volk ${alt.nummer} löschen?`,
          text: trf`${bText} Volk stattdessen als aufgelöst markieren?`,
          knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Trotzdem löschen', wert: 'loeschen', gefahr: true }, { text: 'Als aufgelöst markieren', wert: 'aufloesen', primaer: true }],
        });
        if (wahl === 'aufloesen') {
          if (await volkAufloesen(alt, { status: 'aufgeloest' })) zurueck(`/volk/${alt.id}`);
          return;
        }
        if (wahl !== 'loeschen') return;
      }
      const ok = await bestaetigen(trf`Volk ${alt.nummer} wirklich löschen?`,
        trf`${bText} Diese Einträge bleiben erhalten, alle anderen Einträge und Aufgaben des Volkes werden entfernt.`);
      if (!ok) return;
    } else {
      const ok = await bestaetigen(trf`Volk ${alt.nummer} löschen?`,
        trf`Das Volk und ${eintraege.length} Einträge werden entfernt. Tipp: Für aufgelöste, vereinigte oder eingegangene Völker lieber den Status ändern – dann bleibt die Stockkarte erhalten.`);
      if (!ok) return;
    }
    const geloescht = [];
    for (const e of eintraege) if (!behandlungen.includes(e)) { await loesche('eintraege', e.id); geloescht.push(['eintraege', e.id]); }
    for (const a of alle('aufgaben')) if (a.volkId === alt.id) { await loesche('aufgaben', a.id); geloescht.push(['aufgaben', a.id]); }
    const sammel = await volkAusSammelaufgaben(alt.id, alle('aufgaben'));
    await loesche('voelker', alt.id);
    geloescht.unshift(['voelker', alt.id]);
    toast(trf`Volk ${alt.nummer} gelöscht`, {
      aktion: 'Rückgängig',
      dauer: 8000,
      beiAktion: async () => {
        for (const [s2, id] of geloescht) await wiederherstellen(s2, id);
        for (const a of sammel) await speichere('aufgaben', a);
        benachrichtigen();
      },
    });
    gehe('/voelker', { ersetzen: true });
  }

  const form = h('form.formular', { onsubmit: (e) => { e.preventDefault(); speichern(); }, novalidate: true },
    gruppe('Volk',
      vorschau,
      h('div.feld-paar', feld('Nummer', nummer), feld('Name', name)),
      feld('Beutenfarbe', farbe),
      feld('Stand', standWahl),
      h('div.feld-paar', feld('Beute', beute), feld('Herkunft', herkunft)),
      status ? h('div.feld-paar', feld('Gegründet', gegruendet), feld('Status', status)) : feld('Gegründet', gegruendet),
      statusHinweis),
    gruppe('Königin',
      alt ? h('div.hinweis', icon('info', 20), h('p.wachsen', 'Für einen Wechsel bitte „Königin wechseln“ auf der Stockkarte nutzen – hier nur Korrekturen.')) : null,
      feld('Schlupfjahr', kJahr),
      kFarbe,
      h('div.feld-paar', feld('Rasse', kRasse), feld('Herkunft', kHerkunft)),
      feld('Linie / Abstammung', kLinie),
      jaNeinZeile('Gezeichnet', kGez),
      jaNeinZeile('Flügel beschnitten', kClip)),
    gruppe('Notiz', notiz));

  const speichernKnopf = knopf(alt ? 'Speichern' : 'Volk anlegen', speichern, { art: 'btn-primaer', icon: 'haken' });
  const leiste = h('div.formular-leiste', h('div.formular-leiste-innen',
    alt ? knopf('', loeschen, { icon: 'muell', label: 'Volk löschen', art: 'btn-leise' }) : null,
    speichernKnopf));
  return { titel: alt ? trf`Volk ${alt.nummer} bearbeiten` : 'Neues Volk', zurueck: alt ? `/volk/${alt.id}` : '/voelker', inhalt: form, leiste, formular: true };
}

function letzterBeutentyp(voelker) {
  const v = [...voelker].sort((a, b) => (b.erstellt || 0) - (a.erstellt || 0))[0];
  return v ? v.beute : 'Zander';
}

// ---------------------------------------------------------------------------
// Stand anlegen / bearbeiten (Dialog)
// ---------------------------------------------------------------------------

export async function standDialog(alt = null) {
  const name = eingabe('standName', alt && alt.name, { placeholder: 'z. B. Hausgarten', required: true });
  const ort = eingabe('standOrt', alt && alt.ort, { placeholder: 'Adresse oder Beschreibung' });
  const lage = eingabe('standLage', alt && alt.lage, { placeholder: 'Breite, Länge (optional)', inputmode: 'decimal' });
  const notiz = textfeld('standNotiz', alt && alt.notiz, { rows: 2 });
  const posKnopf = knopf('Aktuelle Position', () => {
    if (!navigator.geolocation) { toast('Standortbestimmung nicht verfügbar.'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { lage.value = `${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`; },
      () => toast('Position konnte nicht ermittelt werden.'),
      { enableHighAccuracy: true, timeout: 10000 });
  }, { icon: 'stand' });
  const ergebnis = await dialog({
    titel: alt ? 'Stand bearbeiten' : 'Neuer Stand',
    // Fehlt der Name, bleibt der Dialog mit allen Eingaben offen
    pruefen: (w) => { if (w.name) return null; vibrieren('lang'); return { text: 'Der Stand braucht einen Namen.', feld: name }; },
    inhalt: h('div.stapel', feld('Name', name), feld('Ort', ort), feld('Koordinaten', h('div.stapel', lage, posKnopf), 'Hilft bei der Meldung der Standorte und beim Wiederfinden.'), feld('Notiz', notiz)),
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Speichern', primaer: true, wert: () => ({ name: name.value.trim(), ort: ort.value.trim(), lage: lage.value.trim(), notiz: notiz.value.trim() }) }],
  });
  if (!ergebnis || !ergebnis.name) return null;
  return speichere('staende', { ...(alt || {}), ...ergebnis });
}

export { nachNummer };
