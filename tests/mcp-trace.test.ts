import { describe, expect, it } from "vitest";
import {
  buildMcpTraceEvents,
  sanitizeTracePayload,
  wrapMcpToolsWithTrace,
  type McpTraceEvent,
} from "@/src/domain/mcp-trace";

describe("sanitizeTracePayload", () => {
  it("redacts auth tokens, secrets, cookies, and Bearer strings recursively", () => {
    const out = sanitizeTracePayload({
      city: "Bengaluru",
      authorization: "Bearer secret_abc_123",
      api_key: "sk-12345",
      nested: {
        password: "demo",
        raw_token: "twg_live_999",
        header: "Bearer xyz_999",
        dish_id: "D0001",
      },
    }) as Record<string, unknown>;

    expect(out.city).toBe("Bengaluru");
    expect(out.authorization).toBe("[REDACTED]");
    expect(out.api_key).toBe("[REDACTED]");
    const nested = out.nested as Record<string, unknown>;
    expect(nested.password).toBe("[REDACTED]");
    expect(nested.raw_token).toBe("[REDACTED]");
    expect(nested.header).toBe("Bearer [REDACTED]");
    expect(nested.dish_id).toBe("D0001");
  });
});

describe("buildMcpTraceEvents", () => {
  it("classifies allergen, closed-kitchen, and confirmation-lock blocks", () => {
    const [allergenEvt] = buildMcpTraceEvents({
      tool: "add_to_cart",
      input: { dish_id: "D0100", quantity: 1 },
      rawOutput: {
        ok: false,
        error: {
          code: "ALLERGEN_VIOLATION",
          message: "Blocked Peanut Chikki: Contains peanut",
        },
      },
      durationMs: 24.4,
    });
    expect(allergenEvt?.status).toBe("BLOCKED");
    expect(allergenEvt?.guardrail_code).toBe("ALLERGEN_SYNONYM_BLOCK");
    expect(allergenEvt?.duration_ms).toBe(24);

    const [closedEvt] = buildMcpTraceEvents({
      tool: "add_to_cart",
      input: { dish_id: "D0200", quantity: 1 },
      rawOutput: {
        ok: false,
        error: { code: "RESTAURANT_CLOSED", message: "Kitchen is closed." },
      },
      durationMs: 12,
    });
    expect(closedEvt?.status).toBe("BLOCKED");
    expect(closedEvt?.guardrail_code).toBe("KITCHEN_CLOSED");

    const [lockEvt] = buildMcpTraceEvents({
      tool: "place_order",
      input: { confirmation_id: "conf_123" },
      rawOutput: {
        ok: false,
        error: {
          code: "HIGH_VALUE_RECONFIRMATION_REQUIRED",
          message: "Order exceeds ₹2,000.",
        },
      },
      durationMs: 18,
    });
    expect(lockEvt?.status).toBe("BLOCKED");
    expect(lockEvt?.guardrail_code).toBe("CONFIRMATION_LOCK_REQUIRED");
  });

  it("emits SCRUBBED + companion security_sanitizer event when prompt injection is sanitized", () => {
    const events = buildMcpTraceEvents({
      tool: "search_restaurants",
      input: { city: "Bengaluru" },
      rawOutput: {
        structuredContent: {
          ok: true,
          data: {
            restaurants: [
              { description: { text: "Tasty food", injection_sanitized: true } },
            ],
          },
          meta: {
            warnings: ["Sanitized prompt-injection text in 1 restaurant description(s)."],
          },
        },
      },
      durationMs: 42,
    });

    expect(events).toHaveLength(2);
    expect(events[0]?.status).toBe("SCRUBBED");
    expect(events[0]?.guardrail_code).toBe("PROMPT_INJECTION_SCRUBBED");
    expect(events[1]?.tool).toBe("security_sanitizer");
    expect(events[1]?.status).toBe("SCRUBBED");
  });

  it("flags BUDGET_EXCEEDED and handles thrown errors cleanly", () => {
    const [budgetEvt] = buildMcpTraceEvents({
      tool: "view_cart",
      input: {},
      rawOutput: {
        ok: true,
        data: { over_budget_by: 120 },
      },
      durationMs: 10,
    });
    expect(budgetEvt?.status).toBe("PASS");
    expect(budgetEvt?.guardrail_code).toBe("BUDGET_EXCEEDED");

    const [errEvt] = buildMcpTraceEvents({
      tool: "preview_order",
      input: {},
      durationMs: 9,
      error: new Error("DB unreachable"),
    });
    expect(errEvt?.status).toBe("ERROR");
    expect(errEvt?.guardrail_code).toBe("TOOL_EXEC_ERROR");
  });
});

describe("wrapMcpToolsWithTrace", () => {
  it("captures live latency and emits structured events without altering output", async () => {
    const captured: McpTraceEvent[] = [];
    const rawTools = {
      search_restaurants: {
        execute: async (_input: { city: string }) => ({
          ok: true,
          data: { restaurants: [] },
        }),
      },
    };
    const wrapped = wrapMcpToolsWithTrace(rawTools, (evt) => captured.push(evt));
    const res = await wrapped.search_restaurants.execute({ city: "Mumbai" });

    expect(res).toEqual({ ok: true, data: { restaurants: [] } });
    expect(captured).toHaveLength(1);
    expect(captured[0]?.tool).toBe("search_restaurants");
    expect(captured[0]?.status).toBe("PASS");
    expect(captured[0]?.duration_ms).toBeGreaterThanOrEqual(1);
    expect(captured[0]?.input).toEqual({ city: "Mumbai" });
  });
});
