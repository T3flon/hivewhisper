"""Tests für englische Aufnahmen und Texte auf dem Server.

Aufruf: python3 -m unittest discover -s tests -p 'test_*.py'
"""

import datetime as dt
import json
import sys
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "pi-server"))
import server  # noqa: E402

SCHEMA = json.loads((REPO / "imker-app" / "ki-schema.json").read_text(encoding="utf-8"))
VOELKER = [{"id": f"v{n}", "nummer": str(n), "name": None, "aktiv": True, "stand": None} for n in range(1, 6)]


def anfrage(text, **extra):
    return server.ki_anfrage_pruefen({"text": text, "heute": "2026-12-23", "kontextVolk": None, "voelker": VOELKER, "staende": [], **extra})


def eintrag(beleg, typ, volk_ids, felder, datum=None):
    return {"beleg": beleg, "typ": typ, "volkIds": volk_ids, "datum": datum, "felder": felder}


class EnglischTest(unittest.TestCase):
    def test_aufnahme_mit_sprache(self):
        self.assertTrue(server.ist_englisch("audio/webm;codecs=opus;lang=en"))
        self.assertTrue(server.ist_englisch("audio/mp4; lang=en"))
        self.assertFalse(server.ist_englisch("audio/webm;codecs=opus"))
        self.assertEqual(server.befehl_englisch(["whisper-cli", "-l", "de", "-f", "de"]), ["whisper-cli", "-l", "en", "-f", "de"])

    def test_vokabular_und_hoerfehler(self):
        k = type("K", (), {"stt_prompt": server.STT_PROMPT})()
        self.assertEqual(server.stt_prompt(k, ["whisper-cli"], True), server.STT_PROMPT_EN)
        self.assertEqual(server.stt_prompt(k, ["whisper-cli"]), server.STT_PROMPT)
        k.stt_prompt = ""
        self.assertEqual(server.stt_prompt(k, ["whisper-cli"], True), "")
        self.assertEqual(server.hoerfehler_berichtigen("Capped broad, queen sells, made a nuke", True), "Capped brood, queen cells, made a nuc")
        self.assertEqual(server.hoerfehler_berichtigen("capped broad"), "capped broad")

    def test_prompt_nur_bei_englisch_ergaenzt(self):
        fest = server.ki_systemprompt_fest(SCHEMA)
        deutsch, englisch = server.ki_systemprompt(fest, anfrage("x")), server.ki_systemprompt(fest, anfrage("x", sprache="en"))
        self.assertNotIn(server.KI_ENGLISCH, deutsch)
        self.assertEqual(englisch, f"{deutsch}\n\n{server.KI_ENGLISCH}")
        self.assertIn(server.KI_PFUND, server.ki_systemprompt(fest, anfrage("weighs 70 pounds", sprache="en")))

    def test_belege_auf_englisch(self):
        a = anfrage("Colony 5 weighs 30 kilos, all colonies except colony 3 fed 5 kilos", sprache="en")
        gut, unklar, _ = server.ki_pruefen(SCHEMA, {"eintraege": [
            eintrag("Colony 5 weighs 30 kilos", "gewicht", ["v4"], {"kg": 30}),
            eintrag("all colonies except colony 3 fed 5 kilos", "fuetterung", ["v1", "v3"], {"menge": 5}),
            eintrag("all colonies except colony 3 fed 5 kilos", "fuetterung", ["v1", "v2"], {"menge": 5})], "unklar": []}, a)
        self.assertEqual([e["volkIds"] for e in gut], [["v1", "v2"]])
        self.assertIn("Colony 5 weighs 30 kilos", unklar)

    def test_praeparat_und_wochentag(self):
        # Ein deutsches Präparat aus einem englischen Wirkstoff wäre geraten: die App fragt nach
        self.assertFalse(server._im_diktat("Ameisensäure 60 %", "treated with formic acid", True))
        self.assertFalse(server._im_diktat("Oxuvar", "treated with oxalic acid", True))
        mittwoch = dt.date(2026, 12, 23)
        self.assertEqual(server._ki_wochentag_berichtigen("2026-12-20", "on Monday", mittwoch), "2026-12-21")
        self.assertEqual(server._ki_wochentag_berichtigen("2026-12-20", "next Monday", mittwoch), "2026-12-20")

    def test_diktat_behaelt_sprache(self):
        d = {"sprachtext": "Colony 1 capped broad", "datum": "2026-12-23", "sprache": "en"}
        a = server.diktat_anfrage(d, [{"id": "v1", "nummer": "1"}], [])
        self.assertEqual((a["sprache"], a["text"]), ("en", "Colony 1 capped brood"))
        self.assertNotIn("sprache", server.diktat_anfrage({**d, "sprache": None}, [{"id": "v1", "nummer": "1"}], []))


if __name__ == "__main__":
    unittest.main()
