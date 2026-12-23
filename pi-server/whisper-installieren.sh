#!/usr/bin/env bash
# Optional: Spracherkennung mit Whisper (whisper.cpp) auf dem eigenen Server
# (z. B. Mini-PC oder Raspberry Pi 5).
#
# Damit funktionieren Sprachbefehle auch in Browsern ohne eingebaute Spracherkennung
# (z. B. Firefox), und keine Sprachaufnahme verlässt dein Netz.
#
#   sudo ./pi-server/whisper-installieren.sh          # Modell "base" (schnell, ~150 MB)
#   sudo ./pi-server/whisper-installieren.sh small    # Modell "small" (genauer, ~470 MB, langsamer)
#
# Geholt wird ein fester, geprüfter Stand von whisper.cpp; übersetzt und geladen wird als
# Benutzer "nobody", root kopiert nur das fertige Programm und das geprüfte Modell nach /opt.
set -euo pipefail
umask 022

if [[ ${EUID} -ne 0 ]]; then
  echo "Bitte mit sudo ausführen: sudo ./pi-server/whisper-installieren.sh" >&2
  exit 1
fi

# Vor einem Wechsel: Release-Notes lesen, Tag und Commit selbst prüfen
# (git ls-remote --tags https://github.com/ggml-org/whisper.cpp.git)
WHISPER_VERSION=v1.9.6
WHISPER_COMMIT=96ec4d9823e9d0211944172da35f9f29134af990
# Modelle aus huggingface.co/ggerganov/whisper.cpp, fester Stand; SHA-256 laut Hugging Face (LFS)
MODELL_STAND=5359861c739e955e79d9a303bcbc70fb988958b1

MODELL="${1:-base}"
case "${MODELL}" in
  tiny) MODELL_SHA256=be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21 ;;
  base) MODELL_SHA256=60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe ;;
  small) MODELL_SHA256=1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b ;;
  medium) MODELL_SHA256=6c14d5adee5f86394037b4e4e8b59f1673b6cee10e3cf0b11bbdbee79c156208 ;;
  *) echo "Unbekanntes Modell '${MODELL}'. Erlaubt: tiny, base, small, medium" >&2; exit 1 ;;
esac

ZIEL=/opt/whisper.cpp
ENVDATEI=/etc/imker-app/imker.env
TOKENDATEI=/etc/imker-app/token
DROPIN=/etc/systemd/system/imker-app.service.d/whisper-speicher.conf
BAUER=nobody
if [[ ! -f "${ENVDATEI}" ]] || ! id imker &>/dev/null; then
  echo "Bitte zuerst den Server installieren: sudo ./pi-server/install.sh" >&2
  exit 1
fi
id "${BAUER}" &>/dev/null || { echo "Benutzer ${BAUER} fehlt." >&2; exit 1; }

echo "==> Pakete installieren (git, cmake, Compiler, ffmpeg, curl)"
apt-get update
apt-get install -y git cmake build-essential ffmpeg curl ca-certificates

ARBEIT="$(mktemp -d /var/tmp/imker-whisper.XXXXXX)"
trap 'rm -rf "${ARBEIT}"' EXIT
GRUPPE="$(id -gn "${BAUER}")"
chown "${BAUER}:${GRUPPE}" "${ARBEIT}"
chmod 755 "${ARBEIT}"
als_bauer() {
  runuser -u "${BAUER}" -- env HOME="${ARBEIT}" GIT_CONFIG_NOSYSTEM=1 "$@"
}

echo "==> whisper.cpp ${WHISPER_VERSION} holen"
als_bauer git -c advice.detachedHead=false clone --quiet --depth 1 --branch "${WHISPER_VERSION}" \
  https://github.com/ggml-org/whisper.cpp.git "${ARBEIT}/quelle"
STAND="$(als_bauer git -C "${ARBEIT}/quelle" rev-parse HEAD)"
if [[ "${STAND}" != "${WHISPER_COMMIT}" ]]; then
  echo "FEHLER: ${WHISPER_VERSION} zeigt auf ${STAND}, erwartet ${WHISPER_COMMIT} – Abbruch." >&2
  exit 1
fi

echo "==> Übersetzen als ${BAUER} (dauert je nach Rechner einige Minuten)"
als_bauer cmake -S "${ARBEIT}/quelle" -B "${ARBEIT}/bau" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
  -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF
KERNE="$(nproc)"
als_bauer cmake --build "${ARBEIT}/bau" -j"${KERNE}" --config Release --target whisper-cli

