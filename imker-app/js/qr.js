// QR-Codes an den Beuten: Der Aufkleber bleibt an der Beute, in der App hängt sein Code am Volk (Feld qr).
// Zieht ein Volk um oder wird aufgelöst, wandert der Code zu einem anderen Volk. Gescannt öffnet die Kamera
// die Adresse …#/qr/BV-XXXXX, die App zeigt dann die Stockkarte oder bietet die Zuordnung an.

import qrcode from './vendor/qrcode-generator.js';
import { h, svg, icon, knopf, leer, toast, dialog, eingabe, feld, segmente, auswahl } from './ui.js';
import { alle, hole, speichere, rohdaten, QR_MUSTER } from './db.js';
import { gehe, neuZeichnen, beuteKachel, standName, aktiveVoelker, nachNummer } from './kern.js';
import { volkBezeichnung, VOLK_STATUS } from './logik.js';
import { tr, trf } from './i18n.js';

// Ohne 0/O, 1/I und L – beim Abtippen vom Aufkleber nicht zu verwechseln
export const QR_ZEICHEN = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const QR_BEISPIEL = 'BV-7KX3P';

export const qrGueltig = (code) => typeof code === 'string' && QR_MUSTER.test(code);
const aktiv = (v) => !v.status || v.status === 'aktiv';

// Getippt oder aus der Adresse: Kleinbuchstaben, Leerzeichen, ohne „BV-“ oder ohne Bindestrich
export function qrNormalisieren(text) {
  let t = String(text ?? '');
  try { t = decodeURIComponent(t); } catch { /* bleibt roh */ }
  t = t.toUpperCase().replace(/\s+/g, '');
  if (/^BV[A-Z0-9]{5}$/.test(t)) return `BV-${t.slice(2)}`;
  if (/^[A-Z0-9]{5}$/.test(t)) return `BV-${t}`;
  return t;
}

// Zufall ohne Verzerrung: Bytes ab 248 (= 8 · 31) werden verworfen
function zufallsZeichen(anzahl, zufall) {
  const grenze = 256 - (256 % QR_ZEICHEN.length);
  let s = '';
  for (let runde = 0; s.length < anzahl; runde += 1) {
    if (runde > 100) throw new Error('Zufallsquelle liefert keine brauchbaren Werte');
    for (const b of zufall(new Uint8Array(anzahl * 2))) if (b < grenze && s.length < anzahl) s += QR_ZEICHEN[b % QR_ZEICHEN.length];
  }
  return s;
}

export function qrCodeErzeugen(vergeben = [], zufall = (a) => crypto.getRandomValues(a)) {
  const belegt = new Set(vergeben);
  for (let i = 0; i < 1000; i += 1) {
    const code = `BV-${zufallsZeichen(5, zufall)}`;
    if (!belegt.has(code)) return code;
  }
  throw new Error('Kein freier QR-Code gefunden');
}

// Adresse im Code: dieselbe App, wie sie gerade läuft (Server über Tailscale oder Website) – nie fest eingetragen
export function qrUrl(code, ort = globalThis.location) {
  return `${ort.origin}${ort.pathname.replace(/index\.html$/, '')}#/qr/${code}`;
}

// „BV-7KX3P“, auch klein oder ohne Bindestrich – sonst null
function eigeneKennung(text) {
  const t = String(text).trim();
  if (!/^BV-?[A-Z0-9]{5}$/i.test(t)) return null;
  const code = qrNormalisieren(t);
  return qrGueltig(code) ? code : null;
}

// Scan in der App: geöffnet wird nur ein eigener Code – die Kennung allein oder genau die Adresse dieser App
// (gleicher Ursprung und Pfad, auch mit index.html oder ohne Schrägstrich am Ende) mit #/qr/<ID>.
// Aufkleber von einer früheren Adresse (Server auf einen anderen Tailscale-Rechner umgezogen): https auf *.ts.net,
// gleicher Pfad, genau #/qr/<ID> → nur die Kennung zählt (alteAdresse: true), die alte Adresse wird nie aufgerufen.
// Alles andere ist fremd: wird nur als Text gezeigt, nie geöffnet oder abgerufen.
const TAILSCALE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/;

