from __future__ import annotations

import asyncio
import json
from typing import Any, Literal

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator

from twiggy_backend.services.auth_service import authenticate_request
from twiggy_backend.services.group_service import (
    add_group_item,
    authenticate_group_actor,
    create_group_session,
    get_group_cart,
    join_group_session,
    preview_group_order,
)

router = APIRouter(prefix="/api/group", tags=["group"])


class CreateGroupBody(BaseModel):
    restaurant_id: str = Field(min_length=1)

    @field_validator("restaurant_id", mode="before")
    @classmethod
    def coerce_str(cls, v: object) -> object:
        return str(v) if v is not None else v


class JoinGroupBody(BaseModel):
    display_name: str = Field(min_length=1, max_length=60)
    diet: str = "veg"
    allergens: list[str] = Field(default_factory=list)


class GroupItemBody(BaseModel):
    dish_id: str = Field(min_length=1)
    quantity: int = Field(ge=0, le=50)
    mode: Literal["add", "set"] = "add"
    special_instructions: str | None = Field(default=None, max_length=240)

    @field_validator("dish_id", mode="before")
    @classmethod
    def coerce_dish(cls, v: object) -> object:
        return str(v) if v is not None else v


@router.post("")
async def post_group(request: Request, body: CreateGroupBody) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    res = create_group_session(auth["user"], body.restaurant_id)
    if not res["ok"]:
        return JSONResponse({"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}}, status_code=res["status"])
    return JSONResponse({"ok": True, "data": res["data"]}, status_code=201)


@router.get("/{share_code}")
async def fetch_group(share_code: str) -> JSONResponse:
    res = get_group_cart(share_code)
    if not res["ok"]:
        return JSONResponse({"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}}, status_code=res["status"])
    return JSONResponse({"ok": True, "data": res["data"], "meta": {"warnings": res.get("warnings") or []}})


@router.post("/{share_code}/join")
async def join_group(share_code: str, body: JoinGroupBody) -> JSONResponse:
    res = join_group_session(
        share_code, display_name=body.display_name, diet=body.diet, allergens=body.allergens
    )
    if not res["ok"]:
        return JSONResponse({"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}}, status_code=res["status"])
    return JSONResponse({"ok": True, "data": res["data"]}, status_code=201)


@router.post("/{share_code}/items")
async def group_items(request: Request, share_code: str, body: GroupItemBody) -> JSONResponse:
    auth = await authenticate_group_actor(request, share_code)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    res = add_group_item(
        auth["session_id"],
        share_code,
        auth["actor"],
        dish_id=body.dish_id,
        quantity=body.quantity,
        mode=body.mode,
        special_instructions=body.special_instructions,
    )
    if not res["ok"]:
        return JSONResponse({"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}}, status_code=res["status"])
    return JSONResponse({"ok": True, "data": res["data"], "meta": {"warnings": res.get("warnings") or []}})


@router.post("/{share_code}/preview")
async def group_preview(request: Request, share_code: str) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    res = preview_group_order(auth["user"], share_code)
    if not res["ok"]:
        return JSONResponse({"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}}, status_code=res["status"])
    return JSONResponse({"ok": True, "data": res["data"], "meta": {"warnings": res.get("warnings") or []}})


@router.get("/{share_code}/stream")
async def stream_group(request: Request, share_code: str) -> Any:
    initial = get_group_cart(share_code)
    if not initial["ok"]:
        return JSONResponse({"ok": False, "error": {"code": initial["code"], "message": initial["message"]}}, status_code=initial["status"])

    def _sig(data: dict[str, Any]) -> str:
        return json.dumps(
            {
                "status": data["status"],
                "items": [f"{i['id']}:{i['quantity']}" for i in data["items"]],
                "participants": [p["participant_id"] for p in data["participants"]],
            },
            sort_keys=True,
        )

    async def event_gen():
        last = _sig(initial["data"])
        yield f"event: group\ndata: {json.dumps(initial['data'])}\n\n"
        while True:
            await asyncio.sleep(2.0)
            if await request.is_disconnected():
                break
            nxt = get_group_cart(share_code)
            if not nxt["ok"]:
                break
            s = _sig(nxt["data"])
            if s != last:
                last = s
                yield f"event: group\ndata: {json.dumps(nxt['data'])}\n\n"
            else:
                yield ": keepalive\n\n"
            if nxt["data"]["status"] == "ORDERED":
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
