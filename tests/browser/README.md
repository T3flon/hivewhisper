# Browser-Tests der Imker-App

Automatische Tests im echten Chromium (Playwright): Die App läuft wie auf dem Handy
(Android-Chrome, Samsung S24 = SM-S921B, 360 × 780 px), mit Beispieldaten, und die Geräte-APIs
(Spracherkennung, Sprachausgabe, Mikrofon, Kamera, QR-Erkennung, Wake Lock) sowie der eigene Server
(`/api/status`, `/api/sync`, `/api/sprache`, `/api/deuten`) sind nachgestellt. Geprüft werden die
kritischen Abläufe der aktuellen Version und die Darstellung aller Hauptansichten.

Ergänzt die Node-Tests in `tests/*.test.mjs` (Logik ohne Browser), ersetzt aber nicht den Test am Handy.

## Installation

Keine Abhängigkeit im Repo: Playwright wird nur auf dem Testrechner installiert.

**Mini-PC (Debian 13, Node 20 oder neuer)** – getestet mit Playwright 1.63.0:

```sh
sudo npm i -g playwright@1.63.0
sudo npx playwright install --with-deps chromium   # lädt Chromium samt Systembibliotheken
export NODE_PATH="$(npm root -g)"                  # damit require('playwright') das globale Paket findet
```

Ohne globale Installation geht es auch in einem eigenen Ordner außerhalb des Repos:
`mkdir ~/pw && cd ~/pw && npm i playwright@1.63.0 && npx playwright install chromium`,
dann `NODE_PATH=~/pw/node_modules`.

**System-Chromium statt Download:** `sudo apt install chromium` und
`export PLAYWRIGHT_CHROMIUM_PATH=/usr/bin/chromium` (dann genügt auch `playwright-core`).
Die Chromium-Version sollte nicht viel älter sein als die zu Playwright passende.

**Cloud-Container (Claude Code):** Playwright und Chromium sind vorinstalliert, nur
`NODE_PATH=/opt/node-tools/node_modules` setzen. Hier nie `playwright install` aufrufen.

## Aufruf

Aus dem Wurzelordner des Repos:

```sh
node tests/browser/alle.cjs              # alle Skripte, ein Server, ein Browser (gut 1 Minute)
node tests/browser/alle.cjs sprache ki   # nur diese
node tests/browser/qr.cjs                # ein Skript allein (startet eigenen Server)
node tests/browser/server.cjs 8080       # nur die App ausliefern, z. B. für Handarbeit im Browser
```

Jede Prüfung druckt eine Zeile `ok` oder `FEHLER`, am Ende eine Zusammenfassung mit allen Fehlern.
Exit-Code 0 = alles ok, 1 = mindestens ein Fehler, 2 = Playwright fehlt bzw. unbekannter Skriptname.
Bei einer Ausnahme in einem Testfall landet ein Bildschirmfoto `fehler-….png` im Ausgabeordner.

| Variable / Argument | Wirkung |
|---|---|
| `HEADLESS=0` | Browserfenster zeigen (braucht Bildschirm) |
| `BROWSERTEST_AUSGABE=dir` oder `--ausgabe=dir` | Ordner für Bildschirmfotos (Standard `tests/browser/ausgabe/`, nicht im Repo) |
| `ANSICHTEN_BREITEN=320,360,412` | Breiten für `ansichten.cjs` |
| `ANSICHTEN_STRENG=1` | Fingerziele unter 44 px als Fehler statt Warnung |
| `PLAYWRIGHT_CHROMIUM_PATH` | eigenes Chromium |
| `IMKER_APP_DIR` | anderer App-Ordner (Standard `imker-app/`) |

## Was die Skripte prüfen

