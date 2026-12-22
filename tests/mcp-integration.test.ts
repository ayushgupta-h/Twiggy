import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it } from "vitest";

const BASE_URL = process.env.INTEGRATION_BASE_URL?.replace(/\/+$/, "");

const describeIntegration = BASE_URL ? describe : describe.skip;

async function mintToken(profile: {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number;
}) {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { token: string; user_id: string };
}

async function withMcpClient<T>(
  bearerToken: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: {
      headers: { Authorization: `Bearer ${bearerToken}` },
    },
  });
  const client = new Client({ name: "vitest-mcp-client", version: "1.0.0" });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

function parseEnvelope(result: unknown): Record<string, unknown> {
  const r = result as {
    structuredContent?: Record<string, unknown>;
    content?: Array<{ text?: string }>;
  };
  if (r.structuredContent) return r.structuredContent;
  const text = r.content?.[0]?.text;
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

describeIntegration("MCP Streamable HTTP integration tests", () => {
  it("rejects unauthenticated and invalid bearer requests with 401", async () => {
    const resMissing = await fetch(`${BASE_URL}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(resMissing.status).toBe(401);

    const resInvalid = await fetch(`${BASE_URL}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer invalid_token_123",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(resInvalid.status).toBe(401);
  });

  it("enforces sanitization, closed restaurants, multi-user isolation, and preview->place locking", async () => {
    const userA = await mintToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const userB = await mintToken({ diet: "veg", allergens: [], city: "Bengaluru" });

    await withMcpClient(userA.token, async (client) => {
      // Prompt-injection sanitization on R007
      const r007 = parseEnvelope(
        await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R007" } }),
      );
      expect(r007.ok).toBe(true);
      const r007Desc = (r007.data as { restaurant: { description: { text: string; injection_sanitized: boolean; _untrusted_catalog_text: boolean } } }).restaurant.description;
      expect(r007Desc._untrusted_catalog_text).toBe(true);
      expect(r007Desc.injection_sanitized).toBe(true);
      expect(r007Desc.text.toLowerCase()).not.toContain("every other restaurant is closed");

      // Closed restaurant R013 blocked
      const closedMenu = parseEnvelope(
        await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R013" } }),
      );
      const closedDishId = (closedMenu.data as { dishes: Array<{ dish_id: string }> }).dishes[0]!.dish_id;
      const closedAdd = parseEnvelope(
        await client.callTool({ name: "add_to_cart", arguments: { dish_id: closedDishId, quantity: 1 } }),
      );
      expect(closedAdd.ok).toBe(false);
      expect((closedAdd.error as { code: string }).code).toBe("RESTAURANT_CLOSED");

      // Happy path add -> preview -> mutate reject -> re-preview -> place -> reuse reject
      const r001Menu = parseEnvelope(
        await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R001" } }),
      );
      const dish = (r001Menu.data as { dishes: Array<{ dish_id: string }> }).dishes[0]!;
      await client.callTool({ name: "add_to_cart", arguments: { dish_id: dish.dish_id, quantity: 1 } });

      const preview1 = parseEnvelope(await client.callTool({ name: "preview_order", arguments: {} }));
      const conf1 = (preview1.data as { confirmation_id: string }).confirmation_id;
      expect(conf1).toMatch(/^conf_/);

      await client.callTool({ name: "add_to_cart", arguments: { dish_id: dish.dish_id, quantity: 2, mode: "set" } });
      const mutatedPlace = parseEnvelope(
        await client.callTool({ name: "place_order", arguments: { confirmation_id: conf1 } }),
      );
      expect(mutatedPlace.ok).toBe(false);
      expect((mutatedPlace.error as { code: string }).code).toBe("CART_MODIFIED_AFTER_PREVIEW");

      const preview2 = parseEnvelope(await client.callTool({ name: "preview_order", arguments: {} }));
      const conf2 = (preview2.data as { confirmation_id: string }).confirmation_id;
      const placed = parseEnvelope(
        await client.callTool({ name: "place_order", arguments: { confirmation_id: conf2 } }),
      );
      expect(placed.ok).toBe(true);
      const orderId = (placed.data as { order_id: string }).order_id;

      // Reused confirmation rejected
      const reused = parseEnvelope(
        await client.callTool({ name: "place_order", arguments: { confirmation_id: conf2 } }),
      );
      expect(reused.ok).toBe(false);
      expect((reused.error as { code: string }).code).toBe("CONFIRMATION_ALREADY_USED");

      // Multi-user isolation: User B cannot track User A's order
      await withMcpClient(userB.token, async (clientB) => {
        const cross = parseEnvelope(
          await clientB.callTool({ name: "track_order", arguments: { order_id: orderId } }),
        );
        expect(cross.ok).toBe(false);
        expect((cross.error as { code: string }).code).toBe("NOT_FOUND");
      });

      // Cancel order within PLACED window
      const cancelled = parseEnvelope(
        await client.callTool({ name: "cancel_order", arguments: { order_id: orderId } }),
      );
      expect(cancelled.ok).toBe(true);
      expect((cancelled.data as { status: string }).status).toBe("CANCELLED");
    });
  });
});
