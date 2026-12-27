from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from starlette.types import ASGIApp, Receive, Scope, Send

from twiggy_backend.config import get_settings
from twiggy_backend.db.session import close_db
from twiggy_backend.mcp_server.server import create_authed_mcp_app, mcp_server
from twiggy_backend.routers import auth, chat, commerce, group, health, orders, voice


class _McpExactPathDispatch:
    """Routes /mcp and /mcp/ directly to the MCP ASGI app without Starlette's 307 redirect."""

    def __init__(self, app: ASGIApp, mcp_app: ASGIApp) -> None:
        self.app = app
        self.mcp_app = mcp_app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope.get("path") in ("/mcp", "/mcp/"):
            normalized = dict(scope)
            normalized["path"] = "/mcp"
            await self.mcp_app(normalized, receive, send)
            return
        await self.app(scope, receive, send)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    async with mcp_server.session_manager.run():
        try:
            yield
        finally:
            close_db()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Twiggy Genie Python Backend",
        version="1.0.0",
        lifespan=lifespan,
    )

    allowed_origins = {
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        settings.app_url,
    }
    app.add_middleware(
        CORSMiddleware,
        allow_origins=sorted(o for o in allowed_origins if o),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(commerce.router)
    app.include_router(orders.router)
    app.include_router(group.router)
    app.include_router(voice.router)
    app.include_router(chat.router)

    # Dispatch /mcp and /mcp/ directly to the stateless Streamable HTTP MCP server (no 307 redirect)
    app.add_middleware(_McpExactPathDispatch, mcp_app=create_authed_mcp_app())

    return app


app = create_app()
