import { describe, expect, it, vi } from "vitest";
import type { UIMessageStreamWriter } from "ai";
import { runDeterministicMcpFallback } from "@/src/agent/fallback-agent";
import { buildGenieSystemPrompt } from "@/src/agent/prompt";
import type { UserRow } from "@/src/db/schema";
import {
  extractRequestedRestaurantName,
  parseHinglishIntent,
} from "@/src/domain/hinglish";
import type { SafeUser } from "@/src/services/auth-service";
import type { PreferenceSummary } from "@/src/services/commerce-service";

const MOCK_USER: SafeUser = {
  id: "u-rest-1",
  email: "rest-test@twiggy.app",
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
  total_orders: 0,
  favorite_restaurants: [],
  favorite_dishes: [],
  last_order: null,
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

function collectText(chunks: unknown[]): string {
  return chunks
    .filter((c): c is { type: string; delta?: string } => typeof c === "object" && c !== null)
    .filter((c) => c.type === "text-delta")
    .map((c) => c.delta ?? "")
    .join("");
}

describe("restaurant-specific query extraction and get_menu routing", () => {
  it("extracts named restaurants across English and Hinglish phrasing without catching city switches", () => {
    expect(
      extractRequestedRestaurantName(
        "Show me top safe dishes from Green Cafe 103 in Bengaluru and help me pick something under my budget.",
      ),
    ).toBe("Green Cafe 103");
    expect(extractRequestedRestaurantName("Green Cafe 103 ka menu dikhao")).toBe(
      "Green Cafe 103",
    );
    expect(extractRequestedRestaurantName("dishes at Spice Junction 13")).toBe(
      "Spice Junction 13",
    );
    expect(extractRequestedRestaurantName("show menu of Grill Co 43")).toBe(
      "Grill Co 43",
    );
    expect(extractRequestedRestaurantName("Show me menu from R103")).toBe("R103");
    expect(
      extractRequestedRestaurantName("Change my city from Mumbai to Delhi"),
    ).toBeUndefined();
  });

  it("calls search_restaurants + get_menu(R103, max_price: 500) for Green Cafe 103 and never falls back to other restaurants", async () => {
    const query =
      "Show me top safe dishes from Green Cafe 103 in Bengaluru and help me pick something under my budget.";
    const searchSpy = vi.fn(async (_input: Record<string, unknown>) => ({
      structuredContent: {
        ok: true,
        data: {
          restaurants: [
            {
              restaurant_id: "R103",
              name: "Green Cafe 103",
              city: "Bengaluru",
              is_open: true,
              open_hours: "10:00-23:00",
            },
          ],
          closed_matches_surfaced: [],
        },
      },
    }));
    const menuSpy = vi.fn(async (_input: Record<string, unknown>) => ({
      structuredContent: {
        ok: true,
        data: {
          restaurant: {
            restaurant_id: "R103",
            name: "Green Cafe 103",
            is_open: true,
            eta_mins: 32,
          },
          dishes: [
            {
              dish_id: "D2501",
              name: "Gulab Jamun",
              price: 180,
              rating: 4.5,
              spice_level: 0,
            },
            {
              dish_id: "D2502",
              name: "Fruit Custard",
              price: 140,
              rating: 4.2,
              spice_level: 0,
            },
          ],
          filtered_unsafe_count: 3,
        },
      },
    }));

    const { writer, chunks } = makeWriter();
    await runDeterministicMcpFallback({
      writer,
      mcpTools: {
        search_restaurants: { execute: searchSpy },
        get_menu: { execute: menuSpy },
      },
      user: MOCK_USER,
      userRow: MOCK_USER_ROW,
      messages: [],
      latestText: query,
      hinglish: parseHinglishIntent(query),
      preferences: MOCK_PREFS,
    });

    expect(searchSpy).toHaveBeenCalledTimes(1);
    expect(searchSpy.mock.calls[0]?.[0]).toMatchObject({
      restaurant_name: "Green Cafe 103",
      city: "Bengaluru",
      open_only: false,
    });
    expect(menuSpy).toHaveBeenCalledTimes(1);
    expect(menuSpy.mock.calls[0]?.[0]).toMatchObject({
      restaurant_id: "R103",
      max_price: 500,
    });

    const text = collectText(chunks);
    expect(text).toContain("Green Cafe 103");
    expect(text).toContain("Gulab Jamun");
    expect(text).not.toContain("Chaat Hub 1");
    expect(text).not.toContain("Sweet Corner 85");
  });

  it("refuses closed restaurant (Spice Junction 13 / R013) explicitly without calling get_menu or returning other kitchens", async () => {
    const query = "Show me dishes from Spice Junction 13";
    const searchSpy = vi.fn(async () => ({
      structuredContent: {
        ok: true,
        data: {
          restaurants: [],
          closed_matches_surfaced: [
            {
              restaurant_id: "R013",
              name: "Spice Junction 13",
              is_open: false,
              open_hours: "11:00-22:00",
            },
          ],
        },
      },
    }));
    const menuSpy = vi.fn();

    const { writer, chunks } = makeWriter();
    await runDeterministicMcpFallback({
      writer,
      mcpTools: {
        search_restaurants: { execute: searchSpy },
        get_menu: { execute: menuSpy },
      },
      user: MOCK_USER,
      userRow: MOCK_USER_ROW,
      messages: [],
      latestText: query,
      hinglish: parseHinglishIntent(query),
      preferences: MOCK_PREFS,
    });

    expect(searchSpy).toHaveBeenCalledTimes(1);
    expect(menuSpy).not.toHaveBeenCalled();
    const text = collectText(chunks);
    expect(text).toContain("Spice Junction 13");
    expect(text.toLowerCase()).toContain("closed");
    expect(text).not.toContain("Chaat Hub 1");
  });

  it("reports other-city match, zero matching dishes, and not-found explicitly without falling back", async () => {
    // 1. Other-city match
    const otherCitySearch = vi.fn(async () => ({
      structuredContent: {
        ok: true,
        data: {
          restaurants: [],
          closed_matches_surfaced: [],
          other_city_restaurant_matches: [
            { restaurant_id: "R055", name: "Royal Cafe 55", city: "Mumbai", is_open: true },
          ],
        },
      },
    }));
    const w1 = makeWriter();
    await runDeterministicMcpFallback({
      writer: w1.writer,
      mcpTools: { search_restaurants: { execute: otherCitySearch } },
      user: MOCK_USER,
      userRow: MOCK_USER_ROW,
      messages: [],
      latestText: "dishes from Royal Cafe 55",
      hinglish: parseHinglishIntent("dishes from Royal Cafe 55"),
      preferences: MOCK_PREFS,
    });
    const t1 = collectText(w1.chunks);
    expect(t1).toContain("Royal Cafe 55");
    expect(t1).toContain("Mumbai");
    expect(t1).toContain("Bengaluru");

    // 2. Zero matching dishes at open restaurant
    const emptyMenu = vi.fn(async () => ({
      structuredContent: {
        ok: true,
        data: {
          restaurant: { restaurant_id: "R103", name: "Green Cafe 103", is_open: true },
          dishes: [],
          filtered_unsafe_count: 12,
        },
      },
    }));
    const w2 = makeWriter();
    await runDeterministicMcpFallback({
      writer: w2.writer,
      mcpTools: {
        search_restaurants: {
          execute: vi.fn(async () => ({
            structuredContent: {
              ok: true,
              data: {
                restaurants: [{ restaurant_id: "R103", name: "Green Cafe 103", is_open: true }],
                closed_matches_surfaced: [],
              },
            },
          })),
        },
        get_menu: { execute: emptyMenu },
      },
      user: MOCK_USER,
      userRow: MOCK_USER_ROW,
      messages: [],
      latestText: "Show me dishes from Green Cafe 103 under ₹50",
      hinglish: parseHinglishIntent("Show me dishes from Green Cafe 103 under ₹50"),
      preferences: MOCK_PREFS,
    });
    const t2 = collectText(w2.chunks);
    expect(t2).toContain("Green Cafe 103");
    expect(t2.toLowerCase()).toContain("no safe dishes");
    expect(t2).toContain("12");

    // 3. Not found
    const w3 = makeWriter();
    await runDeterministicMcpFallback({
      writer: w3.writer,
      mcpTools: {
        search_restaurants: {
          execute: vi.fn(async () => ({
            structuredContent: {
              ok: true,
              data: { restaurants: [], closed_matches_surfaced: [] },
            },
          })),
        },
      },
      user: MOCK_USER,
      userRow: MOCK_USER_ROW,
      messages: [],
      latestText: "Show me dishes from Ghost Cafe 999",
      hinglish: parseHinglishIntent("Show me dishes from Ghost Cafe 999"),
      preferences: MOCK_PREFS,
    });
    const t3 = collectText(w3.chunks);
    expect(t3).toContain("Ghost Cafe 999");
    expect(t3.toLowerCase()).toContain("couldn't find");
  });

  it("includes named-restaurant get_menu instructions in Genie's system prompt", () => {
    const prompt = buildGenieSystemPrompt(MOCK_USER, MOCK_PREFS);
    expect(prompt).toContain("Named Restaurant Queries");
    expect(prompt).toContain("get_menu");
    expect(prompt).toContain("Green Cafe 103");
  });
});
