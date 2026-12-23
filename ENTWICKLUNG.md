# Entwicklung

## Aufbau

| Pfad | Inhalt |
|---|---|
| `imker-app/` | Web-App ohne Build-Schritt (HTML, CSS, ES-Module). Dateiübersicht in `imker-app/README.md` |
| `pi-server/` | `server.py` (nur Python-Standardbibliothek, SQLite), Installation, Dienste |
| `android-app/` | Android-Hülle um die Web-App (Java, ohne fremde Bibliotheken) |
| `custom_components/hivewhisper/` | Home-Assistant-Integration, liest nur `GET /api/uebersicht` |
| `hivewhisper/`, `repository.yaml` | Home-Assistant-App: Abbild mit Server, Tailscale und Whisper (`start.py`), Statusseite, Anleitung |
| `home-assistant/` | Beispiel für eine Dashboard-Seite |
| `tests/` | Node-, Python- und Browser-Tests |
| `werkzeuge/` | Prüfstand für die KI-Deutung |

## Tests

```bash
node --test tests/*.test.mjs
python3 -m unittest discover -s tests -p 'test_*.py'
NODE_PATH="$(npm root -g)" node tests/browser/alle.cjs     # Playwright, siehe tests/browser/README.md
```

## Bei jeder Änderung

- Version in `imker-app/sw.js` (`imker-app-x.y.z`) **und** `imker-app/js/app.js` (`VERSION`) erhöhen, sonst bekommen
  installierte Apps die Änderung nicht. Neue Dateien in `DATEIEN` (`sw.js`) eintragen.
- Hinweise und Varroa-Ampel gibt es zweimal: in `imker-app/js/logik.js` und für Home Assistant in
  `pi-server/server.py`. Immer beide ändern; `tests/test_uebersicht.py` vergleicht sie.
- Die Listen bekannter Hörfehler in `server.py` (`HOERFEHLER`) und `sprachbefehle.js` (`hoerfehlerBerichtigen`) gleich halten.
- Texte in der App auf Deutsch, per Du, und die englische Fassung dazu (nächster Abschnitt).

## Neue Version veröffentlichen

1. Dieselbe Nummer in `imker-app/sw.js`, `imker-app/js/app.js`, `hivewhisper/config.yaml` und
   `custom_components/hivewhisper/manifest.json`, dazu ein Abschnitt in `hivewhisper/CHANGELOG.md`
   (`tests/test_ha_app.py` vergleicht sie).
2. Nach `main` übernehmen und gleich danach ein Release mit dem Tag `v<Nummer>` anlegen. Erst das Release baut das Abbild
   der App; bis es fertig ist (etwa 15 Minuten), schlägt eine Installation der neuen Nummer fehl.

## Englisch

- Der deutsche Text im Quelltext ist zugleich der Schlüssel. Die Übersetzung steht in `imker-app/js/en.js`, die Regeln
  dazu oben in `imker-app/js/i18n.js`. Ohne Übersetzung erscheint der deutsche Text.
- Fester Text: nur in `en.js` unter `TEXTE` eintragen, `h()` übersetzt beim Anzeigen. Text mit Werten: ``trf`Volk ${n}` ``
  schreiben und unter `VORLAGEN` als `Volk {0}` eintragen.
- Gespeichert wird immer der deutsche Wert (Aufgabentitel, Arzneimittel …). Nie gegen übersetzten Text vergleichen.
- `sprachbefehle.js` und `nachricht.js` verstehen nur Deutsch; ihre Beschriftungen übersetzt `MUSTER` in `en.js`.
- Englische Sprachbefehle: `englisch.js` ersetzt die Fachwörter durch die deutschen, lässt die Regeln darüber laufen und
  setzt Notizen und Titel wieder in den englischen Wortlaut. Neue Wörter dort mit `dazu(…)` eintragen, Beispiele in
  `tests/englisch.test.mjs`. Andere Dateien holen `parseBefehl` und `nachrichtDeuten` aus `englisch.js`.
- Server: Aufnahmen mit `;lang=en` im Content-Type und Texte mit `"sprache": "en"` gelten als englisch.

## Regeln, die nie brechen dürfen

- **Faulbrut-Verdacht ist anzeigepflichtig:** nie direkt aus dem Sprach-Fenster speichern, nur über das Formular.
  Gilt für Regeln und KI.
- **Behandlung:** Präparat ist Pflicht; eine fehlende Charge wird zur Aufgabe und steht im Bestandsbuch als „Charge fehlt“.
- **Nichts geht still verloren:** Unerkanntes wird sichtbar zur Notiz. Messwerte nie still auf mehrere Völker kopieren.
- **Mikrofon und Kamera** nur nach einem Tippen, beim Schließen oder Seitenwechsel aus.
- **Alles von außen prüfen:** Abgleich, Sicherung und KI-Antworten laufen durch `datensatzPruefen` bzw. die KI-Prüfung.
- **QR:** nur eigene Kennungen öffnen, fremde Adressen nie aufrufen.
- **Nie nur über Farbe unterscheiden:** immer Text, Symbol oder Form dazu. Tippflächen mindestens 48 px (Handschuhe).

## Sicherheit

- Keine Schlüssel, `.env`-Dateien, Datenbanken, Server- oder Tailnet-Namen ins Repository.
- Der Server lauscht nur auf `127.0.0.1`. Content-Security-Policy in `server.py`, `index.html` und `.htaccess` gemeinsam pflegen.
- Downloads in den Installationsskripten immer mit festem Stand und SHA-256.
