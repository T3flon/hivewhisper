"""Abruf der Übersicht vom Imker-Server (nur lesen)."""

from __future__ import annotations

from typing import Any

from aiohttp import ClientError, ClientSession, ClientTimeout

from .const import FORMAT


class HiveWhisperFehler(Exception):
    """Server nicht erreichbar oder unerwartete Antwort."""


class SchluesselFalsch(HiveWhisperFehler):
    """Der Leseschlüssel wird nicht angenommen."""


async def uebersicht_holen(session: ClientSession, url: str, schluessel: str) -> dict[str, Any]:
    """Holt GET /api/uebersicht. Folgt keinen Weiterleitungen, damit der Schlüssel nur an diese Adresse geht."""
    try:
        async with session.get(
            f"{url}/api/uebersicht",
            headers={"Authorization": f"Bearer {schluessel}"},
            timeout=ClientTimeout(total=20),
            allow_redirects=False,
        ) as antwort:
            if antwort.status == 401:
                raise SchluesselFalsch("Leseschlüssel falsch")
            if antwort.status != 200:
                raise HiveWhisperFehler(f"HTTP {antwort.status}")
            daten = await antwort.json()
    except (ClientError, TimeoutError, ValueError) as fehler:
        raise HiveWhisperFehler(f"Imker-Server nicht erreichbar: {type(fehler).__name__}") from fehler
    if not isinstance(daten, dict) or daten.get("format") != FORMAT:
        raise HiveWhisperFehler("Unbekanntes Format der Übersicht")
    return daten
