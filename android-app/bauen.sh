#!/usr/bin/env bash
# Baut die Android-App (APK-Datei) auf dem Mini-PC.
#
#   ./android-app/bauen.sh          fertige App, signiert   → ~/android/apk/hivewhisper-<version>.apk
#   ./android-app/bauen.sh test     Test-Version (Fehlersuche am PC über chrome://inspect möglich)
#
# Braucht (alles im Home-Ordner, ohne sudo, siehe README.md „Einrichten“):
#   ~/android/jdk     Java 21        ~/android/sdk     Android-SDK        ~/android/gradle   Gradle
#
# Läuft mit niedriger Priorität und höchstens zwei Kernen.
# Beim ersten Mal lädt und übersetzt Gradle einige Minuten lang.
set -euo pipefail

ORDNER="$(cd "$(dirname "$0")" && pwd)"
WERKZEUGE="${ANDROID_WERKZEUGE:-$HOME/android}"
SCHLUESSEL="$WERKZEUGE/schluessel"
ART="${1:-release}"

export JAVA_HOME="$WERKZEUGE/jdk"
export ANDROID_HOME="$WERKZEUGE/sdk"
GRADLE="$WERKZEUGE/gradle/bin/gradle"
for pfad in "$JAVA_HOME/bin/java" "$ANDROID_HOME/platforms" "$GRADLE"; do
  [ -e "$pfad" ] || { echo "Fehlt: $pfad – siehe android-app/README.md, Abschnitt „Einrichten“." >&2; exit 1; }
done

# --- 1. Adresse der Imker-App im eigenen Tailnet (steht absichtlich nicht im Repo) ---
URL="${IMKER_URL:-}"
if [ -z "$URL" ]; then
  NAME="$(tailscale status --json 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))' || true)"
  [ -n "$NAME" ] || { echo "Tailscale-Name nicht gefunden. Adresse von Hand angeben: IMKER_URL=https://…/ $0" >&2; exit 1; }
  URL="https://$NAME/"
fi
case "$URL" in https://*/) ;; *) echo "IMKER_URL muss mit https:// anfangen und mit / enden: $URL" >&2; exit 1 ;; esac

# --- 2. Signaturschlüssel: einmal erzeugen, danach immer denselben nehmen ---
# Ohne denselben Schlüssel lässt sich die App später nicht aktualisieren (nur deinstallieren und neu).
# Deshalb liegt er außerhalb des Repos und gehört in die Sicherung.
if [ "$ART" = "release" ] && [ ! -f "$SCHLUESSEL/signatur.properties" ]; then
  echo "Erzeuge Signaturschlüssel in $SCHLUESSEL …"
  mkdir -p "$SCHLUESSEL" && chmod 700 "$SCHLUESSEL"
  KENNWORT="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$SCHLUESSEL/hivewhisper.jks" -storetype PKCS12 \
    -alias hivewhisper -keyalg RSA -keysize 4096 -validity 36500 \
    -storepass "$KENNWORT" -keypass "$KENNWORT" -dname "CN=HiveWhisper" >/dev/null 2>&1
  umask 077
  cat > "$SCHLUESSEL/signatur.properties" <<EOF
storeFile=$SCHLUESSEL/hivewhisper.jks
storePassword=$KENNWORT
keyAlias=hivewhisper
keyPassword=$KENNWORT
EOF
  chmod 600 "$SCHLUESSEL/hivewhisper.jks" "$SCHLUESSEL/signatur.properties"
fi

# --- 3. local.properties für Gradle (wird nicht committet) ---
cat > "$ORDNER/local.properties" <<EOF
# Erzeugt von bauen.sh – nicht ins Repo
sdk.dir=$ANDROID_HOME
imker.url=$URL
imker.signatur=$SCHLUESSEL/signatur.properties
EOF

# --- 4. Bauen ---
if [ "$ART" = "test" ]; then AUFGABE=assembleDebug; UNTER=debug; else AUFGABE=assembleRelease; UNTER=release; fi
nice -n 19 "$GRADLE" -p "$ORDNER" --max-workers=2 --console=plain "$AUFGABE"

# --- 5. Ergebnis mit Versionsnummer ablegen ---
VERSION="$(sed -n "s/.*versionName = '\(.*\)'.*/\1/p" "$ORDNER/app/build.gradle")"
QUELLE="$(ls "$ORDNER/app/build/outputs/apk/$UNTER/"*.apk | head -1)"
mkdir -p "$WERKZEUGE/apk"
ZUSATZ=""; [ "$ART" = "test" ] && ZUSATZ="-test"
ZIEL="$WERKZEUGE/apk/hivewhisper-$VERSION$ZUSATZ.apk"
cp "$QUELLE" "$ZIEL"
echo
echo "Fertig: $ZIEL"
