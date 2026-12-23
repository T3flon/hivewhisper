// QR-Scan in der App: Kamera-Vorschau im Vollbild, der BarcodeDetector des Browsers liest den Aufkleber.
// Geöffnet wird nur ein eigener Code (siehe scanCode in qr.js) – fremde Adressen werden nie geöffnet oder abgerufen.
// Die Kamera geht bei Treffer, Abbrechen, Seitenwechsel und im Hintergrund sicher aus (alle Spuren).

import { h, icon, knopf, toast } from './ui.js';
import { alle } from './db.js';
import { gehe } from './kern.js';
import { scanCode, scanZiel, qrSymbol } from './qr.js';
import { offenerRundgang } from './rundgang.js';
import { vibrieren } from './haptik.js';
import { sprachPanelOeffnen, sprachPanelSchliessen } from './sprachpanel.js';
import { tr, trf } from './i18n.js';

const PAUSE = 200;
let offen = null;
let alteAdresseGemeldet = false;

export function scannerOffen() {
  return Boolean(offen);
}

export function scannerSchliessen() {
  if (offen) offen.schliessen();
}

// Ohne BarcodeDetector (iPhone, Firefox, PC-Chrome unter Linux) oder ohne QR-Format: null
async function detektorErstellen() {
  const BD = globalThis.BarcodeDetector;
  if (typeof BD !== 'function') return null;
  try {
    if (typeof BD.getSupportedFormats === 'function' && !(await BD.getSupportedFormats()).includes('qr_code')) return null;
    return new BD({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

function kameraFehler(e) {
  const name = e && e.name;
  if ((name === 'NotAllowedError' || name === 'SecurityError') && typeof window !== 'undefined' && window.HiveWhisperApp) {
    return { titel: 'Kamera nicht erlaubt', text: 'Die App darf die Kamera nicht benutzen. In den Android-Einstellungen → Apps → HiveWhisper → Berechtigungen die Kamera erlauben, dann „Nochmal versuchen“.' };
  }
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return {
      titel: 'Kamera nicht erlaubt',
      text: 'Die Imker-App darf die Kamera nicht benutzen. In Chrome: links neben der Adresse auf das Symbol tippen → Berechtigungen → Kamera erlauben. '
        + 'Als installierte App: Chrome → Einstellungen → Website-Einstellungen → Kamera → diese Seite zulassen. Danach „Nochmal versuchen“. '
        + 'Klappt es dann noch nicht, sperrt der Server die Kamera: dort das Update 1.6.3 einspielen.',
    };
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return { titel: 'Keine Kamera gefunden', text: 'Dieses Gerät hat keine nutzbare Kamera. Nimm die Handy-Kamera oder tippe den Code vom Aufkleber in der Stockkarte ein.' };
  if (name === 'NotReadableError' || name === 'AbortError') return { titel: 'Kamera belegt', text: 'Eine andere App benutzt gerade die Kamera. Schließe sie und versuche es nochmal.' };
  return { titel: 'Kamera startet nicht', text: 'Die Kamera ließ sich nicht einschalten. Nochmal versuchen oder die Handy-Kamera nehmen.' };
}

export function scannerOeffnen() {
  if (offen) return;
  sprachPanelSchliessen();
  const wurzel = document.getElementById('scan-wurzel');
  if (!wurzel) return;
  const vorherFokus = document.activeElement;
  const hintergrund = [...document.querySelectorAll('main, header, nav, #leiste')].filter((el) => !el.inert);
  let strom = null;
  let timer = null;
  let sitzung = 0;
  let lichtAn = false;

  const video = h('video.scan-video', { muted: true, autoplay: true, playsInline: true, 'aria-hidden': 'true' });
  // Ohne Ton: Autoplay ohne Fingertipp ist dann überall erlaubt
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  const hinweis = h('p.scan-hinweis', { role: 'status' }, 'QR-Aufkleber an der Beute ins Bild halten');
  const meldung = h('div.scan-meldung', { hidden: true });
  const lichtText = h('span', 'Licht');
  const licht = h('button.btn.scan-licht', { type: 'button', hidden: true, 'aria-pressed': 'false', onclick: () => lichtSchalten() }, icon('licht', 22), lichtText);
  const abbrechen = knopf('Abbrechen', () => schliessen(), { art: 'scan-abbrechen', icon: 'x' });
  const rahmen = h('div.scan-rahmen', { 'aria-hidden': 'true' }, h('span'), h('span'), h('span'), h('span'));
  const ansicht = h('div.scan', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'QR-Code scannen', 'data-zustand': 'startet' },
    video, rahmen,
    h('div.scan-oben', h('span.scan-titel', qrSymbol(22), 'QR scannen'), hinweis),
    meldung,
    h('div.scan-unten', licht, abbrechen));

  wurzel.replaceChildren(ansicht);
  wurzel.hidden = false;
  for (const el of hintergrund) el.inert = true;
  abbrechen.focus();

  const taste = (e) => { if (e.key === 'Escape') { e.stopPropagation(); schliessen(); } };
  const weg = () => schliessen();
  const sichtbarkeit = () => { if (document.visibilityState === 'hidden') schliessen(); };
  document.addEventListener('keydown', taste, true);
  window.addEventListener('hashchange', weg);
  window.addEventListener('pagehide', weg);
  document.addEventListener('visibilitychange', sichtbarkeit);

  function kameraAus() {
    sitzung += 1;
    clearTimeout(timer);
    timer = null;
    if (strom) for (const t of strom.getTracks()) t.stop();
    strom = null;
    lichtAn = false;
    try { video.pause(); } catch { /* egal */ }
    video.srcObject = null;
  }

  function schliessen() {
    if (offen !== ich) return;
    kameraAus();
    document.removeEventListener('keydown', taste, true);
    window.removeEventListener('hashchange', weg);
    window.removeEventListener('pagehide', weg);
    document.removeEventListener('visibilitychange', sichtbarkeit);
    wurzel.hidden = true;
    wurzel.replaceChildren();
    for (const el of hintergrund) el.inert = false;
    offen = null;
    if (vorherFokus && vorherFokus.isConnected && typeof vorherFokus.focus === 'function') vorherFokus.focus();
  }

  function zeigen(zustand, { titel, text, fremd = null, nochmal = 'Nochmal versuchen' } = {}) {
    ansicht.dataset.zustand = zustand;
    meldung.hidden = !titel;
    hinweis.hidden = Boolean(titel);
    if (!titel) { meldung.replaceChildren(); return; }
    meldung.replaceChildren(h('div.scan-karte', { role: 'alert' },
      h('div.zeile-fest', icon('warnung', 24), h('strong.wachsen', titel)),
      text ? h('p', text) : null,
      // Fremder Inhalt nur als Text, nie als Link
      fremd !== null ? h('p.scan-fremd-text', fremd.length > 300 ? trf`${fremd.slice(0, 299)}…` : fremd || '(leer)') : null,
      nochmal ? knopf(nochmal, () => starten(), { art: 'btn-primaer', icon: 'sync' }) : null));
    (nochmal ? meldung.querySelector('.btn-primaer') : abbrechen).focus();
  }

  async function lichtSchalten() {
    const spur = strom && strom.getVideoTracks()[0];
    if (!spur) return;
    try {
      await spur.applyConstraints({ advanced: [{ torch: !lichtAn }] });
      lichtAn = !lichtAn;
    } catch { lichtAn = false; }
    licht.setAttribute('aria-pressed', String(lichtAn));
    lichtText.textContent = tr(lichtAn ? 'Licht an' : 'Licht');
  }

  async function starten() {
    kameraAus();
    const meine = sitzung;
    zeigen('startet');
    const detektor = await detektorErstellen();
    if (meine !== sitzung || offen !== ich) return;
    if (!detektor) {
      zeigen('fehler', { titel: 'Dieser Browser kann keine QR-Codes lesen – nimm die Handy-Kamera', text: 'Die Handy-Kamera erkennt den Aufkleber und öffnet die Stockkarte in der App.', nochmal: false });
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      zeigen('fehler', { titel: 'Keine Kamera verfügbar', text: 'Die Kamera geht nur, wenn die App über https geöffnet ist. Nimm sonst die Handy-Kamera.', nochmal: false });
      return;
    }
    let s;
    try {
      s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch (e) {
      if (meine === sitzung && offen === ich) zeigen('fehler', kameraFehler(e));
      return;
    }
    // Inzwischen geschlossen oder neu gestartet: diese Kamera gleich wieder aus
    if (meine !== sitzung || offen !== ich) { for (const t of s.getTracks()) t.stop(); return; }
    strom = s;
    video.srcObject = s;
    try { await video.play(); } catch { /* startet mit dem ersten Bild */ }
    if (meine !== sitzung) return;
    const spur = s.getVideoTracks()[0];
    const faehig = spur && typeof spur.getCapabilities === 'function' ? spur.getCapabilities() : {};
    licht.hidden = !(faehig && faehig.torch);
    licht.setAttribute('aria-pressed', 'false');
    lichtText.textContent = tr('Licht');
    ansicht.dataset.zustand = 'sucht';
    const schritt = async () => {
      if (meine !== sitzung) return;
      let treffer = null;
      if (video.readyState >= 2 && !document.hidden) {
        try {
          const codes = await detektor.detect(video);
          treffer = codes && codes.find((c) => c && typeof c.rawValue === 'string');
        } catch { /* nächstes Bild */ }
      }
      if (meine !== sitzung) return;
      if (treffer) erkannt(treffer.rawValue);
      else timer = setTimeout(schritt, PAUSE);
    };
    timer = setTimeout(schritt, PAUSE);
  }

  function erkannt(text) {
    // Gleich prüfen, solange der Fingertipp auf „QR“ noch frisch ist: nur dann darf das Mikrofon von selbst angehen
    const frisch = Boolean(navigator.userActivation && navigator.userActivation.isActive);
    kameraAus();
    const r = scanCode(text);
    if (r.art === 'fremd') {
      vibrieren('lang');
      zeigen('fremd', { titel: 'Fremder Code – wird nicht geöffnet', text: 'Das ist kein Beuten-Aufkleber dieser App. Inhalt:', fremd: r.text, nochmal: 'Nochmal scannen' });
      return;
    }
    vibrieren('kurz');
    // Einmal je App-Start: Aufkleber von der früheren Server-Adresse (nur die Kennung wurde benutzt)
    if (r.alteAdresse && !alteAdresseGemeldet) {
      alteAdresseGemeldet = true;
      toast('Aufkleber mit alter Adresse – bei Gelegenheit neu drucken (Mehr → Daten → QR-Codes drucken)', { dauer: 6000 });
    }
    const ziel = scanZiel(r.code, alle('voelker'), offenerRundgang);
    schliessen();
    if (ziel.art === 'rundgang') gehe(ziel.ziel);
    else if (ziel.art === 'volk') {
      sprachPanelOeffnen({ volkId: ziel.volk.id, zuhoeren: frisch, erkannt: { volk: ziel.volk } });
    } else gehe(`/qr/${ziel.code}`);
  }

  const ich = { schliessen };
  offen = ich;
  starten();
}
