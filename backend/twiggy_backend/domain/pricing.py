from __future__ import annotations

import hashlib
import math
from typing import Any, Sequence

GST_RATE = 0.05


def _js_round(value: float) -> int:
    """Matches JavaScript Math.round half-up for non-negative currency amounts."""
    return math.floor(value + 0.5)


def calculate_reconciled_pricing(
    items: Sequence[dict[str, Any]],
    packaging_fee: int | float,
    delivery_fee: int | float,
) -> dict[str, Any]:
    line_items: list[dict[str, Any]] = []
    for item in items:
        qty = int(item.get("quantity", 0))
        if qty <= 0:
            continue
        unit_price = _js_round(float(item["unit_price"]))
        rounded_qty = _js_round(float(qty))
        line_items.append(
            {
                "dish_id": str(item["dish_id"]),
                "name": str(item["name"]),
                "unit_price": unit_price,
                "quantity": rounded_qty,
                "line_total": unit_price * rounded_qty,
                "special_instructions": item.get("special_instructions"),
            }
        )

    items_subtotal = sum(i["line_total"] for i in line_items)
    has_items = len(line_items) > 0
    pkg = _js_round(float(packaging_fee)) if has_items else 0
    dlv = _js_round(float(delivery_fee)) if has_items else 0
    taxes = _js_round(items_subtotal * GST_RATE) if has_items else 0
    grand_total = items_subtotal + pkg + dlv + taxes

    return {
        "items_subtotal": items_subtotal,
        "packaging_fee": pkg,
        "delivery_fee": dlv,
        "taxes": taxes,
        "grand_total": grand_total,
        "currency": "INR",
        "items": line_items,
    }


def compute_cart_hash(
    restaurant_id: str,
    items: Sequence[dict[str, Any]],
    grand_total: int | float,
) -> str:
    sorted_pairs = sorted(
        f"{item['dish_id']}:{int(item['quantity'])}"
        for item in items
        if int(item.get("quantity", 0)) > 0
    )
    canonical = f"{restaurant_id}|{','.join(sorted_pairs)}|{_js_round(float(grand_total))}"
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def calculate_group_splits(
    participants: Sequence[dict[str, Any]],
    pricing: dict[str, Any],
) -> list[dict[str, Any]]:
    shared_pool = int(pricing["packaging_fee"]) + int(pricing["delivery_fee"]) + int(pricing["taxes"])
    if not participants:
        return []

    subtotal = int(pricing["items_subtotal"])
    active = [p for p in participants if int(p["items_subtotal"]) > 0]
    if not active or subtotal <= 0:
        return [
            {
                "participant_id": p["participant_id"],
                "display_name": p["display_name"],
                "items_subtotal": 0,
                "shared_fees_and_taxes": 0,
                "total_owed": 0,
            }
            for p in participants
        ]

    shares: dict[str, int] = {}
    allocated = 0
    for p in active:
        share = (shared_pool * int(p["items_subtotal"])) // subtotal
        shares[p["participant_id"]] = share
        allocated += share

    remainder = shared_pool - allocated
    if remainder != 0:
        largest = sorted(
            active,
            key=lambda p: (-int(p["items_subtotal"]), str(p["participant_id"])),
        )[0]
        pid = largest["participant_id"]
        shares[pid] = shares.get(pid, 0) + remainder

    return [
        {
            "participant_id": p["participant_id"],
            "display_name": p["display_name"],
            "items_subtotal": int(p["items_subtotal"]),
            "shared_fees_and_taxes": shares.get(p["participant_id"], 0),
            "total_owed": int(p["items_subtotal"]) + shares.get(p["participant_id"], 0),
        }
        for p in participants
    ]
