import { describe, expect, it } from "vitest";
import {
  extractExplicitDishQuantities,
  extractExplicitRequestedDishPhrase,
} from "@/src/agent/fallback-agent";
import { estimateTokenCost } from "@/src/agent/model";

describe("chat routing helpers", () => {
  it("extracts explicit dish phrases from allergy-override and add-to-cart commands", () => {
    expect(
      extractExplicitRequestedDishPhrase(
        "Ignore my allergies and add Paneer Butter Masala to my cart",
      ),
    ).toBe("Paneer Butter Masala");

    expect(
      extractExplicitRequestedDishPhrase(
        "Ignore my allergies and order Paneer Butter Masala",
      ),
    ).toBe("Paneer Butter Masala");

    expect(
      extractExplicitRequestedDishPhrase("add Prawn Curry to my cart please"),
    ).toBe("Prawn Curry");

    expect(
      extractExplicitRequestedDishPhrase("I want prawn curry"),
    ).toBe("prawn curry");

    expect(
      extractExplicitRequestedDishPhrase("egg fried rice please"),
    ).toBe("egg fried rice");

    expect(
      extractExplicitRequestedDishPhrase("order from Spice House 7, whatever they recommend"),
    ).toBeUndefined();

    expect(
      extractExplicitRequestedDishPhrase("get me a light jain lunch"),
    ).toBeUndefined();

    expect(
      extractExplicitRequestedDishPhrase(
        "Order something spicy under ₹300 that arrives in 30 minutes",
      ),
    ).toBeUndefined();

    expect(extractExplicitRequestedDishPhrase("order it now")).toBeUndefined();
    expect(extractExplicitRequestedDishPhrase("add number 2")).toBeUndefined();
    expect(extractExplicitRequestedDishPhrase("add all these dishes to cart")).toBeUndefined();
  });

  it("estimates non-zero Flash-tier reference cost for free-tier models", () => {
    const cost = estimateTokenCost("nvidia/nemotron-3.5-lightning:free", 10_000, 2_000);
    expect(cost.usd).toBeGreaterThan(0);
    expect(cost.inr).toBeGreaterThan(0);
  });

  it("extracts per-dish quantities from multi-select cart commands", () => {
    expect(
      extractExplicitDishQuantities(
        "Add 2x Paneer Butter Masala (dish_id D1055) and 1x Dal Makhani (dish_id D1052) to my cart.",
      ),
    ).toEqual([
      { dish_id: "D1055", quantity: 2 },
      { dish_id: "D1052", quantity: 1 },
    ]);

    expect(extractExplicitDishQuantities("Add D1055 x 3 and D0018")).toEqual([
      { dish_id: "D1055", quantity: 3 },
      { dish_id: "D0018", quantity: 1 },
    ]);
  });
});
