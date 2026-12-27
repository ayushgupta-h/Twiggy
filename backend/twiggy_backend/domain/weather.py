from __future__ import annotations

import time
from datetime import datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

import httpx

from .cities import get_city_info

OPEN_METEO_ATTRIBUTION = "Weather data by Open-Meteo (CC BY 4.0)"
CACHE_TTL_SEC = 15 * 60
_IST = ZoneInfo("Asia/Kolkata")
_weather_cache: dict[str, tuple[float, dict[str, Any]]] = {}


def get_ist_hour_minute(now: datetime | None = None) -> tuple[int, int, str]:
    dt = (now or datetime.now(timezone.utc)).astimezone(_IST)
    label = f"{dt.hour:02d}:{dt.minute:02d} IST"
    return dt.hour, dt.minute, label


def get_meal_window(hour: int, minute: int) -> str:
    total = hour * 60 + minute
    if 6 * 60 <= total < 11 * 60:
        return "Breakfast"
    if 11 * 60 + 30 <= total < 15 * 60 + 30:
        return "Lunch"
    if 16 * 60 <= total < 19 * 60 + 30:
        return "Evening Chai"
    if 19 * 60 + 30 <= total < 23 * 60:
        return "Dinner"
    if total >= 23 * 60 or total < 4 * 60:
        return "Late Night"
    return "Anytime"


def classify_wmo_weather(code: int, temperature_c: float, precipitation_mm: float) -> tuple[str, str]:
    if precipitation_mm > 0.2 or 51 <= code <= 67 or 80 <= code <= 82 or 95 <= code <= 99:
        return "rain_storm", "Rain / Monsoon"
    if temperature_c >= 34:
        return "heatwave", f"Hot ({round(temperature_c)}°C)"
    if temperature_c < 23:
        return "cool", f"Cool ({round(temperature_c)}°C)"
    return "pleasant", f"Pleasant ({round(temperature_c)}°C)"


def get_contextual_boosts(condition: str, meal_window: str) -> tuple[list[str], list[str]]:
    cuisines: set[str] = set()
    keywords: set[str] = set()

    if condition == "rain_storm":
        cuisines.update(["Street Food", "South Indian", "Chinese", "Biryani"])
        keywords.update(["pav bhaji", "vada pav", "pani puri", "sambar", "fried rice", "noodles", "khichdi", "upma", "dosa"])
    elif condition == "heatwave":
        cuisines.update(["Healthy", "Desserts", "South Indian"])
        keywords.update(["salad", "fruit", "custard", "rasmalai", "lemon rice", "sprouts", "quinoa", "idli", "bhel"])
    elif condition == "cool":
        cuisines.update(["North Indian", "Biryani", "Chinese", "South Indian"])
        keywords.update(["biryani", "makhani", "paratha", "rogan josh", "masala", "manchurian", "dosa", "khichdi"])
    else:
        cuisines.update(["South Indian", "North Indian", "Biryani", "Healthy"])

    if meal_window == "Breakfast":
        cuisines.update(["South Indian", "Healthy"])
        keywords.update(["dosa", "idli", "vada", "upma", "paratha", "sprouts"])
    elif meal_window == "Lunch":
        cuisines.update(["North Indian", "Biryani", "South Indian", "Healthy"])
        keywords.update(["thali", "biryani", "rice", "salad", "khichdi", "dal"])
    elif meal_window == "Evening Chai":
        cuisines.update(["Street Food", "Desserts", "South Indian"])
        keywords.update(["pav", "bhel", "puri", "dabeli", "chikki", "vada", "chaat", "gulab jamun"])
    elif meal_window == "Dinner":
        cuisines.update(["North Indian", "Biryani", "Chinese", "Seafood"])
        keywords.update(["biryani", "paneer", "dal", "curry", "noodles", "fried rice", "paratha"])
    elif meal_window == "Late Night":
        cuisines.update(["Biryani", "Chinese", "Desserts", "Street Food"])
        keywords.update(["biryani", "fried rice", "noodles", "pav bhaji", "gulab jamun", "rasmalai"])

    return sorted(cuisines), sorted(keywords)


