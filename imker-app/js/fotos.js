// Fotos an Einträgen (seit 1.28.0).
//
// Der Eintrag trägt nur die Kennungen (Feld fotos) und gleicht sich ab wie immer. Die Bilder liegen in einer eigenen
// Datenbank auf dem Gerät und einzeln auf dem Server (/api/foto/<id>) – so bleiben Abgleich und Start schnell, und eine
// ältere App-Fassung kommt mit ihrer Datenbank weiter zurecht. Ein Foto ändert sich nie: anderes Bild = neue Kennung.
// Jedes Foto wird verkleinert und neu gespeichert, dabei fallen Aufnahmeort und Gerätedaten (EXIF) weg.

import { h, icon, knopf, toast, dialog, bestaetigen, dateiWaehlen } from './ui.js';
import { alle, neueId } from './db.js';
import { syncEinstellungen, syncAktiv, nachAbgleich } from './sync.js';
import { androidApp } from './android.js';
import { tr, trf } from './i18n.js';

export const FOTOS_MAX = 6; // je Eintrag
const KANTE = 1600; // längste Seite in Pixeln
const KANTE_KLEIN = 240;
const MAX_BYTES = 3 * 1024 * 1024; // Grenze des Servers
const VERWAIST_TAGE = 7;
const DB_NAME = 'imker-fotos';

// ---------------------------------------------------------------------------
// Ablage auf dem Gerät: { id, blob, klein (Data-URL), zeit, server }
// server: Adresse und Kennung des Servers, der das Foto schon hat
// ---------------------------------------------------------------------------

let verbindung = null;

function oeffnen() {
  if (!verbindung) {
    verbindung = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('fotos', { keyPath: 'id' });
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { verbindung = null; };
        db.onversionchange = () => { db.close(); verbindung = null; };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
    verbindung.catch(() => { verbindung = null; });
  }
  return verbindung;
}

async function ablage(modus, fn) {
  const db = await oeffnen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('fotos', modus);
    const req = fn(tx.objectStore('fotos'));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Speichern abgebrochen'));
  });
}

const lesen = (id) => ablage('readonly', (s) => s.get(id));
const ablegen = (foto) => ablage('readwrite', (s) => s.put(foto));
const entfernen = (id) => ablage('readwrite', (s) => s.delete(id));
// Alle Daten löschen: ohne trennen bleibt liegen, was der Server noch nicht hat (die Einträge kommen von dort zurück)
export async function fotosLeeren({ alles = true } = {}) {
  if (alles) { await ablage('readwrite', (s) => s.clear()); return; }
  for (const f of await angaben()) if (f.server) await entfernen(f.id);
}

// ---------------------------------------------------------------------------
// Bild verkleinern
// ---------------------------------------------------------------------------

// Größe mit der längsten Seite höchstens max, nie vergrößern
export function masse(breite, hoehe, max) {
  const f = Math.min(1, max / Math.max(breite, hoehe));
  return [Math.max(1, Math.round(breite * f)), Math.max(1, Math.round(hoehe * f))];
}

function zeichnen(bild, breite, hoehe, max) {
  const [b, x] = masse(breite, hoehe, max);
  const c = document.createElement('canvas');
  c.width = b;
  c.height = x;
  c.getContext('2d').drawImage(bild, 0, 0, b, x);
  return c;
}

const alsJpeg = (c, guete) => new Promise((resolve) => { c.toBlob(resolve, 'image/jpeg', guete); });

async function fotoAus(bild, breite, hoehe) {
  if (!breite || !hoehe) throw new Error('leeres Bild');
  const gross = zeichnen(bild, breite, hoehe, KANTE);
  let blob = await alsJpeg(gross, 0.8);
  if (blob && blob.size > MAX_BYTES) blob = await alsJpeg(gross, 0.5);
  if (!blob || blob.size > MAX_BYTES) throw new Error('Foto lässt sich nicht verkleinern');
  const foto = { id: neueId(), blob, klein: zeichnen(gross, gross.width, gross.height, KANTE_KLEIN).toDataURL('image/jpeg', 0.7), zeit: Date.now(), server: null };
  await ablegen(foto);
  return foto.id;
}

