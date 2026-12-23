"""Übersicht für Home Assistant (GET /api/uebersicht). Vergleicht die Hinweise mit der Web-App (logik.js, volkaktionen.js)."""

import json
import random
import shutil
import subprocess
import unittest
from pathlib import Path

from test_server import TOKEN, ServerTest as _Basis, server

WURZEL = Path(__file__).resolve().parent.parent
LESE = "nur-lesen-schluessel-1234567890-abcdefgh"

JS = """
import { readFileSync } from 'node:fs';
const { alleEmpfehlungen, varroaBewertung } = await import(process.argv[1] + '/logik.js');
const { rueckstellungenAusDatensaetzen, zurueckgestellteFiltern } = await import(process.argv[1] + '/volkaktionen.js');
const faelle = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify(faelle.map(({ heute, daten: d }) => {
  const lebt = (l) => l.filter((r) => !r.geloescht);
  const v = lebt(d.voelker); const auf = lebt(d.aufgaben);
  const betrieb = { einfuetterungZiel: 15, ...(lebt(d.einstellungen).find((r) => r.id === 'betrieb') || {}) };
  const emp = alleEmpfehlungen(v.filter((x) => !x.status || x.status === 'aktiv'), lebt(d.eintraege), heute, betrieb, v);
  const offen = (id) => { const a = auf.find((x) => x.id === id); return Boolean(a && !a.erledigt); };
  return {
    hinweise: zurueckgestellteFiltern(emp, rueckstellungenAusDatensaetzen(d.einstellungen), heute, offen).map((e) => [e.id, e.volkId, e.stufe, e.titel]),
    varroa: lebt(d.eintraege).filter((e) => e.typ === 'varroa').map((e) => { const b = varroaBewertung(e); return [b.wert, b.einheit, b.stufe]; }),
  };
})));
"""


def zufallsfall(r: random.Random) -> dict:
    jahr = r.choice([2026, 2027])
    heute = server.dt.date(jahr, 1, 1) + server.dt.timedelta(days=r.randrange(365))
    tag = lambda bis: (heute - server.dt.timedelta(days=r.randrange(-3, bis))).isoformat()  # noqa: E731
    voelker, eintraege, einstellungen = [], [], []
    for i in range(r.randrange(1, 5)):
        status = r.choice([None, "aktiv", "aktiv", "aufgeloest", "vereinigt", "abgeschwaermt"])
        v = {"id": f"v{i}", "geaendert": 1_750_000_000_000 + r.randrange(10**10), "nummer": str(i + 1), "status": status,
             "koenigin": r.choice([None, {}, {"jahr": r.randrange(2020, 2028)}, {"jahr": "2023"}])}
        if r.random() < .5:
            v["gegruendet"] = tag(700)
        if r.random() < .5:
            v["erstellt"] = 1_750_000_000_000 + r.randrange(10**10)
        if status not in (None, "aktiv") and r.random() < .5:
            v["statusDatum"] = tag(500)
        if r.random() < .2:
            v["faulbrutGemeldet"] = tag(90)
        voelker.append(v)
        for _ in range(r.randrange(0, 9)):
            e = {"id": f"e{len(eintraege)}", "geaendert": 1, "erstellt": r.randrange(5), "volkId": v["id"], "datum": tag(r.choice([10, 30, 90, 300])),
                 "typ": r.choice(["durchsicht", "durchsicht", "varroa", "varroa", "behandlung", "fuetterung", "abgang", "notiz"])}
            if e["typ"] == "durchsicht":
                for f in ("weiselrichtig", "koeniginGesehen", "stifte", "offeneBrut"):
                    if r.random() < .8:
                        e[f] = r.choice([True, False, False])
                e.update(weiselzellen=r.choice([None, "keine", "naepfchen", "bestiftet", "offen", "verdeckelt"]), futter=r.choice([None, "knapp", "reichlich"]),
                         platz=r.choice(["eng", "ausreichend"]), brutbild=r.choice([None, "lueckig", "geschlossen"]),
                         massnahmen=r.sample(["honigraum_auf", "erweitert", "zwischenableger", "weiselzellen_gebrochen", "eingeengt"], r.randrange(3)),
                         krankheit=r.sample(["kalkbrut", "kalkbrut_", "faulbrut_verdacht", "drohnenbruetig", "raeuberei", "verkrueppelte_fluegel"], r.randrange(4)))
                if r.random() < .1:
                    e["faulbrutAusgeraeumt"] = True
            elif e["typ"] == "varroa":
                e.update(methode=r.choice([None, "gemuell", "puderzucker", "auswaschen", "nachbehandlung"]), milben=r.choice([None, "", 0, 1, 2, 5, 14, 15, 30, 31, 99, 149, 301]),
                         tage=r.choice([None, 0, 1, 2, 3, 7, 20]), gramm=r.choice([None, 30, 50, 49]))
            elif e["typ"] == "behandlung":
                e.update(art=r.choice(["arzneimittel", "biotechnisch"]), verfahren=r.choice([None, "brutpause", "drohnenbrut", "kunstschwarm"]))
            elif e["typ"] == "fuetterung":
                e["menge"] = r.choice([None, 2.5, 8, 15])
            elif e["typ"] == "notiz":
                e["text"] = r.choice(["Status geändert: x", "sonst"])
            if r.random() < .05:
                e["geloescht"] = True
            eintraege.append(e)
    aufgaben = [{"id": f"a{i}", "geaendert": 1, "titel": "x", "erledigt": r.random() < .5} for i in range(3)]
    if r.random() < .5:
        einstellungen.append({"id": "betrieb", "geaendert": 1, "einfuetterungZiel": r.choice([0, 10, "12"]), "tskGemeldet": r.choice([None, 2026, 2027])})
    ids = ["varroa", "restentmilbung", "durchsicht", "varroa-kontrolle", "tsk-meldung", "schwarmkontrolle", "futter"]
    if r.random() < .3:
        einstellungen.append({"id": "zurueckgestellt", "geaendert": 5, "liste": {f"{r.choice(ids)}|v0": r.choice([tag(20), {"bis": tag(3), "stufe": "warnung"}])}})
    for _ in range(r.randrange(4)):
        einstellungen.append({"id": f"zurueckgestellt|{r.choice(ids)}|{r.choice(['v0', 'v1', 'null'])}", "geaendert": r.randrange(10), "geloescht": r.random() < .2,
                              "stufe": r.choice(["hinweis", "warnung", "dringend"]), **r.choice([{"bis": tag(3)}, {"aufgabe": f"a{r.randrange(4)}"}])})
    # Je Kennung ein Datensatz wie in der Datenbank
    einstellungen = list({e["id"]: e for e in einstellungen}.values())
    return {"heute": heute.isoformat(), "daten": {"voelker": voelker, "eintraege": eintraege, "aufgaben": aufgaben, "einstellungen": einstellungen}}