export function scanCode(text, ort = globalThis.location) {
  const roh = String(text ?? '');
  const fremd = { art: 'fremd', text: roh };
  if (!roh.trim() || roh.length > 2000) return fremd;
  const kennung = eigeneKennung(roh);
  if (kennung) return { art: 'eigen', code: kennung };
  let u;
  try { u = new URL(roh.trim()); } catch { return fremd; }
  const pfad = (p) => p.replace(/index\.html$/, '').replace(/\/+$/, '');
  if (!ort || u.username || u.password || u.search) return fremd;
  const hier = /^https?:$/.test(u.protocol) && u.origin === ort.origin;
  const frueher = !hier && u.protocol === 'https:' && TAILSCALE.test(u.hostname);
  const m = (hier || frueher) && pfad(u.pathname) === pfad(ort.pathname) && u.hash.match(/^#\/qr\/([^/?#&]+)$/);
  if (!m) return fremd;
  let id;
  try { id = decodeURIComponent(m[1]); } catch { return fremd; }
  const code = eigeneKennung(id);
  if (!code) return fremd;
  return frueher ? { art: 'eigen', code, alteAdresse: true } : { art: 'eigen', code };
}

// Wohin nach dem Scan: offener Rundgang am Stand des Volkes → dorthin; aktives Volk → Sprachfenster;
// inaktives oder unbekanntes → die Seite #/qr/<ID> (Hinweis bzw. Zuordnung). rundgangFuer(standId) → Rundgang oder null
export function scanZiel(code, voelker, rundgangFuer = () => null) {
  const v = volkMitQr(voelker, code);
  if (!v) return { art: 'unbekannt', code };
  if (!aktiv(v)) return { art: 'inaktiv', code, volk: v };
  const rg = v.standId ? rundgangFuer(v.standId) : null;
  const index = rg && Array.isArray(rg.ids) ? rg.ids.indexOf(v.id) : -1;
  if (index >= 0) return { art: 'rundgang', code, volk: v, ziel: `/rundgang/${v.standId}/${index}` };
  return { art: 'volk', code, volk: v };
}

// Nach einem Abgleich zweier Geräte kann ein Code doppelt vorkommen: das aktive, zuletzt geänderte Volk gewinnt
export function volkMitQr(voelker, code) {
  const treffer = voelker.filter((v) => v && v.qr === code);
  treffer.sort((a, b) => Number(aktiv(b)) - Number(aktiv(a)) || (b.geaendert || 0) - (a.geaendert || 0));
  return treffer[0] || null;
}

export function ohneQr(v) {
  const { qr, ...rest } = v;
  return rest;
}

// Code einem Volk zuordnen: Andere Völker mit diesem Code verlieren ihn (zuerst speichern), das Volk bekommt ihn.
// vorher: die Fassungen vor der Änderung (für „Rückgängig“)
export function qrZuordnen(voelker, volk, code) {
  const neu = [];
  const vorher = [];
  for (const v of voelker) {
    if (v.id !== volk.id && v.qr === code) { vorher.push(v); neu.push(ohneQr(v)); }
  }
  if (volk.qr !== code) { vorher.push(volk); neu.push({ ...volk, qr: code }); }
  return { neu, vorher };
}

// ---------------------------------------------------------------------------
// Grafik
// ---------------------------------------------------------------------------

// Fehlerkorrektur Q (25 %): verkraftet Kratzer und Schmutz an der Beute. rand: Ruhezone in Modulen
export function qrPfad(text, rand = 4) {
  const q = qrcode(0, 'Q');
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n;) {
      if (!q.isDark(r, c)) { c += 1; continue; }
      let l = 1;
      while (c + l < n && q.isDark(r, c + l)) l += 1;
      d += `M${c + rand} ${r + rand}h${l}v1h-${l}z`;
      c += l;
    }
  }
  return { d, module: n, groesse: n + 2 * rand };
}

// Immer schwarz auf weiß (auch im Dunkelmodus), nur Attribute – kein style, passt zur CSP
export function qrGrafik(text, label) {
  const { d, groesse } = qrPfad(text);
  return svg('svg', { viewBox: `0 0 ${groesse} ${groesse}`, class: 'qr-grafik', role: 'img', 'aria-label': label, 'shape-rendering': 'crispEdges' },
    svg('rect', { width: groesse, height: groesse, fill: '#fff' }),
    svg('path', { d, fill: '#000' }));
}

