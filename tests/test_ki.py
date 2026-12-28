"""Tests für die KI-Deutung (POST /api/deuten) mit einem nachgebauten llama-server.

Aufruf: python3 -m unittest discover -s tests -p 'test_*.py'
"""

import json
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "pi-server"))
import server  # noqa: E402

TOKEN = "test-schluessel-1234567890-abcdefghij"
SCHEMA = json.loads((REPO / "imker-app" / "ki-schema.json").read_text(encoding="utf-8"))
VOELKER = [
    {"id": "v1", "nummer": "1", "name": "Frieda", "aktiv": True, "stand": "s1"},
    {"id": "v2", "nummer": 2, "name": None, "aktiv": True, "stand": "s1"},
    {"id": "v3", "nummer": "3", "name": "Alte", "aktiv": False, "stand": "s2"},
]
STAENDE = [{"id": "s1", "name": "Hausgarten"}, {"id": "s2", "name": "Obstwiese"}]
GEHEIM = "ROHAUSGABE-DES-MODELLS"


def anfrage_daten(**extra):
    return {"text": "Volk 1 wiegt 32 Kilo, Königin gesehen", "heute": "2026-10-27", "kontextVolk": None,
            "voelker": VOELKER, "staende": STAENDE, **extra}


def eintrag(**extra):
    return {"beleg": "Volk 1 wiegt 32 Kilo", "typ": "gewicht", "volkIds": ["v1"], "datum": None, "felder": {"kg": 32}, **extra}


class LlamaAttrappe:
    """Antwortet wie llama-server; jede Antwort aus der Liste wird einmal benutzt (die letzte bleibt)."""

    def __init__(self):
        self.antworten = [{"inhalt": {"eintraege": [eintrag()], "unklar": []}}]
        self.anfragen = []
        self.koepfe = []
        self.gesund = 200
        attrappe = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def senden(self, status, body: bytes):
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                try:
                    self.wfile.write(body)
                except OSError:
                    pass

            def do_GET(self):
                self.senden(attrappe.gesund, b'{"status":"ok"}')

            def do_POST(self):
                attrappe.koepfe.append(dict(self.headers))
                attrappe.anfragen.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
                a = attrappe.antworten.pop(0) if len(attrappe.antworten) > 1 else attrappe.antworten[0]
                time.sleep(a.get("schlafen", 0))
                if "status" in a:
                    return self.senden(a["status"], b'{"error":"' + GEHEIM.encode() + b'"}')
                inhalt = a["inhalt"] if isinstance(a["inhalt"], str) else json.dumps(a["inhalt"])
                self.senden(200, json.dumps({"choices": [{"message": {"role": "assistant", "content": inhalt}}]}).encode())

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.httpd.daemon_threads = True
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def stoppen(self):
        self.httpd.shutdown()
        self.httpd.server_close()


class KiTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        tmp = Path(self.tmp.name)
        app = tmp / "app"
        app.mkdir()
        (app / "index.html").write_text("<!doctype html><title>Test</title>", encoding="utf-8")
        shutil.copy(REPO / "imker-app" / "ki-schema.json", app / "ki-schema.json")
        fake_stt = tmp / "stt.py"
        fake_stt.write_text("print('Volk 3 Königin gesehen')\n", encoding="utf-8")
        self.llama = LlamaAttrappe()
        self.env = {
            "IMKER_TOKEN": TOKEN, "IMKER_HOST": "127.0.0.1", "IMKER_PORT": "0", "IMKER_DB": str(tmp / "imker.db"),
            "IMKER_APP_DIR": str(app), "IMKER_KI_URL": self.llama.url, "IMKER_KI_MODELL": "Test-Modell 7B",
            "IMKER_KI_GRUENDLICH": "1",  # Standard ist schnell, siehe test_mehrere_nachrichten…
            "IMKER_STT_CMD": f"{sys.executable} {fake_stt} {{datei}}",
        }
        self.httpd = None
        self.starten()

    def starten(self, **env):
        if self.httpd:
            self.stoppen()
        self.env = {n: w for n, w in dict(self.env, **env).items() if w is not None}
        self.httpd = server.server_erstellen(server.Konfig(self.env))
        self.basis = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def stoppen(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.httpd.db.conn.close()

    def tearDown(self):
        self.stoppen()
        self.llama.stoppen()
        self.tmp.cleanup()

    def anfrage(self, pfad="/api/deuten", daten=None, token=TOKEN, roh=None, kopf=None):
        h = dict(kopf or {})
        if token:
            h["Authorization"] = f"Bearer {token}"
        body = roh if daten is None else json.dumps(daten).encode()
        req = urllib.request.Request(self.basis + pfad, data=body, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            inhalt = e.read()
            return e.code, json.loads(inhalt) if inhalt else None

    def deuten(self, **extra):
        return self.anfrage(daten=anfrage_daten(**extra))

    # ---------- Rückfragen ----------
    def test_rueckfragen_werden_geprueft_und_zugeordnet(self):
        varroa = {"beleg": "Volk 2 eine Milbe, also drei Milben", "typ": "varroa", "volkIds": ["v2"], "datum": None,
                  "felder": {"methode": "gemuell", "milben": 3, "tage": 3}}
        durchsicht = {"beleg": "Volk 1 Königin gesehen", "typ": "durchsicht", "volkIds": ["v1"], "datum": None,
                      "felder": {"koeniginGesehen": True}}
        self.llama.antworten = [{"inhalt": {"eintraege": [eintrag(volkIds=["v9"]), varroa, durchsicht], "unklar": [], "rueckfragen": [
            {"frage": "Volk 2: 1 oder 3 Milben?", "eintrag": 1, "feld": "milben", "werte": [1, 3, 3, -5, "x"]},
            {"frage": "Faulbrut?", "eintrag": 2, "feld": "krankheit", "werte": ["faulbrut_verdacht"]},
            {"frage": "Königin wirklich gesehen?", "eintrag": 2, "feld": "koeniginGesehen", "werte": []},
            {"frage": "Zu viel", "eintrag": 1, "feld": "tage", "werte": [3]},
        ]}}]
        status, antwort = self.deuten(text="Volk 9 wiegt 32 Kilo. Volk 2 eine Milbe, also drei Milben. Volk 1 Königin gesehen")
        self.assertEqual(status, 200, antwort)
        # Volk 9 gibt es nicht: der erste Eintrag fällt weg, die Rückfragen zeigen trotzdem auf die richtigen Einträge
        self.assertEqual([e["typ"] for e in antwort["eintraege"]], ["varroa", "durchsicht"])
        self.assertEqual(antwort["rueckfragen"], [
            {"frage": "Volk 2: 1 oder 3 Milben?", "eintrag": 0, "feld": "milben", "werte": [1, 3]},
            {"frage": "Königin wirklich gesehen?", "eintrag": 1, "feld": "koeniginGesehen", "werte": [True, False]},
        ])

    def test_doppelte_eintraege_zusammen_mit_rueckfrage(self):
        # So gemessen: dieselbe Varroa-Diagnose einmal mit 1, einmal mit 3 Milben
        v = lambda m: {"beleg": "Volk 1 und 2 eine Milbe, also drei", "typ": "varroa", "volkIds": ["v1", "v2"], "datum": None,  # noqa: E731
                       "felder": {"methode": "gemuell", "milben": m, "tage": 3}}
        self.llama.antworten = [{"inhalt": {"eintraege": [v(1), {**v(3), "volkIds": ["v2", "v1"]}], "unklar": [], "rueckfragen": [
            {"frage": "Jeweils eine oder drei?", "eintrag": 1, "feld": "milben", "werte": [3]}]}}]
        status, antwort = self.deuten(text="Volk 1 und 2 eine Milbe, also drei")
        self.assertEqual(status, 200, antwort)
        self.assertEqual(len(antwort["eintraege"]), 1)
        self.assertEqual(antwort["eintraege"][0]["felder"]["milben"], 1)
        self.assertEqual(antwort["rueckfragen"], [{"frage": "Jeweils eine oder drei?", "eintrag": 0, "feld": "milben", "werte": [1, 3]}])
        # Ohne Rückfrage des Modells fragt der Server selbst
        self.llama.antworten = [{"inhalt": {"eintraege": [v(1), v(3)], "unklar": [], "rueckfragen": []}}]
        status, antwort = self.deuten(text="Volk 1 und 2 eine Milbe, also drei")
        self.assertEqual([(q["feld"], q["werte"]) for q in antwort["rueckfragen"]], [("milben", [1, 3])])
        self.assertIn("Volk 1, Volk 2", antwort["rueckfragen"][0]["frage"])

    def test_rueckfragen_ohne_gueltigen_bezug_fallen_weg(self):
        self.llama.antworten = [{"inhalt": {"eintraege": [eintrag()], "unklar": [], "rueckfragen": [
            {"frage": "Welcher Eintrag?", "eintrag": 5, "feld": "kg", "werte": [32]},
            {"frage": "", "eintrag": 0, "feld": "kg", "werte": [32]},
            {"frage": "Notiz?", "eintrag": 0, "feld": "notiz", "werte": ["x"]},
            {"frage": "Wie viel wiegt es?", "eintrag": 0, "feld": "kg", "werte": []},
        ]}}]
        status, antwort = self.deuten()
        self.assertEqual(status, 200, antwort)
        # Zahl ohne Vorschlag bleibt: der Imker sagt die Zahl selbst
        self.assertEqual(antwort["rueckfragen"], [{"frage": "Wie viel wiegt es?", "eintrag": 0, "feld": "kg", "werte": []}])

    def test_antwortschema_verlangt_rueckfragen(self):
        self.deuten()
        schema = self.llama.anfragen[-1]["response_format"]["json_schema"]["schema"]
        self.assertIn("rueckfragen", schema["required"])
        self.assertEqual(schema["properties"]["rueckfragen"]["maxItems"], server.KI_RUECKFRAGEN_MAX)
        self.assertIn("rueckfragen", self.llama.anfragen[-1]["messages"][0]["content"])

    # ---------- Gründlich im Hintergrund: Diktate ----------
    def diktat(self, **extra):
        jetzt = int(time.time() * 1000)
        d = {"id": "d1", "erstellt": jetzt, "geaendert": jetzt, "sprachtext": "Volk 1 wiegt 32 Kilo, eine Melbe",
             "datum": "2026-11-06", "volkId": "v2", "status": "offen", **extra}
        voelker = [{"id": "v1", "nummer": "1", "geaendert": jetzt, "status": "aktiv", "standId": "s1"},
                   {"id": "v2", "nummer": 2, "geaendert": jetzt},
                   {"id": "v3", "nummer": "3", "geaendert": jetzt, "status": "aufgeloest"},
                   {"id": "v4", "nummer": "4", "geaendert": jetzt, "geloescht": True}]
        aenderungen = [{"sammlung": "diktate", "datensatz": d}, {"sammlung": "staende", "datensatz": {"id": "s1", "name": "Hausgarten", "geaendert": jetzt}}]
        aenderungen += [{"sammlung": "voelker", "datensatz": v} for v in voelker]
        status, antwort = self.anfrage("/api/sync", {"seit": 0, "aenderungen": aenderungen})
        self.assertEqual(status, 200, antwort)
        return d

    def test_diktat_wird_gruendlich_gedeutet_und_zurueckgeschrieben(self):
        d = self.diktat()
        self.assertEqual(self.anfrage("/api/status")[1]["ki"]["offen"], 1)
        # Antwort mit Denkphase im Text: zählt nur das JSON danach
        json_antwort = json.dumps({"eintraege": [eintrag()], "unklar": [], "rueckfragen": [
            {"frage": "32 oder 23 Kilo?", "eintrag": 0, "feld": "kg", "werte": [32, 23]}]})
        self.llama.antworten = [{"inhalt": "<think>Volk 1, 32 kg … {kein json}</think>\n" + json_antwort}]
        self.assertTrue(self.httpd.nachdeuter.einmal())
        a = self.llama.anfragen[-1]
        self.assertTrue(a["chat_template_kwargs"]["enable_thinking"])
        self.assertNotIn("response_format", a)
        # Hörfehler berichtigt, Kontext-Volk aus dem Diktat; gelöschte und (ungenannte) aufgelöste Völker nicht
        self.assertIn("eine Milbe", a["messages"][1]["content"])
        prompt = a["messages"][0]["content"]
        self.assertIn("Kontext-Volk: v2 = Volk 2", prompt)
        self.assertNotIn("v3 =", prompt)
        self.assertNotIn("v4 =", prompt)
        self.assertIn("2026-11-06", prompt)
        neu = self.httpd.db.hole("diktate", "d1")
        self.assertEqual(neu["status"], "gedeutet")
        self.assertGreater(neu["geaendert"], d["geaendert"])
        self.assertTrue(neu["ki"]["gruendlich"])
        self.assertEqual(neu["ki"]["eintraege"][0]["felder"], {"kg": 32})
        self.assertEqual(neu["ki"]["rueckfragen"][0]["werte"], [32, 23])
        self.assertEqual(neu["sprachtext"], d["sprachtext"])  # der Wortlaut bleibt, wie er gesprochen wurde
        # Der Abgleich bringt das Ergebnis aufs Handy, danach ist nichts mehr offen
        _, sync = self.anfrage("/api/sync", {"seit": 0, "aenderungen": []})
        self.assertEqual([x["datensatz"]["status"] for x in sync["aenderungen"] if x["sammlung"] == "diktate"], ["gedeutet"])
        self.assertFalse(self.httpd.nachdeuter.einmal())
        self.assertEqual(self.anfrage("/api/status")[1]["ki"]["offen"], 0)

    def test_spaetere_aenderung_vom_handy_gewinnt(self):
        # Am Stand offline „Rückgängig“ (Diktat gelöscht), erst nach der Deutung gesendet: die Löschung gilt
        d = self.diktat()
        self.llama.antworten = [{"inhalt": {"eintraege": [eintrag()], "unklar": []}}]
        self.assertTrue(self.httpd.nachdeuter.einmal())
        self.assertEqual(self.httpd.db.hole("diktate", "d1")["geaendert"], d["geaendert"] + 1)
        status, antwort = self.anfrage("/api/sync", {"seit": 0, "aenderungen": [
            {"sammlung": "diktate", "datensatz": {**d, "geloescht": True, "geaendert": d["geaendert"] + 30}}]})
        self.assertEqual((status, antwort["uebernommen"]), (200, 1))
        self.assertTrue(self.httpd.db.hole("diktate", "d1")["geloescht"])

    def test_mehrere_nachrichten_alle_und_in_der_reihenfolge_der_aufnahme(self):
        # Sechs Aufnahmen kurz hintereinander; der Abgleich bringt sie durcheinander. Standard: schnell, ohne Denkphase
        self.starten(IMKER_KI_GRUENDLICH=None)
        jetzt = int(time.time() * 1000)
        self.diktat(status="erledigt")
        diktate = [{"id": f"n{i}", "erstellt": jetzt - 60000 + i * 5000, "geaendert": jetzt + 1000, "sprachtext": f"Volk 1 wiegt {31 + i} Kilo",
                    "datum": "2026-12-25", "status": "offen", "nachrichtId": f"sn-{i}"} for i in range(6)]
        self.anfrage("/api/sync", {"seit": 0, "aenderungen": [{"sammlung": "diktate", "datensatz": diktate[i]} for i in (3, 0, 5, 1, 4, 2)]})
        self.llama.antworten = [{"inhalt": {"eintraege": [], "unklar": [], "rueckfragen": []}}]
        while self.httpd.nachdeuter.einmal():
            pass
        texte = [a["messages"][1]["content"] for a in self.llama.anfragen]
        self.assertEqual(len(texte), 6)
        for i, text in enumerate(texte):
            self.assertIn(f"{31 + i} Kilo", text)
        self.assertFalse(any(a["chat_template_kwargs"]["enable_thinking"] for a in self.llama.anfragen))
        self.assertFalse(self.httpd.db.hole("diktate", "n0")["ki"]["gruendlich"])
        self.assertEqual({self.httpd.db.hole("diktate", f"n{i}")["status"] for i in range(6)}, {"gedeutet"})

    def test_fehlversuche_nach_hinten(self):
        jetzt = int(time.time() * 1000)
        self.diktat()
        self.anfrage("/api/sync", {"seit": 0, "aenderungen": [{"sammlung": "diktate", "datensatz": {
            "id": "d0", "erstellt": jetzt - 1000, "geaendert": jetzt, "sprachtext": "Volk 1 wiegt 30 Kilo", "datum": "2026-11-06",
            "status": "offen", "versuche": 2}}]})
        self.assertEqual([d["id"] for d in self.httpd.nachdeuter.offene()], ["d1", "d0"])

    def test_denkphase_ungueltig_dann_wie_gewohnt(self):
        self.diktat()
        self.llama.antworten = [{"inhalt": "Ich habe nachgedacht, aber kein JSON."}, {"inhalt": {"eintraege": [eintrag()], "unklar": []}}]
        self.assertTrue(self.httpd.nachdeuter.einmal())
        self.assertEqual(len(self.llama.anfragen), 2)
        self.assertIn("response_format", self.llama.anfragen[1])
        neu = self.httpd.db.hole("diktate", "d1")
        self.assertEqual((neu["status"], neu["ki"]["gruendlich"]), ("gedeutet", False))

    def test_diktat_nach_drei_fehlversuchen_fehler(self):
        self.diktat()
        self.llama.antworten = [{"inhalt": "kaputt"}]
        for versuch in (1, 2, 3):
            self.assertTrue(self.httpd.nachdeuter.einmal())
            neu = self.httpd.db.hole("diktate", "d1")
            self.assertEqual(neu["versuche"], versuch)
        self.assertEqual(neu["status"], "fehler")
        self.assertFalse(self.httpd.nachdeuter.einmal())

    def test_diktat_inzwischen_geaendert_ergebnis_verworfen(self):
        d = self.diktat()
        alt = self.httpd.db.hole("diktate", "d1")
        geaendert = {**alt, "status": "erledigt", "geaendert": alt["geaendert"] + 5}
        self.assertFalse(self.httpd.db.ersetzen("diktate", {**alt, "geaendert": alt["geaendert"] + 1}, alt["geaendert"] - 1))
        self.httpd.db.uebernehmen([("diktate", geaendert)])
        self.assertFalse(self.httpd.db.ersetzen("diktate", {**d, "status": "gedeutet", "geaendert": alt["geaendert"] + 9}, alt["geaendert"]))
        self.assertEqual(self.httpd.db.hole("diktate", "d1")["status"], "erledigt")

    def test_spracherkennung_hat_vorrang(self):
        self.diktat()
        self.httpd.nachdeuter.vorrang(30)
        self.assertFalse(self.httpd.nachdeuter.einmal())
        self.assertEqual(self.llama.anfragen, [])
        # Eine laufende Deutung bricht ab, das Diktat bleibt offen
        self.httpd.nachdeuter.pause_bis = 0
        self.llama.antworten = [{"inhalt": {"eintraege": [eintrag()], "unklar": []}, "schlafen": 3}]
        t = threading.Thread(target=lambda: setattr(self, "ergebnis", self.httpd.nachdeuter.einmal()))
        t.start()
        for _ in range(100):
            if self.httpd.nachdeuter.laeuft:
                break
            time.sleep(0.02)
        status, _ = self.anfrage("/api/sprache", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"})
        self.assertEqual(status, 200)
        t.join(10)
        self.assertFalse(self.ergebnis)
        self.assertEqual(self.httpd.db.hole("diktate", "d1")["status"], "offen")
        self.assertGreater(self.httpd.nachdeuter.pause_bis, time.monotonic())

    def test_ohne_hintergrund_nichts_offen(self):
        self.starten(IMKER_KI_HINTERGRUND="0")
        self.diktat()
        self.assertFalse(self.httpd.nachdeuter.einmal())
        ki = self.anfrage("/api/status")[1]["ki"]
        self.assertEqual((ki["hintergrund"], ki["offen"]), (False, 0))

    # ---------- Einrichtung und Zugang ----------
    def test_ohne_schluessel_401(self):
        status, antwort = self.anfrage(daten=anfrage_daten(), token=None)
        self.assertEqual(status, 401)
        self.assertEqual(self.llama.anfragen, [])

    def test_nicht_eingerichtet_503(self):
        self.starten(IMKER_KI_URL=None)
        status, antwort = self.deuten()
        self.assertEqual((status, antwort["fehler"]), (503, "ki-aus"))
        status, antwort = self.anfrage("/api/status")
        self.assertEqual(antwort["ki"], {"verfuegbar": False, "modell": None, "hintergrund": False, "offen": 0})

    def test_nur_dieser_rechner_als_adresse(self):
        port = self.llama.httpd.server_address[1]
        for url in (f"http://192.168.178.20:{port}", f"http://localhost:{port}", f"https://127.0.0.1:{port}",
                    f"http://127.0.0.1:{port}/v1", f"http://nutzer@127.0.0.1:{port}", "http://127.0.0.1",
                    "http://127.0.0.1:0", "http://127.0.0.1:99999", f"http://127.0.0.2:{port}", f"http://[::2]:{port}",
                    f"http://127.0.0.1:{port}?x=1", f"http://127.0.0.1:{port}#x", f"http://example.org:{port}",
                    f" http://0.0.0.0:{port}", f"http://[::ffff:127.0.0.1]:{port}"):
            self.assertFalse(server.Ki(server.Konfig(dict(self.env, IMKER_KI_URL=url))).an, url)
        for url in (f"http://127.0.0.1:{port}", f"http://127.0.0.1:{port}/", f"http://[::1]:{port}"):
            self.assertTrue(server.Ki(server.Konfig(dict(self.env, IMKER_KI_URL=url))).an, url)
        self.starten(IMKER_KI_URL=f"http://192.168.178.20:{port}")
        status, antwort = self.deuten()
        self.assertEqual((status, antwort["fehler"]), (503, "ki-aus"))
        self.assertEqual(self.llama.anfragen, [])

    def test_ohne_schema_bleibt_ki_aus(self):
        (Path(self.env["IMKER_APP_DIR"]) / "ki-schema.json").write_text("{kaputt", encoding="utf-8")
        self.starten()
        self.assertEqual(self.deuten()[1]["fehler"], "ki-aus")

    def test_status_meldet_ki(self):
        status, antwort = self.anfrage("/api/status")
        self.assertEqual(antwort["ki"], {"verfuegbar": True, "modell": "Test-Modell 7B", "hintergrund": True, "offen": 0})
        self.assertNotIn("ki", self.anfrage("/api/status", token=None)[1])
        self.llama.gesund = 503
        self.starten()
        self.assertEqual(self.anfrage("/api/status")[1]["ki"], {"verfuegbar": False, "modell": "Test-Modell 7B", "hintergrund": True, "offen": 0})

    # ---------- Gültige Antwort und Anfrage an das Modell ----------
    def test_gueltige_antwort(self):
        self.llama.antworten = [{"inhalt": {"eintraege": [
            eintrag(),
            {"beleg": "Königin gesehen", "typ": "durchsicht", "volkIds": ["v1"], "datum": "2026-10-26",
             "felder": {"koeniginGesehen": True, "krankheit": ["faulbrut_verdacht"]}},
        ], "unklar": ["Volk 9 wiegt 30 Kilo"]}}]
        status, antwort = self.deuten(kontextVolk="v2")
        self.assertEqual(status, 200, antwort)
        self.assertEqual(antwort["modell"], "Test-Modell 7B")
        self.assertIsInstance(antwort["dauerMs"], int)
        self.assertEqual(antwort["eintraege"], [
            {"volkIds": ["v1"], "typ": "gewicht", "datum": None, "felder": {"kg": 32}, "beleg": "Volk 1 wiegt 32 Kilo"},
            {"volkIds": ["v1"], "typ": "durchsicht", "datum": "2026-10-26",
             "felder": {"koeniginGesehen": True, "krankheit": ["faulbrut_verdacht"]}, "beleg": "Königin gesehen"},
        ])
        self.assertEqual(antwort["unklar"], ["Volk 9 wiegt 30 Kilo"])
        a = self.llama.anfragen[0]
        self.assertEqual((a["temperature"], a["max_tokens"], a["response_format"]["type"]), (0, 1024, "json_schema"))
        # Qwen3/3.5 ohne Denkphase (das Qwen3.5-Template öffnet sonst <think>); andere Modelle ignorieren das
        self.assertEqual((a["chat_template_kwargs"], a["cache_prompt"]), ({"enable_thinking": False}, True))
        system, nutzer = a["messages"]
        self.assertEqual(nutzer, {"role": "user", "content": "Volk 1 wiegt 32 Kilo, Königin gesehen"})
        for teil in ("Dienstag, 2026-10-27", "v1 = Volk 1 „Frieda“ (Hausgarten)", "v2 = Volk 2 (Hausgarten)",
                     "Kontext-Volk: v2 = Volk 2", "faulbrut_verdacht", "Beispiel-Völker", "Volk 1 2 3 und 4"):
            self.assertIn(teil, system["content"])
        # Nicht aktive Völker nur, wenn der Text sie nennt
        self.assertNotIn("v3 =", system["content"])
        self.deuten(text="Volk 3 Alte aufgelöst")
        self.assertIn("v3 = Volk 3 „Alte“ (Obstwiese, nicht aktiv)", self.llama.anfragen[-1]["messages"][0]["content"])

    def test_vorrechnen_ohne_denkphase(self):
        ki = server.Ki(server.Konfig(self.env))
        self.llama.anfragen.clear()
        ki.aufwaermen(warten=5)
        a = self.llama.anfragen[-1]
        self.assertEqual((a["max_tokens"], a["cache_prompt"], a["chat_template_kwargs"]), (1, True, {"enable_thinking": False}))
        self.assertEqual(a["messages"][0]["content"], ki.prompt)

    def test_antwortschema_fuer_die_grammatik(self):
        s = server.ki_antwortschema(SCHEMA)
        varianten = s["properties"]["eintraege"]["items"]["anyOf"]
        self.assertEqual([v["properties"]["typ"]["const"] for v in varianten], list(SCHEMA["typen"]))
        behandlung = next(v for v in varianten if v["properties"]["typ"]["const"] == "behandlung")
        # Felder in beliebiger Reihenfolge (feste properties erzwingen eine Reihenfolge)
        self.assertEqual(behandlung["properties"]["felder"], {"type": "object", "additionalProperties": server.KI_FELDWERT})

    def test_felder_frei_aber_streng_geprueft(self):
        e = {"beleg": "Volk 1 mit Oxalsäure geträufelt", "typ": "behandlung", "volkIds": ["v1"], "datum": None,
             "felder": {"wirkstoff": "Oxalsäure", "anwendung": "träufeln", "beleg": "RE-123", "erfunden": 1}}
        g = {"beleg": "Volk 2 Gemülldiagnose 7 Milben 3 Tage", "typ": "varroa", "volkIds": ["v2"], "datum": None,
             "felder": {"milben": 7, "tage": 3, "methode": "Gemülldiagnose"}}
        f = {"beleg": "Volk 1 gefüttert", "typ": "fuetterung", "volkIds": ["v1"], "datum": None, "felder": {}}
        self.llama.antworten = [{"inhalt": {"eintraege": [e, g, f], "unklar": [], "rueckfragen": []}}]
        status, antwort = self.deuten(text="Volk 1 mit Oxalsäure geträufelt. Volk 2 Gemülldiagnose 7 Milben 3 Tage. Volk 1 gefüttert")
        self.assertEqual(status, 200, antwort)
        # Rechnungs-Nr. füllt die KI nie (ki: false), Unbekanntes fällt weg, Schreibweisen werden zugeordnet
        self.assertEqual(antwort["eintraege"][0]["felder"], {"wirkstoff": "Oxalsäure", "anwendung": "Träufeln"})
        self.assertEqual(antwort["eintraege"][1]["felder"]["methode"], "gemuell")
        # „gefüttert“ ohne Menge: Eintrag bleibt, der Server fragt nach der Menge
        self.assertEqual((antwort["eintraege"][2]["typ"], antwort["eintraege"][2]["felder"]), ("fuetterung", {}))
        self.assertEqual([(q["eintrag"], q["feld"], q["werte"]) for q in antwort["rueckfragen"]], [(2, "menge", [])])

    def test_auswahlwerte_als_feld_und_wochentag(self):
        # Ohne Grammatik (gründlich): „mittelwaende“: true statt massnahmen: [...]; „Montag“ einen Tag verzählt
        m = {"beleg": "Volk 1 Drohnenrahmen geschnitten und Mittelwände gegeben", "typ": "durchsicht", "volkIds": ["v1"],
             "datum": None, "felder": {"drohnenrahmen_geschnitten": True, "mittelwaende": True, "quatsch": True}}
        w = {"beleg": "Montag bei Volk 2 Varroa, 20 Milben in 4 Tagen", "typ": "varroa", "volkIds": ["v2"],
             "datum": "2026-10-25", "felder": {"milben": 20, "tage": 4, "gemuell": True}}
        n = {"beleg": "Volk 2 nächsten Montag wiegen", "typ": "gewicht", "volkIds": ["v2"], "datum": "2026-10-27", "felder": {"kg": 30}}
        self.llama.antworten = [{"inhalt": {"eintraege": [m, w, n], "unklar": [], "rueckfragen": []}}]
        status, antwort = self.deuten(text="Volk 1 Drohnenrahmen geschnitten und Mittelwände gegeben. Montag bei Volk 2 Varroa, "
                                           "20 Milben in 4 Tagen. Volk 2 nächsten Montag wiegen")
        self.assertEqual(status, 200, antwort)
        e = antwort["eintraege"]
        self.assertEqual(e[0]["felder"], {"massnahmen": ["drohnenrahmen_geschnitten", "mittelwaende"]})
        self.assertEqual((e[1]["datum"], e[1]["felder"]["methode"]), ("2026-10-26", "gemuell"))  # heute Di 27.10.
        self.assertEqual(e[2]["datum"], "2026-10-27")  # „nächsten“: nicht angefasst

    # ---------- Ungültige Modellantworten ----------
    def test_ungueltiges_json_dann_gueltig(self):
        self.llama.antworten = [{"inhalt": "{kein json " + GEHEIM}, {"inhalt": {"eintraege": [eintrag()], "unklar": []}}]
        status, antwort = self.deuten()
        self.assertEqual(status, 200, antwort)
        self.assertEqual(len(antwort["eintraege"]), 1)
        self.assertEqual(len(self.llama.anfragen), 2)
        # Rollen abwechselnd (Gemma, Mistral …): ein System-, ein Benutzer-Eintrag, der Hinweis hängt am Text
        self.assertEqual([m["role"] for m in self.llama.anfragen[1]["messages"]], ["system", "user"])
        self.assertTrue(self.llama.anfragen[1]["messages"][1]["content"].startswith(anfrage_daten()["text"]))
        self.assertIn(server.KI_NOCHMAL, self.llama.anfragen[1]["messages"][1]["content"])
        self.assertEqual(self.llama.anfragen[1]["max_tokens"], 1536)

    def test_zweimal_ungueltig_502_ohne_rohausgabe(self):
        for inhalt in ("[" + GEHEIM, json.dumps({"eintraege": GEHEIM}), '{"eintraege": [], "x": NaN}', 42):
            with self.subTest(inhalt=inhalt):
                self.llama.anfragen.clear()
                self.llama.antworten = [{"inhalt": inhalt}]
                status, antwort = self.deuten()
                self.assertEqual((status, antwort["fehler"]), (502, "ki-ungueltig"))
                self.assertNotIn(GEHEIM, json.dumps(antwort))
                self.assertEqual(len(self.llama.anfragen), 2)

    def test_fehler_des_modells(self):
        self.llama.antworten = [{"status": 500}]
        status, antwort = self.deuten()
        self.assertEqual((status, antwort["fehler"]), (502, "ki-fehler"))
        self.assertNotIn(GEHEIM, json.dumps(antwort))
        self.llama.antworten = [{"status": 503}]
        self.assertEqual(self.deuten()[1]["fehler"], "ki-nicht-erreichbar")
        self.llama.stoppen()
        status, antwort = self.deuten()
        self.assertEqual((status, antwort["fehler"]), (503, "ki-nicht-erreichbar"))
        self.llama = LlamaAttrappe()  # für tearDown

    def test_unbekannte_und_falsche_felder(self):
        self.llama.antworten = [{"inhalt": {"eintraege": [
            dict(eintrag(felder={"kg": 32, "farbe": "rot", "__proto__": 1}), geheim=GEHEIM),
            {"beleg": "Oxalsäure geträufelt", "typ": "behandlung", "volkIds": ["v2"], "datum": None,
             "felder": {"art": "arzneimittel", "wirkstoff": "Oxalsäure", "anwendung": "Spritzen", "beleg": "R-1",
                        "wartezeit": 3, "charge": "C" * 80, "menge": True}},
            {"beleg": "acht Waben", "typ": "durchsicht", "volkIds": ["v1"], "datum": "2026-10-26",
             "felder": {"besetzteWaben": 8.0, "brutwaben": 4.5, "sanftmut": 9, "massnahmen": ["erweitert", "zaubern", "erweitert"],
                        "weiselrichtig": "ja", "futter": None}},
            {"beleg": "Volk 1 wiegt 300 Kilo", "typ": "gewicht", "volkIds": ["v1"], "datum": None, "felder": {"kg": 300}},
            {"beleg": "Honig", "typ": "zauberei", "volkIds": ["v1"], "datum": None, "felder": {"x": 1}},
            {"beleg": "morgen füttern", "typ": "aufgabe", "volkIds": [], "datum": "2026-10-27",
             "felder": {"titel": "Füttern", "faellig": "2026-10-28"}},
            "kein Objekt",
        ], "unklar": [], "zusatz": GEHEIM}}]
        status, antwort = self.deuten()
        self.assertEqual(status, 200, antwort)
        self.assertNotIn(GEHEIM, json.dumps(antwort))
        e = antwort["eintraege"]
        self.assertEqual(e[0], {"volkIds": ["v1"], "typ": "gewicht", "datum": None, "felder": {"kg": 32}, "beleg": "Volk 1 wiegt 32 Kilo"})
        # Die Charge kommt im Diktat nicht vor: weg (die App fragt wie üblich nach)
        self.assertEqual(e[1]["felder"], {"art": "arzneimittel", "wirkstoff": "Oxalsäure"})
        self.assertEqual(e[2]["felder"], {"besetzteWaben": 8, "massnahmen": ["erweitert"]})
        self.assertEqual(e[2]["datum"], "2026-10-26")
        self.assertEqual(e[3], {"volkIds": [], "typ": "aufgabe", "datum": None, "felder": {"titel": "Füttern", "faellig": "2026-10-28"},
                                "beleg": "morgen füttern"})
        self.assertEqual(len(e), 4)
        # Verworfene Werte: der Beleg erscheint unter unklar, damit nichts still verloren geht
        self.assertEqual(antwort["unklar"], ["Oxalsäure geträufelt", "acht Waben", "Volk 1 wiegt 300 Kilo", "Honig"])

    def test_ungueltiges_datum_nach_unklar(self):
        self.llama.antworten = [{"inhalt": {"eintraege": [
            eintrag(beleg="Volk 1 wiegt 31 Kilo", datum="2030-01-01"), eintrag(beleg="Volk 1 wiegt 30 Kilo", datum="2025-02-29"),
            eintrag(beleg="Volk 1 wiegt 33 Kilo", datum="2026-10-26"), eintrag(beleg="Volk 1 wiegt 34 Kilo", datum="2025-09-21")],
            "unklar": []}}]
        status, antwort = self.deuten()
        self.assertEqual(status, 200)
        self.assertEqual([x["datum"] for x in antwort["eintraege"]], ["2026-10-26"])
        self.assertEqual(antwort["unklar"], ["Volk 1 wiegt 31 Kilo", "Volk 1 wiegt 30 Kilo", "Volk 1 wiegt 34 Kilo"])

    def test_behandlung_biotechnisch_und_praeparat_nur_aus_dem_diktat(self):
        def felder(f, text):
            self.llama.antworten = [{"inhalt": {"eintraege": [
                {"beleg": "Volk 1", "typ": "behandlung", "volkIds": ["v1"], "datum": None, "felder": f}], "unklar": []}}]
            status, antwort = self.deuten(text=text)
            self.assertEqual(status, 200)
            return antwort["eintraege"][0]["felder"]

        t = "Volk 1 mit Oxalsäure geträufelt 30 ml"
        self.assertEqual(felder({"art": "biotechnisch", "wirkstoff": "Oxalsäure", "anwendung": "Träufeln", "menge": 30, "einheit": "ml"}, t)["art"],
                         "arzneimittel")
        self.assertEqual(felder({"art": "biotechnisch", "menge": 30}, t)["art"], "arzneimittel")
        self.assertEqual(felder({"art": "biotechnisch", "verfahren": "drohnenbrut"}, "Volk 1 Drohnenbrut geschnitten"),
                         {"art": "biotechnisch", "verfahren": "drohnenbrut"})
        # Erfundenes Präparat und erfundene Charge fallen weg, genannte bleiben
        self.assertEqual(felder({"mittel": "Apivar", "charge": "4711", "wirkstoff": "Oxalsäure"}, t), {"wirkstoff": "Oxalsäure"})
        self.assertEqual(felder({"mittel": "Oxuvar 5,7 %", "charge": "AB12"}, "Volk 1 Oxuvar geträufelt, Charge AB12"),
                         {"mittel": "Oxuvar 5,7 %", "charge": "AB12"})
        # Bleibt nichts übrig, geht der Beleg nach unklar
        self.llama.antworten = [{"inhalt": {"eintraege": [{"beleg": "Volk 1 Oxybee", "typ": "behandlung", "volkIds": ["v1"], "datum": None,
                                                            "felder": {"mittel": "Oxuvar 5,7 %", "charge": "AB12"}}], "unklar": []}}]
        status, antwort = self.deuten(text="Volk 1 Oxybee geträufelt, Charge AB123")
        self.assertEqual((antwort["eintraege"], antwort["unklar"]), ([], ["Volk 1 Oxybee"]))

    def test_unbekannte_voelker_nach_unklar(self):
        self.llama.antworten = [{"inhalt": {"eintraege": [
            eintrag(beleg="Volk 9 wiegt 30 Kilo", volkIds=["v1", "v9"]),
            eintrag(beleg="wiegt 31 Kilo", volkIds=[]),
            eintrag(beleg="Beispielvolk", volkIds=["a"]),
            eintrag(beleg="falsche Liste", volkIds="v1"),
            eintrag(beleg="Volk 1 und 2 wiegen 30 Kilo", volkIds=["v1", "v2", "v1"], felder={"kg": 30}),
            # Volknummer im Beleg passt zu keinem der volkIds: nicht still einem anderen Volk zuordnen
            eintrag(beleg="Volk 7 wiegt 25 Kilo", volkIds=["v2"]),
            eintrag(beleg="Volk 2 nee Volk Nr. 1 wiegt 33 Kilo", volkIds=["v1"]),
            eintrag(beleg="Das Volk wiegt 31 Kilo", volkIds=["v2"]),
        ], "unklar": ["Volk 9 wiegt 30 Kilo"]}}]
        status, antwort = self.deuten()
        self.assertEqual(status, 200, antwort)
        self.assertEqual([(x["volkIds"], x["beleg"]) for x in antwort["eintraege"]], [
            (["v1", "v2"], "Volk 1 und 2 wiegen 30 Kilo"), (["v1"], "Volk 2 nee Volk Nr. 1 wiegt 33 Kilo"), (["v2"], "Das Volk wiegt 31 Kilo")])
        self.assertEqual(antwort["unklar"], ["Volk 9 wiegt 30 Kilo", "wiegt 31 Kilo", "Beispielvolk", "falsche Liste", "Volk 7 wiegt 25 Kilo"])

    def test_alle_ausser_volk(self):
        # „außer Volk 3“ nennt Volk 3 nicht als Ziel: der Eintrag für die übrigen Völker gilt,
        # ein Eintrag, der ein ausgenommenes Volk doch enthält, kommt nach unklar
        self.llama.antworten = [{"inhalt": {"eintraege": [
            eintrag(beleg="Alle Völker außer Volk 3 mit 5 Liter Zuckerwasser gefüttert", typ="fuetterung",
                    volkIds=["v1", "v2"], felder={"menge": 6.5}),
            eintrag(beleg="alle bis auf Volk 1 und 3 gefüttert", typ="fuetterung", volkIds=["v2"], felder={"menge": 2}),
            eintrag(beleg="alle ausser Volk 2 gefüttert", typ="fuetterung", volkIds=["v1", "v2"], felder={"menge": 3}),
            eintrag(beleg="Volk 3 wiegt 30 Kilo", volkIds=["v3"], felder={"kg": 30}),
        ], "unklar": []}}]
        status, antwort = self.deuten(text="Alle Völker außer Volk 3 mit 5 Liter Zuckerwasser gefüttert. Volk 3 wiegt 30 Kilo")
        self.assertEqual(status, 200, antwort)
        self.assertEqual([(x["typ"], x["volkIds"]) for x in antwort["eintraege"]],
                         [("fuetterung", ["v1", "v2"]), ("fuetterung", ["v2"]), ("gewicht", ["v3"])])
        self.assertEqual(antwort["unklar"], ["alle ausser Volk 2 gefüttert"])

    def test_riesige_texte_und_listen(self):
        lang = "Wabe " * 400 + "\x00‮\ud800"
        self.llama.antworten = [{"inhalt": {
            "eintraege": [eintrag(beleg=lang, typ="notiz", felder={"text": lang})] * 80,
            "unklar": [f"{i} {lang}" for i in range(200)],
        }}]
        status, antwort = self.deuten()
        self.assertEqual(status, 200)
        self.assertEqual(len(antwort["eintraege"]), 50)
        self.assertEqual(len(antwort["unklar"]), 50)
        for t in [antwort["eintraege"][0]["beleg"], antwort["eintraege"][0]["felder"]["text"], *antwort["unklar"]]:
            self.assertLessEqual(len(t), 500)
            self.assertNotIn("\x00", t)
        # Antworten über 1 MiB liest der Server nicht
        self.llama.antworten = [{"inhalt": {"eintraege": [], "unklar": ["x" * (1024 * 1024)]}}]
        self.assertEqual(self.deuten()[1]["fehler"], "ki-ungueltig")

    # ---------- Zeit und Auslastung ----------
    def test_zeitueberschreitung_504(self):
        self.starten(IMKER_KI_TIMEOUT="1")
        self.llama.antworten = [{"inhalt": {"eintraege": [], "unklar": []}, "schlafen": 2.5}]
        start = time.monotonic()
        status, antwort = self.deuten()
        self.assertEqual((status, antwort["fehler"]), (504, "ki-zeit"))
        self.assertLess(time.monotonic() - start, 2.4)
        self.assertEqual(len(self.llama.anfragen), 1)

    def test_nur_eine_deutung_gleichzeitig_sprache_bleibt_frei(self):
        self.llama.antworten = [{"inhalt": {"eintraege": [eintrag()], "unklar": []}, "schlafen": 1.5}]
        ergebnis = {}
        t = threading.Thread(target=lambda: ergebnis.update(erste=self.deuten()))
        t.start()
        for _ in range(100):
            if self.llama.anfragen:
                break
            time.sleep(0.02)
        status, antwort = self.deuten()
        self.assertEqual((status, antwort["fehler"]), (503, "ki-beschaeftigt"))
        # Die Spracherkennung hat ihren eigenen Platz
        req = urllib.request.Request(self.basis + "/api/sprache", data=b"RIFF....",
                                     headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "audio/wav"})
        with urllib.request.urlopen(req, timeout=10) as r:
            self.assertEqual(json.loads(r.read())["text"], "Volk 3 Königin gesehen")
        t.join(10)
        self.assertEqual(ergebnis["erste"][0], 200)
        self.assertEqual(self.deuten()[0], 200)

    def test_abbruch_der_app_gibt_den_platz_frei(self):
        self.llama.antworten = [{"inhalt": {"eintraege": [eintrag()], "unklar": []}, "schlafen": 6},
                                {"inhalt": {"eintraege": [eintrag()], "unklar": []}}]
        body = json.dumps(anfrage_daten()).encode()
        s = socket.create_connection(("127.0.0.1", self.httpd.server_address[1]))
        s.sendall(b"POST /api/deuten HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer " + TOKEN.encode()
                  + b"\r\nContent-Type: application/json\r\nContent-Length: " + str(len(body)).encode() + b"\r\n\r\n" + body)
        for _ in range(200):
            if self.llama.anfragen:
                break
            time.sleep(0.02)
        self.assertEqual(self.deuten()[1]["fehler"], "ki-beschaeftigt")
        s.close()  # die App bricht ab (Speichern mit den Regeln)
        start = time.monotonic()
        while not self.httpd.ki.slot.acquire(blocking=False):
            self.assertLess(time.monotonic() - start, 2, "KI-Platz bleibt nach dem Abbruch belegt")
            time.sleep(0.05)
        self.httpd.ki.slot.release()
        status, antwort = self.deuten()
        self.assertEqual(status, 200, antwort)
        self.assertLess(time.monotonic() - start, 3)

    def test_zeitlimit_hoechstens_95_s(self):
        self.assertEqual(server.Konfig(dict(self.env, IMKER_KI_TIMEOUT="600")).ki_timeout, 95)
        self.assertEqual(server.Konfig(dict(self.env, IMKER_KI_TIMEOUT="30")).ki_timeout, 30)

    def test_kontext_zu_klein_413_ohne_llama(self):
        self.starten(IMKER_KI_KONTEXT="2048")
        status, antwort = self.deuten()
        self.assertEqual((status, antwort["fehler"]), (413, "ki-zu-lang"))
        self.assertEqual(self.llama.anfragen, [])
        # Der Platz ist wieder frei
        self.starten(IMKER_KI_KONTEXT=None)
        self.assertEqual(self.deuten()[0], 200)

    def test_api_schluessel_fuer_llama(self):
        datei = Path(self.tmp.name) / "ki-schluessel"
        datei.write_text("ki-geheim-1234\n", encoding="utf-8")
        self.starten(IMKER_KI_SCHLUESSEL_FILE=str(datei))
        self.assertEqual(self.deuten()[0], 200)
        self.assertEqual(self.llama.koepfe[-1]["Authorization"], "Bearer ki-geheim-1234")
        # Nicht lesbar: KI bleibt aus
        self.starten(IMKER_KI_SCHLUESSEL_FILE=str(datei) + ".fehlt")
        self.assertEqual(self.deuten()[1]["fehler"], "ki-aus")

    # ---------- Ungültige Anfragen ----------
    def test_ungueltige_anfragen(self):
        viele = [{"id": f"v{i}", "nummer": str(i), "aktiv": True} for i in range(501)]
        faelle = [
            (400, {"text": ""}), (400, {"text": "   "}), (400, {"text": 5}), (413, {"text": "x" * 4001}),
            (400, {"heute": "2026-13-01"}), (400, {"heute": "27.10.2026"}), (400, {"heute": None}),
            (400, {"voelker": {"id": "v1"}}), (413, {"voelker": viele}), (413, {"staende": [{"id": "s", "name": "S"}] * 101}),
            (400, {"kontextVolk": "v9"}), (400, {"voelker": [{"id": "v 1", "nummer": "1"}]}),
            (400, {"voelker": [{"id": "v1"}, {"id": "v1"}]}), (400, {"voelker": [{"id": "v1", "aktiv": "ja"}]}),
            (400, {"voelker": [{"id": "v1", "name": ["x"]}]}), (400, {"staende": [{"id": "s1"}]}),
        ]
        for erwartet, aenderung in faelle:
            with self.subTest(aenderung=str(aenderung)[:80]):
                status, antwort = self.deuten(**aenderung)
                self.assertEqual(status, erwartet, antwort)
        self.assertEqual(self.anfrage(roh=b"{kaputt")[0], 400)
        self.assertEqual(self.anfrage(roh=b"[1, 2]")[0], 400)
        self.assertEqual(self.anfrage(roh=b'{"text": NaN}')[0], 400)
        self.assertEqual(self.anfrage(roh=b"{" + b" " * (300 * 1024) + b"}")[0], 413)
        self.assertEqual(self.llama.anfragen, [])
        # Grenzwerte sind erlaubt
        grenze = [{"id": f"v{i}", "nummer": str(i), "aktiv": i < 10} for i in range(500)]
        self.assertEqual(self.deuten(text="x" * 4000, voelker=grenze, kontextVolk="v3")[0], 200)


class PromptTest(unittest.TestCase):
    def anfrage(self, **extra):
        return server.ki_anfrage_pruefen(anfrage_daten(**extra))

    def test_viele_voelker_nur_die_genannten(self):
        voelker = [{"id": f"v{i}", "nummer": str(i), "name": None, "aktiv": True, "stand": None} for i in range(150)]
        prompt = server.ki_systemprompt("FEST", self.anfrage(text="Volk 17 und Volk 140 Königin gesehen", voelker=voelker))
        self.assertTrue(prompt.startswith("FEST\n"))
        self.assertIn("v17 = Volk 17", prompt)
        self.assertIn("v140 = Volk 140", prompt)
        self.assertNotIn("v18 =", prompt)
        self.assertIn("gekürzt", prompt)

    def test_kontextbudget_kuerzt_die_voelkerliste(self):
        voelker = [{"id": f"v{i}", "nummer": str(i), "name": None, "aktiv": True, "stand": None} for i in range(90)]
        a = self.anfrage(text="Volk 17 Königin gesehen", voelker=voelker)
        voll = server.ki_systemprompt("FEST", a)
        nur_genannte = server._ki_systemprompt("FEST", a, server._ki_voelker_auswahl(a, nur_genannte=True))
        kurz = server.ki_systemprompt("FEST", a, server.ki_tokens(nur_genannte))
        self.assertEqual(kurz, nur_genannte)
        self.assertIn("v18 =", voll)
        self.assertNotIn("v18 =", kurz)
        self.assertIn("v17 = Volk 17", kurz)
        self.assertIn("gekürzt", kurz)
        with self.assertRaises(server.Fehler) as f:
            server.ki_systemprompt("FEST", a, 1)
        self.assertEqual((f.exception.status, f.exception.code), (413, "ki-zu-lang"))
        # Teilweise: die genannten und so viele weitere, wie passen
        mitte = server.ki_systemprompt("FEST", a, server.ki_tokens(kurz) + 40)
        self.assertIn("v17 = Volk 17", mitte)
        self.assertIn("v0 =", mitte)
        self.assertLessEqual(server.ki_tokens(mitte), server.ki_tokens(kurz) + 40)
        # Echter fester Teil, 8192 Token, ids wie in der App (UUID): kurzer Text mit 50 Völkern passt ganz,
        # bei 4000 Zeichen Text wird gekürzt; das Volk aus dem Text bleibt
        fest = server.ki_systemprompt_fest(SCHEMA)
        uuid = [{"id": f"{i:08x}-e29b-41d4-a716-446655440000", "nummer": str(i), "name": f"Name {i}", "aktiv": True, "stand": "s1"}
                for i in range(50)]
        budget = lambda text: server.KI_KONTEXT - server.ki_tokens(text) - server.KI_MAX_TOKENS * 3 // 2 - server.KI_TOKEN_RESERVE
        b = self.anfrage(text="Volk 17 Königin gesehen", voelker=uuid)
        self.assertEqual(server.ki_systemprompt(fest, b, budget(b["text"])).count("-e29b-"), 50)
        lang = self.anfrage(text="Volk 17 Königin gesehen. " + "Notiz " * 660, voelker=uuid)
        p = server.ki_systemprompt(fest, lang, budget(lang["text"]))
        self.assertLess(p.count("-e29b-"), 50)
        self.assertIn("00000011-e29b", p)
        self.assertLessEqual(server.ki_tokens(p), budget(lang["text"]))

    def test_fester_teil_aus_dem_schema(self):
        fest = server.ki_systemprompt_fest(SCHEMA)
        for typ, d in SCHEMA["typen"].items():
            self.assertIn(f"{typ} – {d['titel']}", fest)
        self.assertIn("weiselzellen (eins von: keine | naepfchen (Spielnäpfchen)", fest)
        self.assertIn("kg (Zahl 1–150 kg)", fest)
        self.assertNotIn("Rechnungs-Nr.", fest)
        for b in SCHEMA["beispiele"]["liste"]:
            self.assertIn(b["text"], fest)


if __name__ == "__main__":
    unittest.main()


class InstallTest(unittest.TestCase):
    """ki-installieren.sh, install.sh und imker-ki.service (Review N4–N6)."""

    PI = REPO / "pi-server"

    def test_skripte_syntax(self):
        for name in ("ki-installieren.sh", "install.sh"):
            subprocess.run(["bash", "-n", str(self.PI / name)], check=True)

    def test_llama_mit_api_schluessel(self):
        dienst = (self.PI / "systemd" / "imker-ki.service").read_text(encoding="utf-8")
        self.assertIn("--api-key-file /etc/imker-ki/api-key", dienst)
        skript = (self.PI / "ki-installieren.sh").read_text(encoding="utf-8")
        self.assertIn('install -d -m 750 -o root -g imker-ki "${SCHLUESSELDIR}"', skript)
        self.assertIn('chmod 640 "${KISCHLUESSEL}"', skript)
        self.assertIn("LoadCredential=imker-ki-schluessel:${KISCHLUESSEL}", skript)
        self.assertIn("IMKER_KI_SCHLUESSEL_FILE=%d/imker-ki-schluessel", skript)
        self.assertIn('rm -f "${DROPIN}"', skript)  # beim Abschalten

    def test_bau_als_eigener_benutzer_mit_pruefsumme_und_platz(self):
        skript = (self.PI / "ki-installieren.sh").read_text(encoding="utf-8")
        self.assertIn("BAUER=imker-bau", skript)
        self.assertNotIn("nobody", skript)
        self.assertIn('chown -R root:root "${ARBEIT}/bau"', skript)
        self.assertIn('echo "${PROGRAMM_SHA}  ${ZIEL}/bin/llama-server.neu" | sha256sum -c', skript)
        self.assertIn("for ORT in /var/tmp /opt; do", skript)
        self.assertNotIn("FREI_GB < 12", skript)

    def test_ki_port_wird_vorher_geprueft(self):
        skript = (self.PI / "ki-installieren.sh").read_text(encoding="utf-8")
        funktionen = re.search(r"^port_frei\(\).*?^ki_port_waehlen\(\).*?^}$", skript, re.S | re.M)[0]
        with tempfile.TemporaryDirectory() as tmp:
            ss = Path(tmp) / "ss"
            ss.write_text('#!/bin/sh\nset -f\nfor a in $BELEGT; do echo "LISTEN 0 4096 $a 0.0.0.0:* users:((\\"otbr-agent\\",pid=1,fd=7))"; done\n')
            ss.chmod(0o755)

            def waehle(belegt, wunsch="", bisher="", eigen="0"):
                r = subprocess.run(["bash", "-c", f'set -euo pipefail\n{funktionen}\nki_port_waehlen "$@"', "-", wunsch, bisher, eigen, "8080"],
                                   capture_output=True, text=True, env={"PATH": f"{tmp}:/usr/bin:/bin", "BELEGT": belegt})
                return r.stdout.strip() if r.returncode == 0 else "FEHLER " + r.stderr

            self.assertEqual(waehle("127.0.0.1:631 0.0.0.0:18081"), "8081")
            self.assertEqual(waehle("*:8081 [::]:8081"), "8082")  # otbr-agent des Thread-Border-Routers
            self.assertEqual(waehle("*:8081 127.0.0.1:8091", bisher="8091", eigen="1"), "8091")  # hält imker-ki selbst
            self.assertIn("8091 ist schon belegt (von otbr-agent)", waehle("127.0.0.1:8091", bisher="8091"))
            self.assertIn("KI_PORT=8082", waehle("*:8081", wunsch="8081", bisher="8091", eigen="1"))
            self.assertEqual(waehle("*:8081", wunsch="8092", bisher="8091", eigen="1"), "8092")
            for falsch in ("8080", "80;id", "70000"):
                self.assertTrue(waehle("", wunsch=falsch).startswith("FEHLER"), falsch)

    def test_modellwahl_behaelt_das_eingestellte_und_loescht_nur_auf_wunsch(self):
        skript = (self.PI / "ki-installieren.sh").read_text(encoding="utf-8")
        teile = [re.search(r"^MODELLE=.*?^}$", skript, re.S | re.M)[0],
                 re.search(r"^ki_env\(\).*?^modell_aus_ki_env\(\).*?^}$", skript, re.S | re.M)[0],
                 skript[skript.index("# Ohne Angabe bleibt"):skript.index('if [[ "${MODELL}" == aus ]]')]]
        self.assertEqual(skript.count('rm -f -- "${ALT}"'), 1)  # nur in "aufraeumen", nicht nach einem Wechsel
        staende = re.findall(r"MODELL_STAND=(\S+)\n.*?\n\s+\"\S+\.gguf (\S+)\"", skript, re.S)
        self.assertEqual(len(staende), 3)
        for stand, sha in staende:
            self.assertRegex(stand, r"^[0-9a-f]{40}$")
            self.assertRegex(sha, r"^[0-9a-f]{64}$")
        self.assertIn("MODELL_STAND=3885219b6810", skript)
        dateien = ("Qwen3.5-9B-Q4_K_M.gguf", "Qwen3.5-4B-Q4_K_M.gguf", "qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf",
                   "qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf", ".Qwen3.5-4B-Q4_K_M.gguf.neu")
        with tempfile.TemporaryDirectory() as tmp:
            modelle = Path(tmp) / "models"
            kienv = Path(tmp) / "ki.env"

            def lauf(*args, eingestellt=None):
                modelle.mkdir(exist_ok=True)
                for name in dateien:
                    (modelle / name).write_text("x")
                kienv.unlink(missing_ok=True)
                if eingestellt:
                    kienv.write_text(f"KI_MODELL={modelle / eingestellt}\nKI_PORT=8091\n")
                code = "set -euo pipefail\n" + "\n".join(teile) + '\necho "MODELL=${MODELL}"'
                r = subprocess.run(["bash", "-c", f'ZIEL="{tmp}"\nKIENV="{kienv}"\n{code}', "-", *args], capture_output=True, text=True)
                return (r.stdout.strip().splitlines() or [""])[-1] if r.returncode == 0 else "FEHLER " + r.stderr

            self.assertEqual(lauf(), "MODELL=9b")  # erste Einrichtung
            self.assertEqual(lauf(eingestellt=dateien[0]), "MODELL=9b")
            self.assertEqual(lauf(eingestellt=dateien[2]), "MODELL=7b")
            self.assertEqual(lauf("4b", eingestellt=dateien[0]), "MODELL=4b")
            self.assertIn("kennt dieses Skript nicht", lauf(eingestellt="gemma-4-E4B-it-Q4_K_M.gguf"))
            self.assertIn("Unbekanntes Modell", lauf("13b"))
            self.assertIn("nichts gelöscht", lauf("aufraeumen"))
            self.assertEqual(len(list(modelle.iterdir())), len(dateien))
            lauf("aufraeumen", eingestellt=dateien[0])
            self.assertEqual(sorted(x.name for x in modelle.iterdir()), [dateien[0]])
            lauf("aufraeumen", eingestellt=dateien[2])
            self.assertEqual(sorted(x.name for x in modelle.iterdir()), sorted(dateien[2:4]))

    def test_raspberry_pi_bekommt_4b_vorgeschlagen(self):
        skript = (self.PI / "install.sh").read_text(encoding="utf-8")
        block = skript[skript.index('if [[ "$(uname -m)" == aarch64 ]]; then'):]
        self.assertLess(block.index("KI=4b"), block.index("else"))
