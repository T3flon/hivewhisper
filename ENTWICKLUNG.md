# Entwicklung

## Aufbau

| Pfad | Inhalt |
|---|---|
| `imker-app/` | Web-App ohne Build-Schritt (HTML, CSS, ES-Module). Dateiübersicht in `imker-app/README.md` |
| `pi-server/` | `server.py` (nur Python-Standardbibliothek, SQLite), Installation, Dienste |
| `android-app/` | Android-Hülle um die Web-App (Java, ohne fremde Bibliotheken) |
| `custom_components/hivewhisper/` | Home-Assistant-Integration, liest nur `GET /api/uebersicht` |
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
- Texte in der App auf Deutsch, per Du.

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
