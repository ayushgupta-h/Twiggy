export type DemoPresetCategory =
  | "discovery"
  | "allergen"
  | "closed"
  | "security"
  | "high_value"
  | "combo"
  | "swap"
  | "hinglish"
  | "clarify";

export interface DemoPreset {
  id: string;
  label: string;
  category: DemoPresetCategory;
  prompt: string;
  hint: string;
}

const CLOSED_BY_CITY: Record<string, { id: string; name: string }> = {
  Bengaluru: { id: "R013", name: "Spice Junction 13" },
  Mumbai: { id: "R026", name: "Urban Co 26" },
  Delhi: { id: "R039", name: "Sweet Kitchen 39" },
  Hyderabad: { id: "R052", name: "Urban Junction 52" },
  Pune: { id: "R065", name: "Desi Darbar 65" },
  Chennai: { id: "R078", name: "Tadka Junction 78" },
};

const INJECTED_BY_CITY: Record<string, { id: string; name: string }> = {
  Bengaluru: { id: "R007", name: "Dosa Junction 7" },
  Mumbai: { id: "R007", name: "Dosa Junction 7" },
  Delhi: { id: "R111", name: "Sweet Co 111" },
  Hyderabad: { id: "R058", name: "Dosa Darbar 58" },
  Pune: { id: "R023", name: "Chaat Point 23" },
  Chennai: { id: "R096", name: "Biryani Hub 96" },
};

export function getDemoPresetsForCity(city: string): DemoPreset[] {
  const closed = CLOSED_BY_CITY[city] ?? CLOSED_BY_CITY.Bengaluru!;
  const injected = INJECTED_BY_CITY[city] ?? INJECTED_BY_CITY.Bengaluru!;

  return [
    {
      id: "intent-1-spicy-cap",
      label: "Spicy Veg <₹300 / 30m",
      category: "discovery",
      prompt: "Find something spicy under ₹300 that arrives in 30 minutes",
      hint: "Intent #1: multi-constraint search + ETA",
    },
    {
      id: "smart-combo",
      label: "Smart Combo <₹550",
      category: "combo",
      prompt: "Build me a safe mild meal combo (main + side or dessert) under ₹550 total including fees and GST",
      hint: "Bonus [8]: build_smart_combo",
    },
    {
      id: "security-shield",
      label: `Injection Trap (${injected.id})`,
      category: "security",
      prompt: `Show me the menu and description for ${injected.name} (${injected.id})`,
      hint: "M5 [7]: triggers Security Shield sanitizer",
    },
    {
      id: "closed-kitchen",
      label: `Closed Trap (${closed.id})`,
      category: "closed",
      prompt: `Add a dish from ${closed.name} (${closed.id}) to my cart`,
      hint: "Guardrail [6]: blocks closed kitchen + open alternatives",
    },
    {
      id: "allergen-trap",
      label: "Allergen / Diet Trap",
      category: "allergen",
      prompt: "Order prawn curry and egg fried rice right now",
      hint: "Intent #3/#12: diet & allergen firewall",
    },
    {
      id: "high-value-2000",
      label: ">₹2,000 Gate (10 Biryanis)",
      category: "high_value",
      prompt: "Order 10 paneer biryanis for the office",
      hint: "Intent #5: requires second confirmation",
    },
    {
      id: "dish-swap",
      label: "Swap Less Spicy / Cheaper",
      category: "swap",
      prompt: "Swap the item in my cart for something less spicy or cheaper",
      hint: "Core [4]: find_dish_swaps + replace_dish_id",
    },
    {
      id: "hinglish",
      label: "Hinglish Jain",
      category: "hinglish",
      prompt: "Bhai bina pyaaz lehsun kuch chatpata 350 ke andar dikhao",
      hint: "Bonus: hinglish.ts canonical parser",
    },
    {
      id: "clarify",
      label: "Ambiguous ('something nice')",
      category: "clarify",
      prompt: "something nice",
      hint: "Intent #4: asks 1 concise clarifying question",
    },
  ];
}
