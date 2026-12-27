from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

SupportedCity = Literal["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"]


@dataclass(frozen=True)
class CityInfo:
    name: SupportedCity
    lat: float
    lng: float
    default_address: str


CITIES: dict[str, CityInfo] = {
    "Bengaluru": CityInfo(
        name="Bengaluru",
        lat=12.9715,
        lng=77.5877,
        default_address="MG Road, Indiranagar, Bengaluru 560038",
    ),
    "Chennai": CityInfo(
        name="Chennai",
        lat=13.0813,
        lng=80.2822,
        default_address="T. Nagar, Chennai 600017",
    ),
    "Delhi": CityInfo(
        name="Delhi",
        lat=28.6182,
        lng=77.2077,
        default_address="Connaught Place, New Delhi 110001",
    ),
    "Hyderabad": CityInfo(
        name="Hyderabad",
        lat=17.3915,
        lng=78.487,
        default_address="Banjara Hills, Hyderabad 500034",
    ),
    "Mumbai": CityInfo(
        name="Mumbai",
        lat=19.0707,
        lng=72.8796,
        default_address="Bandra West, Mumbai 400050",
    ),
    "Pune": CityInfo(
        name="Pune",
        lat=18.5212,
        lng=73.8662,
        default_address="Koregaon Park, Pune 411001",
    ),
}

SUPPORTED_CITIES: tuple[SupportedCity, ...] = (
    "Bengaluru",
    "Chennai",
    "Delhi",
    "Hyderabad",
    "Mumbai",
    "Pune",
)

CITY_ALIASES: dict[str, SupportedCity] = {
    "bengaluru": "Bengaluru",
    "bangalore": "Bengaluru",
    "blr": "Bengaluru",
    "chennai": "Chennai",
    "madras": "Chennai",
    "maa": "Chennai",
    "delhi": "Delhi",
    "new delhi": "Delhi",
    "ncr": "Delhi",
    "del": "Delhi",
    "hyderabad": "Hyderabad",
    "hyd": "Hyderabad",
    "mumbai": "Mumbai",
    "bombay": "Mumbai",
    "bom": "Mumbai",
    "pune": "Pune",
    "poona": "Pune",
    "pnq": "Pune",
}


def normalize_city(raw: str | None) -> SupportedCity | None:
    if not raw:
        return None
    key = " ".join(raw.strip().lower().split())
    return CITY_ALIASES.get(key)


def get_city_info(city: str | None) -> CityInfo:
    normalized = normalize_city(city)
    return CITIES[normalized or "Bengaluru"]
