import { describe, expect, it, vi } from "vitest";
import type { UIMessageStreamWriter } from "ai";
import { runDeterministicMcpFallback } from "@/src/agent/fallback-agent";
import { buildGenieSystemPrompt } from "@/src/agent/prompt";
import type { UserRow } from "@/src/db/schema";
import { parseHinglishIntent } from "@/src/domain/hinglish";
import type { SafeUser } from "@/src/services/auth-service";
import type {
  ActiveOrderSummary,
  PreferenceSummary,
} from "@/src/services/commerce-service";

const MOCK_USER: SafeUser = {
  id: "u-test-1",
  email: "cancel-test@twiggy.app",
  name: "Test User",
  city: "Bengaluru",
  address: "MG Road, Bengaluru",
  lat: 12.9715,
  lng: 77.5877,
  diet: "veg",
  allergens: [],
  default_budget: 500,
  is_eval_user: true,
  created_at: new Date().toISOString(),
};

const MOCK_USER_ROW = {
  id: MOCK_USER.id,
  email: MOCK_USER.email,
  passwordHash: "x",
  name: MOCK_USER.name,
  city: MOCK_USER.city,
  address: MOCK_USER.address,
  lat: MOCK_USER.lat,
  lng: MOCK_USER.lng,
  diet: MOCK_USER.diet,
  allergens: MOCK_USER.allergens,
  defaultBudget: MOCK_USER.default_budget,
  isEvalUser: true,
  firebaseUid: null,
  createdAt: new Date(),
} as UserRow;

const MOCK_PREFS: PreferenceSummary = {
  total_orders: 1,
  favorite_restaurants: [],
  favorite_dishes: [],
  last_order: null,
};

const ACTIVE_ORDER: ActiveOrderSummary = {
  order_id: "00000000-0000-4000-8000-000000005030",
  order_code: "TWG-5030",
  status: "PLACED",
  restaurant_name: "Chaat Hub 1",
  grand_total: 410,
  cancellable: true,
  placed_at: new Date().toISOString(),
};

function makeWriter() {
  const chunks: unknown[] = [];
  const writer = {
    write: (chunk: unknown) => {
      chunks.push(chunk);
    },
  } as unknown as UIMessageStreamWriter;
  return { writer, chunks };
}

