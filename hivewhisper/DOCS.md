# HiveWhisper

*[English below](#english)*

Du brauchst ein kostenloses [Tailscale](https://tailscale.com)-Konto. Tailscale verbindet dein Handy verschlüsselt mit
Home Assistant, auch unterwegs, ohne dass etwas im öffentlichen Internet steht.

## Einrichten

1. App installieren, **In der Seitenleiste anzeigen** einschalten und **Starten**.
2. **HiveWhisper** in der Seitenleiste öffnen und auf **Mit Tailscale verbinden** tippen. Es erscheint ein neues Gerät
   namens `hivewhisper` in deinem Tailscale-Konto. Fehlt dort noch HTTPS, zeigt die Seite, wo du es einschaltest.
3. Tailscale auf dem Handy installieren und mit **demselben Konto** anmelden.
4. Den angezeigten Code mit dem Handy scannen. In Chrome Menü ⋮ → **App installieren**.

Das Handy verbindet sich von selbst mit dem Server und arbeitet danach auch ohne Netz am Stand weiter.

**Empfohlen:** In der Tailscale-Verwaltung unter *Machines* beim Gerät `hivewhisper` **Disable key expiry** wählen. Sonst
verlangt Tailscale nach etwa einem halben Jahr eine neue Anmeldung; der Link dafür steht dann im Protokoll dieser App.

## Völker in Home Assistant anzeigen

Die Integration gibt es über [HACS](https://hacs.xyz): Repository `https://github.com/T3flon/hivewhisper`, Typ
„Integration“. Nach dem Neustart erkennt Home Assistant diese App selbst: **Einstellungen → Geräte & Dienste →
HiveWhisper gefunden → Hinzufügen**. Was dort steht, sieht jeder mit einem Zugang zu deinem Home Assistant.

## Einstellungen

| Einstellung | Bedeutung |
|---|---|
| Spracherkennung | `disabled` = aus, `base` = schnell, `small` = genauer, aber langsamer. Danach in HiveWhisper unter Mehr → Einstellungen → Spracherkennung „Auto“ oder „Server“ wählen |
| Nur diese Geräte zulassen | Tailscale-Adressen, je Gerät IPv4 und IPv6. Leer = alle Geräte in deinem Tailscale-Netz |
| Zugangsschlüssel zeigen | Nur nötig, wenn ein Gerät nach dem Schlüssel fragt. Danach wieder ausschalten |

Wer mit deinem Tailscale-Konto angemeldet ist, kommt ohne Eingabe an die Daten.

## Sicherung

Die Sicherung von Home Assistant enthält alle Daten von HiveWhisper. Dafür hält sie die App kurz an. Zusätzlich sichert
die App jede Nacht um 03:15 selbst und hebt 14 Stände auf. In der Sicherung stehen auch die Zugangsschlüssel und die
Tailscale-Anmeldung: verschlüsselt aufbewahren und nicht weitergeben.

## Gut zu wissen

- Die KI für längere Nachrichten ist hier nicht dabei. Sie braucht einen eigenen Server, siehe
  [Anleitung](https://github.com/T3flon/hivewhisper/blob/main/pi-server/README.md).
- Privates Hobbyprojekt ohne Gewähr. Fehler bitte als [Issue](https://github.com/T3flon/hivewhisper/issues) melden,
  ohne Schlüssel, Adressen und Anmeldelinks aus dem Protokoll.

---

## English

You need a free [Tailscale](https://tailscale.com) account. Tailscale connects your phone to Home Assistant over an
encrypted link, also when you are away, without putting anything on the public internet.

### Set-up

1. Install the app, turn on **Show in sidebar** and press **Start**.
2. Open **HiveWhisper** in the sidebar and tap **Connect to Tailscale**. A new device called `hivewhisper` appears in your
   Tailscale account. If HTTPS is not enabled there yet, the page shows you where to turn it on.
3. Install Tailscale on your phone and sign in with **the same account**.
4. Scan the code with your phone. In Chrome open the ⋮ menu → **Install app**.

The phone connects to the server by itself and then keeps working without a network at the apiary.

**Recommended:** in the Tailscale admin console, open *Machines* and choose **Disable key expiry** for `hivewhisper`.
Otherwise Tailscale asks for a new sign-in after about half a year; the link for it is then in the log of this app.

### Colonies in Home Assistant

Install the integration through [HACS](https://hacs.xyz): repository `https://github.com/T3flon/hivewhisper`, type
“Integration”. After a restart Home Assistant finds this app by itself: **Settings → Devices & services → HiveWhisper
found → Add**. Anyone with access to your Home Assistant can see what is shown there.

### Options

- **Speech recognition:** English and German, following the language of the app. `disabled`, `base` (fast) or `small` (more accurate, slower).
- **Allow only these devices:** Tailscale addresses, IPv4 and IPv6 for each device. Empty = every device in your network.
- **Show the access key:** only needed when a device asks for the key. Turn it off again afterwards.

Anyone signed in with your Tailscale account can open the data without entering a key.

### Backups

Home Assistant backups contain all HiveWhisper data; the app stops briefly while they run. The app also makes its own
backup every night at 03:15 and keeps 14 of them. Backups include the access keys and the Tailscale sign-in: keep them
encrypted and do not share them.
