"""Sensoren: Überblick über die Imkerei und je Volk Gewicht, letzte Durchsicht und Varroa."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from typing import Any

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorEntityDescription, SensorStateClass
from homeassistant.const import UnitOfMass
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from homeassistant.util import dt as dt_util

from .const import CONF_WETTER, DOMAIN
from .coordinator import HiveWhisperCoordinator, HiveWhisperEintrag

PARALLEL_UPDATES = 0


def _ueberfaellig(d: dict[str, Any]) -> int:
    heute = dt_util.now().date().isoformat()
    return sum(a["anzahl"] for a in d["aufgaben"] if a["datum"] and a["datum"] < heute)



@dataclass(frozen=True, kw_only=True)
class HiveWhisperSensor(SensorEntityDescription):
    """wert und attribute bekommen die Übersicht bzw. die Zeile des Volkes."""

    wert: Callable[[dict[str, Any]], Any]
    attribute: Callable[[dict[str, Any]], dict[str, Any]] | None = None


UEBERBLICK = (
    HiveWhisperSensor(key="voelker", translation_key="voelker", wert=lambda d: len(d["voelker"]), attribute=lambda d: {"voelker": d["voelker"]}),
    HiveWhisperSensor(
        key="aufgaben", translation_key="aufgaben", wert=lambda d: sum(a["anzahl"] for a in d["aufgaben"]), attribute=lambda d: {"aufgaben": d["aufgaben"]}
    ),
    HiveWhisperSensor(key="ueberfaellig", translation_key="ueberfaellig", wert=_ueberfaellig),
    HiveWhisperSensor(key="hinweise", translation_key="hinweise", wert=lambda d: len(d["hinweise"]), attribute=lambda d: {"hinweise": d["hinweise"]}),
    HiveWhisperSensor(
        key="honig", translation_key="honig", native_unit_of_measurement=UnitOfMass.KILOGRAMS, suggested_display_precision=1, wert=lambda d: d["jahr"]["honig_kg"]
    ),
    HiveWhisperSensor(
        key="futter", translation_key="futter", native_unit_of_measurement=UnitOfMass.KILOGRAMS, suggested_display_precision=1, wert=lambda d: d["jahr"]["futter_kg"]
    ),
)
FLUGWETTER = HiveWhisperSensor(
    key="flugwetter",
    translation_key="flugwetter",
    device_class=SensorDeviceClass.ENUM,
    options=["flugwetter", "bedingt", "kein_flugwetter"],
    wert=lambda d: d["wetter"][0]["flug"] if d["wetter"] else None,
    attribute=lambda d: {"tage": d["wetter"]},
)
JE_VOLK = (
    HiveWhisperSensor(
        key="gewicht",
        translation_key="gewicht",
        device_class=SensorDeviceClass.WEIGHT,
        state_class=SensorStateClass.MEASUREMENT,
        native_unit_of_measurement=UnitOfMass.KILOGRAMS,
        suggested_display_precision=1,
        wert=lambda v: v["gewicht"]["kg"] if v["gewicht"] else None,
        attribute=lambda v: {"gewogen_am": v["gewicht"]["datum"] if v["gewicht"] else None, "wiegungen": v["gewichte"]},
    ),
    HiveWhisperSensor(
        key="durchsicht",
        translation_key="durchsicht",
        device_class=SensorDeviceClass.DATE,
        wert=lambda v: date.fromisoformat(v["durchsicht"]) if v["durchsicht"] else None,
    ),
    HiveWhisperSensor(
        key="varroa",
        translation_key="varroa",
        device_class=SensorDeviceClass.ENUM,
        options=["gruen", "gelb", "rot"],
        wert=lambda v: v["varroa"]["stufe"] if v["varroa"] else None,
        attribute=lambda v: {"befall": v["varroa"]["wert"], "einheit": v["varroa"]["einheit"], "gemessen_am": v["varroa"]["datum"]} if v["varroa"] else {},
    ),
)


async def async_setup_entry(hass: HomeAssistant, entry: HiveWhisperEintrag, async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    coordinator = entry.runtime_data
    imkerei = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={(DOMAIN, entry.entry_id)}, name="HiveWhisper", entry_type=DeviceEntryType.SERVICE
    )
    beschreibungen = [*UEBERBLICK, *([FLUGWETTER] if entry.data.get(CONF_WETTER) else [])]
    async_add_entities(UeberblickSensor(coordinator, b) for b in beschreibungen)
    bekannt: set[str] = set()

    @callback
    def voelker_abgleichen() -> None:
        """Neue Völker anlegen, Geräte abgegangener Völker entfernen."""
        aktuell = {v["id"] for v in coordinator.data["voelker"]}
        async_add_entities(VolkSensor(coordinator, b, i, imkerei.id) for i in sorted(aktuell - bekannt) for b in JE_VOLK)
        geraete = dr.async_get(hass)
        gueltig = {(DOMAIN, entry.entry_id), *((DOMAIN, f"{entry.entry_id}_{i}") for i in aktuell)}
        for geraet in dr.async_entries_for_config_entry(geraete, entry.entry_id):
            if not geraet.identifiers & gueltig:
                geraete.async_update_device(geraet.id, remove_config_entry_id=entry.entry_id)
        bekannt.clear()
        bekannt.update(aktuell)

    voelker_abgleichen()
    entry.async_on_unload(coordinator.async_add_listener(voelker_abgleichen))


class _Basis(CoordinatorEntity[HiveWhisperCoordinator], SensorEntity):
    _attr_has_entity_name = True
    # Listen nur für die Anzeige, nicht in die Verlaufsdatenbank
    _unrecorded_attributes = frozenset({"voelker", "aufgaben", "hinweise", "tage", "wiegungen"})
    entity_description: HiveWhisperSensor

    def _quelle(self) -> dict[str, Any] | None:
        raise NotImplementedError

    @property
    def available(self) -> bool:
        return super().available and self._quelle() is not None

    @property
    def native_value(self) -> Any:
        quelle = self._quelle()
        return None if quelle is None else self.entity_description.wert(quelle)

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        quelle = self._quelle()
        attribute = self.entity_description.attribute
        return None if quelle is None or attribute is None else attribute(quelle)


class UeberblickSensor(_Basis):
    """Wert für die ganze Imkerei."""

    def __init__(self, coordinator: HiveWhisperCoordinator, beschreibung: HiveWhisperSensor) -> None:
        super().__init__(coordinator)
        self.entity_description = beschreibung
        eid = coordinator.config_entry.entry_id
        self._attr_unique_id = f"{eid}_{beschreibung.key}"
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, eid)}, name="HiveWhisper", entry_type=DeviceEntryType.SERVICE)

    def _quelle(self) -> dict[str, Any] | None:
        return self.coordinator.data


class VolkSensor(_Basis):
    """Wert eines Volkes."""

    def __init__(self, coordinator: HiveWhisperCoordinator, beschreibung: HiveWhisperSensor, volk_id: str, imkerei_id: str) -> None:
        super().__init__(coordinator)
        self.entity_description = beschreibung
        self._volk_id = volk_id
        eid = coordinator.config_entry.entry_id
        volk = self._quelle() or {}
        self._attr_unique_id = f"{eid}_{volk_id}_{beschreibung.key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, f"{eid}_{volk_id}")},
            name=f"Volk {volk.get('nummer', '?')} {volk.get('name', '')}".strip(),
            entry_type=DeviceEntryType.SERVICE,
            via_device_id=imkerei_id,
        )

    def _quelle(self) -> dict[str, Any] | None:
        return next((v for v in self.coordinator.data["voelker"] if v["id"] == self._volk_id), None)
