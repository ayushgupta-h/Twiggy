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

const MCP_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Accept, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

function withCors(handler: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    const res = await handler(req);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(MCP_CORS_HEADERS)) {
      headers.set(k, v);
    }
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  };
}

export const GET = withCors(authedHandler);
export const POST = withCors(authedHandler);
export const DELETE = withCors(authedHandler);

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
}
