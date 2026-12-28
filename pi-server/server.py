#!/usr/bin/env python3
"""Imker-App-Server (läuft auf dem eigenen Heimserver, z. B. Mini-PC oder Raspberry Pi).

Aufgaben:
  * liefert die Web-App aus (Ordner imker-app/)
  * gleicht die Daten aller Geräte ab (POST /api/sync, neuester Stand gewinnt)
  * sichert die Datenbank (python3 server.py sicherung – per systemd-Timer jede Nacht)
  * spielt eine Sicherung zurück (python3 server.py wiederherstellen <datei> – nur bei gestopptem Dienst)
  * optional: Spracherkennung mit Whisper (POST /api/sprache)
  * optional: KI-Deutung diktierter Texte mit einem lokalen Sprachmodell (POST /api/deuten, llama.cpp)

Nur Python-Standardbibliothek, keine Zusatzpakete nötig.

Konfiguration über Umgebungsvariablen (siehe /etc/imker-app/imker.env):
  IMKER_TOKEN_FILE       Datei mit dem Zugangsschlüssel (systemd: LoadCredential, /etc/imker-app/token)
  IMKER_TOKEN            Zugangsschlüssel direkt (ältere Installationen; hat Vorrang vor IMKER_TOKEN_FILE)
  IMKER_HOST, IMKER_PORT Adresse und Port (Standard 127.0.0.1:8080, von außen über tailscale serve)
  IMKER_DB               SQLite-Datei (Standard /var/lib/imker-app/imker.db)
  IMKER_APP_DIR          Ordner der Web-App (Standard ../imker-app neben diesem Skript)
  IMKER_CORS             erlaubte fremde Web-Adressen, kommagetrennt (Standard: leer, z. B. https://app.example.com)
  IMKER_BACKUP_DIR       Ordner für Sicherungen, IMKER_BACKUP_BEHALTEN Anzahl (Standard 30)
  IMKER_STT_CMD          Befehl für die Spracherkennung, {datei} wird durch die WAV-Datei ersetzt
  IMKER_STT_PROMPT       Fachwörter für whisper-cli (--prompt), leer = aus; ohne Angabe ein Imker-Vokabular
  IMKER_KI_URL           llama-server für die KI-Deutung, nur http://127.0.0.1:<port> oder http://[::1]:<port>
  IMKER_KI_MODELL        Anzeigename des Modells, IMKER_KI_TIMEOUT Sekunden je Deutung (Standard 90, höchstens 95)
  IMKER_KI_KONTEXT       Kontextgröße des Modells in Token (Standard 8192, wie --ctx-size des llama-server)
  IMKER_KI_HINTERGRUND   Diktate im Hintergrund deuten (Standard 1 = an, 0 = aus)
  IMKER_KI_GRUENDLICH    Diktate mit Denkphase deuten: etwa 5 Minuten statt 25 Sekunden je Diktat (Standard 0 = schnell)
  IMKER_KI_HINTERGRUND_TIMEOUT  Sekunden je Diktat im Hintergrund (Standard 900, 60–3600)
  IMKER_KI_SCHLUESSEL_FILE  Datei mit dem API-Schlüssel des llama-server (ki-installieren.sh, per LoadCredential)
  IMKER_NAME             Anzeigename (Standard: Imker-Server)
  IMKER_CSP              eigene Content-Security-Policy statt der eingebauten (nur bei Bedarf)
"""

from __future__ import annotations

import argparse
import contextlib
import datetime as dt
import hmac
import http.client
import ipaddress
import json
import logging
import math
import os
import re
import secrets
import selectors
import shlex
import shutil
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

VERSION = "1.1.0"
SAMMLUNGEN = {"staende", "voelker", "eintraege", "aufgaben", "einstellungen", "diktate"}
FORMAT = "hivewhisper-imker-app"
MAX_JSON = 20 * 1024 * 1024
MAX_AUDIO = 15 * 1024 * 1024
MAX_AENDERUNGEN = 20000
MAX_FOTO = 3 * 1024 * 1024  # Bytes je Foto; die App verkleinert vorher auf 1600 Pixel
MAX_FOTOS = 20000
FOTO_GNADE_TAGE = 30  # so lange bleibt ein Foto liegen, das kein Eintrag mehr nennt
FOTO_ID = re.compile(r"[A-Za-z0-9-]{8,80}")
MAX_DATENSATZ = 256 * 1024  # Bytes je Datensatz (JSON)
SEITE = 2000  # Datensätze je Antwort
SEITE_BYTES = 4 * 1024 * 1024  # und höchstens so viele Bytes (mindestens ein Datensatz)
GROSS = 64 * 1024  # größere Anfragen werden nacheinander verarbeitet (Speicher)
GROSS_WARTEN = 30  # Sekunden, danach 503
MAX_ZAHL = 2**53 - 1  # größte sichere Ganzzahl in JavaScript
ZUKUNFT_MS = 24 * 3600 * 1000  # so weit darf geaendert vor der Server-Uhr liegen
TIMEOUT = 30  # Sekunden je Lese-/Schreibvorgang auf der Verbindung
MAX_VERBINDUNGEN = 128  # gleichzeitig; darüber 503 (die App lädt beim Start gut 30 Dateien parallel)
MIN_TOKEN = 32
FFMPEG_TIMEOUT = 60
STT_TIMEOUT = 300  # Sekunden; eine Nachricht aus dem Sprach-Fenster dauert bis zu 4 Minuten
# Whisper schreibt Fachwörter sonst gern falsch („Melbe“ statt „Milbe“): Vokabular als Anfangs-Prompt
STT_PROMPT = ("Imkerei, Stockkarte: Volk 1, Volk 2, Varroa, Milben, Milbenfall, Gemülldiagnose, Oxalsäure, Ameisensäure, "
              "Brutwaben, Weiselzellen, Königin, Drohnenrahmen, Honigraum, Zuckerwasser, Futterteig, Durchsicht, "
              "Ableger, Kunstschwarm, Carnica, Buckfast, sublimiert.")
# Typische Hörfehler der Spracherkennung, die kein echtes Wort sind: vor Regeln und KI berichtigen
HOERFEHLER = (
    (re.compile(r"\b([Mm])elbe(n?)(fall|zahl)?\b"), lambda m: f"{m[1]}ilbe{m[2]}{m[3] or ''}"),
    (re.compile(r"\b(?:[VvWw]arr?oa|[VvWw]arrua)\b"), lambda m: "Varroa"),
    (re.compile(r"\b[BbPp][ae]ckfast\b"), lambda m: "Buckfast"),
)

# Englische Aufnahmen (die App hängt „;lang=en“ an den Content-Type)
STT_PROMPT_EN = ("Beekeeping, hive record: colony 1, colony 2, varroa, mites, mite drop, oxalic acid, formic acid, brood frames, "
                 "capped brood, queen cells, queen seen, eggs, larvae, drone frame, super, queen excluder, sugar syrup, fondant, "
                 "inspection, nuc, split, swarm, Carniolan, Buckfast, trickled, sublimated.")
HOERFEHLER_EN = (
    (re.compile(r"\b[Vv](?:err?oa|arr?ower|arroah)\b"), lambda m: "varroa"),
    (re.compile(r"\b([Nn])uke(s?)\b"), lambda m: f"{m[1]}uc{m[2]}"),
    (re.compile(r"\b(queen|swarm|supersedure|emergency) (?:sell|sale)(s?)\b", re.IGNORECASE), lambda m: f"{m[1]} cell{m[2]}"),
    (re.compile(r"\b(capped|sealed|open|drone|worker) (?:broad|brewed|brute)\b", re.IGNORECASE), lambda m: f"{m[1]} brood"),
)


def hoerfehler_berichtigen(text: str, englisch: bool = False) -> str:
    for muster, ersatz in (HOERFEHLER + HOERFEHLER_EN if englisch else HOERFEHLER):
        text = muster.sub(ersatz, text)
    return text


# FFMPEG_TIMEOUT + STT_TIMEOUT muss unter dem Zeitlimit der App bleiben (sprache.js PI_ERKENNEN_MS, 420 s),
# sonst bricht die App ab, während der Lauf hier noch den Semaphor hält („Erneut senden“ bekäme 503)
AUDIO_MAX_S = 300  # längere Aufnahmen schneidet ffmpeg ab
# Container, die Browser beim Aufnehmen liefern (MediaRecorder), dazu mp3/wav
FFMPEG_FORMATE = "matroska,webm,ogg,mov,mp4,m4a,aac,mp3,wav"

# Nur diese Dateiarten liefert der Server aus dem App-Ordner aus (kein README, keine .htaccess usw.)
ENDUNGEN = {".html", ".js", ".mjs", ".css", ".json", ".webmanifest", ".svg", ".png", ".ico", ".jpg", ".jpeg", ".webp",
            ".woff2", ".woff", ".txt"}
# Getestet mit der App (keine Inline-Skripte/-Styles, Wetter von open-meteo)
CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; "
       "connect-src 'self' https://api.open-meteo.com; manifest-src 'self'; worker-src 'self'; form-action 'none'; "
       "base-uri 'none'; object-src 'none'; frame-ancestors 'none'")
# Mikrofon (Sprache), Standort (Stände), Wach-Sperre (Rundgang) und Kamera (QR-Scan) braucht die App, den Rest nicht
BERECHTIGUNGEN = ("microphone=(self), geolocation=(self), screen-wake-lock=(self), camera=(self), display-capture=(), "
                  "usb=(), serial=(), hid=(), bluetooth=(), midi=(), payment=(), magnetometer=(), gyroscope=(), accelerometer=()")
_STEUERZEICHEN = {c: f"\\x{c:02x}" for c in (*range(0x20), *range(0x7F, 0xA0))}

# KI-Deutung (POST /api/deuten): Grenzen für Anfrage und Modellantwort
MAX_KI_ANFRAGE = 256 * 1024
KI_TEXT_MAX = 4000
KI_VOELKER_MAX = 500
KI_STAENDE_MAX = 100
KI_EINTRAEGE_MAX = 50
KI_UNKLAR_MAX = 50
KI_ZEICHEN_MAX = 500  # je Text in der Antwort
KI_VOELKER_PROMPT = 100  # mehr Völker passen nicht in den Kontext (8192 Token): dann nur die genannten
KI_ANTWORT_MAX = 1024 * 1024
KI_MAX_TOKENS = 1024
KI_TIMEOUT = 90
KI_TIMEOUT_MAX = 95  # die App wartet 100 s (KI_ZEITLIMIT)
KI_KONTEXT = 8192
KI_ZEICHEN_JE_TOKEN = 3  # vorsichtige Schätzung für deutschen Text (meist 3,5–4 Zeichen je Token)
KI_TOKEN_RESERVE = 256  # Chat-Vorlage, Rollen, Hinweis beim zweiten Versuch
KI_NOCHMAL = "Antworte nur mit gültigem, vollständigem JSON nach dem Schema."
# Rückfragen der KI: nur zu einem Wert eines Eintrags (Zahl, Auswahl, ja/nein), mit höchstens 4 Antworten
KI_RUECKFRAGEN_MAX = 2
KI_FELDWERT = {"anyOf": [{"type": "number"}, {"type": "boolean"}, {"type": "string", "maxLength": KI_ZEICHEN_MAX},
                         {"type": "array", "maxItems": 20, "items": {"type": "string", "maxLength": 100}}]}
KI_FRAGE_MAX = 200
KI_WERTE_MAX = 4
KI_RUECKFRAGE_ARTEN = {"zahl", "auswahl", "janein"}
# Gründliche Deutung im Hintergrund (Diktate): mit Denkphase, Zeit spielt keine Rolle
KI_HINTERGRUND_TIMEOUT = 900
KI_DENKEN_TOKENS = 6000
KI_DENKEN = "Denke gründlich nach, prüfe Zahlen und Völker genau, dann antworte nur mit dem JSON nach dem Schema."
DIKTAT_VERSUCHE = 3
KI_URL = re.compile(r"http://(127\.0\.0\.1|\[::1\]):([0-9]{1,5})/?")
ISO_TAG = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_KI_UNSICHTBAR = re.compile(r"[\x00-\x1f\x7f-\x9f\ud800-\udfff]")

log = logging.getLogger("imker")


def _sonderzahl(name: str):
    raise Fehler(HTTPStatus.BAD_REQUEST, f"Ungültiger Zahlwert: {name}")


def _kommazahl(text: str) -> float:
    zahl = float(text)
    if not math.isfinite(zahl):
        _sonderzahl(text[:20])
    return zahl


def json_lesen(roh):
    """Wie json.loads, lehnt aber NaN, Infinity und Überläufe wie 1e400 ab (Browser können sie nicht lesen)."""
    return json.loads(roh, parse_constant=_sonderzahl, parse_float=_kommazahl)


def _gespeichert(roh: str):
    # Ältere Stände konnten NaN/Infinity enthalten: als null ausliefern wie JSON.stringify
    return json.loads(roh, parse_constant=lambda _: None)


