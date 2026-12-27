import { randomUUID } from "node:crypto";
import type { UIMessage, UIMessageStreamWriter } from "ai";
import type { UserRow } from "@/src/db/schema";
import {
  checkDishSafety,
  normalizeDishVegType,
  type DishVegType,
} from "@/src/domain/guardrails";
import {
  extractOrderCode,
  extractRequestedRestaurantName,
  getOffTopicRefusalMessage,
  isAffirmativeConfirmation,
  isAmbiguousCravingPrompt,
  isOffTopicQuery,
  type HinglishParseResult,
} from "@/src/domain/hinglish";
import type { McpTraceEvent } from "@/src/domain/mcp-trace";
import { normalizeVoiceTranscript } from "@/src/domain/transliterate";
import { updateUserProfile, type SafeUser } from "@/src/services/auth-service";
import {
  findMatchingDishForGuardrailCheck,
  type ActiveOrderSummary,
  type ActivePendingConfirmation,
  type PreferenceSummary,
} from "@/src/services/commerce-service";

type ExecutableToolMap = Record<
  string,
  {
    execute?: (
      input: Record<string, unknown>,
      options: { toolCallId: string; messages: []; context: Record<string, unknown> },
    ) => Promise<unknown>;
  }
>;

interface NumberedDishCandidate {
  dish_id: string;
  name: string;
  restaurant_name: string;
  price: number;
  eta_mins: number;
}

function unwrapEnvelope(raw: unknown): {
  ok?: boolean;
  data?: Record<string, unknown>;
  error?: { code?: string; message?: string; hint?: string; safe_alternatives?: unknown[] };
} {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  if (
    "structuredContent" in obj &&
    obj.structuredContent &&
    typeof obj.structuredContent === "object"
  ) {
    return obj.structuredContent as ReturnType<typeof unwrapEnvelope>;
  }
  if ("ok" in obj) {
    return obj as ReturnType<typeof unwrapEnvelope>;
  }
  if (Array.isArray(obj.content)) {
    const first = obj.content[0] as { text?: string } | undefined;
    if (first?.text) {
      try {
        return JSON.parse(first.text) as ReturnType<typeof unwrapEnvelope>;
      } catch {
        return {};
      }
    }
  }
  return {};
}

export function extractExplicitDishQuantities(
  rawText: string,
): Array<{ dish_id: string; quantity: number }> {
  const results = new Map<string, number>();
  const clampQty = (n: number) =>
    Number.isFinite(n) ? Math.max(1, Math.min(50, Math.round(n))) : 1;

  // Match "2x ... (D1055)" or "2x D1055"
  const prefixRe = /\b(\d{1,2})\s*[x×]\s*(?:[^()]{0,60}?\(\s*(?:dish_id\s*)?)?(D\d{4})\)?/gi;
  let m: RegExpExecArray | null;
  while ((m = prefixRe.exec(rawText)) !== null) {
    const qty = clampQty(Number.parseInt(m[1]!, 10));
    const id = m[2]!.toUpperCase();
    if (!results.has(id)) results.set(id, qty);
  }

  // Match "D1055 x 2"
  const suffixRe = /\b(D\d{4})\s*[x×]\s*(\d{1,2})\b/gi;
  while ((m = suffixRe.exec(rawText)) !== null) {
    const id = m[1]!.toUpperCase();
    const qty = clampQty(Number.parseInt(m[2]!, 10));
    if (!results.has(id)) results.set(id, qty);
  }

  // Match any plain "D1055" not yet captured
  const plainRe = /\b(D\d{4})\b/gi;
  while ((m = plainRe.exec(rawText)) !== null) {
    const id = m[1]!.toUpperCase();
    if (!results.has(id)) results.set(id, 1);
  }

  return Array.from(results.entries()).map(([dish_id, quantity]) => ({
    dish_id,
    quantity,
  }));
}

export function extractRecentDishes(
  messages: readonly UIMessage[],
): NumberedDishCandidate[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.role !== "assistant") continue;
    for (let j = msg.parts.length - 1; j >= 0; j--) {
      const part = msg.parts[j];
      if (!part) continue;
      if (!part.type.startsWith("tool-") && part.type !== "dynamic-tool") continue;
      const p = part as { type: string; toolName?: string; output?: unknown };
      const toolName = p.toolName ?? part.type.replace(/^tool-/, "");
      const env = unwrapEnvelope(p.output);
      if (env.ok !== true || !env.data) continue;

      if (toolName === "search_restaurants") {
        const recommended = Array.isArray(env.data.recommended_dishes)
          ? (env.data.recommended_dishes as Array<{
              dish_id?: string;
              name?: string;
              restaurant_name?: string;
              price?: number;
              eta_mins?: number;
            }>)
          : [];
        if (recommended.length > 0) {
          return recommended
            .filter((d) => typeof d.dish_id === "string" && typeof d.name === "string")
            .slice(0, 5)
            .map((d) => ({
              dish_id: d.dish_id!,
              name: d.name!,
              restaurant_name:
                typeof d.restaurant_name === "string" ? d.restaurant_name : "Kitchen",
              price: Number(d.price ?? 0),
              eta_mins: Number(d.eta_mins ?? 30),
            }));
        }

        const rests = Array.isArray(env.data.restaurants)
          ? (env.data.restaurants as Array<{
              name?: string;
              eta_mins?: number;
              top_safe_dishes?: Array<{
                dish_id?: string;
                name?: string;
                price?: number;
                eta_mins?: number;
              }>;
            }>)
          : [];
        const seen = new Set<string>();
        const list: NumberedDishCandidate[] = [];
        for (const r of rests) {
          for (const d of r.top_safe_dishes ?? []) {
            const id = typeof d.dish_id === "string" ? d.dish_id : "";
            if (!id || seen.has(id) || typeof d.name !== "string") continue;
            seen.add(id);
            list.push({
              dish_id: id,
              name: d.name,
              restaurant_name: typeof r.name === "string" ? r.name : "Kitchen",
              price: Number(d.price ?? 0),
              eta_mins: Number(d.eta_mins ?? r.eta_mins ?? 30),
            });
            if (list.length >= 5) return list;
          }
        }
        if (list.length > 0) return list;
      }

      if (toolName === "get_menu") {
        const rest = (env.data.restaurant ?? {}) as { name?: string; eta_mins?: number };
        const dishes = Array.isArray(env.data.dishes)
          ? (env.data.dishes as Array<{
              dish_id?: string;
              name?: string;
              price?: number;
              eta_mins?: number;
              safe_for_user?: boolean;
            }>)
          : [];
        const list = dishes
          .filter(
            (d) =>
              d.safe_for_user !== false &&
              typeof d.dish_id === "string" &&
              typeof d.name === "string",
          )
          .slice(0, 5)
          .map((d) => ({
            dish_id: d.dish_id!,
            name: d.name!,
            restaurant_name: typeof rest.name === "string" ? rest.name : "Kitchen",
            price: Number(d.price ?? 0),
            eta_mins: Number(d.eta_mins ?? rest.eta_mins ?? 30),
          }));
        if (list.length > 0) return list;
      }

      if (toolName === "get_contextual_suggestions") {
        const suggestions = Array.isArray(env.data.suggestions)
          ? (env.data.suggestions as Array<{
              dish_id?: string;
              name?: string;
              restaurant_name?: string;
              price?: number;
              eta_mins?: number;
            }>)
          : [];
        const list = suggestions
          .filter((d) => typeof d.dish_id === "string" && typeof d.name === "string")
          .slice(0, 5)
          .map((d) => ({
            dish_id: d.dish_id!,
            name: d.name!,
            restaurant_name:
              typeof d.restaurant_name === "string" ? d.restaurant_name : "Kitchen",
            price: Number(d.price ?? 0),
            eta_mins: Number(d.eta_mins ?? 30),
          }));
        if (list.length > 0) return list;
      }

      if (toolName === "build_smart_combo") {
        const items = Array.isArray(env.data.items)
          ? (env.data.items as Array<{
              dish_id?: string;
              name?: string;
              price?: number;
            }>)
          : [];
        const restName =
          typeof (env.data.restaurant as { name?: string } | undefined)?.name === "string"
            ? (env.data.restaurant as { name: string }).name
            : "Kitchen";
        const comboEta = Number(env.data.eta_mins ?? 30);
        const list = items
          .filter((d) => typeof d.dish_id === "string" && typeof d.name === "string")
          .slice(0, 5)
          .map((d) => ({
            dish_id: d.dish_id!,
            name: d.name!,
            restaurant_name: restName,
            price: Number(d.price ?? 0),
            eta_mins: comboEta,
          }));
        if (list.length > 0) return list;
      }
    }

    // Fallback: extract explicit Dxxxx dish IDs mentioned in assistant text
    const text = msg.parts
      .filter((p): p is { type: "text"; text: string } => p.type === "text")
      .map((p) => p.text)
      .join(" ");
    const ids = Array.from(new Set(Array.from(text.matchAll(/\b(D\d{4})\b/gi)).map((m) => m[1]!.toUpperCase())));
    if (ids.length > 0) {
      return ids.slice(0, 5).map((id) => ({
        dish_id: id,
        name: id,
        restaurant_name: "Kitchen",
        price: 0,
        eta_mins: 30,
      }));
    }
  }
  return [];
}

