// Spracheingabe und Sprachausgabe.
//
// Quelle 1: Spracherkennung des Browsers (Chrome/Edge/Samsung Internet unter Android, Safari unter iOS).
// Quelle 2: eigener Server mit Whisper (pi-server, Endpunkt /api/sprache) – funktioniert auch in
//           Browsern ohne eingebaute Erkennung und schickt keine Sprachaufnahmen an Dritte.

import { syncEinstellungen, adressePruefen, piStatus } from './sync.js';
import { geraet, geraetSpeichern } from './kern.js';
import { endeAbtrennen, mitSprache } from './englisch.js';
import { androidApp, androidSpracheKlasse } from './android.js';
import { ORT, SPRACHE, tr, trf } from './i18n.js';

// In der Android-App die Erkennung des Handys (android.js) – die WebView hat keine eigene, die funktioniert
const SR = typeof window !== 'undefined' ? androidSpracheKlasse() || window.SpeechRecognition || window.webkitSpeechRecognition : null;

// Zuhören nur, wenn auf dieser Seite schon getippt wurde: Ein fremder Link (?aktion=sprache, #/rundgang/…?freihand),
// ein QR-Code oder die Verknüpfung vom Startbildschirm schalten das Mikrofon nie von selbst ein.
let getippt = false;
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  for (const art of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(art, (e) => { if (e.isTrusted) getippt = true; }, { capture: true, passive: true });
}

export function zuhoerenErlaubt() {
  const aktivierung = typeof navigator !== 'undefined' ? navigator.userActivation : null;
  return aktivierung ? Boolean(aktivierung.hasBeenActive) : getippt;
}

export const ANTIPPEN = 'Zum Zuhören bitte das Mikrofon antippen.';

export function browserErkennung() {
  return Boolean(SR);
}

