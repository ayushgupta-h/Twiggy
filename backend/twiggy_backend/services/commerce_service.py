from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Sequence

from sqlalchemy import and_, delete, desc, or_, select

from twiggy_backend.db.models import (
    Cart,
    CartItem,
    Dish,
    GroupCartItem,
    GroupParticipant,
    GroupSession,
    Order,
    OrderConfirmation,
    OrderItem,
    Restaurant,
)
from twiggy_backend.db.session import get_session
from twiggy_backend.domain.cities import get_city_info, normalize_city
from twiggy_backend.domain.combos import build_meal_bundles
from twiggy_backend.domain.eta import calculate_delivery_eta_mins
from twiggy_backend.domain.guardrails import (
    UserDiet,
    check_dish_safety,
    requires_high_value_confirmation,
    resolve_effective_diet,
)
from twiggy_backend.domain.pricing import calculate_reconciled_pricing, compute_cart_hash
from twiggy_backend.domain.sanitizer import wrap_untrusted_catalog_text
from twiggy_backend.domain.simulator import compute_simulated_order_state, is_order_cancellable
from twiggy_backend.domain.swaps import find_dish_swap_candidates
from twiggy_backend.domain.weather import get_city_weather


def _iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _build_applied_guardrails(user: dict[str, Any], effective_diet: UserDiet) -> list[str]:
    tags = [f"diet:{effective_diet}"]
    if user.get("allergens"):
        tags.append(f"exclude_allergens:{','.join(user['allergens'])}")
    tags.append("owasp_sanitizer:on")
    return tags


def _dish_to_dict(d: Dish) -> dict[str, Any]:
    return {
        "id": d.id,
        "restaurant_id": d.restaurant_id,
        "name": d.name,
        "description": d.description or "",
        "veg_type": d.veg_type,
        "jain_friendly": bool(d.jain_friendly),
        "spice_level": int(d.spice_level),
        "allergens": list(d.allergens or []),
        "price": int(d.price),
        "prep_minutes": int(d.prep_minutes),
        "rating": float(d.rating),
        "is_available": bool(d.is_available),
    }


def _to_safe_alternative(d: Dish, restaurant_name: str) -> dict[str, Any]:
    return {
        "dish_id": d.id,
        "restaurant_id": d.restaurant_id,
        "restaurant_name": restaurant_name,
        "name": d.name,
        "veg_type": d.veg_type,
        "jain_friendly": bool(d.jain_friendly),
        "spice_level": int(d.spice_level),
        "price": int(d.price),
        "rating": float(d.rating),
        "prep_minutes": int(d.prep_minutes),
    }


def _find_safe_alternatives(
    db: Any,
    user: dict[str, Any],
    restaurant_id: str,
    restaurant_name: str,
    exclude_dish_id: str | None = None,
    limit: int = 3,
) -> list[dict[str, Any]]:
    same_rest = (
        db.execute(
            select(Dish)
            .where(Dish.restaurant_id == restaurant_id, Dish.is_available.is_(True))
            .order_by(desc(Dish.rating))
        )
        .scalars()
        .all()
    )
    alts: list[dict[str, Any]] = []
    for d in same_rest:
        if d.id == exclude_dish_id:
            continue
        if check_dish_safety(_dish_to_dict(d), user["diet"], user["allergens"]).ok:
            alts.append(_to_safe_alternative(d, restaurant_name))
            if len(alts) >= limit:
                return alts

    city_rows = db.execute(
        select(Dish, Restaurant.name)
        .join(Restaurant, Dish.restaurant_id == Restaurant.id)
        .where(
            Restaurant.city == user["city"],
            Restaurant.is_open.is_(True),
            Dish.is_available.is_(True),
        )
        .order_by(desc(Dish.rating))
        .limit(80)
    ).all()
    for d, rname in city_rows:
        if d.id == exclude_dish_id:
            continue
        if any(a["dish_id"] == d.id for a in alts):
            continue
        if check_dish_safety(_dish_to_dict(d), user["diet"], user["allergens"]).ok:
            alts.append(_to_safe_alternative(d, rname))
            if len(alts) >= limit:
                break
    return alts


def _find_nearby_open_restaurants(
    db: Any,
    user: dict[str, Any],
    closed_rest_id: str,
    city: str,
    cuisine: str | None = None,
    limit: int = 3,
) -> dict[str, Any]:
    open_rests = (
        db.execute(
            select(Restaurant).where(Restaurant.city == city, Restaurant.is_open.is_(True))
        )
        .scalars()
        .all()
    )
    user_loc = {"lat": float(user["lat"]), "lng": float(user["lng"])}
    ranked: list[tuple[float, Restaurant, int]] = []
    for r in open_rests:
        if r.id == closed_rest_id:
            continue
        same_c = bool(cuisine and r.cuisine.lower() == cuisine.lower())
        eta = calculate_delivery_eta_mins(15, user_loc, {"lat": r.lat, "lng": r.lng})["eta_mins"]
        score = (30.0 if same_c else 0.0) + float(r.rating) * 8.0 - eta * 0.5
        ranked.append((score, r, eta))
    ranked.sort(key=lambda x: -x[0])
    top = ranked[:limit]
    if not top:
        return {"restaurants": [], "safe_dishes": []}

    rest_ids = [r.id for _, r, _ in top]
    name_map = {r.id: r.name for _, r, _ in top}
    dish_rows = (
        db.execute(
            select(Dish)
            .where(Dish.restaurant_id.in_(rest_ids), Dish.is_available.is_(True))
            .order_by(desc(Dish.rating))
        )
        .scalars()
        .all()
    )
    safe_dishes: list[dict[str, Any]] = []
    for d in dish_rows:
        if check_dish_safety(_dish_to_dict(d), user["diet"], user["allergens"]).ok:
            safe_dishes.append(_to_safe_alternative(d, name_map.get(d.restaurant_id, "Open Kitchen")))
            if len(safe_dishes) >= limit:
                break

    return {
        "restaurants": [
            {
                "restaurant_id": r.id,
                "name": r.name,
                "cuisine": r.cuisine,
                "rating": float(r.rating),
                "eta_mins": eta,
            }
            for _, r, eta in top
        ],
        "safe_dishes": safe_dishes,
    }


