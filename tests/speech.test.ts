import { describe, expect, it } from "vitest";
import { buildVoiceReplySummary, formatForSpeech } from "@/src/domain/speech";

describe("formatForSpeech", () => {
  it("strips markdown, normalizes rupees, and spaces order IDs", () => {
    const input = `### Order Confirmed!
Your order **TWG-4829** for ₹285 is placed.
| Item | Qty |
| --- | --- |
| Dosa | 1 |
\`\`\`json
{"ok": true}
\`\`\`
Estimated arrival in 22 mins. Enjoy your meal! Extra third sentence dropped.`;

    const spoken = formatForSpeech(input);
    expect(spoken).not.toContain("#");
    expect(spoken).not.toContain("**");
    expect(spoken).not.toContain("|");
    expect(spoken).not.toContain("```");
    expect(spoken).toContain("Rs. 285");
    expect(spoken).toContain("T W G, 4 8 2 9");
    expect(spoken).not.toContain("Extra third sentence");
  });
});

describe("buildVoiceReplySummary", () => {
  it("builds concise English spoken summaries for search, add, preview, and place_order", () => {
    const searchSummary = buildVoiceReplySummary("fallback", [
      {
        toolName: "search_restaurants",
        output: {
          ok: true,
          data: {
            restaurants: [
              {
                name: "Spice Hub",
                top_safe_dishes: [
                  { dish_id: "D1", name: "Paneer Tikka Salad", price: 280 },
                  { dish_id: "D2", name: "Paneer Biryani", price: 343 },
                  { dish_id: "D3", name: "Veg Dum Biryani", price: 299 },
                ],
              },
            ],
          },
        },
      },
    ], "en");
    expect(searchSummary).toContain("I found 3 options.");
    expect(searchSummary).toContain("Number 1 is Paneer Tikka Salad for Rs. 280");
    expect(searchSummary).toContain("Number 2 is Paneer Biryani for Rs. 343");
    expect(searchSummary).toContain("Which one should I add?");

    const addSummary = buildVoiceReplySummary("fallback", [
      {
        toolName: "add_to_cart",
        output: {
          ok: true,
          data: {
            items: [{ name: "Paneer Biryani" }],
            pricing: { grand_total: 410 },
          },
        },
      },
    ], "en");
    expect(addSummary).toBe(
      "Added Paneer Biryani to your cart. Total is Rs. 410. Want anything else, or should I preview the order?",
    );

    const previewSummary = buildVoiceReplySummary("fallback", [
      {
        toolName: "preview_order",
        output: {
          ok: true,
          data: {
            restaurant: { name: "Tiffin Express 76" },
            eta_mins: 24,
            requires_high_value_ack: false,
            pricing: { grand_total: 410 },
          },
        },
      },
    ], "en");
    expect(previewSummary).toContain("Tiffin Express 76");
    expect(previewSummary).toContain("Rs. 410");
    expect(previewSummary).toContain("Haan confirm karo");

    const hvPreviewSummary = buildVoiceReplySummary("fallback", [
      {
        toolName: "preview_order",
        output: {
          ok: true,
          data: {
            restaurant: { name: "Royal Kitchen" },
            eta_mins: 32,
            requires_high_value_ack: true,
            pricing: { grand_total: 2450 },
          },
        },
      },
    ], "en");
    expect(hvPreviewSummary).toContain("above Rs. 2000");

    const placeSummary = buildVoiceReplySummary("fallback", [
      {
        toolName: "place_order",
        output: {
          ok: true,
          data: {
            order_code: "TWG-4829",
            restaurant_name: "Tiffin Express 76",
            eta_mins: 24,
            pricing: { grand_total: 410 },
          },
        },
      },
    ], "en");
    expect(placeSummary).toContain("T W G, 4 8 2 9");
    expect(placeSummary).toContain("Rs. 410");
  });

  it("builds natural Hindi + English (Hinglish) spoken summaries by default", () => {
    const searchHinglish = buildVoiceReplySummary("fallback", [
      {
        toolName: "search_restaurants",
        output: {
          ok: true,
          data: {
            restaurants: [
              {
                name: "Spice Hub",
                top_safe_dishes: [
                  { dish_id: "D1", name: "Paneer Tikka Salad", price: 280 },
                  { dish_id: "D2", name: "Paneer Biryani", price: 343 },
                ],
              },
            ],
          },
        },
      },
    ]);
    expect(searchHinglish).toContain("badhiya options mile hain");
    expect(searchHinglish).toContain("Kaunsa wala cart mein add karoon?");

    const addHinglish = buildVoiceReplySummary("fallback", [
      {
        toolName: "add_to_cart",
        output: {
          ok: true,
          data: {
            items: [{ name: "Paneer Biryani" }],
            pricing: { grand_total: 410 },
          },
        },
      },
    ]);
    expect(addHinglish).toContain("cart mein add ho gaya hai");
    expect(addHinglish).toContain("410 rupaye");

    const previewHinglish = buildVoiceReplySummary("fallback", [
      {
        toolName: "preview_order",
        output: {
          ok: true,
          data: {
            restaurant: { name: "Tiffin Express 76" },
            eta_mins: 24,
            requires_high_value_ack: false,
            pricing: { grand_total: 410 },
          },
        },
      },
    ]);
    expect(previewHinglish).toContain("Order place karne ke liye boliye 'Haan confirm karo'");

    const placeHinglish = buildVoiceReplySummary("fallback", [
      {
        toolName: "place_order",
        output: {
          ok: true,
          data: {
            order_code: "TWG-4829",
            restaurant_name: "Tiffin Express 76",
            eta_mins: 24,
            pricing: { grand_total: 410 },
          },
        },
      },
    ]);
    expect(placeHinglish).toContain("Order confirm ho gaya!");
    expect(placeHinglish).toContain("T W G, 4 8 2 9");
  });
});
