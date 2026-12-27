# Twiggy Genie — Python Backend & MCP Server

Drop-in Python backend replacing the Next.js API routes and `/mcp` server while keeping the exact existing PostgreSQL schema (Render Postgres), Node-compatible `scrypt` password hashes, Firebase ID token verification, and Vercel AI SDK v7 streaming chat contract.

## Stack
- **FastAPI** + **Uvicorn** (`twiggy_backend/main.py`)
- **Official Python `mcp` SDK v2 (`MCPServer`)** — stateless Streamable HTTP MCP server mounted at `/mcp` with all 13 exact tools and `BearerAuthMcpMiddleware` (`401`/`403`)
- **SQLAlchemy 2.0** + **psycopg v3** (PostgreSQL)
- **Pydantic v2**
- **OpenAI-compatible async tool-calling agent** supporting **OpenRouter**, **Groq**, and **Gemini**
- **pytest** + **pytest-asyncio**

## Quickstart (Local)

```powershell
# 1. Create virtualenv & install
uv venv --python 3.13 backend\.venv
uv pip install --python backend\.venv\Scripts\python.exe -e "backend[dev]"

# 2. Seed PostgreSQL (idempotent: 120 restaurants, 3,000 dishes, demo@twiggy.app / demo1234)
backend\.venv\Scripts\python.exe -m twiggy_backend.db.seed

# 3. Run the backend (loads root .env.local / .env automatically)
backend\.venv\Scripts\uvicorn.exe twiggy_backend.main:app --host 127.0.0.1 --port 8000 --reload

# 4. Run tests
backend\.venv\Scripts\pytest.exe backend\tests -v

# 5. Run adversarial MCP evals against the live Python server
backend\.venv\Scripts\python.exe backend\evals\run_evals.py --base-url http://127.0.0.1:8000
```

## Connect the Existing Next.js 3D Frontend
Set `BACKEND_URL=http://127.0.0.1:8000` when running the Next.js frontend — all `/api/*` and `/mcp` requests proxy directly to this Python server.
