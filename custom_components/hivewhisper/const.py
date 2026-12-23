"""Konstanten der HiveWhisper-Integration."""

from datetime import timedelta

DOMAIN = "hivewhisper"
CONF_WETTER = "wetter"
STANDARD_URL = "http://127.0.0.1:8080"
INTERVALL = timedelta(minutes=5)
FORMAT = 1

# Flugwetter-Grenzen wie in imker-app/js/wetter.js (°C Tageshöchstwert, mm Regen, km/h Wind)
FLUG_GRUEN_TMAX = 15
FLUG_GELB_TMAX = 12
FLUG_REGEN_MAX = 1
FLUG_WIND_MAX = 30
FLUG_REGEN_ROT = 5
FLUG_WIND_ROT = 40
