import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseHinglishIntent } from "@/src/domain/hinglish";
import {
  autocorrectHinglishTranscript,
  detectBargeIn,
  detectWakeWord,
  fuzzyNormalizeActionTokens,
  fuzzyNormalizeDomainTokens,
  levenshteinDistance,
  normalizeVoiceTranscript,
  phoneticSkeleton,
  pickBestSpeechAlternative,
  PROTECTED_HINDI_WORDS,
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

describe("autocorrectHinglishTranscript & normalizeVoiceTranscript", () => {
  it("fixes common STT/Hinglish spelling mistakes and stutter duplicates", () => {
    expect(
      autocorrectHinglishTranscript(
        "hew twiggy banglore mein panir biriyani aur masala dossa add to card bujet 500 rupes",
      ),
    ).toBe(
      "Hey Twiggy Bengaluru mein paneer biryani aur masala dosa add to cart budget 500 rupees",
    );

    expect(
      autocorrectHinglishTranscript("add number to and number tree paneer paneer"),
    ).toBe("add number 2 and number 3 paneer");

    expect(
      normalizeVoiceTranscript("सुनो मुझे पनिर बिरयानी चाहिये"),
    ).not.toMatch(/[\u0900-\u097F]/);
    expect(
      normalizeVoiceTranscript("सुनो मुझे पनीर बिरयानी चाहिए").toLowerCase(),
    ).toContain("suno");

    expect(autocorrectHinglishTranscript("Riordar my last mail").toLowerCase()).toBe(
      "reorder my last meal",
    );
    expect(autocorrectHinglishTranscript("riorder last mil").toLowerCase()).toBe(
      "reorder last meal",
    );
  });
});

describe("detectBargeIn", () => {
  it("triggers on suno, listen, excuse me, Hindi सुनो, and Hey Twiggy with optional remainder", () => {
    expect(detectBargeIn("suno")).toEqual({ matched: true, remainder: "" });
    expect(detectBargeIn("Suno na number 2 add karo")).toEqual({
      matched: true,
      remainder: "number 2 add karo",
    });
    expect(detectBargeIn("listen")).toEqual({ matched: true, remainder: "" });
    expect(detectBargeIn("listen, add paneer biryani")).toEqual({
      matched: true,
      remainder: "add paneer biryani",
    });
    expect(detectBargeIn("सुनो")).toEqual({ matched: true, remainder: "" });
    expect(detectBargeIn("सुनो दूसरा वाला ऐड करो")).toEqual({
      matched: true,
      remainder: "dusra wala add karo",
    });
    expect(detectBargeIn("hey twiggy")).toEqual({ matched: true, remainder: "" });
    expect(detectBargeIn("sunno")).toEqual({ matched: true, remainder: "" });
    expect(detectBargeIn("लिसन")).toEqual({ matched: true, remainder: "" });
    expect(detectBargeIn("लीसन")).toEqual({ matched: true, remainder: "" });
    expect(detectBargeIn("suno paneer tikka dikhao")).toEqual({
      matched: true,
      remainder: "paneer tikka dikhao",
    });
    expect(detectBargeIn("listen add number 1")).toEqual({
      matched: true,
      remainder: "add number 1",
    });
    expect(detectBargeIn("paneer biryani dikhao")).toEqual({
      matched: false,
      remainder: "",
    });
  });
});

describe("English-in-Devanagari preservation & pickBestSpeechAlternative", () => {
  it("keeps English phrases clean instead of phonetically mangling them", () => {
    expect(normalizeVoiceTranscript("आई वॉन्ट टू ईट गुलाब जामुन")).toBe(
      "I want to eat gulab jamun",
    );
    expect(normalizeVoiceTranscript("आए वॉन्ट टू ईट गुलाब जामुन")).toBe(
      "I want to eat gulab jamun",
    );
    expect(normalizeVoiceTranscript("आय वांट टू ईट गुलाब जामुन")).toBe(
      "I want to eat gulab jamun",
    );
    expect(autocorrectHinglishTranscript("Aae want to eet gulaab jaamun")).toBe(
      "I want to eat gulab jamun",
    );
    expect(normalizeVoiceTranscript("ऐड ऑल दीज़ डिशेज़ टू कार्ट")).toBe(
      "Add all these dishes to cart",
    );
    expect(normalizeVoiceTranscript("ऐड दीज़ टू डिशेज़ टू कार्ट")).toBe(
      "Add these 2 dishes to cart",
    );
  });

  it("prefers clean Latin alternatives over Devanagari phonetic guesses, without picking truncated fragments", () => {
    expect(
      pickBestSpeechAlternative([
        { transcript: "आई वॉन्ट टू ईट गुलाब जामुन" },
        { transcript: "I want to eat gulab jamun" },
      ]),
    ).toBe("I want to eat gulab jamun");

    expect(
      pickBestSpeechAlternative([
        { transcript: "अच्छा अभी ना मैं बेंगलुरु में हूं" },
        { transcript: "Bengaluru" },
      ]),
    ).toBe("अच्छा अभी ना मैं बेंगलुरु में हूं");

    expect(
      pickBestSpeechAlternative([
        { transcript: "I want to eat gulab jamun" },
        { transcript: "आई वॉन्ट टू ईट गुलाब जामुन" },
      ]),
    ).toBe("I want to eat gulab jamun");
  });

  it("restores standard English spelling for checkout/place/order/cuisine while preserving Romanized Hindi", () => {
    expect(normalizeVoiceTranscript("Check aaut the order").toLowerCase()).toBe(
      "checkout the order",
    );
    expect(normalizeVoiceTranscript("Pres kar do aardar ko").toLowerCase()).toBe(
      "place kar do order ko",
    );
    expect(normalizeVoiceTranscript("Amerikan spicy")).toBe("American spicy");
    expect(normalizeVoiceTranscript("Anything tangi")).toBe("Anything tangy");
    expect(normalizeVoiceTranscript("Mujhe kuch meetha aur teekha khana hai")).toBe(
      "Mujhe kuch meetha aur teekha khana hai",
    );
    expect(normalizeVoiceTranscript("kensal my aardar").toLowerCase()).toBe(
      "cancel my order",
    );
    expect(normalizeVoiceTranscript("traik my aardar").toLowerCase()).toBe(
      "track my order",
    );
    expect(normalizeVoiceTranscript("चेक आउट द आर्डर").toLowerCase()).toContain("checkout");
  });

  it("normalizes all phonetic cancel spellings and fuzzy action typos (Levenshtein <= 2) without corrupting food words", () => {
    expect(levenshteinDistance("cancil", "cancel")).toBe(1);
    expect(levenshteinDistance("cancle", "cancel")).toBeLessThanOrEqual(2);
    expect(levenshteinDistance("cancell", "cancel")).toBeLessThanOrEqual(2);

    for (const v of [
      "kainsil",
      "kainsal",
      "kensil",
      "kensal",
      "kansil",
      "kansal",
      "cainsil",
      "radd",
    ]) {
      expect(normalizeVoiceTranscript(`Mera order ${v} kar do`).toLowerCase(), v).toBe(
        "mera order cancel kar do",
      );
    }

    expect(fuzzyNormalizeActionTokens("cancil chekout reordr confrm traek ordir")).toBe(
      "cancel checkout reorder confirm track order",
    );

    // Must never corrupt common food or Hindi words
    expect(
      fuzzyNormalizeActionTokens("chaat char chole butter under meetha teekha khana karo"),
    ).toBe("chaat char chole butter under meetha teekha khana karo");
  });

  it("runs general-purpose phonetic skeleton normalization across the full domain vocabulary while keeping Hindi words intact", () => {
    expect(phoneticSkeleton("cancel")).toBe("kansel");
    expect(phoneticSkeleton("tangi")).toBe(phoneticSkeleton("tangy"));

    // All 5 required regression examples
    expect(normalizeVoiceTranscript("Nahi kainsil kar do")).toBe("Nahi cancel kar do");
    expect(normalizeVoiceTranscript("Check aaut the aardar").toLowerCase()).toBe(
      "checkout the order",
    );
    expect(normalizeVoiceTranscript("Mujhe mera kard dikhao")).toBe("Mujhe mera cart dikhao");
    expect(normalizeVoiceTranscript("Riordar my last mail").toLowerCase()).toBe(
      "reorder my last meal",
    );
    expect(
      normalizeVoiceTranscript("Amerikan tangi aur meetha teekha khana hai").toLowerCase(),
    ).toBe("american tangy aur meetha teekha khana hai");

    // Multi-word phonetic phrases + general skeleton fuzzy matches
    expect(normalizeVoiceTranscript("aed tu kart").toLowerCase()).toBe("add to cart");
    expect(normalizeVoiceTranscript("ples aardar").toLowerCase()).toBe("place order");
    expect(fuzzyNormalizeDomainTokens("rimuv stetas risit spaisi desart")).toBe(
      "remove status receipt spicy dessert",
    );
    expect(fuzzyNormalizeDomainTokens("vejeteryan")).toBe("vegetarian");

    // Never overwrites any Protected Hindi word
    for (const word of PROTECTED_HINDI_WORDS) {
      expect(fuzzyNormalizeDomainTokens(word), `protected:${word}`).toBe(word);
    }

    // Zero corruption of protected Hindi words across all 40 dataset intents
    const intents = JSON.parse(
      readFileSync(path.resolve(process.cwd(), "data/twiggy_genie_v1/intents.json"), "utf8"),
    ) as Array<{ id: number | string; text: string }>;
    for (const intent of intents) {
      const normalized = normalizeVoiceTranscript(intent.text).toLowerCase();
      for (const word of intent.text.toLowerCase().match(/[a-z]+/g) ?? []) {
        if (PROTECTED_HINDI_WORDS.has(word)) {
          expect(normalized, `intent-${intent.id} kept '${word}'`).toContain(word);
        }
      }
    }
  });

  it("collapses ai/aa/a and c/k/q so short typos like 'kait' map cleanly to 'cart'", () => {
    expect(phoneticSkeleton("kait")).toBe("kat");
    expect(phoneticSkeleton("cart")).toBe("kart");
    expect(levenshteinDistance(phoneticSkeleton("kait"), phoneticSkeleton("cart"))).toBe(1);
    expect(phoneticSkeleton("kainsil")).toBe("kansil");
    expect(levenshteinDistance(phoneticSkeleton("kainsil"), phoneticSkeleton("cancel"))).toBe(1);

    expect(normalizeVoiceTranscript("Show me the kait")).toBe("Show me the cart");
    expect(normalizeVoiceTranscript("show me the kat")).toBe("show me the cart");
    expect(normalizeVoiceTranscript("show me the card")).toBe("show me the cart");
    expect(normalizeVoiceTranscript("mera kart dikhao")).toBe("mera cart dikhao");
    expect(normalizeVoiceTranscript("check my caart")).toBe("check my cart");
  });
});
