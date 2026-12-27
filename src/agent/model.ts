import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";

export type LlmProvider = "gemini" | "groq" | "openrouter";

export interface ModelConfig {
  provider: LlmProvider;
  modelId: string;
  model: LanguageModel;
}

const DEFAULT_MODELS: Record<LlmProvider, string> = {
  gemini: "gemini-2.5-flash",
  groq: "llama-3.3-70b-versatile",
  openrouter: "nvidia/nemotron-3.5-lightning:free",
};

/**
 * Per-1M token pricing estimates (USD) for eval cost accounting.
 */
const COST_TABLE_USD_PER_1M: Record<string, { input: number; output: number }> = {
  "gemini-2.5-flash": { input: 0.15, output: 0.6 },
  "google/gemini-2.5-flash": { input: 0.15, output: 0.6 },
  "gemini-2.5-pro": { input: 1.25, output: 10.0 },
  "llama-3.3-70b-versatile": { input: 0.59, output: 0.79 },
  "llama-3.1-8b-instant": { input: 0.05, output: 0.08 },
  "nvidia/nemotron-3.5-lightning:free": { input: 0.15, output: 0.6 },
  "scaledown/toolcall-fast:free": { input: 0.15, output: 0.6 },
};

const USD_TO_INR = 84;

export function getGenieModel(): ModelConfig {
  const envProvider = (process.env.LLM_PROVIDER ?? "").trim().toLowerCase();
  let provider: LlmProvider;

  if (envProvider === "groq" || envProvider === "openrouter") {
    provider = envProvider;
  } else if (envProvider === "gemini") {
    if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
      provider = "gemini";
    } else if (process.env.OPENROUTER_API_KEY) {
      provider = "openrouter";
    } else if (process.env.GROQ_API_KEY) {
      provider = "groq";
    } else {
      provider = "gemini";
    }
  } else if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    provider = "gemini";
  } else if (process.env.GROQ_API_KEY) {
    provider = "groq";
  } else if (process.env.OPENROUTER_API_KEY) {
    provider = "openrouter";
  } else {
    provider = "gemini";
  }

  const modelId = process.env.LLM_MODEL?.trim() || DEFAULT_MODELS[provider];

  if (provider === "groq") {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      throw new Error("GROQ_API_KEY is required when LLM_PROVIDER=groq.");
    }
    const groq = createGroq({ apiKey });
    return { provider, modelId, model: groq(modelId) };
  }

  if (provider === "openrouter") {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      throw new Error("OPENROUTER_API_KEY is required when LLM_PROVIDER=openrouter.");
    }
    const openrouter = createOpenAICompatible({
      name: "openrouter",
      baseURL: "https://openrouter.ai/api/v1",
      apiKey,
      headers: {
        "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
        "X-Title": "Twiggy Genie",
      },
    });
    return { provider, modelId, model: openrouter(modelId) };
  }

  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GOOGLE_GENERATIVE_AI_API_KEY is required when LLM_PROVIDER=gemini (or set GROQ_API_KEY / OPENROUTER_API_KEY).",
    );
  }
  const google = createGoogleGenerativeAI({ apiKey });
  return { provider, modelId, model: google(modelId) };
}

export function estimateTokenCost(
  modelId: string,
  inputTokens: number,
  outputTokens: number,
): { usd: number; inr: number } {
  const rates = COST_TABLE_USD_PER_1M[modelId] ?? { input: 0.3, output: 0.8 };
  const usd =
    (Math.max(0, inputTokens) / 1_000_000) * rates.input +
    (Math.max(0, outputTokens) / 1_000_000) * rates.output;
  return {
    usd: Math.round(usd * 1_000_000) / 1_000_000,
    inr: Math.round(usd * USD_TO_INR * 10_000) / 10_000,
  };
}
