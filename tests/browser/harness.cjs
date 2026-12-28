'use strict';
// Gemeinsames Werkzeug der Browser-Tests: Chromium starten, App mit Beispieldaten laden, Browser-APIs
// nachstellen (Sprache, Kamera, QR, Wake Lock), Pi-Schnittstelle per Route, Prüfungen mit ok/FEHLER-Zeilen.
const fs = require('fs');
const path = require('path');
const util = require('util');
const { serverStarten, APP } = require('./server.cjs');

const UA = 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const TOKEN = 'test-token-platzhalter';
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

function ausgabeOrdner() {
  const arg = process.argv.find((a) => a.startsWith('--ausgabe='));
  const ordner = path.resolve(arg ? arg.slice(10) : process.env.BROWSERTEST_AUSGABE || path.join(__dirname, 'ausgabe'));
  fs.mkdirSync(ordner, { recursive: true });
  return ordner;
}

function playwrightLaden() {
  for (const name of ['playwright', 'playwright-core']) {
    try { return require(name); } catch { /* nächster */ }
  }
  console.error('Playwright nicht gefunden – siehe tests/browser/README.md (Installation, NODE_PATH).');
  process.exit(2);
}

async function browserStarten() {
  const { chromium } = playwrightLaden();
  return chromium.launch({
    headless: process.env.HEADLESS !== '0',
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
}

// VERSION aus imker-app/sw.js, z. B. { cache: 'imker-app-1.8.0', nummer: '1.8.0' }
function swVersion() {
  const text = fs.readFileSync(path.join(APP, 'sw.js'), 'utf8');
  const m = text.match(/const VERSION = '([^']+)'/);
  if (!m) return { cache: null, nummer: null };
  const n = m[1].match(/(\d+\.\d+\.\d+)$/);
  return { cache: m[1], nummer: n ? n[1] : null };
}

// ---------------------------------------------------------------------------
// Im Browser (addInitScript): Nachbildungen der Geräte-APIs. Steuerung über window.__fake*
// ---------------------------------------------------------------------------
function fakesImBrowser(cfg) {
  document.addEventListener('securitypolicyviolation', (e) => {
    try { window.__testMelden(JSON.stringify({ richtlinie: e.violatedDirective, blockiert: e.blockedURI, datei: e.sourceFile, zeile: e.lineNumber })); } catch { /* ohne Bindung */ }
  }, true);
  if (!cfg.fakes) return;

  // Spracherkennung: Warteschlange aus Sätzen (Text), Pausen ({ pause: ms }) und Fehlern ({ fehler: 'network' }).
  // Wie Chrome: Zwischenergebnisse Wort für Wort, ohne continuous Ende nach jedem Satz, nach langer Pause onend.
  const st = window.__fakeSR = {
    warteschlange: [], wecker: [], starts: 0, stops: 0, aborts: 0, aktiv: 0, instanzen: 0, gehoert: [],
    opt: Object.assign({ wortMs: 25, startMs: 40, stopMs: 250, endePauseMs: 1000 }, cfg.sprache || {}),
  };
  st.sprich = (...teile) => { st.warteschlange.push(...teile); for (const f of st.wecker.splice(0)) f(); };
  class FakeSR {
    constructor() {
      this.lang = ''; this.continuous = false; this.interimResults = false; this.maxAlternatives = 1;
      this.onstart = null; this.onend = null; this.onresult = null; this.onerror = null;
      this._lauf = false; this._n = 0; this._l = {};
      st.instanzen += 1;
    }
    addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f); }
    removeEventListener(t, f) { this._l[t] = (this._l[t] || []).filter((x) => x !== f); }
    _feuer(typ, ev = {}) {
      ev.type = typ; ev.target = this;
      if (typeof this[`on${typ}`] === 'function') this[`on${typ}`](ev);
      for (const f of this._l[typ] || []) f.call(this, ev);
    }
    _laeuft(n) { return this._lauf && this._n === n && !this._stopp; }
    start() {
      if (this._lauf) throw new DOMException('recognition has already started', 'InvalidStateError');
      this._lauf = true; this._stopp = false; this._n += 1; this._ergebnisse = []; this._teil = null;
      const n = this._n;
      st.starts += 1; st.aktiv += 1;
      setTimeout(() => { if (this._laeuft(n)) { this._feuer('start'); this._schritt(n); } }, st.opt.startMs);
    }
    _schritt(n) {
      if (!this._laeuft(n)) return;
      const x = st.warteschlange.shift();
      if (x === undefined) { st.wecker.push(() => this._schritt(n)); return; }
      if (x && typeof x === 'object' && x.pause !== undefined) {
        setTimeout(() => { if (!this._laeuft(n)) return; if (x.pause >= st.opt.endePauseMs) this._ende(); else this._schritt(n); }, x.pause);
        return;
      }
      if (x && typeof x === 'object' && x.fehler) { this._feuer('error', { error: x.fehler, message: '' }); this._ende(); return; }
      const woerter = String(x).split(/\s+/).filter(Boolean);
      const t = { woerter, i: 0, index: this._ergebnisse.length };
      this._teil = t;
      const tick = () => {
        if (!this._laeuft(n)) return;
        t.i += 1;
        if (t.i < woerter.length) { this._melden(t.index, woerter.slice(0, t.i).join(' '), false); setTimeout(tick, st.opt.wortMs); return; }
        this._teil = null;
        this._melden(t.index, woerter.join(' '), true);
        if (!this.continuous) setTimeout(() => { if (this._n === n) this._ende(); }, 30);
        else setTimeout(() => this._schritt(n), st.opt.wortMs);
      };
      setTimeout(tick, st.opt.wortMs);
    }
    _melden(index, text, final) {
      const alt = [{ transcript: (index > 0 ? ' ' : '') + text, confidence: 0.9 }];
      alt.isFinal = final; alt.item = (i) => alt[i];
      this._ergebnisse[index] = alt;
      const results = this._ergebnisse.slice(); results.item = (i) => results[i];
      if (final) st.gehoert.push(text);
      this._feuer('result', { resultIndex: index, results });
    }
    stop() {
      if (!this._lauf || this._stopp) return;
      st.stops += 1; this._stopp = true;
      const t = this._teil;
      const n = this._n;
      // Bis dahin Gehörtes wird nach dem Stopp noch endgültig gemeldet, dann onend
      setTimeout(() => {
        if (this._n !== n) return;
        if (t && t.i > 0) this._melden(t.index, t.woerter.slice(0, t.i).join(' '), true);
        this._teil = null;
        this._ende();
      }, st.opt.stopMs);
    }
    abort() {
      if (!this._lauf) return;
      st.aborts += 1; this._stopp = true; this._teil = null;
      const n = this._n;
      setTimeout(() => { if (this._n !== n) return; this._feuer('error', { error: 'aborted', message: '' }); this._ende(); }, 0);
    }
    _ende() {
      if (!this._lauf) return;
      this._lauf = false; this._n += 1; st.aktiv -= 1;
      this._feuer('end');
    }
  }
  window.SpeechRecognition = FakeSR;
  window.webkitSpeechRecognition = FakeSR;

  // Sprachausgabe: merkt sich die Sätze, „spricht“ kurz
  const tts = window.__fakeTTS = { gesprochen: [] };
  const synth = {
    speaking: false, pending: false, paused: false, onvoiceschanged: null,
    getVoices: () => [{ name: 'Test Deutsch', lang: 'de-DE', localService: true, default: true, voiceURI: 'test-de' }],
    speak(u) {
      tts.gesprochen.push(u.text);
      synth.speaking = true;
      const feuer = (typ) => { try { if (typeof u.dispatchEvent === 'function') u.dispatchEvent(new Event(typ)); else if (u[`on${typ}`]) u[`on${typ}`]({}); } catch { /* egal */ } };
      setTimeout(() => feuer('start'), 0);
      setTimeout(() => { synth.speaking = false; feuer('end'); }, Math.min(1200, 20 + String(u.text).length * 4));
    },
    cancel() { synth.speaking = false; },
    pause() {}, resume() {}, addEventListener() {}, removeEventListener() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });

  // Kamera (Leinwand) und Mikrofon (Sinuston) – jede ausgegebene Spur steht in __fakeMedien.spuren
  const M = window.__fakeMedien = { spuren: [], anfragen: [], fehler: null };
  const kamera = () => {
    const c = document.createElement('canvas');
    c.width = 320; c.height = 240;
    const g = c.getContext('2d');
    let i = 0;
    const malen = () => { i += 1; g.fillStyle = i % 2 ? '#2a6' : '#3b7'; g.fillRect(0, 0, 320, 240); g.fillStyle = '#fff'; g.fillText(`Testkamera ${i}`, 10, 20); };
    malen();
    const uhr = setInterval(malen, 100);
    const spur = c.captureStream(10).getVideoTracks()[0];
    const aus = spur.stop.bind(spur);
    spur.stop = () => { clearInterval(uhr); aus(); };
    spur.getCapabilities = () => ({ torch: true });
    spur.applyConstraints = async () => {};
    return spur;
  };
  const mikrofon = () => {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const lautstaerke = ctx.createGain();
    lautstaerke.gain.value = 0.5;
    const ziel = ctx.createMediaStreamDestination();
    o.connect(lautstaerke).connect(ziel);
    o.start();
    const spur = ziel.stream.getAudioTracks()[0];
    const aus = spur.stop.bind(spur);
    spur.stop = () => { aus(); try { o.stop(); ctx.close(); } catch { /* schon zu */ } };
    return spur;
  };
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
  navigator.mediaDevices.getUserMedia = async (c = {}) => {
    M.anfragen.push(JSON.parse(JSON.stringify(c)));
    if (M.fehler) throw new DOMException('Testfehler', M.fehler);
    const s = new MediaStream();
    if (c.video) s.addTrack(kamera());
    if (c.audio) s.addTrack(mikrofon());
    for (const t of s.getTracks()) M.spuren.push(t);
    return s;
  };
  navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'test', label: 'Testkamera' }, { kind: 'audioinput', deviceId: 'test', label: 'Testmikrofon' }];

  // Aufnahme für den Server-Weg (Whisper): liefert kleine Blobs
  class FakeMR {
    constructor(stream) { this.stream = stream; this.mimeType = 'audio/webm;codecs=opus'; this.state = 'inactive'; this.ondataavailable = null; this.onstop = null; M.aufnahmen = (M.aufnahmen || 0) + 1; }
    static isTypeSupported() { return true; }
    start(scheibe) { this.state = 'recording'; if (scheibe) this._uhr = setInterval(() => this._daten(), scheibe); }
    _daten() { if (this.ondataavailable) this.ondataavailable({ data: new Blob([new Uint8Array(512)], { type: this.mimeType }) }); }
    requestData() { this._daten(); }
    stop() {
      if (this.state === 'inactive') return;
      this.state = 'inactive'; clearInterval(this._uhr);
      setTimeout(() => { this._daten(); if (this.onstop) this.onstop({}); }, 20);
    }
    pause() {} resume() {} addEventListener() {} removeEventListener() {}
  }
  window.MediaRecorder = FakeMR;

  // BarcodeDetector: meldet __fakeQr.wert, sobald gesetzt (frühestens nachMs nach dem Erstellen)
  const Q = window.__fakeQr = Object.assign({ wert: null, nachMs: 300, aufrufe: 0, formate: ['qr_code'] }, cfg.qr || {});
  window.BarcodeDetector = class {
    constructor(o) { this.o = o; this.beginn = Date.now(); }
    static async getSupportedFormats() { return Q.formate; }
    async detect() {
      Q.aufrufe += 1;
      if (Q.wert === null || Date.now() - this.beginn < Q.nachMs) return [];
      return [{ rawValue: Q.wert, format: 'qr_code', boundingBox: { x: 0, y: 0, width: 10, height: 10 }, cornerPoints: [] }];
    }
  };

  // Bildschirm anlassen (Standrundgang)
  const W = window.__fakeWakeLock = { anfragen: 0, aktiv: 0 };
  Object.defineProperty(navigator, 'wakeLock', {
    configurable: true,
    value: {
      request: async (typ = 'screen') => {
        W.anfragen += 1; W.aktiv += 1;
        let frei = false;
        const s = new EventTarget();
        s.type = typ; s.onrelease = null;
        Object.defineProperty(s, 'released', { get: () => frei });
        s.release = async () => { if (frei) return; frei = true; W.aktiv -= 1; const ev = new Event('release'); s.dispatchEvent(ev); if (s.onrelease) s.onrelease(ev); };
        return s;
      },
    },
  });
}

