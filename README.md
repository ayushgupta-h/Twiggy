# Twiggy Genie

AI-native food commerce platform built with **Next.js 16 (App Router, TypeScript strict)**, **PostgreSQL (Drizzle ORM)**, a stateless **Streamable HTTP MCP server (`/mcp`)**, and a **Vercel AI SDK** streaming agent with code-level safety guardrails, Hinglish understanding, cascaded Voice STT/TTS, weather/IST suggestions, and live group orders.

> **Live Deployment:** `<DEPLOY_URL_PLACEHOLDER>` · **MCP Endpoint:** `<DEPLOY_URL_PLACEHOLDER>/mcp`

---

## Architecture Overview

- **Stateless MCP Server (`/mcp`):** `@modelcontextprotocol/server` v2 + `mcp-handler` v2 + Zod v4, authenticated via `withMcpAuth` (`Authorization: Bearer <token>`). All state lives in Postgres — no Redis or in-memory session maps.
- **Genie Web Agent (`/api/chat`):** Vercel AI SDK v7 `streamText` + `@ai-sdk/mcp` connecting to our own `/mcp` endpoint over Streamable HTTP with the user's Bearer token. Supports `gemini`, `groq`, and `openrouter`.
- **Code-Level Guardrails (`src/domain/guardrails.ts` & `sanitizer.ts`):** Canonical English/Hinglish allergen firewall, diet firewall (`jain` / `veg` / `eggetarian` / `nonveg`), closed-restaurant block, single-use `confirmation_id` with SHA-256 cart hash & 5-min TTL, `> ₹2,000` second-confirmation gate, and OWASP MCP Top 10 prompt-injection sanitizer.
- **Bonus Features:** Cached Open-Meteo weather + IST meal window suggestions (with Demo Weather Override), deterministic Hinglish parser, cascaded Voice STT/TTS pipeline with Web Speech fallbacks & barge-in, and shared-link Group Orders (`/group/{shareCode}`) with SSE sync & cross-allergen warnings.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for system diagrams, formulas, OWASP matrix, and deep-dives.

---

## Local Setup

1. **Install dependencies:**
   ```bash
   pnpm install
   ```

2. **Configure environment:**
   ```bash
   cp .env.example .env.local
   ```
   Fill in:
   - `DATABASE_URL` — PostgreSQL URL (Supabase transaction pooler or Neon; Drizzle is configured with `prepare: false`)
   - `LLM_PROVIDER` (`gemini` | `groq` | `openrouter`) and the matching API key (`GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY`)
   - Optional voice keys: `CARTESIA_API_KEY`, `SARVAM_API_KEY` (automatically falls back to browser Web Speech API / `speechSynthesis` if unset)

3. **Push schema & seed dataset (idempotent):**
   ```bash
   pnpm db:push
   pnpm db:seed
   ```
   Seeds all **120 restaurants** (`R001`–`R120`), **3,000 dishes** (`D0001`–`D3000`), and demo user **`demo@twiggy.app` / `demo1234`**.

4. **Run dev server:**
   ```bash
   pnpm dev
   ```

---

## Minting an Automated Test Token (`POST /api/eval/token`)

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanuts", "dairy"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response (`200 OK`):
```json
{
  "token": "twg_...",
  "token_type": "Bearer",
  "user_id": "<uuid>",
  "email": "eval-...@twiggy.local",
  "profile": {
    "diet": "veg",
    "allergens": ["peanut", "dairy"],
    "city": "Bengaluru",
    "budget": 500,
    "lat": 12.9715,
    "lng": 77.5877,
    "address": "MG Road, Indiranagar, Bengaluru 560038"
  },
  "expires_at": "2026-12-23T00:00:00.000Z"
}
```

---

## MCP Client Configurations

### Claude Desktop (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "http://localhost:3000/mcp",
        "--header",
        "Authorization: Bearer YOUR_TWG_TOKEN"
      ]
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TWG_TOKEN"
      }
    }
  }
}
```

### MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
Select **Streamable HTTP**, URL `http://localhost:3000/mcp`, and add header `Authorization: Bearer YOUR_TWG_TOKEN`.

---

## Testing & Evals

```bash
# Typecheck + unit tests
pnpm typecheck
pnpm test

# Live MCP integration tests (requires running server + seeded DB)
INTEGRATION_BASE_URL=http://localhost:3000 pnpm test

# Full end-to-end eval harness (40 intents + adversarial trap suite)
pnpm eval -- --base-url http://localhost:3000 --limit 40
```

Outputs are written to `evals/results/latest.json` and `evals/results/latest.md`.

### Eval Results & Baseline vs. Tuned

> **Status:** Local unit & build verification is green; live LLM + Postgres benchmark run requires `DATABASE_URL` and an LLM API key in `.env.local`. Run `pnpm eval` once configured to populate `evals/results/latest.md`.

| Metric | Baseline (Pre-Fix) | Tuned (Post-Fix) |
| :--- | :--- | :--- |
| Hinglish SOV negation test (`moongfali aur dahi mat daalna`) | Failed (0/1 peanut extracted) | **Passed** (postfix negation rule added) |
| Speech normalization (`₹285` -> `Rs. 285`) | Truncated at `"Rs."` | **Passed** (abbreviation-safe splitter) |
| Dataset sanitizer (`restaurants.json`, 8 injected / 112 clean) | — | **8/8 flagged & stripped, 0 false positives** |
| Live 40-intent + adversarial suite (`pnpm eval`) | Pending `.env.local` | Pending `.env.local` |

---

## Attribution

Weather data by [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).
