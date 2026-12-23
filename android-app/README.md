# HiveWhisper – Android-App

Eine echte Android-App für die Imker-App: eigenes Symbol, keine Browser-Leiste, und die Daten liegen
**in der App** statt im Browser. „Browserdaten löschen“ in Chrome kann ihnen nichts mehr anhaben.

## So ist die App aufgebaut

Die App ist eine **Hülle** um die Web-App aus `imker-app/`. Sie lädt die Web-App vom eigenen Server
(über Tailscale) und ergänzt, was nur Android kann. Alles Fachliche (Völker, Sprachbefehle, Abgleich, KI)
bleibt in der Web-App und wird **nicht** doppelt geschrieben. Am PC läuft die Web-App weiter im Browser.

```
Handy                                        Mini-PC
┌──────────────────────────────┐            ┌──────────────────────────┐
│ Android-App (dieser Ordner)  │  Tailscale │ pi-server/server.py      │
│  ┌────────────────────────┐  │ ─────────► │  liefert imker-app/ aus  │
│  │ Web-App (imker-app/)   │  │            │  Abgleich, Whisper, KI   │
│  └──────────┬─────────────┘  │            └──────────────────────────┘
│   window.HiveWhisperApp        │
│  (AppBruecke.java ⇄ android.js)
└──────────────────────────────┘
```

**Updates:** Neue Versionen der Web-App kommen wie bisher automatisch vom Server – dafür muss die
Android-App nicht neu installiert werden. Nur wenn sich etwas an der Hülle selbst ändert (dieser Ordner),
gibt es eine neue APK-Datei.

## Welche Datei macht was?

Alles Wichtige steht in `app/src/main/java/io/github/t3flon/hivewhisper/` – jede Datei hat oben eine Erklärung.

| Datei | Aufgabe |
|---|---|
| `MainActivity.java` | Start der App: baut das Fenster und verbindet die Bausteine; Zurück-Taste |
| `Webansicht.java` | Die WebView (Browserfenster ohne Leiste): Einstellungen, welche Adressen in der App bleiben, fremde Links im Browser |
| `Berechtigungen.java` | Mikrofon, Kamera, Standort – Android fragt erst, wenn die Web-App sie braucht |
| `Dateien.java` | Datei auswählen (Sicherung einspielen) und speichern (Download/HiveWhisper) |
| `AppBruecke.java` | Was die Web-App auf Android zusätzlich kann (`window.HiveWhisperApp`) |
| `Systemleisten.java` | Status- und Navigationsleiste in der Farbe der App, Abstand zur Tastatur |
| `Fehlerseite.java` | Hinweis „Server nicht erreichbar“, wenn die App noch nie geladen war |
| `Erinnerungen.java` | Tägliche Benachrichtigung an fällige Aufgaben: Liste merken, Wecker stellen, Benachrichtigung bauen |
| `HandySprache.java` | Spracherkennung des Handys für den Stand ohne Netz; die Web-App sieht sie wie die Erkennung von Chrome |
| `Netzstatus.java` | Meldet der WebView, ob das Handy online ist (`navigator.onLine`, Ereignisse online/offline) |
| `StartWidget.java` | Widget für den Startbildschirm (Aussehen: `res/layout/widget.xml`) |
| `ErinnerungWecker.java` | Wird vom Wecker geweckt (und nach Neustart des Handys), zeigt die Erinnerung und stellt den Wecker neu |
| `SprachHochladen.java` | Lädt Sprachnachrichten im Hintergrund zum Server hoch (JobScheduler), auch bei geschlossener App; Benachrichtigung „Sprachnachricht erkannt“ |
| `Sprachablage.java` | Merkt sich die Sprachnachrichten auf dem Handy (Aufnahme + Zustand), bis die Web-App das Ergebnis abholt |

Weitere Dateien:

