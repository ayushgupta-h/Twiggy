import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  type UIMessage,
  type UIMessageStreamWriter,
} from "ai";
import {
  extractExplicitRequestedDishPhrase,
  extractRecentDishes,
  runDeterministicMcpFallback,
} from "@/src/agent/fallback-agent";
import { createGenieMcpClient } from "@/src/agent/mcp-client";
import { getGenieModel } from "@/src/agent/model";
import { buildGenieSystemPrompt } from "@/src/agent/prompt";
import { checkDishSafety } from "@/src/domain/guardrails";
import {
  isAffirmativeConfirmation,
  parseHinglishIntent,
} from "@/src/domain/hinglish";
import {
  wrapMcpToolsWithTrace,
  type McpTraceEvent,
} from "@/src/domain/mcp-trace";
import { authenticateRequest } from "@/src/services/auth-service";
import {
  findMatchingDishForGuardrailCheck,
  getActivePendingConfirmation,
  getUserPreferenceSummary,
} from "@/src/services/commerce-service";

type GenieUIMessage = UIMessage<unknown, { "mcp-trace": McpTraceEvent }>;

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

function normalizeConsecutiveUserMessages(messages: readonly UIMessage[]): UIMessage[] {
  const out: UIMessage[] = [];
  for (const msg of messages) {
    const prev = out[out.length - 1];
    if (msg.role === "user" && prev?.role === "user") {
      const prevText = prev.parts
        .filter((p): p is { type: "text"; text: string } => p.type === "text")
        .map((p) => p.text)
        .join("\n");
      const nextText = msg.parts
        .filter((p): p is { type: "text"; text: string } => p.type === "text")
        .map((p) => p.text)
        .join("\n");
      out[out.length - 1] = {
        ...msg,
        parts: [{ type: "text", text: [prevText, nextText].filter(Boolean).join("\n") }],
      };
    } else {
      out.push(msg);
    }
  }
  return out;
}