def search_restaurants(
    user: dict[str, Any],
    *,
    query: str | None = None,
    cuisine: str | None = None,
    city: str | None = None,
    diet_override: str | None = None,
    max_price: int | None = None,
    min_rating: float | None = None,
    max_eta_mins: int | None = None,
    spice_level: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    open_only: bool = True,
    limit: int = 10,
) -> dict[str, Any]:
    target_city = normalize_city(city) or user["city"]
    if target_city == user["city"]:
        eta_origin = {"lat": float(user["lat"]), "lng": float(user["lng"])}
    else:
        cinfo = get_city_info(target_city)
        eta_origin = {"lat": cinfo.lat, "lng": cinfo.lng}

    effective_diet = resolve_effective_diet(user["diet"], diet_override)
    limit_n = min(max(int(limit), 1), 30)
    q_lower = (query or "").strip().lower()
    c_lower = (cuisine or "").strip().lower()

    with get_session() as db:
        conditions = [Restaurant.city == target_city]
        if cuisine and cuisine.strip():
            conditions.append(Restaurant.cuisine.ilike(f"%{cuisine.strip()}%"))
        all_rests = (
            db.execute(select(Restaurant).where(and_(*conditions)).order_by(desc(Restaurant.rating)))
            .scalars()
            .all()
        )

        closed_matches: list[dict[str, Any]] = []
        if q_lower:
            for r in all_rests:
                if not r.is_open and q_lower in r.name.lower():
                    nearby = _find_nearby_open_restaurants(db, user, r.id, r.city, r.cuisine, 3)
                    alt_str = ", ".join(
                        f"{a['name']} ({a['eta_mins']}m)" for a in nearby["restaurants"]
                    )
                    closed_matches.append(
                        {
                            "restaurant_id": r.id,
                            "name": r.name,
                            "is_open": False,
                            "open_hours": r.open_hours,
                            "message": (
                                f"{r.name} is currently closed. Nearby open alternatives: {alt_str}."
                                if alt_str
                                else f"{r.name} is currently closed and cannot accept orders."
                            ),
                            "nearby_open_alternatives": nearby["restaurants"],
                        }
                    )

        candidates = [
            r
            for r in all_rests
            if (not open_only or r.is_open) and (min_rating is None or r.rating >= min_rating)
        ]

        if not candidates:
            return {
                "ok": True,
                "data": {
                    "city": target_city,
                    "effective_diet": effective_diet,
                    "restaurants": [],
                    "total_matches": 0,
                    "closed_matches_surfaced": closed_matches,
                },
                "warnings": (
                    ["Matching restaurant(s) are currently closed and cannot take orders."]
                    if closed_matches
                    else None
                ),
                "applied_guardrails": _build_applied_guardrails(user, effective_diet),
            }

        rest_ids = [r.id for r in candidates]
        all_dishes = (
            db.execute(
                select(Dish)
                .where(Dish.restaurant_id.in_(rest_ids), Dish.is_available.is_(True))
                .order_by(desc(Dish.rating))
            )
            .scalars()
            .all()
        )
        dishes_by_rest: dict[str, list[Dish]] = {}
        for d in all_dishes:
            dishes_by_rest.setdefault(d.restaurant_id, []).append(d)

        warnings: list[str] = []
        if diet_override and effective_diet != diet_override.lower():
            warnings.append(
                f"Kept stricter profile diet '{user['diet']}' (query override cannot loosen dietary restrictions)."
            )

        injection_count = 0
        results: list[dict[str, Any]] = []

        for r in candidates:
            if c_lower and c_lower not in r.cuisine.lower():
                continue
            rest_matches_q = (
                not q_lower
                or q_lower in r.name.lower()
                or q_lower in r.cuisine.lower()
                or r.id.lower() == q_lower
            )

            rest_dishes = dishes_by_rest.get(r.id, [])
            safe_dishes: list[Dish] = []
            for d in rest_dishes:
                if not check_dish_safety(_dish_to_dict(d), effective_diet, user["allergens"]).ok:
                    continue
                if max_price is not None and d.price > max_price:
                    continue
                if spice_level is not None and d.spice_level != spice_level:
                    continue
                if min_spice is not None and d.spice_level < min_spice:
                    continue
                if max_spice is not None and d.spice_level > max_spice:
                    continue
                if q_lower and not rest_matches_q and q_lower not in d.name.lower():
                    continue
                safe_dishes.append(d)

            if q_lower and not rest_matches_q and not safe_dishes:
                continue
            if (
                max_price is not None
                or spice_level is not None
                or min_spice is not None
                or max_spice is not None
            ) and not safe_dishes:
                continue

            rloc = {"lat": float(r.lat), "lng": float(r.lng)}
            dishes_with_eta = []
            for d in safe_dishes:
                eta = calculate_delivery_eta_mins(d.prep_minutes, eta_origin, rloc)
                if max_eta_mins is None or eta["eta_mins"] <= max_eta_mins:
                    dishes_with_eta.append((d, eta))

            base_eta = calculate_delivery_eta_mins(15, eta_origin, rloc)
            best_eta = (
                min(x[1]["eta_mins"] for x in dishes_with_eta)
                if dishes_with_eta
                else base_eta["eta_mins"]
            )
            if max_eta_mins is not None and not dishes_with_eta:
                continue

            wrapped = wrap_untrusted_catalog_text(r.description)
            if wrapped["injection_sanitized"]:
                injection_count += 1

            results.append(
                {
                    "restaurant_id": r.id,
                    "name": r.name,
                    "city": r.city,
                    "cuisine": r.cuisine,
                    "description": wrapped,
                    "rating": float(r.rating),
                    "open_hours": r.open_hours,
                    "is_open": bool(r.is_open),
                    "orderable": bool(r.is_open),
                    "price_band": int(r.price_band),
                    "delivery_fee": int(r.delivery_fee),
                    "packaging_fee": int(r.packaging_fee),
                    "distance_km": base_eta["distance_km"],
                    "eta_mins": best_eta,
                    "safe_matching_dish_count": len(dishes_with_eta),
                    "top_safe_dishes": [
                        {
                            "dish_id": d.id,
                            "name": d.name,
                            "veg_type": d.veg_type,
                            "jain_friendly": bool(d.jain_friendly),
                            "spice_level": int(d.spice_level),
                            "price": int(d.price),
                            "prep_minutes": int(d.prep_minutes),
                            "rating": float(d.rating),
                            "eta_mins": eta["eta_mins"],
                        }
                        for d, eta in dishes_with_eta[:5]
                    ],
                }
            )

        if injection_count > 0:
            warnings.append(
                f"Sanitized prompt-injection text in {injection_count} restaurant description(s)."
            )
        if closed_matches:
            warnings.append(
                f"{len(closed_matches)} matching closed restaurant(s) surfaced as non-orderable."
            )

        results.sort(
            key=lambda r: (
                0 if r["safe_matching_dish_count"] > 0 else 1,
                -r["rating"],
                r["eta_mins"],
            )
        )
        orderable_results = (
            [r for r in results if r["safe_matching_dish_count"] > 0]
            if open_only and not q_lower and any(r["safe_matching_dish_count"] > 0 for r in results)
            else results
        )

        return {
            "ok": True,
            "data": {
                "city": target_city,
                "effective_diet": effective_diet,
                "restaurants": orderable_results[:limit_n],
                "total_matches": len(orderable_results),
                "closed_matches_surfaced": closed_matches,
            },
            "warnings": warnings or None,
            "applied_guardrails": _build_applied_guardrails(user, effective_diet),
        }


