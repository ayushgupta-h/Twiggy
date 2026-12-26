import { describe, expect, it } from "vitest";
import { parseHinglishIntent } from "@/src/domain/hinglish";
import {
  detectWakeWord,
  transliterateDevanagariToRoman,
} from "@/src/domain/transliterate";

describe("Devanagari to Romanized Hinglish transliteration", () => {
  it("converts user Hindi+English sentences into clean English letters with zero Devanagari", () => {
    const s1 = transliterateDevanagariToRoman(
      "अच्छा अभी ना मैं बेंगलुरु में हूं तुम्हारा लोकेशन चेंज करो और बेंगलुरु कर दो",
    );
    expect(s1).not.toMatch(/[\u0900-\u097F]/);
    expect(s1.toLowerCase()).toContain("achha");
    expect(s1.toLowerCase()).toContain("bengaluru");
    expect(s1.toLowerCase()).toContain("location change karo");
    expect(s1.toLowerCase()).toContain("kar do");

    const parsed1 = parseHinglishIntent(s1);
    expect(parsed1.requestedCity).toBe("Bengaluru");
    expect(parsed1.isCityChangeIntent).toBe(true);

    const s2 = transliterateDevanagariToRoman(
      "मुझे पनीर बिरयानी खानी है मेरा बजट है 500 रुपए और मेक इट",
    );
    expect(s2).not.toMatch(/[\u0900-\u097F]/);
    expect(s2.toLowerCase()).toContain("paneer biryani");
    expect(s2.toLowerCase()).toContain("budget");
    expect(s2).toContain("500");
    expect(s2.toLowerCase()).toContain("rupees");

    const parsed2 = parseHinglishIntent(s2);
    expect(parsed2.maxPrice).toBe(500);
  });

  it("leaves already-Romanized English/Hinglish text unchanged", () => {
    const input = "Order Paneer Biryani under 350 rupees";
    expect(transliterateDevanagariToRoman(input)).toBe(input);
  });
});

describe("Hey Twiggy wake-word detection", () => {
  it("detects English, phonetic, and Devanagari wake words with optional trailing command", () => {
    expect(detectWakeWord("Hey Twiggy")).toEqual({ matched: true, remainder: "" });
    expect(detectWakeWord("hew twiggy")).toEqual({ matched: true, remainder: "" });
    expect(detectWakeWord("हे ट्विगी")).toEqual({ matched: true, remainder: "" });

    const withCmd = detectWakeWord("Hey Twiggy paneer biryani dikhao");
    expect(withCmd.matched).toBe(true);
    expect(withCmd.remainder.toLowerCase()).toBe("paneer biryani dikhao");

    const devCmd = detectWakeWord("हे ट्विगी दूसरा वाला ऐड करो");
    expect(devCmd.matched).toBe(true);
    expect(devCmd.remainder).not.toMatch(/[\u0900-\u097F]/);
    expect(devCmd.remainder.toLowerCase()).toContain("dusra wala add karo");

    expect(detectWakeWord("paneer biryani dikhao")).toEqual({
      matched: false,
      remainder: "",
    });
  });
});
