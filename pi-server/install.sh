#!/usr/bin/env bash
# Installiert bzw. aktualisiert den Imker-App-Server auf dem eigenen Server
# (z. B. Mini-PC mit Debian oder Raspberry Pi 5).
#
#   git clone https://github.com/T3flon/hivewhisper.git
#   cd hivewhisper
#   sudo ./pi-server/install.sh
#   sudo ./pi-server/install.sh --ki        # dazu die KI-Deutung (ki-installieren.sh, eingestelltes Modell bzw. 9b)
#   sudo ./pi-server/install.sh --ki=4b     # … mit dem kleineren, schnelleren Modell (auch --ki=9b, --ki=7b)
#
# Update: Das Skript läuft als root. Vorher als normaler Benutzer (nie "sudo git")
# die Änderungen holen und lesen, erst dann ausführen (README, Abschnitt „Update“).
# Zugangsschlüssel, Konfiguration und Daten bleiben dabei erhalten.
set -euo pipefail
umask 022

if [[ ${EUID} -ne 0 ]]; then
  echo "Bitte mit sudo ausführen: sudo ./pi-server/install.sh" >&2
  exit 1
fi

KI=""
for ARG in "$@"; do
  case "${ARG}" in
    --ki) KI=standard ;;
    --ki=9b | --ki=4b | --ki=7b) KI="${ARG#--ki=}" ;;
    *) echo "Unbekannte Option '${ARG}'. Erlaubt: --ki, --ki=9b, --ki=4b, --ki=7b" >&2; exit 1 ;;
  esac
done

QUELLE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ZIEL=/opt/imker-app
DATEN=/var/lib/imker-app
KONF=/etc/imker-app
ENVDATEI="${KONF}/imker.env"
TOKENDATEI="${KONF}/token"
LESEDATEI="${KONF}/lese-token"
PORT=8080

fehler() {
  echo "FEHLER: $*" >&2
  exit 1
}

# Liest den letzten Wert einer Variablen aus imker.env (ohne Anführungszeichen)
wert() {
  local w
  w="$(sed -n "s/^[[:space:]]*$1=//p" "${ENVDATEI}" | tail -n 1)"
  w="${w%\"}"
  w="${w#\"}"
  printf '%s' "${w}"
}

schluessel_schreiben() {
  # printf ist eingebaut: der Schlüssel taucht nicht in der Prozessliste auf
  (umask 077 && printf '%s\n' "$1" > "${TOKENDATEI}.neu")
  chown root:root "${TOKENDATEI}.neu"
  chmod 600 "${TOKENDATEI}.neu"
  mv -f "${TOKENDATEI}.neu" "${TOKENDATEI}"
}

echo "==> Prüfe Python 3"
if ! command -v python3 >/dev/null; then
  apt-get update && apt-get install -y python3
fi
python3 - <<'PY'
import sqlite3, sys
if sys.version_info < (3, 9):
    sys.exit("Python 3.9 oder neuer wird benötigt.")
sqlite3.connect(":memory:").execute("select json_extract('{\"a\":1}', '$.a')")
PY

for datei in "${QUELLE}/pi-server/server.py" "${QUELLE}/pi-server/systemd/"*; do
  [[ -L "${datei}" ]] && fehler "${datei} ist ein symbolischer Link – Abbruch."
done

echo "==> Dienstkonto und Ordner"
if id imker &>/dev/null; then
  # Nur ein Systemkonto ohne Login darf der Dienst sein, kein Mensch-Konto mit sudo & Co.
  UID_MIN="$(awk '$1 == "UID_MIN" {print $2}' /etc/login.defs 2>/dev/null || true)"
  KONTO_UID="$(id -u imker)"
  KONTO_SHELL="$(getent passwd imker | cut -d: -f7)"
  if (( KONTO_UID < 1 || KONTO_UID >= ${UID_MIN:-1000} )) || [[ ! ${KONTO_SHELL} =~ ^(/usr/sbin/nologin|/sbin/nologin|/usr/bin/false|/bin/false)$ ]]; then
    fehler "Es gibt schon einen normalen Benutzer 'imker' (UID ${KONTO_UID}, Shell ${KONTO_SHELL}). Der darf nicht das Dienstkonto sein."
  fi
  getent group imker >/dev/null || fehler "Die Gruppe 'imker' fehlt."
else
  useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin imker