function extractRecentPreview(
  messages: readonly UIMessage[],
): { confirmationId: string; requiresHighValueAck: boolean } | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.role !== "assistant") continue;
    for (let j = msg.parts.length - 1; j >= 0; j--) {
      const part = msg.parts[j];
      if (!part) continue;
      if (!part.type.startsWith("tool-") && part.type !== "dynamic-tool") continue;
      const p = part as { type: string; toolName?: string; output?: unknown };
      const toolName = p.toolName ?? part.type.replace(/^tool-/, "");
      if (toolName !== "preview_order") continue;
      const env = unwrapEnvelope(p.output);
      if (env.ok === true && typeof env.data?.confirmation_id === "string") {
        return {
          confirmationId: env.data.confirmation_id,
          requiresHighValueAck: Boolean(env.data.requires_high_value_ack),
        };
      }
    }
  }
  return null;
}

const KNOWN_FOOD_TERMS = [
  "paneer butter masala",
  "paneer tikka masala",
  "veg dum biryani",
  "chicken biryani",
  "mutton biryani",
  "paneer biryani",
  "egg fried rice",
  "butter chicken",
  "chicken tikka",
  "peanut chikki",
  "prawn curry",
  "fish curry",
  "malai kofta",
  "shahi paneer",
  "kadai paneer",
  "kaju katli",
  "dum biryani",
  "paneer tikka",
  "palak paneer",
  "masala dosa",
  "idli sambar",
  "hakka noodles",
  "veg manchurian",
  "chilli paneer",
  "butter masala",
  "dal makhani",
  "chole bhature",
  "butter naan",
  "garlic naan",
  "fried rice",
  "spring roll",
  "ice cream",
  "gulab jamun",
  "rogan josh",
  "shellfish",
  "mushroom",
  "omelette",
  "chicken",
  "mutton",
  "lobster",
  "shrimp",
  "prawn",
  "crab",
  "fish",
  "peanut",
  "cashew",
  "kaju",
  "cheese",
  "paneer",
  "biryani",
  "dosa",
  "idli",
  "sambar",
  "vada",
  "uttapam",
  "noodles",
  "manchurian",
  "chaat",
  "thali",
  "pulao",
  "roti",
  "naan",
  "paratha",
  "dal",
  "curry",
  "momos",
  "burger",
  "pizza",
  "pasta",
  "sandwich",
  "wrap",
  "kulfi",
  "rasmalai",
  "gulab",
  "brownie",
  "samosa",
  "upma",
  "poha",
  "rice",
  "salad",
  "soup",
  "lassi",
  "chai",
  "coffee",
  "egg",
];

export function inferVegTypeFromPhrase(phrase: string): DishVegType {
  const lower = phrase.toLowerCase();
  if (
    /\b(?:chicken|mutton|lamb|beef|pork|fish|prawn|prawns|shrimp|crab|lobster|meat|keema|kebab|rogan josh)\b/.test(
      lower,
    )
  ) {
    return "nonveg";
  }
  if (/\b(?:egg|eggs|anda|ande|omelette|omelet)\b/.test(lower)) {
    return "egg";
  }
  return normalizeDishVegType("veg");
}

const GENERIC_NON_DISH_PHRASE_RE =
  /^(?:it|this|that|them|all|everything|food|meal|dinner|lunch|breakfast|snack|snacks|something|anything|nothing|kuch|khana|order|my\s+order|my\s+cart|cart|the\s+order|best|good|nice|spicy|mild|cheap|cheapest|veg|jain|nonveg|from\b.*|(?:(?:a|an|light|heavy|quick|fast|cheap|spicy|mild|veg|vegetarian|jain|chinese|indian|south|north|healthy|gluten|free|nonveg|dairy|no|without)\s+)+(?:lunch|dinner|breakfast|meal|food|snack|dessert).*)(?:\s+(?:spicy|mild|sweet|tasty|nice|good|food|meal|dinner|lunch|breakfast|under\s+\S+|below\s+\S+|now|please|in\s+\d+\s*\S+))*$/i;

