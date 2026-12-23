#!/usr/bin/env bash
# Optional: lokales Sprachmodell (llama.cpp) für die KI-Deutung diktierter Texte (POST /api/deuten).
#
# Gedacht für einen Rechner mit 16 GB RAM ohne Grafikkarte (Mini-PC, x86_64 oder arm64).
# Kein Text verlässt dabei den Rechner.
#
#   sudo ./pi-server/ki-installieren.sh        # eingestelltes Modell behalten (ki.env), beim ersten Mal "9b"
#   sudo ./pi-server/ki-installieren.sh 9b     # Qwen3.5-9B, ~5,7 GB, am genauesten (Standard)
#   sudo ./pi-server/ki-installieren.sh 4b     # Qwen3.5-4B, ~2,7 GB, schneller, braucht weniger Speicher
#   sudo ./pi-server/ki-installieren.sh 7b     # Qwen2.5-7B-Instruct, ~4,7 GB (bisheriger Standard, Rückweg)
#   sudo ./pi-server/ki-installieren.sh aufraeumen   # andere Modelle als das eingestellte löschen
#   sudo ./pi-server/ki-installieren.sh aus    # KI abschalten (Dienst stoppen, IMKER_KI_URL entfernen)
#   sudo KI_PORT=8091 ./pi-server/ki-installieren.sh   # Port des llama-server selbst wählen
#
# Port: KI_PORT beim Aufruf, sonst der aus /etc/imker-app/ki.env, sonst 8081 – ist 8081 belegt
# (z. B. otbr-agent des Thread-Border-Routers), der nächste freie bis 8099. Geprüft wird vorher mit ss.
#
# Geholt wird ein fester, geprüfter Stand von llama.cpp (Tag und Commit); übersetzt und geladen wird als
# eigener Bau-Benutzer "imker-bau" (sonst läuft nichts unter ihm). Danach gehört die Bau-Ausgabe root,
# root prüft die Prüfsumme der Kopie und übernimmt nur das fertige Programm und die geprüften Modelldateien.
# llama-server verlangt einen API-Schlüssel (/etc/imker-ki/api-key, lesbar für root und imker-ki);
# imker-app bekommt ihn per LoadCredential wie den Zugangsschlüssel.
set -euo pipefail
umask 022

if [[ ${EUID} -ne 0 ]]; then
  echo "Bitte mit sudo ausführen: sudo ./pi-server/ki-installieren.sh" >&2
  exit 1
fi

# Vor einem Wechsel: Release-Notes lesen, Tag und Commit selbst prüfen
# (git ls-remote https://github.com/ggml-org/llama.cpp.git refs/tags/<tag>)
LLAMA_VERSION=v1.2.0
LLAMA_COMMIT=7b923e60af99239b876f33c192b736623ab573cf

# Modelle von Hugging Face, fester Stand (Commit des Modell-Repositorys); SHA-256 laut Hugging Face (LFS)
MODELLE="9b 4b 7b"
# HILFE_*: kleines Hilfsmodell derselben Familie für spekulatives Dekodieren (schlägt Token vor, das große Modell
# prüft sie; gleiche Antworten, auf dem Mini-PC gemessen 30–40 % schneller, README)
modell_daten() {
  HILFE_REPO="" HILFE_STAND="" HILFE_DATEI=""
  case "$1" in
  9b)
    # Apache-2.0; Qwen veröffentlicht für 3.5 kein GGUF, daher unsloth (auf dem Mini-PC gemessen, README)
    MODELL_REPO=unsloth/Qwen3.5-9B-GGUF
    MODELL_STAND=3885219b6810b007914f3a7950a8d1b469d598a5
    MODELL_NAME="Qwen3.5-9B Q4_K_M"
    MODELL_DATEIEN=(
      "Qwen3.5-9B-Q4_K_M.gguf 03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8"
    )
    HILFE_REPO=unsloth/Qwen3.5-0.8B-GGUF
    HILFE_STAND=6ab461498e2023f6e3c1baea90a8f0fe38ab64d0
    HILFE_DATEI="Qwen3.5-0.8B-Q4_K_M.gguf bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517"
    RAM_MIN_GB=14
    MODELL_GB=7
    ;;
  4b)
    # Apache-2.0 (Qwen2.5-3B steht dagegen unter einer Lizenz nur für nicht-kommerzielle Nutzung)
    MODELL_REPO=unsloth/Qwen3.5-4B-GGUF
    MODELL_STAND=e87f176479d0855a907a41277aca2f8ee7a09523
    MODELL_NAME="Qwen3.5-4B Q4_K_M"
    MODELL_DATEIEN=(
      "Qwen3.5-4B-Q4_K_M.gguf 00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4"
    )
    RAM_MIN_GB=8
    MODELL_GB=3
    ;;
  7b)
    # Apache-2.0; die offizielle Datei ist zweigeteilt, llama.cpp lädt den zweiten Teil selbst nach
    MODELL_REPO=Qwen/Qwen2.5-7B-Instruct-GGUF
    MODELL_STAND=bb5d59e06d9551d752d08b292a50eb208b07ab1f
    MODELL_NAME="Qwen2.5-7B-Instruct Q4_K_M"
    MODELL_DATEIEN=(
      "qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf dfce12e3862a5283ccfb88221b48480e58745165de856439950d0f22590580db"
      "qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf 539cf93f78e887edea1c04e2d7d8cdaca9d01dae9c9025bcb8accbe29df3d72a"
    )
    RAM_MIN_GB=12
    MODELL_GB=5
    ;;
  *) return 1 ;;
  esac
}

