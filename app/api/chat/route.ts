import { convertToModelMessages, stepCountIs, streamText, type UIMessage } from "ai";
import { createGenieMcpClient } from "@/src/agent/mcp-client";
import { getGenieModel } from "@/src/agent/model";
import { buildGenieSystemPrompt } from "@/src/agent/prompt";
import { parseHinglishIntent } from "@/src/domain/hinglish";
import { authenticateRequest } from "@/src/services/auth-service";
import { getUserPreferenceSummary } from "@/src/services/commerce-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractLatestUserText(messages: readonly UIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.role !== "user") continue;
    const textParts = msg.parts
      .filter((p): p is { type: "text"; text: string } => p.type === "text")
      .map((p) => p.text);
    if (textParts.length > 0) return textParts.join(" ");
  }
  return "";
}

export async function POST(req: Request) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return new Response(
      JSON.stringify({ ok: false, error: { code: auth.code, message: auth.message } }),
      { status: auth.status, headers: { "Content-Type": "application/json" } },
    );
  }

  let body: { messages?: UIMessage[] };
  try {
    body = (await req.json()) as { messages?: UIMessage[] };
  } catch {
    return new Response(
      JSON.stringify({ ok: false, error: { code: "INVALID_JSON", message: "Invalid JSON body." } }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const messages = body.messages ?? [];
  const latestText = extractLatestUserText(messages);
  const hinglish = parseHinglishIntent(latestText);
  const preferences = await getUserPreferenceSummary(auth.user);

  const origin = (() => {
    if (process.env.INTERNAL_MCP_BASE_URL) {
      return process.env.INTERNAL_MCP_BASE_URL;
    }
    if (process.env.RENDER) {
      return `http://127.0.0.1:${process.env.PORT ?? "10000"}`;
    }
    try {
      return new URL(req.url).origin;
    } catch {
      return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
    }
  })();

  let mcpClient: Awaited<ReturnType<typeof createGenieMcpClient>> | null = null;
  let closed = false;
  const closeClient = async () => {
    if (closed || !mcpClient) return;
    closed = true;
    try {
      await mcpClient.close();
    } catch {
      // ignore close errors
    }
  };

  try {
    const { model } = getGenieModel();
    mcpClient = await createGenieMcpClient(origin, auth.rawToken);
    const tools = await mcpClient.tools();

    const modelMessages = await convertToModelMessages(messages);
    const result = streamText({
      model,
      system: buildGenieSystemPrompt(auth.user, preferences, hinglish),
      messages: modelMessages,
      tools,
      maxOutputTokens: 2500,
      stopWhen: stepCountIs(6),
      onFinish: async () => {
        await closeClient();
      },
      onAbort: async () => {
        await closeClient();
      },
      onError: async () => {
        await closeClient();
      },
    });

    return result.toUIMessageStreamResponse();
  } catch (err) {
    await closeClient();
    const message = err instanceof Error ? err.message : "Failed to run Genie chat agent.";
    return new Response(
      JSON.stringify({
        ok: false,
        error: { code: "AGENT_ERROR", message },
      }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
}
