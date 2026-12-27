from __future__ import annotations

import re
from typing import Any, Sequence

from .eta import calculate_delivery_eta_mins
from .guardrails import UserDiet, check_dish_safety
from .pricing import calculate_reconciled_pricing

_DESSERT_RE = re.compile(
    r"\b(?:rasmalai|fruit custard|custard|chikki|gulab jamun|brownie|kulfi|halwa|ice cream|falooda)\b",
    re.IGNORECASE,
)
_SIDE_RE = re.compile(
    r"\b(?:medu vada|vada|manchurian|chilli paneer|fish fry|pani puri|dabeli|bhel puri|kathi roll|sprouts chaat|salad|jeera rice|raita|soup|fries|momos|upma)\b",
    re.IGNORECASE,
)
_VARIANT_RE = re.compile(r"\s*\((?:Regular|Large|Special|Combo)\)\s*$", re.IGNORECASE)


def extract_dish_base_name(name: str) -> str:
    return _VARIANT_RE.sub("", name).strip()


def classify_dish_role(name: str, cuisine: str = "") -> str:
    if cuisine.lower() == "desserts" or _DESSERT_RE.search(name):
        return "dessert"
    if _SIDE_RE.search(name):
        return "side"
    return "main"


def _score_bundle(
    items: list[dict[str, Any]],
    restaurant_rating: float,
    eta_mins: int,
    grand_total: int,
    max_budget: int,
) -> float:
    unique_roles = len({i["role"] for i in items})
    avg_dish_rating = sum(float(i["rating"]) for i in items) / max(1, len(items))
    budget_util = min(1.0, grand_total / max_budget) if max_budget > 0 else 0.0
    return (
        unique_roles * 30
        + len(items) * 10
        + avg_dish_rating * 10
        + restaurant_rating * 5
        + budget_util * 6
        - eta_mins * 0.25
    )


def build_meal_bundles(
    restaurants: Sequence[dict[str, Any]],
    user_loc: dict[str, float],
    diet: UserDiet,
    allergens: Sequence[str],
    *,
    max_budget: int,
    max_spice: int | None = None,
    max_eta_mins: int | None = None,
    min_items: int = 2,
    max_items: int = 3,
    limit: int = 3,
) -> list[dict[str, Any]]:
    if max_budget <= 0:
        return []

    min_k = max(2, min(3, min_items))
    max_k = max(min_k, min(3, max_items))
    max_results = max(1, min(10, limit))
    ranked_bundles: list[tuple[float, dict[str, Any]]] = []

    for rest in restaurants:
        if not rest.get("is_open", False):
            continue

        safe_by_base: dict[str, tuple[dict[str, Any], str, int]] = {}
        for d in rest.get("dishes", []):
            if d.get("is_available") is False:
                continue
            if not check_dish_safety(d, diet, allergens).ok:
                continue
            if max_spice is not None and int(d["spice_level"]) > max_spice:
                continue
            if int(d["price"]) >= max_budget:
                continue
            eta = calculate_delivery_eta_mins(int(d["prep_minutes"]), user_loc, rest)["eta_mins"]
            if max_eta_mins is not None and eta > max_eta_mins:
                continue

            base_key = extract_dish_base_name(d["name"]).lower()
            role = classify_dish_role(d["name"], str(rest.get("cuisine", "")))
            prev = safe_by_base.get(base_key)
            if (
                prev is None
                or int(d["price"]) < int(prev[0]["price"])
                or (int(d["price"]) == int(prev[0]["price"]) and float(d["rating"]) > float(prev[0]["rating"]))
            ):
                safe_by_base[base_key] = (d, role, eta)

        candidates = sorted(
            safe_by_base.values(),
            key=lambda x: (int(x[0]["price"]), -float(x[0]["rating"])),
        )[:12]
        if len(candidates) < min_k:
            continue

        best_for_rest: tuple[float, dict[str, Any]] | None = None

        def eval_combo(picked: list[tuple[dict[str, Any], str, int]]) -> None:
            nonlocal best_for_rest
            pricing = calculate_reconciled_pricing(
                [
                    {
                        "dish_id": p[0]["id"],
                        "name": p[0]["name"],
                        "unit_price": p[0]["price"],
                        "quantity": 1,
                    }
                    for p in picked
                ],
                packaging_fee=rest["packaging_fee"],
                delivery_fee=rest["delivery_fee"],
            )
            if pricing["grand_total"] > max_budget:
                return
            eta_mins = max(p[2] for p in picked)
            items = [
                {
                    "dish_id": p[0]["id"],
                    "name": p[0]["name"],
                    "role": p[1],
                    "veg_type": p[0]["veg_type"],
                    "jain_friendly": bool(p[0]["jain_friendly"]),
                    "spice_level": int(p[0]["spice_level"]),
                    "price": int(p[0]["price"]),
                    "prep_minutes": int(p[0]["prep_minutes"]),
                    "rating": float(p[0]["rating"]),
                }
                for p in picked
            ]
            score = _score_bundle(items, float(rest["rating"]), eta_mins, pricing["grand_total"], max_budget)
            if best_for_rest is None or score > best_for_rest[0]:
                roles: list[str] = []
                for i in items:
                    if i["role"] not in roles:
                        roles.append(i["role"])
                best_for_rest = (
                    score,
                    {
                        "restaurant_id": rest["id"],
                        "restaurant_name": rest["name"],
                        "city": rest["city"],
                        "cuisine": rest["cuisine"],
                        "rating": float(rest["rating"]),
                        "eta_mins": eta_mins,
                        "roles": roles,
                        "items": items,
                        "pricing": pricing,
                        "budget_remaining": max_budget - pricing["grand_total"],
                    },
                )

        if min_k <= 2:
            for i in range(len(candidates)):
                for j in range(i + 1, len(candidates)):
                    eval_combo([candidates[i], candidates[j]])
        if max_k >= 3 and len(candidates) >= 3:
            for i in range(len(candidates)):
                for j in range(i + 1, len(candidates)):
                    for k in range(j + 1, len(candidates)):
                        eval_combo([candidates[i], candidates[j], candidates[k]])

        if best_for_rest is not None:
            ranked_bundles.append(best_for_rest)

    ranked_bundles.sort(key=lambda x: -x[0])
    return [b for _, b in ranked_bundles[:max_results]]
