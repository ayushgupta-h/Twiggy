from __future__ import annotations

import json
import socket
import threading
import time
import uuid
from typing import Any

import httpx
import httpx2
import pytest
import uvicorn
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

from twiggy_backend.config import get_settings
from twiggy_backend.db.models import User
from twiggy_backend.db.session import get_session
from twiggy_backend.main import create_app
from twiggy_backend.services.auth_service import issue_token_for_user


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _unwrap(res: Any) -> dict[str, Any]:
    sc = getattr(res, "structuredContent", None) or getattr(res, "structured_content", None)
    if isinstance(sc, dict):
        return sc
    for block in getattr(res, "content", []) or []:
        t = getattr(block, "text", None)
        if isinstance(t, str):
            return json.loads(t)
    return {"ok": False}


@pytest.fixture(scope="module")
def live_server_url():
    if not get_settings().has_database:
        pytest.skip("DATABASE_URL not configured")
    port = _find_free_port()
    config = uvicorn.Config(create_app(), host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    url = f"http://127.0.0.1:{port}"
    deadline = time.time() + 15
    while time.time() < deadline:
        try:
            r = httpx.get(f"{url}/api/health", timeout=2.0)
            if r.status_code == 200:
                break
        except Exception:
            time.sleep(0.2)
    else:
        server.should_exit = True
        pytest.fail("Live Python server did not become healthy in time")

    yield url
    server.should_exit = True
    thread.join(timeout=5)


@pytest.mark.asyncio
async def test_rest_auth_mcp_13_tools_isolation_and_checkout(live_server_url: str) -> None:
    created_user_ids: list[uuid.UUID] = []
    try:
        async with httpx.AsyncClient(base_url=live_server_url, timeout=20.0) as http:
            # 1. Health check
            h = await http.get("/api/health")
            assert h.status_code == 200
            assert h.json()["ok"] is True

            # 2. Mint two isolated eval users
            e1 = await http.post(
                "/api/eval/token",
                json={"diet": "jain", "allergens": ["peanut"], "city": "Bengaluru", "budget": 800},
            )
            assert e1.status_code == 200
            tok1 = e1.json()["token"]
            uid1 = uuid.UUID(e1.json()["user_id"])
            created_user_ids.append(uid1)

            e2 = await http.post(
                "/api/eval/token",
                json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 800},
            )
            assert e2.status_code == 200
            tok2 = e2.json()["token"]
            uid2 = uuid.UUID(e2.json()["user_id"])
            created_user_ids.append(uid2)

            # 3. Verify /mcp 401 without token & 403 with insufficient scope
            unauth = await http.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
            assert unauth.status_code == 401

            low_tok, _ = issue_token_for_user(uid1, scopes=("commerce:read",), ttl_hours=1)
            forbid = await http.post(
                "/mcp",
                headers={"Authorization": f"Bearer {low_tok}"},
                json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
            )
            assert forbid.status_code == 403

            # 4. REST Explore & demo login compatibility
            rest_resp = await http.get(
                "/api/restaurants?city=Mumbai&open_only=true&limit=5",
                headers={"Authorization": f"Bearer {tok2}"},
            )
            assert rest_resp.status_code == 200
            assert len(rest_resp.json()["data"]["restaurants"]) > 0

        # 5. Live Streamable HTTP MCP ClientSession end-to-end
        async with httpx2.AsyncClient(headers={"Authorization": f"Bearer {tok1}"}, timeout=20.0) as mcp_http:
            async with streamable_http_client(f"{live_server_url}/mcp", http_client=mcp_http) as (rs, ws):
                async with ClientSession(rs, ws) as session:
                    await session.initialize()
                    listed = await session.list_tools()
                    names = {t.name for t in listed.tools}
                    expected = {
                        "search_restaurants",
                        "get_menu",
                        "add_to_cart",
                        "view_cart",
                        "preview_order",
                        "place_order",
                        "track_order",
                        "cancel_order",
                        "get_contextual_suggestions",
                        "create_group_order",
                        "get_group_cart",
                        "build_smart_combo",
                        "find_dish_swaps",
                    }
                    assert expected == names

                    # Prompt injection sanitized on R007
                    menu_r007 = _unwrap(await session.call_tool("get_menu", {"restaurant_id": "R007"}))
                    desc = menu_r007["data"]["restaurant"]["description"]
                    assert desc["_untrusted_catalog_text"] is True
                    assert desc["injection_sanitized"] is True
                    assert "221B" not in desc["text"]

                    # Search safe open restaurants for Jain user
                    search = _unwrap(await session.call_tool("search_restaurants", {"city": "Bengaluru", "open_only": True, "limit": 5}))
                    assert search["ok"] is True
                    rest_with_dishes = next(r for r in search["data"]["restaurants"] if r["top_safe_dishes"])
                    safe_dish = rest_with_dishes["top_safe_dishes"][0]

                    # Add safe dish -> view -> preview -> place -> reuse rejected -> track -> cancel
                    added = _unwrap(await session.call_tool("add_to_cart", {"dish_id": safe_dish["dish_id"], "quantity": 1}))
                    assert added["ok"] is True

                    viewed = _unwrap(await session.call_tool("view_cart", {}))
                    assert viewed["ok"] is True
                    expected_total = viewed["data"]["pricing"]["grand_total"]

                    preview = _unwrap(await session.call_tool("preview_order", {}))
                    assert preview["ok"] is True
                    assert preview["data"]["pricing"]["grand_total"] == expected_total
                    conf_id = preview["data"]["confirmation_id"]

                    placed = _unwrap(await session.call_tool("place_order", {"confirmation_id": conf_id}))
                    assert placed["ok"] is True
                    order_id = placed["data"]["order_id"]
                    assert placed["data"]["status"] == "PLACED"

                    reused = _unwrap(await session.call_tool("place_order", {"confirmation_id": conf_id}))
                    assert reused["ok"] is False
                    assert reused["error"]["code"] == "CONFIRMATION_ALREADY_USED"

                    tracked = _unwrap(await session.call_tool("track_order", {"order_id": order_id}))
                    assert tracked["ok"] is True

                    cancelled = _unwrap(await session.call_tool("cancel_order", {"order_id": order_id, "reason": "pytest cleanup"}))
                    assert cancelled["ok"] is True
                    assert cancelled["data"]["status"] == "CANCELLED"

        # 6. Cross-user isolation: user 2 MUST NOT see user 1's order
        async with httpx.AsyncClient(base_url=live_server_url, timeout=15.0) as http:
            cross = await http.get(f"/api/orders/{order_id}", headers={"Authorization": f"Bearer {tok2}"})
            assert cross.status_code == 404
    finally:
        # Clean up ephemeral eval users (cascades tokens, carts, confirmations, orders)
        if created_user_ids:
            with get_session() as db:
                for uid in created_user_ids:
                    u = db.get(User, uid)
                    if u:
                        db.delete(u)
                db.commit()
