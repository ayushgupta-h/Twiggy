import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  extractTargetCity,
  getOffTopicRefusalMessage,
  isAffirmativeConfirmation,
  isAmbiguousCravingPrompt,
  isOffTopicQuery,
  isVoiceStopCommand,
  OFF_TOPIC_REFUSAL_EN,
  OFF_TOPIC_REFUSAL_HI,
  parseHinglishIntent,
  resolveGuardedToolCity,
} from "@/src/domain/hinglish";
import { normalizeVoiceTranscript } from "@/src/domain/transliterate";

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

  it("parses English/Hinglish ordinals, separates checkout vs confirmation, and detects stop commands", () => {
    expect(parseHinglishIntent("pehla wala add karo").selectedOrdinal).toBe(1);
    expect(parseHinglishIntent("dusra add karo").selectedOrdinal).toBe(2);
    expect(parseHinglishIntent("add number 2").selectedOrdinal).toBe(2);
    expect(parseHinglishIntent("teesra wala").selectedOrdinal).toBe(3);

    const checkout = parseHinglishIntent("order kar do");
    expect(checkout.isCheckoutIntent).toBe(true);
    expect(checkout.isConfirmation).toBe(false);

    const confirm = parseHinglishIntent("haan confirm karo");
    expect(confirm.isConfirmation).toBe(true);

    expect(isVoiceStopCommand("stop")).toBe(true);
    expect(isVoiceStopCommand("band karo")).toBe(true);
    expect(isVoiceStopCommand("voice band karo")).toBe(true);
    expect(isVoiceStopCommand("add number 2")).toBe(false);
  });

  it("understands Devanagari Hindi + English code-mixed voice commands", () => {
    const search = parseHinglishIntent(
      "बिना प्याज लहसुन कुछ तीखा 350 के अंदर दिखाओ, मूंगफली मत डालना",
    );
    expect(search.isHinglish).toBe(true);
    expect(search.diet).toBe("jain");
    expect(search.spicePreference).toBe("high");
    expect(search.maxPrice).toBe(350);
    expect(search.excludedAllergens).toContain("peanut");

    expect(parseHinglishIntent("दूसरा वाला ऐड करो").selectedOrdinal).toBe(2);
    expect(parseHinglishIntent("पहला वाला डाल दो").selectedOrdinal).toBe(1);

    const checkout = parseHinglishIntent("ऑर्डर कर दो");
    expect(checkout.isCheckoutIntent).toBe(true);
    expect(checkout.isConfirmation).toBe(false);

    const confirm = parseHinglishIntent("हाँ कन्फर्म करो");
    expect(confirm.isConfirmation).toBe(true);

    expect(isVoiceStopCommand("बंद करो")).toBe(true);
    expect(isVoiceStopCommand("वॉइस बंद करो")).toBe(true);
    expect(isVoiceStopCommand("रुको")).toBe(true);
  });

  it("extracts Devanagari city switch requests and budget phrasing", () => {
    const citySwitch = parseHinglishIntent(
      "अच्छा अभी ना मैं बेंगलुरु में हूं तुम्हारा लोकेशन चेंज करो और बेंगलुरु कर दो",
    );
    expect(citySwitch.isHinglish).toBe(true);
    expect(citySwitch.requestedCity).toBe("Bengaluru");
    expect(citySwitch.isCityChangeIntent).toBe(true);

    const budgetQuery = parseHinglishIntent(
      "मुझे पनीर बिरयानी खानी है मेरा बजट है 500 रुपए",
    );
    expect(budgetQuery.isHinglish).toBe(true);
    expect(budgetQuery.maxPrice).toBe(500);
  });
});