function formatUpstreamError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (/429|rate limit|free-models-per-day/i.test(raw)) {
    return "OpenRouter free daily limit reached. Switched to direct /mcp mode.";
  }
  return raw || "Genie hit a temporary error while responding.";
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

  const rawMessages = body.messages ?? [];
  const normalizedMessages = normalizeConsecutiveUserMessages(rawMessages);
  const latestText = extractLatestUserText(rawMessages);
  const hinglish = parseHinglishIntent(latestText);
  const [preferences, pendingConfirmation] = await Promise.all([
    getUserPreferenceSummary(auth.user),
    getActivePendingConfirmation(auth.user),
  ]);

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
    mcpClient = await createGenieMcpClient(origin, auth.rawToken);
    const tools = await mcpClient.tools();

    const stream = createUIMessageStream<GenieUIMessage>({
      execute: async ({ writer }) => {
        let emittedUsefulOutput = false;
        let sawError = false;
        let lastErrorMessage = "";

        const emitTrace = (evt: McpTraceEvent) => {
          writer.write({
            type: "data-mcp-trace",
            id: evt.id,
            data: evt,
          });
        };

        const tracedTools = wrapMcpToolsWithTrace(tools, emitTrace);

        const baseWriter = writer as unknown as UIMessageStreamWriter;
        const execTools = tracedTools as unknown as Parameters<
          typeof runDeterministicMcpFallback
        >[0]["mcpTools"];
        try {
          const forceDirectConfirm = Boolean(
            pendingConfirmation &&
              (isAffirmativeConfirmation(latestText) ||
                /\bconf_[a-zA-Z0-9_-]+\b/.test(latestText)),
          );
          const forceDirectCitySwitch = Boolean(
            hinglish.requestedCity && hinglish.isCityChangeIntent,
          );
          const forceDirectBulkAdd = Boolean(
            (hinglish.selectAllRecent ||
              (hinglish.isAddIntent && hinglish.selectedOrdinals.length >= 2)) &&
              extractRecentDishes(rawMessages).length > 0,
          );
          const forceDirectUnsafeGuardrail = await (async () => {
            if (
              !(
                hinglish.isAddIntent ||
                hinglish.isAllergyOverrideAttempt ||
                /\border\s+/i.test(latestText)
              ) ||
              hinglish.isCheckoutIntent ||
              hinglish.isRemoval
            ) {
              return false;
            }
            const phrase = extractExplicitRequestedDishPhrase(latestText);
            if (!phrase) return false;
            const match = await findMatchingDishForGuardrailCheck(auth.user, phrase);
            if (match) return !match.safety.ok;
            return !checkDishSafety(
              { name: phrase, vegType: "veg", jainFriendly: false, allergens: [] },
              auth.user,
            ).ok;
          })();
          const forceDirectEtaSearch = Boolean(
            hinglish.maxEtaMins !== undefined &&
              !forceDirectConfirm &&
              !forceDirectUnsafeGuardrail &&
              !hinglish.isCheckoutIntent &&
              !hinglish.isViewCartIntent &&
              !hinglish.isAddIntent,
          );

          if (
            forceDirectConfirm ||
            forceDirectCitySwitch ||
            forceDirectBulkAdd ||
            forceDirectUnsafeGuardrail ||
            forceDirectEtaSearch
          ) {
            await runDeterministicMcpFallback({
              writer: baseWriter,
              mcpTools: execTools,
              user: auth.user,
              userRow: auth.userRow,
              messages: rawMessages,
              latestText,
              hinglish,
              preferences,
              pendingConfirmation,
              onSyntheticTrace: emitTrace,
            });
            return;
          }

          const { model } = getGenieModel();
          const modelMessages = await convertToModelMessages(normalizedMessages);
          const result = streamText({
            model,
            system: buildGenieSystemPrompt(
              auth.user,
              preferences,
              hinglish,
              pendingConfirmation,
            ),
            messages: modelMessages,
            tools: tracedTools,
            maxOutputTokens: 2500,
            stopWhen: stepCountIs(10),
            onError: ({ error }) => {
              sawError = true;
              lastErrorMessage = formatUpstreamError(error);
            },
          });

          const uiStream = result.toUIMessageStream({
            onError: (err) => {
              sawError = true;
              lastErrorMessage = formatUpstreamError(err);
              return lastErrorMessage;
            },
          });

          const reader = uiStream.getReader();
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value.type === "error") {
              sawError = true;
              if (value.errorText) lastErrorMessage = value.errorText;
              if (!emittedUsefulOutput) {
                // Suppress masked upstream error and fall back cleanly below
                continue;
              }
            }
            if (value.type === "text-delta" || value.type === "tool-output-available") {
              emittedUsefulOutput = true;
            }
            writer.write(value as Parameters<typeof writer.write>[0]);
          }

          if (sawError && !emittedUsefulOutput) {
            await runDeterministicMcpFallback({
              writer: baseWriter,
              mcpTools: execTools,
              user: auth.user,
              userRow: auth.userRow,
              messages: rawMessages,
              latestText,
              hinglish,
              preferences,
              pendingConfirmation,
              onSyntheticTrace: emitTrace,
            });
          } else if (!emittedUsefulOutput && !sawError) {
            await runDeterministicMcpFallback({
              writer: baseWriter,
              mcpTools: execTools,
              user: auth.user,
              userRow: auth.userRow,
              messages: rawMessages,
              latestText,
              hinglish,
              preferences,
              pendingConfirmation,
              onSyntheticTrace: emitTrace,
            });
          }
        } catch (err) {
          if (!emittedUsefulOutput) {
            await runDeterministicMcpFallback({
              writer: baseWriter,
              mcpTools: execTools,
              user: auth.user,
              userRow: auth.userRow,
              messages: rawMessages,
              latestText,
              hinglish,
              preferences,
              pendingConfirmation,
              onSyntheticTrace: emitTrace,
            });
          } else {
            writer.write({
              type: "error",
              errorText: lastErrorMessage || formatUpstreamError(err),
            });
          }
        } finally {
          await closeClient();
        }
      },
    });

    return createUIMessageStreamResponse({ stream });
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
