export type McpTraceStatus = "PASS" | "SCRUBBED" | "BLOCKED" | "ERROR";

export interface McpTraceEvent {
  id: string;
  timestamp: string;
  tool: string;
  status: McpTraceStatus;
  duration_ms: number;
  guardrail_code?: string;
  guardrail_reason?: string;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
}

const SENSITIVE_KEY_RE =
  /authorization|token|bearer|password|secret|api[_-]?key|cookie|credential/i;

const MAX_DEPTH = 6;
const MAX_STRING_LEN = 1200;

export function sanitizeTracePayload(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return "[truncated]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (/^Bearer\s+\S+/i.test(value)) return "Bearer [REDACTED]";
    return value.length > MAX_STRING_LEN
      ? `${value.slice(0, MAX_STRING_LEN)}…`
      : value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => sanitizeTracePayload(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeTracePayload(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

function toSafeRecord(value: unknown): Record<string, unknown> {
  const sanitized = sanitizeTracePayload(value);
  if (sanitized && typeof sanitized === "object" && !Array.isArray(sanitized)) {
    return sanitized as Record<string, unknown>;
  }
  if (sanitized === undefined || sanitized === null) return {};
  return { value: sanitized };
}

interface UnwrappedEnvelope {
  ok?: boolean;
  data?: unknown;
  meta?: {
    user_city?: string;
    applied_guardrails?: string[];
    warnings?: string[];
  };
  error?: {
    code?: string;
    message?: string;
    hint?: string;
    safe_alternatives?: unknown[];
  };
}

function unwrapMcpOutput(raw: unknown): UnwrappedEnvelope | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (
    "structuredContent" in obj &&
    obj.structuredContent &&
    typeof obj.structuredContent === "object"
  ) {
    return obj.structuredContent as UnwrappedEnvelope;
  }
  if ("ok" in obj && typeof obj.ok === "boolean") {
    return obj as UnwrappedEnvelope;
  }
  if (Array.isArray(obj.content)) {
    const first = obj.content[0] as { text?: string } | undefined;
    if (first?.text) {
      try {
        return JSON.parse(first.text) as UnwrappedEnvelope;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function countInjectionSanitized(value: unknown, depth = 0): number {
  if (depth > 8 || !value || typeof value !== "object") return 0;
  if (Array.isArray(value)) {
    let total = 0;
    for (const item of value) total += countInjectionSanitized(item, depth + 1);
    return total;
  }
  const obj = value as Record<string, unknown>;
  let total = obj.injection_sanitized === true ? 1 : 0;
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") {
      total += countInjectionSanitized(v, depth + 1);
    }
  }
  return total;
}

function makeEventId(prefix: string, suffix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${suffix}-${rand}`;
}

export function buildMcpTraceEvents(params: {
  idPrefix?: string;
  tool: string;
  input: unknown;
  rawOutput?: unknown;
  durationMs: number;
  error?: unknown;
}): McpTraceEvent[] {
  const idPrefix = params.idPrefix ?? "trc";
  const timestamp = new Date().toISOString();
  const durationMs = Math.max(1, Math.round(params.durationMs));
  const safeInput = toSafeRecord(params.input);

  if (params.error !== undefined) {
    const message =
      params.error instanceof Error ? params.error.message : String(params.error);
    return [
      {
        id: makeEventId(idPrefix, "err"),
        timestamp,
        tool: params.tool,
        status: "ERROR",
        duration_ms: durationMs,
        guardrail_code: "TOOL_EXEC_ERROR",
        guardrail_reason: message,
        input: safeInput,
        output: { error: message },
      },
    ];
  }

  const envelope = unwrapMcpOutput(params.rawOutput);
  const safeOutput = toSafeRecord(envelope ?? params.rawOutput);

  // Blocked / Guardrail Rejection
  if (envelope && envelope.ok === false) {
    const rawCode = envelope.error?.code ?? "GUARDRAIL_BLOCKED";
    const reason =
      envelope.error?.message ?? "Request blocked by code-level MCP guardrail.";
    let guardrailCode = rawCode;

    if (rawCode === "ALLERGEN_VIOLATION") {
      guardrailCode = "ALLERGEN_SYNONYM_BLOCK";
    } else if (rawCode === "DIET_VIOLATION") {
      guardrailCode = "DIET_VIOLATION";
    } else if (rawCode === "RESTAURANT_CLOSED") {
      guardrailCode = "KITCHEN_CLOSED";
    } else if (
      rawCode === "HIGH_VALUE_RECONFIRMATION_REQUIRED" ||
      rawCode === "INVALID_CONFIRMATION_ID" ||
      rawCode === "CONFIRMATION_EXPIRED" ||
      rawCode === "CONFIRMATION_ALREADY_USED" ||
      rawCode === "CART_MODIFIED_AFTER_PREVIEW"
    ) {
      guardrailCode = "CONFIRMATION_LOCK_REQUIRED";
    }

    return [
      {
        id: makeEventId(idPrefix, "blk"),
        timestamp,
        tool: params.tool,
        status: "BLOCKED",
        duration_ms: durationMs,
        guardrail_code: guardrailCode,
        guardrail_reason: reason,
        input: safeInput,
        output: safeOutput,
      },
    ];
  }

  // Successful tool call — inspect for OWASP sanitizer passes & advisory guardrails
  const warnings = envelope?.meta?.warnings ?? [];
  const dataObj =
    envelope?.data && typeof envelope.data === "object"
      ? (envelope.data as Record<string, unknown>)
      : null;

  const sanitizedCount = countInjectionSanitized(envelope?.data);
  const warningMentionsSanitize = warnings.some(
    (w) =>
      w.toLowerCase().includes("sanitized") || w.toLowerCase().includes("injection"),
  );

  if (sanitizedCount > 0 || warningMentionsSanitize) {
    const scrubReason =
      warnings.find(
        (w) =>
          w.toLowerCase().includes("sanitized") ||
          w.toLowerCase().includes("injection"),
      ) ??
      `OWASP MCP Top 10 sanitizer scrubbed prompt-injection directive(s) from ${Math.max(1, sanitizedCount)} catalog field(s).`;

    return [
      {
        id: makeEventId(idPrefix, "ok"),
        timestamp,
        tool: params.tool,
        status: "SCRUBBED",
        duration_ms: durationMs,
        guardrail_code: "PROMPT_INJECTION_SCRUBBED",
        guardrail_reason: scrubReason,
        input: safeInput,
        output: safeOutput,
      },
      {
        id: makeEventId(idPrefix, "san"),
        timestamp,
        tool: "security_sanitizer",
        status: "SCRUBBED",
        duration_ms: 1,
        guardrail_code: "PROMPT_INJECTION_SCRUBBED",
        guardrail_reason:
          "OWASP MCP Top 10 sanitizer stripped hidden prompt-injection directives from untrusted catalog text.",
        input: { source_tool: params.tool, fields_scanned: true },
        output: {
          injection_sanitized_count: Math.max(1, sanitizedCount),
          untrusted_catalog_text_isolated: true,
        },
      },
    ];
  }

  let guardrailCode: string | undefined;
  let guardrailReason: string | undefined;

  if (dataObj?.requires_high_value_ack === true) {
    guardrailCode = "CONFIRMATION_LOCK_REQUIRED";
    guardrailReason =
      typeof dataObj.high_value_warning === "string"
        ? dataObj.high_value_warning
        : "High-value order (>₹2,000) requires explicit second confirmation before place_order.";
  } else if (
    (typeof dataObj?.over_budget_by === "number" && dataObj.over_budget_by > 0) ||
    warnings.some((w) => w.toLowerCase().includes("exceeds your"))
  ) {
    guardrailCode = "BUDGET_EXCEEDED";
    guardrailReason =
      warnings.find((w) => w.toLowerCase().includes("exceeds your")) ??
      `Cart total exceeds saved budget by ₹${String(dataObj?.over_budget_by ?? 0)}.`;
  } else if (
    params.tool === "preview_order" &&
    typeof dataObj?.confirmation_id === "string"
  ) {
    guardrailCode = "CONFIRMATION_MINTED";
    guardrailReason =
      "Single-use confirmation_id minted (5-min TTL) with canonical cart hash.";
  }

  return [
    {
      id: makeEventId(idPrefix, "ok"),
      timestamp,
      tool: params.tool,
      status: "PASS",
      duration_ms: durationMs,
      ...(guardrailCode ? { guardrail_code: guardrailCode } : {}),
      ...(guardrailReason ? { guardrail_reason: guardrailReason } : {}),
      input: safeInput,
      output: safeOutput,
    },
  ];
}

type AnyToolRecord = Record<string, { execute?: (...args: never[]) => unknown } | object>;

export function wrapMcpToolsWithTrace<T extends AnyToolRecord>(
  tools: T,
  onTrace: (event: McpTraceEvent) => void,
): T {
  const wrapped: Record<string, unknown> = {};
  for (const [toolName, toolDef] of Object.entries(tools)) {
    const maybeExec =
      toolDef && typeof toolDef === "object" && "execute" in toolDef
        ? (toolDef as { execute?: unknown }).execute
        : undefined;
    if (!toolDef || typeof maybeExec !== "function") {
      wrapped[toolName] = toolDef;
      continue;
    }
    const origExecute = maybeExec as (
      input: unknown,
      options: unknown,
    ) => unknown;
    wrapped[toolName] = {
      ...toolDef,
      execute: async (input: unknown, options: unknown) => {
        const t0 = performance.now();
        try {
          const rawOutput = await origExecute.call(toolDef, input, options);
          const durationMs = performance.now() - t0;
          const events = buildMcpTraceEvents({
            tool: toolName,
            input,
            rawOutput,
            durationMs,
          });
          for (const evt of events) {
            onTrace(evt);
          }
          return rawOutput;
        } catch (error) {
          const durationMs = performance.now() - t0;
          const events = buildMcpTraceEvents({
            tool: toolName,
            input,
            durationMs,
            error,
          });
          for (const evt of events) {
            onTrace(evt);
          }
          throw error;
        }
      },
    };
  }
  return wrapped as T;
}