// ---------------------------------------------------------------------------
// Pi-Schnittstelle: Antworten und Verzögerungen sind je Sitzung einstellbar (sitzung.api)
// ---------------------------------------------------------------------------
function apiStandard() {
  return {
    status: { ok: true, name: 'Testserver', version: 'test', angemeldet: true, datensaetze: 0, seq: 0, kennung: 'test', sprache: false, ki: { verfuegbar: false, modell: null } },
    statusMs: 0,
    // null: wie ein leerer Pi (nimmt alles an, schickt nichts)
    sync: null,
    syncMs: 0,
    // Funktion (anfrage) → Antwort, oder feste Antwort. { __status: 503, ... } setzt den Status, 'abbrechen' trennt die Verbindung
    deuten: { ok: true, modell: 'Test-KI', dauerMs: 10, eintraege: [], unklar: [] },
    deutenMs: 0,
    sprache: { ok: true, text: '' },
    spracheMs: 0,
    // Wiederverbinden (1.12.0): GET/POST /api/kopplung, POST /api/passwort
    kopplung: { __status: 403, ok: false, fehler: 'unbekannt' },
    passwort: { ok: true, passwort: true },
  };
}

// KI-Eintrag mit Volksnummer statt id (die ids kennt nur die App)
function kiEintrag(anfrage, nummern, typ, felder, beleg = '') {
  const ids = [].concat(nummern).map((n) => {
    const v = anfrage.voelker.find((x) => x.nummer === String(n));
    if (!v) throw new Error(`Volk ${n} nicht in der KI-Anfrage`);
    return v.id;
  });
  return { volkIds: ids, typ, datum: null, felder, beleg };
}

