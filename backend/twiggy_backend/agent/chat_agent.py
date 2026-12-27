from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx2
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from openai import AsyncOpenAI

from twiggy_backend.config import get_settings
from twiggy_backend.domain.hinglish import parse_hinglish_intent
from twiggy_backend.services.commerce_service import get_user_preference_summary
from .prompt import build_genie_system_prompt

DEFAULT_MODELS: dict[str, str] = {
    "openrouter": "nvidia/nemotron-3.5-lightning:free",
    "groq": "llama-3.3-70b-versatile",
    "gemini": "gemini-2.5-flash",
}

PROVIDER_BASE_URLS: dict[str, str] = {
    "openrouter": "https://openrouter.ai/api/v1",
    "groq": "https://api.groq.com/openai/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai/",
}

MAX_STEPS = 8


def resolve_llm_client() -> tuple[str, str, AsyncOpenAI]:
    s = get_settings()
    env_provider = s.llm_provider

    if env_provider in ("openrouter", "groq", "gemini"):
        provider = env_provider
    elif s.openrouter_api_key:
        provider = "openrouter"
    elif s.groq_api_key:
        provider = "groq"
    elif s.google_api_key:
        provider = "gemini"
    else:
        raise RuntimeError(
            "No LLM API key configured (set OPENROUTER_API_KEY, GROQ_API_KEY, or GOOGLE_GENERATIVE_AI_API_KEY)."
        )

    api_key = {
        "openrouter": s.openrouter_api_key,
        "groq": s.groq_api_key,
        "gemini": s.google_api_key,
    }[provider]
    if not api_key:
        raise RuntimeError(f"API key missing for LLM_PROVIDER={provider}.")

    model_id = s.llm_model or DEFAULT_MODELS[provider]
    default_headers = (
        {"HTTP-Referer": s.app_url, "X-Title": "Twiggy Genie"}
        if provider == "openrouter"
        else None
    )
    client = AsyncOpenAI(
        base_url=PROVIDER_BASE_URLS[provider],
        api_key=api_key,
        default_headers=default_headers,
    )
    return provider, model_id, client


def _sse(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, default=str)}\n\n"


def _extract_latest_user_text(ui_messages: list[dict[str, Any]]) -> str:
    for msg in reversed(ui_messages):
        if msg.get("role") != "user":
            continue
        parts = msg.get("parts")
        if isinstance(parts, list):
            texts = [
                str(p.get("text", ""))
                for p in parts
                if isinstance(p, dict) and p.get("type") == "text"
            ]
            if texts:
                return " ".join(texts)
        if isinstance(msg.get("content"), str):
            return msg["content"]
    return ""


