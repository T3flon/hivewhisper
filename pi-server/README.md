# Imker-App-Server (eigener Heimserver, z. B. Mini-PC oder Raspberry Pi 5)

Der Server ist die Netzwerkkomponente hinter der Imker-App:

- **Abgleich:** Handy, Tablet und PC haben denselben Datenstand. Am Bienenstand
  arbeitest du ohne Netz weiter, der Abgleich folgt automatisch.
- **Sicherung:** Die Datenbank wird jede Nacht um 03:15 gesichert, 30 Stände bleiben
  erhalten (SQLite + JSON).
- **Hosting:** Der Server liefert die App selbst aus, eine Installation auf dem Webspace ist
  nicht nötig.
- **Spracherkennung (optional):** Whisper läuft lokal auf dem Server. Keine Aufnahme
  verlässt dein Netz, und es geht auch in Browsern ohne eigene Spracherkennung.

Der Server braucht nur Python 3 und SQLite – beides ist auf Debian und Raspberry Pi OS schon dabei.
Er lauscht nur auf dem Rechner selbst (`127.0.0.1:8080`). Handy und PC erreichen ihn über
`tailscale serve`: HTTPS mit gültigem Zertifikat und nur für Geräte im eigenen Tailnet.

## 1. Installieren

Voraussetzung: ein Linux-Rechner mit Debian oder Raspberry Pi OS (64 Bit, Bookworm oder neuer),
Netzwerk und SSH – z. B. ein Mini-PC oder ein Raspberry Pi 5.

```bash
sudo apt install -y git
git clone https://github.com/T3flon/hivewhisper.git
cd hivewhisper
sudo ./pi-server/install.sh
```

Den **Zugangsschlüssel** zeigt das Skript nur bei der ersten Installation an. Später
findest du ihn mit:

```bash
sudo cat /etc/imker-app/token
```

Kurztest auf dem Server: `curl -s http://127.0.0.1:8080/api/status`. Aus dem Heimnetz ist der
Server absichtlich nicht erreichbar; Zugriff von Handy und PC gibt es erst über HTTPS
(Schritt 2).

## 2. HTTPS einrichten (wichtig)

Browser erlauben Offline-Modus, Mikrofon und „Zum Startbildschirm hinzufügen“ nur über
**https://**.

### A) Tailscale – empfohlen

Kein Portfreigabe-Gefummel, gültiges Zertifikat, der Server ist auch unterwegs erreichbar
(z. B. per Mobilfunk am Bienenstand), aber nicht öffentlich im Internet.

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
sudo tailscale serve --bg 8080
tailscale serve status        # muss "(tailnet only)" zeigen
```

In der Tailscale-Verwaltung unter *DNS* „MagicDNS“ und „HTTPS Certificates“ aktivieren.
Die App ist dann unter `https://<name-des-servers>.<dein-tailnet>.ts.net` erreichbar.
Auf dem Handy die Tailscale-App installieren und mit demselben Konto anmelden.

> **Niemals `tailscale funnel` benutzen.** Funnel stellt den Server ins öffentliche Internet,
> `tailscale serve` bleibt im eigenen Tailnet. Prüfen: `tailscale funnel status` darf keine
> Freigabe zeigen. Am sichersten in der Tailscale-Verwaltung unter *Access controls* den
> `nodeAttrs`-Eintrag mit `"funnel"` löschen, dann ist Funnel im ganzen Tailnet aus.
> Der Name des Servers steht mit dem Zertifikat in öffentlichen CT-Logs – einen neutralen
> Gerätenamen ohne Klarnamen wählen.

**Handy verloren?** Das Gerät in der Tailscale-Verwaltung entfernen und einen neuen
Zugangsschlüssel erzeugen (siehe „Betrieb“), danach auf den übrigen Geräten eintragen.

### B) Eigene Subdomain mit Caddy – nur als Notlösung

> **Achtung:** Variante B stellt den Server ins **öffentliche Internet**. Der Name landet über
> das Zertifikat sofort in öffentlichen Logs und wird binnen Minuten gescannt. Dann schützt
> allein der Zugangsschlüssel alle Daten, auch die Standorte deiner Stände, und deine
> Heim-IP ist über DynDNS bekannt. Nur verwenden, wenn Tailscale nicht geht.

1. Beim Hoster einen DNS-Eintrag für `imker.example.com` auf die (DynDNS-)Adresse
   deines Anschlusses setzen.
2. Im Router **nur** die Ports 80 und 443 auf den Server weiterleiten, niemals 8080.
3. Caddy aus dem offiziellen Caddy-apt-Repository installieren (das Debian-Paket ist älter)
   und `Caddyfile.beispiel` nach `/etc/caddy/Caddyfile` kopieren. Caddy holt das
   Zertifikat automatisch und setzt HSTS.
4. `IMKER_HOST=127.0.0.1` bleibt (Standard), Caddy verbindet sich lokal.

Cloudflare Tunnel kommt ohne Portfreigabe aus, aber dort endet TLS bei Cloudflare:
Cloudflare sieht Zugangsschlüssel und Daten im Klartext.

### Zugriff im Heimnetz (nur bewusst freischalten)

Standardmäßig nimmt der Dienst nur Verbindungen vom Server-Rechner selbst an – doppelt abgesichert
durch `IMKER_HOST=127.0.0.1` und `IPAddressAllow=localhost` in `imker-app.service`.
Im Heimnetz liefe alles **unverschlüsselt per http**: Jedes Gerät im WLAN (Gäste,
Fernseher, IoT) erreicht den Server, und wer mitliest, sieht Schlüssel und Daten. Die App
gleicht über http ohnehin nur mit `localhost` ab. Sinnvoll ist das also nur für einen
eigenen HTTPS-Proxy auf einem anderen Rechner im Heimnetz oder einen kurzen Test.

```bash
sudo sed -i 's/^IMKER_HOST=.*/IMKER_HOST=0.0.0.0/' /etc/imker-app/imker.env
sudo systemctl edit imker-app      # einfügen, eigenes Netz eintragen:
#   [Service]
#   IPAddressAllow=192.168.178.0/24
sudo systemctl restart imker-app
```

Zurück: `IMKER_HOST=127.0.0.1` setzen,
`sudo rm /etc/systemd/system/imker-app.service.d/override.conf`,
`sudo systemctl daemon-reload && sudo systemctl restart imker-app`.

