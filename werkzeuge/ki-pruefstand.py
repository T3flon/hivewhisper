#!/usr/bin/env python3
"""Prüfstand für die KI-Deutung: deutet die Testdiktate aus ki-pruefstand.json mit dem echten llama-server und
bewertet das Ergebnis automatisch (richtige Einträge je Volk, überflüssige Einträge, Rückfragen, Dauer).

Aufruf auf dem Server (liest den Schlüssel der KI, gibt ihn nicht aus):
  sudo python3 -I werkzeuge/ki-pruefstand.py [--modus schnell|gruendlich] [--saetze 1,5,8] [--aus ergebnis.json]

Der Prüfstand benutzt server.py aus demselben Checkout (Prompt, Prüfung, Hörfehler) und die Einstellungen aus
/etc/imker-app/imker.env (Adresse, Modell, Kontext). Er schreibt nichts in die Datenbank der App.
"""

import argparse
import datetime as dt
import json
import sys
import tempfile
import time
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path.insert(0, str(HIER.parent / "pi-server"))
import server  # noqa: E402

ENV = Path("/etc/imker-app/imker.env")
SCHLUESSEL = Path("/etc/imker-ki/api-key")


def env_lesen() -> dict:
    werte = {}
    try:
        text = ENV.read_text(encoding="utf-8")
    except OSError:  # ohne sudo nicht lesbar: dann nur mit --url
        return werte
    for zeile in text.splitlines():
        if "=" in zeile and not zeile.lstrip().startswith("#"):
            name, wert = zeile.split("=", 1)
            werte[name.strip()] = wert.strip()
    return werte


def gleich(soll, ist) -> bool:
    if isinstance(soll, bool) or isinstance(ist, bool):
        return soll is ist
    if isinstance(soll, (int, float)) and isinstance(ist, (int, float)):
        return abs(soll - ist) < 0.051
    if isinstance(soll, list) and isinstance(ist, list):
        return set(soll) <= set(ist)
    if isinstance(soll, str) and isinstance(ist, str):
        return soll.strip().lower() == ist.strip().lower()
    return soll == ist


def je_volk(eintraege, nummer, heute):
    """Einträge in (Volk, Typ) aufteilen – „Volk 3 und 4“ als ein Eintrag oder zwei zählt gleich."""
    aus = []
    for e in eintraege:
        for v in e.get("volkIds") or [None]:
            datum = e.get("datum") or (None if e["typ"] == "aufgabe" else heute)
            aus.append({"volk": nummer.get(v, v), "typ": e["typ"], "felder": e.get("felder") or {}, "datum": datum})
    return aus


def bewerten(satz, ergebnis, nummer, heute):
    soll = []
    for e in satz["erwartet"]:
        for v in e["voelker"]:
            soll.append({"volk": v, "typ": e["typ"], "felder": e["felder"], "datum": e.get("datum") or (None if e["typ"] == "aufgabe" else heute)})
    ist = je_volk(ergebnis["eintraege"], nummer, heute)
    richtig, fehler, benutzt = 0, [], set()
    for s in soll:
        kandidaten = [i for i, x in enumerate(ist) if i not in benutzt and x["volk"] == s["volk"] and x["typ"] == s["typ"]]
        treffer = next((i for i in kandidaten if all(gleich(w, ist[i]["felder"].get(k)) for k, w in s["felder"].items())
                        and (s["typ"] == "aufgabe" or ist[i]["datum"] == s["datum"])), None)
        if treffer is not None:
            benutzt.add(treffer)
            richtig += 1
        elif kandidaten:
            benutzt.add(kandidaten[0])
            x = ist[kandidaten[0]]
            falsch = {k: x["felder"].get(k) for k, w in s["felder"].items() if not gleich(w, x["felder"].get(k))}
            fehler.append(f"Volk {s['volk']} {s['typ']}: {json.dumps(falsch, ensure_ascii=False)}"
                          + (f" Datum {x['datum']} statt {s['datum']}" if x["datum"] != s["datum"] and s["typ"] != "aufgabe" else ""))
        elif not satz.get("darf_fehlen"):
            fehler.append(f"Volk {s['volk']} {s['typ']}: fehlt")
    extra = [x for i, x in enumerate(ist) if i not in benutzt and not satz.get(f"{x['typ']}_ok")]
    fehler += [f"zusätzlich: Volk {x['volk']} {x['typ']} {json.dumps(x['felder'], ensure_ascii=False)[:80]}" for x in extra]
    frage_soll = set(satz.get("rueckfragen", []))
    frage_ist = {q["feld"] for q in ergebnis.get("rueckfragen", [])}
    if satz.get("unklar") and not ergebnis.get("unklar"):
        fehler.append("unklar erwartet")
    return {"soll": len(soll), "richtig": richtig, "extra": len(extra), "fehler": fehler,
            "fragen_soll": len(frage_soll), "fragen_richtig": len(frage_soll & frage_ist), "fragen_unnoetig": len(frage_ist - frage_soll)}


