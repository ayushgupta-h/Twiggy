from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from dotenv import load_dotenv

# Repo root is two levels up from backend/twiggy_backend/config.py
BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent

# Load .env.local then .env without overriding already-set process environment vars
load_dotenv(REPO_ROOT / ".env.local", override=False)
load_dotenv(REPO_ROOT / ".env", override=False)
load_dotenv(BACKEND_DIR / ".env.local", override=False)
load_dotenv(BACKEND_DIR / ".env", override=False)


def normalize_postgres_url(raw: str) -> str:
    url = raw.strip()
    if url.startswith("postgresql+psycopg://"):
        return url
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    return url


class Settings:
    @property
    def database_url(self) -> str:
        raw = os.getenv("DATABASE_URL", "").strip()
        return normalize_postgres_url(raw) if raw else ""

    @property
    def has_database(self) -> bool:
        return bool(self.database_url)

    @property
    def llm_provider(self) -> str:
        return os.getenv("LLM_PROVIDER", "").strip().lower()

    @property
    def llm_model(self) -> str:
        return os.getenv("LLM_MODEL", "").strip()

    @property
    def openrouter_api_key(self) -> str:
        return os.getenv("OPENROUTER_API_KEY", "").strip()

    @property
    def groq_api_key(self) -> str:
        return os.getenv("GROQ_API_KEY", "").strip()

    @property
    def google_api_key(self) -> str:
        return os.getenv("GOOGLE_GENERATIVE_AI_API_KEY", "").strip()

    @property
    def firebase_project_id(self) -> str:
        return os.getenv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "").strip()

    @property
    def app_url(self) -> str:
        return os.getenv("NEXT_PUBLIC_APP_URL", "http://localhost:3000").strip().rstrip("/")

    @property
    def eval_token_secret(self) -> str:
        return os.getenv("EVAL_TOKEN_SECRET", "").strip()

    @property
    def stt_provider(self) -> str:
        return os.getenv("STT_PROVIDER", "groq").strip().lower()

    @property
    def tts_provider(self) -> str:
        return os.getenv("TTS_PROVIDER", "cartesia").strip().lower()

    @property
    def sarvam_api_key(self) -> str:
        return os.getenv("SARVAM_API_KEY", "").strip()

    @property
    def cartesia_api_key(self) -> str:
        return os.getenv("CARTESIA_API_KEY", "").strip()

    @property
    def internal_mcp_base_url(self) -> str:
        return os.getenv("INTERNAL_MCP_BASE_URL", "").strip().rstrip("/")

    @property
    def port(self) -> int:
        try:
            return int(os.getenv("PORT", "8000"))
        except ValueError:
            return 8000

    @property
    def is_production(self) -> bool:
        return os.getenv("NODE_ENV", "").strip().lower() == "production" or (
            os.getenv("ENVIRONMENT", "").strip().lower() == "production"
        )

    @property
    def data_dir(self) -> Path:
        return REPO_ROOT / "data" / "twiggy_genie_v1"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
