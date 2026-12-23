#!/usr/bin/env python3
"""Startet HiveWhisper als Home-Assistant-App: Server, Tailscale (HTTPS), nächtliche Sicherung und die Statusseite.

Läuft im Container als root, startet den Server aber als Benutzer „imker“ und Tailscale als „tailscale“.
Nur Python-Standardbibliothek. Alles Bleibende liegt in /data.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import logging
import os
import pwd
import re
import secrets
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DATEN = Path(os.environ.get("HW_DATEN", "/data"))
HIER = Path(__file__).resolve().parent
PORT, SEITE_PORT = 8080, 8099
INGRESS = os.environ.get("HW_INGRESS", "172.30.32.2")  # nur Home Assistant selbst darf die Statusseite abrufen
GERAETENAME = "hivewhisper"
SOCKEL = "/run/tailscale/tailscaled.sock"
# Wie in pi-server/whisper-installieren.sh: fester Stand, SHA-256 laut Hugging Face
MODELL_STAND = "5359861c739e955e79d9a303bcbc70fb988958b1"
MODELLE = {"base": "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
           "small": "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b"}
LINK = re.compile(r"https://login\.tailscale\.com/[^\s\"'<>]+")

log = logging.getLogger("hivewhisper")
ende = threading.Event()
stand = {"tailscale": "startet", "link": None, "adresse": None, "ablauf": None, "sprache": "aus"}


def optionen_lesen() -> dict:
    try:
        d = json.loads((DATEN / "options.json").read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def schluessel(name: str) -> str:
    """Liest einen Schlüssel aus /data oder erzeugt ihn beim ersten Start; lesbar nur für root und den Server."""
    datei = DATEN / name
    wert = datei.read_text(encoding="utf-8").strip() if datei.exists() else ""
    if len(wert) < 32:
        wert = secrets.token_urlsafe(32)
        neu = DATEN / f"{name}.neu"
        neu.write_text(wert + "\n", encoding="utf-8")
        os.chmod(neu, 0o640)
        os.replace(neu, datei)
    os.chown(datei, 0, pwd.getpwnam("imker").pw_gid)
    os.chmod(datei, 0o640)
    return wert


def ordner(pfad: Path, benutzer: str) -> Path:
    pfad.mkdir(parents=True, exist_ok=True)
    p = pwd.getpwnam(benutzer)
    os.chown(pfad, p.pw_uid, p.pw_gid)
    os.chmod(pfad, 0o750)
    return pfad


def umgebung(**mehr: str) -> dict[str, str]:
    """Nur das Nötige: der Schlüssel zu Home Assistant (SUPERVISOR_TOKEN) bleibt in diesem Prozess."""
    return {**{n: os.environ[n] for n in ("PATH", "TZ", "LANG", "LD_LIBRARY_PATH", "HTTPS_PROXY", "SSL_CERT_FILE") if n in os.environ},
            "HOME": "/nonexistent", **mehr}


def als(benutzer: str) -> dict:
    return {"user": benutzer, "group": benutzer, "extra_groups": [], "stdin": subprocess.DEVNULL}


class Server:
    """Der Imker-Server als eigener Prozess; startet neu, wenn er abstürzt oder sich die Einstellungen ändern."""

    def __init__(self, optionen: dict):
        geraete = [str(x).strip() for x in optionen.get("allowed_devices") or [] if str(x).strip()]
        self.env = umgebung(
            IMKER_NAME="HiveWhisper", IMKER_HOST="0.0.0.0", IMKER_PORT=str(PORT),  # nur im Container-Netz, kein Port nach außen
            IMKER_DB=str(DATEN / "imker/imker.db"), IMKER_APP_DIR=str(HIER / "imker-app"),
            IMKER_BACKUP_DIR=str(DATEN / "imker/sicherungen"), IMKER_BACKUP_BEHALTEN="14",
            IMKER_TOKEN_FILE=str(DATEN / "token"), IMKER_LESE_TOKEN_FILE=str(DATEN / "lese-token"),
            IMKER_GERAETE=",".join(geraete))
        self.schloss = threading.Lock()
        self.prozess: subprocess.Popen | None = None

    def _befehl(self, *args: str) -> list[str]:
        return [sys.executable, "-I", str(HIER / "server.py"), *args]

    def starten(self) -> None:
        with self.schloss:
            if not ende.is_set():
                self.prozess = subprocess.Popen(self._befehl(), env=self.env, umask=0o077, **als("imker"))

    def stoppen(self) -> None:
        with self.schloss:
            p, self.prozess = self.prozess, None
        if p and p.poll() is None:
            p.terminate()
            try:
                p.wait(20)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()

    def neu_starten(self) -> None:
        self.stoppen()
        self.starten()

    def ueberwachen(self) -> None:
        while not ende.wait(3):
            p = self.prozess
            if p and p.poll() is not None:
                log.error("Server beendet (Code %s), Neustart in 5 Sekunden", p.returncode)
                if ende.wait(5):
                    return
                if self.prozess is p:
                    self.starten()

    def sichern(self) -> None:
        subprocess.run(self._befehl("sicherung"), env=self.env, umask=0o077, timeout=600, check=False, **als("imker"))


# --- Tailscale: eigenes Gerät im Netz des Besitzers, HTTPS mit gültigem Zertifikat, nie öffentlich (kein Funnel)


def ts(*args: str, timeout: float = 15) -> tuple[int | None, str]:
    """tailscale-Befehl; (None, bisherige Ausgabe) wenn er auf etwas wartet."""
    befehl = ["tailscale", f"--socket={SOCKEL}", *args]
    try:
        p = subprocess.run(befehl, env=umgebung(), timeout=timeout, capture_output=True, text=True, check=False, **als("tailscale"))
        return p.returncode, p.stdout + p.stderr
    except subprocess.TimeoutExpired as err:
        return None, "".join(x.decode("utf-8", "replace") if isinstance(x, bytes) else x or "" for x in (err.stdout, err.stderr))


def ts_status() -> dict:
    code, aus = ts("status", "--json", "--peers=false")
    try:
        d = json.loads(aus) if code == 0 else {}
        return d if isinstance(d, dict) else {}
    except ValueError:
        return {}


def link_melden(art: str, link: str | None) -> None:
    neu = link and link != stand["link"]
    war_verbunden = (DATEN / "verbunden").exists()
    # Wer Home Assistant nur mitbenutzt, sieht die Statusseite auch: Nach der ersten Anmeldung steht ein neuer
    # Anmeldelink nur noch im Protokoll (das sehen nur Administratoren), sonst könnte jemand die Daten übernehmen
    stand.update(tailscale="anmelden_protokoll" if art == "anmelden" and war_verbunden else art, link=link)
    if neu:
        log.info("%s: %s", "Mit Tailscale verbinden" if art == "anmelden" else "HTTPS in Tailscale einschalten", link)


def tailscale(server: Server) -> None:
    ablage = ordner(DATEN / "tailscale", "tailscale")
    ordner(Path(SOCKEL).parent, "tailscale")
    os.chmod(Path(SOCKEL).parent, 0o755)  # der Server fragt dort (nur lesend) nach dem Besitzer
    daemon = None
    angemeldet = freigegeben = False
    hoch = None
    while not ende.is_set():
        if daemon is None or daemon.poll() is not None:
            if daemon is not None:
                log.warning("Tailscale beendet (Code %s), Neustart", daemon.returncode)
                ende.wait(5)
            daemon = subprocess.Popen(["tailscaled", "--tun=userspace-networking", f"--statedir={ablage}", f"--socket={SOCKEL}",
                                       "--no-logs-no-support"], env=umgebung(), umask=0o022,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **als("tailscale"))
            angemeldet = freigegeben = False
            ende.wait(2)
        d = ts_status()
        lage = d.get("BackendState")
        if lage == "Running":
            if not angemeldet:
                angemeldet = True
                (DATEN / "verbunden").touch()
                log.info("Mit Tailscale verbunden")
                server.neu_starten()  # der Server ermittelt den Besitzer beim Start
            selbst = d.get("Self") or {}
            name = str(selbst.get("DNSName") or "").rstrip(".")
            stand["ablauf"] = str(selbst.get("KeyExpiry") or "")[:10] or None
            if not freigegeben:
                code, aus = ts("serve", "--bg", "--yes", f"http://127.0.0.1:{PORT}")
                fund = LINK.search(aus)
                if code == 0 and name and d.get("CertDomains"):
                    freigegeben = True
                    stand.update(tailscale="verbunden", link=None, adresse=f"https://{name}/")
                    log.info("HiveWhisper ist erreichbar: https://%s/", name)
                else:
                    link_melden("https_fehlt", fund[0] if fund else "https://login.tailscale.com/admin/dns")
        elif lage in ("NeedsLogin", "NoState", "Stopped"):
            angemeldet = freigegeben = False
            stand["adresse"] = None
            if hoch is None or hoch.poll() is not None:
                # wartet, bis die Anmeldung im Browser fertig ist; den Link liefert der Status
                hoch = subprocess.Popen(["tailscale", f"--socket={SOCKEL}", "up", f"--hostname={GERAETENAME}", "--accept-dns=false"],
                                        env=umgebung(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **als("tailscale"))
            fund = LINK.fullmatch(str(d.get("AuthURL") or ""))
            if fund:
                link_melden("anmelden", fund[0])
        ende.wait(30 if freigegeben else 3)
    for p in (hoch, daemon):
        if p and p.poll() is None:
            p.terminate()
            try:
                p.wait(8)
            except subprocess.TimeoutExpired:
                p.kill()


# --- Spracherkennung, Sicherung, Meldung an Home Assistant


def pruefsumme(datei: Path) -> str:
    with datei.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def spracherkennung(server: Server, modell: str) -> None:
    ablage = DATEN / "modelle"
    ablage.mkdir(exist_ok=True)
    ziel = ablage / f"ggml-{modell}.bin"
    stand["sprache"] = "laedt"
    warten = 30
    while not (ziel.is_file() and pruefsumme(ziel) == MODELLE[modell]):
        neu = ablage / "neu.bin"
        try:
            log.info("Spracherkennung: Modell „%s“ wird geladen", modell)
            with urllib.request.urlopen(f"https://huggingface.co/ggerganov/whisper.cpp/resolve/{MODELL_STAND}/ggml-{modell}.bin",
                                        timeout=60) as quelle, neu.open("wb") as f:
                while block := quelle.read(1 << 20):
                    f.write(block)
                    if ende.is_set():
                        return
            if pruefsumme(neu) != MODELLE[modell]:
                raise OSError("Prüfsumme stimmt nicht")
            os.replace(neu, ziel)
        except OSError as err:
            neu.unlink(missing_ok=True)
            stand["sprache"] = "fehler"
            log.error("Spracherkennung: Modell nicht geladen (%s), neuer Versuch in %d Sekunden", err, warten)
            if ende.wait(warten):
                return
            warten = min(3600, warten * 2)
    os.chmod(ziel, 0o644)
    for alt in ablage.glob("ggml-*.bin"):  # das andere Modell nach einem Wechsel nicht aufheben
        if alt != ziel:
            alt.unlink()
    faeden = min(4, os.cpu_count() or 1)
    server.env["IMKER_STT_CMD"] = f"/opt/whisper.cpp/bin/whisper-cli -m {ziel} -l de -nt -np -t {faeden} -f {{datei}}"
    server.neu_starten()
    stand["sprache"] = "an"
    log.info("Spracherkennung bereit (Modell „%s“)", modell)


def naechste_sicherung(jetzt: dt.datetime) -> dt.datetime:
    um = jetzt.replace(hour=3, minute=15, second=0, microsecond=0)
    return um if um > jetzt else um + dt.timedelta(days=1)


def sicherung(server: Server) -> None:
    faellig = naechste_sicherung(dt.datetime.now())
    while not ende.wait(30):
        if dt.datetime.now() >= faellig:
            faellig = naechste_sicherung(dt.datetime.now())
            try:
                server.sichern()
            except (OSError, subprocess.SubprocessError) as err:
                log.error("Sicherung fehlgeschlagen: %s", err)


def home_assistant_melden(lese_schluessel: str) -> None:
    """Die Integration (über HACS) erkennt die App damit von selbst, ohne Adresse und Leseschlüssel abzutippen."""
    zugang = os.environ.get("SUPERVISOR_TOKEN")
    if not zugang:
        return
    inhalt = {"service": "hivewhisper", "config": {"host": socket.gethostname(), "port": PORT, "api_key": lese_schluessel}}
    for warten in (5, 30, 120, 600):
        if ende.wait(warten):
            return
        try:
            anfrage = urllib.request.Request("http://supervisor/discovery", json.dumps(inhalt).encode(), method="POST",
                                             headers={"Authorization": f"Bearer {zugang}", "Content-Type": "application/json"})
            urllib.request.urlopen(anfrage, timeout=15).close()
            return
        except OSError as err:
            log.warning("Meldung an Home Assistant fehlgeschlagen: %s", err)


# --- Statusseite in Home Assistant (Ingress)


class Seite(BaseHTTPRequestHandler):
    dateien = {"/": (HIER / "seite.html", "text/html; charset=utf-8"),
               "/qr.js": (HIER / "imker-app/js/vendor/qrcode-generator.js", "text/javascript; charset=utf-8"),
               "/biene.svg": (HIER / "imker-app/icons/biene.svg", "image/svg+xml")}

    def do_GET(self):
        if self.client_address[0] != INGRESS:
            self.send_error(403)
            return
        pfad = self.path.split("?")[0]
        if pfad == "/stand.json":
            oeffentlich = {**stand, "link": None if stand["tailscale"] == "anmelden_protokoll" else stand["link"]}
            inhalt, art = json.dumps(oeffentlich).encode(), "application/json"
        elif pfad in self.dateien:
            datei, art = self.dateien[pfad]
            inhalt = datei.read_bytes()
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", art)
        self.send_header("Content-Length", str(len(inhalt)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(inhalt)

    def log_message(self, *_):
        pass


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    for s in (signal.SIGTERM, signal.SIGINT):
        signal.signal(s, lambda *_: ende.set())
    optionen = optionen_lesen()
    DATEN.mkdir(exist_ok=True)
    os.chmod(DATEN, 0o755)
    ordner(DATEN / "imker", "imker")
    zugang, lesen = schluessel("token"), schluessel("lese-token")
    if optionen.get("show_access_key"):
        log.info("Zugangsschlüssel: %s – bitte „Zugangsschlüssel im Protokoll zeigen“ danach wieder ausschalten", zugang)
    server = Server(optionen)
    server.starten()
    seite = ThreadingHTTPServer(("0.0.0.0", SEITE_PORT), Seite)
    seite.daemon_threads = True
    netz = threading.Thread(target=tailscale, args=(server,))
    netz.start()
    aufgaben = [(seite.serve_forever, ()), (server.ueberwachen, ()), (sicherung, (server,)), (home_assistant_melden, (lesen,))]
    if optionen.get("speech_recognition") in MODELLE:
        aufgaben.append((spracherkennung, (server, optionen["speech_recognition"])))
    for ziel, args in aufgaben:
        threading.Thread(target=ziel, args=args, daemon=True).start()
    ende.wait()
    log.info("HiveWhisper wird beendet")
    server.stoppen()
    netz.join(12)
    return 0


if __name__ == "__main__":
    sys.exit(main())