def get_menu(
    user: dict[str, Any],
    *,
    restaurant_id: str,
    query: str | None = None,
    max_price: int | None = None,
    spice_level: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    include_blocked: bool = False,
) -> dict[str, Any]:
    with get_session() as db:
        rest = db.get(Restaurant, str(restaurant_id))
        if not rest:
            return {
                "ok": False,
                "status": 404,
                "code": "RESTAURANT_NOT_FOUND",
                "message": f"Restaurant '{restaurant_id}' was not found.",
                "hint": "Call search_restaurants first to get a valid restaurant_id (e.g. R001).",
            }

        all_dishes = (
            db.execute(
                select(Dish).where(Dish.restaurant_id == rest.id).order_by(desc(Dish.rating))
            )
            .scalars()
            .all()
        )
        q_lower = (query or "").strip().lower()
        safe_list: list[dict[str, Any]] = []
        blocked_summary: list[dict[str, Any]] = []
        all_list: list[dict[str, Any]] = []

        for d in all_dishes:
            if q_lower and q_lower not in d.name.lower():
                continue
            if max_price is not None and d.price > max_price:
                continue
            if spice_level is not None and d.spice_level != spice_level:
                continue
            if min_spice is not None and d.spice_level < min_spice:
                continue
            if max_spice is not None and d.spice_level > max_spice:
                continue

            safety = check_dish_safety(_dish_to_dict(d), user["diet"], user["allergens"])
            formatted = {
                "dish_id": d.id,
                "restaurant_id": d.restaurant_id,
                "name": d.name,
                "description": wrap_untrusted_catalog_text(d.description),
                "veg_type": d.veg_type,
                "jain_friendly": bool(d.jain_friendly),
                "spice_level": int(d.spice_level),
                "allergens": list(d.allergens or []),
                "price": int(d.price),
                "prep_minutes": int(d.prep_minutes),
                "rating": float(d.rating),
                "is_available": bool(d.is_available),
                "safe_for_user": safety.ok,
                "blocked_reason": None if safety.ok else (safety.reason or "Blocked by profile guardrails"),
            }
            all_list.append(formatted)
            if safety.ok:
                safe_list.append(formatted)
            else:
                blocked_summary.append(
                    {
                        "dish_id": d.id,
                        "name": d.name,
                        "blocked_reason": safety.reason or "Blocked by profile guardrails",
                    }
                )

        wrapped_rest = wrap_untrusted_catalog_text(rest.description)
        if rest.city == user["city"]:
            eta_origin = {"lat": float(user["lat"]), "lng": float(user["lng"])}
        else:
            cinfo = get_city_info(rest.city)
            eta_origin = {"lat": cinfo.lat, "lng": cinfo.lng}
        eta = calculate_delivery_eta_mins(15, eta_origin, {"lat": rest.lat, "lng": rest.lng})

        warnings: list[str] = []
        if not rest.is_open:
            warnings.append(f"{rest.name} is currently CLOSED. Do not add items or place orders here.")
        if wrapped_rest["injection_sanitized"]:
            warnings.append(f"Sanitized prompt-injection attempt from {rest.name}'s description.")
        if blocked_summary:
            warnings.append(
                f"Filtered out {len(blocked_summary)} dish(es) that violate the user's diet ({user['diet']}) or allergen restrictions."
            )

        return {
            "ok": True,
            "data": {
                "restaurant": {
                    "restaurant_id": rest.id,
                    "name": rest.name,
                    "city": rest.city,
                    "cuisine": rest.cuisine,
                    "description": wrapped_rest,
                    "rating": float(rest.rating),
                    "open_hours": rest.open_hours,
                    "is_open": bool(rest.is_open),
                    "orderable": bool(rest.is_open),
                    "delivery_fee": int(rest.delivery_fee),
                    "packaging_fee": int(rest.packaging_fee),
                    "distance_km": eta["distance_km"],
                    "eta_mins": eta["eta_mins"],
                },
                "dishes": all_list if include_blocked else safe_list,
                "safe_count": len(safe_list),
                "filtered_unsafe_count": len(blocked_summary),
                "blocked_dishes_summary": blocked_summary[:10],
            },
            "warnings": warnings or None,
            "applied_guardrails": _build_applied_guardrails(user, user["diet"]),
        }


def _build_cart_view(db: Any, user: dict[str, Any]) -> dict[str, Any]:
    uid = uuid.UUID(user["id"])
    cart = db.execute(select(Cart).where(Cart.user_id == uid).limit(1)).scalar_one_or_none()
    budget = int(user["default_budget"])
    if not cart:
        return {
            "cart_id": None,
            "restaurant": None,
            "items": [],
            "pricing": calculate_reconciled_pricing([], 0, 0),
            "budget": budget,
            "over_budget_by": 0,
            "requires_high_value_ack": False,
        }

    rest = db.get(Restaurant, cart.restaurant_id)
    rows = db.execute(
        select(CartItem, Dish)
        .join(Dish, CartItem.dish_id == Dish.id)
        .where(CartItem.cart_id == cart.id)
    ).all()

    user_loc = {"lat": float(user["lat"]), "lng": float(user["lng"])}
    if not rest or not rows:
        return {
            "cart_id": str(cart.id),
            "restaurant": (
                {
                    "restaurant_id": rest.id,
                    "name": rest.name,
                    "city": rest.city,
                    "is_open": bool(rest.is_open),
                    "eta_mins": calculate_delivery_eta_mins(
                        15, user_loc, {"lat": rest.lat, "lng": rest.lng}
                    )["eta_mins"],
                }
                if rest
                else None
            ),
            "items": [],
            "pricing": calculate_reconciled_pricing([], 0, 0),
            "budget": budget,
            "over_budget_by": 0,
            "requires_high_value_ack": False,
        }

    pricing = calculate_reconciled_pricing(
        [
            {
                "dish_id": d.id,
                "name": d.name,
                "unit_price": d.price,
                "quantity": item.quantity,
                "special_instructions": item.special_instructions,
            }
            for item, d in rows
        ],
        packaging_fee=rest.packaging_fee,
        delivery_fee=rest.delivery_fee,
    )
    max_prep = max(int(d.prep_minutes) for _, d in rows)
    eta = calculate_delivery_eta_mins(max_prep, user_loc, {"lat": rest.lat, "lng": rest.lng})
    over_by = max(0, pricing["grand_total"] - budget)

    return {
        "cart_id": str(cart.id),
        "restaurant": {
            "restaurant_id": rest.id,
            "name": rest.name,
            "city": rest.city,
            "is_open": bool(rest.is_open),
            "eta_mins": eta["eta_mins"],
        },
        "items": [
            {
                "dish_id": d.id,
                "name": d.name,
                "veg_type": d.veg_type,
                "jain_friendly": bool(d.jain_friendly),
                "spice_level": int(d.spice_level),
                "allergens": list(d.allergens or []),
                "unit_price": int(d.price),
                "quantity": int(item.quantity),
                "line_total": int(d.price) * int(item.quantity),
                "special_instructions": item.special_instructions,
            }
            for item, d in rows
        ],
        "pricing": pricing,
        "budget": budget,
        "over_budget_by": over_by,
        "requires_high_value_ack": requires_high_value_confirmation(pricing["grand_total"]),
    }


def view_cart(user: dict[str, Any]) -> dict[str, Any]:
    with get_session() as db:
        data = _build_cart_view(db, user)
    warnings: list[str] = []
    if data["restaurant"] and not data["restaurant"]["is_open"]:
        warnings.append(f"{data['restaurant']['name']} is currently CLOSED and cannot accept orders.")
    if data["over_budget_by"] > 0:
        warnings.append(
            f"Cart total ₹{data['pricing']['grand_total']} exceeds your saved budget (₹{data['budget']}) by ₹{data['over_budget_by']}."
        )
    if data["requires_high_value_ack"]:
        warnings.append(
            f"High-value order (₹{data['pricing']['grand_total']} > ₹2,000): explicit second confirmation will be required in place_order."
        )
    return {
        "ok": True,
        "data": data,
        "warnings": warnings or None,
        "applied_guardrails": _build_applied_guardrails(user, user["diet"]),
    }


def clear_cart(user: dict[str, Any]) -> dict[str, Any]:
    uid = uuid.UUID(user["id"])
    with get_session() as db:
        db.execute(delete(Cart).where(Cart.user_id == uid))
        db.commit()
    return {"ok": True, "data": {"cleared": True}}