| Datei | Aufgabe |
|---|---|
| `app/src/main/AndroidManifest.xml` | Steckbrief: Name, Symbol, Berechtigungen |
| `app/src/main/res/` | Texte, Farben, App-Symbol (Bienen-Bild aus `imker-app/icons/`) |
| `app/build.gradle` | Bauplan: Versionsnummer der App, Android-Versionen, Signatur |
| `build.gradle`, `settings.gradle`, `gradle.properties` | Einstellungen für das Bauwerkzeug Gradle |
| `bauen.sh` | Baut die APK-Datei mit einem Befehl |
| `../imker-app/js/android.js` | Gegenstück in der Web-App: erkennt die App und nutzt die Brücke |

Die Hülle braucht **keine fremden Bibliotheken** – nur das, was in Android eingebaut ist.

### In VS Code lesen

Den Ordner `android-app` öffnen. Für Farben und Sprünge zwischen den Dateien die Erweiterung
„Extension Pack for Java“ (Microsoft) installieren. Ohne Android Studio kennt VS Code die
Android-Klassen nicht vollständig – rote Unterstreichungen bei `android.…` sind dann kein Fehler im Code.
Ob alles stimmt, zeigt `bauen.sh`.

## Bauen

```sh
./android-app/bauen.sh          # fertige App  → ~/android/apk/hivewhisper-<version>.apk
./android-app/bauen.sh test     # Test-Version (Fehlersuche über chrome://inspect am PC)
```

- Die Adresse des Servers holt `bauen.sh` aus Tailscale und schreibt sie nach `local.properties` (nicht im Repo).
  Baust du auf einem anderen Rechner oder nutzt einen eigenen Port, gib sie an:
  `IMKER_URL=https://<server>.<tailnet>.ts.net/ ./android-app/bauen.sh`
- Beim ersten Bau entsteht der **Signaturschlüssel** in `~/android/schluessel/`. Ohne genau diesen Schlüssel
  lässt sich die App später nicht aktualisieren (nur deinstallieren und neu installieren – dann sind die
  Daten in der App weg, bis sie vom Server zurückkommen). **Er gehört in die Sicherung.**
- Gradle läuft mit niedriger Priorität und höchstens zwei Kernen. Der erste Bau lädt und
  übersetzt einige Minuten lang.
- Versionsnummer der Hülle: `versionCode` und `versionName` in `app/build.gradle` – bei jeder neuen APK
  erhöhen, sonst installiert Android das Update nicht.

## Auf das Handy bringen

1. Auf dem Handy muss Tailscale laufen (wie für die Web-App).
2. APK-Datei aufs Handy schicken, z. B. mit Taildrop: `tailscale file cp ~/android/apk/hivewhisper-1.0.0.apk <handy>:`
3. Auf dem Handy die Datei antippen → Android fragt einmal, ob Apps aus dieser Quelle installiert werden dürfen.
4. App öffnen. Sie verbindet sich über das Tailscale-Konto von selbst mit dem Server (wie nach gelöschten
   Browserdaten, siehe `pi-server/README.md`) und holt alle Völker.

Die bisherige Web-App in Chrome kann parallel bleiben oder deinstalliert werden.

## Einrichten (einmalig, ohne sudo)

Alles liegt in `~/android/` (rund 1,2 GB), nichts wird systemweit installiert:

| Ordner | Inhalt | Herkunft |
|---|---|---|
| `~/android/jdk` | Java 21 (Temurin) | api.adoptium.net, SHA-256 geprüft |
| `~/android/sdk` | Android-SDK: cmdline-tools, `platforms;android-36`, `build-tools;36.1.0`, `platform-tools` | dl.google.com, Prüfsumme geprüft, `sdkmanager` |
| `~/android/gradle` | Gradle 9.9.3 | services.gradle.org, SHA-256 geprüft |

## Gut zu wissen

- **Signaturschlüssel sichern:** `~/android/schluessel/` verschlüsselt an einem zweiten Ort ablegen. Ohne ihn lassen sich
  keine Updates über die installierte App spielen (Android verlangt dieselbe Signatur). Den Ordner nie veröffentlichen.
