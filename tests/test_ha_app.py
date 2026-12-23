"""Home-Assistant-App (hivewhisper/): Ablauf der Tailscale-Anmeldung und Angaben, die an mehreren Stellen stehen."""

import datetime as dt
import importlib.util
import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

WURZEL = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("ha_start", WURZEL / "hivewhisper/start.py")
start = importlib.util.module_from_spec(spec)
spec.loader.exec_module(start)

ANMELDEN = "https://login.tailscale.com/a/abc123"
HTTPS = "https://login.tailscale.com/f/serve?node=n1"
LAEUFT = {"BackendState": "Running", "CertDomains": ["hivewhisper.beispiel.ts.net"],
          "Self": {"DNSName": "hivewhisper.beispiel.ts.net.", "KeyExpiry": "2027-06-21T10:00:00Z"}}


class Ende:
    """Lässt die Schleife genau so oft laufen, wie es Schritte gibt."""

    def __init__(self, schritte):
        self.rest = schritte

    def is_set(self):
        return self.rest <= 0

    def wait(self, sekunden=0):
        if sekunden != 2:  # die kurze Pause nach dem Start von tailscaled zählt nicht
            self.rest -= 1
        return self.is_set()


class Anmeldung(unittest.TestCase):
    def ablauf(self, status, serve=(0, ""), vorher_verbunden=False):
        with tempfile.TemporaryDirectory() as tmp:
            daten = Path(tmp)
            if vorher_verbunden:
                (daten / "verbunden").touch()
            server, prozess = mock.Mock(), mock.Mock()
            prozess.poll.return_value = None
            start.stand.update(tailscale="startet", link=None, adresse=None, ablauf=None)
            befehle = []

            def ts(*args, **_):
                befehle.append(args)
                return serve

            with mock.patch.multiple(start, DATEN=daten, SOCKEL=str(daten / "s/t.sock"), ende=Ende(len(status)), ts=ts,
                                     ordner=lambda p, _: (p.mkdir(parents=True, exist_ok=True), p)[1],
                                     ts_status=mock.Mock(side_effect=status)), \
                    mock.patch.object(start.subprocess, "Popen", return_value=prozess), self.assertLogs("hivewhisper"):
                start.log.info("Test")
                start.tailscale(server)
            return dict(start.stand), server, befehle

    def test_erste_anmeldung(self):
        stand, server, _ = self.ablauf([{"BackendState": "NeedsLogin", "AuthURL": ANMELDEN}])
        self.assertEqual((stand["tailscale"], stand["link"]), ("anmelden", ANMELDEN))
        server.neu_starten.assert_not_called()

    def test_verbunden(self):
        stand, server, befehle = self.ablauf([{"BackendState": "NeedsLogin", "AuthURL": ANMELDEN}, LAEUFT, LAEUFT])
        self.assertEqual((stand["tailscale"], stand["link"], stand["adresse"]), ("verbunden", None, "https://hivewhisper.beispiel.ts.net/"))
        self.assertEqual(stand["ablauf"], "2027-06-21")
        server.neu_starten.assert_called_once()  # damit der Server den Besitzer erkennt
        self.assertEqual(befehle, [("serve", "--bg", "--yes", "http://127.0.0.1:8080")])

    def test_https_fehlt(self):
        stand, _, _ = self.ablauf([LAEUFT], serve=(None, f"Serve is not enabled on your tailnet.\nTo enable, visit:\n\n\t{HTTPS}\n"))
        self.assertEqual((stand["tailscale"], stand["link"], stand["adresse"]), ("https_fehlt", HTTPS, None))

    def test_ohne_zertifikat_nicht_fertig(self):
        stand, _, _ = self.ablauf([{**LAEUFT, "CertDomains": None}])
        self.assertEqual(stand["tailscale"], "https_fehlt")

    def test_erneute_anmeldung_nur_im_protokoll(self):
        stand, _, _ = self.ablauf([{"BackendState": "NeedsLogin", "AuthURL": ANMELDEN}], vorher_verbunden=True)
        self.assertEqual(stand["tailscale"], "anmelden_protokoll")

    def test_fremder_link(self):
        stand, _, _ = self.ablauf([{"BackendState": "NeedsLogin", "AuthURL": "https://example.com/a/1"}])
        self.assertIsNone(stand["link"])

    def test_nie_funnel(self):
        for datei in ("start.py", "Dockerfile", "config.yaml"):
            self.assertNotRegex((WURZEL / "hivewhisper" / datei).read_text(encoding="utf-8"), r"[\"']funnel")


class Angaben(unittest.TestCase):
    def test_version_ueberall_gleich(self):
        app = re.search(r'^version: "(.+)"$', (WURZEL / "hivewhisper/config.yaml").read_text(encoding="utf-8"), re.M)[1]
        self.assertEqual(json.loads((WURZEL / "custom_components/hivewhisper/manifest.json").read_text(encoding="utf-8"))["version"], app)
        self.assertIn(f"## {app}\n", (WURZEL / "hivewhisper/CHANGELOG.md").read_text(encoding="utf-8"))
        self.assertRegex((WURZEL / "imker-app/js/app.js").read_text(encoding="utf-8"), rf"VERSION = '{re.escape(app)}")

    def test_whisper_wie_installskript(self):
        skript = (WURZEL / "pi-server/whisper-installieren.sh").read_text(encoding="utf-8")
        docker = (WURZEL / "hivewhisper/Dockerfile").read_text(encoding="utf-8")
        for name in ("WHISPER_VERSION", "WHISPER_COMMIT"):
            self.assertIn(f"ARG {name}={re.search(rf'^{name}=(.+)$', skript, re.M)[1]}\n", docker)
        self.assertIn(f"MODELL_STAND={start.MODELL_STAND}\n", skript)
        for modell, summe in start.MODELLE.items():
            self.assertIn(f"{modell}) MODELL_SHA256={summe} ;;", skript)

    def test_naechste_sicherung(self):
        self.assertEqual(start.naechste_sicherung(dt.datetime(2026, 12, 31, 3, 15)), dt.datetime(2027, 1, 1, 3, 15))
        self.assertEqual(start.naechste_sicherung(dt.datetime(2026, 12, 31, 1, 0)), dt.datetime(2026, 12, 31, 3, 15))


if __name__ == "__main__":
    unittest.main()