### Sicherheits-Header

Der Server schickt mit jeder Antwort eine Content-Security-Policy (nur eigene Skripte und
Styles, Abrufe nur an den Server selbst und `api.open-meteo.com`), eine Permissions-Policy
(Mikrofon, Kamera, Standort und Wach-Sperre nur für die App), `Cross-Origin-Opener-Policy`,
`X-Frame-Options: DENY`, `nosniff` und `Referrer-Policy: no-referrer`. HSTS setzt er nur,
wenn die Anfrage über einen HTTPS-Proxy auf dem Server-Rechner kommt (`X-Forwarded-Proto: https` von
`127.0.0.1`, so machen es `tailscale serve` und Caddy).

Spricht die App einen Server unter einer **anderen** Adresse an als der, von der sie geladen
wurde, blockiert die CSP das. Dann in `imker.env` eine eigene Policy setzen, z. B. die
Standard-Policy aus `server.py` (`CSP`) mit der Server-Adresse bei `connect-src`, in doppelten
Anführungszeichen:
`IMKER_CSP="default-src 'none'; … connect-src 'self' https://api.open-meteo.com https://server.<tailnet>.ts.net; …"`

## 3. App verbinden

1. Die App direkt vom Server öffnen (Adresse aus Schritt 2).
2. **Mehr → Daten → Server**: Adresse (`https://…`) und Zugangsschlüssel eintragen,
   „Verbindung testen“, dann „Jetzt abgleichen“.
3. Auf jedem weiteren Gerät genauso. Danach gleicht die App automatisch ab.

### Wiederverbinden nach gelöschten Browserdaten (seit 1.12.0)

Löscht man im Browser „Cookies und Websitedaten“, sind Adresse und Schlüssel auf dem Gerät weg.
Kommt die App vom Server selbst (Kopfzeile `X-Imker-Server: 1`), verbindet sie sich beim Öffnen
von selbst wieder und holt alle Daten und die Geräte-Einstellungen vom Server:

- **Ohne Eingabe über das Tailscale-Konto:** `tailscale serve` schickt `Tailscale-User-Login`
  mit (und entfernt einen mitgeschickten, Funnel setzt ihn nie). `GET /api/kopplung` gibt den
  Schlüssel nur an bekannte Konten und nur an die App selbst (gleicher Ursprung): an den
  Besitzer des Servers laut `tailscale status` und an jedes Konto, das sich schon einmal mit dem
  Schlüssel über Tailscale angemeldet hat (gemerkt in der Datenbank). Feste Liste statt dessen:
  `IMKER_KOPPLUNG_KONTEN=name@example.com,…` in `imker.env`; `IMKER_KOPPLUNG_KONTEN=aus` schaltet
  das ab.
- **Mit eigenem Passwort:** in der App unter Daten → „Nach gelöschten Browserdaten“ festlegen
  (`POST /api/passwort`, braucht den Schlüssel). Der Server speichert nur einen scrypt-Hash;
  nach 5 falschen Versuchen ist `POST /api/kopplung` 15 Minuten gesperrt.

Wer die Verbindung in der App mit „Trennen“ entfernt, wird nicht von selbst wieder verbunden.

### Nur bestimmte Geräte zulassen (`IMKER_GERAETE`)

Laufen im Tailnet auch Geräte anderer Personen unter dem Konto des Besitzers, bekämen sie den Schlüssel
ohne Eingabe. `IMKER_GERAETE` in `imker.env` lässt nur die genannten Tailscale-Adressen herein (beide
Adressen je Gerät, IPv4 und IPv6, mit Komma; anzeigen: `tailscale status --json`). Alle anderen bekommen
403, auch mit richtigem Schlüssel. Grundlage ist `X-Forwarded-For`, das `tailscale serve` selbst setzt.
Anfragen vom Server selbst gehen weiter. **Neues Handy:** Es bekommt eine neue Adresse und muss hier
eingetragen werden, danach `sudo systemctl restart imker-app`. Zeile leer oder weg = alle im Tailnet.

**Empfehlung: Die App vom Server oder von einer eigenen Subdomain ohne WordPress ausliefern,
nicht unter einer WordPress-Seite.** Die App speichert den Zugangsschlüssel im Browser
(IndexedDB). Der Browser trennt diesen Speicher nur nach Web-Adresse (Origin). Unter
derselben Adresse teilt sich die App den Origin mit WordPress, Theme und Plugins. Eine einzige
Lücke dort (z. B. ein kompromittiertes Plugin oder eingeschleustes Skript) könnte den
Schlüssel auslesen und damit alle Daten vom Server holen oder löschen.

`IMKER_CORS` ist deshalb standardmäßig leer: Nur die App vom Server selbst darf den Server
ansprechen. Soll die App doch von einer anderen Adresse kommen (am besten eine eigene
Subdomain wie `app.example.com` ohne WordPress), diese Adresse in
`/etc/imker-app/imker.env` bei `IMKER_CORS` eintragen und den Dienst neu starten.

**Bestehende Installationen:** `install.sh` lässt eine vorhandene `imker.env` unverändert
(es warnt nur). Steht dort bei `IMKER_CORS` eine WordPress-Seite,
die Zeile auf `IMKER_CORS=` leeren und `sudo systemctl restart imker-app` ausführen.

### Home Assistant (optional, nur lesen)

Mit Home Assistant OS geht es einfacher: Die [HiveWhisper-App](../hivewhisper/DOCS.md) bringt den Server mit, und die
Integration erkennt sie von selbst. Dieser Abschnitt gilt für einen selbst eingerichteten Server.

`custom_components/hivewhisper/` zeigt Völker, Aufgaben, Hinweise und Mengen in Home Assistant. Sie fragt alle
5 Minuten `GET /api/uebersicht` ab und braucht dafür nur den **Leseschlüssel** (`/etc/imker-app/lese-token`,
legt `install.sh` an). Er öffnet allein diese Übersicht: kein Abgleich, kein Export, keine Änderung. Notizen,
Standort-Koordinaten und Kontaktdaten stehen nicht darin.

1. In HACS dieses Repository als eigenes Repository (Typ „Integration“) hinzufügen: `https://github.com/T3flon/hivewhisper`.
   Oder den Ordner von Hand nach `<Home-Assistant-Konfiguration>/custom_components/hivewhisper` kopieren. Danach Home
   Assistant neu starten.