async def get_city_weather(
    city: str,
    override: str = "live",
    now: datetime | None = None,
) -> dict[str, Any]:
    now_dt = now or datetime.now(timezone.utc)
    info = get_city_info(city)
    hour, minute, ist_label = get_ist_hour_minute(now_dt)
    meal_window = get_meal_window(hour, minute)

    if override == "monsoon_rain":
        cuisines, keywords = get_contextual_boosts("rain_storm", meal_window)
        return {
            "city": info.name,
            "source": "override",
            "override": override,
            "temperature_c": 24,
            "apparent_temperature_c": 25,
            "precipitation_mm": 8.4,
            "weather_code": 63,
            "condition": "rain_storm",
            "condition_label": "Monsoon Rain (Demo)",
            "meal_window": meal_window,
            "ist_time": ist_label,
            "boost_cuisines": cuisines,
            "boost_keywords": keywords,
            "attribution": OPEN_METEO_ATTRIBUTION,
            "fetched_at": now_dt.isoformat().replace("+00:00", "Z"),
        }

    if override == "heatwave_38":
        cuisines, keywords = get_contextual_boosts("heatwave", meal_window)
        return {
            "city": info.name,
            "source": "override",
            "override": override,
            "temperature_c": 38,
            "apparent_temperature_c": 41,
            "precipitation_mm": 0,
            "weather_code": 0,
            "condition": "heatwave",
            "condition_label": "38°C Heatwave (Demo)",
            "meal_window": meal_window,
            "ist_time": ist_label,
            "boost_cuisines": cuisines,
            "boost_keywords": keywords,
            "attribution": OPEN_METEO_ATTRIBUTION,
            "fetched_at": now_dt.isoformat().replace("+00:00", "Z"),
        }

    if override == "late_night":
        meal_window = "Late Night"
        cuisines, keywords = get_contextual_boosts("cool", meal_window)
        return {
            "city": info.name,
            "source": "override",
            "override": override,
            "temperature_c": 21,
            "apparent_temperature_c": 20,
            "precipitation_mm": 0,
            "weather_code": 1,
            "condition": "cool",
            "condition_label": "Cool Late Night (Demo)",
            "meal_window": meal_window,
            "ist_time": "00:30 IST",
            "boost_cuisines": cuisines,
            "boost_keywords": keywords,
            "attribution": OPEN_METEO_ATTRIBUTION,
            "fetched_at": now_dt.isoformat().replace("+00:00", "Z"),
        }

    cached = _weather_cache.get(info.name)
    if cached and cached[0] > time.time():
        base = dict(cached[1])
        cuisines, keywords = get_contextual_boosts(base["condition"], meal_window)
        base.update(
            {
                "source": "cache",
                "override": "live",
                "meal_window": meal_window,
                "ist_time": ist_label,
                "boost_cuisines": cuisines,
                "boost_keywords": keywords,
            }
        )
        return base

    url = (
        f"https://api.open-meteo.com/v1/forecast"
        f"?latitude={info.lat}&longitude={info.lng}"
        f"&current=temperature_2m,apparent_temperature,precipitation,weather_code"
        f"&timezone=Asia/Kolkata"
    )
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            res = await client.get(url)
            res.raise_for_status()
            payload = res.json()
        cur = payload.get("current") or {}
        temp = float(cur.get("temperature_2m", 28))
        apparent = float(cur.get("apparent_temperature", temp))
        precip = float(cur.get("precipitation", 0))
        code = int(cur.get("weather_code", 0))
        cond, label = classify_wmo_weather(code, temp, precip)
        base_data = {
            "city": info.name,
            "source": "open_meteo",
            "temperature_c": temp,
            "apparent_temperature_c": apparent,
            "precipitation_mm": precip,
            "weather_code": code,
            "condition": cond,
            "condition_label": label,
            "attribution": OPEN_METEO_ATTRIBUTION,
            "fetched_at": now_dt.isoformat().replace("+00:00", "Z"),
        }
        _weather_cache[info.name] = (time.time() + CACHE_TTL_SEC, base_data)
        cuisines, keywords = get_contextual_boosts(cond, meal_window)
        return {
            **base_data,
            "override": "live",
            "meal_window": meal_window,
            "ist_time": ist_label,
            "boost_cuisines": cuisines,
            "boost_keywords": keywords,
        }
    except Exception:
        cond, _ = classify_wmo_weather(1, 28, 0)
        cuisines, keywords = get_contextual_boosts(cond, meal_window)
        return {
            "city": info.name,
            "source": "fallback",
            "override": "live",
            "temperature_c": 28,
            "apparent_temperature_c": 29,
            "precipitation_mm": 0,
            "weather_code": 1,
            "condition": cond,
            "condition_label": "Pleasant (Fallback)",
            "meal_window": meal_window,
            "ist_time": ist_label,
            "boost_cuisines": cuisines,
            "boost_keywords": keywords,
            "attribution": OPEN_METEO_ATTRIBUTION,
            "fetched_at": now_dt.isoformat().replace("+00:00", "Z"),
        }


def clear_weather_cache() -> None:
    _weather_cache.clear()