async function ausBlob(blob, fn) {
  const bild = await createImageBitmap(blob); // dreht nach EXIF, wie der Browser es anzeigt
  try { return await fn(bild, bild.width, bild.height); } finally { bild.close(); }
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

const serverKennung = (s) => `${s.url}|${s.kennung || ''}`;

async function anfrage(id, opts = {}) {
  const s = syncEinstellungen();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 60000);
  try {
    const res = await fetch(`${s.url}/api/foto/${encodeURIComponent(id)}`, {
      ...opts, headers: { Authorization: `Bearer ${s.token}`, ...(opts.headers || {}) }, signal: ctrl.signal, cache: 'no-store', redirect: 'error' });
    return { res, blob: res.ok && !opts.method ? await res.blob() : null };
  } finally { clearTimeout(t); }
}

// Foto vom Gerät, sonst vom Server (dann bleibt es auch auf dem Gerät); null: gibt es hier (noch) nicht
const geholt = new Map();
function fotoHolen(id) {
  if (geholt.has(id)) return geholt.get(id);
  const p = (async () => {
    const da = await lesen(id);
    if (da) return da;
    if (!syncAktiv()) return null;
    const { blob } = await anfrage(id);
    if (!blob || blob.type !== 'image/jpeg') return null;
    const klein = await ausBlob(blob, (b, w, x) => zeichnen(b, w, x, KANTE_KLEIN).toDataURL('image/jpeg', 0.7));
    const foto = { id, blob, klein, zeit: Date.now(), server: serverKennung(syncEinstellungen()) };
    await ablegen(foto);
    return foto;
  })().catch(() => null).finally(() => geholt.delete(id));
  geholt.set(id, p);
  return p;
}

const benutzte = () => new Set(alle('eintraege').flatMap((e) => (Array.isArray(e.fotos) ? e.fotos : [])));

// Welche Fotos gehen zum Server, welche braucht das Gerät nicht mehr? (rein rechnend, für die Tests)
export function fotoPlan(fotos, benutzt, server, jetzt = Date.now()) {
  return {
    hochladen: fotos.filter((f) => benutzt.has(f.id) && f.server !== server).map((f) => f.id),
    weg: fotos.filter((f) => !benutzt.has(f.id) && jetzt - f.zeit > VERWAIST_TAGE * 86400000).map((f) => f.id),
  };
}

// Nur die Angaben, nicht alle Bilder auf einmal in den Speicher
async function angaben() {
  const liste = [];
  const db = await oeffnen();
  await new Promise((resolve, reject) => {
    const req = db.transaction('fotos', 'readonly').objectStore('fotos').openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) { resolve(); return; }
      liste.push({ id: c.value.id, zeit: c.value.zeit, server: c.value.server });
      c.continue();
    };
    req.onerror = () => reject(req.error);
  });
  return liste;
}

let laeuft = null;
let wieder = null;
export function fotosAbgleichen() {
  if (laeuft) return laeuft;
  clearTimeout(wieder);
  laeuft = (async () => {
    const server = serverKennung(syncEinstellungen());
    const plan = fotoPlan(await angaben(), benutzte(), server);
    for (const id of plan.weg) await entfernen(id);
    for (const id of plan.hochladen) {
      const f = await lesen(id);
      if (!f) continue;
      const { res } = await anfrage(id, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: f.blob });
      // Älterer Server ohne Fotos: beim nächsten Abgleich wieder versuchen
      if (res.status === 404) return;
      if (!res.ok) throw new Error(`Foto nicht angenommen (${res.status})`);
      await ablegen({ ...f, server });
    }
  })().catch((err) => {
    console.warn('Fotos nicht abgeglichen', err);
    if (document.visibilityState !== 'hidden') wieder = setTimeout(fotosAbgleichen, 60000);
  }).finally(() => { laeuft = null; });
  return laeuft;
}