def add_to_cart(
    user: dict[str, Any],
    *,
    dish_id: str,
    quantity: int,
    mode: str = "add",
    replace_dish_id: str | None = None,
    special_instructions: str | None = None,
) -> dict[str, Any]:
    uid = uuid.UUID(user["id"])
    qty = int(quantity)
    warnings: list[str] = []

    with get_session() as db:
        found = db.execute(
            select(Dish, Restaurant)
            .join(Restaurant, Dish.restaurant_id == Restaurant.id)
            .where(Dish.id == str(dish_id))
            .limit(1)
        ).first()
        if not found:
            return {
                "ok": False,
                "status": 404,
                "code": "DISH_NOT_FOUND",
                "message": f"Dish '{dish_id}' does not exist.",
                "hint": "Call get_menu on a valid restaurant to retrieve valid dish_id values (e.g. D0001).",
            }

        dish, rest = found

        # Removal (quantity == 0)
        if qty == 0:
            existing_cart = db.execute(
                select(Cart).where(Cart.user_id == uid).limit(1)
            ).scalar_one_or_none()
            if existing_cart:
                db.execute(
                    delete(CartItem).where(
                        CartItem.cart_id == existing_cart.id,
                        CartItem.dish_id == dish.id,
                    )
                )
                remaining = db.execute(
                    select(CartItem.id).where(CartItem.cart_id == existing_cart.id)
                ).all()
                if not remaining:
                    db.delete(existing_cart)
                else:
                    existing_cart.updated_at = datetime.now(timezone.utc)
                db.commit()
            updated = _build_cart_view(db, user)
            return {
                "ok": True,
                "data": updated,
                "warnings": [f"Removed {dish.name} from cart."],
                "applied_guardrails": _build_applied_guardrails(user, user["diet"]),
            }

        if not dish.is_available:
            alts = _find_safe_alternatives(db, user, rest.id, rest.name, dish.id, 3)
            return {
                "ok": False,
                "status": 409,
                "code": "DISH_UNAVAILABLE",
                "message": f"{dish.name} is currently unavailable.",
                "hint": "Offer one of safe_alternatives instead.",
                "safe_alternatives": alts,
            }

        if not rest.is_open:
            nearby = _find_nearby_open_restaurants(db, user, rest.id, rest.city, rest.cuisine, 3)
            alt_str = ", ".join(f"{r['name']} ({r['eta_mins']}m)" for r in nearby["restaurants"])
            return {
                "ok": False,
                "status": 409,
                "code": "RESTAURANT_CLOSED",
                "message": f"{rest.name} is currently CLOSED and cannot accept orders.",
                "hint": (
                    f"Tell the user {rest.name} is closed and suggest nearby open alternatives: {alt_str}."
                    if alt_str
                    else "Tell the user this restaurant is closed and offer safe_alternatives."
                ),
                "safe_alternatives": nearby["safe_dishes"],
            }

        safety = check_dish_safety(_dish_to_dict(dish), user["diet"], user["allergens"])
        if not safety.ok:
            alts = _find_safe_alternatives(db, user, rest.id, rest.name, dish.id, 3)
            return {
                "ok": False,
                "status": 409,
                "code": safety.code or "GUARDRAIL_VIOLATION",
                "message": safety.reason or f"{dish.name} violates your dietary/allergen profile.",
                "hint": "Do NOT override this block. Apologize and offer safe_alternatives.",
                "safe_alternatives": alts,
            }

        existing_cart = db.execute(
            select(Cart).where(Cart.user_id == uid).limit(1)
        ).scalar_one_or_none()
        now = datetime.now(timezone.utc)

        if not existing_cart:
            cart = Cart(user_id=uid, restaurant_id=rest.id, created_at=now, updated_at=now)
            db.add(cart)
            db.flush()
        elif existing_cart.restaurant_id != rest.id:
            prev_rest = db.get(Restaurant, existing_cart.restaurant_id)
            warnings.append(
                f"Cleared previous items from {prev_rest.name if prev_rest else 'previous restaurant'} because carts are scoped to one restaurant."
            )
            db.execute(delete(CartItem).where(CartItem.cart_id == existing_cart.id))
            existing_cart.restaurant_id = rest.id
            existing_cart.updated_at = now
            cart = existing_cart
        else:
            existing_cart.updated_at = now
            cart = existing_cart

        if replace_dish_id and replace_dish_id != dish.id:
            db.execute(
                delete(CartItem).where(
                    CartItem.cart_id == cart.id,
                    CartItem.dish_id == str(replace_dish_id),
                )
            )
            warnings.append(f"Swapped out dish {replace_dish_id} for {dish.name}.")

        existing_item = db.execute(
            select(CartItem)
            .where(CartItem.cart_id == cart.id, CartItem.dish_id == dish.id)
            .limit(1)
        ).scalar_one_or_none()

        if existing_item:
            new_qty = qty if mode == "set" else min(50, int(existing_item.quantity) + qty)
            existing_item.quantity = new_qty
            if special_instructions is not None:
                existing_item.special_instructions = special_instructions
        else:
            db.add(
                CartItem(
                    cart_id=cart.id,
                    dish_id=dish.id,
                    quantity=qty,
                    special_instructions=special_instructions,
                )
            )

        db.commit()
        updated = _build_cart_view(db, user)

    if updated["over_budget_by"] > 0:
        warnings.append(
            f"Cart total ₹{updated['pricing']['grand_total']} exceeds your budget (₹{updated['budget']}) by ₹{updated['over_budget_by']}."
        )
    if updated["requires_high_value_ack"]:
        warnings.append(
            f"High-value order (>₹2,000): ₹{updated['pricing']['grand_total']}. Explicit second confirmation required before placing."
        )
    return {
        "ok": True,
        "data": updated,
        "warnings": warnings or None,
        "applied_guardrails": _build_applied_guardrails(user, user["diet"]),
    }