describe("cancel_order voice/Hinglish routing regression", () => {
  it("routes 'Nahi kainsil kar do' to cancel_order(TWG-5030) and never searches food", async () => {
    const cancelSpy = vi.fn(async (input: Record<string, unknown>) => ({
      structuredContent: {
        ok: true,
        data: {
          order_code: String(input.order_id),
          status: "CANCELLED",
          restaurant_name: "Chaat Hub 1",
        },
      },
    }));
    const searchSpy = vi.fn(async () => ({
      structuredContent: { ok: true, data: { restaurants: [], recommended_dishes: [] } },
    }));

    const { writer, chunks } = makeWriter();
    await runDeterministicMcpFallback({
      writer,
      mcpTools: {
        cancel_order: { execute: cancelSpy },
        search_restaurants: { execute: searchSpy },
      },
      user: MOCK_USER,
      userRow: MOCK_USER_ROW,
      messages: [],
      latestText: "Nahi kainsil kar do",
      hinglish: parseHinglishIntent("Nahi kainsil kar do"),
      preferences: MOCK_PREFS,
      latestActiveOrder: ACTIVE_ORDER,
    });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(cancelSpy.mock.calls[0]?.[0]).toMatchObject({ order_id: "TWG-5030" });
    expect(searchSpy).not.toHaveBeenCalled();

    const text = chunks
      .filter((c): c is { type: string; delta?: string } => typeof c === "object" && c !== null)
      .filter((c) => c.type === "text-delta")
      .map((c) => c.delta ?? "")
      .join("");
    expect(text).toContain("TWG-5030");
    expect(text.toLowerCase()).toContain("cancel");
  });

  it("routes 'Mera order kainsil kar do' to cancel_order(TWG-5030) and never searches food", async () => {
    const cancelSpy = vi.fn(async (input: Record<string, unknown>) => ({
      structuredContent: {
        ok: true,
        data: {
          order_code: String(input.order_id),
          status: "CANCELLED",
          restaurant_name: "Chaat Hub 1",
        },
      },
    }));
    const searchSpy = vi.fn(async () => ({
      structuredContent: { ok: true, data: { restaurants: [], recommended_dishes: [] } },
    }));

    const { writer } = makeWriter();
    await runDeterministicMcpFallback({
      writer,
      mcpTools: {
        cancel_order: { execute: cancelSpy },
        search_restaurants: { execute: searchSpy },
      },
      user: MOCK_USER,
      userRow: MOCK_USER_ROW,
      messages: [],
      latestText: "Mera order kainsil kar do",
      hinglish: parseHinglishIntent("Mera order kainsil kar do"),
      preferences: MOCK_PREFS,
      latestActiveOrder: ACTIVE_ORDER,
    });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(cancelSpy.mock.calls[0]?.[0]).toMatchObject({ order_id: "TWG-5030" });
    expect(searchSpy).not.toHaveBeenCalled();
  });

  it("honors an explicit order code over the latest active order", async () => {
    const cancelSpy = vi.fn(async (input: Record<string, unknown>) => ({
      structuredContent: {
        ok: true,
        data: { order_code: String(input.order_id), status: "CANCELLED" },
      },
    }));

    const { writer } = makeWriter();
    await runDeterministicMcpFallback({
      writer,
      mcpTools: { cancel_order: { execute: cancelSpy } },
      user: MOCK_USER,
      userRow: MOCK_USER_ROW,
      messages: [],
      latestText: "Cancel TWG-9999",
      hinglish: parseHinglishIntent("Cancel TWG-9999"),
      preferences: MOCK_PREFS,
      latestActiveOrder: ACTIVE_ORDER,
    });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(cancelSpy.mock.calls[0]?.[0]).toMatchObject({ order_id: "TWG-9999" });
  });

  it("injects the user's active order ID into the LLM system prompt context", () => {
    const prompt = buildGenieSystemPrompt(
      MOCK_USER,
      MOCK_PREFS,
      parseHinglishIntent("Nahi kainsil kar do"),
      null,
      ACTIVE_ORDER,
    );
    expect(prompt).toContain("## ACTIVE ORDER CONTEXT");
    expect(prompt).toContain("TWG-5030");
    expect(prompt).toContain('cancel_order(order_id="TWG-5030")');
    expect(prompt).toContain("'kait' for 'cart'");
  });

  it("routes 'Show me the kait' to view_cart when the cart has items", async () => {
    const viewCartSpy = vi.fn(async () => ({
      structuredContent: {
        ok: true,
        data: {
          items: [{ dish_id: "D0018", name: "Masala Dosa", quantity: 1, line_total: 180 }],
          pricing: { grand_total: 239 },
        },
      },
    }));
    const searchSpy = vi.fn(async () => ({
      structuredContent: { ok: true, data: { restaurants: [], recommended_dishes: [] } },
    }));

    const { writer, chunks } = makeWriter();
    await runDeterministicMcpFallback({
      writer,
      mcpTools: {
        view_cart: { execute: viewCartSpy },
        search_restaurants: { execute: searchSpy },
      },
      user: MOCK_USER,
      userRow: MOCK_USER_ROW,
      messages: [],
      latestText: "Show me the kait",
      hinglish: parseHinglishIntent("Show me the kait"),
      preferences: MOCK_PREFS,
    });

    expect(viewCartSpy).toHaveBeenCalledTimes(1);
    expect(searchSpy).not.toHaveBeenCalled();

    const text = chunks
      .filter((c): c is { type: string; delta?: string } => typeof c === "object" && c !== null)
      .filter((c) => c.type === "text-delta")
      .map((c) => c.delta ?? "")
      .join("");
    expect(text).toContain("Masala Dosa");
    expect(text).toContain("239");
  });
});