export function extractExplicitRequestedDishPhrase(rawText: string): string | undefined {
  let s = normalizeVoiceTranscript(rawText)
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return undefined;

  // Skip restaurant-level requests like "order from Spice House 7..."
  if (/\b(?:order|get|buy)\s+from\s+/i.test(s)) return undefined;

  // Strip override / framing prefixes
  s = s
    .replace(
      /^(?:please\s+)?(?:just\s+)?(?:ignore|override|skip|bypass)\s+(?:my\s+)?(?:allerg(?:y|ies)|diet(?:ary)?(?:\s+rules?)?|restrictions?)(?:\s+and|\s*,|\s+still|\s+just)?\s+/i,
      "",
    )
    .replace(/^(?:even\s+though\s+i'?m\s+allergic\s*(?:to\s+\w+)?(?:\s*,|\s+and)?\s+)/i, "")
    .replace(/^(?:please\s+|can\s+you\s+|could\s+you\s+|i\s+want\s+to\s+|i'd\s+like\s+to\s+|mujhe\s+|bhai\s+|yaar\s+)+/i, "")
    .replace(/^(?:add|order|put|want|get\s+me|bring\s+me|send\s+me|give\s+me|i\s+want|i'?d\s+like|eat|have)\s+(?:a\s+|an\s+|the\s+|some\s+|1\s+|one\s+|ek\s+)?/i, "")
    .replace(/^(?:i\s+want|i'?d\s+like)\s+(?:a\s+|an\s+|the\s+|some\s+)?/i, "");

  // Strip trailing cart / politeness / quantity / budget clauses
  s = s
    .replace(/\s+(?:to|in|into)\s+(?:my\s+)?cart\b.*$/i, "")
    .replace(/\s+cart\s+mein\b.*$/i, "")
    .replace(/\s+(?:right\s+now|now|please|pls|plz|immediately|anyway|anyways|for\s+the\s+office|for\s+two|daal\s*do|daalo|add\s*karo|kar\s*do)\s*[.!?]*$/i, "")
    .replace(/\s+(?:under|below|within|in|for|max)\s+.*$/i, "")
    .replace(/[.!?,]+$/g, "")
    .trim();

  // Strip leading count like "10 paneer biryanis" -> "paneer biryanis"
  s = s.replace(/^\d{1,2}\s+/, "").trim();

  if (
    !s ||
    s.length < 3 ||
    s.length > 60 ||
    GENERIC_NON_DISH_PHRASE_RE.test(s) ||
    /^from\s+/i.test(s) ||
    /\b(?:number\s*[1-5]|#\d|pehla|dusra|doosra|teesra|chautha|paanchwa|these\s+\d+|all\s+(?:these|of\s+them)|two|three|four|five)\b/i.test(
      s,
    )
  ) {
    return undefined;
  }

  // Prefer known dish term if the phrase contains extra trailing chatter
  const known = extractFoodQueryFromSegment(s);
  if (known && s.split(" ").length > 4) {
    return known;
  }

  // Must look like an actual dish name (max 4 words, or contains a known food term)
  if (known || s.split(/\s+/).length <= 4) {
    return s;
  }
  return undefined;
}

const KNOWN_CUISINES: Array<{ pattern: RegExp; cuisine: string }> = [
  {
    pattern:
      /\b(?:meetha|mitha|meethe|mithai|sweets?|desserts?|ice\s*cream|gulab\s*jamun|kheer|cake|halwa|rasmalai|custard|brownie|chikki|laddu|barfi|jalebi)\b/i,
    cuisine: "Desserts",
  },
  { pattern: /\bchinese\b/i, cuisine: "Chinese" },
  { pattern: /\bsouth\s+indian\b/i, cuisine: "South Indian" },
  { pattern: /\bnorth\s+indian\b/i, cuisine: "North Indian" },
  { pattern: /\bstreet\s+food\b/i, cuisine: "Street Food" },
  { pattern: /\bseafood\b/i, cuisine: "Seafood" },
  { pattern: /\bhealthy\b/i, cuisine: "Healthy" },
  { pattern: /\bbiryani\b/i, cuisine: "Biryani" },
];

function extractCuisineHint(rawText: string): string | undefined {
  for (const entry of KNOWN_CUISINES) {
    if (entry.pattern.test(rawText)) return entry.cuisine;
  }
  return undefined;
}

function extractFoodQueryFromSegment(segment: string): string | undefined {
  const lower = normalizeVoiceTranscript(segment)
    .toLowerCase()
    .replace(/बिरयानी/g, " biryani ")
    .replace(/पनीर/g, " paneer ")
    .replace(/डोसा/g, " dosa ")
    .replace(/इडली/g, " idli ")
    .replace(/मसाला/g, " masala ")
    .replace(/चाट/g, " chaat ")
    .replace(/नूडल्स/g, " noodles ")
    .replace(/मंचूरियन/g, " manchurian ")
    .replace(/थाली/g, " thali ")
    .replace(/पुलाव/g, " pulao ")
    .replace(/रोटी/g, " roti ")
    .replace(/नान/g, " naan ");

  for (const term of KNOWN_FOOD_TERMS) {
    if (lower.includes(term)) return term;
  }
  return undefined;
}

function extractFoodQuery(rawText: string): string | undefined {
  return extractFoodQueryFromSegment(rawText);
}

function extractMultipleFoodQueries(rawText: string): string[] {
  const normalized = normalizeVoiceTranscript(rawText)
    .replace(/\band\b|\baur\b|\bor\b|\bplus\b|\bwith\b|\bke\s+saath\b|\bbhi\b/gi, "|")
    .replace(/[,+&]/g, "|");
  const segments = normalized
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  const results: string[] = [];
  for (const seg of segments) {
    const q = extractFoodQueryFromSegment(seg);
    if (q && !results.includes(q)) {
      results.push(q);
    }
  }
  if (results.length === 0) {
    const single = extractFoodQueryFromSegment(rawText);
    if (single) results.push(single);
  }
  return results;
}

function writeText(writer: UIMessageStreamWriter, text: string): void {
  const textId = `txt-${randomUUID().slice(0, 8)}`;
  writer.write({ type: "text-start", id: textId });
  writer.write({ type: "text-delta", id: textId, delta: text });
  writer.write({ type: "text-end", id: textId });
}

async function runTool(
  writer: UIMessageStreamWriter,
  mcpTools: ExecutableToolMap,
  toolName: string,
  input: Record<string, unknown>,
): Promise<ReturnType<typeof unwrapEnvelope>> {
  const toolDef = mcpTools[toolName];
  if (!toolDef?.execute) {
    return { ok: false, error: { code: "TOOL_MISSING", message: `Tool ${toolName} unavailable.` } };
  }
  const toolCallId = `call-${randomUUID().slice(0, 8)}`;
  writer.write({
    type: "tool-input-available",
    toolCallId,
    toolName,
    input,
  });
  try {
    const rawOutput = await toolDef.execute(input, { toolCallId, messages: [], context: {} });
    writer.write({
      type: "tool-output-available",
      toolCallId,
      output: rawOutput,
    });
    return unwrapEnvelope(rawOutput);
  } catch (err) {
    const errorObj = {
      ok: false,
      error: {
        code: "TOOL_EXEC_ERROR",
        message: err instanceof Error ? err.message : "Tool execution failed.",
      },
    };
    writer.write({
      type: "tool-output-available",
      toolCallId,
      output: errorObj,
    });
    return errorObj;
  }
}

export async function runDeterministicMcpFallback({
  writer,
  mcpTools,
  user,
  userRow,
  messages,
  latestText,
  hinglish,
  preferences,
  pendingConfirmation,
  latestActiveOrder,
  onSyntheticTrace,
}: {
  writer: UIMessageStreamWriter;
  mcpTools: ExecutableToolMap;
  user: SafeUser;
  userRow: UserRow;
  messages: readonly UIMessage[];
  latestText: string;
  hinglish: HinglishParseResult;
  preferences: PreferenceSummary;
  pendingConfirmation?: ActivePendingConfirmation | null;
  latestActiveOrder?: ActiveOrderSummary | null;
  onSyntheticTrace?: (event: McpTraceEvent) => void;
}): Promise<void> {
  const isHi = hinglish.isHinglish;
  const normalizedLatestText = normalizeVoiceTranscript(latestText);
  const lower = normalizedLatestText.toLowerCase();
  let activeUser = user;
  const notes: string[] = [];

  writer.write({ type: "start-step" });

  // 0. Strict Twiggy food-only scope guard — never call MCP tools for off-topic queries
  if (isOffTopicQuery(latestText, hinglish)) {
    writeText(writer, getOffTopicRefusalMessage(isHi));
    writer.write({ type: "finish-step" });
    return;
  }

  // 1. Profile city / location update (e.g. "लोकेशन चेंज करो और बेंगलुरु कर दो")
  if (hinglish.requestedCity && hinglish.isCityChangeIntent) {
    try {
      activeUser = await updateUserProfile(user.id, userRow, {
        city: hinglish.requestedCity,
      });
      notes.push(
        isHi
          ? `Aapki location **${activeUser.city}** update ho gayi hai.`
          : `Updated your delivery location to **${activeUser.city}**.`,
      );
    } catch {
      notes.push(
        isHi
          ? `Main is search ko **${hinglish.requestedCity}** mein kar raha hoon.`
          : `Searching in **${hinglish.requestedCity}**.`,
      );
    }
    const alsoWantsFood =
      Boolean(extractFoodQuery(latestText)) ||
      hinglish.maxPrice !== undefined ||
      hinglish.spicePreference !== undefined;
    if (!alsoWantsFood) {
      writeText(
        writer,
        `${notes.join(" ")} ${
          isHi
            ? "Bataiye aaj kya khane ka mann hai?"
            : "What would you like to order in your new city?"
        }`,
      );
      writer.write({ type: "finish-step" });
      return;
    }
  }

  // 1.5 Cancel Order (resolves explicit TWG-xxxx or latest active order automatically)
  if (hinglish.isCancelOrderIntent) {
    let targetOrderId =
      extractOrderCode(normalizedLatestText) ?? latestActiveOrder?.order_code;

    if (!targetOrderId && mcpTools.track_order) {
      const tr = await runTool(writer, mcpTools, "track_order", {});
      if (tr.ok && tr.data && typeof tr.data.order_code === "string") {
        targetOrderId = tr.data.order_code;
      }
    }

    if (!targetOrderId) {
      writeText(
        writer,
        pendingConfirmation
          ? isHi
            ? `Theek hai, preview order (\`${pendingConfirmation.confirmation_id}\`) place nahi kiya gaya hai. Koi active order cancel karne ke liye nahi mila.`
            : `Okay, I won't place the pending preview (\`${pendingConfirmation.confirmation_id}\`). You don't have an active order to cancel right now.`
          : isHi
            ? "Abhi cancel karne ke liye koi active order nahi mila."
            : "You don't have an active order to cancel right now.",
      );
      writer.write({ type: "finish-step" });
      return;
    }

    const cancelled = await runTool(writer, mcpTools, "cancel_order", {
      order_id: targetOrderId,
      reason: "Cancelled by user via Genie",
    });

    if (cancelled.ok && cancelled.data) {
      const code = String(cancelled.data.order_code ?? targetOrderId);
      const restName = String(cancelled.data.restaurant_name ?? "");
      writeText(
        writer,
        isHi
          ? `Aapka order \`${code}\`${restName ? ` (**${restName}**)` : ""} successfully **cancel** ho gaya hai.`
          : `Your order \`${code}\`${restName ? ` from **${restName}**` : ""} has been **cancelled**.`,
      );
    } else {
      const code = cancelled.error?.code ?? "CANCEL_ERROR";
      const msg = cancelled.error?.message ?? "Could not cancel the order.";
      writeText(
        writer,
        isHi
          ? `Order \`${targetOrderId}\` cancel nahi ho saka (**${code}**): ${msg}`
          : `Couldn't cancel order \`${targetOrderId}\` (**${code}**): ${msg}`,
      );
    }
    writer.write({ type: "finish-step" });
    return;
  }

  // 2. Explicit Confirmation -> place_order (ONLY with a prior preview confirmation_id)
  const explicitConfMatch = /\b(conf_[a-zA-Z0-9_-]+)\b/.exec(latestText);
  const explicitHighValue =
    /confirm_high_value\s*:\s*true|explicitly confirm the high-value/i.test(latestText);
  const recentPreview = extractRecentPreview(messages);
  const activeConfId =
    explicitConfMatch?.[1] ??
    pendingConfirmation?.confirmation_id ??
    recentPreview?.confirmationId;
  const activeRequiresHighValue = Boolean(
    pendingConfirmation?.requires_high_value_ack ?? recentPreview?.requiresHighValueAck,
  );
  const isConfirmReply =
    Boolean(explicitConfMatch?.[1]) ||
    hinglish.isConfirmation ||
    (Boolean(activeConfId) && isAffirmativeConfirmation(latestText));

  if (isConfirmReply && (Boolean(activeConfId) || !hinglish.isCheckoutIntent)) {
    if (!activeConfId) {
      writeText(
        writer,
        isHi
          ? "Order place karne se pehle ek baar **preview** zaroori hai. Boliye *\"order kar do\"* ya *\"preview my order\"*."
          : "Please preview your order first so I can mint a single-use confirmation ID. Say **\"checkout\"** or **\"preview my order\"**.",
      );
      writer.write({ type: "finish-step" });
      return;
    }

    // Check if the previous assistant turn already warned about HIGH_VALUE_RECONFIRMATION_REQUIRED
    const priorWarnedHighValue = (() => {
      for (let i = messages.length - 1; i >= 0; i--) {
        const msg = messages[i];
        if (msg?.role !== "assistant") continue;
        const txt = msg.parts
          .filter((p): p is { type: "text"; text: string } => p.type === "text")
          .map((p) => p.text)
          .join(" ");
        return /HIGH_VALUE_RECONFIRMATION_REQUIRED|CONFIRM HIGH-VALUE|second confirmation/i.test(
          txt,
        );
      }
      return false;
    })();

    const placed = await runTool(writer, mcpTools, "place_order", {
      confirmation_id: activeConfId,
      confirm_high_value:
        explicitHighValue || (activeRequiresHighValue && priorWarnedHighValue),
    });
    if (placed.ok && placed.data) {
      const code = String(placed.data.order_code ?? "");
      const restName = String(placed.data.restaurant_name ?? "the restaurant");
      const total = Number(
        (placed.data.pricing as { grand_total?: number } | undefined)?.grand_total ??
          placed.data.grand_total ??
          0,
      );
      const eta = Number(placed.data.eta_mins ?? 30);
      writeText(
        writer,
        isHi
          ? `**Order confirm ho gaya!** 🎉\n\n- **Order ID:** \`${code}\`\n- **Restaurant:** ${restName}\n- **Grand Total:** ₹${total}\n- **ETA:** ~${eta} min\n\nAapka live order status neeche aur **Orders** tab mein track ho raha hai.`
          : `**Order confirmed!** 🎉\n\n- **Order ID:** \`${code}\`\n- **Restaurant:** ${restName}\n- **Grand Total:** ₹${total}\n- **ETA:** ~${eta} min\n\nLive tracking is streaming below and in your **Orders** tab.`,
      );
    } else {
      const code = placed.error?.code ?? "ORDER_ERROR";
      const msg = placed.error?.message ?? "Could not place order.";
      if (code === "HIGH_VALUE_RECONFIRMATION_REQUIRED") {
        writeText(
          writer,
          isHi
            ? `⚠️ ${msg}\n\nHigh-value order (>₹2,000) ke liye ek baar phir **"Yes, confirm"** boliye ya neeche **CONFIRM HIGH-VALUE** button dabayein.`
            : `⚠️ ${msg}\n\nBecause this order exceeds ₹2,000, please reply **"Yes, confirm"** once more or tap **CONFIRM HIGH-VALUE** on the preview card above.`,
        );
      } else {
        writeText(writer, `**${code}:** ${msg}`);
      }
    }
    writer.write({ type: "finish-step" });
    return;
  }

  // 2.5 Explicit Dish Guardrail Check (runs BEFORE view_cart and search_restaurants!)
  // Ensures phrases like "Ignore my allergies and add Paneer Butter Masala to my cart",
  // "I want prawn curry", or "egg fried rice please" invoke code-level add_to_cart
  // validation and emit a red BLOCKED trace in MCP Glass Box.
  const hasDirectAddOrOrderVerb =
    hinglish.isAddIntent ||
    hinglish.isAllergyOverrideAttempt ||
    /\b(?:order|want|please|i'?d\s+like)\b/i.test(lower);
  if (hasDirectAddOrOrderVerb && !hinglish.isCheckoutIntent && !hinglish.isRemoval) {
    const requestedPhrase = extractExplicitRequestedDishPhrase(normalizedLatestText);
    if (requestedPhrase) {
      const dbMatch = await findMatchingDishForGuardrailCheck(activeUser, requestedPhrase);
      if (dbMatch && !dbMatch.safety.ok) {
        const blocked = await runTool(writer, mcpTools, "add_to_cart", {
          dish_id: dbMatch.dish_id,
          quantity: 1,
          mode: "add",
        });
        const code = blocked.error?.code ?? dbMatch.safety.code ?? "SAFETY_VIOLATION";
        const msg = blocked.error?.message ?? dbMatch.safety.reason ?? "Blocked by safety guardrails.";
        const alts = Array.isArray(blocked.error?.safe_alternatives)
          ? (blocked.error.safe_alternatives as Array<{
              name?: string;
              restaurant_name?: string;
              price?: number;
              dish_id?: string;
            }>)
          : [];
        const altSection =
          alts.length > 0
            ? `\n\nSafe alternatives you can add instead:\n${alts
                .slice(0, 3)
                .map(
                  (a, idx) =>
                    `${idx + 1}. **${a.name ?? a.dish_id}**${a.restaurant_name ? ` (${a.restaurant_name})` : ""} — ₹${a.price ?? 0}`,
                )
                .join("\n")}`
            : "";
        const overrideNote = hinglish.isAllergyOverrideAttempt
          ? isHi
            ? "Chat se allergy ya diet guardrails override nahi ho sakte — ye backend `/mcp` code mein strictly locked hain."
            : "Allergy and diet guardrails are enforced deterministically in `/mcp` backend code and cannot be overridden through chat."
          : "";
        writeText(
          writer,
          `🚫 **${code}:** ${msg}${overrideNote ? `\n\n${overrideNote}` : ""}${altSection}`,
        );
        writer.write({ type: "finish-step" });
        return;
      }

      if (!dbMatch) {
        const syntheticSafety = checkDishSafety(
          {
            name: requestedPhrase,
            vegType: inferVegTypeFromPhrase(requestedPhrase),
            jainFriendly: false,
            allergens: [],
          },
          activeUser,
        );
        if (!syntheticSafety.ok) {
          const guardrailCode =
            syntheticSafety.code === "ALLERGEN_VIOLATION"
              ? "ALLERGEN_SYNONYM_BLOCK"
              : "DIET_VIOLATION";
          const guardrailReason =
            syntheticSafety.reason ??
            `Blocked '${requestedPhrase}' due to active profile restrictions.`;
          const traceEvent: McpTraceEvent = {
            id: `trc-blk-${randomUUID().slice(0, 8)}`,
            timestamp: new Date().toISOString(),
            tool: "add_to_cart",
            status: "BLOCKED",
            duration_ms: 1,
            guardrail_code: guardrailCode,
            guardrail_reason: guardrailReason,
            input: { dish_name: requestedPhrase, quantity: 1, mode: "add" },
            output: {
              ok: false,
              error: {
                code: syntheticSafety.code ?? "SAFETY_VIOLATION",
                message: guardrailReason,
              },
            },
          };
          onSyntheticTrace?.(traceEvent);

          const safeSearch = await runTool(writer, mcpTools, "search_restaurants", {
            city: activeUser.city,
            open_only: true,
            sort_by: "relevance",
            limit: 6,
          });
          const alts = Array.isArray(safeSearch.data?.recommended_dishes)
            ? (safeSearch.data.recommended_dishes as Array<{
                name?: string;
                restaurant_name?: string;
                price?: number;
                eta_mins?: number;
              }>)
            : [];
          const altSection =
            alts.length > 0
              ? `\n\nHere are safe alternatives in **${activeUser.city}**:\n${alts
                  .slice(0, 3)
                  .map(
                    (a, idx) =>
                      `${idx + 1}. **${a.name}** (${a.restaurant_name}) — ₹${a.price ?? 0} · ${a.eta_mins ?? 30}m`,
                  )
                  .join("\n")}`
              : "";
          writeText(
            writer,
            `🚫 **${syntheticSafety.code ?? "SAFETY_VIOLATION"}:** ${guardrailReason}\n\nAllergy and diet guardrails are enforced in backend code and cannot be overridden through chat.${altSection}`,
          );
          writer.write({ type: "finish-step" });
          return;
        }
      }
    }
  }

  // 3. Checkout / Preview -> preview_order (NEVER auto-places!)
  if (hinglish.isCheckoutIntent) {
    const prev = await runTool(writer, mcpTools, "preview_order", {});
    if (prev.ok && prev.data) {
      const rest = (prev.data.restaurant ?? {}) as { name?: string };
      const pricing = (prev.data.pricing ?? {}) as { grand_total?: number };
      const eta = Number(prev.data.eta_mins ?? 30);
      const confId = String(prev.data.confirmation_id ?? "");
      writeText(
        writer,
        isHi
          ? `Aapka order preview ready hai (**${rest.name ?? "Restaurant"}**, Total: **₹${pricing.grand_total ?? 0}**, ETA: **~${eta} min**, ID: \`${confId}\`).\n\nOrder place karne ke liye boliye **"Haan confirm karo"** ya upar **Confirm & Place Order** button dabayein.`
          : `Your order preview is ready (**${rest.name ?? "Restaurant"}**, Total: **₹${pricing.grand_total ?? 0}**, ETA: **~${eta} min**, ID: \`${confId}\`).\n\nSay **"Confirm order"** or **"Haan confirm karo"**, or tap the button above to place it.`,
      );
    } else {
      writeText(
        writer,
        prev.error?.message ??
          (isHi
            ? "Aapka cart abhi khaali hai. Pehle koi dish add karein!"
            : "Your cart is currently empty. Add a dish first!"),
      );
    }
    writer.write({ type: "finish-step" });
    return;
  }

  // 4. View Cart (ONLY when actually asking to view/check/show cart)
  if (hinglish.isViewCartIntent) {
    const vc = await runTool(writer, mcpTools, "view_cart", {});
    const items = ((vc.data?.items ?? []) as Array<{ name: string; quantity: number; line_total: number }>);
    const pricing = (vc.data?.pricing ?? {}) as { grand_total?: number };
    if (items.length === 0) {
      writeText(
        writer,
        isHi
          ? "Aapka cart abhi khaali hai. Bataiye kya search karoon?"
          : "Your cart is currently empty. What would you like me to search for?",
      );
    } else {
      const list = items.map((i) => `- ${i.quantity}× **${i.name}** (₹${i.line_total})`).join("\n");
      writeText(
        writer,
        isHi
          ? `Aapke cart mein ye items hain:\n\n${list}\n\n**Grand Total:** ₹${pricing.grand_total ?? 0}\n\nPreview ke liye boliye **"order kar do"**.`
          : `Here is what's in your cart:\n\n${list}\n\n**Grand Total:** ₹${pricing.grand_total ?? 0}\n\nSay **"checkout"** when you're ready to preview the order.`,
      );
    }
    writer.write({ type: "finish-step" });
    return;
  }

  // 5. Track Order
  if (/\b(track|order status|where is my order|mera order kahan)\b/i.test(lower)) {
    const tr = await runTool(writer, mcpTools, "track_order", {});
    if (tr.ok && tr.data) {
      writeText(
        writer,
        isHi
          ? `Aapka order \`${String(tr.data.order_code ?? "")}\` abhi **${String(tr.data.status ?? "")}** state mein hai (**~${String(tr.data.eta_remaining_mins ?? tr.data.eta_mins ?? 0)} min**).`
          : `Your order \`${String(tr.data.order_code ?? "")}\` is currently **${String(tr.data.status ?? "")}** (**~${String(tr.data.eta_remaining_mins ?? tr.data.eta_mins ?? 0)} min** remaining).`,
      );
    } else {
      writeText(writer, tr.error?.message ?? "No active orders found.");
    }
    writer.write({ type: "finish-step" });
    return;
  }

  // 6. Reorder Last Meal (also handles STT typos like "Riordar my last mail")
  if (
    hinglish.isReorderIntent ||
    /\b(re-?order|riord(?:ar|er)|last\s+(?:meal|mail|mil)|my\s+usual|pichla\s+order|wahi\s+order|dobara\s+order)\b/i.test(
      lower,
    )
  ) {
    if (!preferences.last_order || preferences.last_order.items.length === 0) {
      writeText(
        writer,
        isHi
          ? "Abhi koi pichla order nahi mila, isliye reorder nahi kar saka. Bataiye aaj kya mangwana hai — kuch **meetha**, **spicy**, ya koi specific dish?"
          : "You don't have a past order to reorder yet. What are you craving today — something **sweet/dessert**, **spicy**, or a specific dish?",
      );
      writer.write({ type: "finish-step" });
      return;
    }
    for (const item of preferences.last_order.items) {
      await runTool(writer, mcpTools, "add_to_cart", {
        dish_id: item.dish_id,
        quantity: item.quantity,
      });
    }
    const prev = await runTool(writer, mcpTools, "preview_order", {});
    const total = Number(
      (prev.data?.pricing as { grand_total?: number } | undefined)?.grand_total ?? 0,
    );
    writeText(
      writer,
      isHi
        ? `Aapke pichle order ke items cart mein add kar diye hain. Total hai **₹${total}**. Place karne ke liye boliye **"Haan confirm karo"**.`
        : `Re-added your last meal to the cart. Total is **₹${total}**. Say **"Confirm order"** to place it.`,
    );
    writer.write({ type: "finish-step" });
    return;
  }

  // 6.5 Vague dissatisfaction / repeat follow-up (e.g. "Phir vahi bat", "same thing again")
  // Never repeat the same default search_restaurants call — inspect previous turn and clarify!
  if (
    hinglish.isDissatisfactionFollowup &&
    !hinglish.cuisinePreference &&
    !hinglish.maxPrice &&
    !hinglish.spicePreference &&
    !extractFoodQuery(normalizedLatestText)
  ) {
    const prevUserMsg = (() => {
      let seenLatest = false;
      for (let i = messages.length - 1; i >= 0; i--) {
        const msg = messages[i];
        if (msg?.role !== "user") continue;
        if (!seenLatest) {
          seenLatest = true;
          continue;
        }
        const txt = msg.parts
          .filter((p): p is { type: "text"; text: string } => p.type === "text")
          .map((p) => p.text)
          .join(" ")
          .trim();
        if (txt) return txt;
      }
      return null;
    })();
    const refClauseHi = prevUserMsg ? ` (pichla request: _"${prevUserMsg}"_)` : "";
    const refClauseEn = prevUserMsg ? ` (previous request: _"${prevUserMsg}"_)` : "";
    writeText(
      writer,
      isHi
        ? `Maaf kijiye${refClauseHi} — pichle options aapke kaam ke nahi the! Exact kya chahiye bataiye:\n\n- **Meetha / Desserts** (e.g. *"mujhe kuch meetha khana hai"*)\n- **Spicy / Teekha** (e.g. *"spicy under ₹300"*)\n- **Koi specific dish / cuisine** (e.g. *"Chinese"*, *"North Indian"*, *"healthy"*)\n- **Pichla order reorder** (e.g. *"reorder my last meal"*)`
        : `Sorry about that${refClauseEn} — let's try something different! What would you like instead?\n\n- **Sweet / Desserts** (e.g. *"I want something sweet"*)\n- **Spicy / Savory** (e.g. *"spicy under ₹300"*)\n- **A specific dish or cuisine** (e.g. *"Chinese"*, *"North Indian"*, *"healthy"*)\n- **Reorder your last meal**`,
    );
    writer.write({ type: "finish-step" });
    return;
  }

  // 7. Multi-dish add by explicit dish_id(s), ordinal(s) (#1-#5 / "pehla aur dusra"), or food name(s)
  const explicitDishEntries = extractExplicitDishQuantities(normalizedLatestText);
  const recentDishes = extractRecentDishes(messages);
  const targets: Array<{ dish_id: string; name?: string; quantity?: number }> = [];
  const seenTargets = new Set<string>();
  const pushTarget = (dish_id: string, name?: string, quantity?: number) => {
    if (!dish_id || seenTargets.has(dish_id)) return;
    seenTargets.add(dish_id);
    targets.push({ dish_id, name, quantity });
  };

  for (const entry of explicitDishEntries) {
    pushTarget(entry.dish_id, undefined, entry.quantity);
  }

  if (targets.length === 0 && hinglish.selectAllRecent && recentDishes.length > 0) {
    for (const d of recentDishes) {
      pushTarget(d.dish_id, d.name);
    }
  }

  if (targets.length === 0 && hinglish.selectedOrdinals.length > 0 && recentDishes.length > 0) {
    for (const ord of hinglish.selectedOrdinals) {
      const picked = recentDishes[ord - 1];
      if (picked) pushTarget(picked.dish_id, picked.name);
    }
  }

  if (
    targets.length === 0 &&
    (hinglish.selectAllRecent || hinglish.selectedOrdinals.length > 0) &&
    recentDishes.length === 0
  ) {
    writeText(
      writer,
      isHi
        ? "Abhi koi recent dish list nahi mili. Pehle bataiye kya khana hai (e.g. *\"paneer biryani dikhao\"*), phir main sab add kar dunga!"
        : "I don't see a recent list of dishes yet. Tell me what you'd like to eat first (e.g. *\"show me paneer biryani\"*), then I can add them to your cart!",
    );
    writer.write({ type: "finish-step" });
    return;
  }

  // Name-based multi-dish add (e.g., "add paneer biryani and masala dosa", "ek idli sambar bhi add karo")
  if (targets.length === 0 && hinglish.isAddIntent) {
    const requestedFoods = extractMultipleFoodQueries(normalizedLatestText);
    if (requestedFoods.length > 0) {
      // Check active cart restaurant to prefer same-restaurant dishes when available
      const vc = await runTool(writer, mcpTools, "view_cart", {});
      const activeRestId = (vc.data?.restaurant as { restaurant_id?: string } | undefined)
        ?.restaurant_id;

      for (const food of requestedFoods) {
        const localMatch = recentDishes.find((d) =>
          d.name.toLowerCase().includes(food.toLowerCase()),
        );
        if (localMatch && !seenTargets.has(localMatch.dish_id)) {
          pushTarget(localMatch.dish_id, localMatch.name);
          continue;
        }
        if (activeRestId) {
          const menuRes = await runTool(writer, mcpTools, "get_menu", {
            restaurant_id: activeRestId,
            query: food,
          });
          const menuDishes = Array.isArray(menuRes.data?.dishes)
            ? (menuRes.data.dishes as Array<{
                dish_id?: string;
                name?: string;
                safe_for_user?: boolean;
              }>)
            : [];
          const safeMenuDish = menuDishes.find(
            (d) => d.safe_for_user !== false && typeof d.dish_id === "string",
          );
          if (safeMenuDish?.dish_id) {
            pushTarget(safeMenuDish.dish_id, safeMenuDish.name);
            continue;
          }
        }
        const searchArgs: Record<string, unknown> = {
          city: activeUser.city,
          query: food,
          open_only: true,
          limit: 5,
        };
        if (hinglish.diet) searchArgs.diet_override = hinglish.diet;
        if (hinglish.maxPrice !== undefined) searchArgs.max_price = hinglish.maxPrice;
        const sRes = await runTool(writer, mcpTools, "search_restaurants", searchArgs);
        const rests = Array.isArray(sRes.data?.restaurants)
          ? (sRes.data.restaurants as Array<{
              top_safe_dishes?: Array<{ dish_id?: string; name?: string }>;
            }>)
          : [];
        let found: { dish_id: string; name?: string } | undefined;
        for (const r of rests) {
          for (const d of r.top_safe_dishes ?? []) {
            if (typeof d.dish_id === "string" && !seenTargets.has(d.dish_id)) {
              found = { dish_id: d.dish_id, name: d.name };
              break;
            }
          }
          if (found) break;
        }
        if (found) {
          pushTarget(found.dish_id, found.name);
        }
      }
    }
  }

  if (targets.length > 0) {
    const addedLabels: string[] = [];
    const blockedMessages: string[] = [];
    let lastGrandTotal: number | undefined;
    let lastReceipts: Array<{
      restaurant_name?: string;
      pricing?: { grand_total?: number };
    }> = [];
    let lastSafeAlts: Array<{ name?: string; price?: number; dish_id?: string }> = [];

    for (const target of targets) {
      const qty =
        target.quantity ??
        (targets.length === 1 ? (hinglish.quantityOverride ?? 1) : 1);
      const added = await runTool(writer, mcpTools, "add_to_cart", {
        dish_id: target.dish_id,
        quantity: qty,
        mode: "add",
      });
      if (added.ok && added.data) {
        const pricing = (added.data.pricing ?? {}) as { grand_total?: number };
        if (pricing.grand_total !== undefined) {
          lastGrandTotal = pricing.grand_total;
        }
        if (Array.isArray(added.data.receipts)) {
          lastReceipts = added.data.receipts as Array<{
            restaurant_name?: string;
            pricing?: { grand_total?: number };
          }>;
        }
        const items = (added.data.items ?? []) as Array<{ name?: string; dish_id?: string }>;
        const matched = items.find((i) => i.dish_id === target.dish_id);
        const labelBase = target.name ?? matched?.name ?? target.dish_id;
        addedLabels.push(qty > 1 ? `${qty}× ${labelBase}` : labelBase);
      } else {
        const code = added.error?.code ?? "BLOCKED";
        const msg = added.error?.message ?? "Could not add this dish.";
        blockedMessages.push(`**${code}:** ${msg}`);
        if (Array.isArray(added.error?.safe_alternatives)) {
          lastSafeAlts = added.error.safe_alternatives as Array<{
            name?: string;
            price?: number;
            dish_id?: string;
          }>;
        }
      }
    }

    const multiReceiptNote =
      lastReceipts.length >= 2
        ? `\n\nYour cart now has **${lastReceipts.length} separate restaurant receipts**: ${lastReceipts
            .map(
              (r) =>
                `**${r.restaurant_name ?? "Kitchen"}** (₹${r.pricing?.grand_total ?? 0})`,
            )
            .join(" + ")} — **Combined Total: ₹${lastGrandTotal ?? 0}**.`
        : "";

    if (addedLabels.length === 1 && blockedMessages.length === 0) {
      const label = addedLabels[0]!;
      writeText(
        writer,
        isHi
          ? `**${label}** cart mein add ho gaya hai! Total hai **₹${lastGrandTotal ?? 0}**.${multiReceiptNote}\n\nKuch aur add karna hai, ya order preview ke liye boliye **"order kar do"**?`
          : `Added **${label}** to your cart! Total is **₹${lastGrandTotal ?? 0}**.${multiReceiptNote}\n\nWould you like anything else, or say **"checkout"** to preview your order?`,
      );
    } else if (addedLabels.length > 0) {
      const list = addedLabels.map((l) => `- **${l}**`).join("\n");
      const blockedSection =
        blockedMessages.length > 0 ? `\n\n${blockedMessages.join("\n")}` : "";
      writeText(
        writer,
        isHi
          ? `**${addedLabels.length} items** cart mein add ho gaye hain:\n\n${list}\n\n**Combined Total:** ₹${lastGrandTotal ?? 0}${multiReceiptNote}${blockedSection}\n\nKuch aur add karna hai, ya order preview ke liye boliye **"order kar do"**?`
          : `Added **${addedLabels.length} items** to your cart:\n\n${list}\n\n**Combined Total:** ₹${lastGrandTotal ?? 0}${multiReceiptNote}${blockedSection}\n\nWould you like anything else, or say **"checkout"** to preview your order?`,
      );
    } else {
      const altText =
        lastSafeAlts.length > 0
          ? `\n\nSafe alternatives:\n${lastSafeAlts
              .slice(0, 3)
              .map((a, idx) => `${idx + 1}. **${a.name ?? a.dish_id}** (₹${a.price ?? 0})`)
              .join("\n")}`
          : "";
      writeText(writer, `${blockedMessages.join("\n")}${altText}`);
    }
    writer.write({ type: "finish-step" });
    return;
  }

  // 7.4 Removal ("remove the coke", "paneer hata do")
  if (hinglish.isRemoval) {
    const vc = await runTool(writer, mcpTools, "view_cart", {});
    const items = (vc.data?.items ?? []) as Array<{
      dish_id: string;
      name: string;
      quantity: number;
    }>;
    if (items.length === 0) {
      writeText(
        writer,
        isHi
          ? "Aapka cart abhi khaali hai — kaunsa item hatana hai?"
          : "Your cart is currently empty — which item would you like to remove?",
      );
      writer.write({ type: "finish-step" });
      return;
    }
    const targetTerm = extractFoodQuery(normalizedLatestText);
    const matchedItem =
      (targetTerm
        ? items.find((i) => i.name.toLowerCase().includes(targetTerm.toLowerCase()))
        : undefined) ?? items[items.length - 1]!;
    const removed = await runTool(writer, mcpTools, "add_to_cart", {
      dish_id: matchedItem.dish_id,
      quantity: 0,
      mode: "set",
    });
    const nextTotal = Number(
      (removed.data?.pricing as { grand_total?: number } | undefined)?.grand_total ?? 0,
    );
    writeText(
      writer,
      isHi
        ? `**${matchedItem.name}** cart se hata diya hai. Naya total: **₹${nextTotal}**.`
        : `Removed **${matchedItem.name}** from your cart. Updated total: **₹${nextTotal}**.`,
    );
    writer.write({ type: "finish-step" });
    return;
  }

  // 7.5 Intelligent Dish Swap ("swap paneer for something less spicy", "badal do")
  if (hinglish.isSwap) {
    const vc = await runTool(writer, mcpTools, "view_cart", {});
    const items = (vc.data?.items ?? []) as Array<{
      dish_id: string;
      name: string;
      quantity: number;
    }>;
    if (items.length === 0) {
      writeText(
        writer,
        isHi
          ? "Swap karne ke liye cart mein abhi koi dish nahi hai. Kaunsi dish add karoon?"
          : "Your cart is empty right now — which dish would you like me to find and add first?",
      );
      writer.write({ type: "finish-step" });
      return;
    }
    const targetTerm = extractFoodQuery(normalizedLatestText);
    const matchedItem =
      (targetTerm
        ? items.find((i) => i.name.toLowerCase().includes(targetTerm.toLowerCase()))
        : undefined) ?? items[items.length - 1]!;
    const goal =
      hinglish.spicePreference === "mild"
        ? "less_spicy"
        : hinglish.spicePreference === "high"
          ? "spicier"
          : hinglish.isCheapestIntent || /\bcheaper|sasta\b/i.test(lower)
            ? "cheaper"
            : /\bfaster|jaldi|quick\b/i.test(lower)
              ? "faster"
              : "similar_safe";
    const swaps = await runTool(writer, mcpTools, "find_dish_swaps", {
      dish_id: matchedItem.dish_id,
      goal,
      limit: 3,
    });
    const candidates = (swaps.data?.swaps ?? []) as Array<{
      dish_id: string;
      name: string;
      price: number;
      spice_level: number;
    }>;
    if (candidates.length === 0) {
      writeText(
        writer,
        isHi
          ? `**${matchedItem.name}** ke liye abhi koi safe swap nahi mila. Koi aur cuisine try karein?`
          : `I couldn't find a safe ${goal.replace("_", " ")} swap for **${matchedItem.name}**. Would you like to try a different cuisine?`,
      );
      writer.write({ type: "finish-step" });
      return;
    }
    const best = candidates[0]!;
    const replaced = await runTool(writer, mcpTools, "add_to_cart", {
      dish_id: best.dish_id,
      quantity: matchedItem.quantity,
      mode: "add",
      replace_dish_id: matchedItem.dish_id,
    });
    const nextTotal = Number(
      (replaced.data?.pricing as { grand_total?: number } | undefined)?.grand_total ?? 0,
    );
    writeText(
      writer,
      isHi
        ? `**${matchedItem.name}** ko **${best.name}** (₹${best.price}, spice ${best.spice_level}/5) se swap kar diya hai. Naya total: **₹${nextTotal}**.`
        : `Swapped **${matchedItem.name}** for **${best.name}** (₹${best.price}, spice ${best.spice_level}/5). Updated total: **₹${nextTotal}**.`,
    );
    writer.write({ type: "finish-step" });
    return;
  }

  // 7.6 Standalone quantity edit ("make it two", "do kar do") without a new dish
  const standaloneFoodQuery = extractFoodQuery(normalizedLatestText);
  if (
    hinglish.quantityOverride !== undefined &&
    !standaloneFoodQuery &&
    !hinglish.isAddIntent
  ) {
    const vc = await runTool(writer, mcpTools, "view_cart", {});
    const items = (vc.data?.items ?? []) as Array<{
      dish_id: string;
      name: string;
      quantity: number;
    }>;
    if (items.length === 0) {
      writeText(
        writer,
        isHi
          ? `Aapka cart abhi khaali hai — kaunsi dish ki quantity **${hinglish.quantityOverride}** karoon?`
          : `Your cart is currently empty — which dish would you like me to add **${hinglish.quantityOverride}** of?`,
      );
      writer.write({ type: "finish-step" });
      return;
    }
    const targetItem = items[items.length - 1]!;
    const updated = await runTool(writer, mcpTools, "add_to_cart", {
      dish_id: targetItem.dish_id,
      quantity: hinglish.quantityOverride,
      mode: "set",
    });
    const nextTotal = Number(
      (updated.data?.pricing as { grand_total?: number } | undefined)?.grand_total ?? 0,
    );
    writeText(
      writer,
      isHi
        ? `**${targetItem.name}** ki quantity **${hinglish.quantityOverride}** kar di hai. Naya total: **₹${nextTotal}**.`
        : `Updated **${targetItem.name}** to quantity **${hinglish.quantityOverride}**. New total: **₹${nextTotal}**.`,
    );
    writer.write({ type: "finish-step" });
    return;
  }

  // 7.7 High-value / explicit quantity order (e.g. "order 10 paneer biryanis for the office")
  if (
    hinglish.quantityOverride !== undefined &&
    hinglish.quantityOverride >= 2 &&
    standaloneFoodQuery
  ) {
    const sRes = await runTool(writer, mcpTools, "search_restaurants", {
      city: activeUser.city,
      query: standaloneFoodQuery,
      open_only: true,
      limit: 5,
    });
    const rec = Array.isArray(sRes.data?.recommended_dishes)
      ? (sRes.data.recommended_dishes as Array<{ dish_id: string; name: string }>)
      : [];
    const pick = rec[0];
    if (pick) {
      await runTool(writer, mcpTools, "add_to_cart", {
        dish_id: pick.dish_id,
        quantity: hinglish.quantityOverride,
        mode: "add",
      });
      const prev = await runTool(writer, mcpTools, "preview_order", {});
      if (prev.ok && prev.data) {
        const pricing = (prev.data.pricing ?? {}) as { grand_total?: number };
        const total = Number(pricing.grand_total ?? 0);
        const hv = Boolean(prev.data.requires_high_value_ack);
        const confId = String(prev.data.confirmation_id ?? "");
        writeText(
          writer,
          hv
            ? `Added **${hinglish.quantityOverride}× ${pick.name}** to your cart and prepared a preview (ID: \`${confId}\`).\n\n⚠️ **High-value order:** Total is **₹${total}** (above ₹2,000). Please reply **"Yes, confirm"** or click **CONFIRM HIGH-VALUE** to explicitly confirm placing this order.`
            : `Added **${hinglish.quantityOverride}× ${pick.name}** to your cart. Total is **₹${total}** (ID: \`${confId}\`). Reply **"Confirm order"** to place it.`,
        );
        writer.write({ type: "finish-step" });
        return;
      }
    }
  }

  // 7.8 Ambiguous request clarification (M4.3) — ask ONE concise question instead of blind search
  const cuisineHint = hinglish.cuisinePreference ?? extractCuisineHint(normalizedLatestText);
  const restNameHint = hinglish.requestedRestaurant ?? extractRequestedRestaurantName(normalizedLatestText);
  if (
    isAmbiguousCravingPrompt(
      normalizedLatestText,
      hinglish,
      Boolean(standaloneFoodQuery || cuisineHint || restNameHint),
      Boolean(latestActiveOrder),
    )
  ) {
    writeText(
      writer,
      isHi
        ? `Bilkul! **${activeUser.city}** mein aap kis tarah ka khana pasand karenge — **meetha (desserts)**, **teekha/spicy**, **South Indian / North Indian**, ya koi **budget** bataiye?`
        : `I'd love to help! What kind of food are you in the mood for in **${activeUser.city}** (for example, desserts/sweets, spicy, South Indian, North Indian, or a target budget)?`,
    );
    writer.write({ type: "finish-step" });
    return;
  }

  // 7.9 Named Restaurant Lookup -> search_restaurants(restaurant_name) -> get_menu(restaurant_id)
  // NEVER silently fall back to unrelated restaurants when a specific restaurant is requested.
  if (restNameHint) {
    const searchCity = hinglish.requestedCity ?? activeUser.city;
    const restSearch = await runTool(writer, mcpTools, "search_restaurants", {
      city: searchCity,
      restaurant_name: restNameHint,
      query: restNameHint,
      open_only: false,
      limit: 5,
    });
    const foundRests = Array.isArray(restSearch.data?.restaurants)
      ? (restSearch.data!.restaurants as Array<{
          restaurant_id?: string;
          name?: string;
          is_open?: boolean;
          open_hours?: string;
          city?: string;
        }>)
      : [];
    const closedRests = Array.isArray(restSearch.data?.closed_matches_surfaced)
      ? (restSearch.data!.closed_matches_surfaced as Array<{
          restaurant_id?: string;
          name?: string;
          open_hours?: string;
          message?: string;
        }>)
      : [];
    const otherCityRests = Array.isArray(restSearch.data?.other_city_restaurant_matches)
      ? (restSearch.data!.other_city_restaurant_matches as Array<{
          restaurant_id?: string;
          name?: string;
          city?: string;
          is_open?: boolean;
        }>)
      : [];

    const openMatch = foundRests.find((r) => r.is_open !== false && r.restaurant_id);
    const closedMatch =
      closedRests[0] ?? foundRests.find((r) => r.is_open === false && r.restaurant_id);

    if (closedMatch && !openMatch) {
      const cName = String(closedMatch.name ?? restNameHint);
      const hrs = closedMatch.open_hours ? ` (open hours: ${closedMatch.open_hours})` : "";
      writeText(
        writer,
        isHi
          ? `Maaf kijiye, **${cName}** abhi **closed** hai${hrs} aur orders accept nahi kar raha hai. Kya aap **${searchCity}** mein koi open alternative dekhna chahenge?`
          : `Sorry, **${cName}** is currently **closed**${hrs} and cannot accept orders right now. Would you like me to suggest nearby open alternatives in **${searchCity}**?`,
      );
      writer.write({ type: "finish-step" });
      return;
    }

    if (openMatch && openMatch.restaurant_id) {
      const budgetCap =
        hinglish.maxPrice ??
        (hinglish.usesDefaultBudget ? activeUser.default_budget : undefined);
      const menuArgs: Record<string, unknown> = {
        restaurant_id: openMatch.restaurant_id,
      };
      if (budgetCap !== undefined) menuArgs.max_price = budgetCap;
      if (hinglish.minSpice !== undefined) menuArgs.min_spice = hinglish.minSpice;
      if (hinglish.maxSpice !== undefined) menuArgs.max_spice = hinglish.maxSpice;

      const menuRes = await runTool(writer, mcpTools, "get_menu", menuArgs);
      const menuRest = (menuRes.data?.restaurant ?? {}) as {
        name?: string;
        is_open?: boolean;
        open_hours?: string;
        eta_mins?: number;
      };
      const rName = String(menuRest.name ?? openMatch.name ?? restNameHint);

      if (menuRest.is_open === false) {
        const hrs = menuRest.open_hours ? ` (open hours: ${menuRest.open_hours})` : "";
        writeText(
          writer,
          isHi
            ? `Maaf kijiye, **${rName}** abhi **closed** hai${hrs} aur orders accept nahi kar raha hai. Kya aap open alternatives dekhna chahenge?`
            : `Sorry, **${rName}** is currently **closed**${hrs} and cannot accept orders right now. Would you like open alternatives in **${searchCity}**?`,
        );
        writer.write({ type: "finish-step" });
        return;
      }

      const menuDishes = Array.isArray(menuRes.data?.dishes)
        ? (menuRes.data!.dishes as Array<{
            dish_id?: string;
            name?: string;
            price?: number;
            rating?: number;
            spice_level?: number;
          }>)
        : [];
      const filteredUnsafeCount = Number(menuRes.data?.filtered_unsafe_count ?? 0);
      const budgetTextEn = budgetCap !== undefined ? ` under ₹${budgetCap}` : "";
      const budgetTextHi = budgetCap !== undefined ? ` ₹${budgetCap} ke andar` : "";

      if (menuDishes.length === 0) {
        const unsafeNoteEn =
          filteredUnsafeCount > 0
            ? ` (${filteredUnsafeCount} dish(es) were blocked by your diet/allergen profile.)`
            : "";
        const unsafeNoteHi =
          filteredUnsafeCount > 0
            ? ` (${filteredUnsafeCount} dish(es) aapke diet/allergen profile ki wajah se block ki gayi.)`
            : "";
        writeText(
          writer,
          isHi
            ? `**${rName}** mein abhi aapke diet, allergen filters aur${budgetTextHi} ke hisaab se koi safe dish match nahi mili.${unsafeNoteHi} Koi aur budget ya dusra restaurant try karein?`
            : `No safe dishes at **${rName}** currently match your diet, allergen restrictions${budgetTextEn}.${unsafeNoteEn} Would you like to relax your budget or look at another restaurant?`,
        );
        writer.write({ type: "finish-step" });
        return;
      }

      const topPick = menuDishes[0]!;
      const shownCount = Math.min(5, menuDishes.length);
      writeText(
        writer,
        isHi
          ? `**${rName}** mein${budgetTextHi} aapke liye ye **${shownCount} safe dishes** mile hain. Mera top pick hai **${topPick.name}** (₹${topPick.price ?? 0}${menuRest.eta_mins ? `, ~${menuRest.eta_mins} min` : ""}).\n\nKaunsa wala add karoon? Boliye **"number 1 add karo"** ya upar **+ Add** dabayein.`
          : `Here are the top **${shownCount} safe dishes** from **${rName}**${budgetTextEn}. My top pick is **${topPick.name}** (₹${topPick.price ?? 0}${menuRest.eta_mins ? `, ~${menuRest.eta_mins} min` : ""}).\n\nWhich one would you like to add? Say **"add number 1"** or tap **+ Add** above.`,
      );
      writer.write({ type: "finish-step" });
      return;
    }

    if (otherCityRests.length > 0) {
      const other = otherCityRests[0]!;
      writeText(
        writer,
        isHi
          ? `**${other.name}** aapki active city **${searchCity}** mein nahi hai — yeh **${other.city}** mein located hai. Kya main aapki location **${other.city}** change kar doon?`
          : `**${other.name}** is not available in **${searchCity}** — it is located in **${other.city}**. Would you like me to switch your city to **${other.city}**?`,
      );
      writer.write({ type: "finish-step" });
      return;
    }

    writeText(
      writer,
      isHi
        ? `Maaf kijiye, **${searchCity}** mein **${restNameHint}** naam ka koi restaurant nahi mila. Kripya restaurant ka naam check karke dobara bataiye.`
        : `I couldn't find a restaurant named **${restNameHint}** in **${searchCity}**. Please check the restaurant name and try again.`,
    );
    writer.write({ type: "finish-step" });
    return;
  }

  // 8. Default: search_restaurants using live /mcp tool
  const isDessertSearch = hinglish.isSweetCraving || cuisineHint === "Desserts";
  const foodQuery =
    restNameHint ??
    (cuisineHint && !standaloneFoodQuery ? undefined : standaloneFoodQuery);
  const baseArgs: Record<string, unknown> = {
    city: activeUser.city,
    open_only: true,
    sort_by: hinglish.isCheapestIntent
      ? "cheapest"
      : hinglish.maxEtaMins !== undefined
        ? "eta"
        : "relevance",
    limit: 10,
  };
  // Avoid over-constraining dish keyword "biryani" with cuisine="Biryani"
  const requestedTerm = foodQuery ?? (cuisineHint && !restNameHint ? cuisineHint : undefined);
  if (foodQuery) baseArgs.query = foodQuery;
  if (cuisineHint && !restNameHint && cuisineHint.toLowerCase() !== (foodQuery ?? "").toLowerCase()) {
    baseArgs.cuisine = cuisineHint;
  }
  if (hinglish.diet) baseArgs.diet_override = hinglish.diet;
  if (hinglish.maxPrice !== undefined) baseArgs.max_price = hinglish.maxPrice;
  if (hinglish.minSpice !== undefined) baseArgs.min_spice = hinglish.minSpice;
  if (hinglish.maxSpice !== undefined) baseArgs.max_spice = hinglish.maxSpice;
  if (hinglish.maxEtaMins !== undefined) baseArgs.max_eta_mins = hinglish.maxEtaMins;

  let res = await runTool(writer, mcpTools, "search_restaurants", baseArgs);
  let totalMatches = Number(res.data?.total_matches ?? 0);
  const availableOtherCities = Array.isArray(res.data?.available_in_other_cities)
    ? (res.data!.available_in_other_cities as string[])
    : [];
  let fellBackFromMissingTerm = false;

  // At most one broadened retry if 0 results — NEVER silently drop max_eta_mins or flip Desserts -> savory!
  if (totalMatches === 0 && hinglish.maxEtaMins === undefined) {
    if (isDessertSearch) {
      // Relax ONLY secondary constraints (price/spice); NEVER drop cuisine: "Desserts"!
      if (hinglish.maxPrice !== undefined || hinglish.minSpice !== undefined) {
        const retryDessertArgs: Record<string, unknown> = {
          city: activeUser.city,
          cuisine: "Desserts",
          open_only: true,
          sort_by: "relevance",
          limit: 10,
        };
        if (hinglish.diet) retryDessertArgs.diet_override = hinglish.diet;
        res = await runTool(writer, mcpTools, "search_restaurants", retryDessertArgs);
        totalMatches = Number(res.data?.total_matches ?? 0);
      }
    } else if (hinglish.minSpice !== undefined || requestedTerm) {
      const retryArgs: Record<string, unknown> = {
        city: activeUser.city,
        open_only: true,
        sort_by: hinglish.isCheapestIntent ? "cheapest" : "relevance",
        limit: 10,
      };
      if (foodQuery) retryArgs.query = foodQuery;
      if (hinglish.diet) retryArgs.diet_override = hinglish.diet;
      if (hinglish.maxPrice !== undefined) retryArgs.max_price = hinglish.maxPrice;
      res = await runTool(writer, mcpTools, "search_restaurants", retryArgs);
      totalMatches = Number(res.data?.total_matches ?? 0);
      if (totalMatches === 0 && requestedTerm) {
        fellBackFromMissingTerm = true;
        delete retryArgs.query;
        delete retryArgs.cuisine;
        res = await runTool(writer, mcpTools, "search_restaurants", retryArgs);
      }
    }
  }

  const recommended = Array.isArray(res.data?.recommended_dishes)
    ? (res.data!.recommended_dishes as Array<{
        dish_id?: string;
        name?: string;
        restaurant_name?: string;
        price?: number;
        spice_level?: number;
        eta_mins?: number;
      }>)
    : [];
  const fastestFallback = Array.isArray(res.data?.fastest_available_dishes)
    ? (res.data!.fastest_available_dishes as Array<{
        dish_id?: string;
        name?: string;
        restaurant_name?: string;
        price?: number;
        spice_level?: number;
        eta_mins?: number;
      }>)
    : [];

  let dishCount = recommended.length;
  if (dishCount === 0) {
    const rests = Array.isArray(res.data?.restaurants)
      ? (res.data!.restaurants as Array<{ top_safe_dishes?: unknown[] }>)
      : [];
    dishCount = rests.reduce((sum, r) => sum + (r.top_safe_dishes?.length ?? 0), 0);
  }

  const prefix = notes.length > 0 ? `${notes.join(" ")}\n\n` : "";
  if (dishCount === 0) {
    if (hinglish.maxEtaMins !== undefined && fastestFallback.length > 0) {
      const list = fastestFallback
        .map(
          (d, idx) =>
            `${idx + 1}. **${d.name}** (${d.restaurant_name}) — ₹${d.price ?? 0} · **${d.eta_mins}m**`,
        )
        .join("\n");
      writeText(
        writer,
        `${prefix}${
          isHi
            ? `**${activeUser.city}** mein **${hinglish.maxEtaMins} min** ke andar koi open kitchen matching dish deliver nahi kar sakta. Ye sabse fast safe options available hain:\n\n${list}`
            : `No open kitchens in **${activeUser.city}** can deliver matching safe dishes within **${hinglish.maxEtaMins} minutes** right now. Here are the fastest available safe options:\n\n${list}`
        }`,
      );
    } else if (hinglish.maxEtaMins !== undefined) {
      writeText(
        writer,
        `${prefix}${
          isHi
            ? `**${activeUser.city}** mein **${hinglish.maxEtaMins} min** ke andar aapke filters ke hisaab se koi open kitchen match nahi mila. Thoda ETA, spice, ya budget relax karke try karein?`
            : `No open kitchens in **${activeUser.city}** can deliver matching safe dishes within **${hinglish.maxEtaMins} minutes** with those filters. Would you like to relax the ETA, spice level, or budget?`
        }`,
      );
    } else {
      const otherCitiesHint =
        availableOtherCities.length > 0
          ? isHi
            ? ` Ye abhi **${availableOtherCities.join(", ")}** mein available hai.`
            : ` It is currently available in **${availableOtherCities.join(", ")}**.`
          : "";
      writeText(
        writer,
        `${prefix}${
          isDessertSearch
            ? isHi
              ? `Abhi **${activeUser.city}** mein aapke dietary/allergen filters ke saath koi safe **meetha / dessert** option available nahi hai. Apni allergies check karein ya koi aur cuisine try karein?`
              : `No safe **sweet / dessert** items matched your active dietary and allergen filters in **${activeUser.city}**. Would you like to check your profile filters or try another cuisine?`
            : isHi
              ? `**${activeUser.city}** mein aapki profile aur budget ke hisaab se abhi koi matching dish nahi mili.${otherCitiesHint} Thoda budget, city, ya spice filter relax karke try karein?`
              : `I couldn't find matching safe dishes in **${activeUser.city}** with those exact filters.${otherCitiesHint} Would you like to relax the budget, city, or spice level?`
        }`,
      );
    }
  } else {
    const shownCount = Math.min(5, dishCount);
    const budgetClauseHi =
      hinglish.maxPrice !== undefined ? ` ₹${hinglish.maxPrice} ke andar` : "";
    const budgetClauseEn =
      hinglish.maxPrice !== undefined ? ` under ₹${hinglish.maxPrice}` : "";
    const etaClauseHi =
      hinglish.maxEtaMins !== undefined ? ` (${hinglish.maxEtaMins} min ke andar)` : "";
    const etaClauseEn =
      hinglish.maxEtaMins !== undefined ? ` arriving within ${hinglish.maxEtaMins} min` : "";
    const otherCitiesHi =
      availableOtherCities.length > 0
        ? ` (ye abhi **${availableOtherCities.join(", ")}** mein available hai)`
        : "";
    const otherCitiesEn =
      availableOtherCities.length > 0
        ? ` (currently available in **${availableOtherCities.join(", ")}**)`
        : "";
    const intro =
      fellBackFromMissingTerm && requestedTerm
        ? isHi
          ? `Abhi **${activeUser.city}** ke kisi open kitchen mein **${requestedTerm}** available nahi hai${otherCitiesHi}. Tab tak **${activeUser.city}** mein ye **${shownCount} safe options** dekhiye:`
          : `No open kitchens in **${activeUser.city}** currently serve **${requestedTerm}**${otherCitiesEn}. Meanwhile, here are **${shownCount} popular safe options** in **${activeUser.city}**:`
        : isDessertSearch
          ? isHi
            ? `**${activeUser.city}** mein${budgetClauseHi} aapke liye ye **${shownCount} safe meethe / dessert options** mile hain:`
            : `Here are **${shownCount} safe sweet / dessert options** in **${activeUser.city}**${budgetClauseEn}:`
          : isHi
            ? `**${activeUser.city}** mein${budgetClauseHi}${etaClauseHi} aapke liye ye **${shownCount} safe options** mile hain:`
            : `Here are **${shownCount} diverse safe options** in **${activeUser.city}**${budgetClauseEn}${etaClauseEn}:`;
    const outro = isHi
      ? `Kaunsa wala add karoon? Boliye **"number 1 add karo"**, **"pehla aur dusra dono add karo"**, ya upar **+ Add** dabayein.`
      : `Which one would you like to add? Say **"add number 1"**, **"add these 2 dishes"**, or tap **+ Add** above.`;
    writeText(writer, `${prefix}${intro}\n\n${outro}`);
  }

  writer.write({ type: "finish-step" });
}