export function fotosStarten() {
  nachAbgleich(fotosAbgleichen);
}

// ---------------------------------------------------------------------------
// Anzeige
// ---------------------------------------------------------------------------

function vorschau(id, nummer) {
  const img = h('img', { alt: trf`Foto ${nummer}`, hidden: true });
  const el = h('span.foto-klein', icon('foto', 24), img);
  fotoHolen(id).then((f) => {
    if (!f) { el.title = tr('Foto noch nicht auf diesem Gerät'); return; }
    img.src = f.klein;
    img.hidden = false;
    el.dataset.da = 'true';
  });
  return el;
}

// Kleine Bilder unter einem Eintrag der Stockkarte; geladen wird erst, was in die Nähe des Bildschirms kommt
export function fotoReihe(ids) {
  const reihe = h('span.foto-reihe', { role: 'group', 'aria-label': ids.length === 1 ? '1 Foto' : trf`${ids.length} Fotos` });
  const fuellen = () => reihe.replaceChildren(...ids.map((id, i) => vorschau(id, i + 1)));
  if (!('IntersectionObserver' in window)) { fuellen(); return reihe; }
  const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); fuellen(); } }, { rootMargin: '300px' });
  io.observe(reihe);
  return reihe;
}

async function datenUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

// Bedienelement im Formular: verhält sich wie Chips (werte, setze)
export function fotoFeld(start = []) {
  const reihe = h('div.foto-reihe');
  const hinweis = h('p.feld-hinweis');
  const el = h('div.foto-feld');
  el.werte = new Set(start);
  const geaendert = () => { zeigen(); el.dispatchEvent(new Event('change', { bubbles: true })); };
  el.setze = (liste) => { el.werte = new Set((liste || []).slice(0, FOTOS_MAX)); zeigen(); };

  async function ansehen(id, nummer) {
    const f = await fotoHolen(id);
    const wahl = await dialog({
      titel: trf`Foto ${nummer}`,
      text: f ? undefined : 'Dieses Foto ist noch nicht auf dem Gerät. Es erscheint, sobald der Server erreichbar ist und das andere Gerät es hochgeladen hat.',
      inhalt: f ? h('img.foto-gross', { src: await datenUrl(f.blob), alt: trf`Foto ${nummer}` }) : undefined,
      knoepfe: [{ text: 'Foto entfernen', wert: 'weg', neben: true, gefahr: true, icon: 'muell' }, { text: 'Schließen', wert: null, primaer: true }],
    });
    if (wahl !== 'weg' || !(await bestaetigen('Foto entfernen?', 'Es verschwindet aus diesem Eintrag, sobald du speicherst.', { ja: 'Entfernen' }))) return;
    el.werte.delete(id);
    geaendert();
  }

  async function dazu(holen) {
    if (el.werte.size >= FOTOS_MAX) return;
    try {
      const id = await holen();
      if (!id) return;
      el.werte.add(id);
      geaendert();
    } catch (err) {
      console.warn('Foto nicht gespeichert', err);
      toast('Das Foto ließ sich nicht speichern. Bitte ein anderes Bild versuchen.');
    }
  }
  const ausDatei = (kamera) => dazu(async () => {
    const datei = await dateiWaehlen('image/*', kamera ? { capture: 'environment' } : {});
    return datei ? ausBlob(datei, fotoAus) : null;
  });
  // Die Android-App reicht „capture“ nicht an die Kamera weiter: dort die eigene Kamera-Ansicht
  const aufnehmen = knopf('Foto aufnehmen', () => (androidApp() ? dazu(kameraFoto) : ausDatei(true)), { icon: 'foto' });
  const waehlen = knopf('Bild wählen', () => ausDatei(false), { icon: 'plus' });

  function zeigen() {
    reihe.replaceChildren(...[...el.werte].map((id, i) => h('button.foto-knopf', { type: 'button', 'aria-label': trf`Foto ${i + 1} ansehen`, onclick: () => ansehen(id, i + 1) }, vorschau(id, i + 1))));
    reihe.hidden = !el.werte.size;
    const voll = el.werte.size >= FOTOS_MAX;
    aufnehmen.disabled = voll;
    waehlen.disabled = voll;
    hinweis.hidden = !voll;
    hinweis.textContent = tr(voll ? trf`Höchstens ${FOTOS_MAX} Fotos je Eintrag.` : '');
  }
  el.append(reihe, h('div.knopfreihe', aufnehmen, waehlen), hinweis);
  zeigen();
  return el;
}

