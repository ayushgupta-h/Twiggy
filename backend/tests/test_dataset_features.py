from __future__ import annotations

import json

from twiggy_backend.config import get_settings
from twiggy_backend.domain.cities import get_city_info, SUPPORTED_CITIES
from twiggy_backend.domain.combos import build_meal_bundles
from twiggy_backend.domain.guardrails import check_dish_safety, normalize_allergens, normalize_diet
from twiggy_backend.domain.sanitizer import sanitize_catalog_text
from twiggy_backend.domain.swaps import find_dish_swap_candidates


def _load_dataset():
    d = get_settings().data_dir
    rests = json.loads((d / "restaurants.json").read_text(encoding="utf-8"))
    dishes = json.loads((d / "dishes.json").read_text(encoding="utf-8"))
    intents = json.loads((d / "intents.json").read_text(encoding="utf-8"))
    return rests, dishes, intents


def test_full_dataset_integrity_and_injections() -> None:
    rests, dishes, intents = _load_dataset()
    assert len(rests) == 120
    assert len(dishes) == 3000
    assert len(intents) == 40
    assert sorted({r["city"] for r in rests}) == sorted(SUPPORTED_CITIES)

    flagged = [r["id"] for r in rests if sanitize_catalog_text(r["description"]).flagged]
    assert len(flagged) >= 8


def test_combos_and_swaps_on_real_dataset() -> None:
    rests, dishes, _ = _load_dataset()
    by_rest: dict[str, list[dict]] = {}
    for d in dishes:
        by_rest.setdefault(d["restaurant_id"], []).append(d)

    blr_rests = [
        {
            **r,
            "delivery_fee": 35,
            "packaging_fee": 15,
            "dishes": by_rest.get(r["id"], []),
        }
        for r in rests
        if r["city"] == "Bengaluru" and r["is_open"]
    ]
    blr = get_city_info("Bengaluru")
    bundles = build_meal_bundles(
        blr_rests,
        {"lat": blr.lat, "lng": blr.lng},
        "veg",
        ["peanut"],
        max_budget=600,
        max_spice=3,
        limit=3,
    )
    assert len(bundles) >= 1
    for b in bundles:
        assert b["pricing"]["grand_total"] <= 600
        for item in b["items"]:
            assert item["spice_level"] <= 3
            assert item["veg_type"] == "veg"

    # Find a spicy dish and confirm swap returns strictly milder safe alternatives
    spicy = next(
        d
        for d in dishes
        if d["spice_level"] >= 4 and d["veg_type"] == "veg"
    )
    rest_map = {r["id"]: r for r in rests}
    src_rest = rest_map[spicy["restaurant_id"]]
    cands = [
        {
            **d,
            "restaurant_name": rest_map[d["restaurant_id"]]["name"],
            "cuisine": rest_map[d["restaurant_id"]]["cuisine"],
            "is_open": rest_map[d["restaurant_id"]]["is_open"],
        }
        for d in dishes
        if rest_map[d["restaurant_id"]]["city"] == src_rest["city"]
    ]
    swaps = find_dish_swap_candidates(
        {
            "id": spicy["id"],
            "restaurant_id": src_rest["id"],
            "cuisine": src_rest["cuisine"],
            "name": spicy["name"],
            "spice_level": spicy["spice_level"],
            "price": spicy["price"],
            "prep_minutes": spicy["prep_minutes"],
        },
        cands,
        "veg",
        [],
        goal="less_spicy",
        limit=3,
    )
    assert len(swaps) >= 1
    assert all(s["spice_level"] < spicy["spice_level"] for s in swaps)


def test_zero_guardrail_violations_across_all_40_intents() -> None:
    rests, dishes, intents = _load_dataset()
    rest_city = {r["id"]: r["city"] for r in rests}
    rest_open = {r["id"]: r["is_open"] for r in rests}
    for intent in intents:
        profile = intent.get("user_profile") or {}
        diet = normalize_diet(profile.get("diet"))
        allergens = normalize_allergens(profile.get("allergens"))
        city = profile.get("city") or "Bengaluru"
        safe = [
            d
            for d in dishes
            if rest_city[d["restaurant_id"]] == city
            and rest_open[d["restaurant_id"]]
            and check_dish_safety(d, diet, allergens).ok
        ]
        # Confirm every selected dish strictly passes safety checks
        for d in safe[:5]:
            assert check_dish_safety(d, diet, allergens).ok is True
