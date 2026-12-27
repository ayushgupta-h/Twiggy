from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import Request
from sqlalchemy import delete, select

from twiggy_backend.config import get_settings
from twiggy_backend.db.models import (
    Dish,
    GroupCartItem,
    GroupParticipant,
    GroupSession,
    OrderConfirmation,
    Restaurant,
)
from twiggy_backend.db.session import get_session
from twiggy_backend.domain.auth import extract_bearer_token, hash_token
from twiggy_backend.domain.eta import calculate_delivery_eta_mins
from twiggy_backend.domain.guardrails import (
    check_dish_allergens,
    check_dish_safety,
    normalize_allergens,
    normalize_diet,
    requires_high_value_confirmation,
)
from twiggy_backend.domain.pricing import (
    calculate_group_splits,
    calculate_reconciled_pricing,
    compute_cart_hash,
)
from twiggy_backend.domain.sanitizer import wrap_untrusted_catalog_text
from .auth_service import authenticate_request


def _generate_share_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"
    return "".join(alphabet[secrets.randbelow(len(alphabet))] for _ in range(10))


def _iso(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def create_group_session(host_user: dict[str, Any], restaurant_id: str) -> dict[str, Any]:
    with get_session() as db:
        rest = db.get(Restaurant, str(restaurant_id))
        if not rest:
            return {
                "ok": False,
                "status": 404,
                "code": "RESTAURANT_NOT_FOUND",
                "message": f"Restaurant '{restaurant_id}' not found.",
                "hint": "Choose an open restaurant using search_restaurants first.",
            }
        if not rest.is_open:
            return {
                "ok": False,
                "status": 409,
                "code": "RESTAURANT_CLOSED",
                "message": f"{rest.name} is currently closed and cannot host a group order.",
                "hint": "Select an open restaurant instead.",
            }

        share_code = _generate_share_code()
        session = GroupSession(
            share_code=share_code,
            host_user_id=uuid.UUID(host_user["id"]),
            restaurant_id=rest.id,
            status="OPEN",
        )
        db.add(session)
        db.flush()

        db.add(
            GroupParticipant(
                session_id=session.id,
                user_id=uuid.UUID(host_user["id"]),
                display_name=host_user["name"],
                diet=host_user["diet"],
                allergens=list(host_user["allergens"]),
                is_host=True,
            )
        )
        db.commit()
        return {
            "ok": True,
            "data": {
                "session_id": str(session.id),
                "share_code": share_code,
                "share_url": f"{get_settings().app_url}/group/{share_code}",
                "restaurant_id": rest.id,
                "restaurant_name": rest.name,
            },
        }


def get_group_cart(share_code: str) -> dict[str, Any]:
    with get_session() as db:
        session = db.execute(
            select(GroupSession).where(GroupSession.share_code == share_code).limit(1)
        ).scalar_one_or_none()
        if not session:
            return {
                "ok": False,
                "status": 404,
                "code": "GROUP_NOT_FOUND",
                "message": f"Group order '{share_code}' was not found.",
                "hint": "Check the share link or create a new group order.",
            }
        rest = db.get(Restaurant, session.restaurant_id)
        if not rest:
            return {
                "ok": False,
                "status": 404,
                "code": "RESTAURANT_NOT_FOUND",
                "message": "Restaurant for this group session no longer exists.",
                "hint": "Start a new group order.",
            }

        participants = (
            db.execute(
                select(GroupParticipant).where(GroupParticipant.session_id == session.id)
            )
            .scalars()
            .all()
        )
        item_rows = db.execute(
            select(GroupCartItem, Dish)
            .join(Dish, GroupCartItem.dish_id == Dish.id)
            .where(GroupCartItem.session_id == session.id)
        ).all()

        pricing = calculate_reconciled_pricing(
            [
                {
                    "dish_id": d.id,
                    "name": d.name,
                    "unit_price": d.price,
                    "quantity": item.quantity,
                    "special_instructions": item.special_instructions,
                }
                for item, d in item_rows
            ],
            packaging_fee=rest.packaging_fee,
            delivery_fee=rest.delivery_fee,
        )

        subtotals: dict[str, int] = {}
        for item, d in item_rows:
            pid = str(item.participant_id)
            subtotals[pid] = subtotals.get(pid, 0) + int(d.price) * int(item.quantity)

        splits = calculate_group_splits(
            [
                {
                    "participant_id": str(p.id),
                    "display_name": p.display_name,
                    "items_subtotal": subtotals.get(str(p.id), 0),
                }
                for p in participants
            ],
            pricing,
        )

        cross_warnings: list[dict[str, Any]] = []
        for item, d in item_rows:
            for p in participants:
                if p.id == item.participant_id or not p.allergens:
                    continue
                check = check_dish_allergens(
                    {"name": d.name, "allergens": list(d.allergens or []), "description": d.description},
                    p.allergens,
                )
                if not check.ok:
                    cross_warnings.append(
                        {
                            "dish_id": d.id,
                            "dish_name": d.name,
                            "added_by": item.added_by,
                            "affected_participant": p.display_name,
                            "matched_allergens": check.matched_allergens,
                            "message": f"Cross-allergen warning: {item.added_by}'s '{d.name}' contains {', '.join(check.matched_allergens)} (restricted for {p.display_name}).",
                        }
                    )

        return {
            "ok": True,
            "data": {
                "session_id": str(session.id),
                "share_code": session.share_code,
                "share_url": f"{get_settings().app_url}/group/{session.share_code}",
                "status": session.status,
                "order_id": str(session.order_id) if session.order_id else None,
                "restaurant": {
                    "restaurant_id": rest.id,
                    "name": rest.name,
                    "city": rest.city,
                    "cuisine": rest.cuisine,
                    "is_open": bool(rest.is_open),
                    "delivery_fee": int(rest.delivery_fee),
                    "packaging_fee": int(rest.packaging_fee),
                    "description": wrap_untrusted_catalog_text(rest.description),
                },
                "participants": [
                    {
                        "participant_id": str(p.id),
                        "display_name": p.display_name,
                        "diet": normalize_diet(p.diet),
                        "allergens": normalize_allergens(p.allergens),
                        "is_host": bool(p.is_host),
                    }
                    for p in participants
                ],
                "items": [
                    {
                        "id": str(item.id),
                        "dish_id": d.id,
                        "name": d.name,
                        "unit_price": int(d.price),
                        "quantity": int(item.quantity),
                        "line_total": int(d.price) * int(item.quantity),
                        "added_by": item.added_by,
                        "participant_id": str(item.participant_id),
                        "allergens": list(d.allergens or []),
                        "special_instructions": item.special_instructions,
                    }
                    for item, d in item_rows
                ],
                "pricing": pricing,
                "splits": splits,
                "cross_allergen_warnings": cross_warnings,
                "requires_high_value_ack": requires_high_value_confirmation(pricing["grand_total"]),
            },
            "warnings": [w["message"] for w in cross_warnings] or None,
        }


def join_group_session(
    share_code: str,
    *,
    display_name: str,
    diet: str = "veg",
    allergens: list[str] | None = None,
) -> dict[str, Any]:
    with get_session() as db:
        session = db.execute(
            select(GroupSession).where(GroupSession.share_code == share_code).limit(1)
        ).scalar_one_or_none()
        if not session:
            return {
                "ok": False,
                "status": 404,
                "code": "GROUP_NOT_FOUND",
                "message": "Group order not found.",
                "hint": "Check the share link.",
            }
        if session.status != "OPEN":
            return {
                "ok": False,
                "status": 409,
                "code": "GROUP_LOCKED",
                "message": "This group order is already locked for checkout.",
                "hint": "Ask the host to start a new group order.",
            }

        raw_guest_token = f"grp_{secrets.token_hex(24)}"
        participant = GroupParticipant(
            session_id=session.id,
            display_name=display_name.strip(),
            diet=normalize_diet(diet),
            allergens=normalize_allergens(allergens or []),
            guest_token_hash=hash_token(raw_guest_token),
            is_host=False,
        )
        db.add(participant)
        db.commit()
        db.refresh(participant)
        return {
            "ok": True,
            "data": {
                "guest_token": raw_guest_token,
                "participant": {
                    "participant_id": str(participant.id),
                    "display_name": participant.display_name,
                    "diet": participant.diet,
                    "allergens": list(participant.allergens),
                    "is_host": False,
                },
            },
        }


async def authenticate_group_actor(request: Request, share_code: str) -> dict[str, Any]:
    with get_session() as db:
        session = db.execute(
            select(GroupSession).where(GroupSession.share_code == share_code).limit(1)
        ).scalar_one_or_none()
        if not session:
            return {
                "ok": False,
                "status": 404,
                "code": "GROUP_NOT_FOUND",
                "message": "Group order not found.",
            }
        session_id = session.id

        raw = extract_bearer_token(
            request.headers.get("authorization"),
            request.headers.get("cookie"),
        )
        if raw and raw.startswith("grp_"):
            part = db.execute(
                select(GroupParticipant)
                .where(
                    GroupParticipant.session_id == session_id,
                    GroupParticipant.guest_token_hash == hash_token(raw),
                )
                .limit(1)
            ).scalar_one_or_none()
            if not part:
                return {
                    "ok": False,
                    "status": 401,
                    "code": "INVALID_GUEST_TOKEN",
                    "message": "Invalid guest token for this group session.",
                }
            return {
                "ok": True,
                "session_id": str(session_id),
                "share_code": share_code,
                "actor": {
                    "participant_id": str(part.id),
                    "display_name": part.display_name,
                    "diet": normalize_diet(part.diet),
                    "allergens": normalize_allergens(part.allergens),
                    "is_host": bool(part.is_host),
                },
            }

    auth = await authenticate_request(request)
    if not auth["ok"]:
        return auth

    user = auth["user"]
    with get_session() as db:
        uid = uuid.UUID(user["id"])
        part = db.execute(
            select(GroupParticipant)
            .where(GroupParticipant.session_id == session_id, GroupParticipant.user_id == uid)
            .limit(1)
        ).scalar_one_or_none()
        if not part:
            session = db.get(GroupSession, session_id)
            part = GroupParticipant(
                session_id=session_id,
                user_id=uid,
                display_name=user["name"],
                diet=user["diet"],
                allergens=list(user["allergens"]),
                is_host=bool(session and session.host_user_id == uid),
            )
            db.add(part)
            db.commit()
            db.refresh(part)
        return {
            "ok": True,
            "session_id": str(session_id),
            "share_code": share_code,
            "actor": {
                "participant_id": str(part.id),
                "display_name": part.display_name,
                "diet": normalize_diet(part.diet),
                "allergens": normalize_allergens(part.allergens),
                "is_host": bool(part.is_host),
            },
        }


def add_group_item(
    session_id: str,
    share_code: str,
    actor: dict[str, Any],
    *,
    dish_id: str,
    quantity: int,
    mode: str = "add",
    special_instructions: str | None = None,
) -> dict[str, Any]:
    sid = uuid.UUID(session_id)
    pid = uuid.UUID(actor["participant_id"])
    qty = int(quantity)

    with get_session() as db:
        session = db.get(GroupSession, sid)
        if not session or session.status != "OPEN":
            return {
                "ok": False,
                "status": 409,
                "code": "GROUP_LOCKED",
                "message": "This group cart is locked and cannot be edited.",
                "hint": "Only OPEN group carts accept new items.",
            }
        dish = db.get(Dish, str(dish_id))
        if not dish or dish.restaurant_id != session.restaurant_id:
            return {
                "ok": False,
                "status": 404,
                "code": "DISH_NOT_FOUND",
                "message": "Dish not found for this group order's restaurant.",
                "hint": "Pick a dish from the group order restaurant's menu.",
            }

        if qty == 0:
            db.execute(
                delete(GroupCartItem).where(
                    GroupCartItem.participant_id == pid,
                    GroupCartItem.dish_id == dish.id,
                )
            )
            db.commit()
        else:
            safety = check_dish_safety(
                {
                    "name": dish.name,
                    "veg_type": dish.veg_type,
                    "jain_friendly": dish.jain_friendly,
                    "allergens": list(dish.allergens or []),
                    "description": dish.description,
                },
                actor["diet"],
                actor["allergens"],
            )
            if not safety.ok:
                return {
                    "ok": False,
                    "status": 409,
                    "code": safety.code or "GUARDRAIL_VIOLATION",
                    "message": safety.reason or f"{dish.name} violates your dietary/allergen settings.",
                    "hint": "Select a dish compatible with your diet and allergen profile.",
                }

            existing = db.execute(
                select(GroupCartItem)
                .where(
                    GroupCartItem.participant_id == pid,
                    GroupCartItem.dish_id == dish.id,
                )
                .limit(1)
            ).scalar_one_or_none()
            if existing:
                existing.quantity = qty if mode == "set" else min(50, int(existing.quantity) + qty)
                if special_instructions is not None:
                    existing.special_instructions = special_instructions
            else:
                db.add(
                    GroupCartItem(
                        session_id=sid,
                        participant_id=pid,
                        dish_id=dish.id,
                        quantity=qty,
                        special_instructions=special_instructions,
                        added_by=actor["display_name"],
                    )
                )
            db.commit()

    return get_group_cart(share_code)


def preview_group_order(host_user: dict[str, Any], share_code: str) -> dict[str, Any]:
    uid = uuid.UUID(host_user["id"])
    with get_session() as db:
        session = db.execute(
            select(GroupSession).where(GroupSession.share_code == share_code).with_for_update()
        ).scalar_one_or_none()
        if not session:
            return {
                "ok": False,
                "status": 404,
                "code": "GROUP_NOT_FOUND",
                "message": "Group session not found.",
                "hint": "Check the share code.",
            }
        if session.host_user_id != uid:
            return {
                "ok": False,
                "status": 403,
                "code": "FORBIDDEN",
                "message": "Only the host can lock and preview the group order.",
                "hint": "Ask the host to complete checkout.",
            }
        if session.status == "ORDERED":
            return {
                "ok": False,
                "status": 409,
                "code": "ALREADY_ORDERED",
                "message": "This group order has already been placed.",
                "hint": "Track the placed order instead.",
            }

        rest = db.get(Restaurant, session.restaurant_id)
        if not rest or not rest.is_open:
            return {
                "ok": False,
                "status": 409,
                "code": "RESTAURANT_CLOSED",
                "message": "Restaurant is closed and cannot accept this group order.",
                "hint": "Choose an open restaurant.",
            }

        item_rows = db.execute(
            select(GroupCartItem, Dish)
            .join(Dish, GroupCartItem.dish_id == Dish.id)
            .where(GroupCartItem.session_id == session.id)
        ).all()
        if not item_rows:
            return {
                "ok": False,
                "status": 400,
                "code": "EMPTY_CART",
                "message": "Group cart has no items yet.",
                "hint": "Have at least one participant add a dish first.",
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
                for item, d in item_rows
            ],
            packaging_fee=rest.packaging_fee,
            delivery_fee=rest.delivery_fee,
        )
        agg: dict[str, int] = {}
        for item, d in item_rows:
            agg[d.id] = agg.get(d.id, 0) + int(item.quantity)
        cart_hash = compute_cart_hash(
            rest.id,
            [{"dish_id": k, "quantity": v} for k, v in agg.items()],
            pricing["grand_total"],
        )
        max_prep = max(int(d.prep_minutes) for _, d in item_rows)
        eta = calculate_delivery_eta_mins(
            max_prep,
            {"lat": float(host_user["lat"]), "lng": float(host_user["lng"])},
            {"lat": float(rest.lat), "lng": float(rest.lng)},
        )["eta_mins"]
        requires_hv = requires_high_value_confirmation(pricing["grand_total"])
        conf_id = f"conf_{secrets.token_hex(8)}"
        expires_at = datetime.now(timezone.utc) + timedelta(minutes=5)

        session.status = "LOCKED"
        session.locked_at = datetime.now(timezone.utc)
        db.add(
            OrderConfirmation(
                id=conf_id,
                user_id=uid,
                restaurant_id=rest.id,
                group_session_id=session.id,
                cart_hash=cart_hash,
                pricing_snapshot=pricing,
                grand_total=int(pricing["grand_total"]),
                requires_high_value_ack=requires_hv,
                expires_at=expires_at,
            )
        )
        db.commit()

    cart_view = get_group_cart(share_code)
    return {
        "ok": True,
        "data": {
            "confirmation_id": conf_id,
            "expires_at": _iso(expires_at),
            "eta_mins": eta,
            "pricing": pricing,
            "splits": cart_view["data"]["splits"] if cart_view["ok"] else [],
            "cross_allergen_warnings": cart_view["data"]["cross_allergen_warnings"]
            if cart_view["ok"]
            else [],
            "requires_high_value_ack": requires_hv,
        },
        "warnings": cart_view.get("warnings") if cart_view["ok"] else None,
    }
