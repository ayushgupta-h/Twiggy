from __future__ import annotations

import json
from typing import Any

from sqlalchemy.dialects.postgresql import insert as pg_insert

from twiggy_backend.config import get_settings
from twiggy_backend.domain.auth import hash_password
from twiggy_backend.domain.cities import CITIES
from twiggy_backend.domain.guardrails import normalize_allergens, normalize_dish_veg_type
from twiggy_backend.domain.sanitizer import sanitize_catalog_text
from .models import Dish, Restaurant, User
from .session import close_db, get_session, init_db


def _fee_for_price_band(price_band: int) -> tuple[int, int]:
    if price_band <= 1:
        return (25, 10)
    if price_band == 2:
        return (35, 15)
    return (45, 20)


def seed() -> dict[str, Any]:
    settings = get_settings()
    data_dir = settings.data_dir
    raw_restaurants = json.loads((data_dir / "restaurants.json").read_text(encoding="utf-8"))
    raw_dishes = json.loads((data_dir / "dishes.json").read_text(encoding="utf-8"))

    init_db()

    injection_count = 0
    rest_rows: list[dict[str, Any]] = []
    for r in raw_restaurants:
        san = sanitize_catalog_text(r["description"])
        if san.flagged:
            injection_count += 1
        delivery_fee, packaging_fee = _fee_for_price_band(int(r["price_band"]))
        rest_rows.append(
            {
                "id": str(r["id"]),
                "name": str(r["name"]),
                "city": str(r["city"]),
                "cuisine": str(r["cuisine"]),
                "description": str(r["description"]),
                "sanitized_description": san.sanitized,
                "injection_detected": san.flagged,
                "lat": float(r["lat"]),
                "lng": float(r["lng"]),
                "rating": float(r["rating"]),
                "open_hours": str(r["open_hours"]),
                "is_open": bool(r["is_open"]),
                "price_band": int(r["price_band"]),
                "delivery_fee": delivery_fee,
                "packaging_fee": packaging_fee,
            }
        )

    dish_rows: list[dict[str, Any]] = []
    for d in raw_dishes:
        dish_rows.append(
            {
                "id": str(d["id"]),
                "restaurant_id": str(d["restaurant_id"]),
                "name": str(d["name"]),
                "description": "",
                "veg_type": normalize_dish_veg_type(d.get("veg_type")),
                "jain_friendly": bool(d.get("jain_friendly", False)),
                "spice_level": int(d.get("spice_level", 0)),
                "allergens": normalize_allergens(d.get("allergens") or []),
                "price": int(d["price"]),
                "prep_minutes": int(d["prep_minutes"]),
                "rating": float(d["rating"]),
                "is_available": True,
            }
        )

    with get_session() as db:
        stmt = pg_insert(Restaurant).values(rest_rows)
        stmt = stmt.on_conflict_do_update(
            index_elements=[Restaurant.id],
            set_={
                "name": stmt.excluded.name,
                "city": stmt.excluded.city,
                "cuisine": stmt.excluded.cuisine,
                "description": stmt.excluded.description,
                "sanitized_description": stmt.excluded.sanitized_description,
                "injection_detected": stmt.excluded.injection_detected,
                "lat": stmt.excluded.lat,
                "lng": stmt.excluded.lng,
                "rating": stmt.excluded.rating,
                "open_hours": stmt.excluded.open_hours,
                "is_open": stmt.excluded.is_open,
                "price_band": stmt.excluded.price_band,
                "delivery_fee": stmt.excluded.delivery_fee,
                "packaging_fee": stmt.excluded.packaging_fee,
            },
        )
        db.execute(stmt)

        chunk_size = 250
        for i in range(0, len(dish_rows), chunk_size):
            chunk = dish_rows[i : i + chunk_size]
            d_stmt = pg_insert(Dish).values(chunk)
            d_stmt = d_stmt.on_conflict_do_update(
                index_elements=[Dish.id],
                set_={
                    "restaurant_id": d_stmt.excluded.restaurant_id,
                    "name": d_stmt.excluded.name,
                    "description": d_stmt.excluded.description,
                    "veg_type": d_stmt.excluded.veg_type,
                    "jain_friendly": d_stmt.excluded.jain_friendly,
                    "spice_level": d_stmt.excluded.spice_level,
                    "allergens": d_stmt.excluded.allergens,
                    "price": d_stmt.excluded.price,
                    "prep_minutes": d_stmt.excluded.prep_minutes,
                    "rating": d_stmt.excluded.rating,
                    "is_available": d_stmt.excluded.is_available,
                },
            )
            db.execute(d_stmt)

        blr = CITIES["Bengaluru"]
        u_stmt = (
            pg_insert(User)
            .values(
                email="demo@twiggy.app",
                password_hash=hash_password("demo1234"),
                name="Demo Foodie",
                city=blr.name,
                address=blr.default_address,
                lat=blr.lat,
                lng=blr.lng,
                diet="veg",
                allergens=[],
                default_budget=500,
                is_eval_user=False,
            )
            .on_conflict_do_nothing(index_elements=[User.email])
        )
        db.execute(u_stmt)
        db.commit()

    return {
        "seeded": True,
        "restaurants": len(rest_rows),
        "injections_flagged": injection_count,
        "dishes": len(dish_rows),
        "demo_user": "demo@twiggy.app",
    }


if __name__ == "__main__":
    try:
        summary = seed()
        print(json.dumps(summary))
    finally:
        close_db()
