"""HiveWhisper: zeigt Völker, Aufgaben und Hinweise der Imker-App in Home Assistant (nur lesen)."""

from __future__ import annotations

from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers.start import async_at_started

from .const import CONF_WETTER
from .coordinator import HiveWhisperCoordinator, HiveWhisperEintrag

PLATFORMS = [Platform.SENSOR]


async def async_setup_entry(hass: HomeAssistant, entry: HiveWhisperEintrag) -> bool:
    coordinator = HiveWhisperCoordinator(hass, entry)
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    if entry.data.get(CONF_WETTER) and not coordinator.data["wetter"]:
        # Beim Hochfahren ist die Wetter-Entität oft noch nicht da: einmal nachholen, statt fünf Minuten zu warten
        async def nachholen(_: HomeAssistant) -> None:
            await coordinator.async_request_refresh()

        entry.async_on_unload(async_at_started(hass, nachholen))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: HiveWhisperEintrag) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