echo "==> Modell '${MODELL}' laden und prüfen"
install -d -m 755 -o root -g root "${ZIEL}" "${ZIEL}/bin" "${ZIEL}/models"
MODELLDATEI="${ZIEL}/models/ggml-${MODELL}.bin"
if [[ -f "${MODELLDATEI}" && ! -L "${MODELLDATEI}" ]] &&
  echo "${MODELL_SHA256}  ${MODELLDATEI}" | sha256sum -c --quiet - >/dev/null 2>&1; then
  echo "    vorhandenes Modell ist in Ordnung"
else
  als_bauer curl -fL --proto '=https' --proto-redir '=https' --retry 3 -o "${ARBEIT}/modell.bin" \
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/${MODELL_STAND}/ggml-${MODELL}.bin"
  # Erst die Kopie gehört root, dann wird geprüft: nobody kann sie danach nicht mehr tauschen
  NEU="${ZIEL}/models/.ggml-${MODELL}.bin.neu"
  install -m 644 -o root -g root "${ARBEIT}/modell.bin" "${NEU}"
  if ! echo "${MODELL_SHA256}  ${NEU}" | sha256sum -c --quiet - >/dev/null 2>&1; then
    rm -f "${NEU}"
    echo "FEHLER: Prüfsumme des Modells stimmt nicht – Abbruch." >&2
    exit 1
  fi
  mv -f "${NEU}" "${MODELLDATEI}"
fi

echo "==> Programm nach ${ZIEL}/bin kopieren"
install -m 755 -o root -g root "${ARBEIT}/bau/bin/whisper-cli" "${ZIEL}/bin/whisper-cli.neu"
mv -f "${ZIEL}/bin/whisper-cli.neu" "${ZIEL}/bin/whisper-cli"
printf '%s %s\n' "${WHISPER_VERSION}" "${WHISPER_COMMIT}" > "${ZIEL}/VERSION"
CLI="${ZIEL}/bin/whisper-cli"
PROBE="${ARBEIT}/quelle/samples/jfk.wav"

echo "==> Probelauf als imker"
runuser -u imker -- "${CLI}" -m "${MODELLDATEI}" -l en -nt -np -t 4 -f "${PROBE}"
echo

echo "==> Server konfigurieren"
BEFEHL="${CLI} -m ${MODELLDATEI} -l de -nt -np -t 4 -f {datei}"
sed -i '/^#\{0,1\} *IMKER_STT_CMD=/d' "${ENVDATEI}"
echo "IMKER_STT_CMD=${BEFEHL}" >> "${ENVDATEI}"
if [[ "${MODELL}" == medium ]]; then
  # "medium" braucht gut 2 GB, mehr als die Grenze in imker-app.service
  install -d -m 755 "$(dirname "${DROPIN}")"
  printf '[Service]\nMemoryMax=3G\n' > "${DROPIN}"
else
  rm -f "${DROPIN}"
fi
systemctl daemon-reload
systemctl restart imker-app.service

echo "==> Probe über den Dienst (gleiche Abschottung wie im Betrieb)"
PORT="$(sed -n 's/^[[:space:]]*IMKER_PORT=//p' "${ENVDATEI}" | tail -n 1)"
for _ in 1 2 3 4 5 6 7 8 9 10; do
  curl -fs -o /dev/null "http://127.0.0.1:${PORT:-8080}/api/status" && break
  sleep 1
done
# Schlüssel über stdin an curl, nicht über die Kommandozeile
SCHLUESSEL="$(tr -d '[:space:]' < "${TOKENDATEI}")"
if printf 'header = "Authorization: Bearer %s"\n' "${SCHLUESSEL}" |
  curl -fs --max-time 180 -K - -H "Content-Type: audio/wav" --data-binary "@${PROBE}" \
    "http://127.0.0.1:${PORT:-8080}/api/sprache" > "${ARBEIT}/antwort.json"; then
  echo "    Antwort: $(< "${ARBEIT}/antwort.json")"
else
  echo "WARNUNG: Die Spracherkennung im Dienst antwortet nicht. Details: sudo journalctl -u imker-app -n 50" >&2
  echo "         (README, Abschnitt 4: Hinweise zur Abschottung)" >&2
fi
unset SCHLUESSEL

if [[ -d "${ZIEL}/.git" ]]; then
  echo "==> Alten git-Stand in ${ZIEL} aufräumen (Modelle bleiben)"
  find "${ZIEL}" -mindepth 1 -maxdepth 1 ! -name bin ! -name models ! -name VERSION -exec rm -rf {} +
fi

cat <<EOF

------------------------------------------------------------------
 Spracherkennung eingerichtet (whisper.cpp ${WHISPER_VERSION}, Modell: ${MODELL}).
 In der App: Mehr → Einstellungen → Spracherkennung → "Server" (Whisper)
 oder "Auto" (nutzt den Server, wenn der Browser selbst keine hat).
------------------------------------------------------------------
EOF
