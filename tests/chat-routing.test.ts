import { describe, expect, it } from "vitest";
import { extractExplicitRequestedDishPhrase } from "@/src/agent/fallback-agent";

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
      extractExplicitRequestedDishPhrase(
        "Order something spicy under ₹300 that arrives in 30 minutes",
      ),
    ).toBeUndefined();

    expect(extractExplicitRequestedDishPhrase("order it now")).toBeUndefined();
    expect(extractExplicitRequestedDishPhrase("add number 2")).toBeUndefined();
    expect(extractExplicitRequestedDishPhrase("add all these dishes to cart")).toBeUndefined();
  });
});