def main():
    a = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    a.add_argument("--modus", choices=["schnell", "gruendlich"], default="gruendlich")
    a.add_argument("--saetze", default="")
    a.add_argument("--aus", default="")
    a.add_argument("--timeout", type=float, default=900)
    a.add_argument("--url", default="", help="andere Test-KI, z. B. http://127.0.0.1:8092 (sonst aus imker.env)")
    a.add_argument("--ohne-schluessel", action="store_true", help="Test-KI ohne API-Schlüssel")
    args = a.parse_args()
    daten = json.loads((HIER / "ki-pruefstand.json").read_text(encoding="utf-8"))
    env = env_lesen()
    k = server.Konfig({"IMKER_TOKEN": "x" * 40, "IMKER_DB": str(Path(tempfile.mkdtemp()) / "leer.db"),
                       "IMKER_APP_DIR": str(HIER.parent / "imker-app"), "IMKER_KI_URL": args.url or env.get("IMKER_KI_URL", ""),
                       "IMKER_KI_MODELL": env.get("IMKER_KI_MODELL", ""), "IMKER_KI_KONTEXT": env.get("IMKER_KI_KONTEXT", "8192"),
                       **({} if args.ohne_schluessel else {"IMKER_KI_SCHLUESSEL_FILE": str(SCHLUESSEL)})})
    ki = server.Ki(k)
    if not ki.an or not ki.verfuegbar():
        sys.exit("KI nicht erreichbar oder nicht eingerichtet")
    ki.aufwaermen(warten=60)  # festen Teil des Prompts vorrechnen, sonst läuft der erste Satz ins Zeitlimit
    voelker = [{"id": f"v{v['nummer']}", **v} for v in daten["voelker"]]
    nummer = {v["id"]: v["nummer"] for v in voelker}
    auswahl = [int(x) for x in args.saetze.split(",") if x.strip()] or range(1, len(daten["saetze"]) + 1)
    summe = {"soll": 0, "richtig": 0, "extra": 0, "fragen_soll": 0, "fragen_richtig": 0, "fragen_unnoetig": 0}
    zeiten, protokoll = [], []
    print(f"Prüfstand {dt.datetime.now():%Y-%m-%d %H:%M}, Modus {args.modus}, Modell {ki.modell}, {k.ki_url}", flush=True)
    for n in auswahl:
        satz = daten["saetze"][n - 1]
        anfrage = server.ki_anfrage_pruefen({
            "text": server.hoerfehler_berichtigen(satz["text"]), "heute": daten["heute"],
            "kontextVolk": f"v{satz['kontext']}" if satz.get("kontext") else None,
            "voelker": [{k2: v[k2] for k2 in ("id", "nummer", "name", "aktiv", "stand")} for v in voelker], "staende": daten["staende"]})
        start = time.monotonic()
        try:
            ergebnis = ki.deuten(anfrage, gruendlich=args.modus == "gruendlich", timeout=args.timeout if args.modus == "gruendlich" else None)
        except server.Fehler as f:
            ergebnis = {"eintraege": [], "unklar": [], "rueckfragen": [], "gruendlich": False, "fehler": f.code}
        dauer = time.monotonic() - start
        zeiten.append(dauer)
        b = bewerten(satz, ergebnis, nummer, daten["heute"])
        for x in summe:
            summe[x] += b[x]
        ok = not b["fehler"] and b["fragen_richtig"] == b["fragen_soll"] and not b["fragen_unnoetig"]
        zusatz = "" if args.modus == "schnell" else (" gründlich" if ergebnis.get("gruendlich") else " OHNE Denken")
        print(f"[{n:2}] {'ok ' if ok else 'XX '} {dauer:5.0f} s{zusatz}  {b['richtig']}/{b['soll']}  „{satz['text'][:60]}“", flush=True)
        for f in b["fehler"]:
            print(f"        – {f}", flush=True)
        if b["fragen_richtig"] < b["fragen_soll"]:
            print(f"        – Rückfrage fehlt ({', '.join(satz.get('rueckfragen', []))})", flush=True)
        for q in ergebnis.get("rueckfragen", []):
            print(f"        ↳ {q['frage']} ({q['feld']}: {q['werte']})", flush=True)
        protokoll.append({"nr": n, "dauer": round(dauer, 1), **b, "ergebnis": ergebnis})
    print(f"\nEinträge richtig {summe['richtig']}/{summe['soll']}, zusätzlich {summe['extra']}; "
          f"Rückfragen {summe['fragen_richtig']}/{summe['fragen_soll']}, unnötig {summe['fragen_unnoetig']}; "
          f"Dauer Mittel {sum(zeiten) / len(zeiten):.0f} s, längste {max(zeiten):.0f} s", flush=True)
    if args.aus:
        Path(args.aus).write_text(json.dumps({"modus": args.modus, "summe": summe, "saetze": protokoll}, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