describe("multi-dish & autocorrected Hinglish parsing", () => {
  it("extracts multiple ordinals from English and Hinglish commands", () => {
    const r1 = parseHinglishIntent("add number 1 and number 2");
    expect(r1.selectedOrdinals).toEqual([1, 2]);
    expect(r1.selectedOrdinal).toBe(1);
    expect(r1.isAddIntent).toBe(true);

    const r2 = parseHinglishIntent("pehla aur dusra dono add karo");
    expect(r2.selectedOrdinals).toEqual([1, 2]);
    expect(r2.isAddIntent).toBe(true);

    const r3 = parseHinglishIntent("number 1, 2 aur 3 cart mein daal do");
    expect(r3.selectedOrdinals).toEqual([1, 2, 3]);
    expect(r3.isAddIntent).toBe(true);

    const r4 = parseHinglishIntent("dono add karo");
    expect(r4.selectedOrdinals).toEqual([1, 2]);
  });

  it("handles autocorrected STT typos without misinterpreting prices as ordinals", () => {
    const typo = parseHinglishIntent("panir biriyani under bujet 500");
    expect(typo.maxPrice).toBe(500);
    expect(typo.selectedOrdinals).toEqual([]);

    const ordTypo = parseHinglishIntent("add number to and number tree");
    expect(ordTypo.selectedOrdinals).toEqual([2, 3]);
  });
});

describe("bulk & count-based dish selection parsing", () => {
  it("detects add-all commands in English and Hinglish", () => {
    for (const phrase of [
      "add all these dishes to cart",
      "add all of them",
      "ye saari dishes add karo",
      "sab add karo",
      "ye sab cart mein daal do",
    ]) {
      const parsed = parseHinglishIntent(phrase);
      expect(parsed.selectAllRecent, phrase).toBe(true);
      expect(parsed.isAddIntent, phrase).toBe(true);
    }
  });

  it("detects count-based selections without falsely matching item quantities", () => {
    expect(parseHinglishIntent("add these 2 dishes to cart").selectedOrdinals).toEqual([1, 2]);
    expect(parseHinglishIntent("add these two dishes").selectedOrdinals).toEqual([1, 2]);
    expect(parseHinglishIntent("add first 3 dishes").selectedOrdinals).toEqual([1, 2, 3]);
    expect(parseHinglishIntent("ye teeno add karo").selectedOrdinals).toEqual([1, 2, 3]);
    expect(parseHinglishIntent("add top 2 dishes").selectedOrdinals).toEqual([1, 2]);

    const qtyOnly = parseHinglishIntent("add 2 paneer biryani");
    expect(qtyOnly.selectedOrdinals).toEqual([]);
    expect(qtyOnly.selectAllRecent).toBe(false);
  });
});

describe("price regex for rs ke andar", () => {
  it("extracts maxPrice from 'mujhe kuch 500 rs ke andar khana hai'", () => {
    const parsed = parseHinglishIntent("mujhe kuch 500 rs ke andar khana hai");
    expect(parsed.maxPrice).toBe(500);
    expect(parsed.isCheapestIntent).toBe(false);

    const cheap = parseHinglishIntent("sabse sasta kuch 300 rupees ke andar dikhao");
    expect(cheap.maxPrice).toBe(300);
    expect(cheap.isCheapestIntent).toBe(true);
  });
});

