"""Fotos an Einträgen: abgeben, abholen, sichern, wiederherstellen, aufräumen"""

import os
import time
import urllib.error
import urllib.request
from unittest import mock

from test_server import TOKEN, ServerTest as _Basis, server

JPEG = b"\xff\xd8\xff\xe0" + b"x" * 500 + b"\xff\xd9"
ID = "0b9f6f0e-1111-4222-8333-444455556666"


class FotoTest(_Basis):
    def foto(self, fid=ID, daten=None, token=TOKEN):
        req = urllib.request.Request(f"{self.basis}/api/foto/{fid}", data=daten,
                                     headers={"Authorization": f"Bearer {token}", "Content-Type": "image/jpeg"})
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status, r.read(), r.headers.get("Content-Type")
        except urllib.error.HTTPError as err:
            return err.code, err.read(), None

    def eintrag(self, fotos, geaendert, **mehr):
        r = {"id": "e1", "typ": "notiz", "datum": "2026-12-01", "geaendert": geaendert, "fotos": fotos, **mehr}
        self.httpd.db.uebernehmen([("eintraege", r, server.json_text(r))])

    def test_abgeben_und_abholen(self):
        self.assertEqual(self.foto()[0], 404)
        self.assertEqual(self.foto(daten=JPEG)[0], 200)
        self.assertEqual(self.foto(), (200, JPEG, "image/jpeg"))
        # Ein Foto ändert sich nie: das zweite Mal bleibt das erste Bild
        self.assertEqual(self.foto(daten=JPEG[:4] + b"anders\xff\xd9")[0], 200)
        self.assertEqual(self.foto()[1], JPEG)
        datei = self.k.foto_dir / f"{ID}.jpg"
        self.assertEqual(datei.stat().st_mode & 0o077, 0)

    def test_abgelehnt(self):
        self.assertEqual(self.foto(token="falsch" * 8)[0], 401)
        self.assertEqual(self.foto(daten=JPEG, token="falsch" * 8)[0], 401)
        self.assertEqual(self.foto(daten=b"<html></html>")[0], 415)
        self.assertEqual(self.foto(daten=JPEG[:-2])[0], 415)
        for fid in ("..%2f..%2fimker", "../imker.db", "kurz", "a" * 81, "abcdefgh.jpg"):
            self.assertEqual(self.foto(fid)[0], 404, fid)
        self.assertEqual(self.roh(f"POST /api/foto/{ID} HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {TOKEN}\r\nContent-Length: {server.MAX_FOTO + 1}\r\nConnection: close\r\n\r\n".encode()).split(b" ")[1], b"413")
        self.assertFalse(self.k.foto_dir.exists())

    def test_sichern_und_wiederherstellen(self):
        self.foto(daten=JPEG)
        self.eintrag([ID], 1000)
        sicherung = server.sicherung_erstellen(self.k, self.httpd.db)
        self.assertEqual((self.k.backup_dir / "fotos" / f"{ID}.jpg").read_bytes(), JPEG)
        self.httpd.shutdown()
        self.httpd.server_close()
        (self.k.foto_dir / f"{ID}.jpg").unlink()
        with mock.patch.object(server, "port_belegt", return_value=False):
            server.wiederherstellen(self.k, sicherung)
        self.assertEqual((self.k.foto_dir / f"{ID}.jpg").read_bytes(), JPEG)

    def test_aufraeumen_erst_nach_der_frist(self):
        self.foto(daten=JPEG)
        self.eintrag([ID], 1000)
        bild, marke = self.k.foto_dir / f"{ID}.jpg", self.k.foto_dir / f"{ID}.weg"
        kopie = self.k.backup_dir / "fotos" / f"{ID}.jpg"
        server.sicherung_erstellen(self.k, self.httpd.db)
        self.assertFalse(marke.exists())
        self.eintrag([ID], 2000, geloescht=True)
        server.fotos_aufraeumen(self.k, self.httpd.db)
        self.assertTrue(marke.exists() and bild.exists())
        # Wiederhergestellt: die Frist beginnt von vorn
        self.eintrag([ID], 3000)
        server.fotos_aufraeumen(self.k, self.httpd.db)
        self.assertFalse(marke.exists())
        self.eintrag([ID], 4000, geloescht=True)
        server.fotos_aufraeumen(self.k, self.httpd.db)
        alt = time.time() - (server.FOTO_GNADE_TAGE + 1) * 86400
        os.utime(marke, (alt, alt))
        self.assertEqual(server.fotos_aufraeumen(self.k, self.httpd.db), 1)
        self.assertFalse(bild.exists() or marke.exists() or kopie.exists())


# Nur die eigenen Tests, nicht die geerbten
for _name in [n for n in dir(_Basis) if n.startswith("test")]:
    setattr(FotoTest, _name, None)
del _Basis
