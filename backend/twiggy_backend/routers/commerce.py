from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator

from twiggy_backend.domain.cities import get_city_info, normalize_city
from twiggy_backend.services.auth_service import authenticate_request
from twiggy_backend.services.commerce_service import (
    add_to_cart,
    build_smart_combo,
    clear_cart,
    find_dish_swaps,
    get_contextual_suggestions,
    get_menu,
    search_restaurants,
    view_cart,
)

router = APIRouter(prefix="/api", tags=["commerce"])

_VALID_OVERRIDES = {"live", "monsoon_rain", "heatwave_38", "late_night"}


class CartAddBody(BaseModel):
    dish_id: str = Field(min_length=1)
    quantity: int = Field(ge=0, le=50)
    mode: Literal["add", "set"] = "add"
    replace_dish_id: str | None = None
    special_instructions: str | None = Field(default=None, max_length=240)

    @field_validator("dish_id", "replace_dish_id", mode="before")
    @classmethod
    def coerce_str(cls, v: object) -> object:
        return str(v) if v is not None else v


class ComboBody(BaseModel):
    max_budget: int = Field(ge=100, le=20000)
    max_spice: int | None = Field(default=None, ge=0, le=5)
    cuisine: str | None = None
    city: str | None = None
    diet_override: str | None = None
    max_eta_mins: int | None = Field(default=None, ge=1, le=180)
    min_items: int = Field(default=2, ge=2, le=3)
    max_items: int = Field(default=3, ge=2, le=3)
    restaurant_id: str | None = None
    limit: int = Field(default=3, ge=1, le=5)

    @field_validator("restaurant_id", mode="before")
    @classmethod
    def coerce_rest(cls, v: object) -> object:
        return str(v) if v is not None else v


class SwapBody(BaseModel):
    dish_id: str | None = None
    dish_query: str | None = Field(default=None, max_length=120)
    goal: Literal["less_spicy", "spicier", "cheaper", "faster", "similar_safe"]
    max_spice: int | None = Field(default=None, ge=0, le=5)
    max_price: int | None = Field(default=None, ge=0, le=20000)
    same_restaurant_only: bool = False
    limit: int = Field(default=5, ge=1, le=10)

    @field_validator("dish_id", mode="before")
    @classmethod
    def coerce_dish(cls, v: object) -> object:
        return str(v) if v is not None else v


@router.get("/restaurants")
async def list_restaurants(
    request: Request,
    query: str | None = None,
    q: str | None = None,
    cuisine: str | None = None,
    city: str | None = None,
    diet: str | None = None,
    diet_override: str | None = None,
    max_price: int | None = None,
    min_rating: float | None = None,
    max_eta_mins: int | None = None,
    spice_level: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    open_only: str | None = Query(default="true"),
    limit: int = 10,
) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    res = search_restaurants(
        auth["user"],
        query=query or q,
        cuisine=cuisine,
        city=city,
        diet_override=diet or diet_override,
        max_price=max_price,
        min_rating=min_rating,
        max_eta_mins=max_eta_mins,
        spice_level=spice_level,
        min_spice=min_spice,
        max_spice=max_spice,
        open_only=(open_only != "false"),
        limit=limit,
    )
    if not res["ok"]:
        return JSONResponse({"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}}, status_code=res["status"])
    return JSONResponse({
        "ok": True,
        "data": res["data"],
        "meta": {
            "user_city": auth["user"]["city"],
            "applied_guardrails": res.get("applied_guardrails", []),
            "warnings": res.get("warnings") or [],
        },
    })


@router.get("/restaurants/{restaurant_id}/menu")
async def restaurant_menu(
    request: Request,
    restaurant_id: str,
    query: str | None = None,
    q: str | None = None,
    max_price: int | None = None,
    spice_level: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    include_blocked: str | None = "false",
) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    res = get_menu(
        auth["user"],
        restaurant_id=restaurant_id,
        query=query or q,
        max_price=max_price,
        spice_level=spice_level,
        min_spice=min_spice,
        max_spice=max_spice,
        include_blocked=(include_blocked == "true"),
    )
    if not res["ok"]:
        return JSONResponse({"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}}, status_code=res["status"])
    return JSONResponse({
        "ok": True,
        "data": res["data"],
        "meta": {
            "user_city": auth["user"]["city"],
            "applied_guardrails": res.get("applied_guardrails", []),
            "warnings": res.get("warnings") or [],
        },
    })


@router.get("/cart")
async def get_cart(request: Request) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    res = view_cart(auth["user"])
    return JSONResponse({
        "ok": True,
        "data": res["data"],
        "meta": {
            "user_city": auth["user"]["city"],
            "applied_guardrails": res.get("applied_guardrails", []),
            "warnings": res.get("warnings") or [],
        },
    })


@router.post("/cart")
async def post_cart(request: Request, body: CartAddBody) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    res = add_to_cart(
        auth["user"],
        dish_id=body.dish_id,
        quantity=body.quantity,
        mode=body.mode,
        replace_dish_id=body.replace_dish_id,
        special_instructions=body.special_instructions,
    )
    if not res["ok"]:
        return JSONResponse(
            {"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint"), "safe_alternatives": res.get("safe_alternatives")}},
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


@router.delete("/cart")
async def delete_cart(request: Request) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    return JSONResponse(clear_cart(auth["user"]))


@router.post("/combos/build")
async def post_combo(request: Request, body: ComboBody) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    res = build_smart_combo(auth["user"], **body.model_dump())
    if not res["ok"]:
        return JSONResponse({"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}}, status_code=res["status"])
    return JSONResponse({
        "ok": True,
        "data": res["data"],
        "meta": {
            "user_city": auth["user"]["city"],
            "applied_guardrails": res.get("applied_guardrails", []),
            "warnings": res.get("warnings") or [],
        },
    })


@router.post("/cart/swaps")
async def post_swaps(request: Request, body: SwapBody) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    res = find_dish_swaps(auth["user"], **body.model_dump())
    if not res["ok"]:
        return JSONResponse({"ok": False, "error": {"code": res["code"], "message": res["message"], "hint": res.get("hint")}}, status_code=res["status"])
    return JSONResponse({
        "ok": True,
        "data": res["data"],
        "meta": {
            "user_city": auth["user"]["city"],
            "applied_guardrails": res.get("applied_guardrails", []),
            "warnings": res.get("warnings") or [],
        },
    })


@router.get("/context/suggestions")
async def context_suggestions(
    request: Request,
    override: str = "live",
    city: str | None = None,
) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse({"ok": False, "error": {"code": auth["code"], "message": auth["message"]}}, status_code=auth["status"])
    valid_ov = override if override in _VALID_OVERRIDES else "live"
    requested_city = normalize_city(city)
    if requested_city:
        cinfo = get_city_info(requested_city)
        scoped_user = {**auth["user"], "city": cinfo.name, "lat": cinfo.lat, "lng": cinfo.lng}
    else:
        scoped_user = auth["user"]
    res = await get_contextual_suggestions(scoped_user, valid_ov)
    return JSONResponse({
        "ok": True,
        "data": res["data"],
        "meta": {
            "user_city": scoped_user["city"],
            "applied_guardrails": res.get("applied_guardrails", []),
        },
    })