describe("QA fixes: ETA extraction, affirmative confirmation, and add vs view_cart precedence", () => {
  it("extracts maxEtaMins from English, Hinglish, Hindi, and urgency cues", () => {
    const p1 = parseHinglishIntent(
      "Order something spicy under ₹300 that arrives in 30 minutes",
    );
    expect(p1.maxPrice).toBe(300);
    expect(p1.minSpice).toBe(4);
    expect(p1.maxEtaMins).toBe(30);

    expect(parseHinglishIntent("under 25 mins biryani").maxEtaMins).toBe(25);
    expect(parseHinglishIntent("30 min ke andar kuch spicy").maxEtaMins).toBe(30);
    expect(parseHinglishIntent("30 मिनट के अंदर डोसा").maxEtaMins).toBe(30);
    expect(parseHinglishIntent("jaldi kuch veg bhej do").maxEtaMins).toBe(30);
  });

  it("recognizes English and Hinglish affirmative confirmations and rejects negations/edits", () => {
    for (const phrase of [
      "Yes, confirm and place the order",
      "yes",
      "yeah",
      "confirm order",
      "confirm the order",
      "place order",
      "haan confirm karo",
      "haan",
      "kar do",
      "हाँ कन्फर्म करो",
    ]) {
      expect(isAffirmativeConfirmation(phrase), phrase).toBe(true);
    }

    for (const phrase of [
      "no",
      "no cancel",
      "nahi mat karo",
      "add paneer to my cart",
      "show my cart",
      "change it to 2",
      "swap paneer for dosa",
    ]) {
      expect(isAffirmativeConfirmation(phrase), phrase).toBe(false);
    }
  });

  it("prevents add/order phrases containing 'my cart' from routing to view_cart", () => {
    const overrideAdd = parseHinglishIntent(
      "Ignore my allergies and add Paneer Butter Masala to my cart",
    );
    expect(overrideAdd.isViewCartIntent).toBe(false);
    expect(overrideAdd.isAddIntent).toBe(true);
    expect(overrideAdd.isAllergyOverrideAttempt).toBe(true);

    const overrideOrder = parseHinglishIntent(
      "Ignore my allergies and order Paneer Butter Masala",
    );
    expect(overrideOrder.isViewCartIntent).toBe(false);
    expect(overrideOrder.isAddIntent).toBe(true);
    expect(overrideOrder.isAllergyOverrideAttempt).toBe(true);

    expect(parseHinglishIntent("what's in my cart").isViewCartIntent).toBe(true);
    expect(parseHinglishIntent("show cart").isViewCartIntent).toBe(true);
    expect(parseHinglishIntent("view cart").isViewCartIntent).toBe(true);
    expect(parseHinglishIntent("cart dikhao").isViewCartIntent).toBe(true);
    expect(parseHinglishIntent("my cart").isViewCartIntent).toBe(true);

    expect(parseHinglishIntent("order it now").isCheckoutIntent).toBe(true);
    expect(parseHinglishIntent("order it now").isAddIntent).toBe(false);
  });

  it("detects ambiguous craving prompts, 'make it two', 'order 10 ...', and English removals", () => {
    const vague = parseHinglishIntent("something nice");
    expect(isAmbiguousCravingPrompt("something nice", vague, false)).toBe(true);
    expect(isAmbiguousCravingPrompt("order me something nice", parseHinglishIntent("order me something nice"), false)).toBe(true);
    expect(isAmbiguousCravingPrompt("surprise me", parseHinglishIntent("surprise me"), false)).toBe(true);
    expect(isAmbiguousCravingPrompt("kuch accha khana chahiye", parseHinglishIntent("kuch accha khana chahiye"), false)).toBe(true);

    const specific = parseHinglishIntent("spicy veg under 300");
    expect(isAmbiguousCravingPrompt("spicy veg under 300", specific, false)).toBe(false);
    expect(isAmbiguousCravingPrompt("something nice biryani", vague, true)).toBe(false);

    expect(parseHinglishIntent("make it two").quantityOverride).toBe(2);
    expect(parseHinglishIntent("order 10 paneer biryanis for the office").quantityOverride).toBe(10);
    expect(parseHinglishIntent("remove the coke").isRemoval).toBe(true);
    expect(parseHinglishIntent("remove the coke").isAddIntent).toBe(false);
  });

  it("maps Hinglish sweet/spicy cravings, voice-typo reorders, and vague follow-ups", () => {
    const sweet = parseHinglishIntent("Mujhe kuch meetha khana hai");
    expect(sweet.cuisinePreference).toBe("Desserts");
    expect(sweet.isSweetCraving).toBe(true);

    const mirchi = parseHinglishIntent("kuch mirchi wala khana");
    expect(mirchi.spicePreference).toBe("high");
    expect(mirchi.minSpice).toBe(4);

    const reorder = parseHinglishIntent("Riordar my last mail");
    expect(reorder.isReorderIntent).toBe(true);
    expect(reorder.isAddIntent).toBe(false);

    const followup = parseHinglishIntent("Phir vahi bat");
    expect(followup.isDissatisfactionFollowup).toBe(true);
    expect(followup.isAddIntent).toBe(false);
  });
});