class GleicheRegelnWieApp(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node fehlt")
    def test_hinweise_und_ampel(self):
        r = random.Random(20261223)
        faelle = [zufallsfall(r) for _ in range(4000)]
        lauf = subprocess.run(["node", "--input-type=module", "-e", JS, (WURZEL / "imker-app" / "js").as_uri()],
                              input=json.dumps(faelle), capture_output=True, text=True, timeout=120)
        self.assertEqual(lauf.returncode, 0, lauf.stderr)
        gesehen = set()
        for fall, js in zip(faelle, json.loads(lauf.stdout), strict=True):
            d = {s: [x for x in l if not x.get("geloescht")] for s, l in fall["daten"].items()}
            je_volk = {}
            for e in server._neueste_zuerst(d["eintraege"]):
                je_volk.setdefault(e["volkId"], []).append(e)
            py = server.hinweise_liste(d["voelker"], je_volk, d["aufgaben"], fall["daten"]["einstellungen"], fall["heute"])
            self.assertEqual([[h["id"], h["volkId"], h["stufe"], h["titel"]] for h in py], js["hinweise"], fall)
            ampel = [server.varroa_bewertung(e) for e in d["eintraege"] if e["typ"] == "varroa"]
            self.assertEqual([[b["wert"], b["einheit"], b["stufe"]] for b in ampel], js["varroa"], fall)
            gesehen |= {h["id"] for h in py}
        self.assertGreaterEqual(len(gesehen), 20, gesehen)  # der Vergleich trifft (fast) alle Hinweisarten


class UebersichtTest(_Basis):
    # Nur die eigenen Tests, nicht die geerbten
    def starten(self, env):
        super().starten({**env, "IMKER_LESE_TOKEN": LESE})

    def test_leseschluessel_oeffnet_nur_die_uebersicht(self):
        self.assertEqual(self.anfrage("/api/uebersicht", token=LESE)[0], 200)
        self.assertEqual(self.anfrage("/api/uebersicht", token=TOKEN)[0], 200)
        for token in (None, "falsch-falsch-falsch", LESE + "x"):
            self.assertEqual(self.anfrage("/api/uebersicht", token=token)[0], 401)
        self.assertEqual(self.anfrage("/api/uebersicht", daten={}, token=LESE)[0], 401)
        for pfad in ("/api/export", "/api/erinnerungen"):
            self.assertEqual(self.anfrage(pfad, token=LESE)[0], 401)
        self.assertEqual(self.anfrage("/api/sync", daten={"seit": 0, "aenderungen": []}, token=LESE)[0], 401)
        self.assertEqual(self.anfrage("/api/passwort", daten={"passwort": None}, token=LESE)[0], 401)
        self.assertFalse(self.anfrage("/api/status", token=LESE)[2]["angemeldet"])

    def test_inhalt(self):
        d = [("staende", {"id": "s", "name": "Garten", "lage": "51.96, 7.63", "notiz": "geheim"}),
             ("voelker", {"id": "a", "nummer": "2", "name": "Berta", "standId": "s", "notiz": "geheim"}),
             ("voelker", {"id": "b", "nummer": "10"}), ("voelker", {"id": "d", "nummer": "3"}), ("voelker", {"id": "c", "nummer": "1", "status": "verkauft"}),
             ("eintraege", {"id": "1", "typ": "gewicht", "volkId": "a", "datum": "2026-10-01", "kg": 38.5}),
             ("eintraege", {"id": "2", "typ": "gewicht", "volkId": "a", "datum": "2026-11-01", "kg": 37}),
             ("eintraege", {"id": "3", "typ": "durchsicht", "volkId": "a", "datum": "2026-09-10", "notiz": "geheim"}),
             ("eintraege", {"id": "4", "typ": "varroa", "volkId": "a", "datum": "2026-12-20", "milben": 3, "tage": 3}),
             ("eintraege", {"id": "5", "typ": "ernte", "volkId": "a", "datum": "2026-06-20", "menge": 18.5}),
             ("eintraege", {"id": "6", "typ": "gewicht", "volkId": "b", "datum": "kaputt", "kg": 1}),
             ("aufgaben", {"id": "1", "titel": "Wiegen", "faellig": "2026-12-20", "volkIds": ["a", "b"]}),
             ("aufgaben", {"id": "2", "titel": "Füttern", "faellig": "2026-12-28", "volkIds": ["a", "b", "d"]}),
             ("aufgaben", {"id": "3", "titel": "Rähmchen", "faellig": None}), ("aufgaben", {"id": "4", "titel": "weg", "erledigt": True})]
        roh = {}
        for s, r in d:
            roh.setdefault(s, []).append({"geaendert": 1, **r})
        u = server.uebersicht(roh, "2026-12-23")
        self.assertEqual([v["nummer"] for v in u["voelker"]], ["2", "3", "10"])
        berta = u["voelker"][0]
        self.assertEqual((berta["name"], berta["stand"], berta["durchsicht"]), ("Berta", "Garten", "2026-09-10"))
        self.assertEqual(berta["gewicht"], {"datum": "2026-11-01", "kg": 37.0})
        self.assertEqual([g["kg"] for g in berta["gewichte"]], [38.5, 37.0])
        self.assertEqual(berta["varroa"], {"wert": 1.0, "einheit": "Milben/Tag", "stufe": "rot", "datum": "2026-12-20"})
        self.assertEqual([(a["datum"], a["text"]) for a in u["aufgaben"]],
                         [("2026-12-20", "Völker 2, 10: Wiegen"), ("2026-12-28", "Alle 3 Völker: Füttern"), (None, "Rähmchen")])
        self.assertIn({"stufe": "hinweis", "text": "Völker 3, 10: Restentmilbung prüfen"}, u["hinweise"])
        self.assertEqual(u["jahr"], {"honig_kg": 18.5, "futter_kg": 0.0})
        self.assertNotIn("geheim", json.dumps(u))
        self.assertNotIn("51.96", json.dumps(u))

    def test_leer_und_kurzer_schluessel(self):
        self.assertEqual(self.anfrage("/api/uebersicht", token=LESE)[2]["voelker"], [])
        self.assertEqual(server.Konfig({"IMKER_TOKEN": TOKEN, "IMKER_LESE_TOKEN": "kurz"}).lese_token, "")
        self.assertEqual(server.Konfig({"IMKER_TOKEN": TOKEN, "IMKER_LESE_TOKEN": TOKEN}).lese_token, "")


# Geerbte Tests aus test_server nicht doppelt ausführen
for _n in [n for n in dir(_Basis) if n.startswith("test_")]:
    setattr(UebersichtTest, _n, None)
del _Basis

if __name__ == "__main__":
    unittest.main()
