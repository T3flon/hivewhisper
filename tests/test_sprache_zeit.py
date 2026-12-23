"""Zeitlimits der Spracherkennung: die App wartet länger, als der Server höchstens braucht."""

import re
import sys
import unittest
from pathlib import Path

WURZEL = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(WURZEL / "pi-server"))
import server  # noqa: E402


class ZeitlimitTest(unittest.TestCase):
    def test_app_wartet_laenger_als_der_pi(self):
        js = (WURZEL / "imker-app" / "js" / "sprache.js").read_text(encoding="utf-8")
        m = re.search(r"export const PI_ERKENNEN_MS = (\d+) \* 60 \* 1000;", js)
        self.assertIsNotNone(m, "PI_ERKENNEN_MS nicht gefunden")
        app_s = int(m.group(1)) * 60
        # Dazu kommt das Hochladen (bis 15 MB): mindestens eine Minute Abstand
        self.assertGreaterEqual(app_s, server.FFMPEG_TIMEOUT + server.STT_TIMEOUT + 60)


if __name__ == "__main__":
    unittest.main()
