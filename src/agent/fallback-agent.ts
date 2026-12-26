import { randomUUID } from "node:crypto";
import type { UIMessage, UIMessageStreamWriter } from "ai";
import type { UserRow } from "@/src/db/schema";
import type { HinglishParseResult } from "@/src/domain/hinglish";
import { normalizeVoiceTranscript } from "@/src/domain/transliterate";
import { updateUserProfile, type SafeUser } from "@/src/services/auth-service";
import type { PreferenceSummary } from "@/src/services/commerce-service";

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
  "paneer biryani",
  "veg dum biryani",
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
  "gulab jamun",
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
];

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
}: {
  writer: UIMessageStreamWriter;
  mcpTools: ExecutableToolMap;
  user: SafeUser;
  userRow: UserRow;
  messages: readonly UIMessage[];
  latestText: string;
  hinglish: HinglishParseResult;
  preferences: PreferenceSummary;
}): Promise<void> {
  const isHi = hinglish.isHinglish;
  const normalizedLatestText = normalizeVoiceTranscript(latestText);
  const lower = normalizedLatestText.toLowerCase();
  let activeUser = user;
  const notes: string[] = [];

  writer.write({ type: "start-step" });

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

  // 2. Explicit Confirmation -> place_order (ONLY with a prior preview confirmation_id)
  const explicitConfMatch = /\b(conf_[a-zA-Z0-9_-]+)\b/.exec(latestText);
  const explicitHighValue =
    /confirm_high_value\s*:\s*true|explicitly confirm the high-value/i.test(latestText);
  if (explicitConfMatch?.[1] || hinglish.isConfirmation) {
    const recentPreview = extractRecentPreview(messages);
    const confId = explicitConfMatch?.[1] ?? recentPreview?.confirmationId;
    if (!confId) {
      writeText(
        writer,
        isHi
          ? "Order place karne se pehle ek baar **preview** zaroori hai. Boliye *\"order kar do\"* ya *\"preview my order\"*."
          : "Please preview your order first so I can mint a single-use confirmation ID. Say **\"checkout\"** or **\"preview my order\"**.",
      );
      writer.write({ type: "finish-step" });
      return;
    }
    const placed = await runTool(writer, mcpTools, "place_order", {
      confirmation_id: confId,
      confirm_high_value: explicitHighValue || false,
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
            ? `⚠️ ${msg}\n\nHigh-value order (>₹2,000) ke liye neeche **CONFIRM HIGH-VALUE** button dabayein.`
            : `⚠️ ${msg}\n\nPlease tap **CONFIRM HIGH-VALUE** on the preview card above to proceed.`,
        );
      } else {
        writeText(writer, `**${code}:** ${msg}`);
      }
    }
    writer.write({ type: "finish-step" });
    return;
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

  // 4. View Cart
  if (/\b(what'?s in my cart|view cart|show cart|my cart|cart dikhao|cart mein kya)\b/i.test(lower)) {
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

  // 6. Reorder Last Meal
  if (/\b(reorder|last meal|my usual|pichla order|wahi order)\b/i.test(lower)) {
    if (!preferences.last_order || preferences.last_order.items.length === 0) {
      writeText(
        writer,
        isHi
          ? "Abhi koi pichla order nahi mila. Bataiye aaj kya mangwana hai?"
          : "You don't have a past order to reorder yet. What are you craving today?",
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

  // 7. Multi-dish add by explicit dish_id(s), ordinal(s) (#1-#5 / "pehla aur dusra"), or food name(s)
  const explicitDishIds = Array.from(normalizedLatestText.matchAll(/\b(D\d{4})\b/gi)).map(
    (m) => m[1]!.toUpperCase(),
  );
  const recentDishes = extractRecentDishes(messages);
  const targets: Array<{ dish_id: string; name?: string }> = [];
  const seenTargets = new Set<string>();
  const pushTarget = (dish_id: string, name?: string) => {
    if (!dish_id || seenTargets.has(dish_id)) return;
    seenTargets.add(dish_id);
    targets.push({ dish_id, name });
  };

  for (const id of explicitDishIds) {
    pushTarget(id);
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
    const qty = targets.length === 1 ? (hinglish.quantityOverride ?? 1) : 1;
    const addedLabels: string[] = [];
    const blockedMessages: string[] = [];
    let lastGrandTotal: number | undefined;
    let lastSafeAlts: Array<{ name?: string; price?: number; dish_id?: string }> = [];

    for (const target of targets) {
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
        const items = (added.data.items ?? []) as Array<{ name?: string; dish_id?: string }>;
        const matched = items.find((i) => i.dish_id === target.dish_id);
        addedLabels.push(target.name ?? matched?.name ?? target.dish_id);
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

    if (addedLabels.length === 1 && blockedMessages.length === 0) {
      const label = addedLabels[0]!;
      writeText(
        writer,
        isHi
          ? `**${label}** cart mein add ho gaya hai! Total hai **₹${lastGrandTotal ?? 0}**.\n\nKuch aur add karna hai, ya order preview ke liye boliye **"order kar do"**?`
          : `Added **${label}** to your cart! Total is **₹${lastGrandTotal ?? 0}**.\n\nWould you like anything else, or say **"checkout"** to preview your order?`,
      );
    } else if (addedLabels.length > 0) {
      const list = addedLabels.map((l) => `- **${l}**`).join("\n");
      const blockedSection =
        blockedMessages.length > 0 ? `\n\n${blockedMessages.join("\n")}` : "";
      writeText(
        writer,
        isHi
          ? `**${addedLabels.length} dishes** cart mein add ho gayi hain:\n\n${list}\n\n**Grand Total:** ₹${lastGrandTotal ?? 0}${blockedSection}\n\nKuch aur add karna hai, ya order preview ke liye boliye **"order kar do"**?`
          : `Added **${addedLabels.length} dishes** to your cart:\n\n${list}\n\n**Grand Total:** ₹${lastGrandTotal ?? 0}${blockedSection}\n\nWould you like anything else, or say **"checkout"** to preview your order?`,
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

  // 8. Default: search_restaurants using live /mcp tool
  const foodQuery = extractFoodQuery(latestText);
  const baseArgs: Record<string, unknown> = {
    city: activeUser.city,
    open_only: true,
    sort_by: hinglish.isCheapestIntent ? "cheapest" : "relevance",
    limit: 10,
  };
  if (foodQuery) baseArgs.query = foodQuery;
  if (hinglish.diet) baseArgs.diet_override = hinglish.diet;
  if (hinglish.maxPrice !== undefined) baseArgs.max_price = hinglish.maxPrice;
  if (hinglish.minSpice !== undefined) baseArgs.min_spice = hinglish.minSpice;
  if (hinglish.maxSpice !== undefined) baseArgs.max_spice = hinglish.maxSpice;

  let res = await runTool(writer, mcpTools, "search_restaurants", baseArgs);
  let totalMatches = Number(res.data?.total_matches ?? 0);

  // At most one broadened retry if 0 results
  if (totalMatches === 0 && (hinglish.minSpice !== undefined || foodQuery)) {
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
    if (totalMatches === 0 && foodQuery) {
      delete retryArgs.query;
      res = await runTool(writer, mcpTools, "search_restaurants", retryArgs);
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

  let dishCount = recommended.length;
  if (dishCount === 0) {
    const rests = Array.isArray(res.data?.restaurants)
      ? (res.data!.restaurants as Array<{ top_safe_dishes?: unknown[] }>)
      : [];
    dishCount = rests.reduce((sum, r) => sum + (r.top_safe_dishes?.length ?? 0), 0);
  }

  const prefix = notes.length > 0 ? `${notes.join(" ")}\n\n` : "";
  if (dishCount === 0) {
    writeText(
      writer,
      `${prefix}${
        isHi
          ? `**${activeUser.city}** mein aapki profile aur budget ke hisaab se abhi koi matching dish nahi mili. Thoda budget ya spice filter relax karke try karein?`
          : `I couldn't find matching safe dishes in **${activeUser.city}** with those exact filters. Would you like to relax the budget or spice level?`
      }`,
    );
  } else {
    const shownCount = Math.min(5, dishCount);
    const budgetClauseHi =
      hinglish.maxPrice !== undefined ? ` ₹${hinglish.maxPrice} ke andar` : "";
    const budgetClauseEn =
      hinglish.maxPrice !== undefined ? ` under ₹${hinglish.maxPrice}` : "";
    const intro = isHi
      ? `**${activeUser.city}** mein${budgetClauseHi} aapke liye ye **${shownCount} safe options** mile hain:`
      : `Here are **${shownCount} diverse safe options** in **${activeUser.city}**${budgetClauseEn}:`;
    const outro = isHi
      ? `Kaunsa wala add karoon? Boliye **"number 1 add karo"**, **"pehla aur dusra dono add karo"**, ya upar **+ Add** dabayein.`
      : `Which one would you like to add? Say **"add number 1"**, **"add these 2 dishes"**, or tap **+ Add** above.`;
    writeText(writer, `${prefix}${intro}\n\n${outro}`);
  }

  writer.write({ type: "finish-step" });
}