def json_text(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


# ---------------------------------------------------------------------------
# Konfiguration
# ---------------------------------------------------------------------------


class Konfig:
    def __init__(self, env: dict[str, str] | None = None):
        e = os.environ if env is None else env
        hier = Path(__file__).resolve().parent
        self.token, self.token_quelle, self.token_fehler = e.get("IMKER_TOKEN", "").strip(), "IMKER_TOKEN", ""
        datei = e.get("IMKER_TOKEN_FILE", "").strip()
        if not self.token and datei:
            self.token_quelle = datei
            try:
                self.token = Path(datei).read_text(encoding="utf-8").strip()
            except (OSError, ValueError) as err:
                self.token_fehler = f"IMKER_TOKEN_FILE nicht lesbar: {datei} ({err.__class__.__name__})"
        # Zweiter Schlüssel, der nur GET /api/uebersicht öffnet (Home Assistant u. ä.); ohne ihn gilt dort nur der Zugangsschlüssel
        self.lese_token, self.lese_token_fehler = e.get("IMKER_LESE_TOKEN", "").strip(), ""
        datei = e.get("IMKER_LESE_TOKEN_FILE", "").strip()
        if not self.lese_token and datei:
            try:
                self.lese_token = Path(datei).read_text(encoding="utf-8").strip()
            except (OSError, ValueError) as err:
                self.lese_token_fehler = f"IMKER_LESE_TOKEN_FILE nicht lesbar: {datei} ({err.__class__.__name__})"
        if self.lese_token and (len(self.lese_token) < MIN_TOKEN or self.lese_token == self.token):
            self.lese_token, self.lese_token_fehler = "", f"Leseschlüssel zu kurz (unter {MIN_TOKEN} Zeichen) oder gleich dem Zugangsschlüssel – aus"
        self.host = e.get("IMKER_HOST", "127.0.0.1")
        self.port = int(e.get("IMKER_PORT", "8080"))
        self.db = Path(e.get("IMKER_DB", "/var/lib/imker-app/imker.db"))
        standard_app = hier.parent / "imker-app" if (hier.parent / "imker-app").is_dir() else hier / "imker-app"
        self.app_dir = Path(e.get("IMKER_APP_DIR", str(standard_app)))
        self.cors = {o.strip().rstrip("/") for o in e.get("IMKER_CORS", "").split(",") if o.strip()}
        self.foto_dir = self.db.parent / "fotos"
        self.backup_dir = Path(e.get("IMKER_BACKUP_DIR", str(self.db.parent / "sicherungen")))
        self.backup_behalten = int(e.get("IMKER_BACKUP_BEHALTEN", "30"))
        self.stt_cmd = e.get("IMKER_STT_CMD", "").strip()
        # Diktate im Hintergrund gründlich deuten (Standard: an, sobald eine KI eingerichtet ist)
        self.ki_gruendlich = e.get("IMKER_KI_GRUENDLICH", "0").strip().lower() in ("1", "ja", "an", "true")
        self.ki_hintergrund = e.get("IMKER_KI_HINTERGRUND", "1").strip().lower() not in ("0", "nein", "aus", "false")
        try:
            self.ki_hintergrund_timeout = min(3600.0, max(60.0, float(e.get("IMKER_KI_HINTERGRUND_TIMEOUT", KI_HINTERGRUND_TIMEOUT))))
        except ValueError:
            self.ki_hintergrund_timeout = float(KI_HINTERGRUND_TIMEOUT)
        # Fachwörter für Whisper (--prompt), leer schaltet es ab; nur bei whisper-cli ohne eigenes --prompt
        self.stt_prompt = e.get("IMKER_STT_PROMPT", STT_PROMPT).strip()[:400]
        self.name = e.get("IMKER_NAME", "Imker-Server")
        self.ki_url = e.get("IMKER_KI_URL", "").strip()
        self.ki_modell = e.get("IMKER_KI_MODELL", "").strip()[:100] or "lokales Modell"
        self.ki_timeout = KI_TIMEOUT
        roh = e.get("IMKER_KI_TIMEOUT", "").strip()
        if roh:
            try:
                self.ki_timeout = min(float(KI_TIMEOUT_MAX), max(1.0, float(roh)))
            except ValueError:
                pass
        self.ki_kontext = KI_KONTEXT
        roh = e.get("IMKER_KI_KONTEXT", "").strip()
        if roh:
            try:
                self.ki_kontext = min(262144, max(1024, int(roh)))
            except ValueError:
                pass
        # API-Schlüssel des llama-server (wie der Zugangsschlüssel per LoadCredential, nie in der Umgebung von Kindprozessen)
        self.ki_schluessel, self.ki_schluessel_fehler = e.get("IMKER_KI_SCHLUESSEL", "").strip(), ""
        datei = e.get("IMKER_KI_SCHLUESSEL_FILE", "").strip()
        if not self.ki_schluessel and datei:
            try:
                self.ki_schluessel = Path(datei).read_text(encoding="utf-8").strip()
            except (OSError, ValueError) as err:
                self.ki_schluessel_fehler = f"IMKER_KI_SCHLUESSEL_FILE nicht lesbar: {datei} ({err.__class__.__name__})"
        self.csp = e.get("IMKER_CSP", "").strip() or CSP
        # Wiederverbinden nach gelöschten Browserdaten (1.12.0): Tailscale-Konten, die den Schlüssel ohne Eingabe bekommen
        # (leer = Besitzer des Servers laut Tailscale + Konten, die schon mit Schlüssel verbunden waren); „aus“ schaltet ab
        roh = e.get("IMKER_KOPPLUNG_KONTEN", "").strip()
        self.kopplung_aus = roh.lower() in ("aus", "0", "nein", "false")
        self.kopplung_konten = set() if self.kopplung_aus else {x.strip().lower() for x in roh.split(",") if x.strip()}
        # Nur diese Geräte (Tailscale-Adressen, mit Komma getrennt) dürfen über „tailscale serve“ herein; leer = alle im
        # Tailnet. Gesetzt, aber ohne gültige Adresse: niemand von außen (ein Tippfehler darf nichts öffnen)
        roh = [x.strip() for x in e.get("IMKER_GERAETE", "").split(",") if x.strip()]
        self.geraete_beschraenkt = bool(roh)
        self.geraete, self.geraete_ungueltig = set(), []
        for x in roh:
            try:
                self.geraete.add(ipaddress.ip_address(x))
            except ValueError:
                self.geraete_ungueltig.append(x)


# ---------------------------------------------------------------------------
# Datenbank
# ---------------------------------------------------------------------------


class Datenbank:
    def __init__(self, pfad: Path):
        pfad.parent.mkdir(parents=True, exist_ok=True)
        self.pfad = pfad
        self.lock = threading.Lock()
        self.conn = sqlite3.connect(str(pfad), check_same_thread=False, isolation_level=None)
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=FULL")
        self.conn.execute(
            """CREATE TABLE IF NOT EXISTS datensaetze (
                 sammlung  TEXT    NOT NULL,
                 id        TEXT    NOT NULL,
                 geaendert INTEGER NOT NULL,
                 seq       INTEGER NOT NULL,
                 daten     TEXT    NOT NULL,
                 PRIMARY KEY (sammlung, id))"""
        )
        self.conn.execute("CREATE INDEX IF NOT EXISTS idx_seq ON datensaetze(seq)")
        # Kennung der Datenbank: ändert sich bei einer Wiederherstellung → Geräte gleichen vollständig ab
        self.conn.execute("CREATE TABLE IF NOT EXISTS meta (schluessel TEXT PRIMARY KEY, wert TEXT)")
        self.conn.execute("INSERT OR IGNORE INTO meta (schluessel, wert) VALUES ('db_kennung', ?)", (str(uuid.uuid4()),))

    def kennung(self) -> str:
        with self.lock:
            return self.conn.execute("SELECT wert FROM meta WHERE schluessel = 'db_kennung'").fetchone()[0]

    def neue_kennung(self) -> str:
        neu = str(uuid.uuid4())
        with self.lock:
            self.conn.execute("INSERT OR REPLACE INTO meta (schluessel, wert) VALUES ('db_kennung', ?)", (neu,))
        return neu

    def schliessen(self) -> None:
        """Schreibt die WAL in die Datenbank zurück und schließt die Verbindung."""
        with self.lock:
            try:
                self.conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            finally:
                self.conn.close()

    def seq(self) -> int:
        with self.lock:
            return self.conn.execute("SELECT COALESCE(MAX(seq), 0) FROM datensaetze").fetchone()[0]

    def anzahl(self) -> int:
        with self.lock:
            # json_valid: alte Zeilen mit NaN ließen json_extract auf SQLite < 3.42 scheitern
            return self.conn.execute(
                "SELECT COUNT(*) FROM datensaetze "
                "WHERE (CASE WHEN json_valid(daten) THEN json_extract(daten, '$.geloescht') END) IS NOT 1"
            ).fetchone()[0]

    def auffaelligkeiten(self) -> tuple[int, int]:
        """Zeilen aus älteren Versionen, die heute abgelehnt würden: (Zeitstempel unplausibel, kein gültiges JSON)."""
        with self.lock:
            zeit = self.conn.execute(
                "SELECT COUNT(*) FROM datensaetze WHERE geaendert < 0 OR geaendert > ?", (jetzt_ms() + ZUKUNFT_MS,)
            ).fetchone()[0]
            kaputt = self.conn.execute("SELECT COUNT(*) FROM datensaetze WHERE NOT json_valid(daten)").fetchone()[0]
        return zeit, kaputt

    def uebernehmen(self, aenderungen: list[tuple]) -> int:
        """Speichert Änderungen (sammlung, datensatz[, json]); ein Datensatz gewinnt nur, wenn er neuer ist.
        Liefert Anzahl übernommener."""
        uebernommen = 0
        with self.lock:
            cur = self.conn.cursor()
            cur.execute("BEGIN IMMEDIATE")
            try:
                seq = cur.execute("SELECT COALESCE(MAX(seq), 0) FROM datensaetze").fetchone()[0]
                for sammlung, r, *daten in aenderungen:
                    alt = cur.execute(
                        "SELECT geaendert FROM datensaetze WHERE sammlung = ? AND id = ?", (sammlung, r["id"])
                    ).fetchone()
                    if alt is not None and alt[0] >= r["geaendert"]:
                        continue
                    seq += 1
                    cur.execute(
                        "INSERT INTO datensaetze (sammlung, id, geaendert, seq, daten) VALUES (?, ?, ?, ?, ?) "
                        "ON CONFLICT(sammlung, id) DO UPDATE SET geaendert = excluded.geaendert, "
                        "seq = excluded.seq, daten = excluded.daten",
                        (sammlung, r["id"], r["geaendert"], seq, daten[0] if daten else json_text(r)),
                    )
                    uebernommen += 1
                cur.execute("COMMIT")
            except Exception:
                cur.execute("ROLLBACK")
                raise
        return uebernommen

    def alle(self, sammlung: str) -> list[dict]:
        with self.lock:
            zeilen = self.conn.execute("SELECT daten FROM datensaetze WHERE sammlung = ?", (sammlung,)).fetchall()
        return [_gespeichert(d) for (d,) in zeilen]

    def hole(self, sammlung: str, id_: str) -> dict | None:
        with self.lock:
            zeile = self.conn.execute("SELECT daten FROM datensaetze WHERE sammlung = ? AND id = ?", (sammlung, id_)).fetchone()
        return _gespeichert(zeile[0]) if zeile else None

    def ersetzen(self, sammlung: str, r: dict, vorher: int) -> bool:
        """Schreibt r nur, wenn der gespeicherte Stand noch geaendert == vorher hat (keine Änderung dazwischen)."""
        with self.lock:
            cur = self.conn.cursor()
            cur.execute("BEGIN IMMEDIATE")
            try:
                alt = cur.execute("SELECT geaendert FROM datensaetze WHERE sammlung = ? AND id = ?", (sammlung, r["id"])).fetchone()
                if alt is None or alt[0] != vorher or r["geaendert"] <= vorher:
                    cur.execute("ROLLBACK")
                    return False
                seq = cur.execute("SELECT COALESCE(MAX(seq), 0) FROM datensaetze").fetchone()[0] + 1
                cur.execute("UPDATE datensaetze SET geaendert = ?, seq = ?, daten = ? WHERE sammlung = ? AND id = ?",
                            (r["geaendert"], seq, json_text(r), sammlung, r["id"]))
                cur.execute("COMMIT")
                return True
            except Exception:
                cur.execute("ROLLBACK")
                raise

    def seit(self, seq: int, grenze: int | None = None) -> tuple[list[dict], int, bool]:
        grenze = SEITE if grenze is None else grenze
        zeilen, groesse, mehr = [], 0, False
        with self.lock:
            cur = self.conn.execute(
                "SELECT sammlung, daten, seq FROM datensaetze WHERE seq > ? ORDER BY seq LIMIT ?", (seq, grenze + 1)
            )
            for zeile in cur:
                if len(zeilen) >= grenze or (zeilen and groesse + len(zeile[1]) > SEITE_BYTES):
                    mehr = True
                    break
                zeilen.append(zeile)
                groesse += len(zeile[1])
            cur.close()
            gesamt = self.conn.execute("SELECT COALESCE(MAX(seq), 0) FROM datensaetze").fetchone()[0]
        bis = zeilen[-1][2] if mehr else gesamt
        return [{"sammlung": s, "datensatz": _gespeichert(d)} for s, d, _ in zeilen], bis, mehr

    def export(self) -> dict:
        daten: dict[str, list] = {s: [] for s in sorted(SAMMLUNGEN)}
        with self.lock:
            for sammlung, roh in self.conn.execute("SELECT sammlung, daten FROM datensaetze ORDER BY sammlung, id"):
                r = _gespeichert(roh)
                if not r.get("geloescht"):
                    daten.setdefault(sammlung, []).append(r)
        return {"format": FORMAT, "version": 1, "erstellt": dt.datetime.now(dt.timezone.utc).isoformat(), "quelle": "pi-server", "daten": daten}

    def sichern(self, ziel: Path) -> None:
        ziel.parent.mkdir(parents=True, exist_ok=True)
        with self.lock:
            dst = sqlite3.connect(str(ziel))
            try:
                self.conn.backup(dst)
            finally:
                dst.close()


def erinnerungs_liste(aufgaben: list[dict], voelker: list[dict]) -> list[dict]:
    """Offene Aufgaben als Zeilen für die Erinnerung der Android-App: [{"datum", "text", "anzahl"}], nach Datum sortiert.
    Gleiche Aufgabe am gleichen Tag für mehrere Völker wird eine Zeile („Völker 5, 6: Gemülldiagnose“).
    Gleiche Regeln wie erinnerungsListe() in imker-app/js/android.js – beide Tests prüfen dasselbe Beispiel."""
    nummer = {v.get("id"): v.get("nummer") for v in voelker if isinstance(v, dict)}
    gruppen: dict[tuple, dict] = {}
    for a in aufgaben:
        if not isinstance(a, dict) or a.get("erledigt") or a.get("geloescht") or not a.get("faellig"):
            continue
        datum, titel = str(a["faellig"]), str(a.get("titel") or "Aufgabe")
        g = gruppen.setdefault((datum, titel), {"datum": datum, "titel": titel, "nummern": [], "anzahl": 0})
        g["anzahl"] += 1
        n = nummer.get(a.get("volkId"))
        if n not in (None, ""):
            g["nummern"].append(str(n))

    def reihenfolge(n: str):
        try:
            return (0, float(n), n)
        except ValueError:
            return (1, 0.0, n)

    zeilen = []
    for g in sorted(gruppen.values(), key=lambda g: g["datum"]):
        n = sorted(set(g["nummern"]), key=reihenfolge)
        voelker_text = f"Volk {n[0]}: " if len(n) == 1 else f"Völker {', '.join(n)}: " if n else ""
        zeilen.append({"datum": g["datum"], "text": voelker_text + g["titel"], "anzahl": g["anzahl"]})
    return zeilen[:200]


# ---------------------------------------------------------------------------
# Übersicht (GET /api/uebersicht): nur lesen, für Anzeigen wie Home Assistant
# ---------------------------------------------------------------------------
# Hinweise und Varroa-Ampel folgen denselben Regeln wie imker-app/js/logik.js und volkaktionen.js.
# tests/test_uebersicht.py vergleicht beide mit zufälligen Daten: Änderungen dort gehören auch hierher.

UEBERSICHT_GEWICHT_TAGE = 400
STUFEN_RANG = {"dringend": 0, "warnung": 1, "hinweis": 2}
SCHWARMZELLEN = {"bestiftet": "bestiftet", "offen": "mit Larve", "verdeckelt": "verdeckelt"}
VOLK_STATUS = {"aufgeloest": "aufgelöst", "vereinigt": "vereinigt", "eingegangen": "eingegangen", "verkauft": "verkauft",
               "abgeschwaermt": "abgeschwärmt"}
WIRKSAME_VERFAHREN = ("brutentnahme", "brutpause", "kunstschwarm")
VARROA_PHASEN = (  # von, bis, Name, Gemülldiagnose (rot, gelb), Bienenprobe in % (rot, gelb)
    ("03-01", "06-30", "Trachtzeit", (10, 5), None),
    ("07-01", "08-15", "Beginn der Sommerpflege", (10, 5), (5, 1)),
    ("08-16", "09-30", "Ende der Sommerpflege", (10, 5), (5, 2)),
    ("10-01", "10-31", "Reinvasionsphase", (10, 5), None),
    ("11-01", "02-29", "Restentmilbung / Winter", (0.5, None), None),
)
AMPEL_TEXT = {"rot": "akute Gefahr", "gelb": "erhöhter Befall", "gruen": "keine Gefahr"}


def _zahl(x) -> float:
    """Wie Number() in JavaScript, soweit es Datensätze betrifft."""
    if x is None:
        return 0.0
    if isinstance(x, str):
        x = x.strip() or "0"
    try:
        return float(x)
    except (TypeError, ValueError, OverflowError):
        return math.nan


def _runden(x: float, stellen: int = 1) -> float:
    f = 10 ** stellen
    return math.floor(x * f + 0.5) / f


def _tag(iso) -> dt.date | None:
    if not isinstance(iso, str) or not ISO_TAG.fullmatch(iso):
        return None
    try:
        return dt.date.fromisoformat(iso)
    except ValueError:
        return None


def _tage(von: str, bis: str) -> int:
    return (dt.date.fromisoformat(bis) - dt.date.fromisoformat(von)).days


def _im_zeitraum(iso: str, von: str, bis: str) -> bool:
    mt = iso[5:]
    return von <= mt <= bis if von <= bis else mt >= von or mt <= bis


def _aktiv(v: dict) -> bool:
    return not v.get("status") or v["status"] == "aktiv"


def _hat(e: dict, feld: str, wert: str) -> bool:
    return isinstance(e.get(feld), list) and wert in e[feld]


def _neueste_zuerst(eintraege: list[dict]) -> list[dict]:
    return sorted(eintraege, key=lambda e: (e["datum"], _zahl(e.get("erstellt"))), reverse=True)


def _letzter(eintraege: list[dict], typ: str, bis: str) -> dict | None:
    """Erwartet die Einträge schon neueste zuerst."""
    return next((e for e in eintraege if e.get("typ") == typ and e["datum"] <= bis), None)


def varroa_bewertung(e: dict) -> dict:
    """Ampel eines Varroa-Eintrags: {"wert", "einheit", "stufe"}, stufe None ohne Schwelle oder ohne Zählung."""
    _, _, _, gemuell, prozent = next(p for p in VARROA_PHASEN if _im_zeitraum(e["datum"], p[0], p[1]))
    methode = e.get("methode") or "gemuell"
    res = {"wert": None, "einheit": "", "stufe": None}
    milben = math.nan if e.get("milben") in (None, "") else _zahl(e["milben"])
    if not math.isfinite(milben) or milben < 0:
        return res

    def anzeige(roh: float, schwellen) -> float:
        # Liegt der gerundete Wert auf der anderen Seite einer Schwelle, zwei Stellen und zur sicheren Seite gerundet
        w = _runden(roh)
        for s in schwellen:
            if s is not None and ((roh < s) != (w < s) or (roh > s) != (w > s)):
                return math.floor(roh * 100 + 1e-9) / 100 if roh < s else math.ceil(roh * 100 - 1e-9) / 100
        return w

    if methode in ("gemuell", "nachbehandlung"):
        tage = _zahl(e.get("tage"))
        roh = milben / (tage if tage > 0 else 1)
        rot, gelb = gemuell
        res["einheit"] = "Milben/Tag"
        if methode == "nachbehandlung":
            res["wert"] = _runden(roh)
            return res
        res["wert"] = anzeige(roh, (gelb, rot))
        res["stufe"] = "rot" if roh > rot else "gelb" if gelb is not None and roh >= gelb else "gruen"
        return res
    gramm = _zahl(e.get("gramm"))
    roh = milben * 10 / (gramm if gramm > 0 else 50)
    res["einheit"] = "% Befall"
    if not prozent:
        res["wert"] = _runden(roh)
        return res
    rot, gelb = prozent
    res["wert"] = anzeige(roh, (gelb, rot))
    res["stufe"] = "rot" if roh >= rot else "gelb" if roh >= gelb else "gruen"
    return res


def _faulbrut_verdacht(ev: list[dict], heute: str, frist: float = 60) -> dict | None:
    for e in ev:
        if e.get("typ") != "durchsicht" or e["datum"] > heute:
            continue
        if e.get("faulbrutAusgeraeumt"):
            return None
        if _hat(e, "krankheit", "faulbrut_verdacht"):
            return e if _tage(e["datum"], heute) <= frist else None
    return None


def _wirksam(e: dict) -> bool:
    return e.get("typ") == "behandlung" and (e.get("art") != "biotechnisch" or e.get("verfahren") in WIRKSAME_VERFAHREN)


def hinweise_fuer_volk(volk: dict, ev: list[dict], heute: str, betrieb: dict) -> list[dict]:
    """Wie empfehlungenFuerVolk() in logik.js, ohne die langen Texte. ev: Einträge des Volkes, neueste zuerst."""
    liste: list[dict] = []

    def add(stufe: str, id_: str, titel: str) -> None:
        liste.append({"volkId": volk["id"], "stufe": stufe, "id": id_, "titel": titel})

    if not _aktiv(volk):
        fb = _faulbrut_verdacht(ev, heute, math.inf)
        gemeldet = volk.get("faulbrutGemeldet")
        if fb and not (isinstance(gemeldet, str) and gemeldet >= fb["datum"]):
            add("dringend", "faulbrut", f"Faulbrut-Verdacht – Volk {VOLK_STATUS.get(volk['status'], volk['status'])}, Meldung offen")
        return liste

    fb = _faulbrut_verdacht(ev, heute)
    ds = _letzter(ev, "durchsicht", heute)
    seit = _tage(ds["datum"], heute) if ds else None
    schwarmzeit = _im_zeitraum(heute, "04-15", "07-15")
    saison = _im_zeitraum(heute, "03-15", "10-15")
    if not ds:
        if saison:
            add("hinweis", "erste-durchsicht", "Noch keine Durchsicht erfasst")
    elif schwarmzeit and seit > 9:
        add("warnung", "schwarmkontrolle", "Schwarmkontrolle fällig")
    elif saison and not schwarmzeit and seit > 21:
        add("hinweis", "durchsicht", "Durchsicht fällig")

    if ds and seit <= 14:
        def gemacht(*namen: str) -> bool:
            return any(_hat(ds, "massnahmen", n) for n in namen)

        zellen = ds.get("weiselzellen")
        if isinstance(zellen, str) and zellen in SCHWARMZELLEN and not gemacht(
                "weiselzellen_gebrochen", "zwischenableger", "ableger_gebildet", "brutwaben_entnommen"):
            add("dringend", "schwarmzellen", f"Schwarmzellen ({SCHWARMZELLEN[zellen]})")
        if ds.get("weiselrichtig") is False:
            add("dringend", "weisellos", "Volk weisellos")
        elif _im_zeitraum(ds["datum"], "03-15", "09-30") and ds.get("weiselrichtig") is not True and all(
                ds.get(f) is False for f in ("koeniginGesehen", "stifte", "offeneBrut")):
            add("warnung", "weiselrichtigkeit", "Weiselrichtigkeit prüfen")
        if ds.get("futter") == "knapp":
            add("warnung", "futter", "Futter knapp")
        if ds.get("platz") == "eng" and not gemacht("honigraum_auf", "erweitert", "mittelwaende", "ableger_gebildet", "zwischenableger"):
            add("warnung", "platz", "Volk braucht Platz")

    if fb:
        add("dringend", "faulbrut", "Faulbrut-Verdacht – anzeigepflichtig")

    messungen = [e for e in ev if e.get("typ") == "varroa" and e.get("methode") != "nachbehandlung"]
    vd = _letzter(messungen, "varroa", heute)
    vb = varroa_bewertung(vd) if vd else None
    v_alter = _tage(vd["datum"], heute) if vd else math.inf

    if ds and seit <= 60:
        if seit <= 14 and _hat(ds, "krankheit", "drohnenbruetig"):
            add("warnung", "drohnenbruetig", "Volk drohnenbrütig")
        if seit <= 14 and _hat(ds, "krankheit", "raeuberei"):
            add("warnung", "raeuberei", "Räuberei")
        if seit <= 14 and _hat(ds, "krankheit", "verkrueppelte_fluegel"):
            add("hinweis", "dwv", "Verkrüppelte Flügel gesehen")
        if seit <= 30 and ds.get("brutbild") == "lueckig":
            if vb and v_alter <= 30 and vb["stufe"] in ("rot", "gelb"):
                add("hinweis", "varroose", "Lückiges Brutbild bei hohem Befall")
            else:
                add("hinweis", "brutbild", "Lückiges Brutbild – Ursache klären")
        letzte = [e for e in ev if e.get("typ") == "durchsicht" and e["datum"] <= heute][:2]
        if len(letzte) == 2 and all(_hat(e, "krankheit", "kalkbrut") for e in letzte) and _tage(letzte[1]["datum"], letzte[0]["datum"]) <= 60:
            add("hinweis", "kalkbrut", "Kalkbrut wiederholt")

    behandlung = _letzter([e for e in ev if _wirksam(e)], "behandlung", heute)
    if vb and vb["stufe"] in ("rot", "gelb") and not (behandlung and behandlung["datum"] >= vd["datum"]):
        w = vb["wert"]
        wert = str(int(w) if w == int(w) else w).replace(".", ",")
        add("dringend" if vb["stufe"] == "rot" else "warnung", "varroa",
            f"Varroa: {wert} {vb['einheit']} ({AMPEL_TEXT[vb['stufe']]})" if v_alter <= 21 else
            f"Varroa: Befund vom {vd['datum'][8:10]}.{vd['datum'][5:7]}. noch offen – behandeln oder neu messen")
    if _im_zeitraum(heute, "07-01", "10-31") and v_alter > 16:
        add("hinweis", "varroa-kontrolle", "Varroa-Kontrolle fällig")
    elif _im_zeitraum(heute, "04-15", "06-30") and v_alter > 30:
        add("hinweis", "varroa-kontrolle", "Varroa-Kontrolle")
    elif _im_zeitraum(heute, "11-15", "01-15"):
        jahr = int(heute[:4])
        winter = f"{jahr if heute[5:] >= '11-01' else jahr - 1}-11-01"
        stufe = vb["stufe"] if vb and vd["datum"] >= winter else None
        if stufe in ("rot", "gelb") and not (behandlung and behandlung["datum"] >= vd["datum"]):
            add("dringend", "restentmilbung", "Restentmilbung durchführen")
        elif stufe != "gruen" and not any(_wirksam(e) and winter <= e["datum"] <= heute for e in ev):
            add("hinweis", "restentmilbung", "Restentmilbung prüfen")

    ziel = _zahl(betrieb.get("einfuetterungZiel"))
    if ziel > 0 and _im_zeitraum(heute, "08-01", "09-30") and _summe(ev, "fuetterung", f"{heute[:4]}-07-01", heute) < ziel:
        add("hinweis", "einfuetterung", "Einfütterung")

    koenigin = volk.get("koenigin")
    kj = _zahl(koenigin.get("jahr")) if isinstance(koenigin, dict) else 0
    if kj and int(heute[:4]) - kj >= 3 and _im_zeitraum(heute, "05-15", "08-15"):
        add("hinweis", "koenigin-alt", f"Königin von {int(kj)}")
    return sorted(liste, key=lambda h: STUFEN_RANG[h["stufe"]])


def _summe(eintraege: list[dict], typ: str, von: str, bis: str) -> float:
    werte = (_zahl(e.get("menge")) for e in eintraege if e.get("typ") == typ and von <= e["datum"] <= bis)
    return sum(w for w in werte if math.isfinite(w))


def _tsk_hinweis(voelker: list[dict], je_volk: dict[str, list[dict]], heute: str, betrieb: dict) -> dict | None:
    """Meldung an die Tierseuchenkasse im Januar, wie tskHinweis() in logik.js."""
    jahr = int(heute[:4])
    if not _im_zeitraum(heute, "01-01", "01-31") or str(betrieb.get("tskGemeldet") or "") == str(jahr):
        return None

    def tag_aus(ms) -> str | None:
        if isinstance(ms, bool) or not isinstance(ms, (int, float)) or ms <= 0:
            return None
        return dt.datetime.fromtimestamp(ms / 1000).date().isoformat()

    def zeitraum(v: dict) -> tuple[str, str]:
        start = v["gegruendet"] if _tag(v.get("gegruendet")) else tag_aus(v.get("erstellt"))
        if _aktiv(v):
            return start or "", "9999-12-31"
        abgang = next((e["datum"] for e in je_volk.get(v["id"], []) if e.get("typ") == "abgang" or
                       (e.get("typ") == "notiz" and str(e.get("text") or "").startswith("Status geändert"))), None)
        return start or "", v.get("statusDatum") or abgang or tag_aus(v.get("geaendert")) or "0000-01-01"

    zeiten = [zeitraum(v) for v in voelker]
    von, bis = f"{jahr - 1}-01-01", f"{jahr - 1}-12-31"
    tage = {von} | {s for s, _ in zeiten if von < s <= bis} | {heute}
    if not any(s <= t <= e for t in tage for s, e in zeiten):
        return None
    return {"volkId": None, "stufe": "dringend" if heute[5:] >= "01-20" else "hinweis", "id": "tsk-meldung",
            "titel": f"Höchstbesatz {jahr} an die Tierseuchenkasse melden (NRW: bis 31.1.)"}


def _rueckstellungen(datensaetze: list[dict]) -> dict[str, dict]:
    """„Später“ und „Als Aufgabe merken“ aus der App, wie rueckstellungenAusDatensaetzen() in volkaktionen.js."""
    liste: dict[str, dict] = {}
    stand: dict[str, float] = {}
    alt = next((r for r in datensaetze if r.get("id") == "zurueckgestellt" and not r.get("geloescht")), None)
    if alt and isinstance(alt.get("liste"), dict):
        for s, w in alt["liste"].items():
            liste[s], stand[s] = {"bis": w} if isinstance(w, str) else w, alt.get("geaendert") or 0
    for r in datensaetze:
        id_ = r.get("id")
        if not isinstance(id_, str) or not id_.startswith("zurueckgestellt|"):
            continue
        s = id_.split("|", 1)[1]
        if s in stand and stand[s] > (r.get("geaendert") or 0):
            continue
        stand[s] = r.get("geaendert") or 0
        if r.get("geloescht"):
            liste.pop(s, None)
        else:
            liste[s] = {"bis": r["bis"] if isinstance(r.get("bis"), str) else None, "aufgabe": r.get("aufgabe"), "stufe": r.get("stufe")}
    return liste


def hinweise_liste(voelker: list[dict], je_volk: dict[str, list[dict]], aufgaben: list[dict], einstellungen: list[dict], heute: str) -> list[dict]:
    """Sichtbare Hinweise aller Völker wie auf der Startseite der App, Dringendes zuerst."""
    betrieb = {"einfuetterungZiel": 15, **next((r for r in einstellungen if r.get("id") == "betrieb" and not r.get("geloescht")), {})}
    offen = {a["id"] for a in aufgaben if not a.get("erledigt")}
    spaeter = _rueckstellungen(einstellungen)
    alle = [h for v in sorted(voelker, key=lambda v: not _aktiv(v)) for h in hinweise_fuer_volk(v, je_volk.get(v["id"], []), heute, betrieb)]
    tsk = _tsk_hinweis(voelker, je_volk, heute, betrieb)
    if tsk:
        alle.append(tsk)

    def zurueckgestellt(h: dict) -> bool:
        w = spaeter.get(f"{h['id']}|{h['volkId'] or 'null'}")
        if not isinstance(w, dict) or h["stufe"] == "dringend":
            return False
        if STUFEN_RANG[h["stufe"]] < STUFEN_RANG.get(w.get("stufe"), 2):
            return False
        if isinstance(w.get("bis"), str):
            return w["bis"] > heute
        return bool(w.get("aufgabe")) and w["aufgabe"] in offen

    return sorted((h for h in alle if not zurueckgestellt(h)), key=lambda h: STUFEN_RANG[h["stufe"]])


def _nummer_schluessel(n: str) -> tuple:
    try:
        return (0, float(n), n)
    except ValueError:
        return (1, 0.0, n)


def _voelker_text(nummern: set[str], aktive: set[str]) -> str:
    if len(nummern) > 2 and nummern == aktive:
        return f"Alle {len(nummern)} Völker: "
    n = sorted(nummern, key=_nummer_schluessel)
    return f"Volk {n[0]}: " if len(n) == 1 else f"Völker {', '.join(n)}: " if n else ""


def uebersicht(roh: dict[str, list[dict]], heute: str) -> dict:
    """Zusammenfassung für Anzeigen: keine Notizen, keine Koordinaten, keine Kontaktdaten."""
    def gueltig(sammlung: str) -> list[dict]:
        return [r for r in roh.get(sammlung, []) if isinstance(r, dict) and r.get("id") and not r.get("geloescht")]

    voelker, aufgaben = gueltig("voelker"), gueltig("aufgaben")
    eintraege = [e for e in gueltig("eintraege") if _tag(e.get("datum"))]
    staende = {s["id"]: str(s.get("name") or "") for s in gueltig("staende")}
    je_volk: dict[str, list[dict]] = {}
    for e in _neueste_zuerst(eintraege):
        je_volk.setdefault(e.get("volkId"), []).append(e)
    nummer = {v["id"]: str(v.get("nummer") or "?") for v in voelker}
    aktive = sorted((v for v in voelker if _aktiv(v)), key=lambda v: _nummer_schluessel(nummer[v["id"]]))
    aktive_nummern = {nummer[v["id"]] for v in aktive}

    def volk_zeile(v: dict) -> dict:
        ev = je_volk.get(v["id"], [])
        ds = _letzter(ev, "durchsicht", heute)
        vd = _letzter([e for e in ev if e.get("methode") != "nachbehandlung"], "varroa", heute)
        gewichte = [{"datum": e["datum"], "kg": _runden(_zahl(e["kg"]))} for e in ev
                    if e.get("typ") == "gewicht" and _zahl(e.get("kg")) > 0 and e["datum"] <= heute]
        ab = (dt.date.fromisoformat(heute) - dt.timedelta(days=UEBERSICHT_GEWICHT_TAGE)).isoformat()
        return {"id": v["id"], "nummer": nummer[v["id"]], "name": str(v.get("name") or ""), "stand": staende.get(v.get("standId"), ""),
                "durchsicht": ds["datum"] if ds else None,
                "gewicht": gewichte[0] if gewichte else None, "gewicht_vorher": gewichte[1] if len(gewichte) > 1 else None,
                "gewichte": [g for g in gewichte if g["datum"] >= ab][:200][::-1],
                "varroa": {**varroa_bewertung(vd), "datum": vd["datum"]} if vd else None}

    gruppen: dict[tuple, dict] = {}
    for a in aufgaben:
        if a.get("erledigt"):
            continue
        datum = a["faellig"] if _tag(a.get("faellig")) else None
        titel = str(a.get("titel") or "Aufgabe")
        g = gruppen.setdefault((datum, titel), {"nummern": set(), "anzahl": 0})
        g["anzahl"] += 1
        ids = [a.get("volkId"), *(a["volkIds"] if isinstance(a.get("volkIds"), list) else [])]
        g["nummern"] |= {nummer[i] for i in ids if isinstance(i, str) and i in nummer}
    aufgaben_liste = [{"datum": d, "text": _voelker_text(g["nummern"], aktive_nummern) + t, "anzahl": g["anzahl"]}
                      for (d, t), g in sorted(gruppen.items(), key=lambda x: (x[0][0] or "9999", x[0][1]))]

    hgruppen: dict[tuple, set] = {}
    for h in hinweise_liste(voelker, je_volk, aufgaben, gueltig("einstellungen") + [
            r for r in roh.get("einstellungen", []) if isinstance(r, dict) and r.get("geloescht")], heute):
        hgruppen.setdefault((h["stufe"], h["titel"]), set()).update({nummer[h["volkId"]]} if h["volkId"] else set())

    return {"ok": True, "format": 1, "datum": heute,
            "voelker": [volk_zeile(v) for v in aktive],
            "aufgaben": aufgaben_liste[:200],
            "hinweise": [{"stufe": s, "text": _voelker_text(n, aktive_nummern) + t} for (s, t), n in hgruppen.items()],
            "jahr": {"honig_kg": _runden(_summe(eintraege, "ernte", f"{heute[:4]}-01-01", heute)),
                     "futter_kg": _runden(_summe(eintraege, "fuetterung", f"{heute[:4]}-01-01", heute))}}


def jetzt_ms() -> int:
    return int(dt.datetime.now(dt.timezone.utc).timestamp() * 1000)


def pruefe_datensatz(sammlung, r, jetzt: int | None = None) -> str | None:
    if not isinstance(sammlung, str):
        return "ungültige Sammlung"
    if sammlung not in SAMMLUNGEN:
        return f"unbekannte Sammlung: {sammlung[:50]!r}"
    if not isinstance(r, dict):
        return "Datensatz muss ein Objekt sein"
    if not isinstance(r.get("id"), str) or not 0 < len(r["id"]) <= 100:
        return "Datensatz ohne gültige id"
    g = r.get("geaendert")
    if type(g) not in (int, float) or not 0 <= g <= MAX_ZAHL:  # NaN/inf scheitern am Vergleich
        return "Datensatz ohne gültigen Zeitstempel (geaendert)"
    if g > (jetzt_ms() if jetzt is None else jetzt) + ZUKUNFT_MS:
        return f"Zeitstempel von {r['id']!r} liegt in der Zukunft – Uhrzeit des Geräts prüfen"
    return None


# ---------------------------------------------------------------------------
# Sicherung
# ---------------------------------------------------------------------------


def sicherung_erstellen(k: Konfig, db: Datenbank | None = None) -> Path:
    db = db or Datenbank(k.db)
    stempel = dt.datetime.now().strftime("%Y-%m-%d_%H%M%S")
    ziel = k.backup_dir / f"imker-{stempel}.db"
    db.sichern(ziel)
    als_json = ziel.with_suffix(".json")
    als_json.write_text(json.dumps(db.export(), ensure_ascii=False, allow_nan=False), encoding="utf-8")
    behalten = k.backup_behalten
    if behalten < 1:
        log.warning("IMKER_BACKUP_BEHALTEN=%s ist ungültig – es bleibt mindestens die neueste Sicherung", behalten)
        behalten = 1
    # Die neue Sicherung bleibt immer, auch wenn die Uhr falsch ging und ihr Name „älter“ aussieht
    for muster, neu in (("imker-*.db", ziel), ("imker-*.json", als_json)):
        alte = sorted(p for p in k.backup_dir.glob(muster) if p != neu)
        for p in alte[: max(0, len(alte) - (behalten - 1))]:
            p.unlink(missing_ok=True)
    # Ein Fehler bei den Fotos darf die Sicherung der Daten nicht scheitern lassen
    try:
        fotos_kopieren(k.foto_dir, k.backup_dir / "fotos")
        fotos_aufraeumen(k, db)
    except OSError as err:
        log.error("Fotos nicht vollständig gesichert: %s", err)
    return ziel


# ---------------------------------------------------------------------------
# Fotos an Einträgen: fotos/<id>.jpg neben der Datenbank. Ein Foto ändert sich nie, darum gibt es in den Sicherungen
# nur eine Kopie je Foto (sicherungen/fotos) statt einer je Nacht.
# ---------------------------------------------------------------------------


def foto_speichern(k: Konfig, fid: str, daten: bytes) -> bool:
    """Legt ein Foto ab (vollständig oder gar nicht). False: gab es schon."""
    ziel = k.foto_dir / f"{fid}.jpg"
    if ziel.exists():
        return False
    k.foto_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd, neu = tempfile.mkstemp(prefix=".", suffix=".neu", dir=k.foto_dir)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(daten)
            f.flush()
            os.fsync(f.fileno())
        os.replace(neu, ziel)
    except BaseException:
        Path(neu).unlink(missing_ok=True)
        raise
    return True


def fotos_kopieren(von: Path, nach: Path) -> int:
    """Fehlende Fotos kopieren, vorhandene bleiben unangetastet."""
    zahl = 0
    for p in sorted(von.glob("*.jpg")) if von.is_dir() else []:
        ziel = nach / p.name
        if p.is_symlink() or ziel.exists():
            continue
        nach.mkdir(mode=0o700, parents=True, exist_ok=True)
        neu = ziel.with_suffix(".neu")
        shutil.copyfile(p, neu)
        os.replace(neu, ziel)
        zahl += 1
    return zahl


def fotos_aufraeumen(k: Konfig, db: Datenbank) -> int:
    """Fotos löschen, die seit FOTO_GNADE_TAGE kein Eintrag mehr nennt – auch aus den Sicherungen.
    Wann es zuerst auffiel, steht als Zeit einer leeren Datei <id>.weg daneben."""
    benutzt = {f for e in db.alle("eintraege") if not e.get("geloescht") and isinstance(e.get("fotos"), list)
               for f in e["fotos"] if isinstance(f, str)}
    zahl = 0
    for p in sorted(k.foto_dir.glob("*.jpg")) if k.foto_dir.is_dir() else []:
        marke = p.with_suffix(".weg")
        if p.stem in benutzt:
            marke.unlink(missing_ok=True)
        elif not marke.exists():
            marke.touch()
        elif time.time() - marke.stat().st_mtime > FOTO_GNADE_TAGE * 86400:
            for x in (k.backup_dir / "fotos" / p.name, p, marke):
                x.unlink(missing_ok=True)
            zahl += 1
    return zahl


def port_belegt(k: Konfig) -> bool:
    familie = socket.AF_INET6 if ":" in k.host else socket.AF_INET
    with socket.socket(familie, socket.SOCK_STREAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind((k.host, k.port))
        except OSError:
            return True
    return False


def wiederherstellen(k: Konfig, datei: Path) -> Path | None:
    """Spielt eine Sicherung nach k.db zurück (Dienst muss gestoppt sein). Liefert die Kopie des alten Stands."""
    quelle = Path(datei).resolve()
    if not quelle.is_file():
        raise SystemExit(f"Sicherung nicht gefunden: {quelle}")
    if port_belegt(k):
        raise SystemExit(f"Port {k.port} ist belegt – läuft der Dienst noch? Zuerst: sudo systemctl stop imker-app")
    try:
        src = sqlite3.connect(quelle.as_uri() + "?mode=ro&immutable=1", uri=True)
    except sqlite3.DatabaseError as err:
        raise SystemExit(f"Sicherung lässt sich nicht öffnen: {quelle} ({err})")
    try:
        try:
            pruefung = src.execute("PRAGMA integrity_check").fetchone()[0]
            anzahl = src.execute("SELECT COUNT(*) FROM datensaetze").fetchone()[0]
        except sqlite3.DatabaseError as err:
            raise SystemExit(f"Keine gültige Sicherung: {quelle} ({err})")
        if pruefung != "ok":
            raise SystemExit(f"Sicherung ist beschädigt: {quelle} ({pruefung})")
        vorher = None
        besitzer = None
        if k.db.exists():
            besitzer = k.db.stat()
            # Alten Stand (samt liegengebliebener WAL) aufheben, dann WAL sauber auflösen
            alt = Datenbank(k.db)
            try:
                vorher = k.backup_dir / f"vor-wiederherstellung-{dt.datetime.now().strftime('%Y-%m-%d_%H%M%S')}.db"
                alt.sichern(vorher)
            finally:
                alt.schliessen()
        k.db.parent.mkdir(parents=True, exist_ok=True)
        neu = k.db.with_name(k.db.name + ".neu")
        for p in (neu, Path(f"{neu}-wal"), Path(f"{neu}-shm")):
            p.unlink(missing_ok=True)
        dst = sqlite3.connect(str(neu))
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()
    db = Datenbank(neu)
    try:
        kennung = db.neue_kennung()
    finally:
        db.schliessen()
    for p in (Path(f"{neu}-wal"), Path(f"{neu}-shm"), Path(f"{k.db}-wal"), Path(f"{k.db}-shm")):
        p.unlink(missing_ok=True)
    os.replace(neu, k.db)
    if besitzer is not None and hasattr(os, "geteuid") and os.geteuid() == 0:
        os.chown(k.db, besitzer.st_uid, besitzer.st_gid)
    # Fotos aus dem Ordner neben der Sicherung zurückholen, soweit sie fehlen
    fotos_kopieren(quelle.parent / "fotos", k.foto_dir)
    if besitzer is not None and hasattr(os, "geteuid") and os.geteuid() == 0 and k.foto_dir.is_dir():
        for p in (k.foto_dir, *k.foto_dir.iterdir()):
            os.chown(p, besitzer.st_uid, besitzer.st_gid, follow_symlinks=False)
    log.info("Wiederhergestellt: %s Datensätze aus %s, neue Kennung %s", anzahl, quelle, kennung)
    return vorher


# ---------------------------------------------------------------------------
# Spracherkennung (optional)
# ---------------------------------------------------------------------------


def _kind_umgebung() -> dict[str, str]:
    # Der Zugangsschlüssel geht ffmpeg und Whisper nichts an
    return {n: w for n, w in os.environ.items() if not n.startswith("IMKER_TOKEN") and n != "CREDENTIALS_DIRECTORY"}


def _ausfuehren(befehl: list[str], timeout: float) -> bytes:
    """Wie subprocess.run(check=True), beendet bei Zeitüberschreitung aber die ganze Prozessgruppe (auch Enkel)."""
    p = subprocess.Popen(befehl, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         env=_kind_umgebung(), start_new_session=True)
    try:
        aus, fehler = p.communicate(timeout=timeout)
    except BaseException:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
        p.wait()
        for rohr in (p.stdout, p.stderr):
            rohr.close()
        raise
    if p.returncode:
        raise subprocess.CalledProcessError(p.returncode, befehl, aus, fehler)
    return aus


def sprache_erkennen(k: Konfig, audio: bytes, mime: str) -> str:
    endung = {"audio/webm": ".webm", "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/aac": ".aac", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/mpeg": ".mp3"}
    suffix = endung.get(mime.split(";")[0].strip().lower(), ".bin")
    englisch = ist_englisch(mime)
    with tempfile.TemporaryDirectory(prefix="imker-stt-") as tmp:
        roh = Path(tmp) / f"aufnahme{suffix}"
        roh.write_bytes(audio)
        datei = roh
        ffmpeg = shutil.which("ffmpeg")
        if ffmpeg and suffix != ".wav":
            wav = Path(tmp) / "aufnahme.wav"
            # ffmpeg erkennt das Format am Inhalt: nur lokale Dateien und die erwarteten Audio-Container zulassen
            _ausfuehren([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file",
                         "-format_whitelist", FFMPEG_FORMATE, "-i", str(roh), "-map", "0:a:0", "-t", str(AUDIO_MAX_S),
                         "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", "-f", "wav", "-y", str(wav)], FFMPEG_TIMEOUT)
            datei = wav
        befehl = [teil.replace("{datei}", str(datei)) for teil in shlex.split(k.stt_cmd)]
        if "{datei}" not in k.stt_cmd:
            befehl.append(str(datei))
        if englisch:
            befehl = befehl_englisch(befehl)
        prompt = stt_prompt(k, befehl, englisch)
        if prompt:
            befehl[1:1] = ["--prompt", prompt]
        aus = _ausfuehren(befehl, STT_TIMEOUT)
    zeilen = [z.strip() for z in aus.decode("utf-8", "replace").splitlines()]
    text = " ".join(z for z in zeilen if z and not z.startswith("[")).strip()
    return hoerfehler_berichtigen(ohne_prompt(text, prompt), englisch)


def ist_englisch(mime: str) -> bool:
    return any(teil.strip().lower() == "lang=en" for teil in mime.split(";")[1:])


def befehl_englisch(befehl: list[str]) -> list[str]:
    """„-l de“ (so richtet whisper-installieren.sh es ein) wird für diese Aufnahme zu „-l en“."""
    aus = list(befehl)
    for i, teil in enumerate(aus[:-1]):
        if teil in ("-l", "--language") and aus[i + 1] == "de":
            aus[i + 1] = "en"
    return aus


def stt_prompt(k: Konfig, befehl: list[str], englisch: bool = False) -> str:
    """Vokabular nur für whisper-cli und nur, wenn der Befehl nicht schon selbst eins mitgibt."""
    if not k.stt_prompt or not befehl or not Path(befehl[0]).name.startswith("whisper"):
        return ""
    return "" if any(t in ("--prompt", "--carry-initial-prompt") for t in befehl) else STT_PROMPT_EN if englisch else k.stt_prompt


def ohne_prompt(text: str, prompt: str) -> str:
    """Bei Stille gibt Whisper manchmal den Prompt selbst aus: der gehört nicht zur Nachricht."""
    woerter = re.findall(r"\w+", prompt or "")
    if not woerter or not text:
        return text
    muster = re.compile(r"\W*".join(map(re.escape, woerter)) + r"\W*", re.IGNORECASE)
    return re.sub(r"\s+", " ", muster.sub(" ", text)).strip()


# ---------------------------------------------------------------------------
# KI-Deutung (optional): llama-server von llama.cpp auf diesem Rechner
# ---------------------------------------------------------------------------

WOCHENTAGE = ("Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag")
KI_ARTEN = {"janein", "zahl", "auswahl", "liste", "text", "datum"}
KI_ID = re.compile(r"[^\s\x00-\x1f\x7f-\x9f\ud800-\udfff]{1,200}")
KI_VOLK_IM_BELEG = re.compile(r"\b(?:volk|völker|voelker|colony|colonies|hives?)\s+(?:nummer\s+|number\s+|nr\.?\s*|no\.?\s*)?([0-9]+[a-z]?)\b", re.IGNORECASE)
# „alle außer Volk 3 und 5“: diese Völker sind ausgenommen, nicht gemeint. Zahlen mit Einheit dahinter
# („außer Volk 3 5 Liter“) gehören nicht zur Liste.
_KI_NR = r"[0-9]+[a-z]?\b(?!\s*(?:liter|l\b|kilo|kg|gramm|g\b|ml|milliliter|prozent|%|tage|wochen|milben|waben|rähmchen|lit(?:er|re)s?|kilos|pounds?|percent|days?|weeks?|mites?|frames?))"
KI_VOLK_AUSSER = re.compile(
    r"\b(?:außer|ausser|ohne|bis\s+auf|except(?:\s+for)?|but|excluding|apart\s+from)\s+(?:(?:dem|den|die)\s+)?"
    r"(?:volk|völker|voelker|colony|colonies|hives?)\s+(?:nummer\s+|number\s+|nr\.?\s*)?"
    rf"((?:{_KI_NR})(?:(?:\s*,\s*|\s+und\s+|\s+and\s+|\s+)(?:{_KI_NR}))*)", re.IGNORECASE)
KI_REGELN = "\n".join((
    "Du bist der Sprachassistent der Imker-App „HiveWhisper“. Ein Imker hat am Bienenstand eine Nachricht diktiert "
    "(Spracherkennung, Satzzeichen können fehlen). Zerlege sie in Einträge. Die App zeigt jeden Eintrag als Karte, "
    "der Imker prüft und bestätigt alles selbst.",
    'Antworte nur mit JSON: {"eintraege": [{"beleg", "typ", "volkIds", "datum", "felder"}], "unklar": [Textteile], '
    '"rueckfragen": [{"frage", "eintrag", "feld", "werte"}]}.',
    "",
    "Regeln:",
    "1. Ein Eintrag je Thema (typ) und Volk. Gilt dasselbe für mehrere Völker: ein Eintrag mit allen volkIds.",
    "2. volkIds nur aus der Völkerliste unten (id). Völker werden mit Nummer („Volk 3“, „Volk drei“) oder Name genannt. "
    "„Volk 1 2 3 und 4“ sind vier Völker, „Völker 2 bis 4“ ein Bereich. „Alle Völker“ = alle aktiven, "
    "„alle am Stand X“ = alle aktiven dieses Stands, „alle außer Volk 3“ = alle aktiven ohne Volk 3.",
    "3. Ohne Volk im Satz gilt das zuletzt genannte, am Anfang das Kontext-Volk. Gibt es keins oder fehlt ein genanntes "
    "Volk in der Liste, kommt der Textteil wörtlich nach unklar.",
    "4. Korrekturen („nee“, „nein“, „ich meine“, „Korrektur“) ersetzen das davor genannte Volk oder die Zahl. "
    "„Weiselzellen nein“ ist dagegen ein Befund.",
    "5. Nur Felder des jeweiligen Typs und nur die erlaubten Werte, nichts erfinden. Zahlwörter als Zahl. "
    "Was in kein Feld passt, wird ein Eintrag typ notiz für dieses Volk.",
    "6. „wiegt“ oder Kilo ohne Futter = gewicht (die ganze Beute). Futter gefüttert oder gegeben = fuetterung, "
    "Menge je Volk in kg (1 Liter ≈ 1,3 kg).",
    '7. Faulbrut oder Verdacht darauf: typ durchsicht mit krankheit ["faulbrut_verdacht"], nie eine Behandlung.',
    "8. Behandlung: mittel nur, wenn ein Präparat genannt ist, sonst nur wirkstoff. Charge wörtlich.",
    "9. „erinnere mich“, „nicht vergessen“, „Aufgabe“: typ aufgabe mit titel und faellig, gerechnet ab heute "
    "(„in einer Woche“ = heute + 7 Tage).",
    "10. datum nur, wenn ein anderer Tag genannt ist (gestern, Montag, am 12.10.), sonst null. Ein Wochentag meint den "
    "zuletzt vergangenen Tag dieses Namens (siehe Kalender), nie einen künftigen.",
    "11. beleg: die Wörter aus dem Text, auf denen der Eintrag beruht, wörtlich.",
    "12. rueckfragen nur, wenn ein wichtiger Wert unklar ist: zwei verschiedene Angaben für dasselbe Feld "
    "(„eine Milbe … also drei Milben“), ein Pflichtwert fehlt (varroa ohne milben, fuetterung ohne menge) oder ein Wert "
    "kaum verständlich ist. Je Rückfrage: frage (kurz, Du-Form), eintrag (Nummer des Eintrags in eintraege, ab 0), "
    "feld (ein Feld dieses Eintrags: Zahl, Auswahl oder ja/nein), werte (die infrage kommenden Werte, z. B. [1, 3]; "
    "[] wenn keiner genannt ist). Den Eintrag trotzdem mit dem wahrscheinlichsten Wert füllen. Höchstens 2 Rückfragen, "
    "sonst rueckfragen [].",
))

# Steht bei englischen Nachrichten ganz am Ende, damit der feste Teil davor im Zwischenspeicher der KI bleibt
KI_ENGLISCH = "\n".join((
    "Der Text ist englisch (die Regeln oben gelten genauso):",
    "- colony, hive = Volk; nuc, split = Ableger; super = Honigraum; brood = Brut; capped, sealed = verdeckelt; eggs = Stifte; "
    "queen cells = Weiselzellen; stores = Futter; mite drop, board = gemuell; sugar roll = puderzucker; alcohol wash = auswaschen; "
    "oxalic acid = Oxalsäure; formic acid = Ameisensäure; trickled, dribbled = Träufeln; vaporised, sublimated = Verdampfen; dispenser, evaporator = Verdunster; "
    "remind me = Aufgabe; except = außer.",
    "- Auswahlwerte, Listenwerte und wirkstoff genau wie oben auf Deutsch.",
    "- beleg und unklar wörtlich aus dem englischen Text. notiz, text, titel und frage auf Englisch, nicht übersetzen.",
    "- Zahlen genau wie genannt, ml und g nie umrechnen. Nur bei Futter: Liter × 1,3 = kg (5 litres = 6,5).",
))
# Nur wenn Pfund vorkommen: steht die Umrechnung immer dabei, rechnet das Modell auch andere Mengen um
KI_PFUND = "- pounds, lbs: × 0,45 = kg (10 pounds = 4,5)."
KI_PFUND_IM_TEXT = re.compile(r"\b(?:pounds?|lbs?)\b", re.IGNORECASE)


class KiUngueltig(Exception):
    pass


def ki_schema_pruefen(schema: dict) -> None:
    for d in schema["typen"].values():
        if not (isinstance(d["titel"], str) and isinstance(d["beschreibung"], str) and d["felder"]):
            raise ValueError("Typ unvollständig")
        for f in d["felder"].values():
            if f["art"] not in KI_ARTEN or not isinstance(f["beschreibung"], str):
                raise ValueError("Feld unvollständig")
            if f["art"] == "zahl" and not f["min"] <= f["max"]:
                raise ValueError("Grenzen")
            if f["art"] in ("auswahl", "liste") and not all(isinstance(w, str) for w in f["werte"]):
                raise ValueError("Werte")


def _zahl_text(z) -> str:
    return f"{z:g}".replace(".", ",")


def _wochentag(tag: str) -> str:
    return WOCHENTAGE[dt.date.fromisoformat(tag).weekday()]


def _ki_feldzeile(name: str, f: dict) -> str:
    art = f["art"]
    if art == "janein":
        was = "true/false"
    elif art == "zahl":
        was = f"{'ganze Zahl' if f.get('ganz') else 'Zahl'} {_zahl_text(f['min'])}–{_zahl_text(f['max'])}"
        was += f" {f['einheit']}" if f.get("einheit") else ""
    elif art in ("auswahl", "liste"):
        namen = f.get("namen") or {}
        werte = " | ".join(f"{w} ({namen[w]})" if namen.get(w, w) != w else w for w in f["werte"])
        was = ("eins von: " if art == "auswahl" else "Liste aus: ") + werte
    elif art == "datum":
        was = "YYYY-MM-DD"
    else:
        was = "Text" + (", z. B. " + "; ".join(f["vorschlaege"]) if f.get("vorschlaege") else "")
    return f"  - {name} ({was}): {f['beschreibung']}"


def _volk_zeile(v: dict, staende: dict) -> str:
    teile = [f"Volk {v['nummer']}" if v.get("nummer") else "Volk ohne Nummer"]
    if v.get("name"):
        teile.append(f"„{v['name']}“")
    zusatz = [staende[v["stand"]]] if v.get("stand") in staende else []
    if not v.get("aktiv", True):
        zusatz.append("nicht aktiv")
    return f"{v['id']} = {' '.join(teile)}" + (f" ({', '.join(zusatz)})" if zusatz else "")


def ki_systemprompt_fest(schema: dict) -> str:
    """Fester Teil (Regeln, Typen, Beispiele): bleibt gleich, damit llama-server ihn im Cache behält."""
    zeilen = [KI_REGELN, "", "Typen und Felder:"]
    for typ, d in schema["typen"].items():
        zeilen.append(f"{typ} – {d['titel']}: {d['beschreibung']}")
        zeilen += [_ki_feldzeile(n, f) for n, f in d["felder"].items() if f.get("ki") is not False]
    b = schema.get("beispiele")
    if b:
        staende = {s["id"]: s["name"] for s in b["staende"]}
        zeilen += ["", f"Beispiele mit Beispiel-Völkern (heute {_wochentag(b['heute'])}, {b['heute']}):",
                   "Beispiel-Völker: " + "; ".join(_volk_zeile(v, staende) for v in b["voelker"])]
        for bsp in b["liste"]:
            kontext = f" (Kontext-Volk {bsp['kontextVolk']})" if bsp.get("kontextVolk") else ""
            zeilen += [f"Text{kontext}: {bsp['text']}", "JSON: " + json_text(bsp["antwort"])]
    return "\n".join(zeilen)


def _woerter(text: str) -> str:
    return " ".join(re.findall(r"\w+", text.lower()))


def _ki_voelker_auswahl(anfrage: dict, nur_genannte: bool = False) -> list[dict]:
    text = f" {_woerter(anfrage['text'])} "

    def genannt(v):
        return v["id"] == anfrage["kontextVolk"] or any(
            w and f" {w} " in text for w in (_woerter(v["nummer"] or ""), _woerter(v["name"] or "")))

    liste = [v for v in anfrage["voelker"] if v["aktiv"] or genannt(v)]
    if nur_genannte or len(liste) > KI_VOELKER_PROMPT:
        liste = [v for v in liste if genannt(v)][:KI_VOELKER_PROMPT]
    return liste


_KI_HEX = re.compile(r"[0-9a-fA-F-]{8,}")


def ki_tokens(text: str) -> int:
    """Vorsichtige Schätzung; ids (UUID) zerfallen in mehr Token als Wörter."""
    hexa = sum(len(m) for m in _KI_HEX.findall(text))
    return -(-(len(text) - hexa) // KI_ZEICHEN_JE_TOKEN) - (-hexa // 2)


def ki_systemprompt(fest: str, anfrage: dict, budget: int | None = None) -> str:
    """Prompt mit den Völkern. Passt er nicht in budget (Token): die genannten Völker und so viele weitere, wie
    hineinpassen; reicht es nicht einmal für die genannten, 413 ki-zu-lang (statt HTTP 400 von llama)."""
    alle = _ki_voelker_auswahl(anfrage)
    prompt = _ki_systemprompt(fest, anfrage, alle)
    if budget is None or ki_tokens(prompt) <= budget:
        return prompt
    genannte = _ki_voelker_auswahl(anfrage, nur_genannte=True)
    rest = budget - ki_tokens(_ki_systemprompt(fest, anfrage, genannte))
    if rest < 0:
        raise Fehler(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "Text und Völkerliste sind zu lang für die KI", "ki-zu-lang")
    staende = {s["id"]: s["name"] for s in anfrage["staende"]}
    dabei = {v["id"] for v in genannte}
    for v in alle:
        kosten = ki_tokens(_volk_zeile(v, staende)) + 1
        if v["id"] in dabei or kosten > rest:
            continue
        dabei.add(v["id"])
        rest -= kosten
    return _ki_systemprompt(fest, anfrage, [v for v in alle if v["id"] in dabei])


def _ki_systemprompt(fest: str, anfrage: dict, voelker: list[dict]) -> str:
    heute = dt.date.fromisoformat(anfrage["heute"])
    staende = {s["id"]: s["name"] for s in anfrage["staende"]}
    tage = (heute + dt.timedelta(days=d) for d in range(-7, 8))
    kalender = ", ".join(f"{WOCHENTAGE[t.weekday()][:2]} {t.isoformat()}" for t in tage)
    kontext = next((v for v in anfrage["voelker"] if v["id"] == anfrage["kontextVolk"]), None)
    zeilen = [fest, "", "Jetzt gilt (echte Daten, nicht die Beispiele):",
              f"Heute: {WOCHENTAGE[heute.weekday()]}, {heute.isoformat()}. Kalender: {kalender}",
              "Kontext-Volk: " + (_volk_zeile(kontext, staende) if kontext else "keins"),
              "Völker:" + ("" if voelker else " keine")]
    zeilen += [_volk_zeile(v, staende) for v in voelker]
    if len(voelker) < sum(v["aktiv"] for v in anfrage["voelker"]):
        zeilen.append("(gekürzt; die im Text genannten Völker stehen immer in der Liste)")
    if anfrage.get("sprache") == "en":
        zeilen += ["", KI_ENGLISCH, *([KI_PFUND] if KI_PFUND_IM_TEXT.search(anfrage["text"]) else [])]
    return "\n".join(zeilen)


def _feld_schema(f: dict) -> dict:
    art = f["art"]
    if art == "janein":
        return {"type": "boolean"}
    if art == "zahl":
        return {"type": "integer" if f.get("ganz") else "number"}
    if art == "auswahl":
        return {"enum": f["werte"]}
    if art == "liste":
        return {"type": "array", "items": {"enum": f["werte"]}}
    if art == "datum":
        return {"type": "string", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"}
    return {"type": "string", "maxLength": min(f.get("max", KI_ZEICHEN_MAX), KI_ZEICHEN_MAX)}


def ki_antwortschema(schema: dict) -> dict:
    """JSON-Schema für response_format: llama-server erzwingt damit die Form der Antwort (Grammatik)."""
    varianten = [{
        "type": "object",
        "properties": {
            "beleg": {"type": "string", "maxLength": KI_ZEICHEN_MAX},
            "typ": {"const": typ},
            "volkIds": {"type": "array", "items": {"type": "string"}},
            "datum": {"anyOf": [{"type": "string", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"}, {"type": "null"}]},
            # Felder in beliebiger Reihenfolge: mit festen properties erzwingt die Grammatik deren Reihenfolge, und das
            # Modell schreibt „menge“ vor „futterart“ – die Futterart landete dann in der Notiz.
            # Namen und Werte prüft ki_pruefen streng gegen ki-schema.json.
            "felder": {"type": "object", "additionalProperties": KI_FELDWERT},
        },
        "required": ["beleg", "typ", "volkIds", "datum", "felder"],
        "additionalProperties": False,
    } for typ, d in schema["typen"].items()]
    return {
        "type": "object",
        "properties": {
            "eintraege": {"type": "array", "items": {"anyOf": varianten}, "maxItems": KI_EINTRAEGE_MAX},
            "unklar": {"type": "array", "items": {"type": "string", "maxLength": KI_ZEICHEN_MAX}, "maxItems": KI_UNKLAR_MAX},
            "rueckfragen": {"type": "array", "maxItems": KI_RUECKFRAGEN_MAX, "items": {
                "type": "object",
                "properties": {
                    "frage": {"type": "string", "maxLength": KI_FRAGE_MAX},
                    "eintrag": {"type": "integer", "minimum": 0},
                    "feld": {"type": "string", "maxLength": 50},
                    "werte": {"type": "array", "maxItems": KI_WERTE_MAX,
                              "items": {"anyOf": [{"type": "number"}, {"type": "boolean"}, {"type": "string", "maxLength": 100}]}},
                },
                "required": ["frage", "eintrag", "feld", "werte"],
                "additionalProperties": False,
            }},
        },
        "required": ["eintraege", "unklar", "rueckfragen"],
        "additionalProperties": False,
    }


def _ki_text(v, grenze: int = KI_ZEICHEN_MAX) -> str | None:
    if not isinstance(v, str):
        return None
    return " ".join(_KI_UNSICHTBAR.sub(" ", v).split())[:grenze] or None


def _ki_datum(v, von: dt.date, bis: dt.date) -> str | None:
    if not isinstance(v, str) or not ISO_TAG.fullmatch(v):
        return None
    try:
        tag = dt.date.fromisoformat(v)
    except ValueError:
        return None
    return v if von <= tag <= bis else None


def _ki_wert(f: dict, v) -> str | None:
    """Erlaubter Wert einer Auswahl; ohne feste Grammatik auch in anderer Schreibweise oder mit dem Anzeigenamen
    („Gemülldiagnose“ → gemuell, „futterteig“ → Futterteig)."""
    if not isinstance(v, str):
        return None
    if v in f["werte"]:
        return v
    grob = lambda x: re.sub(r"[^a-z0-9äöüß]+", "", x.casefold())  # noqa: E731
    namen = f.get("namen") or {}
    for w in f["werte"]:
        if grob(v) in (grob(w), grob(namen.get(w, w)), grob(namen.get(w, w).split(" (")[0])):
            return w
    return None


def _ki_feld(f: dict, v) -> tuple[object, bool]:
    """Geprüfter Wert (None = verworfen) und ob alles gültig war."""
    art = f["art"]
    if art == "janein":
        return (v, True) if isinstance(v, bool) else (None, False)
    if art == "zahl":
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not f["min"] <= v <= f["max"]:
            return None, False
        if v != int(v):
            return (None, False) if f.get("ganz") else (v, True)
        return int(v), True
    if art == "auswahl":
        w = _ki_wert(f, v)
        return (w, True) if w is not None else (None, False)
    if art == "liste":
        if not isinstance(v, list):
            return None, False
        gut = [w for w in (_ki_wert(f, x) for x in v) if w is not None]
        return list(dict.fromkeys(gut)) or None, len(gut) == len(v)
    if art == "datum":
        wert = _ki_datum(v, dt.date(2000, 1, 1), dt.date(2100, 12, 31))
        return wert, wert is not None
    wert = _ki_text(v, min(f.get("max", KI_ZEICHEN_MAX), KI_ZEICHEN_MAX))
    return wert, wert is not None


def _normal(text: str) -> str:
    return " ".join(re.findall(r"[^\W_]+", text.lower()))


def _im_diktat(wert: str, text: str, nur_buchstaben: bool) -> bool:
    """Kommt die Angabe im Diktat vor? Präparat: jedes Wort mit Buchstaben, Charge: als Ganzes (wie ki.js)."""
    t, w = f" {_normal(text)} ", _normal(wert)
    teile = [x for x in w.split() if re.search(r"[^\W\d_]", x)] if nur_buchstaben else []
    return bool(w) and (all(f" {x} " in t for x in teile) if teile else f" {w} " in t)


KI_ARZNEI_FELDER = ("mittel", "wirkstoff", "anwendung", "menge", "charge")


def ki_behandlung_pruefen(felder: dict, text: str) -> None:
    """Biotechnisch nur mit Verfahren und ohne Arzneimittel-Angaben (sonst gilt die Präparat-Pflicht der App);
    Präparat und Charge nur, wenn sie im Diktat vorkommen – nie ein erfundenes Präparat ins Bestandsbuch."""
    if felder.get("art") == "biotechnisch" and (not felder.get("verfahren") or any(k in felder for k in KI_ARZNEI_FELDER)):
        felder["art"] = "arzneimittel"
    for name, nur_buchstaben in (("mittel", True), ("charge", False)):
        if name in felder and not _im_diktat(felder[name], text, nur_buchstaben):
            del felder[name]


def _ki_werte_als_schluessel(d: dict, felder) -> dict:
    """Ohne Grammatik schreibt das Modell Auswahlwerte gern als eigenes Feld („mittelwaende“: true statt
    „massnahmen“: ["mittelwaende"]). Eindeutige Fälle werden dem richtigen Feld zugeordnet, der Rest bleibt."""
    if not isinstance(felder, dict):
        return {}
    aus = {}
    for name, wert in felder.items():
        if name in d["felder"]:
            aus.setdefault(name, wert)
            continue
        ziel = [n for n, f in d["felder"].items() if f["art"] in ("auswahl", "liste") and f.get("ki") is not False
                and _ki_wert(f, name) is not None]
        if wert is not True or len(ziel) != 1:
            continue
        f = d["felder"][ziel[0]]
        if f["art"] == "liste":
            bisher = aus.get(ziel[0]) if isinstance(aus.get(ziel[0]), list) else felder.get(ziel[0]) if isinstance(felder.get(ziel[0]), list) else []
            aus[ziel[0]] = [*bisher, name]
        elif ziel[0] not in felder and ziel[0] not in aus:
            aus[ziel[0]] = name
    return aus


KI_WOCHENTAG_IM_BELEG = re.compile(r"\b(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag"
                                   r"|monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b", re.IGNORECASE)
WOCHENTAGE_EN = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")


def _ki_wochentag_berichtigen(datum: str, beleg: str, heute: dt.date) -> str:
    """„Montag“ meint den zuletzt vergangenen Montag. Nennt der Beleg genau einen Wochentag ohne „nächsten“ oder
    „vor(letzten)“ und passt das Datum des Modells nicht dazu (es verzählt sich gern um einen Tag), gilt dieser."""
    tage = {m.lower() for m in KI_WOCHENTAG_IM_BELEG.findall(beleg)}
    if len(tage) != 1 or re.search(r"\b(nächst|naechst|kommend|vorletzt|vor\s+zwei|übernächst|next|coming|before\s+last|weeks?\s+ago)", beleg, re.IGNORECASE):
        return datum
    tag = tage.pop()
    soll = WOCHENTAGE_EN.index(tag) if tag in WOCHENTAGE_EN else [w.lower() for w in WOCHENTAGE].index(tag)
    if dt.date.fromisoformat(datum).weekday() == soll:
        return datum
    return (heute - dt.timedelta(days=(heute.weekday() - soll) % 7)).isoformat()


def ki_pruefen(schema: dict, roh, anfrage: dict) -> tuple[list, list, list]:
    """Prüft die Antwort des Modells streng gegen ki-schema.json und die Völker der Anfrage."""
    if not isinstance(roh, dict) or not isinstance(roh.get("eintraege"), list):
        raise KiUngueltig("eintraege fehlt")
    heute = dt.date.fromisoformat(anfrage["heute"])
    nummern = {v["id"]: (v["nummer"] or "").lower() for v in anfrage["voelker"]}
    unklar: list[str] = []

    def merken(text):
        if text and text not in unklar:
            unklar.append(text)

    for u in roh["unklar"] if isinstance(roh.get("unklar"), list) else ():
        merken(_ki_text(u))
    eintraege = []
    nach_index: dict[int, int] = {}  # Nummer in der Antwort des Modells → Nummer in eintraege
    widersprueche: dict[tuple[int, str], list] = {}  # (Eintrag, Feld) → verschiedene Werte bei Doppelten
    for nr, e in enumerate(roh["eintraege"]):
        if not isinstance(e, dict):
            continue
        beleg = _ki_text(e.get("beleg")) or ""
        typ = e.get("typ")
        d = schema["typen"].get(typ) if isinstance(typ, str) else None
        volk_ids = e.get("volkIds")
        if isinstance(volk_ids, list) and all(isinstance(x, str) for x in volk_ids):
            volk_ids = list(dict.fromkeys(volk_ids))
        else:
            volk_ids = None
        # Unbekanntes Volk, unbekannter Typ, kein Volk (außer bei Erinnerungen): der Imker soll es sehen
        if d is None or volk_ids is None or not set(volk_ids) <= nummern.keys() or (not volk_ids and typ != "aufgabe") \
                or len(eintraege) >= KI_EINTRAEGE_MAX:
            merken(beleg)
            continue
        # Nennt der Beleg Volknummern, muss eine davon zu den volkIds passen („Volk 7“ nicht still auf Volk 5).
        # Ausgenommene („alle außer Volk 3“) zählen nicht als genannt und dürfen nicht unter den volkIds stehen.
        ausgenommen = {n.lower() for m in KI_VOLK_AUSSER.finditer(beleg) for n in re.findall(r"[0-9]+[a-z]?", m[1])}
        genannt = {n.lower() for n in KI_VOLK_IM_BELEG.findall(KI_VOLK_AUSSER.sub(" ", beleg))}
        gewaehlt = {nummern[i] for i in volk_ids}
        if (genannt and not genannt & gewaehlt) or ausgenommen & gewaehlt:
            merken(beleg)
            continue
        felder, alles_gut = {}, True
        for name, wert in _ki_werte_als_schluessel(d, e.get("felder")).items():
            f = d["felder"].get(name)
            if f is None or f.get("ki") is False or wert is None:
                continue
            neu, gut = _ki_feld(f, wert)
            alles_gut = alles_gut and gut
            if neu is not None:
                felder[name] = neu
        if typ == "behandlung":
            ki_behandlung_pruefen(felder, anfrage["text"])
        # Ein Datum, das nicht passt (kein Kalendertag, außerhalb −400/+1 Tage), wird nicht still zu heute
        datum = None
        if typ != "aufgabe" and e.get("datum") is not None:
            datum = _ki_datum(e.get("datum"), heute - dt.timedelta(days=400), heute + dt.timedelta(days=1))
            if datum is None:
                merken(beleg)
                continue
            datum = _ki_wochentag_berichtigen(datum, beleg, heute)
        # Ohne Werte nur, wenn eine Zahl fehlt, nach der sich fragen lässt („Volk 3 gefüttert“ → wie viel?)
        nachfragen = not felder and alles_gut and any(d["felder"][n]["art"] == "zahl" for n in d.get("pflicht", []))
        if (not felder and not nachfragen) or not alles_gut:
            merken(beleg)
        if not felder and not nachfragen:
            continue
        # Dieselbe Art für dieselben Völker am selben Tag zweimal (z. B. einmal 1, einmal 3 Milben): ein Eintrag;
        # weichen Werte ab, gilt der erste und es wird nachgefragt. Notizen und Erinnerungen bleiben getrennt.
        gleich = next((i for i, x in enumerate(eintraege) if typ not in ("notiz", "aufgabe") and x["typ"] == typ
                       and sorted(x["volkIds"]) == sorted(volk_ids) and x["datum"] == datum), None)
        if gleich is not None:
            nach_index[nr] = gleich
            ziel = eintraege[gleich]["felder"]
            for name, wert in felder.items():
                if name not in ziel:
                    ziel[name] = wert
                elif ziel[name] != wert and d["felder"][name]["art"] in KI_RUECKFRAGE_ARTEN:
                    werte = widersprueche.setdefault((gleich, name), [ziel[name]])
                    if wert not in werte:
                        werte.append(wert)
            continue
        nach_index[nr] = len(eintraege)
        eintraege.append({"volkIds": volk_ids, "typ": typ, "datum": datum, "felder": felder, "beleg": beleg})
    fragen = ki_rueckfragen_pruefen(schema, roh.get("rueckfragen"), eintraege, nach_index)
    # Widersprüche ohne Rückfrage des Modells: selbst nachfragen
    for (i, name), werte in widersprueche.items():
        if len(fragen) >= KI_RUECKFRAGEN_MAX:
            break
        frage = next((q for q in fragen if q["eintrag"] == i and q["feld"] == name), None)
        if frage is not None:
            frage["werte"] = list(dict.fromkeys([*frage["werte"], *werte]))
            if all(isinstance(w, (int, float)) and not isinstance(w, bool) for w in frage["werte"]):
                frage["werte"].sort()
            frage["werte"] = frage["werte"][:KI_WERTE_MAX]
            continue
        e = eintraege[i]
        f = schema["typen"][e["typ"]]["felder"][name]
        voelker = ", ".join(f"Volk {nummern[v]}" for v in e["volkIds"])
        fragen.append({"frage": f"{voelker}: {f['beschreibung']} – welcher Wert stimmt?"[:KI_FRAGE_MAX], "eintrag": i, "feld": name,
                       "werte": werte[:KI_WERTE_MAX]})
    # Fehlt ein Pflichtwert (Zahl), fragt der Server, falls das Modell es nicht tut
    for i, e in enumerate(eintraege):
        for name in schema["typen"][e["typ"]].get("pflicht", []):
            f = schema["typen"][e["typ"]]["felder"][name]
            if len(fragen) >= KI_RUECKFRAGEN_MAX or f["art"] != "zahl" or name in e["felder"] \
                    or any(q["eintrag"] == i and q["feld"] == name for q in fragen):
                continue
            voelker = ", ".join(f"Volk {nummern[v]}" for v in e["volkIds"])
            kurz = f["beschreibung"].split(";")[0].strip()
            einheit = f" ({f['einheit']})" if f.get("einheit") and f["einheit"] not in kurz else ""
            fragen.append({"frage": f"{voelker}: {kurz}{einheit}?"[:KI_FRAGE_MAX],
                           "eintrag": i, "feld": name, "werte": []})
    return eintraege, unklar[:KI_UNKLAR_MAX], fragen


def ki_rueckfragen_pruefen(schema: dict, roh, eintraege: list, nach_index: dict[int, int]) -> list:
    """Nur Rückfragen zu einem Wert eines gültigen Eintrags; jede angebotene Antwort muss ein erlaubter Wert sein.
    Nie zu Faulbrut (Liste krankheit) oder Freitext – das prüft der Imker im Formular."""
    fragen: list[dict] = []
    for r in roh if isinstance(roh, list) else ():
        if len(fragen) >= KI_RUECKFRAGEN_MAX or not isinstance(r, dict):
            break
        frage = _ki_text(r.get("frage"), KI_FRAGE_MAX)
        nr = r.get("eintrag")
        if not frage or type(nr) is not int or nr not in nach_index:
            continue
        e = eintraege[nach_index[nr]]
        name = r.get("feld")
        f = schema["typen"][e["typ"]]["felder"].get(name) if isinstance(name, str) else None
        if f is None or f.get("ki") is False or f["art"] not in KI_RUECKFRAGE_ARTEN:
            continue
        werte = []
        for w in r.get("werte") if isinstance(r.get("werte"), list) else ():
            neu, gut = _ki_feld(f, w)
            if gut and neu is not None and neu not in werte:
                werte.append(neu)
        if f["art"] == "janein":
            werte = [True, False]
        # Auswahl ohne Vorschlag: nichts zum Antippen – dann lieber keine Rückfrage
        if not werte and f["art"] != "zahl":
            continue
        if any(x["eintrag"] == nach_index[nr] and x["feld"] == name for x in fragen):
            continue
        fragen.append({"frage": frage, "eintrag": nach_index[nr], "feld": name, "werte": werte[:KI_WERTE_MAX]})
    return fragen


def ki_anfrage_pruefen(a) -> dict:
    def ungueltig(text):
        raise Fehler(HTTPStatus.BAD_REQUEST, text)

    if not isinstance(a, dict):
        ungueltig("Ungültige Anfrage")
    text = _KI_UNSICHTBAR.sub(" ", a.get("text") if isinstance(a.get("text"), str) else "").strip()
    if not text:
        ungueltig("text fehlt")
    if len(text) > KI_TEXT_MAX:
        raise Fehler(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, f"Text zu lang (höchstens {KI_TEXT_MAX} Zeichen)")
    if _ki_datum(a.get("heute"), dt.date(2000, 1, 1), dt.date(2100, 12, 31)) is None:
        ungueltig("heute muss ein Datum (YYYY-MM-DD) sein")
    voelker, staende = a.get("voelker"), a.get("staende", [])
    if not isinstance(voelker, list) or not isinstance(staende, list):
        ungueltig("voelker und staende müssen Listen sein")
    if len(voelker) > KI_VOELKER_MAX or len(staende) > KI_STAENDE_MAX:
        raise Fehler(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "Zu viele Völker oder Stände")
    vs, ids = [], set()
    for v in voelker:
        if not isinstance(v, dict) or not isinstance(v.get("id"), str) or not KI_ID.fullmatch(v["id"]) or v["id"] in ids:
            ungueltig("Ungültiges Volk in voelker (id)")
        nummer, name, stand, aktiv = v.get("nummer"), v.get("name"), v.get("stand"), v.get("aktiv", True)
        if isinstance(nummer, (int, float)) and not isinstance(nummer, bool):
            nummer = f"{nummer:g}"
        if not all(x is None or isinstance(x, str) for x in (nummer, name, stand)) or not isinstance(aktiv, bool):
            ungueltig("Ungültiges Volk in voelker")
        ids.add(v["id"])
        vs.append({"id": v["id"], "nummer": _ki_text(nummer, 20), "name": _ki_text(name, 100), "aktiv": aktiv,
                   "stand": stand if stand and KI_ID.fullmatch(stand) else None})
    ss = []
    for s in staende:
        if not isinstance(s, dict) or not isinstance(s.get("id"), str) or not KI_ID.fullmatch(s["id"]) \
                or not isinstance(s.get("name"), str):
            ungueltig("Ungültiger Stand in staende")
        ss.append({"id": s["id"], "name": _ki_text(s["name"], 100) or "ohne Namen"})
    kontext = a.get("kontextVolk")
    if kontext is not None and kontext not in ids:
        ungueltig("kontextVolk steht nicht in voelker")
    return {"text": text, "heute": a["heute"], "kontextVolk": kontext, "voelker": vs, "staende": ss,
            **({"sprache": "en"} if a.get("sprache") == "en" else {})}


def ki_json_aus_text(inhalt: str) -> str:
    """Antwort mit Denkphase: llama-server trennt das Nachdenken meist ab; falls nicht, zählt nur der Teil nach
    </think>, und davon das JSON-Objekt (erste { bis letzte })."""
    if "</think>" in inhalt:
        inhalt = inhalt.rsplit("</think>", 1)[1]
    anfang, ende = inhalt.find("{"), inhalt.rfind("}")
    if anfang < 0 or ende < anfang:
        raise KiUngueltig("kein JSON")
    return inhalt[anfang:ende + 1]


class KiAbgebrochen(Exception):
    """Die App hat die Verbindung geschlossen: die Deutung wird nicht mehr gebraucht."""


def _warten(llama: socket.socket, kunde: socket.socket, timeout: float) -> None:
    """Wartet auf die Antwort von llama und beobachtet dabei die App. Ist sie weg, wird abgebrochen – die
    Verbindung zu llama schließt der Aufrufer, llama-server bricht die Berechnung dann ab und der Platz ist frei."""
    ende = time.monotonic() + timeout
    with selectors.DefaultSelector() as sel:
        sel.register(llama, selectors.EVENT_READ, "llama")
        sel.register(kunde, selectors.EVENT_READ, "kunde")
        while True:
            rest = ende - time.monotonic()
            if rest <= 0:
                raise socket.timeout("KI-Zeit um")
            bereit = {key.data for key, _ in sel.select(rest)}
            if "llama" in bereit:
                return
            if "kunde" in bereit:
                try:
                    weg = kunde.recv(1, socket.MSG_PEEK) == b""
                except (BlockingIOError, InterruptedError, ValueError):
                    weg = False
                except OSError:
                    weg = True
                if weg:
                    raise KiAbgebrochen()
                sel.unregister(kunde)  # Daten statt Ende: nicht weiter beobachten


class Ki:
    """Verbindung zum llama-server. Aus, wenn IMKER_KI_URL fehlt oder nicht auf diesen Rechner zeigt."""

    def __init__(self, k: Konfig):
        self.modell, self.timeout, self.kontext, self.schluessel = k.ki_modell, k.ki_timeout, k.ki_kontext, k.ki_schluessel
        self.adresse = self.schema = None
        self.slot = threading.BoundedSemaphore(1)  # das Modell braucht alle Kerne: eine Deutung zur Zeit
        self._gesund = (-60.0, False)
        if not k.ki_url:
            return
        m = KI_URL.fullmatch(k.ki_url)
        if not m or not 0 < int(m[2]) < 65536:
            log.warning("IMKER_KI_URL muss http://127.0.0.1:<port> oder http://[::1]:<port> sein – KI-Deutung bleibt aus")
            return
        if k.ki_schluessel_fehler:
            log.warning("%s – KI-Deutung bleibt aus", k.ki_schluessel_fehler)
            return
        try:
            schema = json.loads((Path(k.app_dir) / "ki-schema.json").read_text(encoding="utf-8"))
            ki_schema_pruefen(schema)
            self.prompt = ki_systemprompt_fest(schema)
            self.antwortschema = ki_antwortschema(schema)
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as err:
            log.warning("ki-schema.json fehlt oder ist ungültig (%s) – KI-Deutung bleibt aus", err.__class__.__name__)
            return
        self.schema = schema
        self.adresse = (m[1].strip("[]"), int(m[2]))

    @property
    def an(self) -> bool:
        return self.adresse is not None

    def _http(self, methode: str, pfad: str, body: bytes | None = None, timeout: float = 2.0,
              kunde: socket.socket | None = None) -> tuple[int, bytes]:
        kopf = {"Content-Type": "application/json"} if body else {}
        if self.schluessel:
            kopf["Authorization"] = f"Bearer {self.schluessel}"
        conn = http.client.HTTPConnection(*self.adresse, timeout=timeout)
        try:
            conn.request(methode, pfad, body=body, headers=kopf)
            if kunde is not None:
                _warten(conn.sock, kunde, timeout)
            r = conn.getresponse()
            return r.status, r.read(KI_ANTWORT_MAX + 1)
        finally:
            conn.close()

    def verfuegbar(self) -> bool:
        if not self.an:
            return False
        zeit, ok = self._gesund
        if time.monotonic() - zeit >= 10:
            try:
                ok = self._http("GET", "/health")[0] == 200
            except (OSError, http.client.HTTPException):
                ok = False
            self._gesund = (time.monotonic(), ok)
        return ok

    def _anfrage(self, nachrichten: list, max_tokens: int, denken: bool = False) -> bytes:
        if denken:
            # Mit Denkphase ohne Grammatik (sie würde auch das Nachdenken in JSON zwingen); die Antwort prüft ki_pruefen.
            # Werte wie von Qwen für den Denkmodus empfohlen – mit temperature 0 dreht sich das Denken leicht im Kreis.
            return json_text({
                "model": self.modell, "messages": nachrichten, "temperature": 0.6, "top_p": 0.95, "top_k": 20,
                "max_tokens": max_tokens, "chat_template_kwargs": {"enable_thinking": True}, "cache_prompt": True, "stream": False,
            }).encode("utf-8")
        return json_text({
            "model": self.modell, "messages": nachrichten, "temperature": 0, "max_tokens": max_tokens,
            "response_format": {"type": "json_schema", "json_schema": {"name": "eintraege", "strict": True, "schema": self.antwortschema}},
            # Qwen3 & Co.: ohne Denkphase antworten (andere Modelle ignorieren das)
            "chat_template_kwargs": {"enable_thinking": False}, "cache_prompt": True, "stream": False,
        }).encode("utf-8")

    def deuten(self, anfrage: dict, kunde: socket.socket | None = None, gruendlich: bool = False,
               timeout: float | None = None) -> dict:
        """kunde: Verbindung der App; schließt sie (Abbruch), wird auch die Anfrage an llama beendet (KiAbgebrochen).
        gruendlich: erst mit Denkphase (Diktate im Hintergrund), gelingt das nicht, wie gewohnt ohne."""
        start = time.monotonic()
        timeout = self.timeout if timeout is None else timeout
        # Kontext: fester Prompt + Völker + Text + Antwort (zweiter Versuch) müssen hineinpassen
        budget = self.kontext - ki_tokens(anfrage["text"]) - KI_MAX_TOKENS * 3 // 2 - KI_TOKEN_RESERVE
        system = ki_systemprompt(self.prompt, anfrage, budget)
        nachrichten = [{"role": "system", "content": system}, {"role": "user", "content": anfrage["text"]}]
        frei = self.kontext - ki_tokens(system) - ki_tokens(anfrage["text"]) - KI_TOKEN_RESERVE
        versuche = ([("denken", max(KI_MAX_TOKENS, min(KI_DENKEN_TOKENS, frei)))] if gruendlich else []) \
            + [(1, KI_MAX_TOKENS), (2, KI_MAX_TOKENS * 3 // 2)]
        for versuch, max_tokens in versuche:
            rest = timeout - (time.monotonic() - start)
            if rest <= (1 if versuch == 2 else 0):  # die Wiederholung nur mit mindestens einer Sekunde Zeit
                break
            denken = versuch == "denken"
            if denken:
                # Zeit für die zwei Versuche ohne Denkphase bleibt übrig, falls das Nachdenken zu lange dauert
                rest = max(30.0, rest - 2 * self.timeout)
            zusatz = KI_DENKEN if denken else KI_NOCHMAL if versuch == 2 else ""
            # Rollen abwechselnd (Gemma, Mistral …): der Hinweis gehört zur einen Nachricht des Benutzers
            nachrichten[-1] = {"role": "user", "content": f"{anfrage['text']}\n\n({zusatz})" if zusatz else anfrage["text"]}
            try:
                status, daten = self._http("POST", "/v1/chat/completions", self._anfrage(nachrichten, max_tokens, denken),
                                           rest, kunde)
            except socket.timeout:
                if denken:
                    log.warning("KI-Denkphase zu lang – weiter ohne")
                    continue
                break
            except (OSError, http.client.HTTPException) as err:
                log.error("KI nicht erreichbar: %s", err.__class__.__name__)
                raise Fehler(HTTPStatus.SERVICE_UNAVAILABLE, "Die KI ist nicht erreichbar", "ki-nicht-erreichbar")
            if status == HTTPStatus.SERVICE_UNAVAILABLE:  # Modell wird noch geladen
                raise Fehler(HTTPStatus.SERVICE_UNAVAILABLE, "Die KI startet noch, bitte gleich noch einmal", "ki-nicht-erreichbar")
            if status != HTTPStatus.OK:
                log.error("KI antwortet mit HTTP %s", status)
                if denken:
                    continue
                raise Fehler(HTTPStatus.BAD_GATEWAY, "Die KI hat einen Fehler gemeldet", "ki-fehler")
            try:
                if len(daten) > KI_ANTWORT_MAX:
                    raise KiUngueltig("zu groß")
                inhalt = json.loads(daten)["choices"][0]["message"]["content"]
                if not isinstance(inhalt, str):
                    raise KiUngueltig("kein Text")
                eintraege, unklar, rueckfragen = ki_pruefen(self.schema, json_lesen(ki_json_aus_text(inhalt)), anfrage)
            except (ValueError, KeyError, IndexError, TypeError, RecursionError, KiUngueltig, Fehler) as err:
                # Nie die Modellantwort selbst ausgeben oder protokollieren
                log.warning("KI-Antwort ungültig (Versuch %s): %s", versuch, err.__class__.__name__)
                continue
            dauer = int((time.monotonic() - start) * 1000)
            log.info("KI-Deutung%s: %d Einträge, %d unklar, %d Rückfragen, %d ms", " (gründlich)" if denken else "",
                     len(eintraege), len(unklar), len(rueckfragen), dauer)
            return {"modell": self.modell, "dauerMs": dauer, "eintraege": eintraege, "unklar": unklar,
                    "rueckfragen": rueckfragen, "gruendlich": denken}
        if time.monotonic() - start >= timeout - 1:
            raise Fehler(HTTPStatus.GATEWAY_TIMEOUT, "Die KI hat zu lange gebraucht", "ki-zeit")
        raise Fehler(HTTPStatus.BAD_GATEWAY, "Die KI hat keine gültige Antwort geliefert", "ki-ungueltig")

    def aufwaermen(self, warten: float = 600) -> None:
        """Rechnet den festen Teil des Prompts einmal vor (Cache im llama-server); sonst dauert die erste Deutung lange."""
        ende = time.monotonic() + warten
        while not self.verfuegbar():
            if time.monotonic() > ende:
                return
            time.sleep(10)
        if not self.slot.acquire(blocking=False):
            return
        try:
            nachrichten = [{"role": "system", "content": self.prompt}, {"role": "user", "content": "Test"}]
            body = json_text({"messages": nachrichten, "max_tokens": 1, "cache_prompt": True,
                              "chat_template_kwargs": {"enable_thinking": False}}).encode("utf-8")
            status = self._http("POST", "/v1/chat/completions", body, max(self.timeout, 300))[0]
            log.info("KI vorbereitet (HTTP %s)", status)
        except (OSError, http.client.HTTPException) as err:
            log.warning("KI-Vorbereitung fehlgeschlagen: %s", err.__class__.__name__)
        finally:
            self.slot.release()


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Diktate im Hintergrund deuten
# ---------------------------------------------------------------------------
# Die App legt zu jeder Sprachnachricht ein Diktat an (Sammlung diktate, status "offen") und speichert sofort,
# was ihre Regeln erkennen. Der Server deutet die Diktate hier nacheinander (gründlich, also mit Denkphase, nur mit IMKER_KI_GRUENDLICH=1) und
# schreibt das Ergebnis zurück (status "gedeutet", ki: {...}); der Imker prüft es später in der App unter
# „Nachbearbeiten“. Die Spracherkennung hat Vorrang: läuft Whisper, wird die Deutung abgebrochen und später neu begonnen.

KI_NACHDEUTEN_TAKT = 30  # Sekunden zwischen zwei Blicken auf offene Diktate (Abgleich weckt sofort)
STT_VORRANG_S = 45  # so lange nach einer Spracherkennung keine neue Deutung beginnen


def _diktat_offen(d: dict) -> bool:
    return isinstance(d, dict) and not d.get("geloescht") and d.get("status") == "offen" and isinstance(d.get("sprachtext"), str)


def diktat_anfrage(d: dict, voelker: list[dict], staende: list[dict]) -> dict:
    """Anfrage wie die der App (ki.js kiAnfrage), aus den Daten auf dem Server."""
    kontext = d.get("volkId") if isinstance(d.get("volkId"), str) else None
    aktiv = lambda v: not v.get("status") or v.get("status") == "aktiv"  # noqa: E731
    vs = sorted((v for v in voelker if isinstance(v, dict) and isinstance(v.get("id"), str) and not v.get("geloescht")),
                key=lambda v: (v["id"] != kontext, not aktiv(v)))[:KI_VOELKER_MAX]
    nummer = lambda x: x if isinstance(x, str) else f"{x:g}" if isinstance(x, (int, float)) and not isinstance(x, bool) else ""  # noqa: E731
    heute = d.get("datum") if _ki_datum(d.get("datum"), dt.date(2000, 1, 1), dt.date(2100, 12, 31)) else dt.date.today().isoformat()
    return ki_anfrage_pruefen({
        "text": hoerfehler_berichtigen(d["sprachtext"], d.get("sprache") == "en")[:KI_TEXT_MAX],
        "sprache": d.get("sprache"),
        "heute": heute,
        "kontextVolk": kontext if any(v["id"] == kontext for v in vs) else None,
        "voelker": [{"id": v["id"], "nummer": nummer(v.get("nummer"))[:20], "name": v.get("name") if isinstance(v.get("name"), str) else None,
                     "aktiv": aktiv(v), "stand": v.get("standId") if isinstance(v.get("standId"), str) else None} for v in vs],
        "staende": [{"id": x["id"], "name": x.get("name") if isinstance(x.get("name"), str) else ""}
                    for x in staende if isinstance(x, dict) and isinstance(x.get("id"), str) and not x.get("geloescht")][:KI_STAENDE_MAX],
    })


class Nachdeuter:
    def __init__(self, k: Konfig, db: Datenbank, ki: Ki):
        self.db, self.ki, self.timeout = db, ki, k.ki_hintergrund_timeout
        self.an = bool(ki.an and k.ki_hintergrund)
        self.gruendlich = k.ki_gruendlich
        self.wach = threading.Event()
        self.lock = threading.Lock()
        self._abbruch: socket.socket | None = None
        self.pause_bis = 0.0
        self.laeuft = False

    def starten(self) -> None:
        if self.an:
            threading.Thread(target=self._schleife, name="nachdeuten", daemon=True).start()

    def wecken(self) -> None:
        self.wach.set()

    def vorrang(self, sekunden: float = STT_VORRANG_S) -> None:
        """Spracherkennung beginnt: laufende Deutung abbrechen, eine Weile keine neue beginnen."""
        with self.lock:
            self.pause_bis = max(self.pause_bis, time.monotonic() + sekunden)
            if self._abbruch is not None:
                try:
                    self._abbruch.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass

    def vorrang_ende(self) -> None:
        with self.lock:
            self.pause_bis = time.monotonic() + STT_VORRANG_S

    def _schleife(self) -> None:
        while True:
            self.wach.wait(KI_NACHDEUTEN_TAKT)
            self.wach.clear()
            try:
                while self.einmal():
                    pass
            except Exception:  # der Hintergrund darf den Server nie mitreißen
                log.exception("Fehler beim Deuten der Diktate")

    def offene(self) -> list[dict]:
        # Fehlversuche nach hinten: ein schwieriges Diktat hält die anderen nicht auf
        return sorted((d for d in self.db.alle("diktate") if _diktat_offen(d)),
                      key=lambda d: (d.get("versuche") if isinstance(d.get("versuche"), int) else 0,
                                     d.get("erstellt") if isinstance(d.get("erstellt"), (int, float)) else 0, d["id"]))

    def anzahl_offen(self) -> int:
        return len(self.offene()) if self.an else 0

    def einmal(self) -> bool:
        """Deutet das älteste offene Diktat. True: eins erledigt (gleich weiter), False: nichts zu tun oder jetzt nicht."""
        if not self.an or time.monotonic() < self.pause_bis:
            return False
        liste = self.offene()
        if not liste or not self.ki.verfuegbar():
            return False
        d = liste[0]
        try:
            anfrage = diktat_anfrage(d, self.db.alle("voelker"), self.db.alle("staende"))
        except Fehler as err:
            log.warning("Diktat %s nicht deutbar: %s", d["id"][:8], err)
            self._schreiben(d, {"status": "fehler", "fehler": str(err)[:200]})
            return True
        a, b = socket.socketpair()
        if not self.ki.slot.acquire(blocking=False):  # gerade eine Deutung aus dem Sprach-Fenster
            a.close(), b.close()
            return False
        with self.lock:
            if time.monotonic() < self.pause_bis:
                self.ki.slot.release()
                a.close(), b.close()
                return False
            self._abbruch, self.laeuft = b, True
        try:
            ergebnis = self.ki.deuten(anfrage, a, gruendlich=self.gruendlich, timeout=self.timeout)
        except KiAbgebrochen:
            log.info("Diktat %s: Deutung unterbrochen (Spracherkennung hat Vorrang), später neu", d["id"][:8])
            return False
        except Fehler as err:
            # Auch „nicht erreichbar“ zählt (llama-server war eben noch bereit): ein Diktat, das ihn jedes Mal
            # umwirft, darf die Warteschlange nicht endlos aufhalten
            versuche = (d.get("versuche") if isinstance(d.get("versuche"), int) else 0) + 1
            log.warning("Diktat %s: Versuch %d ohne Ergebnis (%s)", d["id"][:8], versuche, err.code)
            self._schreiben(d, {"versuche": versuche, **({"status": "fehler", "fehler": str(err)[:200]} if versuche >= DIKTAT_VERSUCHE else {})})
            return True
        finally:
            with self.lock:
                self._abbruch, self.laeuft = None, False
            a.close(), b.close()
            self.ki.slot.release()
        self._schreiben(d, {"status": "gedeutet", "ki": {**ergebnis, "am": dt.datetime.now().astimezone().isoformat(timespec="seconds")}})
        return True

    def _schreiben(self, d: dict, neu: dict) -> None:
        # Nur um eins weiter: eine Änderung, die das Handy inzwischen (offline) gemacht hat, ist neuer und gewinnt.
        # Die Geräte holen das Ergebnis über die seq, nicht über die Uhrzeit.
        r = {**d, **neu, "geaendert": int(d["geaendert"]) + 1}
        if not self.db.ersetzen("diktate", r, d["geaendert"]):
            log.info("Diktat %s wurde inzwischen geändert – Ergebnis verworfen", d["id"][:8])


# ---------------------------------------------------------------------------
# Wiederverbinden (Kopplung): nach gelöschten Browserdaten ohne Zugangsschlüssel
# ---------------------------------------------------------------------------
# Die App kennt die Adresse (sie kommt vom Server). Den Schlüssel bekommt sie
#  a) ohne Eingabe, wenn die Anfrage über „tailscale serve“ von einem bekannten Tailscale-Konto kommt
#     (Serve setzt Tailscale-User-Login selbst und entfernt mitgeschickte; über Funnel gibt es ihn nie), oder
#  b) mit dem eigenen Passwort, das der Besitzer in der App festgelegt hat (scrypt, Sperre nach Fehlversuchen).

KOPPLUNG_FEHLVERSUCHE = 5
KOPPLUNG_SPERRE_S = 15 * 60
PASSWORT_MIN = 6
PASSWORT_MAX = 200


def passwort_hash(passwort: str, salz: bytes | None = None) -> str:
    import hashlib
    salz = salz or secrets.token_bytes(16)
    h = hashlib.scrypt(passwort.encode("utf-8"), salt=salz, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt$16384$8$1${salz.hex()}${h.hex()}"


def passwort_pruefen(passwort: str, gespeichert: str) -> bool:
    import hashlib
    try:
        art, n, r, p, salz, soll = gespeichert.split("$")
        if art != "scrypt":
            return False
        h = hashlib.scrypt(passwort.encode("utf-8"), salt=bytes.fromhex(salz), n=int(n), r=int(r), p=int(p), dklen=len(soll) // 2)
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(h.hex(), soll)


def tailscale_besitzer(timeout: float = 4.0) -> str | None:
    """Login des Kontos, dem dieser Server im Tailnet gehört (None ohne Tailscale oder bei getaggtem Gerät)."""
    exe = shutil.which("tailscale")
    if not exe:
        return None
    try:
        aus = subprocess.run([exe, "status", "--json"], capture_output=True, timeout=timeout, check=False)
        d = json.loads(aus.stdout or b"{}")
        selbst = d.get("Self") or {}
        if selbst.get("Tags"):
            return None
        nutzer = (d.get("User") or {}).get(str(selbst.get("UserID"))) or {}
        login = str(nutzer.get("LoginName") or "").strip().lower()
        return login or None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


class Kopplung:
    def __init__(self, k: Konfig, db: "Datenbank", besitzer: str | None = None):
        self.k = k
        self.db = db
        self.lock = threading.Lock()
        self.fehl: list[float] = []
        self.gesperrt_bis = 0.0
        self.besitzer = besitzer

    def _meta(self, schluessel: str) -> str | None:
        with self.db.lock:
            z = self.db.conn.execute("SELECT wert FROM meta WHERE schluessel = ?", (schluessel,)).fetchone()
        return z[0] if z else None

    def _meta_setzen(self, schluessel: str, wert: str | None) -> None:
        with self.db.lock:
            if wert is None:
                self.db.conn.execute("DELETE FROM meta WHERE schluessel = ?", (schluessel,))
            else:
                self.db.conn.execute("INSERT OR REPLACE INTO meta (schluessel, wert) VALUES (?, ?)", (schluessel, wert))

    def gelernte_konten(self) -> set[str]:
        try:
            return {str(x).lower() for x in json.loads(self._meta("kopplung_konten") or "[]") if isinstance(x, str)}
        except ValueError:
            return set()

    def konten(self) -> set[str]:
        if self.k.kopplung_aus:
            return set()
        if self.k.kopplung_konten:
            return set(self.k.kopplung_konten)
        return self.gelernte_konten() | ({self.besitzer} if self.besitzer else set())

    def lernen(self, login: str | None) -> None:
        """Ein Tailscale-Konto, das sich mit dem Schlüssel angemeldet hat, darf künftig ohne Eingabe wiederverbinden."""
        login = (login or "").strip().lower()
        if not login or self.k.kopplung_aus or self.k.kopplung_konten or len(login) > 200:
            return
        with self.lock:
            bekannt = self.gelernte_konten()
            if login in bekannt or len(bekannt) >= 20:
                return
            self._meta_setzen("kopplung_konten", json.dumps(sorted(bekannt | {login})))
        log.info("Wiederverbinden: Tailscale-Konto gemerkt")

    def konto_bekannt(self, login: str | None) -> bool:
        login = (login or "").strip().lower()
        return bool(login) and login in self.konten()

    def passwort_gesetzt(self) -> bool:
        return bool(self._meta("kopplung_passwort"))

    def passwort_setzen(self, passwort: str | None) -> None:
        self._meta_setzen("kopplung_passwort", passwort_hash(passwort) if passwort else None)
        with self.lock:
            self.fehl, self.gesperrt_bis = [], 0.0

    def passwort_versuch(self, passwort: str) -> tuple[bool, int]:
        """(richtig, Sekunden bis zum nächsten Versuch bei Sperre)."""
        jetzt = time.monotonic()
        with self.lock:
            if jetzt < self.gesperrt_bis:
                return False, int(self.gesperrt_bis - jetzt) + 1
        gespeichert = self._meta("kopplung_passwort")
        ok = bool(gespeichert) and passwort_pruefen(passwort, gespeichert)
        with self.lock:
            if ok:
                self.fehl = []
                return True, 0
            self.fehl = [t for t in self.fehl if jetzt - t < KOPPLUNG_SPERRE_S] + [jetzt]
            if len(self.fehl) >= KOPPLUNG_FEHLVERSUCHE:
                self.gesperrt_bis, self.fehl = jetzt + KOPPLUNG_SPERRE_S, []
                log.warning("Wiederverbinden: %d falsche Passwörter – %d Minuten gesperrt", KOPPLUNG_FEHLVERSUCHE, KOPPLUNG_SPERRE_S // 60)
                return False, KOPPLUNG_SPERRE_S
        return False, 0


class Fehler(Exception):
    def __init__(self, status: int, text: str, code: str | None = None):
        super().__init__(text)
        self.status = status
        self.text = text
        self.code = code  # fester Fehlercode für die App (KI), dann steht text in "meldung"


class BegrenzterServer(ThreadingHTTPServer):
    """Ein Thread je Verbindung, aber höchstens MAX_VERBINDUNGEN gleichzeitig (Schutz gegen Slowloris)."""

    daemon_threads = True
    request_queue_size = 64

    def __init__(self, adresse, handler, plaetze: int | None = None):
        super().__init__(adresse, handler)
        self.plaetze = plaetze or MAX_VERBINDUNGEN
        self._plaetze = threading.BoundedSemaphore(self.plaetze)
        self._abgewiesen = 0
        self._gemeldet = 0.0

    def process_request(self, request, client_address):
        if not self._plaetze.acquire(blocking=False):
            try:
                request.setblocking(False)
                request.send(b"HTTP/1.0 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            except OSError:
                pass
            self.shutdown_request(request)
            self._abgewiesen += 1
            if time.monotonic() - self._gemeldet > 60:
                log.warning("%d Verbindung(en) abgewiesen: mehr als %d gleichzeitig", self._abgewiesen, self.plaetze)
                self._gemeldet, self._abgewiesen = time.monotonic(), 0
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self._plaetze.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._plaetze.release()

    def handle_error(self, request, client_address):
        fehler = sys.exc_info()[1]
        if isinstance(fehler, OSError):  # Abbruch, Zeitüberschreitung: kein Traceback ins Journal
            log.info("%s Verbindung beendet: %s", client_address[0], fehler.__class__.__name__)
        else:
            log.exception("Fehler bei Verbindung von %s", client_address[0])


AUFTRAG_ID = re.compile(r"[A-Za-z0-9-]{1,80}")
AUFTRAG_TAGE = 7       # fertige Aufträge, die keiner abholt, werden danach gelöscht
MAX_AUFTRAEGE = 100


class Sprachauftraege:
    """Sprachnachrichten als Auftrag: Das Handy lädt die Aufnahme hoch (Sekunden) und fragt das Ergebnis später kurz ab.
    Whisper rechnet dazwischen ohne offene Verbindung – bricht das Handy eine lange Verbindung ab (Android im Hintergrund,
    Funkloch), geht nichts verloren und der Server rechnet nichts doppelt. Ein Auftrag gehört der App, die ihn anlegt
    (eigene id, z. B. „sn-…“): erneutes Hochladen derselben id liefert nur den Stand.
    Ablage: <Datenordner>/sprachauftraege/<id>.audio (bis erkannt) und <id>.json {zustand, text, fehler, mime, zeit};
    zustand: wartet → laeuft → fertig | fehler. Ein Lauf zur Zeit, mit derselben Sperre wie POST /api/sprache."""

    def __init__(self, k: Konfig, nachdeuter: Nachdeuter | None = None, stt: threading.BoundedSemaphore | None = None):
        self.k = k
        self.an = bool(k.stt_cmd)
        self.nachdeuter = nachdeuter
        self.stt = stt or threading.BoundedSemaphore(1)
        self.ordner = k.db.parent / "sprachauftraege"
        self.lock = threading.Lock()
        self.wecker = threading.Event()
        self._faden: threading.Thread | None = None

    def _meta(self, aid: str) -> Path:
        return self.ordner / f"{aid}.json"

    def _audio(self, aid: str) -> Path:
        return self.ordner / f"{aid}.audio"

    def lesen(self, aid: str) -> dict | None:
        try:
            m = json.loads(self._meta(aid).read_text(encoding="utf-8"))
            return m if isinstance(m, dict) else None
        except (OSError, ValueError):
            return None

    def _schreiben(self, aid: str, meta: dict) -> None:
        tmp = self.ordner / f".{aid}.json.tmp"
        tmp.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self._meta(aid))

    @staticmethod
    def sicht(meta: dict) -> dict:
        return {"zustand": meta.get("zustand", "wartet"), "text": meta.get("text", ""), "fehler": meta.get("fehler", "")}

    def annehmen(self, aid: str, audio: bytes, mime: str) -> dict:
        with self.lock:
            self.ordner.mkdir(mode=0o700, parents=True, exist_ok=True)
            vorhanden = self.lesen(aid)
            if vorhanden:
                return vorhanden
            if len(list(self.ordner.glob("*.json"))) >= MAX_AUFTRAEGE:
                raise Fehler(HTTPStatus.SERVICE_UNAVAILABLE, "Zu viele Sprachnachrichten in Arbeit, bitte später noch einmal")
            tmp = self.ordner / f".{aid}.audio.tmp"
            tmp.write_bytes(audio)
            os.replace(tmp, self._audio(aid))
            meta = {"zustand": "wartet", "text": "", "fehler": "", "mime": mime[:100], "zeit": jetzt_ms()}
            self._schreiben(aid, meta)
        self.wecker.set()
        return meta

    def loeschen(self, aid: str) -> None:
        with self.lock:
            for p in (self._audio(aid), self._meta(aid)):
                p.unlink(missing_ok=True)

    def _naechster(self) -> str | None:
        with self.lock:
            if not self.ordner.is_dir():
                return None
            wartend = []
            for p in self.ordner.glob("*.json"):
                m = self.lesen(p.stem)
                if m and m.get("zustand") == "wartet":
                    wartend.append((m.get("zeit", 0), p.stem))
            return min(wartend)[1] if wartend else None

    def aufraeumen(self) -> None:
        """Beim Start: abgebrochene Läufe neu einreihen, alte Aufträge löschen."""
        if not self.ordner.is_dir():
            return
        grenze = jetzt_ms() - AUFTRAG_TAGE * 86_400_000
        with self.lock:
            for p in self.ordner.glob(".*.tmp"):
                p.unlink(missing_ok=True)
            for p in self.ordner.glob("*.json"):
                m = self.lesen(p.stem)
                if not m or m.get("zeit", 0) < grenze:
                    self._audio(p.stem).unlink(missing_ok=True)
                    p.unlink(missing_ok=True)
                elif m.get("zustand") == "laeuft":
                    m["zustand"] = "wartet"
                    self._schreiben(p.stem, m)

    def bearbeiten(self, aid: str) -> None:
        with self.lock:
            m = self.lesen(aid)
            if not m or m.get("zustand") != "wartet":
                return
            m["zustand"] = "laeuft"
            self._schreiben(aid, m)
        self.stt.acquire()  # wartet, bis ein direkter Lauf (POST /api/sprache) fertig ist
        if self.nachdeuter:
            self.nachdeuter.vorrang(STT_TIMEOUT + FFMPEG_TIMEOUT)
        try:
            try:
                text = sprache_erkennen(self.k, self._audio(aid).read_bytes(), m.get("mime", ""))
                neu = {"zustand": "fertig", "text": text, "fehler": ""}
            except subprocess.TimeoutExpired:
                neu = {"zustand": "fehler", "text": "", "fehler": "Spracherkennung hat zu lange gebraucht"}
            except (subprocess.CalledProcessError, OSError) as err:
                meldung = getattr(err, "stderr", None) or err
                if isinstance(meldung, bytes):
                    meldung = meldung.decode("utf-8", "replace")
                log.error("Spracherkennung (Auftrag) fehlgeschlagen: %s", str(meldung)[:500])
                neu = {"zustand": "fehler", "text": "", "fehler": "Spracherkennung fehlgeschlagen"}
        finally:
            self.stt.release()
            if self.nachdeuter:
                self.nachdeuter.vorrang_ende()
        with self.lock:
            m = self.lesen(aid)
            if m:  # in der Zwischenzeit gelöscht: nichts mehr aufheben
                m.update(neu)
                self._schreiben(aid, m)
            self._audio(aid).unlink(missing_ok=True)

    def einmal(self) -> int:
        """Alle wartenden Aufträge nacheinander (für Tests und die Schleife). Rückgabe: Anzahl."""
        n = 0
        while (aid := self._naechster()):
            self.bearbeiten(aid)
            n += 1
        return n

    def starten(self) -> None:
        if not self.an or self._faden:
            return
        self.aufraeumen()

        def schleife():
            while True:
                try:
                    self.einmal()
                except Exception:  # noqa: BLE001 – der Faden soll weiterlaufen
                    log.exception("Fehler bei den Sprachaufträgen")
                self.wecker.wait(600)
                self.wecker.clear()

        self._faden = threading.Thread(target=schleife, name="sprachauftraege", daemon=True)
        self._faden.start()


def handler_fuer(k: Konfig, db: Datenbank, ki: Ki | None = None, nachdeuter: Nachdeuter | None = None,
                 kopplung: Kopplung | None = None, auftraege: Sprachauftraege | None = None):
    app = Path(k.app_dir).resolve()
    kopplung = Kopplung(k, db) if kopplung is None else kopplung
    ki = Ki(k) if ki is None else ki
    nachdeuter = Nachdeuter(k, db, ki) if nachdeuter is None else nachdeuter
    auftraege = Sprachauftraege(k, nachdeuter) if auftraege is None else auftraege

    class Handler(SimpleHTTPRequestHandler):
        server_version = "ImkerPi"
        sys_version = ""
        timeout = TIMEOUT
        extensions_map = {
            **SimpleHTTPRequestHandler.extensions_map,
            ".js": "text/javascript; charset=utf-8",
            ".mjs": "text/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".html": "text/html; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".webmanifest": "application/manifest+json; charset=utf-8",
            ".svg": "image/svg+xml",
            ".woff2": "font/woff2",
        }

        gross = threading.BoundedSemaphore(1)
        stt = auftraege.stt  # Whisper braucht viel Speicher und alle Kerne: ein Lauf zur Zeit (auch mit den Aufträgen)

        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(k.app_dir), **kwargs)

        # ---------- Hilfen ----------
        def version_string(self):
            return self.server_version

        def log_message(self, fmt, *args):
            log.info("%s %s", self.address_string(), (fmt % args).translate(_STEUERZEICHEN))

        def _pfad(self) -> str:
            # Bei kaputter Anfragezeile (400/414/505) gibt es noch kein self.path
            return urlsplit(getattr(self, "path", "") or "").path

        def _ueber_https(self) -> bool:
            # tailscale serve und Caddy melden HTTPS per X-Forwarded-Proto; nur von diesem Rechner glauben
            kopf = getattr(self, "headers", None)
            if kopf is None or (kopf.get("X-Forwarded-Proto") or "").strip().lower() != "https":
                return False
            try:
                return ipaddress.ip_address(self.client_address[0]).is_loopback
            except ValueError:
                return False

        def _geraet_erlaubt(self) -> bool:
            """IMKER_GERAETE: tailscale serve setzt X-Forwarded-For selbst auf die Tailscale-Adresse des Geräts.
            Ganz ohne Weiterleitungs-Kopfzeilen kommt die Anfrage von diesem Rechner (Skripte, Prüfungen)."""
            if not k.geraete_beschraenkt:
                return True
            von = self.headers.get_all("X-Forwarded-For") or []
            if not von:
                return not any(n.lower().startswith(("x-forwarded-", "tailscale-")) for n in self.headers.keys())
            try:
                return len(von) == 1 and ipaddress.ip_address(von[0].strip()) in k.geraete
            except ValueError:  # auch Listen „a, b“: tailscale serve schickt genau eine Adresse
                return False

        def parse_request(self):
            if not super().parse_request():
                return False
            if self._geraet_erlaubt():
                return True
            self.close_connection = True
            log.warning("Gerät nicht freigegeben (IMKER_GERAETE): %s",
                        str(self.headers.get("X-Forwarded-For"))[:60].translate(_STEUERZEICHEN))
            self.send_error(HTTPStatus.FORBIDDEN, "Forbidden", "Dieses Geraet ist nicht freigegeben.")
            return False

        def _cors(self) -> None:
            origin = (self.headers.get("Origin") or "").rstrip("/")
            if origin and origin in k.cors:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")

        def end_headers(self):
            self.send_header("X-Content-Type-Options", "nosniff")
            # Die App erkennt daran, dass sie vom Imker-Server kommt (Wiederverbinden, 1.12.0) – auf anderen Hostern fragt sie /api/ nicht
            self.send_header("X-Imker-Server", "1")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy", k.csp)
            self.send_header("Permissions-Policy", BERECHTIGUNGEN)
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            if self._ueber_https():
                self.send_header("Strict-Transport-Security", "max-age=31536000")
            pfad = self._pfad()
            if pfad.startswith("/api/"):
                self.send_header("Cache-Control", "no-store")
            elif pfad in ("/", "/index.html", "/sw.js", "/manifest.webmanifest") or pfad.endswith((".js", ".css")):
                self.send_header("Cache-Control", "no-cache")
            super().end_headers()

        def _json(self, status: int, obj) -> None:
            body = json.dumps(obj, ensure_ascii=False, allow_nan=False).encode("utf-8")
            self.send_response(status)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _schluessel_passt(self, token: str) -> bool:
            kopf = self.headers.get("Authorization", "")
            if not kopf.startswith("Bearer ") or not token:
                return False
            return hmac.compare_digest(kopf[7:].strip().encode(), token.encode())

        def _angemeldet(self) -> bool:
            return self._schluessel_passt(k.token)

        def _laenge(self, grenze: int) -> int:
            try:
                laenge = int(self.headers.get("Content-Length", ""))
            except ValueError:
                raise Fehler(HTTPStatus.LENGTH_REQUIRED, "Content-Length fehlt")
            if laenge < 0 or laenge > grenze:
                raise Fehler(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "Anfrage zu groß")
            return laenge

        def _lesen(self, laenge: int) -> bytes:
            try:
                daten = self.rfile.read(laenge)
            except OSError:  # auch Zeitüberschreitung
                self.close_connection = True
                raise Fehler(HTTPStatus.REQUEST_TIMEOUT, "Anfrage nicht vollständig empfangen")
            if len(daten) < laenge:
                raise Fehler(HTTPStatus.BAD_REQUEST, "Anfrage nicht vollständig empfangen")
            return daten

        def _koerper(self, grenze: int) -> bytes:
            return self._lesen(self._laenge(grenze))

        def _verwerfen(self, laenge: int) -> None:
            # Körper lesen und wegwerfen, damit der Client die Fehlerantwort sicher bekommt
            try:
                while laenge > 0:
                    teil = self.rfile.read(min(laenge, 65536))
                    if not teil:
                        break
                    laenge -= len(teil)
            except OSError:
                self.close_connection = True

        @contextlib.contextmanager
        def _gross(self, groesse: int):
            # Große Anfragen kosten beim Parsen ein Vielfaches an Speicher: nur eine zur Zeit
            if groesse <= GROSS:
                yield
                return
            if not self.gross.acquire(timeout=GROSS_WARTEN):
                raise Fehler(HTTPStatus.SERVICE_UNAVAILABLE, "Server ist beschäftigt, bitte später erneut versuchen")
            try:
                yield
            finally:
                self.gross.release()

        # ---------- Methoden ----------
        def do_OPTIONS(self):
            if not self._pfad().startswith("/api/"):
                self.send_error(HTTPStatus.METHOD_NOT_ALLOWED)
                return
            self.send_response(HTTPStatus.NO_CONTENT)
            self._cors()
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.send_header("Access-Control-Max-Age", "600")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            pfad = self._pfad()
            if pfad.startswith("/api/"):
                return self._api("GET", pfad)
            return super().do_GET()

        def do_HEAD(self):
            if self._pfad().startswith("/api/"):
                self.send_error(HTTPStatus.METHOD_NOT_ALLOWED)
                return
            return super().do_HEAD()

        def do_POST(self):
            pfad = self._pfad()
            if pfad.startswith("/api/"):
                return self._api("POST", pfad)
            self.send_error(HTTPStatus.METHOD_NOT_ALLOWED)

        def list_directory(self, path):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None

        def send_head(self):
            roh = unquote(self._pfad(), errors="surrogatepass")
            if "\x00" in roh:
                self.send_error(HTTPStatus.BAD_REQUEST)
                return None
            # Keine Dotfiles (.htaccess, .env, .git …) und nichts außerhalb des App-Ordners (Symlinks)
            if any(teil.startswith(".") for teil in roh.split("/")):
                self.send_error(HTTPStatus.NOT_FOUND)
                return None
            try:
                ziel = Path(self.translate_path(self.path)).resolve()
                if ziel.is_dir():
                    ziel = (ziel / "index.html").resolve()
            except (OSError, ValueError, RuntimeError):
                ziel = None
            if ziel is None or app not in ziel.parents or ziel.suffix.lower() not in ENDUNGEN:
                self.send_error(HTTPStatus.NOT_FOUND)
                return None
            try:
                return super().send_head()
            except (OSError, ValueError):
                self.send_error(HTTPStatus.NOT_FOUND)
                return None

        # ---------- Wiederverbinden ----------
        def _tailscale_konto(self) -> str | None:
            # Nur, was „tailscale serve“ auf diesem Rechner weiterreicht (der Dienst lauscht nur lokal)
            if self.client_address[0] not in ("127.0.0.1", "::1"):
                return None
            login = (self.headers.get("Tailscale-User-Login") or "").strip()
            return login[:200] or None

        def _gleicher_ursprung(self) -> bool:
            # Der Schlüssel geht nur an die App selbst: keine fremde Seite im Browser darf ihn abholen
            origin = (self.headers.get("Origin") or "").rstrip("/")
            if self.headers.get("Sec-Fetch-Site", "same-origin") not in ("same-origin", "none"):
                return False
            if not origin:
                return True
            host = self.headers.get("Host", "")
            return origin in (f"https://{host}", f"http://{host}")

        def _kopplung(self, methode: str, login: str | None) -> None:
            if not self._gleicher_ursprung():
                raise Fehler(HTTPStatus.FORBIDDEN, "Nur aus der App selbst")
            if methode == "GET":
                if not kopplung.konto_bekannt(login):
                    raise Fehler(HTTPStatus.FORBIDDEN, "Dieses Gerät ist nicht bekannt", "unbekannt")
                log.info("Wiederverbinden über Tailscale-Konto")
                return self._json(HTTPStatus.OK, {"ok": True, "token": k.token, "name": k.name})
            try:
                anfrage = json_lesen(self._koerper(4096) or b"{}")
            except (ValueError, RecursionError):
                raise Fehler(HTTPStatus.BAD_REQUEST, "Ungültiges JSON")
            passwort = anfrage.get("passwort") if isinstance(anfrage, dict) else None
            if not isinstance(passwort, str) or not 0 < len(passwort) <= PASSWORT_MAX:
                raise Fehler(HTTPStatus.BAD_REQUEST, "Passwort fehlt")
            if not kopplung.passwort_gesetzt():
                raise Fehler(HTTPStatus.FORBIDDEN, "Kein Passwort festgelegt", "kein_passwort")
            ok, warten = kopplung.passwort_versuch(passwort)
            if not ok and warten:
                raise Fehler(HTTPStatus.TOO_MANY_REQUESTS, f"Zu viele Versuche – bitte in {max(1, warten // 60)} Minuten erneut", "gesperrt")
            if not ok:
                raise Fehler(HTTPStatus.FORBIDDEN, "Passwort falsch", "falsch")
            log.info("Wiederverbinden mit Passwort")
            return self._json(HTTPStatus.OK, {"ok": True, "token": k.token, "name": k.name})

        def _passwort(self) -> None:
            try:
                anfrage = json_lesen(self._koerper(4096) or b"{}")
            except (ValueError, RecursionError):
                raise Fehler(HTTPStatus.BAD_REQUEST, "Ungültiges JSON")
            passwort = anfrage.get("passwort") if isinstance(anfrage, dict) else None
            if passwort is not None and (not isinstance(passwort, str) or not PASSWORT_MIN <= len(passwort) <= PASSWORT_MAX):
                raise Fehler(HTTPStatus.BAD_REQUEST, f"Das Passwort braucht mindestens {PASSWORT_MIN} Zeichen")
            kopplung.passwort_setzen(passwort or None)
            log.info("Passwort fürs Wiederverbinden %s", "festgelegt" if passwort else "entfernt")
            return self._json(HTTPStatus.OK, {"ok": True, "passwort": bool(passwort)})

        # ---------- API ----------
        def _api(self, methode: str, pfad: str) -> None:
            try:
                login = self._tailscale_konto()
                angemeldet = self._angemeldet()
                if angemeldet and login:
                    kopplung.lernen(login)
                if methode == "GET" and pfad == "/api/status":
                    antwort = {"ok": True, "name": k.name, "version": VERSION, "angemeldet": angemeldet,
                               # Wiederverbinden ohne Schlüssel: nur Ja/Nein, nie Konten oder Hashes
                               "kopplung": {"konto": kopplung.konto_bekannt(login), "passwort": kopplung.passwort_gesetzt()}}
                    if antwort["angemeldet"]:
                        antwort.update(datensaetze=db.anzahl(), seq=db.seq(), kennung=db.kennung(), sprache=bool(k.stt_cmd),
                                       sprachauftrag=auftraege.an,
                                       ki={"verfuegbar": ki.verfuegbar(), "modell": ki.modell if ki.an else None,
                                           # Diktate werden im Hintergrund gedeutet: die App fragt die KI am Stand nicht mehr
                                           "hintergrund": nachdeuter.an, "offen": nachdeuter.anzahl_offen()})
                    return self._json(HTTPStatus.OK, antwort)
                if pfad == "/api/kopplung" and methode in ("GET", "POST"):
                    return self._kopplung(methode, login)
                if methode == "GET" and pfad == "/api/uebersicht" and (angemeldet or self._schluessel_passt(k.lese_token)):
                    # Einzige Adresse, die auch der Leseschlüssel öffnet
                    roh = {s: db.alle(s) for s in ("staende", "voelker", "eintraege", "aufgaben", "einstellungen")}
                    return self._json(HTTPStatus.OK, uebersicht(roh, dt.date.today().isoformat()))
                if not angemeldet:
                    raise Fehler(HTTPStatus.UNAUTHORIZED, "Zugangsschlüssel fehlt oder ist falsch")
                if methode == "POST" and pfad == "/api/passwort":
                    return self._passwort()
                if methode == "POST" and pfad == "/api/sync":
                    return self._sync()
                if methode == "GET" and pfad == "/api/erinnerungen":
                    # Für die Android-App: frische Liste kurz vor der täglichen Erinnerung (auch wenn die App zu ist)
                    return self._json(HTTPStatus.OK, {"ok": True, "aufgaben": erinnerungs_liste(db.alle("aufgaben"), db.alle("voelker"))})
                if methode == "GET" and pfad == "/api/export":
                    with self._gross(GROSS + 1):
                        return self._json(HTTPStatus.OK, db.export())
                if methode == "POST" and pfad == "/api/sprache":
                    return self._sprache()
                if pfad.startswith("/api/sprache/auftrag/"):
                    return self._sprachauftrag(methode, pfad[len("/api/sprache/auftrag/"):])
                if pfad.startswith("/api/foto/"):
                    return self._foto(methode, pfad[len("/api/foto/"):])
                if methode == "POST" and pfad == "/api/deuten":
                    return self._deuten()
                raise Fehler(HTTPStatus.NOT_FOUND, "Unbekannte Adresse")
            except Fehler as f:
                self._json(f.status, {"ok": False, "fehler": f.code, "meldung": f.text} if f.code else {"ok": False, "fehler": f.text})
            except Exception:  # noqa: BLE001 – Server soll weiterlaufen
                log.exception("Fehler bei %s %s", methode, pfad)
                self._json(HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "fehler": "Interner Fehler"})

        def _sync(self) -> None:
            laenge = self._laenge(MAX_JSON)
            with self._gross(laenge):
                self._sync_verarbeiten(self._lesen(laenge))

        def _sync_verarbeiten(self, roh: bytes) -> None:
            try:
                anfrage = json_lesen(roh or b"{}")
            except (ValueError, RecursionError):  # auch UnicodeDecodeError
                raise Fehler(HTTPStatus.BAD_REQUEST, "Ungültiges JSON")
            if not isinstance(anfrage, dict):
                raise Fehler(HTTPStatus.BAD_REQUEST, "Ungültige Anfrage")
            seit = anfrage.get("seit", 0)
            aenderungen = anfrage.get("aenderungen", [])
            if type(seit) is not int or not 0 <= seit <= MAX_ZAHL or not isinstance(aenderungen, list):
                raise Fehler(HTTPStatus.BAD_REQUEST, "Ungültige Anfrage")
            if len(aenderungen) > MAX_AENDERUNGEN:
                raise Fehler(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "Zu viele Änderungen auf einmal")
            gepruefte = []
            jetzt = jetzt_ms()
            for a in aenderungen:
                if not isinstance(a, dict):
                    raise Fehler(HTTPStatus.BAD_REQUEST, "Ungültige Änderung")
                fehler = pruefe_datensatz(a.get("sammlung"), a.get("datensatz"), jetzt)
                if fehler:
                    raise Fehler(HTTPStatus.BAD_REQUEST, fehler)
                r = dict(a["datensatz"])
                r["geaendert"] = int(r["geaendert"])
                try:
                    daten = json_text(r)
                    groesse = len(daten.encode("utf-8"))  # scheitert an einzelnen Surrogaten wie "\ud800"
                except (ValueError, RecursionError):
                    raise Fehler(HTTPStatus.BAD_REQUEST, f"Datensatz {r['id']!r} enthält ungültige Zeichen")
                if groesse > MAX_DATENSATZ:
                    raise Fehler(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, f"Datensatz {r['id']!r} ist zu groß")
                gepruefte.append((a["sammlung"], r, daten))
            uebernommen = db.uebernehmen(gepruefte)
            if any(s == "diktate" for s, _, _ in gepruefte):
                nachdeuter.wecken()
            neu, bis, mehr = db.seit(seit)
            self._json(HTTPStatus.OK, {"ok": True, "uebernommen": uebernommen, "seq": bis, "mehr": mehr, "kennung": db.kennung(), "aenderungen": neu})

        def _sprache(self) -> None:
            if not k.stt_cmd:
                raise Fehler(HTTPStatus.NOT_IMPLEMENTED, "Keine Spracherkennung eingerichtet (IMKER_STT_CMD)")
            laenge = self._laenge(MAX_AUDIO)
            if not self.stt.acquire(blocking=False):
                self._verwerfen(laenge)
                raise Fehler(HTTPStatus.SERVICE_UNAVAILABLE, "Spracherkennung ist gerade beschäftigt, bitte gleich noch einmal")
            # Whisper braucht die Kerne: eine Deutung im Hintergrund wird abgebrochen und später neu begonnen
            nachdeuter.vorrang(STT_TIMEOUT + FFMPEG_TIMEOUT)
            try:
                audio = self._lesen(laenge)
                if not audio:
                    raise Fehler(HTTPStatus.BAD_REQUEST, "Keine Aufnahme erhalten")
                try:
                    text = sprache_erkennen(k, audio, self.headers.get("Content-Type", ""))
                except subprocess.TimeoutExpired:
                    raise Fehler(HTTPStatus.GATEWAY_TIMEOUT, "Spracherkennung hat zu lange gebraucht")
                except (subprocess.CalledProcessError, OSError) as err:
                    meldung = getattr(err, "stderr", None) or err
                    if isinstance(meldung, bytes):
                        meldung = meldung.decode("utf-8", "replace")
                    log.error("Spracherkennung fehlgeschlagen: %s", str(meldung)[:500])
                    raise Fehler(HTTPStatus.BAD_GATEWAY, "Spracherkennung fehlgeschlagen")
            finally:
                self.stt.release()
                nachdeuter.vorrang_ende()
            self._json(HTTPStatus.OK, {"ok": True, "text": text})

        # POST …/auftrag/<id>: Aufnahme abgeben (202, wiederholbar) · GET …/auftrag/<id>: Stand · POST …/auftrag/<id>/fertig: abgeholt
        def _sprachauftrag(self, methode: str, rest: str) -> None:
            aid, _, zusatz = rest.partition("/")
            if not AUFTRAG_ID.fullmatch(aid) or zusatz not in ("", "fertig"):
                raise Fehler(HTTPStatus.NOT_FOUND, "Unbekannte Adresse")
            if methode == "GET" and not zusatz:
                m = auftraege.lesen(aid)
                if not m:
                    raise Fehler(HTTPStatus.NOT_FOUND, "Auftrag unbekannt")
                return self._json(HTTPStatus.OK, {"ok": True, **Sprachauftraege.sicht(m)})
            if methode == "POST" and zusatz == "fertig":
                if self.headers.get("Content-Length"):
                    self._verwerfen(self._laenge(MAX_JSON))
                auftraege.loeschen(aid)
                return self._json(HTTPStatus.OK, {"ok": True})
            if methode == "POST":
                if not auftraege.an:
                    raise Fehler(HTTPStatus.NOT_IMPLEMENTED, "Keine Spracherkennung eingerichtet (IMKER_STT_CMD)")
                laenge = self._laenge(MAX_AUDIO)
                vorhanden = auftraege.lesen(aid)
                if vorhanden:
                    self._verwerfen(laenge)
                    return self._json(HTTPStatus.OK, {"ok": True, **Sprachauftraege.sicht(vorhanden)})
                audio = self._lesen(laenge)
                if not audio:
                    raise Fehler(HTTPStatus.BAD_REQUEST, "Keine Aufnahme erhalten")
                m = auftraege.annehmen(aid, audio, self.headers.get("Content-Type", ""))
                return self._json(HTTPStatus.ACCEPTED, {"ok": True, **Sprachauftraege.sicht(m)})
            raise Fehler(HTTPStatus.NOT_FOUND, "Unbekannte Adresse")

        # POST /api/foto/<id>: Foto abgeben (wiederholbar) · GET /api/foto/<id>: abholen
        def _foto(self, methode: str, fid: str) -> None:
            if not FOTO_ID.fullmatch(fid):
                raise Fehler(HTTPStatus.NOT_FOUND, "Unbekannte Adresse")
            if methode == "GET":
                try:
                    daten = (k.foto_dir / f"{fid}.jpg").read_bytes()
                except FileNotFoundError:
                    raise Fehler(HTTPStatus.NOT_FOUND, "Foto unbekannt")
                self.send_response(HTTPStatus.OK)
                self._cors()
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(len(daten)))
                self.end_headers()
                self.wfile.write(daten)
                return None
            daten = self._koerper(MAX_FOTO)
            if not (daten.startswith(b"\xff\xd8\xff") and daten.endswith(b"\xff\xd9")):
                raise Fehler(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "Nur vollständige JPEG-Bilder")
            if k.foto_dir.is_dir() and sum(1 for _ in k.foto_dir.glob("*.jpg")) >= MAX_FOTOS:
                raise Fehler(HTTPStatus.INSUFFICIENT_STORAGE, "Zu viele Fotos auf dem Server")
            foto_speichern(k, fid, daten)
            return self._json(HTTPStatus.OK, {"ok": True})

        def _deuten(self) -> None:
            laenge = self._laenge(MAX_KI_ANFRAGE)
            if not ki.an:
                self._verwerfen(laenge)
                raise Fehler(HTTPStatus.SERVICE_UNAVAILABLE, "Keine KI eingerichtet (IMKER_KI_URL)", "ki-aus")
            try:
                roh = json_lesen(self._lesen(laenge) or b"{}")
            except (ValueError, RecursionError):
                raise Fehler(HTTPStatus.BAD_REQUEST, "Ungültiges JSON")
            anfrage = ki_anfrage_pruefen(roh)
            if not ki.slot.acquire(blocking=False):
                raise Fehler(HTTPStatus.SERVICE_UNAVAILABLE, "Die KI ist gerade beschäftigt, bitte gleich noch einmal", "ki-beschaeftigt")
            try:
                ergebnis = ki.deuten(anfrage, self.connection)
            except KiAbgebrochen:
                log.info("KI-Deutung abgebrochen: die App wartet nicht mehr")
                self.close_connection = True
                return
            finally:
                ki.slot.release()
            self._json(HTTPStatus.OK, {"ok": True, **ergebnis})

    return Handler


def server_erstellen(k: Konfig) -> BegrenzterServer:
    if not k.token:
        raise SystemExit(k.token_fehler or "Kein Zugangsschlüssel (IMKER_TOKEN_FILE oder IMKER_TOKEN). "
                         "Einen erzeugen: python3 server.py schluessel")
    if len(k.token) < MIN_TOKEN:
        raise SystemExit(f"Zugangsschlüssel ist zu kurz (mindestens {MIN_TOKEN} Zeichen). "
                         "Einen neuen erzeugen: python3 server.py schluessel")
    if not (k.app_dir / "index.html").is_file():
        log.warning("Web-App nicht gefunden unter %s – es läuft nur die API.", k.app_dir)
    db = Datenbank(k.db)
    zeit, kaputt = db.auffaelligkeiten()
    if zeit:
        log.warning("%d Datensätze mit unplausiblem Zeitstempel (Zukunft/negativ): Geräte, die sie erneut senden, "
                    "bekommen 400 – siehe README „Prüfen nach dem Update“", zeit)
    if kaputt:
        log.warning("%d Datensätze mit NaN/Infinity (werden als null ausgeliefert)", kaputt)
    ki = Ki(k)
    if ki.an:
        log.info("KI-Deutung über %s (%s, höchstens %g s)", k.ki_url, ki.modell, ki.timeout)
    nachdeuter = Nachdeuter(k, db, ki)
    besitzer = None if k.kopplung_aus or k.kopplung_konten else tailscale_besitzer()
    kopplung = Kopplung(k, db, besitzer)
    if k.kopplung_aus:
        log.info("Wiederverbinden über Tailscale-Konto: aus")
    else:
        log.info("Wiederverbinden über Tailscale-Konto: %s", "Besitzer des Servers erkannt" if besitzer else
                 "festgelegte Konten" if k.kopplung_konten else "Besitzer nicht ermittelt – nur gemerkte Konten")
    if k.lese_token_fehler:
        log.warning("%s", k.lese_token_fehler)
    if k.geraete_ungueltig:
        log.warning("IMKER_GERAETE: %d ungültige Adresse(n) ignoriert", len(k.geraete_ungueltig))
    if k.geraete_beschraenkt:
        log.info("Zugriff nur für %d freigegebene Tailscale-Adresse(n)", len(k.geraete))
    auftraege = Sprachauftraege(k, nachdeuter)
    httpd = BegrenzterServer((k.host, k.port), handler_fuer(k, db, ki, nachdeuter, kopplung, auftraege))
    httpd.auftraege = auftraege  # gestartet in main(); Tests rufen einmal() selbst
    httpd.db = db  # für Tests
    httpd.ki = ki
    httpd.nachdeuter = nachdeuter  # gestartet in main(); Tests rufen einmal() selbst
    httpd.kopplung = kopplung
    return httpd


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    p = argparse.ArgumentParser(description="Imker-App-Server für den eigenen Heimserver")
    p.add_argument("befehl", nargs="?", default="start", choices=["start", "sicherung", "schluessel", "export", "wiederherstellen"],
                   help="start (Standard), sicherung, schluessel (neuen Zugangsschlüssel erzeugen), export (JSON auf stdout), "
                        "wiederherstellen <datei> (Sicherung zurückspielen, Dienst vorher stoppen)")
    p.add_argument("datei", nargs="?", help="Sicherungsdatei (imker-….db) für wiederherstellen")
    args = p.parse_args(argv)
    if args.befehl == "schluessel":
        print(secrets.token_urlsafe(32))
        return 0
    os.umask(0o077)  # Datenbank und Sicherungen nur für den Dienst lesbar
    k = Konfig()
    if args.befehl == "sicherung":
        ziel = sicherung_erstellen(k)
        log.info("Sicherung erstellt: %s", ziel)
        return 0
    if args.befehl == "wiederherstellen":
        if not args.datei:
            p.error("wiederherstellen braucht die Sicherungsdatei, z. B. /var/lib/imker-app/sicherungen/imker-….db")
        vorher = wiederherstellen(k, Path(args.datei))
        if vorher:
            log.info("Der bisherige Stand liegt in %s", vorher)
        return 0
    if args.befehl == "export":
        json.dump(Datenbank(k.db).export(), sys.stdout, ensure_ascii=False, indent=1)
        return 0
    httpd = server_erstellen(k)
    log.info("Imker-App-Server %s läuft auf http://%s:%s (App: %s, Datenbank: %s, Zugangsschlüssel aus %s)",
             VERSION, k.host, k.port, k.app_dir, k.db, k.token_quelle)
    # systemctl stop schickt SIGTERM: sauber beenden, damit keine WAL liegen bleibt
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=httpd.shutdown, daemon=True).start())
    if httpd.ki.an:
        threading.Thread(target=httpd.ki.aufwaermen, daemon=True).start()
    httpd.nachdeuter.starten()
    httpd.auftraege.starten()
    if httpd.nachdeuter.an:
        log.info("Diktate werden im Hintergrund %s gedeutet (höchstens %g s je Diktat)", "gründlich" if httpd.nachdeuter.gruendlich else "schnell", httpd.nachdeuter.timeout)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        httpd.db.schliessen()
        log.info("Imker-App-Server beendet")
    return 0


if __name__ == "__main__":
    sys.exit(main())
