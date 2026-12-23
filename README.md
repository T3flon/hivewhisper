# HiveWhisper

Digitale Stockkarte für Imkerinnen und Imker: Völker, Durchsichten, Varroa, Behandlungen, Fütterung und Ernte –
per Fingertipp oder per Sprache, am Bienenstand auch ohne Netz. Läuft auf einem eigenen kleinen Server zu Hause;
die Daten bleiben bei dir.

**English:** the app also speaks English – see [README.en.md](README.en.md). Voice commands are German only for now.

## Was die App kann

- **Stockkarte je Volk** mit Durchsicht, Gewicht, Königin, Fütterung, Ernte und Aufgaben
- **Sprechen statt tippen:** „Volk 1 wiegt 32 Kilo, Königin gesehen. Volk 3 Futter knapp“
- **Varroa-Ampel** und Empfehlungen, **Bestandsbuch** für Tierarzneimittel (Druck und CSV)
- **Standrundgang**, Ableger, Wanderungen, QR-Aufkleber für die Beuten, Wetter je Stand (auf Wunsch)
- **Abgleich** zwischen Handy und PC, jede Nacht eine **Sicherung**
- Auf Wunsch: **Spracherkennung und KI auf dem eigenen Server**, eine **Android-App** und Anzeige in **Home Assistant**
- **Deutsch oder Englisch**, wählbar unter Mehr → Einstellungen (Sprachbefehle nur auf Deutsch)

Alle Funktionen im Einzelnen: [`imker-app/README.md`](imker-app/README.md).

## Erst einmal ausprobieren

Ohne Server und ohne Installation, auf jedem Rechner mit Python 3:

```bash
git clone https://github.com/T3flon/hivewhisper.git
cd hivewhisper
python3 -m http.server -d imker-app 8000
```

Dann `http://localhost:8000` öffnen und auf **„Beispieldaten ansehen“** tippen. Die Daten liegen nur in diesem Browser.

## Richtig einrichten

Du brauchst einen Rechner, der immer läuft (Mini-PC mit Debian oder Raspberry Pi mit Raspberry Pi OS, 64 Bit), und ein
kostenloses [Tailscale](https://tailscale.com)-Konto. Tailscale verbindet dein Handy verschlüsselt mit dem Server,
ohne dass er im Internet steht.

Der Server läuft auf einem Mini-PC mit Debian und lief vorher auch auf einem Raspberry Pi.

1. **Server installieren**

   ```bash
   sudo apt install -y git
   git clone https://github.com/T3flon/hivewhisper.git
   cd hivewhisper
   sudo ./pi-server/install.sh
   ```

   Das Skript zeigt am Ende den **Zugangsschlüssel**. Später: `sudo cat /etc/imker-app/token`.
   Es läuft mit Administratorrechten – lies es vorher, wie bei jedem Skript aus dem Netz.

2. **Server mit Tailscale erreichbar machen**

   [Tailscale installieren](https://tailscale.com/download), in der Tailscale-Verwaltung unter *DNS* „MagicDNS“ und
   „HTTPS Certificates“ einschalten, dann:

   ```bash
   sudo tailscale up
   sudo tailscale serve --bg 8080
   tailscale serve status        # muss „tailnet only“ zeigen
   ```

   **Nie `tailscale funnel` benutzen** – das stellt den Server ins öffentliche Internet.

3. **Handy verbinden**

   Tailscale auf dem Handy installieren und mit demselben Konto anmelden. In Chrome
   `https://<name-des-servers>.<dein-tailnet>.ts.net` öffnen, Menü ⋮ → **„App installieren“**. Unter
   **Mehr → Daten** steht, ob die App verbunden ist; sonst dort Adresse und Zugangsschlüssel eintragen.

4. **Eigene Angaben eintragen**

   **Mehr → Einstellungen:** Name und Anschrift der Imkerei (stehen im Bestandsbuch), Nummer des Veterinäramts.

> Wer in deinem Tailnet mit deinem Konto angemeldet ist, kommt ohne Eingabe an die Daten. Sollen nur bestimmte Geräte
> hinein: [`pi-server/README.md`](pi-server/README.md), „Nur bestimmte Geräte zulassen“.

## Auf Wunsch dazu

| Was | Befehl oder Anleitung | Gut zu wissen |
|---|---|---|
| Spracherkennung auf dem Server | `sudo ./pi-server/whisper-installieren.sh small` | Aufnahmen verlassen dein Netz nicht |
| KI versteht längere Nachrichten | `sudo ./pi-server/ki-installieren.sh` | Mini-PC mit 16 GB Arbeitsspeicher; für einen Raspberry Pi zu langsam |
| Android-App mit Erinnerungen und Widget | [`android-app/README.md`](android-app/README.md) | Baust du selbst, sie enthält die Adresse deines Servers |
| Home Assistant | [`pi-server/README.md`](pi-server/README.md), „Home Assistant“ | Zeigt nur an, ändert nichts |

Sicherung, Update, Wiederherstellung und Fehlersuche: [`pi-server/README.md`](pi-server/README.md).

## Datenschutz

Die App schickt nichts an den Entwickler. Nach außen geht nur, was du einschaltest: Wetter (gerundete Koordinaten der
Stände an open-meteo.com) und die Spracherkennung des Browsers (Chrome: Google, Safari: Apple), solange keine eigene auf
dem Server läuft.

## Wichtige Hinweise

- Privates Hobbyprojekt, **ohne Gewähr** und ohne Anspruch auf Hilfe. Mach eigene Sicherungen.
- Empfehlungen zu Varroa, Krankheiten und Arzneimitteln ersetzen weder Packungsbeilage noch Tierarzt oder
  Bienensachverständige. Die Regeln (Bestandsbuch, Meldungen) sind für Deutschland gedacht, teils für NRW.
  **Faulbrut-Verdacht ist anzeigepflichtig** – immer das Veterinäramt anrufen.
- Kein Produkt des Deutschen Imkerbundes (D.I.B.) und nicht mit ihm verbunden.

## Mitmachen

Fehler und Ideen bitte als [Issue](https://github.com/T3flon/hivewhisper/issues) melden – **ohne** Zugangsschlüssel,
Server-Adresse, Standorte oder Sicherungsdateien. Hinweise zum Code: [`ENTWICKLUNG.md`](ENTWICKLUNG.md).

## Herausgeber

HiveWhisper wird von [T3flon](https://github.com/T3flon) herausgegeben.

## Lizenz

Der Code steht unter der [MIT-Lizenz](LICENSE). Enthalten sind außerdem:

- Bienen-Grafik und daraus abgeleitete App-Symbole: [Twemoji](https://github.com/twitter/twemoji), © Twitter, Inc. und
  weitere, [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Schrift [Geist](https://github.com/vercel/geist-font), SIL Open Font License 1.1 (`imker-app/fonts/OFL.txt`)
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) von Kazuhiko Arase, MIT
