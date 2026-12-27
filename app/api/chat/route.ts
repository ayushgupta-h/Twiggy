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
  extractExplicitDishQuantities,
  extractExplicitRequestedDishPhrase,
  extractRecentDishes,
  inferVegTypeFromPhrase,
  runDeterministicMcpFallback,
} from "@/src/agent/fallback-agent";
import { createGenieMcpClient } from "@/src/agent/mcp-client";
import { estimateTokenCost, getGenieModel } from "@/src/agent/model";
import { buildGenieSystemPrompt } from "@/src/agent/prompt";
import { checkDishSafety } from "@/src/domain/guardrails";
import {
  getOffTopicRefusalMessage,
  isAffirmativeConfirmation,
  isOffTopicQuery,
  parseHinglishIntent,
  resolveGuardedToolCity,
} from "@/src/domain/hinglish";
import {
  wrapMcpToolsWithTrace,
  type McpTraceEvent,
} from "@/src/domain/mcp-trace";
import { normalizeVoiceTranscript } from "@/src/domain/transliterate";
import { authenticateRequest } from "@/src/services/auth-service";
import {
  findMatchingDishForGuardrailCheck,
  getActivePendingConfirmation,
  getLatestActiveOrder,
  getUserPreferenceSummary,
} from "@/src/services/commerce-service";

type GenieEvalUsage = {
  model_id: string;
  provider: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  cost_inr: number;
  used_fallback: boolean;
};

type GenieUIMessage = UIMessage<
  unknown,
  { "mcp-trace": McpTraceEvent; "eval-usage": GenieEvalUsage }
>;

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

