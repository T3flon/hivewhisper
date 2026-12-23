"""Einrichtung über die Oberfläche: Adresse, Leseschlüssel und Wetter-Entität."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import voluptuous as vol
from yarl import URL

from homeassistant.config_entries import SOURCE_REAUTH, SOURCE_RECONFIGURE, ConfigFlow, ConfigFlowResult
from homeassistant.const import CONF_API_KEY, CONF_URL
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.service_info.hassio import HassioServiceInfo
from homeassistant.helpers.selector import (
    EntitySelector,
    EntitySelectorConfig,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .api import SchluesselFalsch, HiveWhisperFehler, uebersicht_holen
from .const import CONF_WETTER, DOMAIN, STANDARD_URL

SCHEMA = vol.Schema(
    {
        vol.Required(CONF_URL, default=STANDARD_URL): TextSelector(TextSelectorConfig(type=TextSelectorType.URL)),
        vol.Required(CONF_API_KEY): TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD)),
        vol.Optional(CONF_WETTER): EntitySelector(EntitySelectorConfig(domain="weather")),
    }
)


class HiveWhisperConfigFlow(ConfigFlow, domain=DOMAIN):
    """Ein Formular für Einrichtung, Ändern und neuen Schlüssel."""

    VERSION = 1
    _gefunden: dict[str, Any]

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._formular("user", user_input)

    async def async_step_hassio(self, discovery_info: HassioServiceInfo) -> ConfigFlowResult:
        """Die HiveWhisper-App (hivewhisper/) meldet Adresse und Leseschlüssel selbst."""
        try:
            url = str(URL.build(scheme="http", host=discovery_info.config["host"], port=int(discovery_info.config["port"])))
            self._gefunden = {CONF_URL: url, CONF_API_KEY: str(discovery_info.config["api_key"])}
        except (KeyError, TypeError, ValueError):
            return self.async_abort(reason="invalid_discovery")
        # Neu installiert: der bestehende Eintrag übernimmt den neuen Leseschlüssel
        await self.async_set_unique_id(discovery_info.slug)
        self._abort_if_unique_id_configured(updates=self._gefunden)
        self._async_abort_entries_match({CONF_URL: url})
        self.context["title_placeholders"] = {"name": "HiveWhisper"}
        return await self.async_step_hassio_confirm()

    async def async_step_hassio_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is None:
            return self.async_show_form(step_id="hassio_confirm")
        try:
            await uebersicht_holen(async_get_clientsession(self.hass), self._gefunden[CONF_URL], self._gefunden[CONF_API_KEY])
        except HiveWhisperFehler:
            return self.async_abort(reason="cannot_connect")
        return self.async_create_entry(title="HiveWhisper", data=self._gefunden)

    async def async_step_reconfigure(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._formular("reconfigure", user_input)

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        return await self._formular("reauth_confirm", None)

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._formular("reauth_confirm", user_input)

    async def _formular(self, schritt: str, eingabe: dict[str, Any] | None) -> ConfigFlowResult:
        eintrag = None
        if self.source == SOURCE_REAUTH:
            eintrag = self._get_reauth_entry()
        elif self.source == SOURCE_RECONFIGURE:
            eintrag = self._get_reconfigure_entry()
        fehler: dict[str, str] = {}
        if eingabe is not None:
            url = URL(eingabe[CONF_URL].strip())
            if url.scheme not in ("http", "https") or not url.host:
                fehler[CONF_URL] = "invalid_url"
            else:
                daten = {**eingabe, CONF_URL: str(url.origin()), CONF_API_KEY: eingabe[CONF_API_KEY].strip()}
                if eintrag is None:
                    self._async_abort_entries_match({CONF_URL: daten[CONF_URL]})
                try:
                    await uebersicht_holen(async_get_clientsession(self.hass), daten[CONF_URL], daten[CONF_API_KEY])
                except SchluesselFalsch:
                    fehler[CONF_API_KEY] = "invalid_auth"
                except HiveWhisperFehler:
                    fehler["base"] = "cannot_connect"
                else:
                    if eintrag is None:
                        return self.async_create_entry(title="HiveWhisper", data=daten)
                    return self.async_update_reload_and_abort(eintrag, data=daten)
        # Der Schlüssel wird nie vorbelegt
        vorgabe = eingabe or (dict(eintrag.data) if eintrag else {})
        vorgabe = {k: v for k, v in vorgabe.items() if k != CONF_API_KEY}
        return self.async_show_form(step_id=schritt, data_schema=self.add_suggested_values_to_schema(SCHEMA, vorgabe), errors=fehler)