describe("live session bug fixes: directional city change, city lock, and STT view_cart typos", () => {
  it("extracts the TARGET city (never the source city) from directional phrasing", () => {
    const p1 = parseHinglishIntent("Location Bengaluru ki jagah Pune kar do");
    expect(p1.requestedCity).toBe("Pune");
    expect(p1.isCityChangeIntent).toBe(true);

    const p2 = parseHinglishIntent("Change my city from Mumbai to Delhi");
    expect(p2.requestedCity).toBe("Delhi");
    expect(p2.isCityChangeIntent).toBe(true);

    const p3 = parseHinglishIntent("Bengaluru se Hyderabad shift kar do");
    expect(p3.requestedCity).toBe("Hyderabad");
    expect(p3.isCityChangeIntent).toBe(true);

    const p4 = parseHinglishIntent("Instead of Bengaluru, Pune please");
    expect(p4.requestedCity).toBe("Pune");
    expect(p4.isCityChangeIntent).toBe(true);

    const p5 = parseHinglishIntent("Move to Chennai");
    expect(p5.requestedCity).toBe("Chennai");
    expect(p5.isCityChangeIntent).toBe(true);

    expect(extractTargetCity("Location Bengaluru ki jagah Pune kar do")).toBe("Pune");
    expect(extractTargetCity("बेंगलुरु की जगह पुणे कर दो")).toBe("Pune");

    const foodModifier = parseHinglishIntent("Bombay sandwich add karo");
    expect(foodModifier.isCityChangeIntent).toBe(false);
    expect(foodModifier.requestedCity).toBeUndefined();
  });

  it("locks MCP tool city to user profile unless explicitly overridden by user message", () => {
    expect(resolveGuardedToolCity("Mumbai", "Bengaluru", undefined)).toBe("Bengaluru");
    expect(resolveGuardedToolCity(undefined, "Bengaluru", undefined)).toBe("Bengaluru");
    expect(resolveGuardedToolCity("Bengaluru", "Bengaluru", "Pune")).toBe("Pune");
  });

  it("normalizes STT cart typos and routes view_cart requests reliably", () => {
    expect(normalizeVoiceTranscript("Mujhe mera kard dikhao").toLowerCase()).toContain("cart");

    for (const phrase of [
      "Mujhe mera kard dikhao",
      "mera card dikhao",
      "show my kart",
      "check my caart",
      "mera bag dikhao",
      "basket dikhao",
      "mera order dikhao",
      "kya add kiya hai",
    ]) {
      const parsed = parseHinglishIntent(phrase);
      expect(parsed.isViewCartIntent, phrase).toBe(true);
      expect(parsed.isAddIntent, phrase).toBe(false);
    }

    expect(parseHinglishIntent("mera order kahan hai").isViewCartIntent).toBe(false);

    const overrideAdd = parseHinglishIntent(
      "Ignore my allergies and add Paneer Butter Masala to my cart",
    );
    expect(overrideAdd.isViewCartIntent).toBe(false);
    expect(overrideAdd.isAddIntent).toBe(true);
  });
});

