/**
 * Transforms Markdown/rich chat output into a crisp 1-2 sentence spoken summary
 * optimized for Indian English/Hinglish TTS engines (Cartesia / Sarvam / Web Speech).
 */
export function formatForSpeech(markdown: string): string {
  if (!markdown) return "";

  let text = markdown;

  // Strip fenced code blocks & inline JSON blobs
  text = text.replace(/```[\s\S]*?```/g, " ");
  text = text.replace(/\{[^{}]{12,}\}/g, " ");

  // Strip markdown tables
  text = text.replace(/\|[^\n]+\|/g, " ");
  text = text.replace(/^[\s|:-]+$/gm, " ");

  // Strip markdown links -> keep label
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

  // Strip headings, bold/italic, inline code, blockquotes, list bullets
  text = text.replace(/^#{1,6}\s*/gm, "");
  text = text.replace(/[*_`~>]+/g, "");
  text = text.replace(/^\s*[-+•]\s+/gm, "");
  text = text.replace(/^\s*\d+\.\s+/gm, "");

  // Normalize rupee currency symbols -> "Rs. 285"
  text = text.replace(/₹\s*(\d[\d,]*(?:\.\d+)?)/g, (_m, amt: string) => {
    return `Rs. ${amt.replace(/,/g, "")}`;
  });
  text = text.replace(/\bINR\s*(\d[\d,]*(?:\.\d+)?)/gi, (_m, amt: string) => {
    return `Rs. ${amt.replace(/,/g, "")}`;
  });

  // Space out alphanumeric order IDs like TWG-4829 -> "T W G, 4 8 2 9"
  text = text.replace(/\b([A-Z]{2,4})-(\d{3,6})\b/g, (_m, prefix: string, digits: string) => {
    return `${prefix.split("").join(" ")}, ${digits.split("").join(" ")}`;
  });

  // Remove emojis / pictographs
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "");

  // Collapse whitespace
  text = text.replace(/\s+/g, " ").trim();

  if (!text) return "";

  // Keep at most 2 crisp sentences without splitting on "Rs." abbreviation
  const protectedText = text.replace(/\bRs\.\s+/g, "Rs\u0000 ");
  const sentences = protectedText.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [protectedText];
  let summary = sentences
    .slice(0, 2)
    .join(" ")
    .replace(/Rs\u0000 /g, "Rs. ")
    .trim();

  if (summary.length > 280) {
    summary = `${summary.slice(0, 277).replace(/\s+\S*$/, "")}.`;
  }

  return summary;
}

export type VoiceLanguageMode = "hinglish" | "en";

export interface VoiceToolSummary {
  toolName: string;
  output: unknown;
}

function unwrapMcpEnvelope(output: unknown): {
  ok?: boolean;
  data?: Record<string, unknown>;
} | null {
  if (!output || typeof output !== "object") return null;
  const obj = output as Record<string, unknown>;
  if (
    "structuredContent" in obj &&
    obj.structuredContent &&
    typeof obj.structuredContent === "object"
  ) {
    return obj.structuredContent as { ok?: boolean; data?: Record<string, unknown> };
  }
  if ("ok" in obj) {
    return obj as { ok?: boolean; data?: Record<string, unknown> };
  }
  if (Array.isArray(obj.content)) {
    const first = obj.content[0] as { text?: string } | undefined;
    if (first?.text) {
      try {
        return JSON.parse(first.text) as { ok?: boolean; data?: Record<string, unknown> };
      } catch {
        return null;
      }
    }
  }
  return null;
}

function spaceOrderCode(code: string): string {
  return code.replace(/\b([A-Z]{2,4})-(\d{3,6})\b/g, (_m, p: string, d: string) => {
    return `${p.split("").join(" ")}, ${d.split("").join(" ")}`;
  });
}

/**
 * Generates a crisp 2-3 sentence spoken summary tailored to the latest
 * successful MCP tool result for hands-free Voice Ordering mode.
 */
export function buildVoiceReplySummary(
  assistantText: string,
  toolParts: VoiceToolSummary[],
  langMode: VoiceLanguageMode = "hinglish",
): string {
  const isHinglish = langMode === "hinglish";

  for (let i = toolParts.length - 1; i >= 0; i--) {
    const part = toolParts[i];
    if (!part) continue;
    const env = unwrapMcpEnvelope(part.output);
    if (!env || env.ok !== true || !env.data) continue;
    const data = env.data;

    if (part.toolName === "place_order") {
      const orderCode =
        typeof data.order_code === "string"
          ? spaceOrderCode(data.order_code)
          : "your order";
      const restName =
        typeof data.restaurant_name === "string" ? data.restaurant_name : "the kitchen";
      const pricing = (data.pricing ?? {}) as { grand_total?: number };
      const grandTotal = pricing.grand_total ?? data.grand_total;
      const eta = typeof data.eta_mins === "number" ? data.eta_mins : 30;
      if (isHinglish) {
        const totalClause = grandTotal !== undefined ? `, ${grandTotal} rupaye mein` : "";
        return `Order confirm ho gaya! ${restName} se aapka order ${orderCode}${totalClause} place ho gaya hai, aur lagbhag ${eta} minute mein aa jayega.`;
      }
      const totalClause = grandTotal !== undefined ? ` for Rs. ${grandTotal}` : "";
      return `Order confirmed! Your order ${orderCode} from ${restName}${totalClause} is placed, arriving in about ${eta} minutes.`;
    }

    if (part.toolName === "preview_order") {
      const rest = (data.restaurant ?? {}) as { name?: string };
      const restName = typeof rest.name === "string" ? rest.name : "the restaurant";
      const pricing = (data.pricing ?? {}) as { grand_total?: number };
      const grandTotal = pricing.grand_total ?? 0;
      const eta = typeof data.eta_mins === "number" ? data.eta_mins : 30;
      if (isHinglish) {
        if (data.requires_high_value_ack === true) {
          return `${restName} se aapka total ${grandTotal} rupaye hai, jo 2000 rupaye se zyada hai, aur delivery ${eta} minute mein hogi. High-value order confirm karne ke liye boliye 'Haan confirm karo' ya 'Confirm order'.`;
        }
        return `${restName} se aapka total hai ${grandTotal} rupaye, delivery ${eta} minute mein hogi. Order place karne ke liye boliye 'Haan confirm karo' ya 'Confirm order'.`;
      }
      if (data.requires_high_value_ack === true) {
        return `Your total from ${restName} is Rs. ${grandTotal}, which is above Rs. 2000, arriving in ${eta} minutes. Say 'Confirm order' or 'Haan confirm karo' to confirm this high-value order.`;
      }
      return `Your total from ${restName} is Rs. ${grandTotal}, arriving in ${eta} minutes. Say 'Confirm order' or 'Haan confirm karo' to place it.`;
    }

    if (part.toolName === "add_to_cart") {
      const added = (data.added_item ?? data.item ?? {}) as { name?: string };
      const items = Array.isArray(data.items)
        ? (data.items as Array<{ name?: string }>)
        : [];
      const dishName =
        (typeof added.name === "string" && added.name) ||
        items[items.length - 1]?.name ||
        "the item";
      const pricing = (data.pricing ?? {}) as { grand_total?: number };
      const grandTotal = pricing.grand_total;
      if (isHinglish) {
        const totalClause =
          grandTotal !== undefined ? ` Total hai ${grandTotal} rupaye.` : "";
        return `${dishName} cart mein add ho gaya hai.${totalClause} Kuch aur chahiye, ya order preview karoon?`;
      }
      const totalClause =
        grandTotal !== undefined ? ` Total is Rs. ${grandTotal}.` : "";
      return `Added ${dishName} to your cart.${totalClause} Want anything else, or should I preview the order?`;
    }

    if (part.toolName === "search_restaurants") {
      const rests = Array.isArray(data.restaurants)
        ? (data.restaurants as Array<{
            top_safe_dishes?: Array<{ dish_id?: string; name?: string; price?: number }>;
          }>)
        : [];
      const seen = new Set<string>();
      const dishes: Array<{ name: string; price: number }> = [];
      for (const r of rests) {
        for (const d of r.top_safe_dishes ?? []) {
          const id = typeof d.dish_id === "string" ? d.dish_id : "";
          if (!id || seen.has(id) || typeof d.name !== "string") continue;
          seen.add(id);
          dishes.push({ name: d.name, price: Number(d.price ?? 0) });
        }
      }
      if (dishes.length > 0) {
        const d1 = dishes[0]!;
        const d2 = dishes[1];
        const d3 = dishes[2];
        if (isHinglish) {
          const parts = [`Number 1 hai ${d1.name} ${d1.price} rupaye mein`];
          if (d2) parts.push(`Number 2 hai ${d2.name} ${d2.price} rupaye mein`);
          if (d3) parts.push(`aur Number 3 hai ${d3.name} ${d3.price} rupaye mein`);
          const joined =
            parts.length === 3
              ? `${parts[0]}, ${parts[1]}, ${parts[2]}`
              : parts.join(", ");
          return `${dishes.length} badhiya options mile hain. ${joined}. Kaunsa wala cart mein add karoon?`;
        }
        const parts = [`Number 1 is ${d1.name} for Rs. ${d1.price}`];
        if (d2) parts.push(`Number 2 is ${d2.name} for Rs. ${d2.price}`);
        if (d3) parts.push(`and Number 3 is ${d3.name} for Rs. ${d3.price}`);
        const joined =
          parts.length === 3
            ? `${parts[0]}, ${parts[1]}, ${parts[2]}`
            : parts.join(", ");
        return `I found ${dishes.length} options. ${joined}. Which one should I add?`;
      }
    }
  }

  return formatForSpeech(assistantText);
}
