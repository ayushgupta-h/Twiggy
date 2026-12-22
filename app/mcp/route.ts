import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { authenticateBearerToken } from "@/src/services/auth-service";
import type { McpAuthExtra } from "@/src/mcp/envelope";
import { registerTwiggyTools } from "@/src/mcp/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const baseHandler = createMcpHandler(
  (server) => {
    registerTwiggyTools(server);
  },
  {
    serverInfo: {
      name: "twiggy-genie-mcp",
      version: "1.0.0",
    },
    maxSubscriptions: 0,
    telemetry: false,
  },
);

const authedHandler = withMcpAuth(
  baseHandler,
  async (_req, bearerToken) => {
    const auth = await authenticateBearerToken(bearerToken);
    if (!auth.ok) {
      return undefined;
    }
    const extra: McpAuthExtra = {
      userId: auth.user.id,
      email: auth.user.email,
      name: auth.user.name,
      city: auth.user.city,
      address: auth.user.address,
      lat: auth.user.lat,
      lng: auth.user.lng,
      diet: auth.user.diet,
      allergens: auth.user.allergens,
      defaultBudget: auth.user.default_budget,
    };
    return {
      token: auth.rawToken,
      clientId: auth.user.id,
      scopes: auth.scopes,
      extra: extra as unknown as Record<string, unknown>,
    };
  },
  {
    required: true,
    requiredScopes: ["mcp:read", "mcp:write"],
  },
);

export const GET = authedHandler;
export const POST = authedHandler;
export const DELETE = authedHandler;