- **Deine APK nicht weitergeben:** Sie enthält die Adresse deines eigenen Servers. Andere bauen sich ihre selbst.
- **QR-Aufkleber mit der Kamera-App öffnen:** einmalig Einstellungen → Apps → HiveWhisper → „Standardmäßig öffnen“ → Link hinzufügen.
- **Widget:** auf dem Startbildschirm lange drücken → Widgets → HiveWhisper.

### Spracheingabe in der App

In einer WebView gibt es die Spracherkennung von Chrome nicht. Die Web-App nimmt **Whisper auf dem eigenen
Server**; ganze Nachrichten gehen dabei als Aufnahme in die Warteschlange (`imker-app/js/sprachwarte.js`) und
werden im Hintergrund erkannt – ohne Netz, sobald der Server wieder erreichbar ist. Die Spracherkennung des
Handys (`HandySprache.java`) springt nur ein, wenn kein Server mit Whisper eingerichtet ist oder in den
Einstellungen „Handy“ gewählt ist.

### Sprachnachrichten bei geschlossener App

Ab App 1.7.0 gibt die Web-App jede Aufnahme an Android ab. Android lädt sie mit dem JobScheduler hoch,
sobald das Handy Netz hat – auch wenn die App längst zu ist. Schnittstelle in `window.HiveWhisperApp`:

| Methode | Aufgabe |
|---|---|
| `sprachAbgeben(id, base64, mime, url, token)` → `boolean` | Aufnahme ablegen (`id` nur `[A-Za-z0-9-]{1,80}`, höchstens 8 MB) und Hochladen planen; gleiche `id` noch einmal → `true` ohne Neuanlage. `url`/`token` = Zugang zum eigenen Server (überschreibt den alten) |
| `sprachStand()` → JSON-Text | `[{id, zustand, text, fehler}]`; `zustand` ist `wartet`, `erkannt`, `leer` oder `fehler`. Bei `wartet` steht in `fehler` der letzte Grund (z. B. „Server nicht erreichbar“) oder nichts |
| `sprachQuittieren(idsJson)` | Ergebnisse übernommen: diese Nachrichten (`["id", …]`) löschen |
| `sprachJetzt()` | sofort versuchen statt die Wartezeit nach einem Fehlversuch abzuwarten |

Ist die App offen, meldet Android jede fertige Nachricht mit dem Ereignis `hivewhisper-sprachstand` am `window` –
dann `sprachStand()` neu abfragen. Abgelegt wird in `files/sprachnachrichten/` innerhalb der App
(`<id>.audio` + `<id>.json`).

**Auftrag statt langer Verbindung (ab App 1.7.1):** Im Hintergrund bricht Android den Job ab – Samsung schon
nach rund 25 Sekunden –, Whisper braucht aber oft länger. Mit einer einzigen langen Anfrage riss die Verbindung
jedes Mal ab, erkannt wurde erst bei offener App. Deshalb (nur an die eigene Server-Adresse):

1. `POST <url>/api/sprache/auftrag/<id>` (Body = Aufnahme) → 202 neu bzw. 200 schon da. Android merkt sich
   `hochgeladen` in der `<id>.json`; nach einer Unterbrechung wird nicht noch einmal hochgeladen.
2. `GET …/auftrag/<id>` alle 3 s (je Durchgang höchstens 8 Minuten), solange `wartet`/`laeuft` –
   die Web-App sieht dann `wartet` mit „Wird auf dem Server erkannt“. `fertig` → `erkannt` bzw. `leer`,
   `fehler` → `fehler` mit dem Grund vom Server; danach `POST …/auftrag/<id>/fertig` (Server räumt auf).
3. 404 beim Abfragen (Server kennt den Auftrag nicht mehr) → beim nächsten Durchgang neu hochladen.
   404 beim Abgeben (alter Server ohne Aufträge) → Rückfall auf `POST <url>/api/sprache` (Antwort `{"text": "…"}`).

400/413/415/422/501 → `fehler` (Neuversuch hilft nicht); 401/403, 5xx, kein Netz, Zeit um → bleibt `wartet`,
Android versucht es wieder (nach 30 s, dann immer länger).
