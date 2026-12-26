import type { CanonicalAllergen, UserDiet } from "./guardrails";

export interface HinglishParseResult {
  isHinglish: boolean;
  diet?: UserDiet;
  excludedAllergens: CanonicalAllergen[];
  spicePreference?: "mild" | "high";
  minSpice?: number;
  maxSpice?: number;
  quantityOverride?: number;
  selectedOrdinal?: number;
  maxPrice?: number;
  isCheckoutIntent: boolean;
  isConfirmation: boolean;
  isRemoval: boolean;
  isSwap: boolean;
  hints: string[];
}

const HINGLISH_MARKERS = [
  "bhai",
  "yaar",
  "kuch",
  "chahiye",
  "kar do",
  "kardo",
  "mangwa",
  "bina",
  "pyaaz",
  "lehsun",
  "shudh",
  "shakahari",
  "anda",
  "chalega",
  "teekha",
  "chatpata",
  "masaledar",
  "feeka",
  "halka",
  "moongfali",
  "singdana",
  "doodh",
  "malai",
  "dahi",
  "kaju",
  "badam",
  "jhinga",
  "haan",
  "pakka",
  "theek hai",
  "hata do",
  "nikal do",
  "badal do",
  "kitne",
  "sasta",
  "mehenga",
  "bhook",
  "bhookh",
  "khana",
  "khila",
  "nashta",
  "baje",
  "ke andar",
  "tak",
  "wala",
  "wali",
  "mein",
  "mera",
  "meri",
  "nahi",
  "mat",
  "do plate",
  "ek plate",
];

const NUMBER_WORDS: Record<string, number> = {
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
};