export function qrSymbol(groesse = 20) {
  return svg('svg', { viewBox: '0 0 24 24', width: groesse, height: groesse, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ic' },
    svg('path', { d: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM19 14v1M14 19h1M18 18h2v2h-2z' }));
}

// ---------------------------------------------------------------------------
// Zuordnen, Erstellen, Entfernen
// ---------------------------------------------------------------------------

let leerCodes = [];
let leerAnzahl = 12;

function vergebeneCodes() {
  // Auch gelöschte Völker: wird eines wiederhergestellt, soll sein Code nicht doppelt sein
  return [...rohdaten('voelker').map((v) => v.qr).filter(Boolean), ...leerCodes];
}

function bezeichnung(v) {
  return aktiv(v) ? volkBezeichnung(v) : trf`${volkBezeichnung(v)} (${VOLK_STATUS[v.status] || v.status})`;
}

async function zuruecknehmen(vorher) {
  for (const r of vorher) await speichere('voelker', r);
  neuZeichnen();
}

// Liefert die Fassungen vor der Änderung oder null, wenn abgebrochen
async function zuordnen(volk, code) {
  const voelker = alle('voelker');
  const ziel = hole('voelker', volk.id) || volk;
  const frueher = voelker.filter((v) => v.id !== ziel.id && v.qr === code);
  const ersetzt = ziel.qr && ziel.qr !== code ? ziel.qr : null;
  if (frueher.length || ersetzt) {
    const text = [
      frueher.length ? trf`${code} gehört bisher zu ${frueher.map(bezeichnung).map((x) => tr(x)).join(', ')} – ${frueher.length === 1 ? 'es verliert' : 'sie verlieren'} den Code.` : '',
      ersetzt ? trf`${volkBezeichnung(ziel)} hatte bisher ${ersetzt}; dieser Aufkleber öffnet danach kein Volk mehr.` : '',
    ].filter(Boolean).join(' ');
    const ok = await dialog({
      titel: trf`${code} ${volkBezeichnung(ziel)} zuordnen?`, text, fokusAnfang: true,
      knoepfe: [{ text: 'Abbrechen', wert: false }, { text: 'Zuordnen', wert: true, primaer: true }],
    });
    if (!ok) return null;
  }
  const { neu, vorher } = qrZuordnen(voelker, ziel, code);
  for (const r of neu) await speichere('voelker', r);
  return vorher;
}

// Toast erst nach dem Wechsel der Adresse: mit nurHier gilt er dann für die neue Ansicht, nicht für die alte
function nachWechsel(fn) {
  const los = () => { window.removeEventListener('hashchange', los); clearTimeout(notfall); fn(); };
  const notfall = setTimeout(los, 400);
  window.addEventListener('hashchange', los);
}

async function zuordnenUndOeffnen(volk, code) {
  const vorher = await zuordnen(volk, code);
  if (!vorher) return;
  nachWechsel(() => toast(trf`QR ${code}: ${volkBezeichnung(volk)} gespeichert`, { aktion: 'Rückgängig', beiAktion: () => zuruecknehmen(vorher), nurHier: true }));
  gehe(`/volk/${volk.id}`, { ersetzen: true });
}

async function qrErstellen(v) {
  const code = qrCodeErzeugen(vergebeneCodes());
  const vorher = await zuordnen(v, code);
  if (!vorher) return;
  neuZeichnen();
  toast(trf`QR-Code ${code} erstellt`, { aktion: 'Drucken', beiAktion: () => gehe(`/qr-druck/volk/${v.id}`) });
}

async function anderenCodeDialog(v) {
  const feldEl = eingabe('qrCode', '', { placeholder: QR_BEISPIEL, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 16, class: 'qr-eingabe' });
  const wert = await dialog({
    titel: trf`Anderer Code für ${volkBezeichnung(v)}`,
    text: 'Code vom Aufkleber eintippen – er steht unter dem QR-Code. Oder den Aufkleber mit der Handy-Kamera scannen und dort das Volk antippen.',
    inhalt: feld('Code vom Aufkleber', feldEl),
    fokusFeld: true,
    knoepfe: [
      { text: 'Abbrechen', wert: null },
      { text: 'Zuordnen', wert: () => qrNormalisieren(feldEl.value), primaer: true },
      { text: 'Neuen Code erstellen', wert: 'neu', neben: true, neutral: true },
    ],
    pruefen: (w) => (w === 'neu' || qrGueltig(w) ? null
      : { text: trf`„${feldEl.value.trim() || '…'}“ ist kein gültiger Code. Codes sehen so aus: ${QR_BEISPIEL} (ohne 0, O, 1, I und L).`, feld: feldEl }),
  });
  if (!wert) return;
  if (wert === 'neu') { await qrErstellen(v); return; }
  const vorher = await zuordnen(v, wert);
  if (!vorher) return;
  neuZeichnen();
  toast(trf`QR ${wert}: ${volkBezeichnung(v)} gespeichert`, { aktion: 'Rückgängig', beiAktion: () => zuruecknehmen(vorher) });
}

async function qrAktionen(id) {
  const v = hole('voelker', id);
  if (!v || !v.qr) return;
  const wahl = await dialog({
    titel: trf`QR-Code ${v.qr}`,
    text: trf`Klebt an der Beute von ${volkBezeichnung(v)}. Mit der Handy-Kamera gescannt, öffnet er diese Stockkarte.`,
    knoepfe: [
      { text: 'QR-Code drucken', wert: 'drucken', primaer: true, icon: 'drucker' },
      { text: 'Anderen Code zuordnen', wert: 'anderer', icon: 'stift' },
      { text: 'Abbrechen', wert: null },
      { text: 'Code entfernen', wert: 'entfernen', neben: true },
    ],
  });
  if (wahl === 'drucken') gehe(`/qr-druck/volk/${v.id}`);
  else if (wahl === 'anderer') await anderenCodeDialog(v);
  else if (wahl === 'entfernen') {
    const jetzt = hole('voelker', v.id);
    if (!jetzt || !jetzt.qr) return;
    await speichere('voelker', ohneQr(jetzt));
    neuZeichnen();
    toast(trf`QR-Code ${jetzt.qr} entfernt`, { aktion: 'Rückgängig', beiAktion: () => zuruecknehmen([jetzt]), nurHier: true });
  }
}

// Stockkarte: Code dezent unter Königin und Abstammung; ohne Code „QR-Code erstellen“ (nur bei aktiven Völkern)
export function qrZeile(v) {
  if (v.qr) {
    return h('div.qr-zeile.nicht-drucken',
      h('button.qr-chip', { type: 'button', 'aria-haspopup': 'dialog', onclick: () => qrAktionen(v.id) },
        qrSymbol(20), h('span.qr-chip-text', h('span.leise', 'QR '), h('span.qr-kennung', v.qr)), icon('weiter', 18)));
  }
  if (!aktiv(v)) return null;
  return h('div.qr-zeile.nicht-drucken',
    h('button.qr-chip', { type: 'button', onclick: () => qrErstellen(v) }, qrSymbol(20), h('span.qr-chip-text', 'QR-Code erstellen')));
}

// ---------------------------------------------------------------------------
// #/qr/<Code>: gescannter Aufkleber
// ---------------------------------------------------------------------------

function kurz(text, max = 40) {
  const t = String(text ?? '');
  return t.length <= max ? t : trf`${t.slice(0, max - 1)}…`;
}

function volkWahl(v, code) {
  const stand = standName(v.standId);
  return h('button.volk-karte.qr-wahl', { type: 'button', onclick: () => zuordnenUndOeffnen(v, code) },
    beuteKachel(v),
    h('span.wachsen',
      h('span.volk-name', volkBezeichnung(v)),
      h('span.volk-meta.teile', stand ? h('span', stand) : null, h('span', v.qr ? trf`hat ${v.qr}` : 'noch ohne Code'))),
    icon('weiter', 20));
}

export function ansichtQr(roh, abfrage = '') {
  const code = qrNormalisieren(roh);
  if (!qrGueltig(code)) {
    let anzeige = String(roh ?? '');
    try { anzeige = decodeURIComponent(anzeige); } catch { /* roh anzeigen */ }
    return {
      titel: 'QR-Code', zurueck: '/voelker',
      inhalt: leer('Diesen Code kennt die App nicht',
        trf`${anzeige ? trf`„${kurz(anzeige)}“ ist kein Beuten-Code der Imker-App.` : 'Im QR-Code fehlt die Kennung.'} Ihre Codes sehen so aus: ${QR_BEISPIEL}.`,
        knopf('Zu den Völkern', () => gehe('/voelker', { ersetzen: true }), { art: 'btn-primaer', icon: 'voelker' })),
    };
  }
  const v = volkMitQr(alle('voelker'), code);
  const wechseln = /(?:^|&)neu\b/.test(abfrage);
  if (v && aktiv(v) && !wechseln) {
    // Erst nach dem laufenden Zeichnen umleiten; der Verlauf behält die Stockkarte statt der QR-Adresse
    queueMicrotask(() => {
      nachWechsel(() => toast(`QR ${code}: ${volkBezeichnung(v)}`, { aktion: 'Ändern', beiAktion: () => gehe(`/qr/${code}?neu`), nurHier: true }));
      gehe(`/volk/${v.id}`, { ersetzen: true });
    });
    return { titel: 'QR-Code', inhalt: h('div') };
  }
  const ziele = aktiveVoelker().filter((x) => !v || x.id !== v.id);
  const titel = !v ? trf`${code} ist noch keinem Volk zugeordnet` : trf`${code} gehört zu ${bezeichnung(v)}`;
  const frage = !v ? 'Welches Volk wohnt in dieser Beute? Tippe es an – danach öffnet der Aufkleber seine Stockkarte.'
    : aktiv(v) ? 'Ist das Volk umgezogen? Dann tippe an, welches Volk jetzt in dieser Beute wohnt.'
      : 'Das Volk ist nicht mehr aktiv. Wohnt jetzt ein anderes Volk in dieser Beute? Dann tippe es an.';
  return {
    titel: 'QR-Code', zurueck: v ? `/volk/${v.id}` : '/voelker',
    inhalt: h('div.stapel',
      h('div.qr-kopf', h('span.qr-kopf-symbol', qrSymbol(28)), h('div.wachsen', h('h2', titel), h('p.leise', frage))),
      v && !aktiv(v) ? h('div.hinweis', { role: 'status' }, icon('info', 20), h('p.wachsen', trf`${volkBezeichnung(v)} ist ${VOLK_STATUS[v.status] || v.status}. Der Code bleibt bei ihm, bis du ihn einem anderen Volk zuordnest.`)) : null,
      v ? knopf(trf`Stockkarte ${volkBezeichnung(v)}`, () => gehe(`/volk/${v.id}`, { ersetzen: true }), { icon: 'buch' }) : null,
      ziele.length ? h('div.liste-gruppiert', ziele.map((x) => volkWahl(x, code)))
        : leer('Keine aktiven Völker', alle('voelker').length ? 'Lege zuerst ein Volk an; danach kannst du den Code zuordnen.'
          // Jeder Browser hat eigene Daten: öffnet die Kamera z. B. Samsung Internet statt der installierten App, ist hier alles leer
          : 'In diesem Browser sind keine Völker gespeichert. Öffnet die Kamera vielleicht einen anderen Browser als sonst? Dann Chrome als Standardbrowser wählen.',
        knopf('Volk anlegen', () => gehe('/volk-neu'), { art: 'btn-primaer', icon: 'plus' }))),
  };
}

// ---------------------------------------------------------------------------
// #/qr-druck: Etikettenbogen A4 (12 Etiketten, je Code gut 3 cm)
// ---------------------------------------------------------------------------

function etikett(code, v) {
  const info = v ? [trf`Volk ${v.nummer}`, v.name, standName(v.standId)].filter(Boolean).map((x) => tr(x)).join(' · ') : null;
  return h('figure.qr-etikett',
    qrGrafik(qrUrl(code), trf`QR-Code ${code}`),
    h('figcaption', h('span.qr-kennung', code), h('span.qr-etikett-volk', info || 'Volk: ____________')));
}

function etikettOhneCode(v) {
  return h('figure.qr-etikett.qr-etikett-offen',
    h('span.qr-platzhalter', 'Code wird beim Drucken erstellt'),
    h('figcaption', h('span.qr-kennung', 'BV-·····'), h('span.qr-etikett-volk', [trf`Volk ${v.nummer}`, v.name, standName(v.standId)].filter(Boolean).map((x) => tr(x)).join(' · '))));
}

async function drucken(ohneCode) {
  if (ohneCode.length) {
    const vergeben = vergebeneCodes();
    for (const v of ohneCode) {
      const jetzt = hole('voelker', v.id);
      if (!jetzt || jetzt.qr) continue;
      const code = qrCodeErzeugen(vergeben);
      vergeben.push(code);
      await speichere('voelker', { ...jetzt, qr: code });
    }
    neuZeichnen();
    toast(trf`${ohneCode.length} ${ohneCode.length === 1 ? 'QR-Code' : 'QR-Codes'} erstellt`);
  }
  // Erst die neuen Etiketten zeichnen lassen, dann den Druckdialog (Chrome: auch „Als PDF speichern“)
  requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
}

export function ansichtQrDruck(art = 'alle', id = null) {
  if (!['alle', 'leer', 'volk'].includes(art)) art = 'alle';
  const aktive = aktiveVoelker();
  const volk = art === 'volk' ? hole('voelker', id) || aktive[0] || null : null;
  let etiketten = [];
  let ohneCode = [];
  if (art === 'leer') {
    while (leerCodes.length < leerAnzahl) leerCodes.push(qrCodeErzeugen(vergebeneCodes()));
    etiketten = leerCodes.slice(0, leerAnzahl).map((c) => etikett(c));
  } else {
    const liste = art === 'volk' ? (volk ? [volk] : []) : aktive;
    ohneCode = liste.filter((v) => !v.qr);
    etiketten = liste.map((v) => (v.qr ? etikett(v.qr, v) : etikettOhneCode(v)));
  }

  const wahl = segmente('qrArt', [['alle', 'Alle Völker'], ['leer', 'Leere Codes'], ['volk', 'Ein Volk']], art, {
    onchange: (w) => {
      if (!w) { wahl.setze(art); return; }
      gehe(w === 'volk' ? `/qr-druck/volk/${(volk || aktive[0] || {}).id || ''}` : `/qr-druck/${w}`, { ersetzen: true });
    },
  });
  const optionen = alle('voelker').sort((a, b) => Number(aktiv(b)) - Number(aktiv(a)) || nachNummer(a, b)).map((v) => [v.id, bezeichnung(v)]);
  const volkFeld = art === 'volk' ? auswahl('qrVolk', optionen, volk && volk.id, { leer: false, onchange: (e) => gehe(`/qr-druck/volk/${e.target.value}`, { ersetzen: true }) }) : null;
  const anzahl = art === 'leer' ? segmente('qrAnzahl', [[6, '6'], [12, '12'], [24, '24'], [36, '36']], leerAnzahl, {
    onchange: (w) => { if (w) leerAnzahl = w; neuZeichnen(); },
  }) : null;

  const druckbar = etiketten.length > 0;
  return {
    titel: 'QR-Codes drucken', zurueck: art === 'volk' && volk ? `/volk/${volk.id}` : '/daten',
    inhalt: h('div.qr-druck',
      h('div.stapel.nicht-drucken',
        feld('Was drucken?', wahl),
        volkFeld ? feld('Volk', volkFeld) : null,
        anzahl ? feld('Anzahl leerer Codes', anzahl, 'Ein A4-Bogen fasst 12 Etiketten. Leere Codes ordnest du beim ersten Scannen einem Volk zu.') : null,
        ohneCode.length ? h('div.hinweis', { role: 'status' }, icon('info', 20),
          h('p.wachsen', ohneCode.length === 1 ? trf`${volkBezeichnung(ohneCode[0])} hat noch keinen Code – er wird beim Drucken erstellt.`
            : trf`${ohneCode.length} Völker haben noch keinen Code – sie werden beim Drucken erstellt.`)) : null,
        h('div.hinweis', icon('info', 20), h('p.wachsen',
          'Für draußen wetterfeste Etiketten (Polyester- oder Vinylfolie) nehmen oder den Bogen laminieren. Im Druckdialog die Größe auf 100 % lassen (nicht „An Seite anpassen“) – dann ist jeder Code gut 3 cm groß.')),
        h('div.knopfreihe',
          druckbar ? knopf('Drucken', () => drucken(ohneCode), { art: 'btn-primaer', icon: 'drucker' }) : null,
          art === 'leer' ? knopf('Andere Codes', () => { leerCodes = []; neuZeichnen(); }, { icon: 'sync' }) : null)),
      druckbar ? h('div.qr-bogen', etiketten)
        : leer('Keine aktiven Völker', 'Lege ein Volk an oder drucke leere Codes für später.', knopf('Leere Codes', () => gehe('/qr-druck/leer', { ersetzen: true }), { icon: 'plus' }))),
  };
}