// ---------------------------------------------------------------------------
// Kamera-Ansicht (Android-App); geht bei Abbrechen, Seitenwechsel und im Hintergrund sicher aus
// ---------------------------------------------------------------------------

function kameraFoto() {
  return new Promise((resolve, reject) => {
    const wurzel = document.getElementById('scan-wurzel');
    const hintergrund = [...document.querySelectorAll('main, header, nav, #leiste')].filter((x) => !x.inert);
    const vorher = document.activeElement;
    let strom = null;
    let zu = false;
    const video = h('video.scan-video', { muted: true, autoplay: true, playsInline: true, 'aria-hidden': 'true' });
    const hinweis = h('p.scan-hinweis', { role: 'status' }, 'Kamera startet …');
    const ausloeser = knopf('Aufnehmen', async () => {
      ausloeser.disabled = true;
      try { const id = await fotoAus(video, video.videoWidth, video.videoHeight); ende(); resolve(id); } catch (err) { ende(); reject(err); }
    }, { art: 'btn-primaer foto-ausloeser', icon: 'foto' });
    ausloeser.disabled = true;
    const abbrechen = knopf('Abbrechen', () => weg(), { art: 'scan-abbrechen', icon: 'x' });
    function ende() {
      if (zu) return;
      zu = true;
      if (strom) for (const t of strom.getTracks()) t.stop();
      video.srcObject = null;
      document.removeEventListener('keydown', taste, true);
      document.removeEventListener('visibilitychange', verborgen);
      window.removeEventListener('hashchange', weg);
      wurzel.hidden = true;
      wurzel.replaceChildren();
      for (const x of hintergrund) x.inert = false;
      if (vorher && vorher.isConnected) vorher.focus();
    }
    function weg() { ende(); resolve(null); }
    function taste(e) { if (e.key === 'Escape') { e.stopPropagation(); weg(); } }
    function verborgen() { if (document.visibilityState === 'hidden' && strom) weg(); }
    document.addEventListener('keydown', taste, true);
    document.addEventListener('visibilitychange', verborgen);
    window.addEventListener('hashchange', weg);
    wurzel.replaceChildren(h('div.scan', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Foto aufnehmen' }, video,
      h('div.scan-oben', h('span.scan-titel', icon('foto', 22), 'Foto aufnehmen'), hinweis), h('div.scan-unten', ausloeser, abbrechen)));
    wurzel.hidden = false;
    for (const x of hintergrund) x.inert = true;
    abbrechen.focus();
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
        if (zu) { for (const t of s.getTracks()) t.stop(); return; }
        strom = s;
        video.addEventListener('loadeddata', () => { hinweis.textContent = tr('Handy ruhig halten'); ausloeser.disabled = false; }, { once: true });
        video.srcObject = s;
        await video.play().catch(() => {});
      } catch (err) {
        console.warn('Kamera startet nicht', err);
        hinweis.textContent = tr('Die Kamera ließ sich nicht einschalten. In den Android-Einstellungen die Kamera für die App erlauben oder „Bild wählen“ nehmen.');
      }
    })();
  });
}
