from __future__ import annotations

import math
from typing import Any

EARTH_RADIUS_KM = 6371.0
URBAN_SPEED_KMH = 22.0
DISPATCH_BUFFER_MINS = 5


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2) ** 2
    )
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return EARTH_RADIUS_KM * c


def calculate_delivery_eta_mins(
    prep_minutes: int | float,
    user_loc: dict[str, float],
    restaurant_loc: dict[str, float],
) -> dict[str, Any]:
    raw_km = haversine_km(
        user_loc["lat"], user_loc["lng"], restaurant_loc["lat"], restaurant_loc["lng"]
    )
    distance_km = round(raw_km, 2)
    safe_prep = max(0, round(prep_minutes))
    travel_minutes = 0 if raw_km <= 0 else math.ceil((raw_km / URBAN_SPEED_KMH) * 60)
    eta_mins = safe_prep + travel_minutes + DISPATCH_BUFFER_MINS
    return {
        "distance_km": distance_km,
        "prep_minutes": safe_prep,
        "travel_minutes": travel_minutes,
        "dispatch_buffer_mins": DISPATCH_BUFFER_MINS,
        "eta_mins": eta_mins,
    }