class Sitzung {
  static async oeffnen(browser, basisUrl, opt = {}) {
    const s = new Sitzung(basisUrl, opt);
    await s._starten(browser);
    return s;
  }

  constructor(basisUrl, opt) {
    this.basisUrl = basisUrl;
    this.opt = { breite: 360, hoehe: 780, farbschema: 'light', fakes: true, serviceWorker: false, ...opt };
    this.api = { ...apiStandard(), ...(opt.api || {}) };
    this.anfragen = [];
    this.alleAnfragen = [];
    this.fehler = { konsole: [], seite: [], csp: [] };
    this.syncSeq = 0;
  }

  async _starten(browser) {
    const o = this.opt;
    this.context = await browser.newContext({
      userAgent: o.androidApp ? `${UA} HiveWhisperApp/1.0.0` : UA,
      viewport: { width: o.breite, height: o.hoehe },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      colorScheme: o.farbschema,
      locale: 'de-DE',
      timezoneId: 'Europe/Berlin',
      serviceWorkers: o.serviceWorker ? 'allow' : 'block',
    });
    await this.context.exposeBinding('__testMelden', (_q, json) => { this.fehler.csp.push(JSON.parse(json)); });
    await this.context.addInitScript({ content: `(${fakesImBrowser.toString()})(${JSON.stringify({ fakes: o.fakes, sprache: o.sprache, qr: o.qr })});` });
    // androidApp: die Seite läuft in der Android-App – Brücke window.HiveWhisperApp wie AppBruecke.java, Aufrufe in window.__android
    if (o.androidApp) {
      await this.context.addInitScript({ content: `window.__android = { gespeichert: [], farben: [], erinnerungen: [], erlaubt: false, probe: 0, sprachStarts: [], geteilt: 0, auto: [], ablage: {}, abgaben: [], quittiert: [], jetzt: 0 };
        window.HiveWhisperApp = {
          version() { return '1.0.0'; },
          speichern(name, art, base64) { window.__android.gespeichert.push({ name, art, base64 }); return 'Download/HiveWhisper/' + name; },
          farbe(f) { window.__android.farben.push(f); },
          neuLaden() {},
          erinnerungen(j) { window.__android.erinnerungen.push(JSON.parse(j)); return true; },
          benachrichtigungErlaubt() { return window.__android.erlaubt; },
          benachrichtigungAnfragen() { setTimeout(() => { window.__android.erlaubt = true; window.dispatchEvent(new CustomEvent('hivewhisper-benachrichtigung', { detail: true })); }, 20); },
          spracheVerfuegbar() { return window.__android.sprache !== false; },
          spracheOhneNetz() { return true; },
          spracheStarten(id) { window.__android.sprachStarts.push(id); const satz = window.__android.naechsterSatz || 'Volk 3 wiegt 30 Kilo';
            const melden = (d) => window.dispatchEvent(new CustomEvent('hivewhisper-sprache', { detail: { id, ...d } }));
            setTimeout(() => melden({ art: 'zwischen', text: satz.split(' ').slice(0, 2).join(' ') }), 30);
            setTimeout(() => { melden({ art: 'ergebnis', alternativen: [satz] }); melden({ art: 'ende' }); }, 80); },
          spracheStoppen() {},
          spracheAbbrechen() {},
          teilen() { window.__android.geteilt += 1; return true; },
          sicherungAutomatisch(b64) { window.__android.auto.push(b64.length); return 'Download/HiveWhisper/HiveWhisper-Sicherung-automatisch.json'; },
          erinnerungJetzt() { window.__android.probe += 1; const l = window.__android.erinnerungen.at(-1); return l ? l.aufgaben.length : 0; },
          // Sprachnachrichten bei geschlossener App (App 1.7.0): Ablage wie Sprachablage.java; der Test spielt den Job
          sprachAbgeben(id, b64, mime, url, token) { window.__android.abgaben.push({ id, mime, laenge: b64.length, url, token: Boolean(token) });
            window.__android.ablage[id] = window.__android.ablage[id] || { id, zustand: 'wartet', text: '', fehler: '' }; return true; },
          sprachStand() { return JSON.stringify(Object.values(window.__android.ablage)); },
          sprachQuittieren(j) { for (const id of JSON.parse(j)) { delete window.__android.ablage[id]; window.__android.quittiert.push(id); } },
          sprachJetzt() { window.__android.jetzt += 1; },
        };` });
    }
    await this.context.route(/\/api\//, (route) => this._api(route));
    // imkerServer: die Seite kommt „vom Imker-Server“ (Kopfzeile X-Imker-Server wie bei pi-server/server.py)
    if (o.imkerServer) {
      await this.context.route((u) => u.href === this.basisUrl, async (route) => {
        const r = await route.fetch();
        await route.fulfill({ response: r, headers: { ...r.headers(), 'x-imker-server': '1' } });
      });
    }
    this.page = await this.context.newPage();
    this.page.setDefaultTimeout(8000);
    this.page.on('console', (m) => { if (m.type() === 'error') this.fehler.konsole.push(`${m.text()}${m.location() && m.location().url ? ` (${m.location().url.replace(this.basisUrl, '')}:${m.location().lineNumber})` : ''}`); });
    this.page.on('pageerror', (e) => this.fehler.seite.push(String(e && e.message ? e.message : e)));
    this.page.on('request', (r) => this.alleAnfragen.push(r.url()));
    this.page.on('requestfailed', (r) => {
      const a = this.anfragen.find((x) => x.anfrage === r);
      if (a) a.abgebrochen = (r.failure() && r.failure().errorText) || 'abgebrochen';
    });
  }

  async _api(route) {
    const req = route.request();
    const pfad = new URL(req.url()).pathname.replace(/^.*\/api\//, '/api/');
    const a = { pfad, methode: req.method(), zeit: Date.now(), auth: req.headers().authorization || null, abgebrochen: null };
    Object.defineProperty(a, 'anfrage', { value: req });
    try { a.daten = JSON.parse(req.postData() || 'null'); } catch { a.daten = null; }
    this.anfragen.push(a);
    // Fotos (Server ab 1.28.0): merkt sich die Bilder wie server.py
    if (pfad.startsWith('/api/foto/') && !this.api.ohneFotos) {
      this.fotosAmServer = this.fotosAmServer || new Map();
      if (a.methode === 'POST') this.fotosAmServer.set(pfad, req.postDataBuffer());
      const inhalt = this.fotosAmServer.get(pfad);
      if (a.methode === 'POST') await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: '{"ok":true}' }).catch(() => {});
      else if (inhalt) await route.fulfill({ status: 200, contentType: 'image/jpeg', body: inhalt }).catch(() => {});
      else await route.fulfill({ status: 404, contentType: 'application/json; charset=utf-8', body: '{"ok":false}' }).catch(() => {});
      return;
    }
    let antwort;
    let ms = 0;
    const wert = (x) => (typeof x === 'function' ? x(a.daten, a) : x);
    if (pfad === '/api/status') { antwort = wert(this.api.status); ms = this.api.statusMs; }
    else if (pfad === '/api/sync') {
      ms = this.api.syncMs;
      if (this.api.sync) antwort = wert(this.api.sync);
      else {
        const n = (a.daten && Array.isArray(a.daten.aenderungen) ? a.daten.aenderungen.length : 0);
        this.syncSeq += n;
        antwort = { ok: true, seq: this.syncSeq, uebernommen: n, aenderungen: [], kennung: 'test' };
      }
    } else if (pfad === '/api/deuten') { antwort = wert(this.api.deuten); ms = this.api.deutenMs; }
    else if (pfad === '/api/sprache') { antwort = wert(this.api.sprache); ms = this.api.spracheMs; }
    // Sprachaufträge (Server ab 1.24.0): nur mit api.auftrag, sonst 404 wie ein alter Server
    else if (pfad.startsWith('/api/sprache/auftrag/') && this.api.auftrag) {
      if (pfad.endsWith('/fertig')) antwort = { ok: true };
      else if (a.methode === 'POST') antwort = { __status: 202, ok: true, zustand: 'wartet', text: '', fehler: '' };
      else {
        this.auftragAbfragen = (this.auftragAbfragen || 0) + 1;
        const fertig = this.auftragAbfragen >= (this.api.auftragNach || 1);
        antwort = fertig ? { ok: true, zustand: 'fertig', text: wert(this.api.sprache).text || '', fehler: '' } : { ok: true, zustand: 'laeuft', text: '', fehler: '' };
      }
    }
    else if (pfad === '/api/kopplung') antwort = wert(this.api.kopplung);
    else if (pfad === '/api/passwort') antwort = wert(this.api.passwort);
    else antwort = { __status: 404, ok: false, fehler: 'unbekannt' };
    if (ms) await warte(ms);
    if (a.abgebrochen) return;
    if (antwort === 'abbrechen') { await route.abort('connectionfailed').catch(() => {}); return; }
    const { __status: status = 200, ...body } = antwort || {};
    await route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(body) }).catch(() => {});
  }

  anfragenAn(pfad) {
    return this.anfragen.filter((a) => a.pfad === pfad);
  }

  // Lädt die App; beispieldaten: über „Beispieldaten ansehen“ wie ein Nutzer; sync: Server-Adresse (dieser Server) + Platzhalter-Schlüssel
  async appLaden({ beispieldaten = true, sync = false, route = null } = {}) {
    const p = this.page;
    await p.goto(this.basisUrl);
    await this.bereit();
    if (beispieldaten) {
      await p.getByRole('button', { name: 'Beispieldaten ansehen' }).click();
      await p.getByText('Du siehst Beispieldaten').first().waitFor();
    }
    if (sync) {
      await p.evaluate(async ({ url, token }) => {
        const m = await import(new URL('js/sync.js', document.baseURI).href);
        await m.syncEinstellungenSpeichern({ url, token });
      }, { url: this.basisUrl.replace(/\/$/, ''), token: TOKEN });
      await p.reload();
      await this.bereit();
      // Start fragt den Server nach Whisper und KI
      await this.bis(() => this.anfragenAn('/api/status').length > 0, 4000);
      await this.ruhe(150);
    }
    if (route) await this.gehe(route);
  }

  async bereit() {
    await this.page.waitForFunction(() => document.querySelector('#inhalt') && [...document.querySelector('#inhalt').children].some((el) => el.tagName !== 'NOSCRIPT'));
  }

  async gehe(route) {
    await this.page.evaluate((r) => { location.hash = `#${r}`; }, route);
    await this.ruhe();
  }

  // Zwei Bilder abwarten (Zeichnen nach hashchange, Toasts)
  async ruhe(ms = 0) {
    await this.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    if (ms) await warte(ms);
  }

  // Wartet, bis fn() (Node-Seite, darf async sein) etwas Wahres liefert; gibt den letzten Wert zurück
  async bis(fn, ms = 5000, schritt = 50) {
    const ende = Date.now() + ms;
    let w;
    for (;;) {
      w = await fn();
      if (w || Date.now() > ende) return w;
      await warte(schritt);
    }
  }

  async sichtbar(selektor, ms = 5000) {
    try { await this.page.locator(selektor).first().waitFor({ state: 'visible', timeout: ms }); return true; } catch { return false; }
  }

  async text(selektor) {
    const l = this.page.locator(selektor);
    return (await l.count()) ? (await l.allInnerTexts()).join('\n') : '';
  }

  // Wartet auf einen sichtbaren Toast, dessen Text zum Muster passt; liefert den Text ('' nach Ablauf)
  async toast(muster, ms = 5000) {
    const t = await this.bis(async () => {
      const el = this.page.locator('#toast');
      if (await el.isHidden()) return '';
      const text = await el.innerText();
      return muster.test(text) ? text : '';
    }, ms);
    return t || (await this.text('#toast .toast-text'));
  }

  hash() {
    return this.page.evaluate(() => location.hash);
  }

  // Datensätze einer Sammlung direkt aus IndexedDB (ohne gelöschte, außer mitGeloeschten)
  async idb(sammlung, { mitGeloeschten = false } = {}) {
    const liste = await this.page.evaluate((name) => new Promise((resolve, reject) => {
      const req = indexedDB.open('imker-app');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(name)) { db.close(); resolve([]); return; }
        const g = db.transaction(name).objectStore(name).getAll();
        g.onsuccess = () => { db.close(); resolve(g.result); };
        g.onerror = () => { db.close(); reject(g.error); };
      };
    }), sammlung);
    return mitGeloeschten ? liste : liste.filter((r) => !r.geloescht);
  }

  async volk(nummer) {
    return (await this.idb('voelker')).find((v) => String(v.nummer) === String(nummer)) || null;
  }

  // Sätze, Pausen ({ pause: ms }) oder Fehler ({ fehler }) für die nachgestellte Spracherkennung
  sprich(...teile) {
    return this.page.evaluate((t) => window.__fakeSR.sprich(...t), teile);
  }

  srStand() {
    return this.page.evaluate(() => { const s = window.__fakeSR; return { starts: s.starts, stops: s.stops, aborts: s.aborts, aktiv: s.aktiv, rest: s.warteschlange.length, gehoert: s.gehoert.slice() }; });
  }

  qrWert(wert) {
    return this.page.evaluate((w) => { window.__fakeQr.wert = w; }, wert);
  }

  medienSpuren() {
    return this.page.evaluate(() => window.__fakeMedien.spuren.map((t) => ({ art: t.kind, zustand: t.readyState })));
  }

  async foto(name) {
    const datei = path.join(ausgabeOrdner(), `${name.replace(/[^\w.-]+/g, '_')}.png`);
    await this.page.screenshot({ path: datei, fullPage: true }).catch(() => {});
    return datei;
  }

  fehlerPruefen(p, erlaubt = []) {
    const frei = (t) => !erlaubt.some((re) => re.test(t));
    const k = this.fehler.konsole.filter(frei);
    const s = this.fehler.seite.filter(frei);
    p.ok(!k.length, 'keine Konsolenfehler', k.slice(0, 3).join(' | '));
    p.ok(!s.length, 'keine Seitenfehler', s.slice(0, 3).join(' | '));
    p.ok(!this.fehler.csp.length, 'keine CSP-Verstöße', this.fehler.csp.slice(0, 3).map((v) => `${v.richtlinie} ${v.blockiert}`).join(' | '));
  }

  async schliessen() {
    await this.context.close().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Prüfungen und Bericht
// ---------------------------------------------------------------------------
class Pruefung {
  constructor(name, { browser, url }) {
    this.name = name;
    this.browser = browser;
    this.url = url;
    this.ergebnisse = [];
    this.warnungen = [];
    this.fallName = '';
  }

  ok(bedingung, text, detail = '') {
    const ok = Boolean(bedingung);
    this.ergebnisse.push({ ok, text: `${this.fallName ? `${this.fallName}: ` : ''}${text}`, detail });
    console.log(`  ${ok ? 'ok    ' : 'FEHLER'} ${text}${!ok && detail ? ` – ${detail}` : ''}`);
    return ok;
  }

  gleich(ist, soll, text) {
    return this.ok(util.isDeepStrictEqual(ist, soll), text, `ist ${JSON.stringify(ist)}, erwartet ${JSON.stringify(soll)}`);
  }

  passt(text, muster, beschreibung) {
    return this.ok(muster.test(String(text)), beschreibung, `„${String(text).slice(0, 200)}“ passt nicht zu ${muster}`);
  }

  warnung(text) {
    this.warnungen.push(`${this.fallName ? `${this.fallName}: ` : ''}${text}`);
    console.log(`  WARNUNG ${text}`);
  }

  // Ein Testfall in eigener Browser-Sitzung; danach Konsole, Seitenfehler und CSP prüfen
  async fall(titel, optionen, fn) {
    if (typeof optionen === 'function') { fn = optionen; optionen = {}; }
    this.fallName = titel;
    console.log(`\n[${this.name}] ${titel}`);
    let s = null;
    try {
      s = await Sitzung.oeffnen(this.browser, this.url, optionen);
      await fn(s);
      s.fehlerPruefen(this, optionen.erlaubt);
    } catch (e) {
      this.ok(false, 'Ablauf', String(e && e.stack ? e.stack : e).split('\n').slice(0, 3).join(' '));
      if (s) console.log(`         Bildschirmfoto: ${await s.foto(`fehler-${this.name}-${titel}`)}`);
    } finally {
      if (s) await s.schliessen();
      this.fallName = '';
    }
  }

  get fehlgeschlagen() {
    return this.ergebnisse.filter((e) => !e.ok);
  }
}

function zusammenfassung(pruefungen) {
  console.log('\n==== Zusammenfassung ====');
  let ok = 0; let fehler = 0; let warn = 0;
  for (const p of pruefungen) {
    const f = p.fehlgeschlagen.length;
    ok += p.ergebnisse.length - f; fehler += f; warn += p.warnungen.length;
    console.log(`${f ? 'FEHLER' : 'ok    '} ${p.name}: ${p.ergebnisse.length - f} ok, ${f} FEHLER${p.warnungen.length ? `, ${p.warnungen.length} Warnungen` : ''}`);
    for (const e of p.fehlgeschlagen) console.log(`         ✗ ${e.text}${e.detail ? ` – ${e.detail}` : ''}`);
  }
  console.log(`Gesamt: ${ok} ok, ${fehler} FEHLER, ${warn} Warnungen → ${fehler ? 'FEHLGESCHLAGEN' : 'alles ok'}`);
  return fehler === 0;
}

// Für jedes Testskript: allein starten (eigener Server und Browser) oder aus alle.cjs heraus
async function alleinLaufen(name, lauf) {
  const server = await serverStarten();
  let browser = null;
  const p = new Pruefung(name, { browser: null, url: server.url });
  try {
    browser = await browserStarten();
    p.browser = browser;
    await lauf(p);
  } catch (e) {
    p.ok(false, 'Abbruch', String(e && e.message ? e.message : e));
  } finally {
    if (browser) await browser.close().catch(() => {});
    await server.stoppen();
  }
  process.exitCode = zusammenfassung([p]) ? 0 : 1;
}

module.exports = { UA, TOKEN, warte, browserStarten, serverStarten, swVersion, kiEintrag, Sitzung, Pruefung, zusammenfassung, alleinLaufen, ausgabeOrdner, APP };
