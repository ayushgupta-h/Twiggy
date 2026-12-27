from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

OrderStatus = Literal[
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
]

STATUS_THRESHOLDS_SEC: dict[str, int] = {
    "ACCEPTED": 15,
    "PREPARING": 35,
    "OUT_FOR_DELIVERY": 65,
    "DELIVERED": 100,
}

ORDER_TIMELINE_STEPS: tuple[OrderStatus, ...] = (
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
)

STATUS_LABELS: dict[str, str] = {
    "PLACED": "Order placed",
    "ACCEPTED": "Restaurant accepted",
    "PREPARING": "Preparing your food",
    "OUT_FOR_DELIVERY": "Out for delivery",
    "DELIVERED": "Delivered",
    "CANCELLED": "Cancelled",
}

STATUS_RANK: dict[str, int] = {
    "PLACED": 0,
    "ACCEPTED": 1,
    "PREPARING": 2,
    "OUT_FOR_DELIVERY": 3,
    "DELIVERED": 4,
}


def _to_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _iso(dt: datetime | None) -> str | None:
    u = _to_utc(dt)
    return u.isoformat().replace("+00:00", "Z") if u else None


def normalize_order_status(raw: str) -> OrderStatus:
    upper = raw.upper()
    if upper in (
        "PLACED",
        "ACCEPTED",
        "PREPARING",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
        "CANCELLED",
    ):
        return upper  # type: ignore[return-value]
    return "PLACED"


def is_order_cancellable(status: str) -> bool:
    return status.upper() in ("PLACED", "ACCEPTED")


def _build_timeline(
    current_status: OrderStatus,
    placed_at: datetime,
    timestamps: dict[str, datetime | None],
    cancelled_at: datetime | None,
) -> list[dict[str, Any]]:
    if current_status == "CANCELLED":
        entries = [
            {
                "status": "PLACED",
                "label": STATUS_LABELS["PLACED"],
                "timestamp": _iso(placed_at),
                "completed": True,
                "current": False,
            }
        ]
        if timestamps["accepted_at"]:
            entries.append(
                {
                    "status": "ACCEPTED",
                    "label": STATUS_LABELS["ACCEPTED"],
                    "timestamp": _iso(timestamps["accepted_at"]),
                    "completed": True,
                    "current": False,
                }
            )
        entries.append(
            {
                "status": "CANCELLED",
                "label": STATUS_LABELS["CANCELLED"],
                "timestamp": _iso(cancelled_at or datetime.now(timezone.utc)),
                "completed": True,
                "current": True,
            }
        )
        return entries

    rank = STATUS_RANK[current_status]
    ts_map = {
        "PLACED": placed_at,
        "ACCEPTED": timestamps["accepted_at"],
        "PREPARING": timestamps["preparing_at"],
        "OUT_FOR_DELIVERY": timestamps["out_for_delivery_at"],
        "DELIVERED": timestamps["delivered_at"],
    }
    return [
        {
            "status": step,
            "label": STATUS_LABELS[step],
            "timestamp": _iso(ts_map[step]),
            "completed": STATUS_RANK[step] <= rank,
            "current": step == current_status,
        }
        for step in ORDER_TIMELINE_STEPS
    ]


def compute_simulated_order_state(
    *,
    status: str,
    placed_at: datetime,
    eta_minutes: int,
    accepted_at: datetime | None = None,
    preparing_at: datetime | None = None,
    out_for_delivery_at: datetime | None = None,
    delivered_at: datetime | None = None,
    cancelled_at: datetime | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    now_utc = _to_utc(now) or datetime.now(timezone.utc)
    placed_utc = _to_utc(placed_at) or now_utc
    initial = normalize_order_status(status)
    elapsed = max(0, int((now_utc - placed_utc).total_seconds()))

    timestamps: dict[str, datetime | None] = {
        "accepted_at": _to_utc(accepted_at),
        "preparing_at": _to_utc(preparing_at),
        "out_for_delivery_at": _to_utc(out_for_delivery_at),
        "delivered_at": _to_utc(delivered_at),
    }

    if initial in ("CANCELLED", "DELIVERED"):
        return {
            "status": initial,
            "changed": False,
            "elapsed_seconds": elapsed,
            "eta_remaining_mins": 0,
            "cancellable": False,
            "timestamps": timestamps,
            "timeline": _build_timeline(initial, placed_utc, timestamps, cancelled_at),
        }

    next_status: OrderStatus = "PLACED"
    if elapsed >= STATUS_THRESHOLDS_SEC["DELIVERED"]:
        next_status = "DELIVERED"
    elif elapsed >= STATUS_THRESHOLDS_SEC["OUT_FOR_DELIVERY"]:
        next_status = "OUT_FOR_DELIVERY"
    elif elapsed >= STATUS_THRESHOLDS_SEC["PREPARING"]:
        next_status = "PREPARING"
    elif elapsed >= STATUS_THRESHOLDS_SEC["ACCEPTED"]:
        next_status = "ACCEPTED"

    final_status = next_status if STATUS_RANK[next_status] > STATUS_RANK[initial] else initial
    final_rank = STATUS_RANK[final_status]

    if final_rank >= 1 and not timestamps["accepted_at"]:
        timestamps["accepted_at"] = placed_utc + timedelta(seconds=STATUS_THRESHOLDS_SEC["ACCEPTED"])
    if final_rank >= 2 and not timestamps["preparing_at"]:
        timestamps["preparing_at"] = placed_utc + timedelta(seconds=STATUS_THRESHOLDS_SEC["PREPARING"])
    if final_rank >= 3 and not timestamps["out_for_delivery_at"]:
        timestamps["out_for_delivery_at"] = placed_utc + timedelta(
            seconds=STATUS_THRESHOLDS_SEC["OUT_FOR_DELIVERY"]
        )
    if final_rank >= 4 and not timestamps["delivered_at"]:
        timestamps["delivered_at"] = placed_utc + timedelta(seconds=STATUS_THRESHOLDS_SEC["DELIVERED"])

    remaining_ratio = max(0.0, 1.0 - elapsed / STATUS_THRESHOLDS_SEC["DELIVERED"])
    eta_remaining = 0 if final_status == "DELIVERED" else max(1, math.ceil(eta_minutes * remaining_ratio))

    return {
        "status": final_status,
        "changed": final_status != initial,
        "elapsed_seconds": elapsed,
        "eta_remaining_mins": eta_remaining,
        "cancellable": is_order_cancellable(final_status),
        "timestamps": timestamps,
        "timeline": _build_timeline(final_status, placed_utc, timestamps, cancelled_at),
    }