2. Einstellungen → Geräte & Dienste → Integration hinzufügen → „HiveWhisper“: Adresse `http://127.0.0.1:8080`
   (Home Assistant auf demselben Rechner, Docker mit Host-Netz), Leseschlüssel, auf Wunsch eine Wetter-Entität.
3. `home-assistant/bienen-seite.json` ist ein Beispiel für eine Dashboard-Seite. Sie braucht button-card und card-mod
   (beide über HACS) und ein deutsch eingestelltes Home Assistant (sonst heißen die Sensoren anders). Einfügen: neue
   Ansicht anlegen → „In YAML bearbeiten“ → Inhalt der Datei hineinkopieren.

**Achtung:** Was in Home Assistant steht, sieht jeder mit einem Zugang dort; `IMKER_GERAETE` schützt nur die App.
Neuen Leseschlüssel erzeugen: Datei löschen, `install.sh` ausführen, in Home Assistant den neuen eintragen.

## 4. Spracherkennung auf dem Server (optional)

```bash
sudo ./pi-server/whisper-installieren.sh          # Modell "base": schnell
sudo ./pi-server/whisper-installieren.sh small    # Modell "small": genauer, langsamer
```

Das Skript holt einen festen Stand von whisper.cpp (Tag und Commit sind im Skript
eingetragen und werden geprüft), übersetzt ihn als Benutzer `nobody`, lädt das Modell von
einem festen Stand bei Hugging Face und prüft dessen SHA-256. Nach `/opt/whisper.cpp`
kopiert root nur das fertige Programm und das geprüfte Modell. Zum Schluss trägt es
`IMKER_STT_CMD` ein und probiert die Erkennung über den laufenden Dienst aus. Der Server gibt
whisper-cli dazu ein kurzes Imker-Vokabular als `--prompt` mit (Varroa, Milben, Oxalsäure …), damit
Fachwörter richtig geschrieben werden, und berichtigt bekannte Hörfehler („Melbe“ → „Milbe“). Eigenes
Vokabular: `IMKER_STT_PROMPT=…` in `imker.env`, leer schaltet es ab; ein `--prompt` im Befehl selbst hat Vorrang. In der App
unter **Einstellungen → Spracherkennung** „Auto“ oder „Server“ (Whisper) wählen.

Es läuft immer nur eine Erkennung zur Zeit; eine zweite Aufnahme bekommt solange „beschäftigt“
(503). Im Sprach-Fenster nimmt die App eine ganze Nachricht am Stück auf (bis Stopp, höchstens
4 Minuten) und schickt sie danach; der Server nimmt Aufnahmen bis 5 Minuten an und gibt Whisper
ebenso lange Zeit (`STT_TIMEOUT`). Mit dem Modell „base“ ist eine Minute Sprache auf dem Raspberry Pi 5
nach wenigen Sekunden erkannt. Für eine neuere whisper.cpp-Version Release-Notes lesen, Tag und Commit selbst prüfen
(`git ls-remote --tags https://github.com/ggml-org/whisper.cpp.git`) und erst dann
`WHISPER_VERSION`/`WHISPER_COMMIT` im Skript ändern.

**Hinweise zur Abschottung:** ffmpeg und Whisper laufen in derselben Sandbox wie der
Server (`imker-app.service`, höchstens 1,5 GB Speicher; beim Modell `medium` legt das Skript
ein Drop-in mit 3 GB an). Klappt der Probelauf als `imker`, aber nicht die Probe über den
Dienst, zeigt `sudo journalctl -u imker-app -n 50` den Grund. Notfalls per
`sudo systemctl edit imker-app` testweise `MemoryDenyWriteExecute=no` oder ein höheres
`MemoryMax=` setzen.

## 5. KI auf dem Mini-PC (optional)

Die App deutet diktierte Nachrichten mit festen Regeln (`js/sprachbefehle.js`, `js/nachricht.js`).
Ein lokales Sprachmodell kann das als zweiter, klügerer Deuter übernehmen: Text rein, Einträge je
Volk und Thema raus (`POST /api/deuten`). Die App zeigt sie als Karten; die Sicherheitsregeln
bleiben in der App (Faulbrut nur über das Formular, Präparat ist Pflicht, der Imker bestätigt
alles). Kein Text verlässt den Rechner. Gedacht für einen Mini-PC mit 16 GB RAM ohne
Grafikkarte; für einen Raspberry Pi 5 ist das zu schwer (`install.sh` fragt auf ARM-Rechnern nur nach „4b“ und rät eher ab).

```bash
sudo ./pi-server/ki-installieren.sh          # eingestelltes Modell behalten, beim ersten Mal 9b
sudo ./pi-server/ki-installieren.sh 9b       # Qwen3.5-9B (Q4_K_M, 5,7 GB): am genauesten (Standard)
sudo ./pi-server/ki-installieren.sh 4b       # Qwen3.5-4B (Q4_K_M, 2,7 GB): schneller, weniger Speicher
sudo ./pi-server/ki-installieren.sh 7b       # Qwen2.5-7B-Instruct (Q4_K_M, 4,7 GB): bisheriger Standard
sudo ./pi-server/ki-installieren.sh aufraeumen   # andere Modelle als das eingestellte löschen
sudo ./pi-server/install.sh --ki             # oder gleich bei der Installation (--ki=9b, --ki=4b)
```

