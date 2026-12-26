import { describe, expect, it } from "vitest";
import { isVoiceStopCommand, parseHinglishIntent } from "@/src/domain/hinglish";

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