| Skript | Abläufe |
|---|---|
| `sprache.cjs` | Lange Nachricht mit Pausen: Mitschrift live, Neustart der Erkennung, erst „fertig“ deutet → Karten je Volk → ein Speichern → Einträge in IndexedDB → ein Rückgängig entfernt alle. „Volk 1 2 3 und 4 mit Oxuvar geträufelt“ (ohne Kommas) → 4 Behandlungen, ohne Charge gespeichert, genau eine Aufgabe „Charge nachtragen“, Frage-Karte auf Heute. Faulbrut („Volk 3 fadenziehend, Königin gesehen“) → Speichern gesperrt, nur über das Formular. Behandlung ohne Präparat → nicht speicherbar. Doppeltipp auf Stopp verliert die Nachricht nicht. Schließen stoppt die Erkennung ohne Neustart. Whisper auf dem Server: Aufnahme → `/api/sprache` mit Schlüssel → Karte → Mikrofon aus. |
| `ki.cjs` | KI an (`/api/status` meldet `ki.verfuegbar`): gleiche Deutung → „KI bestätigt“, Eintrag mit `deutung: 'ki'`. Abweichung → Hinweis mit Umschalter „Regeln \| KI“, KI-Ansicht findet ein Volk, das die Regeln übersehen; Umschalten hin und zurück. KI-Notiz „Streichholzprobe positiv“ → Faulbrut-Warnung, nicht direkt speicherbar. KI beschäftigt (503), Zeitüberschreitung (504), nicht erreichbar → leise Zeile, Regeln gelten. Speichern vor der KI-Antwort bricht die Anfrage ab. |
| `qr.cjs` | Code über die Stockkarte erstellen, `#/qr/<ID>` (auch klein, ohne „BV-“) öffnet die Stockkarte, unbekannter Code bietet Zuordnung an. Scanner im Sprach-Blatt (Kamera + BarcodeDetector nachgestellt) → Blatt mit erkanntem Volk, Kamera aus. Fremde Adresse → nur als Text, keine Navigation, keine Anfrage. Abbrechen beendet alle Kameraspuren. Druckbogen zeichnet QR-Grafiken; ist `jsqr` installiert (`npm i -g jsqr`), wird der Code dekodiert, sonst übersprungen. |
| `ansichten.cjs` | Heute, Völker, Stockkarte, Durchsicht-Formular, Aufgaben, Bestandsbuch, Auswertung, Mehr, Einstellungen, QR-Druck und Sprach-Blatt bei 320/360/412 px, hell und dunkel: kein waagerechter Überlauf, Hintergrund passt zum Farbschema, Fingerziele ≥ 44 px (eine mit `::after` vergrößerte Trefferfläche zählt mit), Bildschirmfotos `ansicht-<name>-<breite>-<hell/dunkel>.png`. Dazu: „Mehr“ zeigt die Version aus `imker-app/sw.js` (`VERSION`), Service Worker legt den Cache `<VERSION>-app` an und die App startet ohne Netz. |

In jedem Testfall gilt zusätzlich: keine Konsolenfehler, keine Seitenfehler, keine CSP-Verstöße
(gemeldet über `securitypolicyviolation`).

## Aufbau

- `server.cjs` – statischer Server für `imker-app/` (nur Node), freier Port, sauberes Stoppen.
  `/api/…` liefert 404; die Tests beantworten diese Adressen per Route.
- `harness.cjs` – Chromium starten, `Sitzung` (eigener Browser-Kontext je Testfall, leere IndexedDB),
  Nachbildungen, Server-Routen und `Pruefung` (ok/FEHLER, Zusammenfassung).
- `alle.cjs` – führt die Skripte nacheinander aus.

Service Worker sind in den Testfällen gesperrt (sonst sähen die Routen nicht jede Anfrage), außer im
Offline-Fall von `ansichten.cjs`.

### Wichtige Helfer der Sitzung `s`