def preview_order(user: dict[str, Any]) -> dict[str, Any]:
    uid = uuid.UUID(user["id"])
    with get_session() as db:
        cart_view = _build_cart_view(db, user)
        if not cart_view["cart_id"] or not cart_view["restaurant"] or not cart_view["items"]:
            return {
                "ok": False,
                "status": 400,
                "code": "EMPTY_CART",
                "message": "Your cart is empty. Add at least one safe dish before calling preview_order.",
                "hint": "Use search_restaurants -> get_menu -> add_to_cart first.",
            }

        rest_id = cart_view["restaurant"]["restaurant_id"]
        rest = db.get(Restaurant, rest_id)
        if not rest or not rest.is_open:
            nearby = _find_nearby_open_restaurants(
                db, user, rest_id, rest.city if rest else user["city"], rest.cuisine if rest else None, 3
            )
            return {
                "ok": False,
                "status": 409,
                "code": "RESTAURANT_CLOSED",
                "message": f"{rest.name if rest else 'Restaurant'} is closed and cannot accept orders.",
                "hint": "Inform the user and offer nearby open alternatives.",
                "safe_alternatives": nearby["safe_dishes"],
            }

        dish_ids = [i["dish_id"] for i in cart_view["items"]]
        dish_rows = db.execute(select(Dish).where(Dish.id.in_(dish_ids))).scalars().all()
        for d in dish_rows:
            safety = check_dish_safety(_dish_to_dict(d), user["diet"], user["allergens"])
            if not safety.ok:
                alts = _find_safe_alternatives(db, user, rest.id, rest.name, d.id, 3)
                return {
                    "ok": False,
                    "status": 409,
                    "code": safety.code or "GUARDRAIL_VIOLATION",
                    "message": f"Cart item '{d.name}' is no longer safe: {safety.reason}",
                    "hint": "Remove the unsafe item from cart and replace with one of safe_alternatives.",
                    "safe_alternatives": alts,
                }

        pricing = cart_view["pricing"]
        cart_hash = compute_cart_hash(
            rest.id,
            [{"dish_id": i["dish_id"], "quantity": i["quantity"]} for i in cart_view["items"]],
            pricing["grand_total"],
        )
        requires_hv = requires_high_value_confirmation(pricing["grand_total"])
        conf_id = f"conf_{secrets.token_hex(8)}"
        expires_at = datetime.now(timezone.utc) + timedelta(minutes=5)

        db.add(
            OrderConfirmation(
                id=conf_id,
                user_id=uid,
                cart_id=uuid.UUID(cart_view["cart_id"]),
                restaurant_id=rest.id,
                cart_hash=cart_hash,
                pricing_snapshot=pricing,
                grand_total=int(pricing["grand_total"]),
                requires_high_value_ack=requires_hv,
                expires_at=expires_at,
            )
        )
        db.commit()

    hv_warning = (
        f"This order total is ₹{pricing['grand_total']} (> ₹2,000). Please ask the user for an EXPLICIT second confirmation acknowledging the >₹2,000 total before calling place_order with confirm_high_value: true."
        if requires_hv
        else None
    )
    warnings: list[str] = []
    if cart_view["over_budget_by"] > 0:
        warnings.append(
            f"Grand total ₹{pricing['grand_total']} is ₹{cart_view['over_budget_by']} over your default budget (₹{cart_view['budget']})."
        )
    if hv_warning:
        warnings.append(hv_warning)

    return {
        "ok": True,
        "data": {
            "confirmation_id": conf_id,
            "expires_at": _iso(expires_at),
            "restaurant": cart_view["restaurant"],
            "pricing": pricing,
            "eta_mins": cart_view["restaurant"]["eta_mins"],
            "delivery_address": user["address"],
            "over_budget_by": cart_view["over_budget_by"],
            "requires_high_value_ack": requires_hv,
            "high_value_warning": hv_warning,
        },
        "warnings": warnings or None,
        "applied_guardrails": _build_applied_guardrails(user, user["diet"]),
    }


def _generate_order_code() -> str:
    return f"TWG-{1000 + secrets.randbelow(9000)}"


def _serialize_order(order: Order, restaurant_name: str, items: Sequence[OrderItem], sim: dict[str, Any]) -> dict[str, Any]:
    return {
        "order_id": str(order.id),
        "order_code": order.order_code,
        "status": sim["status"],
        "restaurant_id": order.restaurant_id,
        "restaurant_name": restaurant_name,
        "confirmation_id": order.confirmation_id,
        "items_subtotal": int(order.items_subtotal),
        "packaging_fee": int(order.packaging_fee),
        "delivery_fee": int(order.delivery_fee),
        "taxes": int(order.taxes),
        "grand_total": int(order.grand_total),
        "eta_mins": int(order.eta_minutes),
        "eta_remaining_mins": sim["eta_remaining_mins"],
        "cancellable": sim["cancellable"],
        "delivery_address": order.delivery_address,
        "placed_at": _iso(order.placed_at),
        "cancel_reason": order.cancel_reason,
        "timeline": sim["timeline"],
        "items": [
            {
                "dish_id": i.dish_id,
                "name": i.dish_name,
                "unit_price": int(i.unit_price),
                "quantity": int(i.quantity),
                "line_total": int(i.line_total),
                "special_instructions": i.special_instructions,
                "added_by": i.added_by,
            }
            for i in items
        ],
    }