export function serverErkennung() {
  const s = syncEinstellungen();
  return Boolean(s.url && s.token && typeof MediaRecorder !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

// Whisper auf dem Server: laut /api/status eingerichtet (sprache: true) und vor kurzem erreichbar
let piSprache = { bereit: false, zeit: 0 };
const PI_SPRACHE_GUELTIG = 10 * 60 * 1000;

export function piSpracheMerken(bereit) {
  piSprache = { bereit: Boolean(bereit), zeit: Date.now() };
}

// Fragt den Server im Hintergrund (beim Start, beim Zurückkommen in die App, im Sprach-Fenster); höchstens alle 2 Minuten
let piFrage = null;
export function piSpracheAbfragen({ erzwingen = false } = {}) {
  // Der Status meldet auch die KI-Deutung: gefragt wird, sobald ein Server eingerichtet ist
  const s = syncEinstellungen();
  if (!s.url || !s.token) { piSpracheMerken(false); return Promise.resolve(false); }
  if (piFrage) return piFrage;
  if (!erzwingen && Date.now() - piSprache.zeit < 2 * 60 * 1000) return Promise.resolve(piSprache.bereit);
  piFrage = piStatus().then((info) => {
    piSpracheMerken(serverErkennung() && info && info.sprache === true);
    if (info) whisperMerken(info.sprache === true);
    return piSprache.bereit;
  })
    .finally(() => { piFrage = null; });
  return piFrage;
}

// Hat der eingerichtete Server Whisper? Gemerkt aus der letzten Antwort – gilt auch, wenn er gerade nicht erreichbar
// ist (dann warten Aufnahmen im Hintergrund auf ihn, sprachwarte.js)
const WHISPER_SCHLUESSEL = 'imker-whisper';
function whisperMerken(ja) {
  try { localStorage.setItem(WHISPER_SCHLUESSEL, ja ? '1' : '0'); } catch { /* ohne Speicher: nur diese Sitzung */ }
  whisperGemerkt = ja;
}
let whisperGemerkt = null;
export function whisperAufServer() {
  if (whisperGemerkt === null) {
    try { whisperGemerkt = localStorage.getItem(WHISPER_SCHLUESSEL) === '1'; } catch { whisperGemerkt = false; }
  }
  return serverErkennung() && (whisperGemerkt || piSprache.bereit);
}

function piSpracheBereit() {
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  return piSprache.bereit && online && Date.now() - piSprache.zeit < PI_SPRACHE_GUELTIG;
}

// quelle: 'auto' | 'browser' | 'server'
// Auto nimmt Whisper auf dem Server, wenn er bereit ist – die Aufnahme bleibt dann im eigenen Netz.
// Sonst die Erkennung des Browsers (Chrome schickt die Aufnahme dafür an Google).
export function erkennungsquelle(quelle = 'auto') {
  if (quelle === 'browser') return browserErkennung() ? 'browser' : null;
  if (quelle === 'server') return serverErkennung() ? 'server' : null;
  if (serverErkennung() && piSpracheBereit()) return 'server';
  // Die Browser-Erkennung war auf diesem Gerät gesperrt → gleich den Server nehmen
  if (geraet().sprachFallback === 'pi' && serverErkennung()) return 'server';
  if (browserErkennung()) return 'browser';
  if (serverErkennung()) return 'server';
  return null;
}

const FEHLER = {
  'not-allowed': 'Mikrofon nicht erlaubt. Bitte in den Browser-Einstellungen den Mikrofonzugriff für diese Seite erlauben.',
  'service-not-allowed': 'Die Spracherkennung des Browsers ist gesperrt – Diktiertaste der Tastatur nutzen oder Whisper auf dem Server einrichten.',
  'audio-capture': 'Kein Mikrofon gefunden.',
  network: 'Für die Spracherkennung des Browsers wird eine Internetverbindung gebraucht.',
  'no-speech': 'Nichts gehört. Tippe nochmal und sprich direkt nach dem Signal.',
  'language-not-supported': 'Deutsch wird von der Spracherkennung dieses Browsers nicht unterstützt.',
};
// In der Android-App erlaubt Android das Mikrofon, nicht der Browser
if (androidApp()) FEHLER['not-allowed'] = 'Mikrofon nicht erlaubt. In den Android-Einstellungen → Apps → HiveWhisper → Berechtigungen das Mikrofon erlauben.';

// Tipp, wenn der Browser keine Spracherkennung hat – passend zum Gerät (Samsung/Android: kein Safari-Hinweis)
export function erkennungTipp(ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '', ios = istIos()) {
  // Die Android-App hat keine Browser-Erkennung: Dort hört immer Whisper auf dem eigenen Server zu
  if (/HiveWhisperApp\//.test(ua)) return 'Dieses Handy hat keine Spracherkennung. Whisper auf deinem Server geht trotzdem – dafür unter Mehr → Daten mit dem Server verbinden.';
  if (ios || /iPad|iPhone|iPod/.test(ua)) return 'Öffne die Seite in Safari – oder richte Whisper auf dem Server ein.';
  if (/Android/i.test(ua)) return 'Öffne die Seite in Chrome – oder richte Whisper auf dem Server ein.';
  return 'Nutze Chrome oder Edge – oder richte Whisper auf dem Server ein.';
}

function istIos() {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

const IOS_APP = 'Unter iOS als Home-Bildschirm-App ist die Spracherkennung gesperrt – Diktiertaste der Tastatur nutzen oder Whisper auf dem Server einrichten.';
function istIosApp() {
  if (typeof navigator === 'undefined') return false;
  const ios = istIos();
  const app = navigator.standalone === true || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);
  return ios && app;
}

// Bei diesen Fehlern der Browser-Erkennung wechselt die Automatik auf den Server.
// Dauerhaft gemerkt wird nur eine Sperre; ein Netzfehler gilt nur für diese Runde.
const PI_ERSATZ = {
  'service-not-allowed': 'Browser-Erkennung gesperrt – nutze den Server',
  'language-not-supported': 'Browser-Erkennung kann kein Deutsch – nutze den Server',
  network: 'Browser-Erkennung ohne Internet – nutze diesmal den Server',
};
const PI_DAUERHAFT = ['service-not-allowed', 'language-not-supported'];

// Startet das Zuhören. Rückgabe: { stopp() }.
// dauerhaft: hört weiter, bis stopp() gerufen wird (für das Freihand-Diktat im Formular).
// lang: eine ganze Nachricht (Sprach-Fenster) – der Browser hört über Pausen hinweg weiter, der Server nimmt am Stück
// auf (bis stopp(), höchstens PI_LANG_MS) und erkennt erst danach; onRest(sekunden) meldet die verbleibende Zeit.
// onStatus('hoert' | 'erkennt'): Zustand der Server-Erkennung – kein erkannter Text, deshalb getrennt von onZwischen.
// onFehler(text, code): code 'pi-ersatz' heißt „Browser-Erkennung ging nicht, ab jetzt hört der Server zu“.
// onAufnahme(blob): nur Server und lang – die Aufnahme wird nicht gleich erkannt, sondern übergeben (Hintergrund, sprachwarte.js).
export function zuhoeren({ quelle = 'auto', dauerhaft = false, lang = false, onZwischen, onSatz, onEnde, onFehler, onPegel, onStatus, onRest, onAufnahme } = {}) {
  // Jeder Weg zu SpeechRecognition und MediaRecorder führt hier vorbei
  if (!zuhoerenErlaubt()) {
    if (onFehler) onFehler(ANTIPPEN, 'antippen');
    if (onEnde) onEnde();
    return { stopp() {} };
  }
  const q = erkennungsquelle(quelle);
  if (q === 'browser' && quelle === 'auto') {
    let ersatz = null;
    let gestoppt = false;
    const browser = browserZuhoeren({
      dauerhaft: dauerhaft || lang, lang, onZwischen, onSatz,
      onFehler: (m, code) => {
        if (!ersatz && !gestoppt && PI_ERSATZ[code] && serverErkennung()) {
          if (PI_DAUERHAFT.includes(code)) geraetSpeichern({ sprachFallback: 'pi' }).catch(() => {});
          if (onFehler) onFehler(PI_ERSATZ[code], 'pi-ersatz');
          ersatz = lang ? serverLangZuhoeren({ onSatz, onEnde, onFehler, onPegel, onStatus, onRest })
            : serverZuhoeren({ dauerhaft, onSatz, onEnde, onFehler, onPegel, onStatus });
        } else if (onFehler) onFehler(m, code);
      },
      onEnde: () => { if (!ersatz && onEnde) onEnde(); },
    });
    return { stopp() { gestoppt = true; browser.stopp(); if (ersatz) ersatz.stopp(); } };
  }
  if (q === 'browser') return browserZuhoeren({ dauerhaft: dauerhaft || lang, lang, onZwischen, onSatz, onEnde, onFehler });
  if (q === 'server' && lang) return serverLangZuhoeren({ onSatz, onEnde, onFehler, onPegel, onStatus, onRest, onAufnahme });
  if (q === 'server') return serverZuhoeren({ dauerhaft, onSatz, onEnde, onFehler, onPegel, onStatus });
  onFehler && onFehler(trf`Dieser Browser hat keine Spracherkennung. ${erkennungTipp()}`);
  onEnde && onEnde();
  return { stopp() {} };
}

// Neustart der Browser-Erkennung nach onend: Wartezeit in ms, -1 = aufhören. Nach einer Sprechpause sofort (sonst fehlt
// der Anfang des nächsten Satzes); endet sie wiederholt ohne Ergebnis (z. B. „aborted“ im Hintergrund), mit wachsender
// Pause; höchstens NEUSTARTS_JE_MINUTE Neustarts in 60 s. neustarts: Zeitpunkte der bisherigen Neustarts
export const NEUSTARTS_JE_MINUTE = 40;
export function neustartPause(neustarts, jetzt, fehlstarts) {
  if (neustarts.filter((t) => jetzt - t < 60000).length >= NEUSTARTS_JE_MINUTE) return -1;
  return fehlstarts > 0 ? Math.min(250 * 2 ** (fehlstarts - 1), 8000) : 0;
}
// Kommt nach stop() kein onend (bekannter Fehler unter Android), wird nach dieser Zeit trotzdem abgeschlossen
export const NOTFALL_MS = 2500;

function browserZuhoeren({ dauerhaft, lang = false, onZwischen, onSatz, onEnde, onFehler }) {
  let aktiv = true;
  let erkenner = null;
  const start = Date.now();
  const MAX_MS = 10 * 60 * 1000;
  let neustarts = [];
  let fehlstarts = 0;
  let sitzung = null;
  let beendet = false;
  let notfall = 0;
  const enden = () => {
    if (beendet) return;
    beendet = true;
    aktiv = false;
    clearTimeout(notfall);
    if (onEnde) onEnde();
  };
  const starten = (x) => { sitzung = { beginn: Date.now(), ergebnis: false, abgebrochen: false }; x.start(); };
  // Chrome unter Android liefert im Dauerbetrieb Ergebnisse teils doppelt (der ganze bisherige Text noch einmal).
  // Für eine ganze Nachricht deshalb dort Satz für Satz erkennen und nach jeder Pause neu starten.
  const android = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
  // Schon gemeldete Endergebnisse dieser Sitzung (manche Versionen melden resultIndex immer ab 0)
  let gemeldet = new Set();

  const neu = () => {
    const r = new SR();
    r.lang = ORT;
    r.interimResults = true;
    r.maxAlternatives = 3;
    r.continuous = dauerhaft && !(lang && android);
    r.onresult = (ev) => {
      if (beendet) return;
      if (sitzung) sitzung.ergebnis = true;
      let zwischen = '';
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        if (res.isFinal) {
          if (gemeldet.has(i)) continue;
          gemeldet.add(i);
          const alternativen = [...res].map((a) => a.transcript.trim()).filter(Boolean);
          if (alternativen.length && onSatz) onSatz(alternativen[0], alternativen);
        } else {
          zwischen += res[0].transcript;
        }
      }
      if (onZwischen) onZwischen(zwischen.trim());
    };
    r.onerror = (ev) => {
      if (ev.error === 'aborted') { if (sitzung) sitzung.abgebrochen = true; return; }
      if (ev.error === 'no-speech' && dauerhaft) return; // Stille im Diktat ist normal
      aktiv = false;
      const text = ev.error === 'service-not-allowed' && istIosApp() ? IOS_APP : FEHLER[ev.error];
      if (onFehler) onFehler(text || trf`Spracherkennung: ${ev.error}`, ev.error);
    };
    // Chrome beendet die Erkennung nach einer Sprechpause von selbst: solange zugehört werden soll, neu starten
    // (klappt das mit derselben Instanz nicht, mit einer neuen)
    r.onend = () => {
      gemeldet = new Set();
      const jetzt = Date.now();
      if (aktiv && dauerhaft && jetzt - start < MAX_MS) {
        fehlstarts = sitzung && (sitzung.abgebrochen || (!sitzung.ergebnis && jetzt - sitzung.beginn < 1000)) ? fehlstarts + 1 : 0;
        const pause = neustartPause(neustarts, jetzt, fehlstarts);
        if (pause >= 0) {
          neustarts = [...neustarts.filter((t) => jetzt - t < 60000), jetzt];
          const weiter = () => {
            if (!aktiv) { enden(); return; }
            try { starten(r); return; } catch { /* neue Instanz */ }
            setTimeout(() => {
              if (!aktiv) { enden(); return; }
              try { erkenner = neu(); starten(erkenner); } catch { enden(); }
            }, 250);
          };
          if (pause) setTimeout(weiter, pause); else weiter();
          return;
        }
      }
      enden();
    };
    return r;
  };

  try {
    erkenner = neu();
    starten(erkenner);
  } catch (err) {
    aktiv = false;
    if (onFehler) onFehler('Spracherkennung konnte nicht starten.');
    enden();
  }
  return {
    stopp() {
      aktiv = false;
      try { erkenner && erkenner.stop(); } catch { /* schon beendet */ }
      if (!beendet) { clearTimeout(notfall); notfall = setTimeout(enden, NOTFALL_MS); }
    },
  };
}

// Aufnahme im Browser, Erkennung auf dem Server. Endet automatisch nach einer Sprechpause.
function serverZuhoeren({ dauerhaft, onSatz, onEnde, onFehler, onPegel, onStatus }) {
  let aktiv = true;
  let strom = null;
  let rec = null;
  let audio = null;
  let raf = 0;

  const aufraeumen = () => {
    cancelAnimationFrame(raf);
    if (strom) strom.getTracks().forEach((t) => t.stop());
    if (audio) audio.close().catch(() => {});
    strom = null; audio = null;
  };

  const runde = async () => {
    if (!aktiv) return;
    const teile = [];
    rec = new MediaRecorder(strom);
    rec.ondataavailable = (e) => { if (e.data && e.data.size) teile.push(e.data); };
    const fertig = new Promise((resolve) => { rec.onstop = resolve; });
    rec.start();
    if (onStatus) onStatus('hoert');

    // Einfache Pausenerkennung über den Pegel
    const analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    audio.createMediaStreamSource(strom).connect(analyser);
    const puffer = new Uint8Array(analyser.fftSize);
    let gesprochen = false;
    let stilleSeit = 0;
    const beginn = performance.now();
    const pruefen = (jetzt) => {
      analyser.getByteTimeDomainData(puffer);
      let summe = 0;
      for (const v of puffer) summe += (v - 128) * (v - 128);
      const pegel = Math.sqrt(summe / puffer.length) / 128;
      if (onPegel) onPegel(pegel);
      if (pegel > 0.06) { gesprochen = true; stilleSeit = 0; } else if (!stilleSeit) stilleSeit = jetzt;
      const dauer = jetzt - beginn;
      const pause = stilleSeit ? jetzt - stilleSeit : 0;
      if (!aktiv || dauer > 20000 || (gesprochen && pause > 1400) || (!gesprochen && dauer > 8000)) {
        if (rec.state !== 'inactive') rec.stop();
        return;
      }
      raf = requestAnimationFrame(pruefen);
    };
    raf = requestAnimationFrame(pruefen);
    await fertig;

    if (gesprochen && teile.length) {
      if (onStatus) onStatus('erkennt');
      try {
        const text = await anPiSenden(new Blob(teile, { type: rec.mimeType || 'audio/webm' }));
        if (text && onSatz) onSatz(text, [text]);
      } catch (err) {
        aktiv = false;
        if (onFehler) onFehler(err.message);
      }
    } else if (!dauerhaft) {
      if (onFehler) onFehler(FEHLER['no-speech']);
      aktiv = false;
    }
    if (aktiv && dauerhaft) runde();
    else { aktiv = false; aufraeumen(); if (onEnde) onEnde(); }
  };

  (async () => {
    try {
      strom = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') await Promise.race([audio.resume(), new Promise((r) => setTimeout(r, 1500))]);
      runde();
    } catch (err) {
      aktiv = false;
      aufraeumen();
      // Nicht jeder Fehler ist eine fehlende Erlaubnis: kein Mikrofon, Mikrofon belegt …
      const name = err && err.name;
      const text = name === 'NotAllowedError' || name === 'SecurityError' ? FEHLER['not-allowed']
        : name === 'NotFoundError' || name === 'OverconstrainedError' ? FEHLER['audio-capture']
          : name === 'NotReadableError' || name === 'AbortError' ? 'Mikrofon ist gerade belegt – andere App mit Mikrofon schließen und nochmal tippen.'
            : 'Mikrofon konnte nicht gestartet werden.';
      if (onFehler) onFehler(text, name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture');
      if (onEnde) onEnde();
    }
  })();

  return {
    stopp() {
      aktiv = false;
      if (rec && rec.state !== 'inactive') rec.stop();
    },
  };
}

// Sprach-Fenster mit Whisper: eine Aufnahme am Stück (ohne Pausenerkennung), bis stopp() oder nach PI_LANG_MS.
// Erkannt wird erst danach – Live-Text gibt es dabei nicht, deshalb meldet onRest die verbleibende Zeit.
export const PI_LANG_MS = 4 * 60 * 1000;
// Hochladen und Erkennen einer langen Aufnahme: länger als der Server höchstens braucht (server.py: FFMPEG_TIMEOUT 60 s
// + STT_TIMEOUT 300 s) – sonst trifft „Erneut senden“ noch auf den laufenden Lauf
export const PI_ERKENNEN_MS = 7 * 60 * 1000;
export const PI_BESCHAEFTIGT = 'Server ist noch beschäftigt, gleich erneut versuchen.';

function serverLangZuhoeren({ onSatz, onEnde, onFehler, onPegel, onStatus, onRest, onAufnahme }) {
  let aktiv = true;
  let strom = null;
  let rec = null;
  let audio = null;
  let raf = 0;
  let uhr = 0;

  const aufraeumen = () => {
    cancelAnimationFrame(raf);
    clearInterval(uhr);
    if (strom) strom.getTracks().forEach((t) => t.stop());
    if (audio) audio.close().catch(() => {});
    strom = null; audio = null;
  };
  const stoppen = () => { aktiv = false; if (rec && rec.state !== 'inactive') rec.stop(); };

  (async () => {
    try {
      strom = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') await Promise.race([audio.resume(), new Promise((r) => setTimeout(r, 1500))]);
    } catch (err) {
      aktiv = false;
      aufraeumen();
      const name = err && err.name;
      if (onFehler) onFehler(name === 'NotAllowedError' || name === 'SecurityError' ? FEHLER['not-allowed'] : 'Mikrofon konnte nicht gestartet werden.', name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture');
      if (onEnde) onEnde();
      return;
    }
    if (!aktiv) { aufraeumen(); if (onEnde) onEnde(); return; }
    const teile = [];
    // Sprache braucht keine hohe Bitrate: 4 Minuten bleiben so weit unter der Grenze des Servers
    try { rec = new MediaRecorder(strom, { audioBitsPerSecond: 48000 }); } catch { rec = new MediaRecorder(strom); }
    rec.ondataavailable = (e) => { if (e.data && e.data.size) teile.push(e.data); };
    const fertig = new Promise((resolve) => { rec.onstop = resolve; });
    rec.start(1000);
    if (onStatus) onStatus('hoert');
    const beginn = Date.now();
    let gesprochen = false;
    const melden = () => {
      const rest = Math.max(0, PI_LANG_MS - (Date.now() - beginn));
      if (onRest) onRest(Math.ceil(rest / 1000));
      if (!rest) stoppen();
    };
    melden();
    uhr = setInterval(melden, 1000);
    const analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    audio.createMediaStreamSource(strom).connect(analyser);
    const puffer = new Uint8Array(analyser.fftSize);
    const pegelMessen = () => {
      analyser.getByteTimeDomainData(puffer);
      let summe = 0;
      for (const v of puffer) summe += (v - 128) * (v - 128);
      const pegel = Math.sqrt(summe / puffer.length) / 128;
      if (pegel > 0.06) gesprochen = true;
      if (onPegel) onPegel(pegel);
      if (aktiv) raf = requestAnimationFrame(pegelMessen);
    };
    raf = requestAnimationFrame(pegelMessen);
    await fertig;
    const mime = rec.mimeType || 'audio/webm';
    aufraeumen();
    if (gesprochen && teile.length && onAufnahme) {
      onAufnahme(new Blob(teile, { type: mime }));
    } else if (gesprochen && teile.length) {
      if (onStatus) onStatus('erkennt');
      const blob = new Blob(teile, { type: mime });
      try {
        const text = await anPiSenden(blob, PI_ERKENNEN_MS);
        if (text && onSatz) onSatz(text, [text]);
        else if (!text && onFehler) onFehler(FEHLER['no-speech']);
      } catch (err) {
        // Die Aufnahme bleibt: sie lässt sich noch einmal senden (Server kurz nicht erreichbar, beschäftigt)
        if (onFehler) onFehler(err.message, 'pi-fehler', { nochmal: () => anPiSenden(blob, PI_ERKENNEN_MS) });
      }
    } else if (onFehler) onFehler(FEHLER['no-speech']);
    if (onEnde) onEnde();
  })();

  return { stopp: stoppen };
}

// Whisper liefert die ganze Aufnahme als einen Text, ein gesprochenes „fertig“ beendet dort nichts: beim ersten Satz
// abschneiden, der wie eine Sprechpause im Live-Betrieb auf „fertig“, „das war's“, „Ende“ oder „speichern“ endet –
// am Komma nur ein alleinstehendes Endwort („…, fertig, …“). → { text, ende, wort, rest }; rest wird nicht gedeutet
export function endeImText(roh) {
  const t = String(roh || '').replace(/[’‘`´]/g, "'").trim();
  const grenze = /([.!?…]+|,)(?=\s|$)/g;
  let von = 0;
  for (;;) {
    const m = grenze.exec(t);
    const teil = t.slice(von, m ? m.index : t.length);
    const e = endeAbtrennen(teil);
    if (e.ende && (!m || m[1] !== ',' || !e.text)) {
      const wort = teil.slice(e.text.length).replace(/^[\s,.;:!?–-]+/, '').replace(/[\s.!?]+$/, '').toLowerCase();
      const text = `${t.slice(0, von)}${e.text}`.trim().replace(/[\s,;:–-]+$/, '');
      return { text, ende: true, wort, rest: m ? t.slice(m.index + m[0].length).trim() : '' };
    }
    if (!m) return { text: t, ende: false, wort: '', rest: '' };
    von = m.index + m[0].length;
  }
}

// Sprachnachricht als Auftrag (Server ab 1.24.0, Klasse Sprachauftraege): hochladen dauert Sekunden, Whisper rechnet
// danach ohne offene Verbindung, das Ergebnis wird alle paar Sekunden kurz abgefragt. Reißt die Verbindung ab (Handy im
// Hintergrund, Funkloch), geht nichts verloren – dieselbe id noch einmal liefert nur den Stand, kein zweiter Lauf.
// Alter Server (404 beim Hochladen): wie bisher anPiSenden. Fehler mit dauerhaft = true: neu senden hilft nicht.
export async function anPiAuftrag(id, blob, { signal = null, bisMs = PI_ERKENNEN_MS } = {}) {
  const s = syncEinstellungen();
  const adresse = adressePruefen(s.url);
  if (!adresse.ok || !s.token) throw new Error('Server für die Spracherkennung ist nicht eingerichtet.');
  const basis = `${adresse.url}/api/sprache/auftrag/${encodeURIComponent(id)}`;
  const kopf = { Authorization: `Bearer ${s.token}` };
  const zuLange = 'Spracherkennung auf dem Server dauert zu lange (Zeitüberschreitung).';
  const anfrage = async (url, optionen, ms) => {
    const ctrl = new AbortController();
    const uhr = setTimeout(() => ctrl.abort(), ms);
    const weg = () => ctrl.abort();
    if (signal) { if (signal.aborted) ctrl.abort(); else signal.addEventListener('abort', weg, { once: true }); }
    try {
      return await fetch(url, { ...optionen, signal: ctrl.signal, cache: 'no-store', redirect: 'error' });
    } catch {
      piSprache = { bereit: false, zeit: Date.now() };
      throw new Error('Server für die Spracherkennung nicht erreichbar.');
    } finally {
      clearTimeout(uhr);
      if (signal) signal.removeEventListener('abort', weg);
    }
  };
  const lesen = async (res) => { try { return await res.json(); } catch { throw new Error('Antwort des Servers ist unlesbar.'); } };
  const pruefen = (res) => {
    if (res.status === 501) { const e = new Error('Auf dem Server ist noch keine Spracherkennung (Whisper) eingerichtet.'); e.dauerhaft = true; throw e; }
    if (res.status === 503) throw new Error(PI_BESCHAEFTIGT);
    if ([400, 413, 415, 422].includes(res.status)) { const e = new Error(trf`Server lehnt die Aufnahme ab (${res.status}).`); e.dauerhaft = true; throw e; }
    if (!res.ok) throw new Error(trf`Spracherkennung auf dem Server fehlgeschlagen (${res.status}).`);
  };
  let res = await anfrage(basis, { method: 'POST', headers: { ...kopf, 'Content-Type': mitSprache(blob.type || 'application/octet-stream') }, body: blob }, 60000);
  if (res.status === 404) return anPiSenden(blob, bisMs, signal);
  pruefen(res);
  let st = await lesen(res);
  const ende = Date.now() + bisMs;
  while (st && (st.zustand === 'wartet' || st.zustand === 'laeuft')) {
    if (Date.now() > ende) throw new Error(zuLange);
    await new Promise((weiter) => setTimeout(weiter, 2500));
    if (signal && signal.aborted) throw new Error('Abgebrochen.');
    res = await anfrage(basis, { headers: kopf }, 15000);
    if (res.status === 404) throw new Error('Server kennt die Aufnahme nicht mehr – sie wird neu gesendet.');
    pruefen(res);
    st = await lesen(res);
  }
  // Abgeholt: der Server darf den Auftrag löschen (klappt es nicht, räumt er nach einer Woche selbst auf)
  anfrage(`${basis}/fertig`, { method: 'POST', headers: kopf }, 10000).catch(() => {});
  if (st && st.zustand === 'fehler') { const e = new Error(trf`Spracherkennung auf dem Server fehlgeschlagen: ${st.fehler || 'unbekannt'}`); e.dauerhaft = true; throw e; }
  return String((st && st.text) || '').trim();
}

// Wie beim Abgleich: nur an die geprüfte Adresse, ohne Weiterleitung, mit Zeitlimit
// aussen: AbortSignal zum Abbrechen von außen (Warteschlange: „Jetzt senden“ startet einen hängenden Versuch neu)
export async function anPiSenden(blob, ms = 60000, aussen = null) {
  const s = syncEinstellungen();
  const adresse = adressePruefen(s.url);
  if (!adresse.ok || !s.token) throw new Error('Server für die Spracherkennung ist nicht eingerichtet.');
  const ctrl = new AbortController();
  const uhr = setTimeout(() => ctrl.abort(), ms);
  if (aussen) { if (aussen.aborted) ctrl.abort(); else aussen.addEventListener('abort', () => ctrl.abort(), { once: true }); }
  const zuLange = 'Spracherkennung auf dem Server dauert zu lange (Zeitüberschreitung).';
  try {
    let res;
    try {
      res = await fetch(`${adresse.url}/api/sprache`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${s.token}`, 'Content-Type': mitSprache(blob.type || 'application/octet-stream') },
        body: blob,
        signal: ctrl.signal,
        cache: 'no-store',
        redirect: 'error',
      });
    } catch (err) {
      // Beim nächsten Mal nimmt „Auto“ wieder den Browser
      piSprache = { bereit: false, zeit: Date.now() };
      throw new Error(err && err.name === 'AbortError' ? zuLange : 'Server für die Spracherkennung nicht erreichbar.');
    }
    if (res.status === 501) throw new Error('Auf dem Server ist noch keine Spracherkennung (Whisper) eingerichtet.');
    // Ein Lauf zur Zeit (Semaphor auf dem Server): kein Fehler, nur später nochmal
    if (res.status === 503) throw new Error(PI_BESCHAEFTIGT);
    if (!res.ok) throw new Error(trf`Spracherkennung auf dem Server fehlgeschlagen (${res.status}).`);
    const json = await res.json().catch((err) => { throw new Error(err && err.name === 'AbortError' ? zuLange : 'Antwort des Servers ist unlesbar.'); });
    return String((json && json.text) || '').trim();
  } finally {
    clearTimeout(uhr);
  }
}

// ---------------------------------------------------------------------------
// Sprachausgabe
// ---------------------------------------------------------------------------

let stimme = null;
function deutscheStimme() {
  if (stimme || typeof speechSynthesis === 'undefined') return stimme;
  const stimmen = speechSynthesis.getVoices();
  stimme = stimmen.find((v) => v.lang === ORT && v.localService) || stimmen.find((v) => v.lang && v.lang.startsWith(SPRACHE)) || null;
  return stimme;
}

export function sprechen(text) {
  try {
    if (typeof speechSynthesis === 'undefined' || !text) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(tr(text));
    u.lang = ORT;
    const v = deutscheStimme();
    if (v) u.voice = v;
    u.rate = 1.05;
    speechSynthesis.speak(u);
  } catch { /* Sprachausgabe ist optional */ }
}

export function sprachausgabeVerfuegbar() {
  return typeof speechSynthesis !== 'undefined';
}

// Kurzer Signalton als Rückmeldung (ohne Audiodatei)
export function signal(hoch = true) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = hoch ? 880 : 520;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.2);
    o.onended = () => ctx.close();
  } catch { /* ohne Ton weiter */ }
}
