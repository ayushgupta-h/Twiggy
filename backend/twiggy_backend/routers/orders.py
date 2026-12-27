from __future__ import annotations

import asyncio
import json
from typing import Any, Literal

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator

from twiggy_backend.services.auth_service import authenticate_request
from twiggy_backend.services.commerce_service import (
    cancel_order,
    list_orders,
    place_order,
    preview_order,
    track_order,
)

router = APIRouter(prefix="/api", tags=["orders"])


class OrderActionBody(BaseModel):
    action: Literal["preview", "place"]
    confirmation_id: str | None = None
    confirm_high_value: bool = False
    delivery_address: str | None = Field(default=None, max_length=300)

    @field_validator("confirmation_id", mode="before")
    @classmethod
    def coerce_conf(cls, v: object) -> object:
        return str(v) if v is not None else v


@router.get("/orders")
async def get_orders(request: Request) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    return JSONResponse(list_orders(auth["user"]))


@router.post("/orders")
async def post_orders(request: Request, body: OrderActionBody) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    if body.action == "preview":
        res = preview_order(auth["user"])
    else:
        res = place_order(
            auth["user"],
            confirmation_id=body.confirmation_id or "",
            confirm_high_value=body.confirm_high_value,
            delivery_address=body.delivery_address,
        )
    if not res["ok"]:
        return JSONResponse(
            {"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}},
            status_code=res["status"],
        )
    return JSONResponse({
        "ok": True,
        "data": res["data"],
        "meta": {
            "user_city": auth["user"]["city"],
            "applied_guardrails": res.get("applied_guardrails", []),
            "warnings": res.get("warnings") or [],
        },
    })


@router.get("/orders/{order_id}")
async def get_order(request: Request, order_id: str) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    res = track_order(auth["user"], order_id)
    if not res["ok"]:
        return JSONResponse({"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}}, status_code=res["status"])
    return JSONResponse({"ok": True, "data": res["data"]})


@router.delete("/orders/{order_id}")
async def delete_order(request: Request, order_id: str) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    reason: str | None = None
    try:
        payload = await request.json()
        if isinstance(payload, dict) and isinstance(payload.get("reason"), str):
            reason = payload["reason"]
    except Exception:
        pass
    res = cancel_order(auth["user"], order_id, reason)
    if not res["ok"]:
        return JSONResponse({"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}}, status_code=res["status"])
    return JSONResponse({"ok": True, "data": res["data"]})


@router.get("/orders/{order_id}/stream")
async def stream_order(request: Request, order_id: str) -> Any:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    initial = track_order(auth["user"], order_id)
    if not initial["ok"]:
        return JSONResponse(
            {"ok": False, "error": {"code": initial["code"], "message": initial["message"], "hint": initial.get("hint")}},
            status_code=initial["status"],
        )

    async def event_gen():
        last_sig = json.dumps(
            {
                "status": initial["data"]["status"],
                "eta_remaining_mins": initial["data"]["eta_remaining_mins"],
            },
            sort_keys=True,
        )
        yield f"event: status\ndata: {json.dumps(initial['data'])}\n\n"
        if initial["data"]["status"] in ("DELIVERED", "CANCELLED"):
            return

        while True:
            await asyncio.sleep(2.0)
            if await request.is_disconnected():
                break
            nxt = track_order(auth["user"], order_id)
            if not nxt["ok"]:
                yield f"event: error\ndata: {json.dumps({'code': nxt['code'], 'message': nxt['message']})}\n\n"
                break
            sig = json.dumps(
                {
                    "status": nxt["data"]["status"],
                    "eta_remaining_mins": nxt["data"]["eta_remaining_mins"],
                },
                sort_keys=True,
            )
            if sig != last_sig:
                last_sig = sig
                yield f"event: status\ndata: {json.dumps(nxt['data'])}\n\n"
            else:
                yield ": keepalive\n\n"
            if nxt["data"]["status"] in ("DELIVERED", "CANCELLED"):
                break

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