ZIEL=/opt/llama.cpp
ENVDATEI=/etc/imker-app/imker.env
KIENV=/etc/imker-app/ki.env
TOKENDATEI=/etc/imker-app/token
SCHLUESSELDIR=/etc/imker-ki
KISCHLUESSEL=${SCHLUESSELDIR}/api-key
DROPIN=/etc/systemd/system/imker-app.service.d/ki-schluessel.conf
QUELLE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
KI_PORT_WUNSCH="${KI_PORT:-}"
KI_KONTEXT=8192
BAUER=imker-bau
BAU_GB=3
if [[ ! -f "${ENVDATEI}" ]] || ! id imker &>/dev/null; then
  echo "Bitte zuerst den Server installieren: sudo ./pi-server/install.sh" >&2
  exit 1
fi
APP_PORT="$(sed -n 's/^[[:space:]]*IMKER_PORT=//p' "${ENVDATEI}" | tail -n 1)"
APP_PORT=${APP_PORT:-8080}

# Wert aus der vorhandenen ki.env (nur lesen, nicht ausführen)
ki_env() {
  [[ -f "${KIENV}" && ! -L "${KIENV}" ]] || return 0
  sed -n "s/^$1=//p" "${KIENV}" | tail -n 1
}
# Kürzel des Modells, das ki.env einstellt (leer: keins oder keins aus der Liste)
modell_aus_ki_env() {
  local datei m
  datei="$(basename "$(ki_env KI_MODELL)")"
  for m in ${MODELLE}; do
    modell_daten "${m}"
    if [[ ${datei} == "${MODELL_DATEIEN[0]%% *}" ]]; then
      echo "${m}"
      return 0
    fi
  done
}
# Lauscht schon ein Programm auf dem Port (an irgendeiner Adresse)? Ohne Antwort von ss gilt er als belegt.
port_frei() {
  local liste
  liste="$(ss -Htln)" || return 2
  ! awk -v p=":$1" 'substr($4, length($4) - length(p) + 1) == p {f = 1} END {exit !f}' <<<"${liste}"
}
port_nutzer() {
  { ss -Htlnp | awk -v p=":$1" 'substr($4, length($4) - length(p) + 1) == p {print $NF}' |
    sed -n 's/^users:(("\([^"]*\)".*/\1/p' | head -n 1; } 2>/dev/null || true
}
freier_port() {
  local p
  for p in $(seq 8081 8099); do
    if (( p != $1 )) && port_frei "${p}"; then echo "${p}"; return 0; fi
  done
  return 1
}
# $1 KI_PORT beim Aufruf, $2 Port aus ki.env, $3 1 = imker-ki läuft (hält den bisherigen Port selbst), $4 Port der App
ki_port_waehlen() {
  local wunsch=$1 bisher=$2 eigen=$3 app=$4 p wer
  for p in "${wunsch}" "${bisher}"; do
    [[ -n ${p} ]] || continue
    if [[ ! ${p} =~ ^[1-9][0-9]{3,4}$ ]] || (( p > 65535 || p == app )); then
      echo "FEHLER: KI_PORT=${p} geht nicht (1000–65535, nicht der Port der App ${app})." >&2
      return 1
    fi
    if [[ ${p} == "${bisher}" && ${eigen} == 1 ]] || port_frei "${p}"; then
      echo "${p}"
      return 0
    fi
    wer="$(port_nutzer "${p}")"
    echo "FEHLER: Port ${p} ist schon belegt${wer:+ (von ${wer})}. Einen freien Port wählen, z. B.:" >&2
    echo "        sudo KI_PORT=$(freier_port "${app}" || echo '<port>') ./pi-server/ki-installieren.sh   (belegt: sudo ss -tlnp)" >&2
    return 1
  done
  if ! p="$(freier_port "${app}")"; then
    echo "FEHLER: Zwischen 8081 und 8099 ist kein Port frei. Einen wählen: sudo KI_PORT=<port> ./pi-server/ki-installieren.sh" >&2
    return 1
  fi
  if (( p != 8081 )); then
    wer="$(port_nutzer 8081)"
    echo "    Port 8081 ist belegt${wer:+ (von ${wer})}, llama-server bekommt Port ${p}." >&2
  fi
  echo "${p}"
}