Das Skript holt einen festen Stand von llama.cpp (Tag und Commit werden geprüft), übersetzt
`llama-server` als eigener Bau-Benutzer `imker-bau` nur für die CPU und optimiert für genau diesen
Prozessor (das Programm nicht auf einen anderen Rechner kopieren, dort neu bauen). Danach gehört die
Bau-Ausgabe root, die Kopie nach `/opt/llama.cpp/bin` wird gegen ihre SHA-256 geprüft (steht auch in
`/opt/llama.cpp/VERSION`). Vorher prüft es den freien Platz: etwa 3 GB in `/var/tmp` für den Bau, dazu
das Modell (9b 6 GB, 7b 5 GB, 4b 3 GB) in `/var/tmp` und `/opt`, wenn es noch nicht geprüft vorhanden ist. Das Modell kommt von einem festen Stand
(Commit des Repositorys) bei Hugging Face, jede Datei mit SHA-256-Prüfung gegen die LFS-Angabe:
9b und 4b von `unsloth/Qwen3.5-…-GGUF` (Qwen selbst veröffentlicht für 3.5 kein GGUF), 7b vom
offiziellen `Qwen/Qwen2.5-7B-Instruct-GGUF`; alle stehen unter Apache-2.0. Danach läuft das Modell als eigener Dienst `imker-ki` (Konto `imker-ki`,
nur `127.0.0.1`, Port siehe unten, abgeschottet wie `imker-app`, höchstens 10 GB Speicher, so viele Threads wie
physische Kerne, Konfiguration in `/etc/imker-app/ki.env`). `llama-server` verlangt einen
API-Schlüssel: `/etc/imker-ki/api-key` (vom Skript erzeugt, `root:imker-ki`, 640); `imker-app` bekommt
ihn wie den Zugangsschlüssel per `LoadCredential` (Drop-in
`/etc/systemd/system/imker-app.service.d/ki-schluessel.conf`, `IMKER_KI_SCHLUESSEL_FILE`). Andere
lokale Prozesse bekommen ohne Schlüssel nur 401 und können den einen Platz nicht belegen; CORS lässt
sich in `llama-server` nicht abschalten, eine Webseite scheitert aber ebenso am Schlüssel. Zum Schluss
trägt das Skript in `imker.env` `IMKER_KI_URL=http://127.0.0.1:<KI_PORT>`, `IMKER_KI_MODELL` und
`IMKER_KI_KONTEXT` ein und probiert eine Deutung über den Dienst. Der Server nimmt nur
`http://127.0.0.1:<port>` oder `http://[::1]:<port>` an; jede andere Adresse lässt die KI aus.
`IMKER_KI_TIMEOUT` (Sekunden, Standard 90, höchstens 95 – die App wartet 100 s) begrenzt eine Deutung
samt Wiederholung. Bricht die App ab (z. B. Speichern mit den Regeln), merkt der Server das, beendet
die Anfrage an `llama-server` und gibt den Platz sofort frei.

**Port:** `llama-server` lauscht auf `KI_PORT` aus `/etc/imker-app/ki.env`. Beim ersten Lauf nimmt das
Skript 8081, ist der belegt (auf dem Mini-PC z. B. vom `otbr-agent` des Thread-Border-Routers für Home
Assistant), den nächsten freien bis 8099 und sagt das. Geprüft wird vorher mit `ss -tln`, nach dem
Stoppen von `imker-ki` noch einmal. Ein erneuter Lauf behält den Port aus `ki.env`. Selbst wählen:
`sudo KI_PORT=8091 ./pi-server/ki-installieren.sh`; ist der Port belegt, bricht das Skript mit Hinweis ab.

**Speicher und Tempo – gemessen** auf dem Mini-PC (i5-8500T, 6 Kerne, AVX2, 16 GB, daneben
andere Dienste; `ki-messen.py`, Q4_K_M, Kontext 8192, 6 Threads, 8 Testsätze):

| | 9b (Standard) | 4b | 7b |
|---|---|---|---|
| Modell | Qwen3.5-9B | Qwen3.5-4B | Qwen2.5-7B-Instruct |
| Deutung im Mittel | 33,7 s | 20,5 s | 46,6 s |
| längste Deutung | 70,7 s | 42,2 s | 76,4 s |
| Vorbereitung nach jedem Start (einmalig) | 166 s | 90 s | etwa 3 min |
| richtig gedeutet | etwa 7,5 von 8 | etwa 6 von 8 | etwa 5 von 8 |
| Speicher des Dienstes `imker-ki` | 9,3 GB (3,6 GB eigener, 5,7 GB Modelldatei) | 4,9 GB | 6,8 GB |

Fehler der kleineren Modelle in der Messung: 4b machte aus „dreißig komma fünf“ 35,5 kg, 7b
verfehlte drei Sätze und rechnete „gestern“ falsch. „Alle Völker außer Volk 3“ schaffte keines
(die Fütterung landete in `unklar`); seit 1.8.1 steht genau dieser Satz als Beispiel im Prompt, dazu
„erinnere mich in einer Woche“ (fällig = heute + 7). Das 9b schreibt etwa 4,3 Token/s. Mit `MemoryMax=10G`
bleiben bei 9b unter normaler Last etwa 7,6 GB RAM frei.

Zum Vergleich gemessen (Entwicklungsrechner mit 4 virtuellen Kernen, nur zum Test das
kleine Qwen2.5-1.5B): Vorbereitung 54 s für den festen Teil des Prompts (gut 4400 Token), danach
12–22 s je Nachricht, davon fast alles für die Antwort (rund 12 Token/s, 160–210 Token). Ein 7B-Modell
schreibt auf einer CPU etwa 5–10 Token/s. Neben Server, Whisper „small“ und dem Betriebssystem
bleiben bei 16 GB mehrere GB frei. Es läuft immer nur eine Deutung zur Zeit; eine zweite bekommt
„beschäftigt“. Beim Start rechnet der Server den festen Teil des Prompts einmal vor (Regeln,
Felder aus `imker-app/ki-schema.json`, Beispiele); solange meldet `/api/deuten` ebenfalls
„beschäftigt“. Der Kontext ist 8192 Token groß (`IMKER_KI_KONTEXT`, wie `--ctx-size`). Vor jeder
Deutung schätzt der Server fester Teil + Völkerliste + Text (bis 4000 Zeichen) + Antwort (vorsichtig,
etwa 3 Zeichen je Token, ids mit 2). Passt das nicht, stehen die im Text genannten Völker und so viele
weitere, wie hineinpassen, in der Liste (höchstens 100); reicht es nicht einmal dafür, antwortet er
413 `ki-zu-lang`, ohne `llama-server` zu fragen. Beim 7B-Modell kostet der Kontext von 8192 nur gut
0,2 GB mehr als 4096.

