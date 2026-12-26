import { describe, expect, it } from "vitest";
import {
  buildVoiceReplySummary,
  formatForSpeech,
  selectPreferredFemaleIndianVoice,
} from "@/src/domain/speech";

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

describe("selectPreferredFemaleIndianVoice", () => {
  it("strongly prefers female Indian voices over male Windows/Chrome voices", () => {
    const voices = [
      { name: "Microsoft Prabhat Online (Natural) - English (India)", lang: "en-IN" },
      { name: "Microsoft Ravi - English (India)", lang: "en-IN" },
      { name: "Microsoft Neerja Online (Natural) - English (India)", lang: "en-IN" },
      { name: "Microsoft David - English (United States)", lang: "en-US" },
    ];
    const picked = selectPreferredFemaleIndianVoice(voices, "Added Paneer Biryani");
    expect(picked.voice?.name).toContain("Neerja");
    expect(picked.isConfirmedFemale).toBe(true);

    const hindiVoices = [
      { name: "Microsoft Madhur Online (Natural) - Hindi (India)", lang: "hi-IN" },
      { name: "Microsoft Swara Online (Natural) - Hindi (India)", lang: "hi-IN" },
    ];
    const pickedHi = selectPreferredFemaleIndianVoice(hindiVoices, "नमस्ते");
    expect(pickedHi.voice?.name).toContain("Swara");
    expect(pickedHi.isConfirmedFemale).toBe(true);

    const fallbackVoices = [
      { name: "Microsoft David - English (United States)", lang: "en-US" },
      { name: "Microsoft Zira - English (United States)", lang: "en-US" },
    ];
    const pickedFallback = selectPreferredFemaleIndianVoice(fallbackVoices, "Hello");
    expect(pickedFallback.voice?.name).toContain("Zira");
    expect(pickedFallback.isConfirmedFemale).toBe(true);
  });
});

describe("multi-dish buildVoiceReplySummary", () => {
  it("summarizes multiple add_to_cart calls in one turn for Hinglish and English", () => {
    const toolParts = [
      {
        toolName: "add_to_cart",
        output: {
          ok: true,
          data: {
            items: [{ name: "Paneer Biryani" }],
            pricing: { grand_total: 360 },
          },
        },
      },
      {
        toolName: "add_to_cart",
        output: {
          ok: true,
          data: {
            items: [{ name: "Paneer Biryani" }, { name: "Masala Dosa" }],
            pricing: { grand_total: 520 },
          },
        },
      },
    ];

    const hi = buildVoiceReplySummary("fallback", toolParts, "hinglish");
    expect(hi).toContain("2 dishes cart mein add ho gayi hain");
    expect(hi).toContain("Paneer Biryani aur Masala Dosa");
    expect(hi).toContain("520 rupaye");

    const en = buildVoiceReplySummary("fallback", toolParts, "en");
    expect(en).toContain("Added 2 dishes to your cart");
    expect(en).toContain("Paneer Biryani and Masala Dosa");
    expect(en).toContain("Rs. 520");
  });
});

describe("bulk 5-dish buildVoiceReplySummary", () => {
  it("keeps spoken summary concise when adding more than 3 dishes", () => {
    const names = ["Dish A", "Dish B", "Dish C", "Dish D", "Dish E"];
    const toolParts = names.map((_, idx) => ({
      toolName: "add_to_cart",
      output: {
        ok: true,
        data: {
          items: names.slice(0, idx + 1).map((name) => ({ name })),
          pricing: { grand_total: (idx + 1) * 150 },
        },
      },
    }));

    const en = buildVoiceReplySummary("fallback", toolParts, "en");
    expect(en).toContain("Added 5 dishes to your cart, including Dish A, Dish B, and 3 more");
    expect(en).toContain("Rs. 750");

    const hi = buildVoiceReplySummary("fallback", toolParts, "hinglish");
    expect(hi).toContain("5 dishes cart mein add ho gayi hain, including Dish A, Dish B aur 3 aur");
    expect(hi).toContain("750 rupaye");
  });
});