fi
install -d -m 755 "${ZIEL}"
install -d -m 750 -o imker -g imker "${DATEN}"
# Unterordner als imker selbst anlegen: root folgt keinem Link in einem Ordner, den der Dienst beschreiben darf
[[ -L "${DATEN}/sicherungen" ]] && fehler "${DATEN}/sicherungen ist ein symbolischer Link – bitte prüfen (README, 'Prüfen nach dem Update')."
runuser -u imker -- mkdir -p -m 750 "${DATEN}/sicherungen"
install -d -m 755 "${KONF}"

NEUER_TOKEN=""
if [[ ! -f "${ENVDATEI}" ]]; then
  echo "==> Konfiguration anlegen"
  (umask 077 && cat > "${ENVDATEI}" <<EOF
# Konfiguration des Imker-App-Servers – nach Änderungen: sudo systemctl restart imker-app
# Der Zugangsschlüssel steht in ${TOKENDATEI} (anzeigen: sudo cat ${TOKENDATEI}).
IMKER_NAME=Imker-Server
# Nur auf diesem Rechner erreichbar; Handy und PC kommen über "tailscale serve" (HTTPS).
# Zugriff aus dem Heimnetz nur bewusst freigeben, siehe README „Zugriff im Heimnetz“.
IMKER_HOST=127.0.0.1
IMKER_PORT=${PORT}
IMKER_DB=${DATEN}/imker.db
IMKER_APP_DIR=${ZIEL}/imker-app
IMKER_BACKUP_DIR=${DATEN}/sicherungen
IMKER_BACKUP_BEHALTEN=30
# Fremde Web-Adressen, von denen die App den Server ansprechen darf. Leer = nur die App vom Server selbst.
# Nicht empfohlen: eine Adresse, unter der auch WordPress läuft (gleicher Origin, siehe README).
IMKER_CORS=
# Nur diese Geräte dürfen über Tailscale herein (Tailscale-Adressen mit Komma, IPv4 und IPv6; leer = alle im Tailnet):
# IMKER_GERAETE=
# Spracherkennung mit Whisper – wird von whisper-installieren.sh gesetzt:
# IMKER_STT_CMD=/opt/whisper.cpp/bin/whisper-cli -m /opt/whisper.cpp/models/ggml-base.bin -l de -nt -np -t 4 -f {datei}
# Fachwörter für whisper-cli (--prompt); ohne Angabe ein eingebautes Imker-Vokabular, leer = aus:
# IMKER_STT_PROMPT=
# KI-Deutung mit lokalem Sprachmodell – wird von ki-installieren.sh gesetzt (nur 127.0.0.1 oder [::1]):
# IMKER_KI_URL=http://127.0.0.1:<KI_PORT aus ki.env>
EOF
  )
fi
chown root:imker "${ENVDATEI}"
chmod 640 "${ENVDATEI}"

echo "==> Zugangsschlüssel"
# Ältere Installationen haben IMKER_TOKEN in imker.env; der Wert gilt (wie bisher) und zieht in die Schlüsseldatei um.
ALT_TOKEN="$(wert IMKER_TOKEN)"
if [[ -n "${ALT_TOKEN}" ]]; then
  KANDIDAT="${ALT_TOKEN}"
elif [[ -s "${TOKENDATEI}" ]]; then
  KANDIDAT="$(tr -d '[:space:]' < "${TOKENDATEI}")"
else
  KANDIDAT=""