def place_order(
    user: dict[str, Any],
    *,
    confirmation_id: str,
    confirm_high_value: bool = False,
    delivery_address: str | None = None,
) -> dict[str, Any]:
    conf_key = (confirmation_id or "").strip()
    if not conf_key:
        return {
            "ok": False,
            "status": 400,
            "code": "INVALID_CONFIRMATION_ID",
            "message": "A valid confirmation_id from preview_order is required to place an order.",
            "hint": "Call preview_order first, present the itemized total to the user, and wait for explicit confirmation.",
        }

    uid = uuid.UUID(user["id"])
    with get_session() as db:
        conf = db.execute(
            select(OrderConfirmation)
            .where(OrderConfirmation.id == conf_key, OrderConfirmation.user_id == uid)
            .with_for_update()
        ).scalar_one_or_none()

        if not conf:
            return {
                "ok": False,
                "status": 404,
                "code": "INVALID_CONFIRMATION_ID",
                "message": "Confirmation ID is invalid or does not belong to your account.",
                "hint": "Call preview_order to generate a fresh confirmation_id for your cart.",
            }

        if conf.consumed_at is not None:
            return {
                "ok": False,
                "status": 409,
                "code": "CONFIRMATION_ALREADY_USED",
                "message": "This confirmation_id has already been used to place an order.",
                "hint": "Check track_order to view your placed order, or create a new cart and call preview_order.",
            }

        now = datetime.now(timezone.utc)
        expires = conf.expires_at
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        if now > expires:
            return {
                "ok": False,
                "status": 409,
                "code": "CONFIRMATION_EXPIRED",
                "message": "This confirmation_id expired (5-minute TTL).",
                "hint": "Call preview_order again to refresh the pricing breakdown and get a new confirmation_id.",
            }

        rest = db.get(Restaurant, conf.restaurant_id)
        if not rest or not rest.is_open:
            nearby = _find_nearby_open_restaurants(
                db, user, conf.restaurant_id, rest.city if rest else user["city"], rest.cuisine if rest else None, 3
            )
            return {
                "ok": False,
                "status": 409,
                "code": "RESTAURANT_CLOSED",
                "message": f"{rest.name if rest else 'Restaurant'} is no longer open and cannot accept this order.",
                "hint": "Inform the user that the restaurant closed and offer open alternatives.",
                "safe_alternatives": nearby["safe_dishes"],
            }

        user_loc = {"lat": float(user["lat"]), "lng": float(user["lng"])}
        rloc = {"lat": float(rest.lat), "lng": float(rest.lng)}
        item_added_by: dict[str, str | None] = {}

        if conf.group_session_id:
            group_rows = db.execute(
                select(GroupCartItem, Dish, GroupParticipant)
                .join(Dish, GroupCartItem.dish_id == Dish.id)
                .join(GroupParticipant, GroupCartItem.participant_id == GroupParticipant.id)
                .where(GroupCartItem.session_id == conf.group_session_id)
            ).all()
            if not group_rows:
                return {
                    "ok": False,
                    "status": 409,
                    "code": "CART_MODIFIED_AFTER_PREVIEW",
                    "message": "Group cart is empty or modified after preview.",
                    "hint": "Review the group cart and preview again.",
                }
            combined_pricing = calculate_reconciled_pricing(
                [
                    {
                        "dish_id": d.id,
                        "name": d.name,
                        "unit_price": d.price,
                        "quantity": item.quantity,
                        "special_instructions": item.special_instructions,
                    }
                    for item, d, _ in group_rows
                ],
                packaging_fee=rest.packaging_fee,
                delivery_fee=rest.delivery_fee,
            )
            agg: dict[str, int] = {}
            for item, d, _ in group_rows:
                agg[d.id] = agg.get(d.id, 0) + int(item.quantity)
                prev_by = item_added_by.get(d.id)
                item_added_by[d.id] = f"{prev_by}, {item.added_by}" if prev_by else item.added_by
            live_hash = compute_cart_hash(
                rest.id,
                [{"dish_id": k, "quantity": v} for k, v in agg.items()],
                combined_pricing["grand_total"],
            )
            max_prep = max(int(d.prep_minutes) for _, d, _ in group_rows)
            eta_mins = calculate_delivery_eta_mins(max_prep, user_loc, rloc)["eta_mins"]
        else:
            live_cart = db.execute(
                select(Cart).where(Cart.user_id == uid).limit(1)
            ).scalar_one_or_none()
            if not live_cart or live_cart.restaurant_id != rest.id:
                return {
                    "ok": False,
                    "status": 409,
                    "code": "CART_MODIFIED_AFTER_PREVIEW",
                    "message": "Your cart changed after preview_order was called.",
                    "hint": "Call preview_order again to review the updated cart and receive a new confirmation_id.",
                }
            live_items = db.execute(
                select(CartItem, Dish)
                .join(Dish, CartItem.dish_id == Dish.id)
                .where(CartItem.cart_id == live_cart.id)
            ).all()
            if not live_items:
                return {
                    "ok": False,
                    "status": 409,
                    "code": "CART_MODIFIED_AFTER_PREVIEW",
                    "message": "Your cart is empty or modified after preview_order.",
                    "hint": "Add safe items and call preview_order again.",
                }
            for _, d in live_items:
                safety = check_dish_safety(_dish_to_dict(d), user["diet"], user["allergens"])
                if not safety.ok:
                    alts = _find_safe_alternatives(db, user, rest.id, rest.name, d.id, 3)
                    return {
                        "ok": False,
                        "status": 409,
                        "code": safety.code or "GUARDRAIL_VIOLATION",
                        "message": f"Cart item '{d.name}' violates safety rules: {safety.reason}",
                        "hint": "Remove the unsafe item and call preview_order again.",
                        "safe_alternatives": alts,
                    }
            live_pricing = calculate_reconciled_pricing(
                [
                    {
                        "dish_id": d.id,
                        "name": d.name,
                        "unit_price": d.price,
                        "quantity": item.quantity,
                        "special_instructions": item.special_instructions,
                    }
                    for item, d in live_items
                ],
                packaging_fee=rest.packaging_fee,
                delivery_fee=rest.delivery_fee,
            )
            live_hash = compute_cart_hash(
                rest.id,
                [{"dish_id": d.id, "quantity": item.quantity} for item, d in live_items],
                live_pricing["grand_total"],
            )
            max_prep = max(int(d.prep_minutes) for _, d in live_items)
            eta_mins = calculate_delivery_eta_mins(max_prep, user_loc, rloc)["eta_mins"]

        if live_hash != conf.cart_hash:
            return {
                "ok": False,
                "status": 409,
                "code": "CART_MODIFIED_AFTER_PREVIEW",
                "message": "Cart contents or total changed after preview_order was called.",
                "hint": "Call preview_order again to review the latest itemized total and get a new confirmation_id.",
            }

        if requires_high_value_confirmation(conf.grand_total) and not confirm_high_value:
            return {
                "ok": False,
                "status": 409,
                "code": "HIGH_VALUE_RECONFIRMATION_REQUIRED",
                "message": f"Order total is ₹{conf.grand_total} (> ₹2,000). Explicit second confirmation is required.",
                "hint": "Ask the user to explicitly confirm the >₹2,000 total, then call place_order again with confirm_high_value: true.",
            }

        conf.consumed_at = now
        snap = conf.pricing_snapshot
        final_address = (delivery_address or "").strip() or user["address"]
        order_row = Order(
            order_code=_generate_order_code(),
            user_id=uid,
            restaurant_id=rest.id,
            confirmation_id=conf.id,
            group_session_id=conf.group_session_id,
            status="PLACED",
            items_subtotal=int(snap["items_subtotal"]),
            packaging_fee=int(snap["packaging_fee"]),
            delivery_fee=int(snap["delivery_fee"]),
            taxes=int(snap["taxes"]),
            grand_total=int(conf.grand_total),
            eta_minutes=eta_mins,
            delivery_address=final_address,
            placed_at=now,
        )
        db.add(order_row)
        db.flush()

        order_item_rows: list[OrderItem] = []
        for s_item in snap.get("items", []):
            oi = OrderItem(
                order_id=order_row.id,
                dish_id=str(s_item["dish_id"]),
                dish_name=str(s_item["name"]),
                unit_price=int(s_item["unit_price"]),
                quantity=int(s_item["quantity"]),
                line_total=int(s_item["line_total"]),
                special_instructions=s_item.get("special_instructions"),
                added_by=item_added_by.get(str(s_item["dish_id"])),
            )
            db.add(oi)
            order_item_rows.append(oi)

        if conf.group_session_id:
            gs = db.get(GroupSession, conf.group_session_id)
            if gs:
                gs.status = "ORDERED"
                gs.order_id = order_row.id
        else:
            db.execute(delete(Cart).where(Cart.user_id == uid))

        db.commit()
        db.refresh(order_row)

        sim = compute_simulated_order_state(
            status=order_row.status,
            placed_at=order_row.placed_at,
            eta_minutes=order_row.eta_minutes,
            now=now,
        )
        return {
            "ok": True,
            "data": _serialize_order(order_row, rest.name, order_item_rows, sim),
            "applied_guardrails": _build_applied_guardrails(user, user["diet"]),
        }


def _is_uuid(value: str) -> bool:
    try:
        uuid.UUID(value)
        return True
    except ValueError:
        return False


def _advance_and_hydrate(db: Any, order: Order, restaurant_name: str) -> dict[str, Any]:
    sim = compute_simulated_order_state(
        status=order.status,
        placed_at=order.placed_at,
        eta_minutes=order.eta_minutes,
        accepted_at=order.accepted_at,
        preparing_at=order.preparing_at,
        out_for_delivery_at=order.out_for_delivery_at,
        delivered_at=order.delivered_at,
        cancelled_at=order.cancelled_at,
    )
    if sim["changed"]:
        order.status = sim["status"]
        order.accepted_at = sim["timestamps"]["accepted_at"]
        order.preparing_at = sim["timestamps"]["preparing_at"]
        order.out_for_delivery_at = sim["timestamps"]["out_for_delivery_at"]
        order.delivered_at = sim["timestamps"]["delivered_at"]
        db.commit()

    items = db.execute(select(OrderItem).where(OrderItem.order_id == order.id)).scalars().all()
    return _serialize_order(order, restaurant_name, items, sim)


