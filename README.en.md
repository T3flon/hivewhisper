# HiveWhisper

*[Deutsche Anleitung](README.md)*

Digital hive records for beekeepers: colonies, inspections, varroa, treatments, feeding and harvests – by tapping or
by voice, even offline at the apiary. It runs on your own small server at home; your data stays with you.

The app follows your browser's language and can be switched under **More → Settings → Display**.

> **What is not in English yet:** the server scripts, some server messages, a few texts of the Android wrapper and
> the detailed guides are in German. Voice commands understand everyday beekeeping English; what the app does not
> recognise stays visible as a note.

## What the app can do

- **A record for every colony** with inspections, weight, queen, feeding, harvest and tasks
- **Speak instead of typing**
- **Varroa traffic light** with recommendations, and a **treatment register** for veterinary medicines (print and CSV)
- **Apiary rounds**, splits, moving colonies, QR labels for the hives, weather per apiary (optional)
- **Sync** between phone and PC, and a **backup** every night
- Optional: **speech recognition and AI on your own server**, an **Android app**, and sensors in **Home Assistant**

## Try it first

Without a server and without installing anything, on any computer with Python 3:

```bash
git clone https://github.com/T3flon/hivewhisper.git
cd hivewhisper
python3 -m http.server -d imker-app 8000
```

Then open `http://localhost:8000` and tap **“View sample data”**. The data stays in that browser only.

## The easiest way: as an app in Home Assistant

For Home Assistant OS on a Raspberry Pi or mini PC (64-bit). The app includes the server, encrypted access through
[Tailscale](https://tailscale.com) and optional speech recognition (English and German). No terminal needed.

1. Add the repository: [![Add the repository to Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FT3flon%2Fhivewhisper)
2. Install **HiveWhisper**, start it and open it from the sidebar. The page guides you through the rest.

Guide: [`hivewhisper/DOCS.md`](hivewhisper/DOCS.md#english). The app is new and still marked as “experimental”.

If you run Home Assistant as a plain Docker container, apps are not available there. Set up the server as described in the
next section instead.

**Show colonies and tasks in Home Assistant** (works with either way) through [HACS](https://hacs.xyz): [![Open the repository in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=T3flon&repository=hivewhisper&category=integration)

## Set up the server yourself

You need a computer that is always on (a mini PC with Debian or a Raspberry Pi with 64-bit Raspberry Pi OS) and a free
[Tailscale](https://tailscale.com) account. Tailscale connects your phone to the server with encryption, without
exposing the server to the internet.

1. **Install the server**

   ```bash
   sudo apt install -y git
   git clone https://github.com/T3flon/hivewhisper.git
   cd hivewhisper
   sudo ./pi-server/install.sh
   ```

   At the end the script (in German) prints the **access key**. To see it again: `sudo cat /etc/imker-app/token`.
   It runs with administrator rights – read it first, as with any script from the internet.

2. **Make the server reachable through Tailscale**

   [Install Tailscale](https://tailscale.com/download), turn on “MagicDNS” and “HTTPS Certificates” under *DNS* in the
   Tailscale admin console, then:

   ```bash
   sudo tailscale up
   sudo tailscale serve --bg 8080
   tailscale serve status        # must show “tailnet only”
   ```

   **Never use `tailscale funnel`** – it would put the server on the public internet.

3. **Connect your phone**

   Install Tailscale on the phone and sign in with the same account. In Chrome open
   `https://<server-name>.<your-tailnet>.ts.net`, then menu ⋮ → **“Install app”**. **More → Data** shows whether the
   app is connected; if not, enter the address and access key there.

4. **Enter your details**

   **More → Settings:** name and address of your beekeeping business (they appear in the treatment register) and the
   number of your veterinary office.

> Anyone signed in to your tailnet with your account gets to the data without entering a key. To allow only certain
> devices, see [`pi-server/README.md`](pi-server/README.md) (German), “Nur bestimmte Geräte zulassen”.

## Optional extras

| What | Command or guide (German) | Good to know |
|---|---|---|
| Speech recognition on the server | `sudo ./pi-server/whisper-installieren.sh small` | English and German; recordings do not leave your network |
| AI for longer messages | `sudo ./pi-server/ki-installieren.sh` | English and German; mini PC with 16 GB of memory, too slow on a Raspberry Pi |
| Android app with reminders and widget | [`android-app/README.md`](android-app/README.md) | You build it yourself; it contains your server's address |
| Sensors in Home Assistant | [`pi-server/README.md`](pi-server/README.md), “Home Assistant” | Only displays data, changes nothing |

## Privacy

The app sends nothing to the developer. Data only goes out if you turn it on: weather (rounded apiary coordinates to
open-meteo.com) and the browser's speech recognition (Chrome: Google, Safari: Apple), unless your own server does it.

## Please note

- A private hobby project, **without warranty** and without any promise of support. Make your own backups.
- Advice on varroa, diseases and medicines replaces neither the package leaflet nor a vet or bee inspector.
  **Seasons, thresholds, medicines and legal rules are those of Germany** – check what applies where you live.
- Suspected **American foulbrood is notifiable** in Germany and many other countries: always call the authority in charge.
- Not a product of the German Beekeepers' Association (D.I.B.) and not connected with it.

## Contributing

Please report bugs, ideas and awkward translations as an [issue](https://github.com/T3flon/hivewhisper/issues) – **without**
access keys, server addresses, locations or backup files. All English texts are in
[`imker-app/js/en.js`](imker-app/js/en.js).

## Publisher

HiveWhisper is published by [T3flon](https://github.com/T3flon).

## License

[MIT](LICENSE). Also included:

- Bee graphic and the app icons made from it: [Twemoji](https://github.com/twitter/twemoji), © Twitter, Inc. and
  others, [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- [Geist](https://github.com/vercel/geist-font) font, SIL Open Font License 1.1 (`imker-app/fonts/OFL.txt`)
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase, MIT
