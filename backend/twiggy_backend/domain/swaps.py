from __future__ import annotations

from typing import Any, Sequence

from .combos import extract_dish_base_name
from .guardrails import UserDiet, check_dish_safety


def _meets_goal(current: dict[str, Any], candidate: dict[str, Any], goal: str) -> bool:
    if goal == "less_spicy":
        return int(candidate["spice_level"]) < int(current["spice_level"])
    if goal == "spicier":
        return int(candidate["spice_level"]) > int(current["spice_level"])
    if goal == "cheaper":
        return int(candidate["price"]) < int(current["price"])
    if goal == "faster":
        return int(candidate["prep_minutes"]) < int(current["prep_minutes"])
    return True


def find_dish_swap_candidates(
    current_dish: dict[str, Any],
    candidates: Sequence[dict[str, Any]],
    diet: UserDiet,
    allergens: Sequence[str],
    *,
    goal: str,
    max_spice: int | None = None,
    max_price: int | None = None,
    same_restaurant_only: bool = False,
    limit: int = 5,
) -> list[dict[str, Any]]:
    max_results = max(1, min(10, limit))
    current_base = extract_dish_base_name(current_dish["name"]).lower()
    current_cuisine = str(current_dish.get("cuisine", "")).lower()

    scored: list[tuple[float, dict[str, Any]]] = []
    for c in candidates:
        if c["id"] == current_dish["id"]:
            continue
        if not c.get("is_open", False) or c.get("is_available") is False:
            continue
        if same_restaurant_only and c["restaurant_id"] != current_dish["restaurant_id"]:
            continue
        if not check_dish_safety(c, diet, allergens).ok:
            continue
        if not _meets_goal(current_dish, c, goal):
            continue
        if max_spice is not None and int(c["spice_level"]) > max_spice:
            continue
        if max_price is not None and int(c["price"]) > max_price:
            continue

        same_rest = c["restaurant_id"] == current_dish["restaurant_id"]
        same_cuisine = str(c.get("cuisine", "")).lower() == current_cuisine
        distinct_base = extract_dish_base_name(c["name"]).lower() != current_base

        spice_delta = int(c["spice_level"]) - int(current_dish["spice_level"])
        price_delta = int(c["price"]) - int(current_dish["price"])
        prep_delta = int(c["prep_minutes"]) - int(current_dish["prep_minutes"])

        bonus = 0.0
        if goal == "less_spicy":
            bonus = -spice_delta * 6.0
        elif goal == "spicier":
            bonus = spice_delta * 6.0
        elif goal == "cheaper":
            bonus = -price_delta * 0.08
        elif goal == "faster":
            bonus = -prep_delta * 1.5

        score = (
            (100.0 if same_rest else 0.0)
            + (40.0 if same_cuisine else 0.0)
            + (15.0 if distinct_base else 0.0)
            + float(c["rating"]) * 6.0
            + bonus
        )
        scored.append(
            (
                score,
                {
                    "dish_id": c["id"],
                    "restaurant_id": c["restaurant_id"],
                    "restaurant_name": c["restaurant_name"],
                    "cuisine": c["cuisine"],
                    "same_restaurant": same_rest,
                    "name": c["name"],
                    "veg_type": c["veg_type"],
                    "jain_friendly": bool(c["jain_friendly"]),
                    "spice_level": int(c["spice_level"]),
                    "price": int(c["price"]),
                    "prep_minutes": int(c["prep_minutes"]),
                    "rating": float(c["rating"]),
                    "spice_delta": spice_delta,
                    "price_delta": price_delta,
                    "prep_delta": prep_delta,
                },
            )
        )

    scored.sort(key=lambda x: -x[0])

    seen: set[str] = set()
    results: list[dict[str, Any]] = []
    for _, item in scored:
        key = f"{item['restaurant_id']}:{extract_dish_base_name(item['name']).lower()}"
        if key in seen:
            continue
        seen.add(key)
        results.append(item)
        if len(results) >= max_results:
            break
    return results