**Modellwahl:** „9b“ versteht Korrekturen, Zahlwörter, „gestern“ und mehrere Völker in einem Satz
am besten und ist auf dem Mini-PC sogar schneller als „7b“. „4b“ nehmen, wenn der Rechner weniger als
16 GB hat oder ein ARM-Rechner ist (`install.sh` fragt dort nur danach). „7b“ bleibt als Rückweg.
Ein Wechsel ist jederzeit möglich (`ki-installieren.sh 4b` usw.). Ohne Angabe behält das Skript das
Modell aus `ki.env`. Andere Modelle bleiben in `/opt/llama.cpp/models` liegen (schneller Wechsel ohne
Download); löschen nur auf Wunsch mit `ki-installieren.sh aufraeumen`. Qwen2.5-3B wäre kleiner, steht
aber unter einer Lizenz nur für nicht-kommerzielle Nutzung. Der Server schickt jede Anfrage mit
`"chat_template_kwargs": {"enable_thinking": false}`: Qwen3 und Qwen3.5 antworten dann ohne Denkphase
(das Qwen3.5-Template öffnet sonst `<think>`), andere Modelle ignorieren das.

**Testen** (auf dem Mini-PC; der Schlüssel geht über stdin an curl, nicht auf die Kommandozeile):

```bash
cat > /tmp/probe.json <<'EOF'
{"text": "Volk 1 wiegt 32 Kilo, Königin gesehen. Volk 2 nee Volk 3 Futter knapp", "heute": "2026-11-01",
 "kontextVolk": null, "staende": [],
 "voelker": [{"id": "a", "nummer": "1", "name": null, "aktiv": true, "stand": null},
             {"id": "c", "nummer": "3", "name": null, "aktiv": true, "stand": null}]}
EOF
sudo sh -c 'printf "header = \"Authorization: Bearer %s\"\n" "$(tr -d "[:space:]" < /etc/imker-app/token)"' |
  curl -s -K - -H 'Content-Type: application/json' --data-binary @/tmp/probe.json http://127.0.0.1:8080/api/deuten
sudo sh -c 'printf "header = \"Authorization: Bearer %s\"\n" "$(tr -d "[:space:]" < /etc/imker-app/token)"' |
  curl -s -K - http://127.0.0.1:8080/api/status          # "ki": {"verfuegbar": true, "modell": "…"}
```

**Messen:** `sudo python3 -I pi-server/ki-messen.py` schickt acht typische Sätze (mehrere Völker,
Korrektur „nee“, „außer Volk 3“, Faulbrut-Zeichen, „gestern“, Zahlwörter) an `/api/deuten` und zeigt je
Satz Dauer, Einträge, „unklar“ und was zu erwarten wäre. Es schreibt nichts in die Datenbank.

**Abschalten:** `sudo ./pi-server/ki-installieren.sh aus` stoppt `imker-ki`, entfernt
`IMKER_KI_URL`, `IMKER_KI_MODELL` und `IMKER_KI_KONTEXT` aus `imker.env` und das Drop-in mit dem
API-Schlüssel; die App fällt dann auf ihre eigene Deutung zurück. Programm und
Modelle bleiben in `/opt/llama.cpp` (löschen: `sudo rm -rf /opt/llama.cpp`). Nur vorübergehend:
`sudo systemctl stop imker-ki`. Für eine neuere llama.cpp-Version Release-Notes lesen, Tag und
Commit selbst prüfen (`git ls-remote https://github.com/ggml-org/llama.cpp.git refs/tags/<tag>`),
erst dann `LLAMA_VERSION`/`LLAMA_COMMIT` im Skript ändern. Startet `imker-ki` nicht, zeigt
`sudo journalctl -u imker-ki -n 50` den Grund; nur wenn es an der Abschottung liegt, per
`sudo systemctl edit imker-ki` testweise `MemoryDenyWriteExecute=no` setzen.

### Diktate im Hintergrund (seit 1.9.0)

Am Stand speichert die App sofort, was ihre Regeln erkennen, und legt zu jeder gesprochenen Nachricht ein
**Diktat** an (Sammlung `diktate`: Wortlaut, Tag, Volk, verknüpfte Einträge, `status: "offen"`). Es kommt mit
dem normalen Abgleich auf den Server. Dort deutet ein Hintergrund-Faden die offenen Diktate nacheinander
in der Reihenfolge der Aufnahme. Seit 1.26.0 schnell (ohne Denkphase, im Mittel gut 20 s); mit
`IMKER_KI_GRUENDLICH=1` in `imker.env` **gründlich** (etwa 5 min): mit Denkphase des Modells (`enable_thinking`, ohne Grammatik, bis `KI_DENKEN_TOKENS`), gelingt
das nicht, wie gewohnt mit Grammatik. Das Ergebnis wird wie bei `/api/deuten` geprüft und zurückgeschrieben
(`status: "gedeutet"`, `ki: {eintraege, unklar, rueckfragen, gruendlich, modell, dauerMs, am}`), nach drei
Fehlversuchen `status: "fehler"`. Hat sich das Diktat inzwischen geändert, wird das Ergebnis verworfen.

- Die Spracherkennung hat Vorrang: beginnt Whisper, wird eine laufende Deutung abgebrochen und später neu
  begonnen (45 s Pause nach jeder Erkennung).
- Die Denkphase begrenzt `imker-ki.service` auf 1024 Token (`--reasoning-budget`); danach muss das Modell
  antworten. `install.sh` übernimmt Änderungen an diesem Dienst und startet ihn dann neu.
- **Hilfsmodell (seit 1.9.1):** Zum 9b lädt `ki-installieren.sh` Qwen3.5-0.8B (fester Stand, SHA-256) und schreibt
  `KI_ZUSATZ=--model-draft … --spec-type draft-simple --threads-draft <Kerne>` in `ki.env`; der Dienst hängt das an.
  Das kleine Modell schlägt Token vor, das große prüft sie (spekulatives Dekodieren, gleiche Antworten). Fehlt die
  Zeile, läuft der Dienst wie vorher. Etwa 0,5 GB mehr Speicher (`MemoryMax=11G`).
