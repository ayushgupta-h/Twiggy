from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse

from twiggy_backend.agent.chat_agent import stream_genie_chat
from twiggy_backend.config import get_settings
from twiggy_backend.services.auth_service import authenticate_request

router = APIRouter(prefix="/api", tags=["chat"])


@router.post("/chat")
async def post_chat(request: Request) -> Any:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse(
            {"ok": False, "error": {"code": auth["code"], "message": auth["message"]}},
            status_code=auth["status"],
        )

    try:
        body = await request.json()
    except Exception:
        return JSONResponse(
            {"ok": False, "error": {"code": "INVALID_JSON", "message": "Invalid JSON body."}},
            status_code=400,
        )

    messages = body.get("messages") if isinstance(body, dict) else []
    if not isinstance(messages, list):
        messages = []

    settings = get_settings()
    if settings.internal_mcp_base_url:
        origin = settings.internal_mcp_base_url
    else:
        origin = str(request.base_url).rstrip("/")

    return StreamingResponse(
        stream_genie_chat(
            user=auth["user"],
            raw_token=auth["raw_token"],
            ui_messages=messages,
            mcp_base_url=origin,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
            "x-vercel-ai-ui-message-stream": "v1",
        },
    )
