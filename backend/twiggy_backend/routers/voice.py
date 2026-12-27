from __future__ import annotations

import base64

import httpx
from fastapi import APIRouter, File, UploadFile
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from twiggy_backend.config import get_settings
from twiggy_backend.domain.speech import format_for_speech

router = APIRouter(prefix="/api/voice", tags=["voice"])


class TtsBody(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    language: str = "en-IN"


@router.post("/stt")
async def voice_stt(audio: UploadFile = File(...)) -> JSONResponse:
    settings = get_settings()
    raw = await audio.read()
    if not raw:
        return JSONResponse(
            {"ok": False, "fallback": "browser", "message": "No audio blob provided."},
            status_code=400,
        )

    try:
        if settings.stt_provider == "sarvam":
            if not settings.sarvam_api_key:
                return JSONResponse({"ok": False, "fallback": "browser", "message": "SARVAM_API_KEY is not configured."})
            async with httpx.AsyncClient(timeout=15.0) as client:
                res = await client.post(
                    "https://api.sarvam.ai/speech-to-text",
                    headers={"api-subscription-key": settings.sarvam_api_key},
                    files={"file": ("speech.webm", raw, audio.content_type or "audio/webm")},
                    data={"model": "saaras:v4", "language_code": "unknown"},
                )
            if not res.is_success:
                return JSONResponse({"ok": False, "fallback": "browser", "message": f"Sarvam STT HTTP {res.status_code}."})
            return JSONResponse({"ok": True, "transcript": res.json().get("transcript", ""), "provider": "sarvam:saaras:v4"})

        if not settings.groq_api_key:
            return JSONResponse({"ok": False, "fallback": "browser", "message": "GROQ_API_KEY is not configured."})
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.post(
                "https://api.groq.com/openai/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {settings.groq_api_key}"},
                files={"file": ("speech.webm", raw, audio.content_type or "audio/webm")},
                data={"model": "whisper-large-v3-turbo", "response_format": "json"},
            )
        if not res.is_success:
            return JSONResponse({"ok": False, "fallback": "browser", "message": f"Groq STT HTTP {res.status_code}."})
        return JSONResponse({"ok": True, "transcript": res.json().get("text", ""), "provider": "groq:whisper-large-v3-turbo"})
    except Exception as exc:
        return JSONResponse({"ok": False, "fallback": "browser", "message": f"{exc}; falling back to browser speech recognition."})


@router.post("/tts")
async def voice_tts(body: TtsBody) -> Response:
    settings = get_settings()
    speech_text = format_for_speech(body.text)
    if not speech_text:
        return JSONResponse({"ok": False, "fallback": "browser", "speechText": ""})

    try:
        if settings.tts_provider == "sarvam":
            if not settings.sarvam_api_key:
                return JSONResponse({"ok": False, "fallback": "browser", "speechText": speech_text, "message": "SARVAM_API_KEY not configured."})
            async with httpx.AsyncClient(timeout=15.0) as client:
                res = await client.post(
                    "https://api.sarvam.ai/text-to-speech",
                    headers={"Content-Type": "application/json", "api-subscription-key": settings.sarvam_api_key},
                    json={"inputs": [speech_text], "target_language_code": body.language or "en-IN", "model": "bulbul:v4-flash"},
                )
            if not res.is_success:
                return JSONResponse({"ok": False, "fallback": "browser", "speechText": speech_text, "message": f"Sarvam TTS HTTP {res.status_code}."})
            audios = res.json().get("audios") or []
            if not audios:
                return JSONResponse({"ok": False, "fallback": "browser", "speechText": speech_text})
            return Response(base64.b64decode(audios[0]), media_type="audio/wav", headers={"Cache-Control": "no-store"})

        if not settings.cartesia_api_key:
            return JSONResponse({"ok": False, "fallback": "browser", "speechText": speech_text, "message": "CARTESIA_API_KEY not configured."})
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.post(
                "https://api.cartesia.ai/tts/bytes",
                headers={"Content-Type": "application/json", "X-API-Key": settings.cartesia_api_key, "Cartesia-Version": "2024-06-10"},
                json={
                    "model_id": "sonic-3.6",
                    "transcript": speech_text,
                    "voice": {"mode": "id", "id": "a0e99841-438c-4a64-b679-ae501e7d6091"},
                    "output_format": {"container": "mp3", "encoding": "mp3", "sample_rate": 24000},
                },
            )
        if not res.is_success:
            return JSONResponse({"ok": False, "fallback": "browser", "speechText": speech_text, "message": f"Cartesia TTS HTTP {res.status_code}."})
        return Response(res.content, media_type="audio/mpeg", headers={"Cache-Control": "no-store"})
    except Exception as exc:
        return JSONResponse({"ok": False, "fallback": "browser", "speechText": speech_text, "message": str(exc)})
