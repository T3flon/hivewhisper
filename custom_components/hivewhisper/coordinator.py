"""Holt die Übersicht regelmäßig und ergänzt das Flugwetter."""

from __future__ import annotations

import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_API_KEY, CONF_URL, UnitOfLength, UnitOfSpeed, UnitOfTemperature
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed, HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import DistanceConverter, SpeedConverter, TemperatureConverter

from .api import SchluesselFalsch, HiveWhisperFehler, uebersicht_holen
from .const import (
    CONF_WETTER,
    DOMAIN,
    FLUG_GELB_TMAX,
    FLUG_GRUEN_TMAX,
    FLUG_REGEN_MAX,
    FLUG_REGEN_ROT,
    FLUG_WIND_MAX,
    FLUG_WIND_ROT,
    INTERVALL,
)

_LOGGER = logging.getLogger(__name__)

type HiveWhisperEintrag = ConfigEntry[HiveWhisperCoordinator]


def flugwetter(tmax: float | None, regen: float, wind: float) -> str:
    """Wie flugwetter() in imker-app/js/wetter.js."""
    if tmax is None or tmax < FLUG_GELB_TMAX or regen >= FLUG_REGEN_ROT or wind >= FLUG_WIND_ROT:
        return "kein_flugwetter"
    if tmax >= FLUG_GRUEN_TMAX and regen < FLUG_REGEN_MAX and wind < FLUG_WIND_MAX:
        return "flugwetter"
    return "bedingt"


class HiveWhisperCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """Übersicht des Imker-Servers, dazu optional drei Tage Flugwetter aus einer Wetter-Entität."""

    config_entry: HiveWhisperEintrag

    def __init__(self, hass: HomeAssistant, entry: HiveWhisperEintrag) -> None:
        super().__init__(hass, _LOGGER, config_entry=entry, name=DOMAIN, update_interval=INTERVALL)

    async def _async_update_data(self) -> dict[str, Any]:
        daten = self.config_entry.data
        try:
            uebersicht = await uebersicht_holen(async_get_clientsession(self.hass), daten[CONF_URL], daten[CONF_API_KEY])
        except SchluesselFalsch as fehler:
            raise ConfigEntryAuthFailed(str(fehler)) from fehler
        except HiveWhisperFehler as fehler:
            raise UpdateFailed(str(fehler)) from fehler
        wetter = daten.get(CONF_WETTER)
        return {**uebersicht, "wetter": await self._wetter(wetter) if wetter else []}

    async def _wetter(self, entity_id: str) -> list[dict[str, Any]]:
        """Vorhersage der nächsten drei Tage. Fehlt sie, bleibt nur das Wetter leer, die Bienendaten kommen trotzdem."""
        zustand = self.hass.states.get(entity_id)
        if zustand is None:
            return []
        try:
            antwort = await self.hass.services.async_call(
                "weather", "get_forecasts", {"type": "daily"}, target={"entity_id": entity_id}, blocking=True, return_response=True
            )
        except HomeAssistantError as fehler:
            _LOGGER.debug("Keine Vorhersage von %s: %s", entity_id, fehler)
            return []
        a = zustand.attributes

        def wert(roh: Any, wandler: Any, von: str | None, nach: str) -> float | None:
            if not isinstance(roh, (int, float)):
                return None
            return wandler.convert(roh, von, nach) if von and von != nach else float(roh)

        tage: list[dict[str, Any]] = []
        heute = dt_util.now().date()
        for f in ((antwort or {}).get(entity_id) or {}).get("forecast") or []:
            zeit = dt_util.parse_datetime(str(f.get("datetime")))
            if zeit is None:
                continue
            tag = dt_util.as_local(zeit).date()
            if tag < heute or any(t["datum"] == tag.isoformat() for t in tage):
                continue
            tmax = wert(f.get("temperature"), TemperatureConverter, a.get("temperature_unit"), UnitOfTemperature.CELSIUS)
            regen = wert(f.get("precipitation"), DistanceConverter, a.get("precipitation_unit"), UnitOfLength.MILLIMETERS)
            wind = wert(f.get("wind_speed"), SpeedConverter, a.get("wind_speed_unit"), UnitOfSpeed.KILOMETERS_PER_HOUR)
            tage.append(
                {
                    "datum": tag.isoformat(),
                    "tmax": None if tmax is None else round(tmax),
                    "regen": None if regen is None else round(regen, 1),
                    "wind": None if wind is None else round(wind),
                    "flug": flugwetter(tmax, regen or 0, wind or 0),
                }
            )
            if len(tage) == 3:
                break
        return tage
