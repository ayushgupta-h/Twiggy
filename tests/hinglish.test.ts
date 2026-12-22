import { describe, expect, it } from "vitest";
import { parseHinglishIntent } from "@/src/domain/hinglish";

describe("hinglish parser", () => {
  it("extracts canonical diet, allergen, spice, and budget constraints from Hinglish", () => {
    const res = parseHinglishIntent(
      "bhai bina pyaaz lehsun kuch teekha khana chahiye 350 ke andar, moongfali aur dahi mat daalna",
    );
    expect(res.isHinglish).toBe(true);
    expect(res.diet).toBe("jain");
    expect(res.spicePreference).toBe("high");
    expect(res.minSpice).toBe(4);
    expect(res.maxPrice).toBe(350);
    expect(res.excludedAllergens).toContain("peanut");
    expect(res.excludedAllergens).toContain("dairy");
  });

  it("detects Hinglish confirmation, mild spice, and quantity edits", () => {
    const qty = parseHinglishIntent("do kar do aur kam teekha");
    expect(qty.quantityOverride).toBe(2);
    expect(qty.spicePreference).toBe("mild");
    expect(qty.maxSpice).toBe(2);

    const confirm = parseHinglishIntent("haan order kar do pakka");
    expect(confirm.isConfirmation).toBe(true);

    const swap = parseHinglishIntent("paneer wala badal do");
    expect(swap.isSwap).toBe(true);
  });
});