def _convert_ui_messages_to_openai(
    ui_messages: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    converted: list[dict[str, Any]] = []
    for msg in ui_messages:
        role = msg.get("role")
        if role not in ("user", "assistant", "system"):
            continue
        parts = msg.get("parts")
        if isinstance(parts, list):
            text_chunks = [
                str(p.get("text", ""))
                for p in parts
                if isinstance(p, dict) and p.get("type") == "text"
            ]
            content = "\n".join(c for c in text_chunks if c.strip())
        else:
            content = str(msg.get("content") or "")
        if content:
            converted.append({"role": role, "content": content})
    return converted


def _mcp_tool_to_openai_schema(tool: Any) -> dict[str, Any]:
    input_schema = getattr(tool, "inputSchema", None) or getattr(tool, "input_schema", None) or {
        "type": "object",
        "properties": {},
    }
    return {
        "type": "function",
        "function": {
            "name": tool.name,
            "description": tool.description or f"Twiggy MCP tool: {tool.name}",
            "parameters": input_schema,
        },
    }


def _extract_mcp_output(result: Any) -> dict[str, Any]:
    structured = getattr(result, "structuredContent", None) or getattr(result, "structured_content", None)
    if isinstance(structured, dict):
        return structured
    content = getattr(result, "content", None) or []
    for block in content:
        text = getattr(block, "text", None)
        if isinstance(text, str):
            try:
                parsed = json.loads(text)
                if isinstance(parsed, dict):
                    return parsed
            except Exception:
                return {"ok": not bool(getattr(result, "isError", False)), "data": {"text": text}}
    return {"ok": not bool(getattr(result, "isError", False)), "data": None}


async def stream_genie_chat(
    *,
    user: dict[str, Any],
    raw_token: str,
    ui_messages: list[dict[str, Any]],
    mcp_base_url: str,
) -> AsyncIterator[str]:
    """Runs Genie over our stateless /mcp endpoint and yields AI SDK v7 UI Message Stream SSE."""
    yield _sse({"type": "start", "messageId": f"msg_{uuid.uuid4().hex[:12]}"})

    try:
        _provider, model_id, llm_client = resolve_llm_client()
    except Exception as exc:
        yield _sse({"type": "error", "errorText": str(exc)})
        yield "data: [DONE]\n\n"
        return

    latest_text = _extract_latest_user_text(ui_messages)
    hinglish = parse_hinglish_intent(latest_text)
    preferences = get_user_preference_summary(user)
    system_prompt = build_genie_system_prompt(user, preferences, hinglish)

    openai_messages: list[dict[str, Any]] = [
        {"role": "system", "content": system_prompt},
        *_convert_ui_messages_to_openai(ui_messages),
    ]

    mcp_url = f"{mcp_base_url.rstrip('/')}/mcp"
    headers = {"Authorization": f"Bearer {raw_token}"}

    try:
        async with httpx2.AsyncClient(headers=headers, timeout=30.0) as http_client:
            async with streamable_http_client(mcp_url, http_client=http_client) as (
                read_stream,
                write_stream,
            ):
                async with ClientSession(read_stream, write_stream) as mcp_session:
                    await mcp_session.initialize()
                    listed = await mcp_session.list_tools()
                    openai_tools = [_mcp_tool_to_openai_schema(t) for t in listed.tools]

                    for _step in range(MAX_STEPS):
                        yield _sse({"type": "start-step"})
                        completion = await llm_client.chat.completions.create(
                            model=model_id,
                            messages=openai_messages,  # type: ignore[arg-type]
                            tools=openai_tools,  # type: ignore[arg-type]
                            tool_choice="auto",
                        )
                        choice = completion.choices[0]
                        msg = choice.message
                        tool_calls = msg.tool_calls or []

                        if msg.content:
                            text_id = f"txt_{uuid.uuid4().hex[:10]}"
                            yield _sse({"type": "text-start", "id": text_id})
                            yield _sse({"type": "text-delta", "id": text_id, "delta": msg.content})
                            yield _sse({"type": "text-end", "id": text_id})

                        if not tool_calls:
                            yield _sse({"type": "finish-step"})
                            break

                        openai_messages.append(
                            {
                                "role": "assistant",
                                "content": msg.content or "",
                                "tool_calls": [
                                    {
                                        "id": tc.id,
                                        "type": "function",
                                        "function": {
                                            "name": tc.function.name,
                                            "arguments": tc.function.arguments or "{}",
                                        },
                                    }
                                    for tc in tool_calls
                                ],
                            }
                        )

                        for tc in tool_calls:
                            try:
                                parsed_args = json.loads(tc.function.arguments or "{}")
                                if not isinstance(parsed_args, dict):
                                    parsed_args = {}
                            except Exception:
                                parsed_args = {}

                            yield _sse(
                                {
                                    "type": "tool-input-available",
                                    "toolCallId": tc.id,
                                    "toolName": tc.function.name,
                                    "input": parsed_args,
                                    "dynamic": True,
                                }
                            )

                            try:
                                mcp_res = await mcp_session.call_tool(tc.function.name, parsed_args)
                                envelope = _extract_mcp_output(mcp_res)
                            except Exception as exc:
                                envelope = {
                                    "ok": False,
                                    "error": {
                                        "code": "TOOL_EXECUTION_ERROR",
                                        "message": str(exc),
                                        "hint": "Check arguments and retry.",
                                    },
                                }

                            yield _sse(
                                {
                                    "type": "tool-output-available",
                                    "toolCallId": tc.id,
                                    "output": envelope,
                                    "dynamic": True,
                                }
                            )
                            openai_messages.append(
                                {
                                    "role": "tool",
                                    "tool_call_id": tc.id,
                                    "content": json.dumps(envelope, default=str),
                                }
                            )

                        yield _sse({"type": "finish-step"})
    except Exception as exc:
        yield _sse({"type": "error", "errorText": str(exc)})

    yield _sse({"type": "finish"})
    yield "data: [DONE]\n\n"