const ALLERGEN_PATTERNS: Array<{ allergen: CanonicalAllergen; terms: string[] }> = [
  { allergen: "peanut", terms: ["moongfali", "mungfali", "singdana", "peanut", "peanuts"] },
  { allergen: "dairy", terms: ["doodh", "malai", "dahi", "ghee", "makhan", "paneer", "dairy", "milk"] },
  { allergen: "tree_nut", terms: ["kaju", "badam", "akhrot", "pista", "nuts", "tree nut", "cashew", "almond"] },
  { allergen: "shellfish", terms: ["jhinga", "kekda", "prawn", "prawns", "crab", "shellfish"] },
  { allergen: "egg", terms: ["anda", "ande", "egg", "eggs"] },
  { allergen: "gluten", terms: ["maida", "gehu", "gluten", "wheat"] },
  { allergen: "soy", terms: ["soya", "soy"] },
  { allergen: "sesame", terms: ["til", "sesame"] },
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWord(text: string, term: string): boolean {
  return new RegExp(`\\b${escapeRegExp(term)}\\b`, "i").test(text);
}

const ORDINAL_PATTERNS: Array<{ ordinal: number; pattern: RegExp }> = [
  {
    ordinal: 1,
    pattern: /\b(?:pehla\s+wala|pehla|pehle|ek\s+number|number\s*(?:one|1)|1st|first)\b|#1\b/i,
  },
  {
    ordinal: 2,
    pattern: /\b(?:dusra\s+wala|doosra\s+wala|dusra|doosra|do\s+number|number\s*(?:two|2)|2nd|second)\b|#2\b/i,
  },
  {
    ordinal: 3,
    pattern: /\b(?:teesra\s+wala|tisra\s+wala|teesra|tisra|teen\s+number|number\s*(?:three|3)|3rd|third)\b|#3\b/i,
  },
  {
    ordinal: 4,
    pattern: /\b(?:chautha\s+wala|chautha|char\s+number|number\s*(?:four|4)|4th|fourth)\b|#4\b/i,
  },
  {
    ordinal: 5,
    pattern: /\b(?:paanchwa\s+wala|panchwa\s+wala|paanchwa|panchwa|paanch\s+number|number\s*(?:five|5)|5th|fifth)\b|#5\b/i,
  },
];

export function isVoiceStopCommand(rawText: string): boolean {
  const cleaned = rawText
    .trim()
    .toLowerCase()
    .replace(/[.!?,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return false;
  return /^(?:stop|stop listening|stop voice|voice off|band karo|band kar do|voice band karo|exit voice|chup|ruko)$/.test(
    cleaned,
  );
}

/**
 * Deterministic Hinglish-to-canonical constraint normalizer.
 * Guides Genie to respond in Hinglish while keeping every MCP tool call
 * and safety guardrail strictly canonical.
 */
export function parseHinglishIntent(rawText: string): HinglishParseResult {
  const text = rawText.trim().toLowerCase().replace(/\s+/g, " ");
  const isHinglish = HINGLISH_MARKERS.some((marker) => hasWord(text, marker));

  let diet: UserDiet | undefined;
  const hints: string[] = [];

  if (
    /bina\s+(?:pyaaz|pyaz)(?:\s+(?:aur|or|and|,)?\s*(?:lehsun|lasan))?/.test(text) ||
    hasWord(text, "jain")
  ) {
    diet = "jain";
    hints.push("diet=jain");
  } else if (text.includes("shudh shakahari") || hasWord(text, "shakahari")) {
    diet = "veg";
    hints.push("diet=veg");
  } else if (text.includes("anda chalega") || text.includes("egg chalega")) {
    diet = "eggetarian";
    hints.push("diet=eggetarian");
  }

  const excludedSet = new Set<CanonicalAllergen>();
  const prefixExclusionRe =
    /\b(?:bina|nahi|mat|no|without|allergic to|allergy|avoid|skip|exclude)\b[^,.!?]*/g;
  // Hindi SOV postfix negation: e.g. "moongfali aur dahi mat daalna"
  const postfixExclusionRe =
    /[^,.!?]*\b(?:mat\s+(?:daalna|dalna|rakhna|bhejna|add)|nahi\s+(?:chahiye|daalna|dalna|lena|khata|khati)|free)\b/g;
  const clauses = [
    ...(text.match(prefixExclusionRe) ?? []),
    ...(text.match(postfixExclusionRe) ?? []),
  ];
  for (const clause of clauses) {
    for (const entry of ALLERGEN_PATTERNS) {
      if (entry.terms.some((term) => hasWord(clause, term))) {
        excludedSet.add(entry.allergen);
      }
    }
  }
  const excludedAllergens = Array.from(excludedSet);
  if (excludedAllergens.length > 0) {
    hints.push(`exclude_allergens=[${excludedAllergens.join(",")}]`);
  }

  let spicePreference: "mild" | "high" | undefined;
  let minSpice: number | undefined;
  let maxSpice: number | undefined;

  if (
    text.includes("kam teekha") ||
    hasWord(text, "feeka") ||
    hasWord(text, "fika") ||
    hasWord(text, "halka") ||
    text.includes("mild") ||
    text.includes("less spicy")
  ) {
    spicePreference = "mild";
    maxSpice = 2;
    hints.push("spice=mild (max_spice=2)");
  } else if (
    hasWord(text, "teekha") ||
    hasWord(text, "tikha") ||
    hasWord(text, "chatpata") ||
    hasWord(text, "masaledar") ||
    text.includes("spicy")
  ) {
    spicePreference = "high";
    minSpice = 4;
    hints.push("spice=high (min_spice=4)");
  }

  let quantityOverride: number | undefined;
  const qtyMatch = /\b(ek|do|teen|char|chaar|paanch|panch|one|two|three|four|five|\d+)\s+(?:kar\s*do|kardo|bana\s*do|plate|plates)\b/i.exec(text);
  if (qtyMatch?.[1]) {
    const token = qtyMatch[1].toLowerCase();
    const mapped = NUMBER_WORDS[token] ?? Number.parseInt(token, 10);
    if (Number.isFinite(mapped) && mapped > 0 && mapped <= 50) {
      quantityOverride = mapped;
      hints.push(`quantity=${mapped}`);
    }
  }

  let selectedOrdinal: number | undefined;
  for (const entry of ORDINAL_PATTERNS) {
    if (entry.pattern.test(text)) {
      selectedOrdinal = entry.ordinal;
      hints.push(`selected_ordinal=#${entry.ordinal}`);
      break;
    }
  }

  let maxPrice: number | undefined;
  const priceMatch =
    /(?:(?:under|below|max|less than)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5}))|(?:(\d{2,5})\s*(?:ke\s+andar|tak|rupaye\s+tak|rs\s+tak|budget))/i.exec(
      text,
    );
  const priceVal = priceMatch?.[1] ?? priceMatch?.[2];
  if (priceVal) {
    maxPrice = Number.parseInt(priceVal, 10);
    hints.push(`max_price=${maxPrice}`);
  }

  const isCheckoutIntent =
    /\b(?:order\s+it|order\s+kar\s*do|checkout|check\s+out|preview\s+order|bill\s+bana\s*do)\b/i.test(
      text,
    );
  const isConfirmation =
    /\b(?:confirm\s+order|haan\s+confirm(?:\s+karo|\s+kar\s*do)?|confirm\s+karo|confirm\s+kar\s*do|yes\s+confirm|haan\s+order\s+kar\s*do|pakka|haan\s+pakka|confirm\s+high\s+value|place\s+order)\b/i.test(
      text,
    );
  const isRemoval = /\b(?:hata\s*do|nikal\s*do|remove\s+kar\s*do|cancel\s+kar\s*do)\b/i.test(text);
  const isSwap = /\b(?:badal\s*do|replace\s+kar\s*do|change\s+kar\s*do|swap)\b/i.test(text);

  if (isCheckoutIntent) hints.push("checkout_preview_intent=true");
  if (isConfirmation) hints.push("user_confirmation_intent=true");
  if (isRemoval) hints.push("removal_intent=true");
  if (isSwap) hints.push("swap_intent=true");

  return {
    isHinglish,
    diet,
    excludedAllergens,
    spicePreference,
    minSpice,
    maxSpice,
    quantityOverride,
    selectedOrdinal,
    maxPrice,
    isCheckoutIntent,
    isConfirmation,
    isRemoval,
    isSwap,
    hints,
  };
}
