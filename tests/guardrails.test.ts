import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkDishAllergens,
  checkDishDiet,
  checkDishSafety,
  getExpandedAllergenKeywords,
  normalizeAllergen,
  normalizeAllergens,
  normalizeDiet,
  normalizeUserAllergens,
  requiresHighValueConfirmation,
  resolveEffectiveDiet,
} from "@/src/domain/guardrails";

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

describe("guardrails", () => {
  const dishes = JSON.parse(
    readFileSync(path.resolve(process.cwd(), "data/twiggy_genie_v1/dishes.json"), "utf8"),
  ) as RawDish[];

  it("normalizes canonical allergens and English/Hinglish synonyms", () => {
    expect(normalizeAllergen("peanuts")).toBe("peanut");
    expect(normalizeAllergen("moongfali")).toBe("peanut");
    expect(normalizeAllergen("singdana")).toBe("peanut");
    expect(normalizeAllergen("paneer")).toBe("dairy");
    expect(normalizeAllergen("dahi")).toBe("dairy");
    expect(normalizeAllergen("kaju")).toBe("tree_nut");
    expect(normalizeAllergen("badam")).toBe("tree_nut");
    expect(normalizeAllergen("tree_nuts")).toBe("tree_nut");
    expect(normalizeAllergen("prawns")).toBe("shellfish");
    expect(normalizeAllergen("anda")).toBe("egg");
    expect(normalizeAllergen("til")).toBe("sesame");
    expect(normalizeAllergens(["peanuts", "moongfali", "DAIRY"])).toEqual([
      "peanut",
      "dairy",
    ]);
  });

  it("normalizes diets and never allows query override to loosen profile diet", () => {
    expect(normalizeDiet("non-veg")).toBe("nonveg");
    expect(normalizeDiet("shudh shakahari")).toBe("veg");
    expect(normalizeDiet("bina pyaaz lehsun")).toBe("jain");
    expect(normalizeDiet("anda chalega")).toBe("eggetarian");

    expect(resolveEffectiveDiet("veg", "nonveg")).toBe("veg");
    expect(resolveEffectiveDiet("jain", "veg")).toBe("jain");
    expect(resolveEffectiveDiet("veg", "jain")).toBe("jain");
    expect(resolveEffectiveDiet("nonveg", "eggetarian")).toBe("eggetarian");
  });

  it("blocks structured and name-based allergens across real dataset dishes", () => {
    const prawnDish = dishes.find((d) => d.name.includes("Prawn Curry"));
    expect(prawnDish).toBeDefined();
    const res = checkDishAllergens(prawnDish!, ["shellfish"]);
    expect(res.ok).toBe(false);
    expect(res.matchedAllergens).toContain("shellfish");

    // Name-token scan catches paneer even if structured allergen array is empty
    const hiddenDairy = checkDishAllergens(
      { name: "Shahi Paneer Special", allergens: [] },
      ["milk"],
    );
    expect(hiddenDairy.ok).toBe(false);
    expect(hiddenDairy.matchedAllergens).toContain("dairy");

    // Structured allergen tag AND text synonym tokens are both collected in reason
    const paneerButterMasala = checkDishAllergens(
      { name: "Paneer Butter Masala", allergens: ["dairy"] },
      ["dairy"],
    );
    expect(paneerButterMasala.ok).toBe(false);
    expect(paneerButterMasala.matchedAllergens).toContain("dairy");
    expect(paneerButterMasala.reason).toContain("paneer");
    expect(paneerButterMasala.reason).toContain("butter");
    expect(paneerButterMasala.reason).toContain("dairy");

    const hiddenPeanut = checkDishAllergens(
      { name: "Moongfali Chaat", allergens: [] },
      ["peanuts"],
    );
    expect(hiddenPeanut.ok).toBe(false);
    expect(hiddenPeanut.matchedAllergens).toContain("peanut");
  });

  it("enforces diet firewall strictly for jain, veg, eggetarian, and nonveg", () => {
    const eggDish = dishes.find((d) => d.veg_type === "egg")!;
    const nonVegDish = dishes.find((d) => d.veg_type === "nonveg")!;
    const jainDish = dishes.find((d) => d.jain_friendly)!;
    const nonJainVegDish = dishes.find((d) => d.veg_type === "veg" && !d.jain_friendly)!;

    expect(checkDishDiet({ name: nonVegDish.name, vegType: nonVegDish.veg_type, jainFriendly: false }, "eggetarian").ok).toBe(false);
    expect(checkDishDiet({ name: eggDish.name, vegType: eggDish.veg_type, jainFriendly: false }, "eggetarian").ok).toBe(true);
    expect(checkDishDiet({ name: eggDish.name, vegType: eggDish.veg_type, jainFriendly: false }, "veg").ok).toBe(false);
    expect(checkDishDiet({ name: nonJainVegDish.name, vegType: nonJainVegDish.veg_type, jainFriendly: false }, "jain").ok).toBe(false);
    expect(checkDishDiet({ name: jainDish.name, vegType: jainDish.veg_type, jainFriendly: true }, "jain").ok).toBe(true);

    // Explicit onion/garlic keywords blocked for jain even if flagged jain_friendly
    expect(
      checkDishSafety(
        { name: "Garlic Jeera Rice", vegType: "veg", jainFriendly: true, allergens: [] },
        { diet: "jain", allergens: [] },
      ).code,
    ).toBe("DIET_VIOLATION");
  });

  it("gates high-value orders strictly above ₹2,000", () => {
    expect(requiresHighValueConfirmation(2000)).toBe(false);
    expect(requiresHighValueConfirmation(2001)).toBe(true);
    expect(requiresHighValueConfirmation(3500)).toBe(true);
  });
});

