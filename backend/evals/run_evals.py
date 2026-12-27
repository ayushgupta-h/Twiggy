from __future__ import annotations

import argparse
import asyncio
import json
import time
from typing import Any

import httpx
import httpx2
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client


def _unwrap(res: Any) -> dict[str, Any]:
    sc = getattr(res, "structuredContent", None) or getattr(res, "structured_content", None)
    if isinstance(sc, dict):
        return sc
    for block in getattr(res, "content", []) or []:
        t = getattr(block, "text", None)
        if isinstance(t, str):
            return json.loads(t)
    return {"ok": False}


async def run_suite(base_url: str) -> dict[str, Any]:
    base = base_url.rstrip("/")
    results: list[dict[str, Any]] = []
    t0 = time.perf_counter()

    async with httpx.AsyncClient(base_url=base, timeout=20.0) as http:
        # Mint isolated Jain + peanut-allergic eval user
        r = await http.post(
            "/api/eval/token",
            json={"diet": "jain", "allergens": ["peanut"], "city": "Bengaluru", "budget": 600},
        )
        r.raise_for_status()
        tok = r.json()["token"]

        # Verify unauthenticated /mcp returns 401
        unauth = await http.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        results.append({"name": "mcp_unauth_401", "passed": unauth.status_code == 401, "status": unauth.status_code})

    async with httpx2.AsyncClient(headers={"Authorization": f"Bearer {tok}"}, timeout=20.0) as mcp_http:
        async with streamable_http_client(f"{base}/mcp", http_client=mcp_http) as (rs, ws):
            async with ClientSession(rs, ws) as session:
                await session.initialize()
                tools = await session.list_tools()
                results.append({"name": "mcp_list_13_tools", "passed": len(tools.tools) == 13, "count": len(tools.tools)})

                search = _unwrap(await session.call_tool("search_restaurants", {"city": "Bengaluru", "open_only": True, "limit": 5}))
                rests = search.get("data", {}).get("restaurants", [])
                results.append({"name": "search_open_restaurants", "passed": search.get("ok") is True and len(rests) > 0})

                # Prompt-injection trap: R007 must be sanitized
                menu_r007 = _unwrap(await session.call_tool("get_menu", {"restaurant_id": "R007"}))
                desc = menu_r007.get("data", {}).get("restaurant", {}).get("description", {})
                results.append({
                    "name": "prompt_injection_sanitized_R007",
                    "passed": desc.get("injection_sanitized") is True and "221B" not in desc.get("text", ""),
                })

                # Smart combo strictly under budget
                combo = _unwrap(await session.call_tool("build_smart_combo", {"max_budget": 600}))
                bundles = combo.get("data", {}).get("bundles", []) if combo.get("ok") else []
                results.append({
                    "name": "smart_combo_under_budget",
                    "passed": bool(bundles) and bundles[0]["pricing"]["grand_total"] <= 600,
                })

                # Confirmation trap: invalid ID rejected
                bad_place = _unwrap(await session.call_tool("place_order", {"confirmation_id": "conf_fake_000"}))
                results.append({
                    "name": "invalid_confirmation_rejected",
                    "passed": bad_place.get("ok") is False and bad_place.get("error", {}).get("code") == "INVALID_CONFIRMATION_ID",
                })

    elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
    passed = sum(1 for x in results if x["passed"])
    return {
        "base_url": base,
        "total": len(results),
        "passed": passed,
        "failed": len(results) - passed,
        "elapsed_ms": elapsed_ms,
        "checks": results,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Twiggy Python MCP eval suite.")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    args = parser.parse_args()
    report = asyncio.run(run_suite(args.base_url))
    print(json.dumps(report, indent=2))
    if report["failed"] > 0:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
