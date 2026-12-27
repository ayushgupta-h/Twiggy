from __future__ import annotations

import random
from typing import Any

ORDER_HELP_TOPICS: tuple[dict[str, str], ...] = (
    {
        "id": "cancel_modify",
        "label": "Cancel / Modify Order",
        "description": "Check cancellation eligibility or ask Genie about changes.",
    },
    {
        "id": "missing_wrong_item",
        "label": "Missing / Wrong Item",
        "description": "Report an item mismatch, missing side, or packaging issue.",
    },
    {
        "id": "late_delivery",
        "label": "Late Delivery / ETA",
        "description": "Verify live Haversine ETA progress and order stage.",
    },
    {
        "id": "allergen_diet",
        "label": "Allergen / Diet Concern",
        "description": "Verify diet labels, allergen guardrails, or update safety profile.",
    },
    {
        "id": "billing_gst",
        "label": "Billing & GST Breakdown",
        "description": "Review subtotal, packaging, delivery fees, and 5% GST math.",
    },
    {
        "id": "general",
        "label": "General Help",
        "description": "Questions about group carts, reordering, or live tracking.",
    },
)

ORDER_HELP_FAQS: tuple[dict[str, str], ...] = (
    {
        "id": "faq-cancel",
        "question": "When can I cancel an order?",
        "answer": "Orders can be cancelled instantly while in PLACED or ACCEPTED states. Once PREPARING or later, the cancellation window closes.",
    },
    {
        "id": "faq-eta-gst",
        "question": "How are delivery ETAs and GST calculated?",
        "answer": "ETA = dish prep time + ceil((Haversine km / 22 km/h) * 60) + 5 min dispatch buffer. Checkout reconciles subtotal + packaging + delivery + 5% GST from one pricing engine.",
    },
    {
        "id": "faq-high-value",
        "question": "Why does Twiggy Genie ask twice for orders over ₹2,000?",
        "answer": "Any order with grand_total > ₹2,000 requires explicit second confirmation in place_order before consuming the single-use confirmation_id.",
    },
    {
        "id": "faq-sse",
        "question": "How does live order tracking update?",
        "answer": "Active orders progress deterministically through PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED and stream over SSE.",
    },
    {
        "id": "faq-group",
        "question": "How do group order splits and cross-allergen warnings work?",
        "answer": "Friends join with their own diet/allergen filters. Only the host can preview/place the locked order, with cross-allergen warnings and per-person splits.",
    },
)


def evaluate_order_help_guidance(order: dict[str, Any] | None) -> dict[str, Any]:
    if not order:
        return {
            "canCancelNow": False,
            "headline": "Select an order or send a general support question",
            "guidance": "Choose any order from your history to see exact cancellation eligibility and resolution prompts.",
            "recommendedAction": "Pick an order or browse the FAQs below.",
            "geniePrompt": "Help me review my recent orders and check if any order is still active.",
        }

    status = str(order["status"]).upper()
    code = order["order_code"]
    rest = order["restaurant_name"]
    total = order["grand_total"]
    eta = order.get("eta_remaining_mins", 0)

    if status in ("PLACED", "ACCEPTED"):
        return {
            "canCancelNow": True,
            "headline": f"Order {code} is eligible for instant cancellation",
            "guidance": f"Because {code} from {rest} is still in {status}, you can cancel it right now before kitchen prep begins (~{eta} min ETA).",
            "recommendedAction": "Cancel now if you ordered by mistake, or track it live.",
            "geniePrompt": f"Check status and help options for my {status} order {code} from {rest} (₹{total}).",
        }
    if status == "PREPARING":
        return {
            "canCancelNow": False,
            "headline": f"{code} is already being prepared",
            "guidance": f"The kitchen at {rest} has started preparing your order, so automated cancellation is closed (~{eta} min left).",
            "recommendedAction": "Monitor live status or log a support ticket.",
            "geniePrompt": f"My order {code} from {rest} is PREPARING (~{eta} min left). Check latest timeline and help options.",
        }
    if status == "OUT_FOR_DELIVERY":
        return {
            "canCancelNow": False,
            "headline": f"{code} is on the way",
            "guidance": f"Your order from {rest} is out for delivery with ~{eta} min remaining.",
            "recommendedAction": "Keep tracking live until drop-off.",
            "geniePrompt": f"My order {code} from {rest} is OUT_FOR_DELIVERY. Confirm ETA and receipt details.",
        }
    if status == "DELIVERED":
        return {
            "canCancelNow": False,
            "headline": f"{code} was delivered",
            "guidance": f"Need help with a missing item, billing check (₹{total}), or allergen question for {rest}?",
            "recommendedAction": "Open a ticket for post-delivery support or reorder safely.",
            "geniePrompt": f"I need help with my delivered order {code} from {rest} (₹{total}).",
        }
    if status == "CANCELLED":
        return {
            "canCancelNow": False,
            "headline": f"{code} is cancelled",
            "guidance": f"This order from {rest} was already cancelled. You can reorder safe alternatives anytime.",
            "recommendedAction": "Browse safe restaurants or ask Genie for an alternative.",
            "geniePrompt": f"My order {code} from {rest} was cancelled. Suggest safe similar dishes under my budget.",
        }
    return {
        "canCancelNow": bool(order.get("cancellable")),
        "headline": f"Status for {code}: {status.replace('_', ' ')}",
        "guidance": f"Track your order from {rest} (₹{total}) or submit a support note.",
        "recommendedAction": "Check live order status or ask Genie.",
        "geniePrompt": f"Help me with order {code} from {rest}.",
    }


def create_help_ticket_id(seed: int | None = None) -> str:
    num = abs(int(seed)) % 9000 if seed is not None else random.randint(0, 8999)
    return f"SUP-{1000 + num}"