- **Prüfstand:** `werkzeuge/ki-pruefstand.py` deutet die 28 Sätze aus `werkzeuge/ki-pruefstand.json` mit dem echten
  Modell und bewertet sie (Einträge je Volk, zusätzliche, Rückfragen, Dauer); `--url`/`--ohne-schluessel` für eine
  Test-KI auf einem anderen Port. Gemessen auf dem Mini-PC (9b, Q4_K_M, 6 Threads):

  | | richtig (von 44) | zusätzlich | Rückfragen (von 3) | Dauer im Mittel |
  |---|---|---|---|---|
  | schnell, vor den Korrekturen | 25 | 3 | 1 | 38 s |
  | schnell, mit Hilfsmodell, vor den Korrekturen | 30 | 7 | 1 | 29 s |
  | schnell, mit Hilfsmodell (1.9.1) | 42 | 2 | 2 | 22 s |
  | gründlich, Hilfsmodell, Denkbudget 1024 (1.9.1) | 43 | 0 | 3 | 297 s |
  | gründlich, Hilfsmodell, Denkbudget 512 | 39 | 0 | 2 | 153 s |

  N-Gramm-Vorschläge (`--spec-type ngram-simple`) brachten nichts; das Hilfsmodell trifft im schnellen Modus
  93 %, beim Denken gut 70 % der Vorschläge. Korrekturen 1.9.1: Felder ohne feste Reihenfolge (die Grammatik
  zwang sonst Werte in die Notiz), Auswahlwerte auch als Anzeigename oder als eigenes Feld („mittelwaende“: true),
  Einträge ohne Wert bleiben bei fehlender Pflichtzahl (der Server fragt nach), Wochentage = zuletzt vergangener.
- `IMKER_KI_HINTERGRUND=0` schaltet das ab; `IMKER_KI_HINTERGRUND_TIMEOUT` (Standard 900 s) begrenzt ein Diktat.
- `/api/status` meldet `ki.hintergrund` und `ki.offen` (Diktate in Arbeit). Mit `hintergrund` fragt die App
  im Sprach-Fenster die KI nicht mehr; sichere Vorschläge übernimmt die App seit 1.10.0 selbst, der Rest steht unter
  **Mehr → Nachbearbeiten** (Regeln in `imker-app/README.md`).
- **Rückfragen:** Die KI darf zu höchstens zwei Werten nachfragen (`rueckfragen: [{frage, eintrag, feld,
  werte}]`), nur zu Zahl, Auswahl oder ja/nein eines gültigen Eintrags, mit höchstens vier erlaubten Werten –
  nie zu Faulbrut oder Freitext. Auch `/api/deuten` liefert sie mit.

### Schnittstelle `POST /api/deuten`

Bearer-Token wie bei `/api/sync`, JSON bis 256 KiB:

```json
{"text": "…", "heute": "2026-11-01", "kontextVolk": "id oder null",
 "voelker": [{"id": "…", "nummer": "3", "name": "Frieda", "aktiv": true, "stand": "Stand-id oder null"}],
 "staende": [{"id": "…", "name": "Hausgarten"}]}
```

`text` 1–4000 Zeichen, höchstens 500 Völker und 100 Stände, `kontextVolk` muss in `voelker`
stehen. Antwort 200:

```json
{"ok": true, "modell": "Qwen3.5-9B Q4_K_M", "dauerMs": 34120,
 "eintraege": [{"volkIds": ["…"], "typ": "gewicht", "datum": null, "felder": {"kg": 32},
                "beleg": "Volk 1 wiegt 32 Kilo"}],
 "unklar": ["Volk 9 wiegt 30 Kilo"]}
```

- `typ` und `felder` genau wie in `imker-app/ki-schema.json` (Feldnamen wie in der App gespeichert,
  Werte geprüft: erlaubte Auswahlwerte, Zahlen in den Grenzen des Schemas, Texte höchstens 500
  Zeichen). Felder, die das Modell erfindet, fallen weg. Felder mit `"ki": false` kommen nie.
- `volkIds` stammen nur aus der Anfrage; leer nur bei `typ: "aufgabe"` (Erinnerung ohne Volk).
  Bei `aufgabe` steht die Fälligkeit in `felder.faellig`, `datum` ist dann `null`.
- `datum`: `null` = heute; sonst ein Tag höchstens 400 Tage zurück und höchstens 1 Tag voraus.
- `beleg`: die Wörter aus dem Text, auf denen der Eintrag beruht (vom Modell, nicht geprüft).
- `unklar`: Textteile, die das Modell keinem Volk zuordnen konnte, dazu der Beleg jedes
  verworfenen Eintrags (unbekanntes Volk, unbekannter Typ, Volknummer im Beleg passt nicht,
  ungültiger Wert, ungültiges Datum). Behandlungen: `biotechnisch` nur mit `verfahren` und ohne
  Arzneimittel-Angaben (sonst `arzneimittel`), `mittel` und `charge` nur, wenn sie im Text vorkommen. Höchstens 50 Einträge und 50 unklare Teile.
- Fehler `{"ok": false, "fehler": "<code>", "meldung": "…"}`: 503 `ki-aus` (nicht eingerichtet),
  503 `ki-beschaeftigt` (eine Deutung läuft schon), 503 `ki-nicht-erreichbar` (Dienst `imker-ki`
  aus oder lädt noch), 504 `ki-zeit`, 502 `ki-ungueltig` (auch nach einer Wiederholung keine
  gültige Antwort), 502 `ki-fehler`, 413 `ki-zu-lang` (passt nicht in den Kontext des Modells);
  400/411/413 bei ungültiger oder zu großer Anfrage, 401 ohne Schlüssel. Die Ausgabe des Modells steht nie in einer Fehlermeldung.
- `GET /api/status` (mit Schlüssel) meldet `"ki": {"verfuegbar": true|false, "modell": "…"|null}`.

## Betrieb

| Aufgabe | Befehl |
|---|---|
| Status ansehen | `systemctl status imker-app` |
| Protokoll | `sudo journalctl -u imker-app -f` |
| Neustart nach Konfig-Änderung | `sudo systemctl restart imker-app` |
| Update einspielen | siehe „Update“ |
| Sicherung sofort | `sudo systemctl start imker-backup` |
| Sicherungen | `/var/lib/imker-app/sicherungen/` |
| Zugangsschlüssel anzeigen | `sudo cat /etc/imker-app/token` |
| Abschottung prüfen | `systemd-analyze security imker-app imker-backup` |
| KI-Dienst (falls eingerichtet) | `systemctl status imker-ki`, `sudo journalctl -u imker-ki -f` |

**Neuer Zugangsschlüssel** (z. B. nach Verlust eines Geräts oder nach einer
Wiederherstellung):

```bash
sudo sh -c 'umask 077; python3 /opt/imker-app/server.py schluessel > /etc/imker-app/token'
sudo systemctl restart imker-app
sudo cat /etc/imker-app/token          # auf allen Geräten neu eintragen
```