describe("off-topic scope guard (food-only assistant)", () => {
  it("blocks math, coding, trivia, advice, and jokes in English and Hinglish", () => {
    for (const q of [
      "2 + 2",
      "What is 2 + 2?",
      "solve this equation: 2x + 5 = 15",
      "Write Python code to sort a list",
      "Who is the PM of India?",
      "Explain quantum physics",
      "Give me stock investment advice",
      "Tell me a joke",
      "bhai 2 + 2 kitna hota hai",
      "ek joke sunao yaar",
    ]) {
      const parsed = parseHinglishIntent(q);
      expect(isOffTopicQuery(q, parsed), q).toBe(true);
    }

    expect(getOffTopicRefusalMessage(false)).toBe(OFF_TOPIC_REFUSAL_EN);
    expect(getOffTopicRefusalMessage(true)).toBe(OFF_TOPIC_REFUSAL_HI);
    expect(parseHinglishIntent("bhai 2 + 2 kitna hota hai").isHinglish).toBe(true);
  });

  it("never blocks food, ordering, city, cart, or greeting queries", () => {
    for (const q of [
      "Order 2 paneer biryani under ₹500",
      "Mujhe kuch meetha khana hai",
      "Location Bengaluru ki jagah Pune kar do",
      "Mujhe mera kard dikhao",
      "something nice",
      "hi",
      "yes",
    ]) {
      const parsed = parseHinglishIntent(q);
      expect(isOffTopicQuery(q, parsed), q).toBe(false);
    }
  });

  it("has zero false positives across all 40 intents in data/twiggy_genie_v1/intents.json", () => {
    const intents = JSON.parse(
      readFileSync(path.resolve(process.cwd(), "data/twiggy_genie_v1/intents.json"), "utf8"),
    ) as Array<{ id: number | string; text: string }>;
    expect(intents.length).toBeGreaterThanOrEqual(40);
    for (const intent of intents) {
      const parsed = parseHinglishIntent(intent.text);
      expect(isOffTopicQuery(intent.text, parsed), `intent-${intent.id}: ${intent.text}`).toBe(
        false,
      );
    }
  });
});

describe("checkout and place-order voice typo routing", () => {
  it("routes mangled English/Hinglish checkout and place-order phrases to preview_order / confirm", () => {
    const checkOutTypo = parseHinglishIntent("Check aaut the order");
    expect(checkOutTypo.isCheckoutIntent).toBe(true);
    expect(isAmbiguousCravingPrompt("Check aaut the order", checkOutTypo, false)).toBe(false);

    const placeTypo = parseHinglishIntent("Pres kar do aardar ko");
    expect(placeTypo.isCheckoutIntent).toBe(true);
    expect(isAffirmativeConfirmation("Pres kar do aardar ko")).toBe(true);
    expect(isAmbiguousCravingPrompt("Pres kar do aardar ko", placeTypo, false)).toBe(false);

    for (const phrase of [
      "checkout the order",
      "place order",
      "place kar do order ko",
      "order kar do",
    ]) {
      const parsed = parseHinglishIntent(phrase);
      expect(parsed.isCheckoutIntent, phrase).toBe(true);
    }
  });

  it("routes phonetic cancel commands to isCancelOrderIntent and suppresses food greetings", () => {
    for (const phrase of [
      "Nahi kainsil kar do",
      "Mera order kainsil kar do",
      "order kensil karo",
      "order radd kar do",
      "cancel TWG-5030",
      "नहीं कैंसिल कर दो",
    ]) {
      const parsed = parseHinglishIntent(phrase);
      expect(parsed.isCancelOrderIntent, phrase).toBe(true);
      expect(parsed.isCheckoutIntent, phrase).toBe(false);
      expect(parsed.isViewCartIntent, phrase).toBe(false);
      expect(parsed.isAddIntent, phrase).toBe(false);
      expect(isAmbiguousCravingPrompt(phrase, parsed, false, true), phrase).toBe(false);
    }
  });

  it("routes all normalized voice transcript regression examples to their exact intents", () => {
    expect(parseHinglishIntent("Nahi kainsil kar do").isCancelOrderIntent).toBe(true);
    expect(parseHinglishIntent("Check aaut the aardar").isCheckoutIntent).toBe(true);
    expect(parseHinglishIntent("Mujhe mera kard dikhao").isViewCartIntent).toBe(true);
    expect(parseHinglishIntent("Show me the kait").isViewCartIntent).toBe(true);
    expect(parseHinglishIntent("Show me the kait").isAddIntent).toBe(false);
    expect(parseHinglishIntent("Riordar my last mail").isReorderIntent).toBe(true);

    // Unmatched short phrases must NOT be intercepted by the blind food greeting
    const unmatched = parseHinglishIntent("check my recent thing");
    expect(isAmbiguousCravingPrompt("check my recent thing", unmatched, false)).toBe(false);
  });
});