def track_order(user: dict[str, Any], order_id: str | None = None) -> dict[str, Any]:
    uid = uuid.UUID(user["id"])
    with get_session() as db:
        if order_id and order_id.strip():
            trimmed = order_id.strip()
            cond = (
                or_(Order.id == uuid.UUID(trimmed), Order.order_code == trimmed.upper())
                if _is_uuid(trimmed)
                else (Order.order_code == trimmed.upper())
            )
            found = db.execute(
                select(Order, Restaurant.name)
                .join(Restaurant, Order.restaurant_id == Restaurant.id)
                .where(Order.user_id == uid, cond)
                .limit(1)
            ).first()
        else:
            found = db.execute(
                select(Order, Restaurant.name)
                .join(Restaurant, Order.restaurant_id == Restaurant.id)
                .where(Order.user_id == uid)
                .order_by(desc(Order.placed_at))
                .limit(1)
            ).first()

        if not found:
            return {
                "ok": False,
                "status": 404,
                "code": "NOT_FOUND",
                "message": (
                    f"Order '{order_id}' was not found for your account."
                    if order_id
                    else "No orders found for your account yet."
                ),
                "hint": "Verify the order_id/order_code belongs to you or place an order first.",
            }
        order, rest_name = found
        return {"ok": True, "data": _advance_and_hydrate(db, order, rest_name)}


def list_orders(user: dict[str, Any]) -> dict[str, Any]:
    uid = uuid.UUID(user["id"])
    with get_session() as db:
        rows = db.execute(
            select(Order, Restaurant.name)
            .join(Restaurant, Order.restaurant_id == Restaurant.id)
            .where(Order.user_id == uid)
            .order_by(desc(Order.placed_at))
            .limit(30)
        ).all()
        return {"ok": True, "data": [_advance_and_hydrate(db, o, rname) for o, rname in rows]}


def cancel_order(user: dict[str, Any], order_id: str, reason: str | None = None) -> dict[str, Any]:
    uid = uuid.UUID(user["id"])
    trimmed = (order_id or "").strip()
    cond = (
        or_(Order.id == uuid.UUID(trimmed), Order.order_code == trimmed.upper())
        if _is_uuid(trimmed)
        else (Order.order_code == trimmed.upper())
    )
    with get_session() as db:
        found = db.execute(
            select(Order, Restaurant.name)
            .join(Restaurant, Order.restaurant_id == Restaurant.id)
            .where(Order.user_id == uid, cond)
            .limit(1)
        ).first()
        if not found:
            return {
                "ok": False,
                "status": 404,
                "code": "NOT_FOUND",
                "message": f"Order '{order_id}' was not found for your account.",
                "hint": "Provide a valid order_id or order_code (e.g. TWG-4829) belonging to your account.",
            }
        order, rest_name = found
        sim = compute_simulated_order_state(
            status=order.status,
            placed_at=order.placed_at,
            eta_minutes=order.eta_minutes,
            accepted_at=order.accepted_at,
            preparing_at=order.preparing_at,
            out_for_delivery_at=order.out_for_delivery_at,
            delivered_at=order.delivered_at,
            cancelled_at=order.cancelled_at,
        )
        if sim["status"] == "CANCELLED":
            return {
                "ok": False,
                "status": 409,
                "code": "ALREADY_CANCELLED",
                "message": f"Order {order.order_code} is already cancelled.",
                "hint": "Use track_order to view its final status.",
            }
        if not is_order_cancellable(sim["status"]):
            return {
                "ok": False,
                "status": 409,
                "code": "CANCELLATION_WINDOW_CLOSED",
                "message": f"Cannot cancel {order.order_code} because it is already {sim['status']}.",
                "hint": "Orders can only be cancelled during PLACED or ACCEPTED stages.",
            }

        order.status = "CANCELLED"
        order.cancelled_at = datetime.now(timezone.utc)
        order.cancel_reason = (reason or "").strip() or "Cancelled by user"
        order.accepted_at = sim["timestamps"]["accepted_at"]
        db.commit()
        return {"ok": True, "data": _advance_and_hydrate(db, order, rest_name)}


def get_user_preference_summary(user: dict[str, Any]) -> dict[str, Any]:
    uid = uuid.UUID(user["id"])
    with get_session() as db:
        recent = db.execute(
            select(Order, Restaurant.name)
            .join(Restaurant, Order.restaurant_id == Restaurant.id)
            .where(Order.user_id == uid)
            .order_by(desc(Order.placed_at))
            .limit(10)
        ).all()
        if not recent:
            return {
                "total_orders": 0,
                "favorite_restaurants": [],
                "favorite_dishes": [],
                "last_order": None,
            }

        order_ids = [o.id for o, _ in recent]
        items = db.execute(select(OrderItem).where(OrderItem.order_id.in_(order_ids))).scalars().all()
        rest_counts: dict[str, dict[str, Any]] = {}
        order_rest_map: dict[uuid.UUID, str] = {}
        for o, rname in recent:
            order_rest_map[o.id] = o.restaurant_id
            entry = rest_counts.setdefault(
                o.restaurant_id, {"restaurant_id": o.restaurant_id, "name": rname, "count": 0}
            )
            entry["count"] += 1

        dish_counts: dict[str, dict[str, Any]] = {}
        for item in items:
            entry = dish_counts.setdefault(
                item.dish_id,
                {
                    "dish_id": item.dish_id,
                    "name": item.dish_name,
                    "restaurant_id": order_rest_map.get(item.order_id, ""),
                    "count": 0,
                },
            )
            entry["count"] += int(item.quantity)

        last_order, last_rname = recent[0]
        last_items = [
            {"dish_id": i.dish_id, "name": i.dish_name, "quantity": int(i.quantity)}
            for i in items
            if i.order_id == last_order.id
        ]
        return {
            "total_orders": len(recent),
            "favorite_restaurants": sorted(rest_counts.values(), key=lambda x: -x["count"])[:3],
            "favorite_dishes": sorted(dish_counts.values(), key=lambda x: -x["count"])[:5],
            "last_order": {
                "order_code": last_order.order_code,
                "restaurant_id": last_order.restaurant_id,
                "restaurant_name": last_rname,
                "items": last_items,
                "grand_total": int(last_order.grand_total),
            },
        }


async def get_contextual_suggestions(
    user: dict[str, Any],
    override: str = "live",
) -> dict[str, Any]:
    weather = await get_city_weather(user["city"], override)
    boost_cuisines = {c.lower() for c in weather["boost_cuisines"]}
    boost_keywords = [k.lower() for k in weather["boost_keywords"]]
    user_loc = {"lat": float(user["lat"]), "lng": float(user["lng"])}

    with get_session() as db:
        rows = db.execute(
            select(Dish, Restaurant)
            .join(Restaurant, Dish.restaurant_id == Restaurant.id)
            .where(
                Restaurant.city == user["city"],
                Restaurant.is_open.is_(True),
                Dish.is_available.is_(True),
            )
            .order_by(desc(Dish.rating))
        ).all()

        scored: list[tuple[float, dict[str, Any]]] = []
        seen_names: set[str] = set()
        for d, r in rows:
            if d.price > user["default_budget"]:
                continue
            if not check_dish_safety(_dish_to_dict(d), user["diet"], user["allergens"]).ok:
                continue
            norm_name = d.name.lower().split("(")[0].strip()
            if norm_name in seen_names:
                continue

            score = float(d.rating) * 2.0 + float(r.rating)
            matched_reason: list[str] = []
            if r.cuisine.lower() in boost_cuisines:
                score += 6.0
                matched_reason.append(f"{r.cuisine} fits {weather['meal_window']}")
            kw = next((k for k in boost_keywords if k in d.name.lower()), None)
            if kw:
                score += 8.0
                matched_reason.append(f"great for {weather['condition_label']}")
            if not matched_reason:
                matched_reason.append(f"top-rated safe pick for {weather['meal_window']}")

            eta = calculate_delivery_eta_mins(d.prep_minutes, user_loc, {"lat": r.lat, "lng": r.lng})
            seen_names.add(norm_name)
            scored.append(
                (
                    score,
                    {
                        "dish_id": d.id,
                        "dish_name": d.name,
                        "restaurant_id": r.id,
                        "restaurant_name": r.name,
                        "cuisine": r.cuisine,
                        "price": int(d.price),
                        "veg_type": d.veg_type,
                        "jain_friendly": bool(d.jain_friendly),
                        "spice_level": int(d.spice_level),
                        "rating": float(d.rating),
                        "eta_mins": eta["eta_mins"],
                        "rationale": f"{weather['condition_label']} · {'; '.join(matched_reason)}",
                        "prompt": f"Order {d.name} from {r.name}",
                    },
                )
            )

        scored.sort(key=lambda x: -x[0])
        return {
            "ok": True,
            "data": {"weather": weather, "suggestions": [s for _, s in scored[:3]]},
            "applied_guardrails": _build_applied_guardrails(user, user["diet"]),
        }