fi
if [[ -n "${KANDIDAT}" && ${#KANDIDAT} -lt 32 ]]; then
  echo "FEHLER: Der Zugangsschlüssel ist kürzer als 32 Zeichen – der neue Server startet damit nicht." >&2
  echo "        Neuen erzeugen und danach auf allen Geräten eintragen:" >&2
  echo "          sudo sh -c 'umask 077; python3 /opt/imker-app/server.py schluessel > ${TOKENDATEI}'" >&2
  echo "          sudo sed -i '/^[[:space:]]*IMKER_TOKEN=/d' ${ENVDATEI}" >&2
  echo "        Dann dieses Skript erneut ausführen. Konfiguration und App sind unverändert." >&2
  exit 1
fi
if [[ -n "${ALT_TOKEN}" ]]; then
  echo "    zieht aus ${ENVDATEI} nach ${TOKENDATEI} um (Wert bleibt gleich)"
  schluessel_schreiben "${ALT_TOKEN}"
  sed -i '/^[[:space:]]*IMKER_TOKEN=/d' "${ENVDATEI}"
  grep -q "^# Der Zugangsschlüssel steht in" "${ENVDATEI}" ||
    echo "# Der Zugangsschlüssel steht in ${TOKENDATEI} (anzeigen: sudo cat ${TOKENDATEI})." >> "${ENVDATEI}"
elif [[ ! -s "${TOKENDATEI}" ]]; then
  echo "    wird neu erzeugt"
  NEUER_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
  schluessel_schreiben "${NEUER_TOKEN}"
else
  chown root:root "${TOKENDATEI}"
  chmod 600 "${TOKENDATEI}"
fi
unset ALT_TOKEN KANDIDAT
# Leseschlüssel für Anzeigen wie Home Assistant: öffnet nur /api/uebersicht. Die Datei muss es geben (LoadCredential).
if [[ ! -s "${LESEDATEI}" ]]; then
  echo "    Leseschlüssel wird neu erzeugt (${LESEDATEI})"
  (umask 077 && python3 -c 'import secrets; print(secrets.token_urlsafe(32))' > "${LESEDATEI}.neu")
  mv -f "${LESEDATEI}.neu" "${LESEDATEI}"
fi
chown root:root "${LESEDATEI}"
chmod 600 "${LESEDATEI}"
if grep -Eq '^[[:space:]]*IMKER_TOKEN_FILE=' "${ENVDATEI}"; then
  echo "WARNUNG: ${ENVDATEI} setzt IMKER_TOKEN_FILE selbst – der Dienst liest dann nicht ${TOKENDATEI}."
fi

echo "==> App und Server nach ${ZIEL} kopieren"
rm -rf "${ZIEL}/imker-app.neu"
cp -R --no-preserve=all "${QUELLE}/imker-app" "${ZIEL}/imker-app.neu"
# Geprüft wird die Kopie (gehört root), nicht der Klon: keine Symlinks, die aus dem App-Ordner zeigen
LINKS="$(find "${ZIEL}/imker-app.neu" -type l -print -quit)"
if [[ -n "${LINKS}" ]]; then
  rm -rf "${ZIEL}/imker-app.neu"
  fehler "${QUELLE}/imker-app enthält symbolische Links – Abbruch, es wurde nichts ersetzt."
fi
chown -R root:root "${ZIEL}/imker-app.neu"
chmod -R u=rwX,go=rX "${ZIEL}/imker-app.neu"
rm -rf "${ZIEL}/imker-app"
mv "${ZIEL}/imker-app.neu" "${ZIEL}/imker-app"
install -m 755 -o root -g root "${QUELLE}/pi-server/server.py" "${ZIEL}/server.py"

HOST="$(wert IMKER_HOST)"
case "${HOST:-127.0.0.1}" in
  127.0.0.1 | localhost | ::1) ;;
  *)
    echo "HINWEIS: In ${ENVDATEI} steht IMKER_HOST=${HOST}. Der Dienst nimmt trotzdem nur Verbindungen"
    echo "         von diesem Rechner an, bis der Heimnetz-Zugriff per Drop-in freigegeben ist (README,"
    echo "         'Zugriff im Heimnetz'). Empfohlen: IMKER_HOST=127.0.0.1 und Zugriff über 'tailscale serve'."
    ;;
esac

echo "==> systemd-Dienste einrichten"
install -m 644 "${QUELLE}/pi-server/systemd/imker-app.service" /etc/systemd/system/imker-app.service
install -m 644 "${QUELLE}/pi-server/systemd/imker-backup.service" /etc/systemd/system/imker-backup.service
install -m 644 "${QUELLE}/pi-server/systemd/imker-backup.timer" /etc/systemd/system/imker-backup.timer
# Ist die KI eingerichtet (ki-installieren.sh), kommen Änderungen an ihrem Dienst (z. B. Grenze der Denkphase) mit
KI_DIENST_NEU=0
if [[ -f /etc/systemd/system/imker-ki.service && ! -L "${QUELLE}/pi-server/systemd/imker-ki.service" ]] \
    && ! cmp -s "${QUELLE}/pi-server/systemd/imker-ki.service" /etc/systemd/system/imker-ki.service; then
  install -m 644 "${QUELLE}/pi-server/systemd/imker-ki.service" /etc/systemd/system/imker-ki.service
  KI_DIENST_NEU=1
fi
systemctl daemon-reload
if (( KI_DIENST_NEU )) && systemctl is-enabled --quiet imker-ki.service 2>/dev/null; then
  echo "==> KI-Dienst (imker-ki) mit neuen Einstellungen neu starten"
  systemctl restart imker-ki.service || echo "WARNUNG: imker-ki startet nicht – sudo journalctl -u imker-ki -n 50" >&2
fi
systemctl enable --now imker-backup.timer >/dev/null
systemctl enable imker-app.service >/dev/null
systemctl restart imker-app.service
sleep 2

if systemctl is-active --quiet imker-app.service; then
  STATUS="läuft"
else
  STATUS="NICHT gestartet – Details: sudo journalctl -u imker-app -n 50"
fi

if [[ -n "${NEUER_TOKEN}" ]]; then
  TOKEN_ZEILE="${NEUER_TOKEN}   (wird nur jetzt angezeigt)"
else
  TOKEN_ZEILE="unverändert – anzeigen mit: sudo cat ${TOKENDATEI}"
fi
cat <<EOF

------------------------------------------------------------------
 Imker-App-Server: ${STATUS}

 Lokaler Test:       curl -s http://127.0.0.1:${PORT}/api/status
 Zugangsschlüssel:   ${TOKEN_ZEILE}
 Leseschlüssel:      sudo cat ${LESEDATEI}   (nur Übersicht, z. B. für Home Assistant)
 Daten:              ${DATEN}/imker.db
 Sicherungen:        ${DATEN}/sicherungen (jede Nacht um 03:15)

 Zugriff von Handy und PC nur über HTTPS im eigenen Tailnet:
     curl -fsSL https://tailscale.com/install.sh | sh
     sudo tailscale up
     sudo tailscale serve --bg ${PORT}
     tailscale serve status      (muss "tailnet only" zeigen)
 NIEMALS "tailscale funnel" benutzen – das stellt die App ins öffentliche Internet.
 Danach in der App: Mehr → Daten → Adresse + Zugangsschlüssel eintragen.
 Anleitung: pi-server/README.md
------------------------------------------------------------------
EOF

# KI-Deutung: auf Wunsch (--ki) oder nach Rückfrage, wenn der Rechner genug Speicher hat.
# x86_64 mit 16 GB: 9b (gemessen am genauesten, README); weniger Speicher oder ARM: 4b oder keine KI
RAM_GB="$(awk '$1 == "MemTotal:" {printf "%d", $2 / 1024 / 1024 + 0.5}' /proc/meminfo)"
if [[ -z "${KI}" && -t 0 && ! -f /etc/systemd/system/imker-ki.service ]] && (( RAM_GB >= 8 )); then
  if [[ "$(uname -m)" == aarch64 ]]; then
    # Raspberry Pi & Co.: 9b und 7b brauchen dort mehr als 90 s je Deutung; wenn überhaupt, dann 4b
    if (( RAM_GB >= 12 )); then
      echo "Hinweis: Auf diesem ARM-Rechner (Raspberry Pi) ist die KI langsam – besser ohne KI oder nur mit dem Modell 4b."
      read -r -p "KI-Deutung mit dem kleinen Modell 4b einrichten (etwa 2,7 GB Download, README „KI auf dem Mini-PC“)? [j/N] " ANTWORT || true
      [[ ${ANTWORT:-} =~ ^[jJyY] ]] && KI=4b
    fi
  elif (( RAM_GB >= 15 )); then
    read -r -p "KI-Deutung mit lokalem Sprachmodell Qwen3.5-9B einrichten (etwa 5,7 GB Download, bis 10 GB Speicher, README „KI auf dem Mini-PC“)? [j/N] " ANTWORT || true
    [[ ${ANTWORT:-} =~ ^[jJyY] ]] && KI=9b
  else
    echo "Hinweis: Für das genaueste Modell 9b reicht der Speicher nicht (${RAM_GB} GB, 16 GB empfohlen) – nur 4b oder ohne KI."
    read -r -p "KI-Deutung mit dem kleinen Modell 4b einrichten (etwa 2,7 GB Download, README „KI auf dem Mini-PC“)? [j/N] " ANTWORT || true
    [[ ${ANTWORT:-} =~ ^[jJyY] ]] && KI=4b
  fi
fi
if [[ "${KI}" =~ ^(9b|7b)$ && "$(uname -m)" == aarch64 ]]; then
  echo "Hinweis: ${KI} auf einem ARM-Rechner (Raspberry Pi) braucht mehr als 90 s je Deutung; schneller: --ki=4b."
fi
if [[ "${KI}" == standard ]]; then
  "${QUELLE}/pi-server/ki-installieren.sh"
elif [[ -n "${KI}" ]]; then
  "${QUELLE}/pi-server/ki-installieren.sh" "${KI}"
fi
