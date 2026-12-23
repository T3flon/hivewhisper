"""Misst die KI-Deutung auf diesem Rechner: schickt Beispielsätze an /api/deuten und zeigt Dauer und Ergebnis.

Aufruf auf dem Server (liest den Schlüssel aus /etc/imker-app/token und gibt ihn nicht aus):
    sudo python3 -I pi-server/ki-messen.py            # alle Beispielsätze
    sudo python3 -I pi-server/ki-messen.py 2 6        # nur Satz 2 und 6
Die Beispielvölker 1–6 gibt es nur in der Anfrage; in die Datenbank wird nichts geschrieben.
"""
import datetime
import json
import sys
import time
import urllib.error
import urllib.request

ENVDATEI = '/etc/imker-app/imker.env'
TOKENDATEI = '/etc/imker-app/token'

# Jeweils der Satz und was ein Imker erwarten würde (zum Vergleichen in der Rückmeldung)
SAETZE = [
    ('Volk 1 wiegt 32 Kilo, Königin gesehen. Volk 2 mit 5 Liter Sirup gefüttert.',
     'Volk 1: Gewicht 32 kg + Durchsicht Königin gesehen; Volk 2: Fütterung (5 l Sirup)'),
    ('Volk 1 2 3 und 4 mit Oxalsäure geträufelt 30 Milliliter Charge 4711',
     'Völker 1–4: Behandlung Oxalsäure, Träufeln, 30 ml, Charge 4711'),
    ('Volk 3 Varroa 12 Milben in 3 Tagen danach mit Ameisensäure 60 Prozent behandelt',
     'Volk 3: Varroa 12 Milben/3 Tage + Behandlung Ameisensäure 60 %'),
    ('Volk 2 äh nee Volk 4 hat Weiselzellen verdeckelt Futter knapp',
     'nur Volk 4: Durchsicht Weiselzellen verdeckelt, Futter knapp'),
    ('Alle Völker außer Volk 3 mit 5 Liter Zuckerwasser gefüttert. Volk 3 wiegt 30 Kilo',
     'Völker 1, 2, 4, 5, 6: Fütterung; Volk 3: Gewicht 30 kg'),
    ('Volk 5 fadenziehend Brut lückig Verdacht auf Faulbrut',
     'Volk 5: Durchsicht mit Faulbrut-Verdacht (App: nur über das Formular)'),
    ('Gestern Volk 6 Honigraum aufgesetzt, erinnere mich in einer Woche an die Durchsicht',
     'Volk 6: Durchsicht/Notiz Honigraum (Datum gestern) + Erinnerung Durchsicht in 7 Tagen'),
    ('Volk 1 wiegt dreißig komma fünf Kilo, Beutendeckel ist undicht, muss ich austauschen',
     'Volk 1: Gewicht 30,5 kg + Notiz Beutendeckel undicht'),
]

VOELKER = [{'id': f'v{n}', 'nummer': str(n), 'name': None, 'aktiv': True, 'stand': 's1'} for n in range(1, 7)]
NUMMER = {v['id']: v['nummer'] for v in VOELKER}


def port():
    try:
        with open(ENVDATEI, encoding='utf-8') as f:
            werte = [z.split('=', 1)[1].strip() for z in f if z.strip().startswith('IMKER_PORT=')]
        return int(werte[-1]) if werte else 8080
    except (OSError, ValueError):
        return 8080


def kurz(e):
    voelker = ', '.join(NUMMER.get(i, '?') for i in e.get('volkIds') or []) or 'ohne Volk'
    felder = ', '.join(f'{k}={json.dumps(v, ensure_ascii=False)}' for k, v in (e.get('felder') or {}).items())
    datum = f" [{e['datum']}]" if e.get('datum') else ''
    return f"Volk {voelker}: {e.get('typ')}{datum} {felder}"


def deuten(url, schluessel, text):
    koerper = json.dumps({'text': text, 'heute': datetime.date.today().isoformat(), 'kontextVolk': None,
                          'voelker': VOELKER, 'staende': [{'id': 's1', 'name': 'Hausgarten'}]}).encode()
    anfrage = urllib.request.Request(url, data=koerper, method='POST', headers={
        'Content-Type': 'application/json', 'Authorization': f'Bearer {schluessel}'})
    try:
        with urllib.request.urlopen(anfrage, timeout=120) as antwort:
            return antwort.status, json.load(antwort)
    except urllib.error.HTTPError as fehler:
        try:
            return fehler.code, json.load(fehler)
        except ValueError:
            return fehler.code, {}


def main():
    try:
        with open(TOKENDATEI, encoding='utf-8') as f:
            schluessel = f.read().strip()
    except OSError:
        sys.exit(f'Schlüssel nicht lesbar ({TOKENDATEI}) – bitte mit sudo starten.')
    auswahl = [int(a) for a in sys.argv[1:] if a.isdigit()] or range(1, len(SAETZE) + 1)
    url = f'http://127.0.0.1:{port()}/api/deuten'
    zeiten = []
    for nr in auswahl:
        if not 1 <= nr <= len(SAETZE):
            continue
        text, erwartet = SAETZE[nr - 1]
        start = time.monotonic()
        status, daten = deuten(url, schluessel, text)
        sekunden = time.monotonic() - start
        print(f'\n[{nr}] „{text}“')
        print(f'    erwartet: {erwartet}')
        if status != 200:
            print(f"    FEHLER {status}: {daten.get('fehler', '?')} – {daten.get('meldung', '')} ({sekunden:.1f} s)")
            continue
        zeiten.append(sekunden)
        print(f"    {daten.get('modell')}: {sekunden:.1f} s (Server {daten.get('dauerMs', 0) / 1000:.1f} s)")
        for e in daten.get('eintraege', []):
            print(f'    – {kurz(e)}')
        for u in daten.get('unklar', []):
            print(f'    ? unklar: {u}')
    if zeiten:
        print(f'\n{len(zeiten)} Deutungen, Mittel {sum(zeiten) / len(zeiten):.1f} s, längste {max(zeiten):.1f} s')


if __name__ == '__main__':
    main()
