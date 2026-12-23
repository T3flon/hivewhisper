"""Tests für pi-server/server.py – Aufruf: python3 -m unittest discover -s tests -p 'test_*.py'"""

import json
import os
import shutil
import signal
import socket
import sqlite3
import stat
import subprocess
import sys
import tempfile
import textwrap
import threading
import time
import unittest
from contextlib import closing
from unittest import mock
import urllib.error
import urllib.request
from pathlib import Path

SERVER_PY = Path(__file__).resolve().parent.parent / "pi-server" / "server.py"
sys.path.insert(0, str(SERVER_PY.parent))
import server  # noqa: E402

TOKEN = "test-schluessel-1234567890-abcdefghij"
# Tests fragen nie das echte Tailscale dieses Rechners
server.tailscale_besitzer = lambda timeout=4.0: None
TS_KONTO = {"Tailscale-User-Login": "besitzer@example.com"}


def lebt(pid: int) -> bool:
    try:
        zustand = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0]
    except (FileNotFoundError, ProcessLookupError):
        return False
    return zustand not in ("Z", "X")


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        tmp = Path(self.tmp.name)
        app = tmp / "app"
        app.mkdir()
        (app / "index.html").write_text("<!doctype html><title>Test</title>", encoding="utf-8")
        (app / "sw.js").write_text("// sw", encoding="utf-8")
        (app / "js").mkdir()
        (app / "js" / "app.js").write_text("// app", encoding="utf-8")
        (app / "css").mkdir()
        (app / "css" / "app.css").write_text("body{}", encoding="utf-8")
        (app / "fonts").mkdir()
        (app / "fonts" / "geist-latin.woff2").write_bytes(b"wOF2")
        (tmp / "geheim.txt").write_text("geheim", encoding="utf-8")
        fake_stt = tmp / "stt.py"
        fake_stt.write_text("import sys\nprint('[00:00.000] Info')\nprint(' Volk 3 Königin gesehen ')\n", encoding="utf-8")
        self.env = {
            "IMKER_TOKEN": TOKEN,
            "IMKER_HOST": "127.0.0.1",
            "IMKER_PORT": "0",
            "IMKER_DB": str(tmp / "imker.db"),
            "IMKER_APP_DIR": str(app),
            "IMKER_CORS": "https://hivewhisper.example",
            "IMKER_BACKUP_DIR": str(tmp / "sicherungen"),
            "IMKER_BACKUP_BEHALTEN": "2",
        }
        self.fake_stt = fake_stt
        self.starten(self.env)

    def starten(self, env):
        self.k = server.Konfig(env)
        self.httpd = server.server_erstellen(self.k)
        self.basis = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.httpd.db.conn.close()
        self.tmp.cleanup()

    def neu_starten(self, **env):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.httpd.db.conn.close()
        self.env = dict(self.env, **env)
        self.starten(self.env)

    def roh(self, daten: bytes, warten=10) -> bytes:
        """Schickt Bytes direkt über den Socket und liest bis zum Verbindungsende."""
        teile = []
        with socket.create_connection(("127.0.0.1", self.httpd.server_address[1]), timeout=warten) as s:
            s.sendall(daten)
            try:
                while True:
                    teil = s.recv(65536)
                    if not teil:
                        break
                    teile.append(teil)
            except ConnectionResetError:
                pass
        return b"".join(teile)

    @staticmethod
    def fehlercode(antwort: bytes) -> int | None:
        """Statuscode einer Fehlerantwort. Ohne gültige Versionsangabe antwortet Python ab 3.13 wie bei
        HTTP/0.9 nur mit der Fehlerseite (keine Statuszeile); dann steht der Code im Text."""
        if antwort.startswith(b"HTTP/1.0 "):
            return int(antwort[9:12])
        if antwort.startswith(b"<!DOCTYPE HTML>"):
            treffer = antwort.split(b"Error code: ", 1)
            return int(treffer[1][:3]) if len(treffer) == 2 else None
        return None

    def anfrage(self, pfad, daten=None, token=TOKEN, methode=None, kopf=None, roh=None):
        h = dict(kopf or {})
        if token:
            h["Authorization"] = f"Bearer {token}"
        body = roh
        if daten is not None:
            body = json.dumps(daten).encode()
            h["Content-Type"] = "application/json"
        req = urllib.request.Request(self.basis + pfad, data=body, headers=h, method=methode)
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                inhalt = r.read()
                return r.status, dict(r.headers), json.loads(inhalt) if r.headers.get_content_type() == "application/json" else inhalt
        except urllib.error.HTTPError as e:
            inhalt = e.read()
            try:
                inhalt = json.loads(inhalt)
            except ValueError:
                pass
            return e.code, dict(e.headers), inhalt

    def sync(self, seit=0, aenderungen=(), token=TOKEN):
        return self.anfrage("/api/sync", {"seit": seit, "aenderungen": list(aenderungen)}, token=token)

    # ------------------------------------------------------------------

    def test_status_ohne_und_mit_schluessel(self):
        status, _, antwort = self.anfrage("/api/status", token=None)
        self.assertEqual(status, 200)
        self.assertFalse(antwort["angemeldet"])
        self.assertNotIn("datensaetze", antwort)
        _, _, antwort = self.anfrage("/api/status")
        self.assertTrue(antwort["angemeldet"])
        self.assertEqual(antwort["datensaetze"], 0)

    def test_nur_freigegebene_geraete(self):
        von = lambda ip: {**TS_KONTO, "X-Forwarded-For": ip, "X-Forwarded-Proto": "https"}  # noqa: E731
        self.neu_starten(IMKER_GERAETE="100.64.0.1, fd7a:115c:a1e0::1", IMKER_KOPPLUNG_KONTEN="besitzer@example.com")
        for ip in ("100.64.0.1", "fd7a:115c:a1e0::1", "fd7a:115c:a1e0:0::1"):
            self.assertEqual(self.anfrage("/api/kopplung", token=None, kopf=von(ip))[0], 200)
            self.assertEqual(self.anfrage("/", token=None, kopf=von(ip))[0], 200)
        # Fremdes Gerät: nichts, auch nicht mit richtigem Schlüssel oder über alle Methoden
        for ip in ("100.64.0.2", "fd7a:115c:a1e0::2", "", "quatsch", "100.64.0.1, 100.64.0.2", "100.64.0.2, 100.64.0.1"):
            for pfad in ("/", "/api/status", "/api/kopplung", "/api/export"):
                self.assertEqual(self.anfrage(pfad, kopf=von(ip))[0], 403, (ip, pfad))
            self.assertEqual(self.anfrage("/api/sync", {"seit": 0, "aenderungen": []}, kopf=von(ip))[0], 403)
            for methode in ("HEAD", "OPTIONS"):
                self.assertEqual(self.anfrage("/api/status", methode=methode, kopf=von(ip))[0], 403)
        # Weitergeleitet, aber ohne Adresse: zu. Direkt vom Server: offen
        self.assertEqual(self.anfrage("/api/status", kopf=TS_KONTO)[0], 403)
        self.assertEqual(self.anfrage("/api/status", kopf={"X-Forwarded-Proto": "https"})[0], 403)
        self.assertEqual(self.anfrage("/api/status")[0], 200)

    def test_geraete_tippfehler_oeffnet_nichts(self):
        self.neu_starten(IMKER_GERAETE="handy")
        self.assertEqual(self.anfrage("/api/status", kopf={"X-Forwarded-For": "100.64.0.1"})[0], 403)
        self.neu_starten(IMKER_GERAETE="")
        self.assertEqual(self.anfrage("/api/status", kopf={"X-Forwarded-For": "100.64.0.1"})[0], 200)

    def test_erinnerungen_fuer_android(self):
        self.assertEqual(self.anfrage("/api/erinnerungen", token=None)[0], 401)
        voelker = [{"id": f"v{n}", "geaendert": 1000, "nummer": str(n)} for n in (5, 6, 7, 12)]
        aufgaben = [
            {"id": "a1", "geaendert": 1000, "volkId": "v12", "titel": "Gemülldiagnose", "faellig": "2026-12-06"},
            {"id": "a2", "geaendert": 1000, "volkId": "v5", "titel": "Gemülldiagnose", "faellig": "2026-12-06"},
            {"id": "a3", "geaendert": 1000, "volkId": "v6", "titel": "Gemülldiagnose", "faellig": "2026-12-06"},
            {"id": "a4", "geaendert": 1000, "volkId": "v7", "titel": "Charge nachtragen", "faellig": "2026-12-01"},
            {"id": "a5", "geaendert": 1000, "titel": "Wachs schmelzen", "faellig": "2026-12-10"},
            {"id": "a6", "geaendert": 1000, "volkId": "v5", "titel": "Erledigt", "faellig": "2026-12-06", "erledigt": True},
            {"id": "a7", "geaendert": 1000, "volkId": "v5", "titel": "Ohne Datum"},
        ]
        self.sync(0, [{"sammlung": "voelker", "datensatz": v} for v in voelker] + [{"sammlung": "aufgaben", "datensatz": a} for a in aufgaben])
        status, _, antwort = self.anfrage("/api/erinnerungen")
        self.assertEqual(status, 200)
        # Gleiches Beispiel wie tests/android.test.mjs (erinnerungsListe in der Web-App)
        self.assertEqual(antwort["aufgaben"], [
            {"datum": "2026-12-01", "text": "Volk 7: Charge nachtragen", "anzahl": 1},
            {"datum": "2026-12-06", "text": "Völker 5, 6, 12: Gemülldiagnose", "anzahl": 3},
            {"datum": "2026-12-10", "text": "Wachs schmelzen", "anzahl": 1},
        ])

    def test_sync_braucht_schluessel(self):
        self.assertEqual(self.sync(token=None)[0], 401)
        self.assertEqual(self.sync(token="falsch-falsch-falsch")[0], 401)

    def test_abgleich_zwischen_zwei_geraeten(self):
        volk = {"id": "v1", "geaendert": 1000, "nummer": "1", "name": "Frieda"}
        status, _, a = self.sync(0, [{"sammlung": "voelker", "datensatz": volk}])
        self.assertEqual(status, 200)
        self.assertEqual(a["uebernommen"], 1)
        # Zweites Gerät holt alles
        _, _, b = self.sync(0)
        self.assertEqual(b["aenderungen"], [{"sammlung": "voelker", "datensatz": volk}])
        self.assertEqual(b["seq"], a["seq"])
        # Nichts Neues seit letzter Sequenz
        _, _, c = self.sync(b["seq"])
        self.assertEqual(c["aenderungen"], [])

    def test_neuester_stand_gewinnt(self):
        self.sync(0, [{"sammlung": "voelker", "datensatz": {"id": "v1", "geaendert": 2000, "name": "neu"}}])
        _, _, a = self.sync(0, [{"sammlung": "voelker", "datensatz": {"id": "v1", "geaendert": 1500, "name": "alt"}}])
        self.assertEqual(a["uebernommen"], 0)
        self.assertEqual(a["aenderungen"][0]["datensatz"]["name"], "neu")

    def test_loeschen_wird_weitergegeben(self):
        self.sync(0, [{"sammlung": "aufgaben", "datensatz": {"id": "a1", "geaendert": 1, "titel": "Mäusegitter"}}])
        _, _, a = self.sync(0, [{"sammlung": "aufgaben", "datensatz": {"id": "a1", "geaendert": 2, "geloescht": True}}])
        self.assertTrue(a["aenderungen"][0]["datensatz"]["geloescht"])
        _, _, status = self.anfrage("/api/status")
        self.assertEqual(status["datensaetze"], 0)
        _, _, export = self.anfrage("/api/export")
        self.assertEqual(export["format"], "hivewhisper-imker-app")
        self.assertEqual(export["daten"]["aufgaben"], [])

    def test_rueckstellungen_und_koeniginnen_werden_abgeglichen(self):
        # „Später“/„Als Aufgabe merken“ liegt als Datensatz in einstellungen, die Königinnen-Chronik im Volk
        rueck = {"id": "zurueckgestellt", "geaendert": 10, "liste": {"durchsicht|v1": "2026-10-11", "schwarm|v1": {"bis": "2026-10-11", "stufe": "warnung"},
                                                                    "varroa|v2": {"aufgabe": "a1", "stufe": "hinweis"}}}
        sammel = {"id": "a1", "geaendert": 12, "titel": "Durchsicht fällig: Volk 1, Volk 2", "volkId": None, "volkIds": ["v1", "v2"], "erledigt": False}
        volk = {"id": "v1", "geaendert": 11, "nummer": "1", "koenigin": {"jahr": 2026, "von": "2026-06-10"},
                "koeniginnen": [{"jahr": 2023, "bis": "2026-06-10", "grund": "umgeweiselt"}]}
        _, _, a = self.sync(0, [{"sammlung": "einstellungen", "datensatz": rueck}, {"sammlung": "voelker", "datensatz": volk},
                                {"sammlung": "aufgaben", "datensatz": sammel}])
        self.assertEqual(a["uebernommen"], 3)
        _, _, b = self.sync(0)
        daten = {d["sammlung"]: d["datensatz"] for d in b["aenderungen"]}
        self.assertEqual(daten["einstellungen"], rueck)
        self.assertEqual(daten["voelker"], volk)
        self.assertEqual(daten["aufgaben"], sammel)
        _, _, export = self.anfrage("/api/export")
        self.assertEqual(export["daten"]["einstellungen"], [rueck])

    def test_charge_aufgabe_mit_eintrag_ids_wird_abgeglichen(self):
        # „Charge nachtragen“ verknüpft die Behandlungen über eintragIds – der Server speichert sie unverändert
        aufgabe = {"id": "c1", "geaendert": 20, "titel": "Charge nachtragen: Oxuvar 5,7 % vom 29.10. (Völker 1, 2)", "faellig": "2026-10-29",
                   "erledigt": False, "quelle": "charge", "eintragIds": ["e1", "e2"], "volkId": None, "volkIds": ["v1", "v2"]}
        _, _, a = self.sync(0, [{"sammlung": "aufgaben", "datensatz": aufgabe}])
        self.assertEqual(a["uebernommen"], 1)
        _, _, b = self.sync(0)
        self.assertEqual([d["datensatz"] for d in b["aenderungen"] if d["sammlung"] == "aufgaben"], [aufgabe])
        _, _, export = self.anfrage("/api/export")
        self.assertEqual(export["daten"]["aufgaben"], [aufgabe])

    def test_wanderung_und_abgang_werden_abgeglichen(self):
        # Neue Eintragsarten (Welle 3) und neue Felder am Volk laufen ohne Sonderbehandlung durch
        wanderung = {"id": "e1", "geaendert": 30, "typ": "wanderung", "volkId": "v1", "datum": "2026-04-20",
                     "vonStandId": "A", "vonStandName": "Hausgarten", "nachStandId": "B", "nachStandName": "Obstwiese", "anlass": "Raps"}
        abgang = {"id": "e2", "geaendert": 31, "typ": "abgang", "volkId": "v3", "datum": "2026-02-10", "status": "eingegangen",
                  "ursache": "varroa", "befunde": ["milben"], "zielVolkId": None}
        volk = {"id": "v3", "geaendert": 32, "nummer": "3", "status": "eingegangen", "statusDatum": "2026-02-10"}
        betrieb = {"id": "betrieb", "geaendert": 33, "tskGemeldet": "2027"}
        _, _, a = self.sync(0, [{"sammlung": "eintraege", "datensatz": wanderung}, {"sammlung": "eintraege", "datensatz": abgang},
                                {"sammlung": "voelker", "datensatz": volk}, {"sammlung": "einstellungen", "datensatz": betrieb}])
        self.assertEqual(a["uebernommen"], 4)
        _, _, export = self.anfrage("/api/export")
        self.assertEqual(sorted(export["daten"]["eintraege"], key=lambda r: r["id"]), [wanderung, abgang])
        self.assertEqual(export["daten"]["voelker"], [volk])
        self.assertEqual(export["daten"]["einstellungen"], [betrieb])

    def test_ableger_und_krankheitszeichen_werden_abgeglichen(self):
        # Welle 3: Ableger mit Abstammung und Durchsicht mit Brutbild/Krankheitszeichen
        ableger = {"id": "v7", "geaendert": 40, "nummer": "7", "status": "aktiv", "standId": "B", "muttervolkId": "v2",
                   "herkunft": "Ableger", "ableger": {"art": "ableger", "beweiselung": "nachschaffung", "waben": {"brut": 2, "futter": 1}}}
        durchsicht = {"id": "e9", "geaendert": 41, "typ": "durchsicht", "volkId": "v2", "datum": "2026-06-01",
                      "brutbild": "lueckig", "krankheit": ["kalkbrut", "faulbrut_verdacht"], "faulbrutAusgeraeumt": False}
        aufgabe = {"id": "t1", "geaendert": 42, "titel": "Ableger: Stifte prüfen", "volkId": "v7", "quelle": "ableger", "erledigt": False}
        _, _, a = self.sync(0, [{"sammlung": "voelker", "datensatz": ableger}, {"sammlung": "eintraege", "datensatz": durchsicht},
                                {"sammlung": "aufgaben", "datensatz": aufgabe}])
        self.assertEqual(a["uebernommen"], 3)
        _, _, export = self.anfrage("/api/export")
        self.assertEqual(export["daten"]["voelker"], [ableger])
        self.assertEqual(export["daten"]["eintraege"], [durchsicht])
        self.assertEqual(export["daten"]["aufgaben"], [aufgabe])

    def test_gewicht_und_sprachtext_werden_abgeglichen(self):
        # Eintragsart „gewicht“ (Stockwaage) und der gesprochene Wortlaut laufen ohne Sonderbehandlung durch
        gewicht = {"id": "e20", "geaendert": 50, "typ": "gewicht", "volkId": "v1", "datum": "2026-10-27", "kg": 32.5,
                   "notiz": "Ruhig", "quelle": "sprache", "sprachtext": "Volk 1 wiegt 32,5 Kilo, ruhig"}
        _, _, a = self.sync(0, [{"sammlung": "eintraege", "datensatz": gewicht}])
        self.assertEqual(a["uebernommen"], 1)
        _, _, export = self.anfrage("/api/export")
        self.assertEqual(export["daten"]["eintraege"], [gewicht])

    def test_rueckstellungen_zweier_geraete_bleiben_beide(self):
        # Je Rückstellung ein Datensatz: „Später“ auf Gerät A und B zwischen zwei Abgleichen geht nicht verloren
        a = {"id": "zurueckgestellt|durchsicht|v1", "geaendert": 20, "bis": "2026-10-12", "stufe": "warnung"}
        b = {"id": "zurueckgestellt|durchsicht|v2", "geaendert": 21, "bis": "2026-10-12", "stufe": "warnung"}
        self.sync(0, [{"sammlung": "einstellungen", "datensatz": b}])
        self.sync(0, [{"sammlung": "einstellungen", "datensatz": a}])
        _, _, alle = self.sync(0)
        ids = sorted(d["datensatz"]["id"] for d in alle["aenderungen"] if d["sammlung"] == "einstellungen")
        self.assertEqual(ids, [a["id"], b["id"]])

    def test_seitenweise_antwort(self):
        alt = server.SEITE
        server.SEITE = 3
        try:
            aenderungen = [{"sammlung": "eintraege", "datensatz": {"id": f"e{i}", "geaendert": i + 1}} for i in range(7)]
            self.sync(0, aenderungen)
            ids, seit, seiten = [], 0, 0
            for _ in range(5):
                _, _, a = self.anfrage("/api/sync", {"seit": seit, "aenderungen": []})
                seiten += 1
                ids += [x["datensatz"]["id"] for x in a["aenderungen"]]
                seit = a["seq"]
                if not a["mehr"]:
                    break
            self.assertEqual(sorted(ids), sorted(f"e{i}" for i in range(7)))
            self.assertEqual(seiten, 3)
        finally:
            server.SEITE = alt

    def test_ungueltige_daten(self):
        self.assertEqual(self.sync(0, [{"sammlung": "hacker", "datensatz": {"id": "x", "geaendert": 1}}])[0], 400)
        self.assertEqual(self.sync(0, [{"sammlung": "voelker", "datensatz": {"geaendert": 1}}])[0], 400)
        self.assertEqual(self.sync(0, [{"sammlung": "voelker", "datensatz": {"id": "x", "geaendert": "gestern"}}])[0], 400)
        status, _, _ = self.anfrage("/api/sync", roh=b"{kaputt", kopf={"Content-Type": "application/json"})
        self.assertEqual(status, 400)

    def roh_sync(self, text):
        roh = text if isinstance(text, bytes) else text.encode("utf-8")
        return self.anfrage("/api/sync", roh=roh, kopf={"Content-Type": "application/json"})

    def test_nan_und_infinity_werden_abgelehnt(self):
        for wert in ("NaN", "Infinity", "-Infinity", "1e400", "-1e999"):
            status, _, antwort = self.roh_sync('{"aenderungen":[{"sammlung":"voelker","datensatz":{"id":"n1","geaendert":5,"wert":%s}}]}' % wert)
            self.assertEqual(status, 400, wert)
            self.assertFalse(antwort["ok"])
        self.assertEqual(self.roh_sync('{"seit":NaN}')[0], 400)
        self.assertEqual(self.anfrage("/api/status")[2]["datensaetze"], 0)

    def test_alte_nan_daten_werden_als_null_geliefert(self):
        # Bestand aus älteren Versionen: Antworten müssen trotzdem gültiges JSON für den Browser sein
        self.httpd.db.conn.execute("INSERT INTO datensaetze VALUES ('voelker', 'alt', 5, 1, '{\"id\":\"alt\",\"geaendert\":5,\"w\":NaN}')")
        for pfad, daten in (("/api/sync", b'{"seit":0}'), ("/api/export", None)):
            req = urllib.request.Request(self.basis + pfad, data=daten, headers={"Authorization": f"Bearer {TOKEN}"})
            with urllib.request.urlopen(req, timeout=10) as r:
                antwort = json.loads(r.read(), parse_constant=lambda c: self.fail(f"{c} in {pfad}"))
            volk = antwort["aenderungen"][0]["datensatz"] if pfad == "/api/sync" else antwort["daten"]["voelker"][0]
            self.assertIsNone(volk["w"])
        sicherung = server.sicherung_erstellen(self.k, self.httpd.db)
        json.loads(sicherung.with_suffix(".json").read_text(encoding="utf-8"), parse_constant=lambda c: self.fail(c))

    def test_zeitstempel_grenzen(self):
        jetzt = int(time.time() * 1000)
        for g in (9e18, 2**53, 2**63, 10**30, 10**400, jetzt + 2 * 86_400_000, -5, True, "1"):
            status, _, antwort = self.sync(0, [{"sammlung": "voelker", "datensatz": {"id": "z", "geaendert": g}}])
            self.assertEqual(status, 400, (g, antwort))
        status, _, a = self.sync(0, [{"sammlung": "voelker", "datensatz": {"id": "z", "geaendert": jetzt + 3_600_000}},
                                     {"sammlung": "voelker", "datensatz": {"id": "k", "geaendert": 1.7}}])
        self.assertEqual((status, a["uebernommen"]), (200, 2))
        self.assertEqual({d["datensatz"]["id"]: d["datensatz"]["geaendert"] for d in a["aenderungen"]}, {"z": jetzt + 3_600_000, "k": 1})
        # „unsterblicher“ Datensatz aus dem Prüfbericht: wird abgelehnt, eine echte Änderung kommt danach durch
        self.assertEqual(self.sync(0, [{"sammlung": "voelker", "datensatz": {"id": "v9", "geaendert": 9e18}}])[0], 400)
        self.assertEqual(self.sync(0, [{"sammlung": "voelker", "datensatz": {"id": "v9", "geaendert": jetzt}}])[2]["uebernommen"], 1)

    def test_ungueltige_eingaben_400_statt_500(self):
        faelle = [
            '{"seit":%d}' % 10**30, '{"seit":%d}' % 2**63, '{"seit":true}', '{"seit":-1}', '{"seit":1.0}', '{"seit":"0"}',
            '{"aenderungen":{}}', '{"aenderungen":[1]}', '[]',
            '{"aenderungen":[{"sammlung":[],"datensatz":{"id":"x","geaendert":1}}]}',
            '{"aenderungen":[{"sammlung":{},"datensatz":{"id":"x","geaendert":1}}]}',
            '{"aenderungen":[{"sammlung":null,"datensatz":{"id":"x","geaendert":1}}]}',
            '{"aenderungen":[{"sammlung":"voelker","datensatz":[]}]}',
            '{"aenderungen":[{"sammlung":"voelker","datensatz":{"id":"x","geaendert":1,"t":"\\ud800"}}]}',
            '{"aenderungen":[{"sammlung":"voelker","datensatz":{"id":"\\udfff","geaendert":1}}]}',
            '{"aenderungen":[{"sammlung":"voelker","datensatz":{"id":"x","geaendert":1,"n":%s}}]}' % ("9" * 5000),
            '{"seit":0,"x":' + "[" * 200_000 + "]" * 200_000 + "}",
        ]
        for text in faelle:
            status, _, antwort = self.roh_sync(text)
            self.assertEqual(status, 400, (text[:80], antwort))
        self.assertEqual(self.roh_sync(b'{"seit":0,"t":"\xff\xfe"}')[0], 400)  # kein UTF-8
        self.assertEqual(self.anfrage("/api/status")[2]["datensaetze"], 0)

    def test_datensatz_zu_gross(self):
        gross = {"id": "g", "geaendert": 1, "notiz": "x" * (server.MAX_DATENSATZ + 1)}
        self.assertEqual(self.sync(0, [{"sammlung": "eintraege", "datensatz": gross}])[0], 413)
        gerade = {"id": "g", "geaendert": 1, "notiz": "x" * (server.MAX_DATENSATZ - 100)}
        self.assertEqual(self.sync(0, [{"sammlung": "eintraege", "datensatz": gerade}])[0], 200)

    def test_seiten_nach_bytes_begrenzt(self):
        aenderungen = [{"sammlung": "eintraege", "datensatz": {"id": f"e{i}", "geaendert": i + 1, "t": "x" * 1000}} for i in range(10)]
        self.sync(0, aenderungen)
        with mock.patch.object(server, "SEITE_BYTES", 2500):
            ids, seit, seiten = [], 0, 0
            while seiten < 20:
                _, _, a = self.sync(seit)
                seiten += 1
                self.assertLessEqual(len(a["aenderungen"]), 2)
                ids += [x["datensatz"]["id"] for x in a["aenderungen"]]
                seit = a["seq"]
                if not a["mehr"]:
                    break
        self.assertEqual(ids, [f"e{i}" for i in range(10)])
        self.assertEqual(seiten, 5)

    def test_grosse_anfragen_nacheinander(self):
        gross = [{"sammlung": "eintraege", "datensatz": {"id": f"e{i}", "geaendert": 1, "t": "x" * 1000}} for i in range(80)]
        sperre = self.httpd.RequestHandlerClass.gross
        with mock.patch.object(server, "GROSS_WARTEN", 0.2):
            self.assertTrue(sperre.acquire(timeout=1))
            try:
                status, _, antwort = self.sync(0, gross)
                self.assertEqual(status, 503, antwort)
                self.assertEqual(self.anfrage("/api/export")[0], 503)
                self.assertEqual(self.sync(0, gross[:1])[0], 200)  # kleine Anfragen laufen weiter
            finally:
                sperre.release()
            self.assertEqual(self.sync(0, gross)[0], 200)

    def test_cors_nur_fuer_erlaubte_adressen(self):
        status, kopf, _ = self.anfrage("/api/sync", token=None, methode="OPTIONS", kopf={"Origin": "https://hivewhisper.example"})
        self.assertEqual(status, 204)
        self.assertEqual(kopf.get("Access-Control-Allow-Origin"), "https://hivewhisper.example")
        _, kopf, _ = self.anfrage("/api/status", kopf={"Origin": "https://boese.example"})
        self.assertNotIn("Access-Control-Allow-Origin", kopf)

    def test_app_wird_ausgeliefert_und_pfade_sind_abgesichert(self):
        status, kopf, inhalt = self.anfrage("/", token=None)
        self.assertEqual(status, 200)
        self.assertIn(b"<title>Test</title>", inhalt)
        self.assertEqual(kopf.get("Cache-Control"), "no-cache")
        self.assertEqual(kopf.get("X-Content-Type-Options"), "nosniff")
        for datei in ("sw.js", "js/app.js", "css/app.css"):
            status, kopf, _ = self.anfrage(f"/{datei}", token=None)
            self.assertEqual(status, 200, datei)
            self.assertEqual(kopf.get("Cache-Control"), "no-cache", datei)
        _, kopf, _ = self.anfrage("/api/status", token=None)
        self.assertEqual(kopf.get("Cache-Control"), "no-store")
        status, kopf, _ = self.anfrage("/fonts/geist-latin.woff2", token=None)
        self.assertEqual((status, {s.lower(): w for s, w in kopf.items()}.get("content-type")), (200, "font/woff2"))
        status, _, inhalt = self.anfrage("/../geheim.txt", token=None)
        self.assertNotEqual(inhalt, b"geheim")
        status, _, inhalt = self.anfrage("/%2e%2e/geheim.txt", token=None)
        self.assertNotEqual(inhalt, b"geheim")

    def test_sicherheits_header(self):
        for pfad in ("/", "/index.html", "/js/app.js", "/gibt-es-nicht.html", "/api/status"):
            _, kopf, _ = self.anfrage(pfad, token=None)
            self.assertEqual(kopf.get("Content-Security-Policy"), server.CSP, pfad)
            self.assertEqual(kopf.get("X-Frame-Options"), "DENY", pfad)
            self.assertEqual(kopf.get("Cross-Origin-Opener-Policy"), "same-origin", pfad)
            self.assertEqual(kopf.get("Referrer-Policy"), "no-referrer", pfad)
            self.assertNotIn("Strict-Transport-Security", kopf)
            self.assertEqual(kopf.get("Server"), "ImkerPi")
        berechtigungen = kopf["Permissions-Policy"]
        for teil in ("microphone=(self)", "geolocation=(self)", "screen-wake-lock=(self)", "camera=(self)", "payment=()"):
            self.assertIn(teil, berechtigungen)
        self.assertNotIn("camera=()", berechtigungen)
        self.assertIn("connect-src 'self' https://api.open-meteo.com;", server.CSP)
        self.assertIn("frame-ancestors 'none'", server.CSP)
        # HSTS nur, wenn ein HTTPS-Proxy auf diesem Rechner (tailscale serve, Caddy) die Anfrage weiterreicht
        _, kopf, _ = self.anfrage("/index.html", token=None, kopf={"X-Forwarded-Proto": "https"})
        self.assertEqual(kopf.get("Strict-Transport-Security"), "max-age=31536000")
        self.neu_starten(IMKER_CSP="default-src 'self'")
        _, kopf, _ = self.anfrage("/index.html", token=None)
        self.assertEqual(kopf.get("Content-Security-Policy"), "default-src 'self'")

    def test_symlinks_dotfiles_und_fremde_dateien_werden_nicht_ausgeliefert(self):
        tmp, app = Path(self.tmp.name), Path(self.k.app_dir)
        (tmp / "draussen").mkdir()
        (tmp / "draussen" / "token.txt").write_text("geheim", encoding="utf-8")
        (app / "link.txt").symlink_to(tmp / "geheim.txt")
        (app / "linkdir").symlink_to(tmp / "draussen", target_is_directory=True)
        (app / "js" / "boese.js").symlink_to(tmp / "geheim.txt")
        (app / ".env").write_text("IMKER_TOKEN=x", encoding="utf-8")
        (app / ".htaccess").write_text("Header set X 1", encoding="utf-8")
        (app / ".git").mkdir()
        (app / ".git" / "config").write_text("[core]", encoding="utf-8")
        (app / "README.md").write_text("# intern", encoding="utf-8")
        (app / "imker.db").write_bytes(b"SQLite format 3\x00")
        (app / "fonts" / "OFL.txt").write_text("Lizenz", encoding="utf-8")
        (app / "kurz.js").symlink_to(app / "js" / "app.js")  # Link innerhalb des App-Ordners ist harmlos
        for pfad in ("/link.txt", "/linkdir/token.txt", "/js/boese.js", "/.env", "/.htaccess", "/.git/config", "/js/.%2e/.env",
                     "/README.md", "/imker.db", "/%2eenv", "/linkdir/"):
            status, _, inhalt = self.anfrage(pfad, token=None)
            self.assertEqual(status, 404, pfad)
            self.assertNotIn(b"geheim", inhalt if isinstance(inhalt, bytes) else b"")
        self.assertEqual(self.anfrage("/fonts/OFL.txt", token=None)[0], 200)
        self.assertEqual(self.anfrage("/kurz.js", token=None)[0], 200)

    def test_kaputte_anfragen_bekommen_eine_antwort(self):
        with self.assertLogs("imker", level="INFO") as protokoll:
            self.assertEqual(self.fehlercode(self.roh(b"KAPUTT\r\n\r\n")), 400)
            self.assertEqual(self.fehlercode(self.roh(b"GET / HTTP/9.9\r\n\r\n")), 505)
            self.assertIn(b" 414", self.roh(b"GET /" + b"a" * 70000 + b" HTTP/1.0\r\n\r\n")[:20])
            self.assertTrue(self.roh(b"GET /index.html%00.png HTTP/1.0\r\n\r\n").startswith(b"HTTP/1.0 400"))
            self.assertTrue(self.roh(b"HEAD /index.html%00 HTTP/1.0\r\n\r\n").startswith(b"HTTP/1.0 400"))
            self.assertTrue(self.roh(b"GET /%ed%a0%80.js HTTP/1.0\r\n\r\n").startswith(b"HTTP/1.0 404"))
            self.assertTrue(self.roh(b"GET /\x1b[31mrot HTTP/1.0\r\n\r\n").startswith(b"HTTP/1.0 404"))
            self.assertEqual(self.fehlercode(self.roh(b"\x16\x03\x01\x02\x00\x01\x00\x01\xfc\x03\x03\r\n\r\n")), 400)
        self.assertEqual([r.getMessage() for r in protokoll.records if r.levelno >= 40], [])
        self.assertFalse(any("\x1b" in r.getMessage() for r in protokoll.records))  # Steuerzeichen maskiert
        self.assertEqual(self.anfrage("/api/status", token=None)[0], 200)

    def test_haengende_verbindung_wird_getrennt(self):
        # Slowloris: Kopfzeilen werden nie abgeschlossen – nach TIMEOUT schließt der Server
        with mock.patch.object(server, "TIMEOUT", 1):
            self.neu_starten()
        beginn = time.monotonic()
        with socket.create_connection(("127.0.0.1", self.httpd.server_address[1]), timeout=10) as s:
            s.sendall(b"GET / HTTP/1.1\r\nHost: x\r\n")
            self.assertEqual(s.recv(100), b"")
        self.assertLess(time.monotonic() - beginn, 5)

    def test_verbindungen_sind_begrenzt(self):
        with mock.patch.object(server, "MAX_VERBINDUNGEN", 3):
            self.neu_starten()
        port = self.httpd.server_address[1]
        offen = []
        try:
            for _ in range(3):
                s = socket.create_connection(("127.0.0.1", port), timeout=10)
                s.sendall(b"GET / HTTP/1.1\r\nHost: x\r\n")
                offen.append(s)
            time.sleep(0.2)
            with socket.create_connection(("127.0.0.1", port), timeout=10) as s:
                self.assertTrue(s.recv(100).startswith(b"HTTP/1.0 503"))
        finally:
            for s in offen:
                s.close()
        for _ in range(50):  # Plätze werden frei, sobald die Threads die geschlossenen Verbindungen bemerken
            try:
                if self.anfrage("/api/status", token=None)[0] == 200:
                    break
            except OSError:
                pass
            time.sleep(0.1)
        else:
            self.fail("Server nimmt nach Ende der Verbindungen keine neuen an")

    def test_sprache_ohne_einrichtung(self):
        status, _, antwort = self.anfrage("/api/sprache", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"})
        self.assertEqual(status, 501)

    def test_sprache_mit_erkenner(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.httpd.db.conn.close()
        env = dict(self.env, IMKER_STT_CMD=f"{sys.executable} {self.fake_stt} {{datei}}")
        self.starten(env)
        status, _, antwort = self.anfrage("/api/sprache", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"})
        self.assertEqual(status, 200, antwort)
        self.assertEqual(antwort["text"], "Volk 3 Königin gesehen")

    def test_sprache_hoerfehler_und_vokabular(self):
        # whisper-cli bekommt das Vokabular als --prompt, die Antwort wird berichtigt und ohne Prompt-Echo geliefert
        tmp = Path(self.tmp.name)
        prog = tmp / "whisper-cli"
        prog.write_text(textwrap.dedent(f"""\
            #!{sys.executable}
            import pathlib, sys
            pathlib.Path({str(tmp / 'argv')!r}).write_text("\\n".join(sys.argv[1:]), encoding="utf-8")
            print("Volk 1, 2, 3 und 4 je eine Melbe in drei Tagen, Melbenfall gering, Warroa geht.")
        """), encoding="utf-8")
        prog.chmod(0o755)
        self.neu_starten(IMKER_STT_CMD=f"{prog} -l de -f {{datei}}")
        status, _, antwort = self.anfrage("/api/sprache", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"})
        self.assertEqual(status, 200, antwort)
        self.assertEqual(antwort["text"], "Volk 1, 2, 3 und 4 je eine Milbe in drei Tagen, Milbenfall gering, Varroa geht.")
        argv = (tmp / "argv").read_text(encoding="utf-8").split("\n")
        self.assertEqual(argv[:2], ["--prompt", server.STT_PROMPT])

    def test_stt_prompt_nur_fuer_whisper(self):
        k = server.Konfig(self.env)
        self.assertEqual(server.stt_prompt(k, ["/opt/whisper.cpp/bin/whisper-cli", "-f", "a.wav"]), server.STT_PROMPT)
        self.assertEqual(server.stt_prompt(k, ["/usr/bin/python3", "erkenner.py"]), "")
        self.assertEqual(server.stt_prompt(k, ["whisper-cli", "--prompt", "eigenes", "-f", "a.wav"]), "")
        aus = server.Konfig(dict(self.env, IMKER_STT_PROMPT=""))
        self.assertEqual(server.stt_prompt(aus, ["whisper-cli", "-f", "a.wav"]), "")

    def test_ohne_prompt_echo(self):
        p = server.STT_PROMPT
        self.assertEqual(server.ohne_prompt(p, p), "")
        self.assertEqual(server.ohne_prompt(p.upper().replace(",", "") + " Volk 3 Königin gesehen", p), "Volk 3 Königin gesehen")
        self.assertEqual(server.ohne_prompt("Volk 3 Varroa 12 Milben", p), "Volk 3 Varroa 12 Milben")
        # echte Wörter bleiben, auch ähnliche
        self.assertEqual(server.hoerfehler_berichtigen("Melbourne, Varroamilbe, Milben"), "Melbourne, Varroamilbe, Milben")
        # Diktat aus der Praxis: „alles sind Backfast“
        self.assertEqual(server.hoerfehler_berichtigen("alles sind Backfast, Packfast"), "alles sind Buckfast, Buckfast")

    def skript(self, name, code):
        pfad = Path(self.tmp.name) / name
        pfad.write_text(textwrap.dedent(code), encoding="utf-8")
        return pfad

    def test_sprachauftrag_hochladen_spaeter_abholen(self):
        # Handy lädt hoch (202), Whisper rechnet ohne offene Verbindung, das Ergebnis wird kurz abgefragt
        self.neu_starten(IMKER_STT_CMD=f"{sys.executable} {self.fake_stt} {{datei}}")
        status, _, antwort = self.anfrage("/api/status")
        self.assertTrue(antwort["sprachauftrag"])
        self.assertEqual(self.anfrage("/api/sprache/auftrag/sn-1", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"}, token=None)[0], 401)
        status, _, antwort = self.anfrage("/api/sprache/auftrag/sn-1", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"})
        self.assertEqual(status, 202, antwort)
        self.assertEqual(antwort["zustand"], "wartet")
        # Gleiche id noch einmal (Handy hat die Antwort verpasst): nur der Stand, kein zweiter Auftrag
        status, _, antwort = self.anfrage("/api/sprache/auftrag/sn-1", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"})
        self.assertEqual((status, antwort["zustand"]), (200, "wartet"))
        self.assertEqual(self.httpd.auftraege.einmal(), 1)
        status, _, antwort = self.anfrage("/api/sprache/auftrag/sn-1")
        self.assertEqual((status, antwort["zustand"], antwort["text"]), (200, "fertig", "Volk 3 Königin gesehen"))
        ordner = Path(self.k.db).parent / "sprachauftraege"
        self.assertFalse((ordner / "sn-1.audio").exists(), "Aufnahme nach dem Erkennen gelöscht")
        self.assertEqual(self.anfrage("/api/sprache/auftrag/sn-1/fertig", roh=b"", methode="POST")[0], 200)
        self.assertEqual(self.anfrage("/api/sprache/auftrag/sn-1")[0], 404)
        # Ungültige id und ohne Erkenner
        self.assertEqual(self.anfrage("/api/sprache/auftrag/../x", roh=b"RIFF", kopf={"Content-Type": "audio/wav"})[0], 404)

    def test_sprachauftrag_ohne_erkenner(self):
        status, _, antwort = self.anfrage("/api/sprache/auftrag/sn-2", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"})
        self.assertEqual(status, 501, antwort)

    def test_sprachauftrag_nach_neustart_weiter(self):
        # Abgebrochener Lauf (Dienst neu gestartet) wird wieder eingereiht, alte Aufträge gelöscht
        self.neu_starten(IMKER_STT_CMD=f"{sys.executable} {self.fake_stt} {{datei}}")
        a = self.httpd.auftraege
        a.annehmen("sn-3", b"RIFF....", "audio/wav")
        m = a.lesen("sn-3"); m["zustand"] = "laeuft"; a._schreiben("sn-3", m)
        a.annehmen("sn-alt", b"RIFF....", "audio/wav")
        m = a.lesen("sn-alt"); m["zeit"] = 0; a._schreiben("sn-alt", m)
        a.aufraeumen()
        self.assertEqual(a.lesen("sn-3")["zustand"], "wartet")
        self.assertIsNone(a.lesen("sn-alt"))
        self.assertEqual(a.einmal(), 1)
        self.assertEqual(a.lesen("sn-3")["zustand"], "fertig")

    def test_sprache_nur_ein_lauf_gleichzeitig(self):
        tmp = Path(self.tmp.name)
        langsam = self.skript("langsam.py", """
            import pathlib, sys, time
            d = pathlib.Path(sys.argv[1])
            (d / "laeuft").touch()
            for _ in range(400):
                if (d / "weiter").exists():
                    break
                time.sleep(0.025)
            print("fertig")
        """)
        self.neu_starten(IMKER_STT_CMD=f"{sys.executable} {langsam} {tmp} {{datei}}")
        ergebnis = {}
        erste = threading.Thread(target=lambda: ergebnis.update(
            a=self.anfrage("/api/sprache", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"})))
        erste.start()
        for _ in range(400):
            if (tmp / "laeuft").exists():
                break
            time.sleep(0.025)
        status, _, antwort = self.anfrage("/api/sprache", roh=b"RIFF" + b"x" * 200_000, kopf={"Content-Type": "audio/wav"})
        self.assertEqual(status, 503, antwort)
        (tmp / "weiter").touch()
        erste.join(15)
        self.assertEqual(ergebnis["a"][0], 200, ergebnis)
        self.assertEqual(ergebnis["a"][2]["text"], "fertig")
        self.assertEqual(self.anfrage("/api/sprache", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"})[0], 200)

    def test_sprache_zeitueberschreitung_beendet_auch_enkel(self):
        pidfile = Path(self.tmp.name) / "enkel.pid"
        haengt = self.skript("haengt.py", """
            import pathlib, subprocess, sys, time
            enkel = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
            pathlib.Path(sys.argv[1]).write_text(str(enkel.pid))
            time.sleep(60)
        """)
        self.neu_starten(IMKER_STT_CMD=f"{sys.executable} {haengt} {pidfile} {{datei}}")
        with mock.patch.object(server, "STT_TIMEOUT", 1.5):
            status, _, _ = self.anfrage("/api/sprache", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"})
        self.assertEqual(status, 504)
        pid = int(pidfile.read_text())
        for _ in range(100):
            if not lebt(pid):
                break
            time.sleep(0.05)
        self.assertFalse(lebt(pid), "Enkelprozess läuft nach der Zeitüberschreitung weiter")

    def test_sprache_erbt_den_schluessel_nicht(self):
        zeigen = self.skript("zeigen.py", """
            import os
            print(os.environ.get("IMKER_TOKEN", "-"), os.environ.get("IMKER_TOKEN_FILE", "-"), os.environ.get("CREDENTIALS_DIRECTORY", "-"))
        """)
        self.neu_starten(IMKER_STT_CMD=f"{sys.executable} {zeigen} {{datei}}")
        with mock.patch.dict(os.environ, IMKER_TOKEN=TOKEN, IMKER_TOKEN_FILE="/run/x", CREDENTIALS_DIRECTORY="/run/y"):
            status, _, antwort = self.anfrage("/api/sprache", roh=b"RIFF....", kopf={"Content-Type": "audio/wav"})
        self.assertEqual((status, antwort["text"]), (200, "- - -"))

    @unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg fehlt")
    def test_ffmpeg_nur_lokale_audio_container(self):
        tmp = Path(self.tmp.name)
        merken = self.skript("merken.py", """
            import pathlib, sys
            pathlib.Path(sys.argv[1]).write_text(open(sys.argv[2], "rb").read(4).decode("latin-1"))
            print("verstanden")
        """)
        self.neu_starten(IMKER_STT_CMD=f"{sys.executable} {merken} {tmp / 'aufgerufen'} {{datei}}")
        # ffconcat-Liste statt Audio: ffmpeg würde sonst /etc/hostname einlesen
        status, _, _ = self.anfrage("/api/sprache", roh=b"ffconcat version 1.0\nfile /etc/hostname\n", kopf={"Content-Type": "audio/webm"})
        self.assertEqual(status, 502)
        self.assertFalse((tmp / "aufgerufen").exists())
        mka = tmp / "ton.mka"
        subprocess.run([shutil.which("ffmpeg"), "-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", "sine=duration=0.3",
                        "-c:a", "pcm_s16le", "-f", "matroska", str(mka)], check=True, timeout=60)
        status, _, antwort = self.anfrage("/api/sprache", roh=mka.read_bytes(), kopf={"Content-Type": "audio/webm;codecs=opus"})
        self.assertEqual((status, antwort.get("text")), (200, "verstanden"), antwort)
        self.assertEqual((tmp / "aufgerufen").read_text(), "RIFF")

    @unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg fehlt")
    def test_lange_aufnahme_wird_nicht_nach_zwei_minuten_abgeschnitten(self):
        # Sprach-Fenster: eine Nachricht am Stück dauert bis zu 4 Minuten
        groesse = self.skript("groesse.py", """
            import os, sys
            print(os.path.getsize(sys.argv[1]))
        """)
        self.neu_starten(IMKER_STT_CMD=f"{sys.executable} {groesse} {{datei}}")
        mka = Path(self.tmp.name) / "lang.mka"
        subprocess.run([shutil.which("ffmpeg"), "-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", "sine=duration=150:sample_rate=8000",
                        "-c:a", "pcm_s16le", "-f", "matroska", str(mka)], check=True, timeout=60)
        status, _, antwort = self.anfrage("/api/sprache", roh=mka.read_bytes(), kopf={"Content-Type": "audio/webm"})
        self.assertEqual(status, 200, antwort)
        # 16 kHz, 16 bit, mono: 32000 Byte je Sekunde
        self.assertGreater(int(antwort["text"]), 145 * 32000)

    def test_sicherung_behaelt_mindestens_die_neue(self):
        self.sync(0, [{"sammlung": "voelker", "datensatz": {"id": "v1", "geaendert": 1}}])
        for behalten in ("0", "-3"):
            k = server.Konfig(dict(self.env, IMKER_BACKUP_BEHALTEN=behalten))
            with self.assertLogs("imker", level="WARNING"):
                neu = server.sicherung_erstellen(k, self.httpd.db)
            self.assertEqual(sorted(k.backup_dir.glob("imker-*")), [neu, neu.with_suffix(".json")])
        # Uhr ging falsch: eine alte Sicherung mit „neuerem“ Namen verdrängt die neue nicht
        for endung in (".db", ".json"):
            (self.k.backup_dir / f"imker-2999-01-01_000000{endung}").write_text("alt", encoding="utf-8")
        k = server.Konfig(dict(self.env, IMKER_BACKUP_BEHALTEN="1"))
        neu = server.sicherung_erstellen(k, self.httpd.db)
        self.assertEqual(sorted(k.backup_dir.glob("imker-*")), [neu, neu.with_suffix(".json")])

    def test_sicherung_mit_aufraeumen(self):
        self.sync(0, [{"sammlung": "voelker", "datensatz": {"id": "v1", "geaendert": 1, "nummer": "1"}}])
        pfade = []
        for i in range(3):
            pfade.append(server.sicherung_erstellen(self.k, self.httpd.db))
            # eindeutige Zeitstempel erzwingen
            neu = pfade[-1].with_name(f"imker-2000-01-0{i + 1}_000000.db")
            pfade[-1].rename(neu)
            pfade[-1].with_suffix(".json").rename(neu.with_suffix(".json"))
        server.sicherung_erstellen(self.k, self.httpd.db)
        dbs = sorted(self.k.backup_dir.glob("imker-*.db"))
        self.assertEqual(len(dbs), 2)
        with sqlite3.connect(str(dbs[-1])) as c:
            self.assertEqual(c.execute("SELECT COUNT(*) FROM datensaetze").fetchone()[0], 1)

    def test_kennung_in_status_und_sync(self):
        _, _, status = self.anfrage("/api/status")
        self.assertRegex(status["kennung"], r"^[0-9a-f-]{36}$")
        _, _, a = self.sync(0)
        self.assertEqual(a["kennung"], status["kennung"])
        _, _, ohne = self.anfrage("/api/status", token=None)
        self.assertNotIn("kennung", ohne)
        # bleibt über einen Neustart gleich
        self.httpd.shutdown()
        self.httpd.server_close()
        self.httpd.db.schliessen()
        self.starten(self.env)
        _, _, status2 = self.anfrage("/api/status")
        self.assertEqual(status2["kennung"], status["kennung"])
        self.assertEqual(self.httpd.db.conn.execute("PRAGMA synchronous").fetchone()[0], 2)  # FULL

    def test_wiederherstellen_verweigert_bei_laufendem_dienst(self):
        sicherung = server.sicherung_erstellen(self.k, self.httpd.db)
        env = dict(self.env, IMKER_PORT=str(self.httpd.server_address[1]))
        umask = os.umask(0o022)
        try:
            with mock.patch.dict(os.environ, env), self.assertRaises(SystemExit) as fehler:
                server.main(["wiederherstellen", str(sicherung)])
        finally:
            os.umask(umask)
        self.assertIn("belegt", str(fehler.exception))

    def test_kurzer_schluessel_wird_abgelehnt(self):
        for schluessel in ("kurz", "x" * 31):
            with self.assertRaises(SystemExit) as fehler:
                server.server_erstellen(server.Konfig(dict(self.env, IMKER_TOKEN=schluessel)))
            self.assertIn("32", str(fehler.exception))
        k = server.Konfig(dict(self.env, IMKER_TOKEN="x" * 32))
        httpd = server.server_erstellen(k)
        httpd.server_close()
        httpd.db.conn.close()

    def test_schluessel_aus_datei(self):
        datei = Path(self.tmp.name) / "token"
        datei.write_text(f"{TOKEN}\n", encoding="utf-8")
        ohne = {n: w for n, w in self.env.items() if n != "IMKER_TOKEN"}
        k = server.Konfig(dict(ohne, IMKER_TOKEN_FILE=str(datei)))
        self.assertEqual((k.token, k.token_quelle), (TOKEN, str(datei)))
        # Ältere Installationen: IMKER_TOKEN in imker.env gilt weiter (und hat Vorrang)
        k = server.Konfig(dict(self.env, IMKER_TOKEN="y" * 40, IMKER_TOKEN_FILE=str(datei)))
        self.assertEqual(k.token, "y" * 40)
        with self.assertRaises(SystemExit) as fehler:
            server.server_erstellen(server.Konfig(dict(ohne, IMKER_TOKEN_FILE=str(datei) + ".fehlt")))
        self.assertIn("nicht lesbar", str(fehler.exception))
        with self.assertRaises(SystemExit):
            server.server_erstellen(server.Konfig(ohne))

    def test_standard_nur_lokal(self):
        self.assertEqual(server.Konfig({}).host, "127.0.0.1")

    def test_warnung_bei_alten_auffaelligen_daten(self):
        self.httpd.db.conn.execute("INSERT INTO datensaetze VALUES ('voelker', 'z', 9000000000000000000, 1, '{\"id\":\"z\",\"geaendert\":9000000000000000000}')")
        self.httpd.db.conn.execute("INSERT INTO datensaetze VALUES ('voelker', 'n', 5, 2, '{\"id\":\"n\",\"geaendert\":5,\"w\":NaN}')")
        with self.assertLogs("imker", level="WARNING") as protokoll:
            self.neu_starten()
        text = "\n".join(protokoll.output)
        self.assertIn("unplausiblem Zeitstempel", text)
        self.assertIn("NaN", text)
        self.assertEqual(self.anfrage("/api/status")[2]["datensaetze"], 2)

    # ---------- Wiederverbinden nach gelöschten Browserdaten (1.12.0) ----------
    def test_tailscale_konto_wird_gemerkt_und_bekommt_den_schluessel(self):
        # Unbekanntes Konto: nichts
        st, _, d = self.anfrage("/api/kopplung", token=None, kopf=TS_KONTO)
        self.assertEqual((st, d["fehler"]), (403, "unbekannt"))
        st, _, d = self.anfrage("/api/status", token=None, kopf=TS_KONTO)
        self.assertEqual(d["kopplung"], {"konto": False, "passwort": False})
        # Einmal mit Schlüssel über Tailscale angemeldet → gemerkt
        self.assertEqual(self.anfrage("/api/status", kopf=TS_KONTO)[2]["angemeldet"], True)
        st, h, d = self.anfrage("/api/kopplung", token=None, kopf=TS_KONTO)
        self.assertEqual((st, d["token"]), (200, TOKEN))
        self.assertEqual(h.get("Cache-Control"), "no-store")
        self.assertEqual(self.anfrage("/api/status", token=None, kopf=TS_KONTO)[2]["kopplung"]["konto"], True)
        # Anderes Konto und ohne Tailscale (z. B. Home Assistant lokal): nichts
        self.assertEqual(self.anfrage("/api/kopplung", token=None, kopf={"Tailscale-User-Login": "fremd@example.com"})[0], 403)
        self.assertEqual(self.anfrage("/api/kopplung", token=None)[0], 403)
        # Gemerkt in der Datenbank: übersteht einen Neustart
        self.neu_starten()
        self.assertEqual(self.anfrage("/api/kopplung", token=None, kopf=TS_KONTO)[0], 200)

    def test_fremde_seite_bekommt_den_schluessel_nie(self):
        self.anfrage("/api/status", kopf=TS_KONTO)
        for kopf in ({"Origin": "https://boese.example"}, {"Origin": "https://hivewhisper.example"}, {"Sec-Fetch-Site": "cross-site"}):
            st, h, d = self.anfrage("/api/kopplung", token=None, kopf={**TS_KONTO, **kopf})
            self.assertEqual(st, 403, kopf)
            self.assertNotIn("token", d)
        # Die App selbst (gleicher Ursprung)
        host = self.basis.split("//")[1]
        st, _, d = self.anfrage("/api/kopplung", token=None, kopf={**TS_KONTO, "Origin": f"http://{host}", "Sec-Fetch-Site": "same-origin"})
        self.assertEqual(st, 200)

    def test_besitzer_des_servers_und_festgelegte_konten(self):
        self.httpd.kopplung.besitzer = "besitzer@example.com"
        self.assertEqual(self.anfrage("/api/kopplung", token=None, kopf=TS_KONTO)[0], 200)
        self.neu_starten(IMKER_KOPPLUNG_KONTEN="anderer@example.com")
        self.assertEqual(self.anfrage("/api/kopplung", token=None, kopf=TS_KONTO)[0], 403)
        self.assertEqual(self.anfrage("/api/kopplung", token=None, kopf={"Tailscale-User-Login": "Anderer@example.com"})[0], 200)
        self.neu_starten(IMKER_KOPPLUNG_KONTEN="aus")
        self.anfrage("/api/status", kopf=TS_KONTO)
        self.assertEqual(self.anfrage("/api/kopplung", token=None, kopf=TS_KONTO)[0], 403)

    def test_passwort(self):
        # Ohne Schlüssel kein Passwort setzen; zu kurz abgelehnt
        self.assertEqual(self.anfrage("/api/passwort", {"passwort": "geheim123"}, token=None)[0], 401)
        self.assertEqual(self.anfrage("/api/passwort", {"passwort": "kurz"})[0], 400)
        self.assertEqual(self.anfrage("/api/kopplung", {"passwort": "geheim123"}, token=None)[2]["fehler"], "kein_passwort")
        self.assertEqual(self.anfrage("/api/passwort", {"passwort": "Bienen-2026"})[2], {"ok": True, "passwort": True})
        self.assertEqual(self.anfrage("/api/status", token=None)[2]["kopplung"]["passwort"], True)
        # Nur der Hash steht in der Datenbank
        wert = self.httpd.db.conn.execute("SELECT wert FROM meta WHERE schluessel = 'kopplung_passwort'").fetchone()[0]
        self.assertTrue(wert.startswith("scrypt$"))
        self.assertNotIn("Bienen-2026", wert)
        st, _, d = self.anfrage("/api/kopplung", {"passwort": "Bienen-2026"}, token=None)
        self.assertEqual((st, d["token"]), (200, TOKEN))
        self.assertEqual(self.anfrage("/api/kopplung", {"passwort": "falsch"}, token=None)[2]["fehler"], "falsch")
        # Entfernen
        self.anfrage("/api/passwort", {"passwort": None})
        self.assertEqual(self.anfrage("/api/status", token=None)[2]["kopplung"]["passwort"], False)

    def test_passwort_sperre_nach_fehlversuchen(self):
        self.anfrage("/api/passwort", {"passwort": "Bienen-2026"})
        for _ in range(server.KOPPLUNG_FEHLVERSUCHE - 1):
            self.assertEqual(self.anfrage("/api/kopplung", {"passwort": "falsch"}, token=None)[0], 403)
        st, _, d = self.anfrage("/api/kopplung", {"passwort": "falsch"}, token=None)
        self.assertEqual((st, d["fehler"]), (429, "gesperrt"))
        # Auch das richtige Passwort wartet die Sperre ab
        self.assertEqual(self.anfrage("/api/kopplung", {"passwort": "Bienen-2026"}, token=None)[0], 429)

    def test_hash(self):
        h = server.passwort_hash("abc äöü 123")
        self.assertTrue(server.passwort_pruefen("abc äöü 123", h))
        self.assertFalse(server.passwort_pruefen("abc äöü 124", h))
        self.assertFalse(server.passwort_pruefen("x", "kaputt"))


def freier_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class ProzessTest(unittest.TestCase):
    """Server als eigener Prozess wie unter systemd: Beenden und Wiederherstellen."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        tmp = Path(self.tmp.name)
        (tmp / "app").mkdir()
        self.db = tmp / "imker.db"
        self.env = dict(os.environ, IMKER_TOKEN=TOKEN, IMKER_HOST="127.0.0.1", IMKER_PORT=str(freier_port()),
                        IMKER_DB=str(self.db), IMKER_APP_DIR=str(tmp / "app"), IMKER_BACKUP_DIR=str(tmp / "sicherungen"))
        self.basis = f"http://127.0.0.1:{self.env['IMKER_PORT']}"
        self.proc = None

    def tearDown(self):
        if self.proc and self.proc.poll() is None:
            self.proc.kill()
            self.proc.wait()
        self.tmp.cleanup()

    def befehl(self, *args):
        return subprocess.run([sys.executable, str(SERVER_PY), *args], env=self.env, capture_output=True, text=True, timeout=30)

    def starten(self):
        self.proc = subprocess.Popen([sys.executable, str(SERVER_PY)], env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                return self.anfrage("/api/status")
            except OSError:
                time.sleep(0.05)
        self.fail("Server startet nicht")

    def anfrage(self, pfad, daten=None):
        body = json.dumps(daten).encode() if daten is not None else None
        req = urllib.request.Request(self.basis + pfad, data=body, headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=10) as r:
            return json.loads(r.read())

    def schreiben(self, von, bis):
        for i in range(von, bis + 1):
            self.anfrage("/api/sync", {"seit": 0, "aenderungen": [{"sammlung": "voelker", "datensatz": {"id": f"v{i}", "geaendert": i, "t": "x" * 3000}}]})

    def test_sigterm_schliesst_datenbank_sauber(self):
        self.starten()
        self.schreiben(1, 60)
        wal = Path(f"{self.db}-wal")
        self.assertGreater(wal.stat().st_size, 0)
        self.proc.send_signal(signal.SIGTERM)
        self.assertEqual(self.proc.wait(timeout=10), 0)
        self.assertTrue(not wal.exists() or wal.stat().st_size == 0)
        with closing(sqlite3.connect(str(self.db))) as c:
            self.assertEqual(c.execute("SELECT COUNT(*) FROM datensaetze").fetchone()[0], 60)

    def test_wiederherstellen_trotz_liegengebliebener_wal(self):
        kennung_alt = self.starten()["kennung"]
        self.schreiben(1, 20)
        self.assertEqual(self.befehl("sicherung").returncode, 0)
        sicherung = next(Path(self.env["IMKER_BACKUP_DIR"]).glob("imker-*.db"))
        # umask 077: Datenbank und Sicherungen nur für den Dienst lesbar
        for datei in (sicherung, sicherung.with_suffix(".json"), self.db):
            self.assertEqual(stat.S_IMODE(datei.stat().st_mode), 0o600, datei)
        self.schreiben(21, 60)
        self.proc.kill()  # harter Abbruch: die WAL bleibt liegen
        self.proc.wait()
        self.assertGreater(Path(f"{self.db}-wal").stat().st_size, 0)
        r = self.befehl("wiederherstellen", str(sicherung))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse(Path(f"{self.db}-wal").exists())
        vorher = list(Path(self.env["IMKER_BACKUP_DIR"]).glob("vor-wiederherstellung-*.db"))
        self.assertEqual(len(vorher), 1)
        with closing(sqlite3.connect(str(vorher[0]))) as c:
            self.assertEqual(c.execute("SELECT COUNT(*) FROM datensaetze").fetchone()[0], 60)
        status = self.starten()
        self.assertEqual(status["datensaetze"], 20)
        self.assertEqual(status["seq"], 20)
        self.assertNotEqual(status["kennung"], kennung_alt)
        self.assertEqual(self.anfrage("/api/sync", {"seit": 0})["kennung"], status["kennung"])

    def test_wiederherstellen_prueft_die_datei(self):
        kaputt = Path(self.tmp.name) / "kaputt.db"
        kaputt.write_bytes(b"keine Datenbank")
        r = self.befehl("wiederherstellen", str(kaputt))
        self.assertNotEqual(r.returncode, 0)
        self.assertNotEqual(self.befehl("wiederherstellen", str(Path(self.tmp.name) / "fehlt.db")).returncode, 0)
        self.assertNotEqual(self.befehl("wiederherstellen").returncode, 0)
        self.assertFalse(self.db.exists())


if __name__ == "__main__":
    unittest.main()