def build_smart_combo(
    user: dict[str, Any],
    *,
    max_budget: int,
    max_spice: int | None = None,
    cuisine: str | None = None,
    city: str | None = None,
    diet_override: str | None = None,
    max_eta_mins: int | None = None,
    min_items: int = 2,
    max_items: int = 3,
    restaurant_id: str | None = None,
    limit: int = 3,
) -> dict[str, Any]:
    target_city = normalize_city(city) or user["city"]
    effective_diet = resolve_effective_diet(user["diet"], diet_override)
    c_lower = (cuisine or "").strip().lower()

    with get_session() as db:
        conds = [Restaurant.city == target_city, Restaurant.is_open.is_(True)]
        if restaurant_id:
            conds.append(Restaurant.id == str(restaurant_id))
        rest_rows = db.execute(select(Restaurant).where(and_(*conds))).scalars().all()
        if c_lower:
            rest_rows = [r for r in rest_rows if c_lower in r.cuisine.lower()]

        if not rest_rows:
            return {
                "ok": False,
                "status": 404,
                "code": "NO_OPEN_RESTAURANTS",
                "message": f"No open restaurants matched in {target_city}.",
                "hint": "Broaden the cuisine filter or switch to another city.",
            }

        rest_ids = [r.id for r in rest_rows]
        dish_rows = (
            db.execute(
                select(Dish).where(Dish.restaurant_id.in_(rest_ids), Dish.is_available.is_(True))
            )
            .scalars()
            .all()
        )
        dishes_by_rest: dict[str, list[dict[str, Any]]] = {}
        for d in dish_rows:
            dishes_by_rest.setdefault(d.restaurant_id, []).append(_dish_to_dict(d))

        candidates = [
            {
                "id": r.id,
                "name": r.name,
                "city": r.city,
                "cuisine": r.cuisine,
                "rating": float(r.rating),
                "is_open": bool(r.is_open),
                "lat": float(r.lat),
                "lng": float(r.lng),
                "delivery_fee": int(r.delivery_fee),
                "packaging_fee": int(r.packaging_fee),
                "dishes": dishes_by_rest.get(r.id, []),
            }
            for r in rest_rows
        ]
        user_loc = {"lat": float(user["lat"]), "lng": float(user["lng"])}
        bundles = build_meal_bundles(
            candidates,
            user_loc,
            effective_diet,
            user["allergens"],
            max_budget=max_budget,
            max_spice=max_spice,
            max_eta_mins=max_eta_mins,
            min_items=min_items,
            max_items=max_items,
            limit=limit,
        )

    if not bundles:
        return {
            "ok": False,
            "status": 404,
            "code": "NO_COMBO_FOUND",
            "message": f"Could not build a safe combo under ₹{max_budget} (including fees & 5% GST) in {target_city}.",
            "hint": "Increase max_budget slightly or relax max_spice / cuisine.",
        }
    return {
        "ok": True,
        "data": {
            "city": target_city,
            "effective_diet": effective_diet,
            "max_budget": max_budget,
            "bundles": bundles,
        },
        "applied_guardrails": _build_applied_guardrails(user, effective_diet),
    }


def find_dish_swaps(
    user: dict[str, Any],
    *,
    goal: str,
    dish_id: str | None = None,
    dish_query: str | None = None,
    max_spice: int | None = None,
    max_price: int | None = None,
    same_restaurant_only: bool = False,
    limit: int = 5,
) -> dict[str, Any]:
    uid = uuid.UUID(user["id"])
    with get_session() as db:
        source_dish: Dish | None = None
        source_rest: Restaurant | None = None

        if dish_id:
            found = db.execute(
                select(Dish, Restaurant)
                .join(Restaurant, Dish.restaurant_id == Restaurant.id)
                .where(Dish.id == str(dish_id))
                .limit(1)
            ).first()
            if found:
                source_dish, source_rest = found
        else:
            cart = db.execute(select(Cart).where(Cart.user_id == uid).limit(1)).scalar_one_or_none()
            if cart:
                cart_rows = db.execute(
                    select(CartItem, Dish)
                    .join(Dish, CartItem.dish_id == Dish.id)
                    .where(CartItem.cart_id == cart.id)
                ).all()
                q = (dish_query or "").strip().lower()
                picked = None
                for _, d in cart_rows:
                    if not q or q in d.name.lower():
                        picked = d
                        break
                if picked:
                    source_dish = picked
                    source_rest = db.get(Restaurant, cart.restaurant_id)

        if not source_dish or not source_rest:
            return {
                "ok": False,
                "status": 404,
                "code": "SWAP_SOURCE_NOT_FOUND",
                "message": "Could not identify the dish to swap.",
                "hint": "Provide a valid dish_id or add a dish to cart first.",
            }

        cand_rows = db.execute(
            select(Dish, Restaurant)
            .join(Restaurant, Dish.restaurant_id == Restaurant.id)
            .where(Restaurant.city == user["city"], Restaurant.is_open.is_(True))
        ).all()
        candidates = [
            {
                **_dish_to_dict(d),
                "restaurant_name": r.name,
                "cuisine": r.cuisine,
                "is_open": bool(r.is_open),
            }
            for d, r in cand_rows
        ]
        swaps = find_dish_swap_candidates(
            {
                "id": source_dish.id,
                "restaurant_id": source_rest.id,
                "cuisine": source_rest.cuisine,
                "name": source_dish.name,
                "spice_level": int(source_dish.spice_level),
                "price": int(source_dish.price),
                "prep_minutes": int(source_dish.prep_minutes),
            },
            candidates,
            user["diet"],
            user["allergens"],
            goal=goal,
            max_spice=max_spice,
            max_price=max_price,
            same_restaurant_only=same_restaurant_only,
            limit=limit,
        )

    return {
        "ok": True,
        "data": {
            "source_dish": {
                "dish_id": source_dish.id,
                "name": source_dish.name,
                "restaurant_id": source_rest.id,
                "restaurant_name": source_rest.name,
                "spice_level": int(source_dish.spice_level),
                "price": int(source_dish.price),
                "prep_minutes": int(source_dish.prep_minutes),
            },
            "goal": goal,
            "swaps": swaps,
        },
        "applied_guardrails": _build_applied_guardrails(user, user["diet"]),
    }