# Ohne Angabe bleibt das eingestellte Modell; nur beim ersten Mal (keine ki.env) gilt "9b"
MODELL="${1:-}"
AKTIV="$(modell_aus_ki_env)"
if [[ -z ${MODELL} ]]; then
  MODELL=${AKTIV:-9b}
  if [[ -z ${AKTIV} && -n "$(ki_env KI_MODELL)" ]]; then
    echo "FEHLER: ${KIENV} stellt $(basename "$(ki_env KI_MODELL)") ein, das kennt dieses Skript nicht." >&2
    echo "        Modell angeben: sudo ./pi-server/ki-installieren.sh 9b   (oder 4b, 7b)" >&2
    exit 1
  fi
  [[ -n ${AKTIV} ]] && echo "    Modell aus ${KIENV} beibehalten: ${MODELL}"
fi
case "${MODELL}" in
  aus | aufraeumen) ;;
  *) modell_daten "${MODELL}" || { echo "Unbekanntes Modell '${MODELL}'. Erlaubt: 9b, 4b, 7b, aufraeumen, aus" >&2; exit 1; } ;;
esac

if [[ "${MODELL}" == aufraeumen ]]; then
  if [[ -z ${AKTIV} ]]; then
    echo "FEHLER: ${KIENV} stellt kein Modell aus der Liste ein – es wird nichts gelöscht." >&2
    exit 1
  fi
  modell_daten "${AKTIV}"
  echo "==> Andere Modelle entfernen (eingestellt: ${MODELL_NAME})"
  for ALT in "${ZIEL}"/models/*.gguf "${ZIEL}"/models/.*.neu; do
    [[ -e "${ALT}" || -L "${ALT}" ]] || continue
    BEHALTEN=0
    for EINTRAG in "${MODELL_DATEIEN[@]}" ${HILFE_DATEI:+"${HILFE_DATEI}"}; do
      [[ "$(basename "${ALT}")" == "${EINTRAG%% *}" ]] && BEHALTEN=1
    done
    if (( ! BEHALTEN )); then
      echo "    $(basename "${ALT}") entfernt"
      rm -f -- "${ALT}"
    fi
  done
  exit 0
fi

if [[ "${MODELL}" == aus ]]; then
  echo "==> KI abschalten"
  systemctl disable --now imker-ki.service 2>/dev/null || true
  sed -i '/^#\{0,1\} *IMKER_KI_\(URL\|MODELL\|KONTEXT\)=/d' "${ENVDATEI}"
  rm -f "${DROPIN}"
  systemctl daemon-reload
  systemctl restart imker-app.service
  echo "    Aus. Programm und Modelle bleiben in ${ZIEL} (löschen: sudo rm -rf ${ZIEL})."
  exit 0
fi

[[ -L "${QUELLE}/pi-server/systemd/imker-ki.service" ]] && { echo "imker-ki.service ist ein symbolischer Link – Abbruch." >&2; exit 1; }
if ! command -v ss >/dev/null; then
  echo "FEHLER: ss fehlt (Paket iproute2), damit wird geprüft, ob der Port frei ist: sudo apt-get install iproute2" >&2
  exit 1
fi
EIGEN=0
systemctl is-active --quiet imker-ki.service 2>/dev/null && EIGEN=1
KI_PORT="$(ki_port_waehlen "${KI_PORT_WUNSCH}" "$(ki_env KI_PORT)" "${EIGEN}" "${APP_PORT}")"
echo "    llama-server: Port ${KI_PORT} (nur 127.0.0.1)"
RAM_GB="$(awk '$1 == "MemTotal:" {printf "%d", $2 / 1024 / 1024 + 0.5}' /proc/meminfo)"
if (( RAM_GB < RAM_MIN_GB )); then
  echo "FEHLER: Das Modell '${MODELL}' braucht mindestens ${RAM_MIN_GB} GB RAM, hier sind es ${RAM_GB} GB." >&2
  echo "        Kleiner: sudo ./pi-server/ki-installieren.sh 4b" >&2
  exit 1
fi
if [[ ${MODELL} != 4b && "$(uname -m)" == aarch64 ]]; then
  echo "Hinweis: ${MODELL} auf einem ARM-Rechner (Raspberry Pi) braucht mehr als 90 s je Deutung; schneller: 4b."
fi
# Platz: Bau und Download in /var/tmp, Modell in /opt. Schon vorhandene, geprüfte Modelldateien werden
# nicht neu geladen und brauchen keinen Platz mehr.
FEHLEN=()
for EINTRAG in "${MODELL_DATEIEN[@]}" ${HILFE_DATEI:+"${HILFE_DATEI}"}; do
  DATEI="${ZIEL}/models/${EINTRAG%% *}"
  if [[ -f "${DATEI}" && ! -L "${DATEI}" ]] && echo "${EINTRAG##* }  ${DATEI}" | sha256sum -c --quiet - >/dev/null 2>&1; then
    echo "    ${EINTRAG%% *}: vorhanden und in Ordnung"
  else
    FEHLEN+=("${EINTRAG}")
  fi
done
NEU_GB=0
(( ${#FEHLEN[@]} == 0 )) || NEU_GB=${MODELL_GB}
frei_gb() { df -P --block-size=1G "$1" | awk 'NR == 2 {print $4}'; }
platte() { df -P "$1" | awk 'NR == 2 {print $1}'; }
BRAUCHT_TMP=$(( BAU_GB + NEU_GB ))
BRAUCHT_OPT=$(( NEU_GB + 1 ))
if [[ "$(platte /var/tmp)" == "$(platte /opt)" ]]; then
  BRAUCHT_TMP=$(( BRAUCHT_TMP + BRAUCHT_OPT ))
  BRAUCHT_OPT=0
fi
for ORT in /var/tmp /opt; do
  BRAUCHT=${BRAUCHT_OPT}
  [[ ${ORT} == /var/tmp ]] && BRAUCHT=${BRAUCHT_TMP}
  FREI_GB="$(frei_gb "${ORT}")"
  if (( FREI_GB < BRAUCHT )); then
    echo "FEHLER: Unter ${ORT} sind nur ${FREI_GB} GB frei, gebraucht werden etwa ${BRAUCHT} GB (Bau, Download, Modell)." >&2
    exit 1
  fi
done

echo "==> Pakete installieren (git, cmake, Compiler, curl)"
apt-get update
apt-get install -y git cmake build-essential curl ca-certificates

echo "==> Dienstkonten imker-ki und ${BAUER} (nur für Bau und Download)"
for KONTO in imker-ki "${BAUER}"; do
  if ! id "${KONTO}" &>/dev/null; then
    useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "${KONTO}"
  fi
done

echo "==> API-Schlüssel für llama-server"
install -d -m 750 -o root -g imker-ki "${SCHLUESSELDIR}"
if [[ -L "${KISCHLUESSEL}" ]] || (( $(tr -d '[:space:]' 2>/dev/null < "${KISCHLUESSEL}" | wc -c) < 32 )); then
  rm -f "${KISCHLUESSEL}"
  (umask 077 && head -c 48 /dev/urandom | base64 | tr -d '/+=\n' > "${KISCHLUESSEL}.neu")
  mv -f "${KISCHLUESSEL}.neu" "${KISCHLUESSEL}"
fi
chown root:imker-ki "${KISCHLUESSEL}"
chmod 640 "${KISCHLUESSEL}"

ARBEIT="$(mktemp -d /var/tmp/imker-ki.XXXXXX)"
trap 'rm -rf "${ARBEIT}"' EXIT
GRUPPE="$(id -gn "${BAUER}")"
chown "${BAUER}:${GRUPPE}" "${ARBEIT}"
chmod 755 "${ARBEIT}"
als_bauer() {
  runuser -u "${BAUER}" -- env HOME="${ARBEIT}" GIT_CONFIG_NOSYSTEM=1 "$@"
}

echo "==> llama.cpp ${LLAMA_VERSION} holen"
als_bauer git -c advice.detachedHead=false clone --quiet --depth 1 --branch "${LLAMA_VERSION}" \
  https://github.com/ggml-org/llama.cpp.git "${ARBEIT}/quelle"
STAND="$(als_bauer git -C "${ARBEIT}/quelle" rev-parse HEAD)"
if [[ "${STAND}" != "${LLAMA_COMMIT}" ]]; then
  echo "FEHLER: ${LLAMA_VERSION} zeigt auf ${STAND}, erwartet ${LLAMA_COMMIT} – Abbruch." >&2
  exit 1
fi

# Nur CPU. GGML_NATIVE: optimiert für genau diesen Prozessor (AVX2/AVX-512 …), weil hier auf dem
# Zielrechner gebaut wird. Das Programm nicht auf einen anderen Rechner kopieren, dort neu bauen.
echo "==> Übersetzen als ${BAUER} (dauert einige Minuten)"
als_bauer cmake -S "${ARBEIT}/quelle" -B "${ARBEIT}/bau" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
  -DGGML_NATIVE=ON -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_SERVER=ON
als_bauer cmake --build "${ARBEIT}/bau" -j"$(nproc)" --config Release --target llama-server
# Ab jetzt gehört die Bau-Ausgabe root; die Kopie wird gegen die Prüfsumme der Ausgabe geprüft
chown -R root:root "${ARBEIT}/bau"
chmod -R go-w "${ARBEIT}/bau"
PROGRAMM_SHA="$(sha256sum "${ARBEIT}/bau/bin/llama-server" | cut -d' ' -f1)"

echo "==> Modell ${MODELL_NAME} laden und prüfen"
install -d -m 755 -o root -g root "${ZIEL}" "${ZIEL}/bin" "${ZIEL}/models"
for EINTRAG in ${FEHLEN[@]+"${FEHLEN[@]}"}; do
  DATEI="${EINTRAG%% *}"
  SHA256="${EINTRAG##* }"
  ZIELDATEI="${ZIEL}/models/${DATEI}"
  REPO=${MODELL_REPO} STAND=${MODELL_STAND}
  [[ ${EINTRAG} == "${HILFE_DATEI}" ]] && REPO=${HILFE_REPO} STAND=${HILFE_STAND}
  als_bauer curl -fL --proto '=https' --proto-redir '=https' --retry 3 -o "${ARBEIT}/modell.gguf" \
    "https://huggingface.co/${REPO}/resolve/${STAND}/${DATEI}"
  # Erst die Kopie gehört root, dann wird geprüft: der Bau-Benutzer kann sie danach nicht mehr tauschen
  NEU="${ZIEL}/models/.${DATEI}.neu"
  install -m 644 -o root -g root "${ARBEIT}/modell.gguf" "${NEU}"
  rm -f "${ARBEIT}/modell.gguf"
  if ! echo "${SHA256}  ${NEU}" | sha256sum -c --quiet - >/dev/null 2>&1; then
    rm -f "${NEU}"
    echo "FEHLER: Prüfsumme von ${DATEI} stimmt nicht – Abbruch." >&2
    exit 1
  fi
  mv -f "${NEU}" "${ZIELDATEI}"
done
ERSTE="${MODELL_DATEIEN[0]%% *}"

echo "==> Programm nach ${ZIEL}/bin kopieren"
systemctl stop imker-ki.service 2>/dev/null || true
if ! port_frei "${KI_PORT}"; then
  WER="$(port_nutzer "${KI_PORT}")"
  echo "FEHLER: Port ${KI_PORT} ist belegt${WER:+ (von ${WER})}. Anderen wählen: sudo KI_PORT=<port> ./pi-server/ki-installieren.sh" >&2
  (( EIGEN )) && systemctl start imker-ki.service 2>/dev/null
  exit 1
fi
install -m 755 -o root -g root "${ARBEIT}/bau/bin/llama-server" "${ZIEL}/bin/llama-server.neu"
if ! echo "${PROGRAMM_SHA}  ${ZIEL}/bin/llama-server.neu" | sha256sum -c --quiet - >/dev/null 2>&1; then
  rm -f "${ZIEL}/bin/llama-server.neu"
  echo "FEHLER: Das kopierte llama-server weicht vom gebauten ab – Abbruch." >&2
  exit 1
fi
mv -f "${ZIEL}/bin/llama-server.neu" "${ZIEL}/bin/llama-server"
printf '%s %s\nllama-server sha256 %s\n' "${LLAMA_VERSION}" "${LLAMA_COMMIT}" "${PROGRAMM_SHA}" > "${ZIEL}/VERSION"

# Threads = physische Kerne (Hyperthreading bringt hier nichts, bremst eher)
KERNE="$(lscpu -p=CORE,SOCKET 2>/dev/null | grep -v '^#' | sort -u | wc -l)"
(( KERNE > 0 )) || KERNE="$(nproc)"
echo "==> Dienst imker-ki einrichten (${KERNE} Threads, Port ${KI_PORT}, nur 127.0.0.1)"
cat > "${KIENV}.neu" <<EOF
# Lokales Sprachmodell für die Imker-App – von ki-installieren.sh geschrieben
KI_MODELL=${ZIEL}/models/${ERSTE}
KI_NAME=${MODELL_NAME}
KI_PORT=${KI_PORT}
KI_KONTEXT=${KI_KONTEXT}
KI_THREADS=${KERNE}
EOF
# Hilfsmodell: der Dienst hängt KI_ZUSATZ an (fehlt die Zeile, läuft er ohne)
if [[ -n ${HILFE_DATEI} ]]; then
  echo "KI_ZUSATZ=--model-draft ${ZIEL}/models/${HILFE_DATEI%% *} --spec-type draft-simple --threads-draft ${KERNE}" >> "${KIENV}.neu"
fi
chown root:imker-ki "${KIENV}.neu"
chmod 640 "${KIENV}.neu"
mv -f "${KIENV}.neu" "${KIENV}"
install -m 644 "${QUELLE}/pi-server/systemd/imker-ki.service" /etc/systemd/system/imker-ki.service
systemctl daemon-reload
systemctl enable imker-ki.service >/dev/null
systemctl restart imker-ki.service

echo "==> Warten, bis das Modell geladen ist"
for _ in $(seq 1 60); do
  curl -fs -o /dev/null "http://127.0.0.1:${KI_PORT}/health" && break
  sleep 2
done
if ! curl -fs -o /dev/null "http://127.0.0.1:${KI_PORT}/health"; then
  echo "FEHLER: Das Sprachmodell startet nicht. Details: sudo journalctl -u imker-ki -n 50 (Port ${KI_PORT} belegt? sudo ss -tlnp)" >&2
  exit 1
fi

ANDERE=0
for ALT in "${ZIEL}"/models/*.gguf; do
  [[ -f "${ALT}" && " ${MODELL_DATEIEN[*]%% *} ${HILFE_DATEI%% *} " != *" $(basename "${ALT}") "* ]] && ANDERE=$(( ANDERE + 1 ))
done
if (( ANDERE > 0 )); then
  echo "    ${ANDERE} weitere Modelldatei(en) in ${ZIEL}/models bleiben liegen (schneller Wechsel)."
  echo "    Löschen: sudo ./pi-server/ki-installieren.sh aufraeumen"
fi

echo "==> Server konfigurieren"
sed -i '/^#\{0,1\} *IMKER_KI_\(URL\|MODELL\|KONTEXT\)=/d' "${ENVDATEI}"
printf 'IMKER_KI_URL=http://127.0.0.1:%s\nIMKER_KI_MODELL=%s\nIMKER_KI_KONTEXT=%s\n' "${KI_PORT}" "${MODELL_NAME}" "${KI_KONTEXT}" >> "${ENVDATEI}"
# API-Schlüssel des llama-server per LoadCredential (systemd liest die Datei als root), nicht in imker.env
install -d -m 755 "$(dirname "${DROPIN}")"
printf '%s\n' "# Von ki-installieren.sh geschrieben (API-Schlüssel des lokalen Sprachmodells)" "[Service]" \
  "LoadCredential=imker-ki-schluessel:${KISCHLUESSEL}" "Environment=IMKER_KI_SCHLUESSEL_FILE=%d/imker-ki-schluessel" > "${DROPIN}"
chmod 644 "${DROPIN}"
systemctl daemon-reload
systemctl restart imker-app.service

echo "==> Probe über den Dienst (die erste Deutung dauert am längsten)"
for _ in 1 2 3 4 5 6 7 8 9 10; do
  curl -fs -o /dev/null "http://127.0.0.1:${APP_PORT}/api/status" && break
  sleep 1
done
cat > "${ARBEIT}/probe.json" <<'EOF'
{"text": "Volk 1 wiegt 32 Kilo, Königin gesehen. Volk 2 mit 5 Liter Sirup gefüttert.", "heute": "2026-10-27",
 "kontextVolk": null, "staende": [{"id": "s1", "name": "Hausgarten"}],
 "voelker": [{"id": "a", "nummer": "1", "name": null, "aktiv": true, "stand": "s1"},
             {"id": "b", "nummer": "2", "name": null, "aktiv": true, "stand": "s1"}]}
EOF
# Schlüssel über stdin an curl, nicht über die Kommandozeile
SCHLUESSEL="$(tr -d '[:space:]' < "${TOKENDATEI}")"
ENDE=$(( SECONDS + 900 ))
for VERSUCH in $(seq 1 30); do
  # Beim Start rechnet der Server den festen Teil des Prompts vor; solange meldet er "beschäftigt"
  if printf 'header = "Authorization: Bearer %s"\n' "${SCHLUESSEL}" |
    curl -s --max-time 300 -K - -H "Content-Type: application/json" --data-binary "@${ARBEIT}/probe.json" \
      -o "${ARBEIT}/antwort.json" -w '%{http_code}' "http://127.0.0.1:${APP_PORT}/api/deuten" | grep -q '^200$'; then
    echo "    Antwort: $(< "${ARBEIT}/antwort.json")"
    break
  fi
  # Nur auf eine langsame KI (beschäftigt, Zeit abgelaufen) länger warten, sonst drei Versuche
  if (( VERSUCH == 1 )); then
    echo "    Die KI bereitet sich vor, das kann bis zu 15 Minuten dauern …"
  fi
  if (( SECONDS >= ENDE )) || { (( VERSUCH >= 3 )) && ! grep -qE 'ki-(beschaeftigt|zeit)' "${ARBEIT}/antwort.json" 2>/dev/null; }; then
    echo "WARNUNG: Die KI-Deutung antwortet nicht: $(cat "${ARBEIT}/antwort.json" 2>/dev/null)" >&2
    echo "         Details: sudo journalctl -u imker-app -u imker-ki -n 50" >&2
    break
  else
    sleep 60
  fi
done
unset SCHLUESSEL

cat <<EOF

------------------------------------------------------------------
 KI-Deutung eingerichtet (llama.cpp ${LLAMA_VERSION}, Modell: ${MODELL_NAME}).
 Dienst: imker-ki (nur 127.0.0.1:${KI_PORT}, mit API-Schlüssel), Konfiguration: ${KIENV}
 Abschalten: sudo ./pi-server/ki-installieren.sh aus
------------------------------------------------------------------
EOF