function normalizeLatestUserMessage(messages: UIMessage[]): UIMessage[] {
  const out = [...messages];
  for (let i = out.length - 1; i >= 0; i--) {
    const msg = out[i];
    if (msg?.role !== "user") continue;
    out[i] = {
      ...msg,
      parts: msg.parts.map((part) =>
        part.type === "text" && typeof part.text === "string"
          ? { ...part, text: normalizeVoiceTranscript(part.text) }
          : part,
      ),
    };
    break;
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
  const normalizedMessages = normalizeLatestUserMessage(
    normalizeConsecutiveUserMessages(rawMessages),
  );
  const latestText = normalizeVoiceTranscript(extractLatestUserText(rawMessages));
  const hinglish = parseHinglishIntent(latestText);

  // Strict scope guard: refuse clearly off-topic requests immediately with ZERO MCP tool calls.
  if (isOffTopicQuery(latestText, hinglish)) {
    const refusal = getOffTopicRefusalMessage(hinglish.isHinglish);
    const stream = createUIMessageStream<GenieUIMessage>({
      execute: ({ writer }) => {
        const textId = `offtopic-${Date.now()}`;
        writer.write({ type: "start-step" });
        writer.write({ type: "text-start", id: textId });
        writer.write({ type: "text-delta", id: textId, delta: refusal });
        writer.write({ type: "text-end", id: textId });
        writer.write({ type: "finish-step" });
        writer.write({
          type: "data-eval-usage",
          id: `usage-${Date.now()}`,
          data: {
            model_id: "scope-guard",
            provider: "twiggy",
            input_tokens: 0,
            output_tokens: 0,
            cost_usd: 0,
            cost_inr: 0,
            used_fallback: false,
          },
        });
      },
    });
    return createUIMessageStreamResponse({ stream });
  }

  const [preferences, pendingConfirmation, latestActiveOrder] = await Promise.all([
    getUserPreferenceSummary(auth.user),
    getActivePendingConfirmation(auth.user),
    getLatestActiveOrder(auth.user),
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

        const emitEvalUsage = (usage: GenieEvalUsage) => {
          writer.write({
            type: "data-eval-usage",
            id: `usage-${Date.now()}`,
            data: usage,
          });
        };

        // Request-scoped code guards (prevent prompt-only bypasses during live LLM turns):
        // 1. Single-turn lock: a confirmation_id minted in THIS request cannot be placed in the same turn.
        // 2. Address hijack guard: strip delivery_address on place_order unless user explicitly asked for an address.
        const mintedConfirmationIds = new Set<string>();
        const userMentionedAddress =
          /\b(?:address|deliver\s+to|drop\s+at|road|street|lane|sector|nagar|layout|pincode|pin\s*code)\b/i.test(
            latestText,
          );
        const guardedTools = Object.fromEntries(
          Object.entries(tools).map(([name, def]) => {
            if (
              !def ||
              typeof def !== "object" ||
              !("execute" in def) ||
              typeof (def as { execute?: unknown }).execute !== "function"
            ) {
              return [name, def];
            }
            const origExec = (
              def as unknown as { execute: (input: unknown, opts: unknown) => PromiseLike<unknown> }
            ).execute;
            if (name === "search_restaurants" || name === "build_smart_combo") {
              return [
                name,
                {
                  ...def,
                  execute: async (input: unknown, opts: unknown) => {
                    const inp =
                      input && typeof input === "object"
                        ? { ...(input as Record<string, unknown>) }
                        : {};
                    inp.city = resolveGuardedToolCity(
                      inp.city,
                      auth.user.city,
                      hinglish.requestedCity,
                    );
                    return origExec.call(def, inp, opts);
                  },
                },
              ];
            }
            if (name === "preview_order") {
              return [
                name,
                {
                  ...def,
                  execute: async (input: unknown, opts: unknown) => {
                    const out = await origExec.call(def, input, opts);
                    const sc =
                      out &&
                      typeof out === "object" &&
                      "structuredContent" in out
                        ? (out as { structuredContent?: { ok?: boolean; data?: { confirmation_id?: string } } })
                            .structuredContent
                        : undefined;
                    if (sc?.ok && typeof sc.data?.confirmation_id === "string") {
                      mintedConfirmationIds.add(sc.data.confirmation_id);
                    }
                    return out;
                  },
                },
              ];
            }
            if (name === "place_order") {
              return [
                name,
                {
                  ...def,
                  execute: async (input: unknown, opts: unknown) => {
                    const inp =
                      input && typeof input === "object"
                        ? { ...(input as Record<string, unknown>) }
                        : {};
                    const confId =
                      typeof inp.confirmation_id === "string"
                        ? inp.confirmation_id.trim()
                        : "";
                    if (confId && mintedConfirmationIds.has(confId)) {
                      const blockedEnv = {
                        ok: false,
                        error: {
                          code: "TURN_CONFIRMATION_REQUIRED",
                          message:
                            "Cannot place an order in the same turn that preview_order minted the confirmation_id.",
                          hint: "Present the preview summary and wait for the user's explicit confirmation in the next turn.",
                        },
                      };
                      return {
                        isError: true,
                        structuredContent: blockedEnv,
                        content: [{ type: "text", text: JSON.stringify(blockedEnv) }],
                      };
                    }
                    if ("delivery_address" in inp && !userMentionedAddress) {
                      delete inp.delivery_address;
                    }
                    return origExec.call(def, inp, opts);
                  },
                },
              ];
            }
            return [name, def];
          }),
        ) as typeof tools;

        const tracedTools = wrapMcpToolsWithTrace(guardedTools, emitTrace);

        const baseWriter = writer as unknown as UIMessageStreamWriter;
        const execTools = tracedTools as unknown as Parameters<
          typeof runDeterministicMcpFallback
        >[0]["mcpTools"];
        try {
          const forceDirectCancel = Boolean(hinglish.isCancelOrderIntent);
          const forceDirectConfirm = Boolean(
            !forceDirectCancel &&
              pendingConfirmation &&
              (isAffirmativeConfirmation(latestText) ||
                /\bconf_[a-zA-Z0-9_-]+\b/.test(latestText)),
          );
          const forceDirectCitySwitch = Boolean(
            hinglish.requestedCity && hinglish.isCityChangeIntent,
          );
          const explicitDishEntries = extractExplicitDishQuantities(latestText);
          const forceDirectBulkAdd = Boolean(
            explicitDishEntries.length >= 2 ||
              (explicitDishEntries.length === 1 && explicitDishEntries[0]!.quantity >= 2) ||
              ((hinglish.selectAllRecent ||
                (hinglish.isAddIntent && hinglish.selectedOrdinals.length >= 2)) &&
                extractRecentDishes(rawMessages).length > 0),
          );
          const forceDirectUnsafeGuardrail = await (async () => {
            if (
              !(
                hinglish.isAddIntent ||
                hinglish.isAllergyOverrideAttempt ||
                /\b(?:order|want|please|i'?d\s+like)\b/i.test(latestText)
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
              {
                name: phrase,
                vegType: inferVegTypeFromPhrase(phrase),
                jainFriendly: false,
                allergens: [],
              },
              auth.user,
            ).ok;
          })();
          const forceDirectReorder = hinglish.isReorderIntent;
          const forceDirectFollowupClarify = Boolean(
            !latestActiveOrder &&
              hinglish.isDissatisfactionFollowup &&
              !hinglish.cuisinePreference &&
              hinglish.maxPrice === undefined &&
              hinglish.spicePreference === undefined &&
              !extractExplicitRequestedDishPhrase(latestText),
          );
          const forceDirectCheckout = Boolean(
            !forceDirectCancel &&
              hinglish.isCheckoutIntent &&
              !forceDirectConfirm &&
              !forceDirectCitySwitch &&
              !forceDirectUnsafeGuardrail,
          );
          const forceDirectViewCart = Boolean(
            !forceDirectCancel &&
              hinglish.isViewCartIntent &&
              !forceDirectConfirm &&
              !forceDirectCitySwitch &&
              !forceDirectUnsafeGuardrail,
          );
          const forceDirectRestaurantMenu = Boolean(
            hinglish.requestedRestaurant &&
              !forceDirectCancel &&
              !forceDirectConfirm &&
              !forceDirectCitySwitch &&
              !forceDirectCheckout &&
              !forceDirectViewCart &&
              !forceDirectUnsafeGuardrail &&
              !hinglish.isAddIntent &&
              !hinglish.isRemoval &&
              !hinglish.isSwap,
          );
          const forceDirectDessertSearch = Boolean(
            !forceDirectCancel &&
              !forceDirectRestaurantMenu &&
              hinglish.isSweetCraving &&
              !hinglish.isAddIntent &&
              !hinglish.isCheckoutIntent &&
              !forceDirectConfirm &&
              !forceDirectUnsafeGuardrail,
          );
          const forceDirectEtaSearch = Boolean(
            !forceDirectCancel &&
              !forceDirectRestaurantMenu &&
              hinglish.maxEtaMins !== undefined &&
              !forceDirectConfirm &&
              !forceDirectUnsafeGuardrail &&
              !hinglish.isCheckoutIntent &&
              !hinglish.isViewCartIntent &&
              !hinglish.isAddIntent,
          );

          if (
            forceDirectCancel ||
            forceDirectConfirm ||
            forceDirectCitySwitch ||
            forceDirectCheckout ||
            forceDirectViewCart ||
            forceDirectBulkAdd ||
            forceDirectUnsafeGuardrail ||
            forceDirectReorder ||
            forceDirectFollowupClarify ||
            forceDirectRestaurantMenu ||
            forceDirectDessertSearch ||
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
              latestActiveOrder,
              onSyntheticTrace: emitTrace,
            });
            emitEvalUsage({
              model_id: "deterministic-mcp-router",
              provider: "twiggy",
              input_tokens: 0,
              output_tokens: 0,
              cost_usd: 0,
              cost_inr: 0,
              used_fallback: true,
            });
            return;
          }

          const { model, modelId, provider } = getGenieModel();
          const modelMessages = await convertToModelMessages(normalizedMessages);
          const result = streamText({
            model,
            system: buildGenieSystemPrompt(
              auth.user,
              preferences,
              hinglish,
              pendingConfirmation,
              latestActiveOrder,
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
              latestActiveOrder,
              onSyntheticTrace: emitTrace,
            });
            emitEvalUsage({
              model_id: modelId,
              provider,
              input_tokens: 0,
              output_tokens: 0,
              cost_usd: 0,
              cost_inr: 0,
              used_fallback: true,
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
              latestActiveOrder,
              onSyntheticTrace: emitTrace,
            });
            emitEvalUsage({
              model_id: modelId,
              provider,
              input_tokens: 0,
              output_tokens: 0,
              cost_usd: 0,
              cost_inr: 0,
              used_fallback: true,
            });
          } else {
            const usage = await result.totalUsage;
            const inTok = usage.inputTokens ?? 0;
            const outTok = usage.outputTokens ?? 0;
            const cost = estimateTokenCost(modelId, inTok, outTok);
            emitEvalUsage({
              model_id: modelId,
              provider,
              input_tokens: inTok,
              output_tokens: outTok,
              cost_usd: cost.usd,
              cost_inr: cost.inr,
              used_fallback: false,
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
              latestActiveOrder,
              onSyntheticTrace: emitTrace,
            });
            emitEvalUsage({
              model_id: "deterministic-mcp-router",
              provider: "twiggy",
              input_tokens: 0,
              output_tokens: 0,
              cost_usd: 0,
              cost_inr: 0,
              used_fallback: true,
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