| Helfer | Zweck |
|---|---|
| `await s.appLaden({ beispieldaten, sync, route })` | App öffnen, „Beispieldaten ansehen“ tippen; `sync: true` trägt diesen Testserver als Server für den Abgleich ein (Platzhalter-Schlüssel `TOKEN`) und lädt neu |
| `s.api.status / .deuten / .sprache / .sync` (+ `…Ms`) | Antworten des Servers; Funktion `(anfrage) => antwort`, `{ __status: 503, … }` oder `'abbrechen'` |
| `kiEintrag(anfrage, nummer, typ, felder, beleg)` | KI-Eintrag mit Volksnummer statt id |
| `s.anfragenAn('/api/deuten')` | gesehene Anfragen (Daten, `auth`, `abgebrochen`) |
| `await s.sprich('Satz', { pause: 1500 }, 'fertig')` | Spracherkennung: Sätze (Wort für Wort als Zwischenergebnis), Pausen (ab 1 s endet die Sitzung wie in Chrome), `{ fehler: 'network' }` |
| `await s.srStand()` | Starts, Stopps, aktive Erkennungen, Gehörtes |
| `await s.qrWert(text)` | Was der BarcodeDetector „sieht“ |
| `await s.medienSpuren()` | Kamera-/Mikrofonspuren mit `live`/`ended` |
| `await s.idb('eintraege')` | Datensätze aus IndexedDB (ohne gelöschte) |
| `await s.toast(/muster/)`, `s.gehe('/route')`, `s.bis(fn)`, `s.text(sel)` | Warten und Lesen |

Optionen eines Testfalls: `breite`, `hoehe`, `farbschema` (`light`/`dark`), `fakes: false`,
`serviceWorker: true`, `sprache: { wortMs, stopMs, endePauseMs }`, `qr: { wert, nachMs }`,
`api: {…}`, `erlaubt: [/Konsolentext/]`.

### Einen Test hinzufügen

```js
// in einem der Skripte (oder neues Skript nach diesem Muster und in alle.cjs eintragen)
await p.fall('Volk 5 wiegen per Sprache', async (s) => {
  await s.appLaden();
  await s.page.locator('#mikro').click();
  await s.sprich('Volk 5 wiegt 21 Kilo', 'fertig');
  await s.page.locator('#sprach-wurzel .sprach-aktionen .btn-primaer').click();
  const v5 = await s.volk(5);
  p.ok((await s.idb('eintraege')).some((e) => e.volkId === v5.id && e.kg === 21), 'Gewicht gespeichert');
});
```

Selektoren möglichst über Rollen, Beschriftungen und die festen ids/Klassen der App
(`#mikro`, `#sprach-wurzel`, `.sprach-gruppe[aria-label]`, `#toast`, `#scan-wurzel`).
Gegenprobe nach einer Änderung an einem Test: eine Erwartung absichtlich falsch setzen –
die Zeile muss `FEHLER` zeigen und der Exit-Code 1 sein.

## Grenzen

- Echte Spracherkennung, Whisper, Kamera, QR-Lesen und die KI nur am Handy bzw. mit dem echten Server testen:
  Hier kommen Wortlaut, Zeitverhalten und Antworten aus den Nachbildungen. Die Erkennung verhält sich
  wie Chrome unter Android (Satz für Satz, Neustart nach jeder Pause), aber nicht mit dessen echten
  Zeiten und Eigenheiten (doppelte Ergebnisse, „no-speech“).
- Die KI-Antworten sind feste Testdaten; ob das Modell auf dem Server so antwortet, prüft `tests/test_ki.py`
  bzw. der Modellvergleich in `pi-server/README.md`.
- Beispieldaten hängen vom heutigen Datum ab (Herbst/Frühjahr) – Erwartungen nicht an Datumswerte binden.
- Bekannte Grenze der App (Stand 1.8.0): Endet die Erkennung nach dem Stopp schneller als der zweite
  Tipp eines Doppeltipps, startet der zweite Tipp eine neue Nachricht und die Karten der ersten
  verschwinden. Der Test deckt den üblichen Fall ab (Ende dauert länger als der Doppeltipp).