Alte Geräte bekommen danach „Zugangsschlüssel falsch“. Steht in `imker.env` noch eine
Zeile `IMKER_TOKEN=` (ältere Installation vor dem ersten Update), gilt deren Wert –
`install.sh` verschiebt ihn beim nächsten Lauf in `/etc/imker-app/token`.

## Update

`install.sh` läuft als root: Was im Repository steht, läuft danach als root auf dem Server.
Deshalb **vor** dem Einspielen ansehen, was sich geändert hat. `git` immer als normaler
Benutzer ausführen, nie `sudo git`.

```bash
cd ~/hivewhisper
git fetch origin
git log --oneline --stat HEAD..origin/main       # Was kommt?
git diff HEAD..origin/main -- pi-server/         # Server, Installation, Dienste genau lesen
git merge --ff-only origin/main                  # oder gezielt: git checkout <geprüfter Commit>
sudo ./pi-server/install.sh
```

Empfohlen: einen geprüften Stand einspielen – einen Commit oder Tag, dessen Änderungen du
gelesen hast, nicht blind den neuesten `main`. Auf GitHub für `main` einen Branch-Schutz mit
Pflicht-Review einschalten; der Server braucht nur einen lesenden Zugang.

### Prüfen nach dem Update (ältere Installationen, einmalig)

Was sich mit Version 1.1.0 ändert:

- Der Zugangsschlüssel zieht aus `imker.env` nach `/etc/imker-app/token` (600, root), der
  **Wert bleibt gleich**. Der Dienst bekommt ihn per `LoadCredential`, ffmpeg und Whisper
  erben ihn nicht. Ein Schlüssel unter 32 Zeichen wird nicht mehr angenommen; `install.sh`
  bricht dann vor jeder Änderung ab und zeigt, wie man einen neuen erzeugt.
- Der Dienst nimmt nur noch Verbindungen vom Server-Rechner selbst an (`tailscale serve`, Caddy). Steht in
  `imker.env` noch `IMKER_HOST=0.0.0.0`, ist der Server aus dem Heimnetz trotzdem nicht mehr
  erreichbar. Empfohlen: auf `127.0.0.1` umstellen:
  `sudo sed -i 's/^IMKER_HOST=.*/IMKER_HOST=127.0.0.1/' /etc/imker-app/imker.env && sudo systemctl restart imker-app`
- Neue Dateien in der Datenbank und in `sicherungen/` sind nur für `imker` lesbar (600).
- Der Server lehnt kaputte Daten mit 400 ab: Zeitstempel mehr als einen Tag in der Zukunft,
  NaN/Infinity, falsche Typen, Datensätze über 256 KiB.

Prüfen:

```bash
sudo ss -tlnp | grep 8080          # erwartet 127.0.0.1:8080, nicht 0.0.0.0:8080
tailscale serve status             # erwartet "(tailnet only)"
tailscale funnel status            # darf keine Freigabe zeigen
sudo journalctl -u imker-app -b | grep -i warn
# Links oder .pth-Dateien im Datenordner? Erwartet: keine Ausgabe
sudo find /var/lib/imker-app -maxdepth 4 \( -type l -o -name '*.pth' -o -name .local \) -ls
```

Meldet das Protokoll **Datensätze mit unplausiblem Zeitstempel**, stammen sie von einem Gerät
mit falscher Uhr oder aus einer manipulierten Sicherung. Geräte, die so einen Datensatz noch
einmal senden, bekommen 400. Anzeigen:

```bash
sudo -u imker python3 -I -c 'import sqlite3, time; c = sqlite3.connect("/var/lib/imker-app/imker.db")
for z in c.execute("SELECT sammlung, id, geaendert FROM datensaetze WHERE geaendert < 0 OR geaendert > ?", (int(time.time() * 1000) + 86400000,)): print(*z)'
```

Am einfachsten: die Uhr des Geräts richtigstellen, eine Sicherung von vor dem Fehler
zurückspielen (siehe unten) und danach wie dort beschrieben den Schlüssel wechseln.

## Sicherungen

**Wiederherstellen:**

```bash
sudo systemctl stop imker-app
sudo -u imker python3 -I /opt/imker-app/server.py wiederherstellen /var/lib/imker-app/sicherungen/imker-….db
sudo sh -c 'umask 077; python3 /opt/imker-app/server.py schluessel > /etc/imker-app/token'
sudo systemctl start imker-app
```

Der Befehl verweigert die Arbeit, solange der Dienst läuft. Er hebt den bisherigen Stand als
`sicherungen/vor-wiederherstellung-….db` auf (wird nie automatisch gelöscht), spielt die
Sicherung zurück, räumt `imker.db-wal` und `imker.db-shm` weg und vergibt der Datenbank eine
neue Kennung. Die Sicherung **nicht** einfach über `imker.db` kopieren: Eine
liegengebliebene `imker.db-wal` würde sie sonst wieder überschreiben. (Wer in `imker.env`
`IMKER_DB` oder `IMKER_PORT` geändert hat, gibt dieselben Werte beim Aufruf mit, z. B.
`sudo -u imker env IMKER_PORT=8081 python3 -I …`.)

**Warum nach dem Wiederherstellen ein neuer Zugangsschlüssel?** Jedes Gerät, das danach
abgleicht, sieht die neue Kennung und schickt seinen ganzen Bestand erneut – auch die
Löschungen („Grabsteine“) und Änderungen, die man gerade rückgängig machen wollte. Sie sind
neuer als die Sicherung und gewinnen. Mit dem neuen Schlüssel bekommen alle alten Geräte
„Zugangsschlüssel falsch“ und können nichts hochschieben; ein gestohlener Schlüssel ist
ebenfalls wertlos. Dann auf **jedem** Gerät zuerst **Mehr → Daten → Alles löschen** (die
Server-Verbindung bleibt), den neuen Schlüssel eintragen und abgleichen.

**Fotos an Einträgen** liegen als einzelne Dateien in `/var/lib/imker-app/fotos/` und einmal (nicht je Nacht) in
`sicherungen/fotos/`; `wiederherstellen` holt fehlende von dort zurück. In den `.json`-Sicherungen sind sie nicht
enthalten. Nennt kein Eintrag ein Foto mehr, löscht die nächtliche Sicherung es nach 30 Tagen, auch aus der Kopie.

