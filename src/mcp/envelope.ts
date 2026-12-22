import { z } from "zod";
import type { CanonicalAllergen, UserDiet } from "@/src/domain/guardrails";
import type { SafeAlternativeDish } from "@/src/services/commerce-service";

export interface McpAuthExtra {
  userId: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: UserDiet;
  allergens: CanonicalAllergen[];
  defaultBudget: number;
}

export const mcpEnvelopeOutputSchema = z.object({
  ok: z.boolean(),
  data: z.unknown().optional(),
  meta: z
    .object({
      user_city: z.string(),
      applied_guardrails: z.array(z.string()).optional(),
      warnings: z.array(z.string()).optional(),
    })
    .optional(),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
      hint: z.string().optional(),
      safe_alternatives: z.array(z.unknown()).optional(),
    })
    .optional(),
});

export interface McpEnvelopeMeta {
  user_city: string;
  applied_guardrails?: string[];
  warnings?: string[];
}

export function formatToolSuccess(data: unknown, meta: McpEnvelopeMeta) {
  const envelope = {
    ok: true as const,
    data,
    meta: {
      user_city: meta.user_city,
      applied_guardrails: meta.applied_guardrails ?? [],
      warnings: meta.warnings ?? [],
    },
  };
  return {
    structuredContent: envelope,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(envelope),
      },
    ],
  };
}

export function formatToolError(
  err: {
    code: string;
    message: string;
    hint?: string;
    safe_alternatives?: SafeAlternativeDish[];
  },
  meta: McpEnvelopeMeta,
) {
  const envelope = {
    ok: false as const,
    meta: {
      user_city: meta.user_city,
      applied_guardrails: meta.applied_guardrails ?? [],
      warnings: meta.warnings ?? [],
    },
    error: {
      code: err.code,
      message: err.message,
      hint: err.hint,
      safe_alternatives: err.safe_alternatives,
    },
  };
  return {
    isError: true as const,
    structuredContent: envelope,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(envelope),
      },
    ],
  };
}