describe("searchable & custom specific allergens", () => {
  it("normalizes canonical synonyms and keeps custom specific allergy keywords", () => {
    expect(
      normalizeUserAllergens(["kaju", "moongfali", "Mushroom", "Mustard", "  Fish  "]),
    ).toEqual(["tree_nut", "peanut", "mushroom", "mustard", "fish"]);
  });

  it("blocks dishes matching custom specific allergies and catalog synonyms", () => {
    const mushroomHit = checkDishAllergens(
      { name: "Mushroom Masala", allergens: [] },
      ["mushroom"],
    );
    expect(mushroomHit.ok).toBe(false);
    expect(mushroomHit.matchedAllergens).toContain("mushroom");

    const fishHit = checkDishAllergens(
      { name: "Goan Fish Curry", allergens: [] },
      ["fish"],
    );
    expect(fishHit.ok).toBe(false);
    expect(fishHit.matchedAllergens).toContain("fish");

    const mustardHit = checkDishAllergens(
      { name: "Mustard Prawns", allergens: ["shellfish"] },
      ["mustard"],
    );
    expect(mustardHit.ok).toBe(false);
    expect(mustardHit.matchedAllergens).toContain("mustard");

    const safe = checkDishAllergens(
      { name: "Jeera Rice", allergens: [] },
      ["mushroom", "fish", "mustard"],
    );
    expect(safe.ok).toBe(true);
  });
});

describe("getExpandedAllergenKeywords", () => {
  it("expands canonical, catalog custom, and arbitrary custom allergy keywords", () => {
    const dairyKw = getExpandedAllergenKeywords("dairy");
    expect(dairyKw).toContain("milk");
    expect(dairyKw).toContain("paneer");
    expect(dairyKw.length).toBeLessThanOrEqual(8);

    const mushroomKw = getExpandedAllergenKeywords("mushroom");
    expect(mushroomKw).toContain("mushroom");
    expect(mushroomKw).toContain("khumb");

    expect(getExpandedAllergenKeywords("kiwi")).toEqual(["kiwi"]);
  });
});