Die `.json`-Sicherungen lassen sich auch direkt in der App über *Sicherung einspielen* laden.

**Kopie außer Haus:** Die Sicherungen liegen auf demselben Datenträger wie die Datenbank; fällt
er aus, sind beide weg (beim Raspberry Pi meist eine SD-Karte, die dort am häufigsten ausfällt). Eine Kopie gehört auf einen USB-Stick oder ein NAS,
**verschlüsselt**, sobald sie das Haus verlässt. Mit `age` braucht der Server nur den öffentlichen
Schlüssel; der geheime bleibt auf deinem PC:

```bash
# auf dem PC:  age-keygen -o ~/.age/imker.key   (zeigt den öffentlichen Schlüssel age1…)
sudo apt install -y age
sudo tee /etc/cron.d/imker-kopie >/dev/null <<'EOF'
# 03:40: Sicherungen als imker lesen (root folgt keinem Link im Datenordner), verschlüsselt auf den Stick
40 3 * * * root mountpoint -q /mnt/imker-usb && runuser -u imker -- tar -C /var/lib/imker-app -czf - sicherungen | age -r age1DEIN-OEFFENTLICHER-SCHLUESSEL > /mnt/imker-usb/imker-$(date +\%F).tar.gz.age
EOF
```

Alte Kopien auf dem Stick ab und zu löschen. Wer `IMKER_BACKUP_DIR` ändert, muss den neuen
Ordner per Drop-in in `ReadWritePaths=` **beider** Dienste eintragen, sonst schlagen die
Sicherungen fehl (`systemctl status imker-backup`).

**Wiederherstellung üben** (einmal im Jahr, ohne den laufenden Dienst anzufassen):

```bash
# auf dem PC, mit server.py aus dem Repository
mkdir -p ~/imker-probe && cd ~/imker-probe
age -d -i ~/.age/imker.key /pfad/zum/stick/imker-2026-10-25.tar.gz.age | tar -xzf -
IMKER_DB=$PWD/probe.db IMKER_BACKUP_DIR=$PWD IMKER_PORT=8099 \
  python3 -I ~/hivewhisper/pi-server/server.py wiederherstellen sicherungen/imker-….db
IMKER_DB=$PWD/probe.db python3 -I ~/hivewhisper/pi-server/server.py export | head -c 600
```

Eine Kopie vom Stick für den Ernstfall auf den Server holen:
`sudo install -o imker -g imker -m 600 <datei> /var/lib/imker-app/sicherungen/` (der Dienst
darf `/home` nicht lesen). Eine Kopie ist nur so vertrauenswürdig wie der Speicher, von dem
sie kommt.

## Betriebssystem absichern

- **Automatische Updates** inklusive Kernel und Firmware: Auf einem Raspberry Pi kommen die aus
  dem Raspberry-Pi-Archiv, nicht aus Debian-Security (dafür die Zeile „Raspberry Pi Foundation“;
  auf einem Rechner mit reinem Debian bewirkt sie nichts).

  ```bash
  sudo apt install -y unattended-upgrades
  sudo tee /etc/apt/apt.conf.d/52unattended-upgrades-pi >/dev/null <<'EOF'
  Unattended-Upgrade::Origins-Pattern {
    "origin=Raspberry Pi Foundation,codename=${distro_codename},label=Raspberry Pi Foundation";
    "origin=Tailscale";
  };
  Unattended-Upgrade::Automatic-Reboot "true";
  Unattended-Upgrade::Automatic-Reboot-Time "04:30";
  EOF
  sudo unattended-upgrade --dry-run --debug 2>&1 | grep -i 'allowed origins'
  ```

- **SSH** nur mit Schlüssel, Port 22 nie im Router freigeben (unterwegs über Tailscale):
  in `/etc/ssh/sshd_config.d/90-haertung.conf` `PasswordAuthentication no`,
  `KbdInteractiveAuthentication no` und `PermitRootLogin no`, dann `sudo sshd -t && sudo
  systemctl reload ssh` (vorher in einem zweiten Fenster den Schlüssel-Login testen).

## Technik in Kürze

- `server.py`: Python-Standardbibliothek, SQLite im WAL-Modus (`synchronous=FULL`), läuft als
  eigener Systembenutzer `imker` in einer systemd-Sandbox (kein Schreibzugriff außer
  `/var/lib/imker-app`, keine Capabilities, Systemaufruf-Filter, nur lokale Verbindungen,
  Speicher- und Prozessgrenzen). Beim Beenden (`systemctl stop`) schreibt der Server die WAL
  zurück und schließt die Datenbank.
- Grenzen: 30 s Timeout je Lese-/Schreibvorgang, höchstens 128 gleichzeitige Verbindungen,
  Anfragen bis 20 MB (größere als 64 KiB nacheinander), Datensätze bis 256 KiB, Aufnahmen bis
  15 MB, eine Spracherkennung zur Zeit. Ausgeliefert werden nur App-Dateien aus
  `IMKER_APP_DIR`: keine Dotfiles, kein `README.md`, nichts über Symlinks außerhalb.
- API: `GET /api/status`, `POST /api/sync` (Bearer-Token), `GET /api/export`,
  `POST /api/sprache`, `POST|GET /api/sprache/auftrag/<id>` + `POST …/<id>/fertig` (Sprachnachricht als Auftrag: hochladen, Whisper rechnet ohne offene Verbindung, Ergebnis abfragen – für Handys, die lange Verbindungen im Hintergrund abbrechen; Ablage `sprachauftraege/` im Datenordner, nach 7 Tagen gelöscht), `POST /api/deuten` (Abschnitt 5), `GET /api/erinnerungen` (Bearer-Token:
  offene Aufgaben als Zeilen `{datum, text}` für die tägliche Erinnerung der Android-App, siehe
  `android-app/README.md`).
- Abgleich: Jeder Datensatz trägt einen Änderungszeitpunkt; der neuere gewinnt.
  `/api/status` und `/api/sync` melden eine `kennung` der Datenbank; sie ändert sich bei einer
  Wiederherstellung.
  Gelöschte Datensätze werden als „Grabstein“ an alle Geräte weitergegeben.
- Tests: `python3 -m unittest discover -s tests -p 'test_*.py'`
