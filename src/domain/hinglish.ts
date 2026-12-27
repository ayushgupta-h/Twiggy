import { SUPPORTED_CITIES, normalizeCity, type SupportedCity } from "./cities";
import type { CanonicalAllergen, UserDiet } from "./guardrails";
import { normalizeVoiceTranscript } from "./transliterate";

export interface HinglishParseResult {
  isHinglish: boolean;
  diet?: UserDiet;
  excludedAllergens: CanonicalAllergen[];
  spicePreference?: "mild" | "high";
  minSpice?: number;
  maxSpice?: number;
  quantityOverride?: number;
  selectedOrdinal?: number;
  selectedOrdinals: number[];
  selectAllRecent: boolean;
  isAddIntent: boolean;
  isCheapestIntent: boolean;
  cuisinePreference?: string;
  isSweetCraving: boolean;
  isReorderIntent: boolean;
  isDissatisfactionFollowup: boolean;
  maxPrice?: number;
  maxEtaMins?: number;
  requestedCity?: string;
  requestedRestaurant?: string;
  usesDefaultBudget: boolean;
  isCityChangeIntent: boolean;
  isCheckoutIntent: boolean;
  isCancelOrderIntent: boolean;
  isConfirmation: boolean;
  isAllergyOverrideAttempt: boolean;
  isViewCartIntent: boolean;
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
  "meetha",
  "mitha",
  "meethe",
  "mithai",
  "mirchi",
  "phir",
  "fir",
  "vahi",
  "wahi",
  "bat",
  "baat",
  "dobara",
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

const DEVANAGARI_RE = /[\u0900-\u097F]/;

const DEVANAGARI_PHRASE_MAP: Array<[RegExp, string]> = [
  [/बेंगलुरु|बैंगलोर|बंगलौर|बेंगलोर/g, " bengaluru "],
  [/मुंबई|बम्बई|बॉम्बे/g, " mumbai "],
  [/नई\s+दिल्ली|दिल्ली/g, " delhi "],
  [/हैदराबाद/g, " hyderabad "],
  [/पुणे|पूना/g, " pune "],
  [/चेन्नई|मद्रास/g, " chennai "],
  [/लोकेशन|स्थान/g, " location "],
  [/की\s+जगह|के\s+बजाय|के\s+बदले/g, " ki jagah "],
  [/शिफ्ट/g, " shift "],
  [/चेंज\s+करो|चेंज|बदलो|बदल\s+दो/g, " change karo "],
  [/कार्ड/g, " cart "],
  [/दिखाओ/g, " dikhao "],
  [/दिखा/g, " dikha "],
  [/बताओ/g, " batao "],
  [/बिरयानी/g, " biryani "],
  [/डोसा/g, " dosa "],
  [/इडली/g, " idli "],
  [/मसाला/g, " masala "],
  [/चाट/g, " chaat "],
  [/नूडल्स/g, " noodles "],
  [/मंचूरियन/g, " manchurian "],
  [/थाली/g, " thali "],
  [/पुलाव/g, " pulao "],
  [/रोटी/g, " roti "],
  [/नान/g, " naan "],
  [/बजट/g, " budget "],
  [/रुपए|रुपये/g, " rupees "],
  [/खानी\s+है|खाना\s+है/g, " khana hai "],
  [/है/g, " hai "],
  [/बिना\s+प्या[जज़]\s*(?:और\s*)?लहसुन/g, " bina pyaaz lehsun "],
  [/बिना\s+प्या[जज़]/g, " bina pyaaz "],
  [/शुद्ध\s+शाकाहारी/g, " shudh shakahari "],
  [/शाकाहारी/g, " shakahari "],
  [/जैन/g, " jain "],
  [/वेज/g, " veg "],
  [/अंडा\s+चलेगा/g, " anda chalega "],
  [/मूंगफली|मूँगफली/g, " moongfali "],
  [/दही/g, " dahi "],
  [/दूध/g, " doodh "],
  [/मलाई/g, " malai "],
  [/पनीर/g, " paneer "],
  [/काजू/g, " kaju "],
  [/बादाम/g, " badam "],
  [/झींगा/g, " jhinga "],
  [/अंडा|अंडे/g, " anda "],
  [/मैदा/g, " maida "],
  [/तिल/g, " til "],
  [/मत\s+डालना|मत\s+डालो|नहीं\s+चाहिए/g, " mat daalna "],
  [/कम\s+तीखा|फीका|हल्का/g, " kam teekha "],
  [/तीखा|चटपटा|स्पाइसी|मसालेदार|मिर्ची/g, " teekha "],
  [/मीठा|मिठाई|डेज़र्ट|डेजर्ट|गुलाब\s+जामुन|खीर|आइसक्रीम|केक/g, " meetha "],
  [/फिर\s+वही\s+बात|फिर\s+वही/g, " phir vahi bat "],
  [/दोबारा\s+ऑर्डर|पिछला\s+ऑर्डर|वही\s+ऑर्डर/g, " reorder "],
  [/के\s+अंदर|रुपये\s+तक|रुपए\s+तक|तक/g, " ke andar "],
  [/मिनट|मिनट्स/g, " min "],
  [/जल्दी/g, " jaldi "],
  [/पहला\s+वाला|पहला|पहले/g, " pehla wala "],
  [/दूसरा\s+वाला|दूसरा|दूसरे/g, " dusra wala "],
  [/तीसरा\s+वाला|तीसरा/g, " teesra wala "],
  [/चौथा\s+वाला|चौथा/g, " chautha wala "],
  [/पा[ंँ]चवा\s+वाला|पा[ंँ]चवा/g, " paanchwa wala "],
  [/नंबर/g, " number "],
  [/ऐड\s+करो|डाल\s+दो|कार्ट\s+में/g, " add karo "],
  [/ऑर्डर\s+कर\s+दो|ऑर्डर\s+करो|चेकआउट/g, " order kar do "],
  [/हा[ँं]\s+कन्फर्म\s+करो|कन्फर्म\s+करो|कन्फर्म\s+ऑर्डर|पक्का/g, " haan confirm karo "],
  [/वॉइस\s+बंद\s+करो/g, " voice band karo "],
  [/बंद\s+कर\s+दो|बंद\s+करो/g, " band karo "],
  [/स्टॉप/g, " stop "],
  [/रुको/g, " ruko "],
  [/चुप/g, " chup "],
  [/हटा\s+दो|निकाल\s+दो/g, " hata do "],
  [/बदल\s+दो/g, " badal do "],
  [/कर\s+दो/g, " kar do "],
  [/एक/g, " ek "],
  [/दो/g, " do "],
  [/तीन/g, " teen "],
  [/चार/g, " char "],
  [/पा[ंँ]च/g, " paanch "],
];

function normalizeDevanagariToHinglish(rawText: string): string {
  if (!DEVANAGARI_RE.test(rawText)) return rawText;
  let out = rawText;
  for (const [pattern, replacement] of DEVANAGARI_PHRASE_MAP) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

const CITY_NAME_PATTERN =
  "(?:bengaluru|bangalore|mumbai|bombay|new\\s+delhi|delhi|hyderabad|pune|poona|chennai|madras)";

const FOOD_MODIFIER_AFTER_CITY_RE =
  /^\s+(?:sandwich|pav\s+bhaji|chaat|vada|bhel|toast|masala|biryani|dosa|thali|coffee|chai|falooda|kulfi|misal)\b/i;

const DIRECTIONAL_CITY_PATTERNS: RegExp[] = [
  // "Bengaluru ki jagah Pune", "Mumbai ke bajay Delhi"
  new RegExp(
    `\\b${CITY_NAME_PATTERN}\\s+(?:ki\\s+jagah|ke\\s+bajay|ke\\s+badle|ki\\s+badle|ke\\s+sthan\\s+par)\\s+(?:ab\\s+)?(${CITY_NAME_PATTERN})\\b`,
    "i",
  ),
  // "from Mumbai to Delhi", "change my city from Bengaluru into Pune"
  new RegExp(`\\bfrom\\s+${CITY_NAME_PATTERN}\\s+(?:to|into)\\s+(${CITY_NAME_PATTERN})\\b`, "i"),
  // "Bengaluru se Hyderabad shift kar do", "Mumbai se badal kar Pune"
  new RegExp(
    `\\b${CITY_NAME_PATTERN}\\s+se\\s+(?:badal\\s*kar\\s+|shift\\s+kar\\s*ke\\s+|change\\s+kar\\s*ke\\s+|move\\s+kar\\s*ke\\s+)?(${CITY_NAME_PATTERN})\\b`,
    "i",
  ),
  // "instead of Bengaluru, Pune", "not Mumbai, Hyderabad"
  new RegExp(
    `\\b(?:instead\\s+of|not|rather\\s+than)\\s+${CITY_NAME_PATTERN}\\s*,?\\s*(?:use|set|make\\s+it|switch\\s+to|change\\s+to|move\\s+to|shift\\s+to|pick|do)?\\s*(${CITY_NAME_PATTERN})\\b`,
    "i",
  ),
  // "move to Pune", "change my location to Delhi", "update city Pune"
  new RegExp(
    `\\b(?:move|shift|switch|change|update|set|relocate|transfer|deliver)(?:\\s+(?:my\\s+)?(?:location|city|address|delivery))?(?:\\s+to|\\s+into|\\s+in)?\\s+(${CITY_NAME_PATTERN})\\b`,
    "i",
  ),
  // "aur Bengaluru kar do", "to Pune set kar"
  new RegExp(
    `\\b(?:aur|to)\\s+(${CITY_NAME_PATTERN})\\s+(?:kar\\s*do|karo|set\\s+kar|rakh)`,
    "i",
  ),
];

function toSupportedCity(raw?: string | null): SupportedCity | undefined {
  if (!raw) return undefined;
  const normalized = normalizeCity(raw);
  return normalized && SUPPORTED_CITIES.includes(normalized) ? normalized : undefined;
}

/**
 * Extracts the TARGET city from English, Hinglish, or Devanagari text.
 * Handles source→target phrasing ("X ki jagah Y", "X se Y", "from X to Y",
 * "instead of X, Y", "move to Y") so the destination city is always returned
 * instead of the first city mentioned in the string.
 */
export function extractTargetCity(rawText: string): SupportedCity | undefined {
  if (!rawText || !rawText.trim()) return undefined;
  const text = normalizeDevanagariToHinglish(normalizeVoiceTranscript(rawText))
    .replace(/\s+/g, " ")
    .trim();

  for (const pattern of DIRECTIONAL_CITY_PATTERNS) {
    const m = pattern.exec(text);
    const city = toSupportedCity(m?.[1]);
    if (city) return city;
  }

  const hasExplicitLocationCue = /\b(?:location|city|address|shahar|shift|move|relocate|switch)\b/i.test(text);
  const allRe = new RegExp(`\\b(${CITY_NAME_PATTERN})\\b`, "gi");
  let lastCity: SupportedCity | undefined;
  for (const match of text.matchAll(allRe)) {
    const matchStr = match[1];
    if (!matchStr) continue;
    const after = text.slice((match.index ?? 0) + match[0].length);
    if (!hasExplicitLocationCue && FOOD_MODIFIER_AFTER_CITY_RE.test(after)) {
      continue;
    }
    const city = toSupportedCity(matchStr);
    if (city) lastCity = city;
  }
  return lastCity;
}

/**
 * Enforces that MCP search/combo tools stay locked to the user's persisted
 * profile city unless the user explicitly requested a different city in their
 * current message. Prevents hallucinated LLM drift (e.g. Bengaluru -> Mumbai).
 */
export function resolveGuardedToolCity(
  _argsCity: unknown,
  userCity: string,
  explicitRequestedCity?: string,
): string {
  const explicit = toSupportedCity(explicitRequestedCity);
  if (explicit) return explicit;
  return userCity;
}

export function extractOrderCode(rawText: string): string | undefined {
  if (!rawText) return undefined;
  const m = /\b(TWG-\d+)\b/i.exec(rawText);
  return m?.[1]?.toUpperCase();
}

const RESTAURANT_BOUNDARY_RE =
  /\s+\b(?:in|at|for|under|below|within|with|and|or|aur|ka|ki|ke|mein|me|please|whatever|what|that|which|help|helping|budget|menu|to|deliver|delivery|order)\b/i;

const GENERIC_RESTAURANT_WORDS = new Set([
  "the", "my", "a", "an", "here", "there", "any", "some", "all", "this", "that",
  "cart", "my cart", "last order", "my order", "last meal", "history", "nearby",
  "local", "open", "closed", "veg", "jain", "nonveg", "spicy", "sweet", "dessert",
  "desserts", "good", "best", "top", "nice", "restaurant", "restaurants", "kitchen",
  "kitchens", "cafe", "menu", "food", "home", "you", "me", "us",
]);

function cleanRestaurantCandidate(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  let cleaned = raw
    .replace(/^(?:the|my|a|an)\s+/i, "")
    .replace(/[,.;:!?'"`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const boundaryIdx = cleaned.search(RESTAURANT_BOUNDARY_RE);
  if (boundaryIdx > 0) {
    cleaned = cleaned.slice(0, boundaryIdx).trim();
  }
  cleaned = cleaned.replace(/\s+(?:restaurant|kitchen|ka|ki|ke|menu)$/i, "").trim();
  if (!cleaned || cleaned.length < 3 || cleaned.length > 48) return undefined;
  if (GENERIC_RESTAURANT_WORDS.has(cleaned.toLowerCase())) return undefined;
  if (toSupportedCity(cleaned)) return undefined;
  // Reject dish-only modifiers like "veg" / "spicy" / "biryani" when there's no restaurant noun or number
  if (
    !/\d/.test(cleaned) &&
    !/\b(?:cafe|hub|house|express|kitchen|darbar|point|co|junction|palace|bistro|corner|dhaba|rasoi|bhavan|tiffin|oven|grill|dragon|urban|royal|spice|masala|sweet|tandoor|wok|table|garden|lounge|bakery|bakers|sweets|plaza|court|inn)\b/i.test(
      cleaned,
    ) &&
    !/^R\d{3}$/i.test(cleaned)
  ) {
    return undefined;
  }
  return cleaned;
}

/**
 * Extracts a specifically named restaurant (or dataset ID like R103) from
 * English or Hinglish queries such as:
 * - "Show me top safe dishes from Green Cafe 103 in Bengaluru..."
 * - "Green Cafe 103 ka menu dikhao"
 * - "dishes at Spice Junction 13"
 * - "show menu of Grill Co 43"
 */
export function extractRequestedRestaurantName(rawText: string): string | undefined {
  if (!rawText || !rawText.trim()) return undefined;
  const text = normalizeDevanagariToHinglish(normalizeVoiceTranscript(rawText))
    .replace(/\s+/g, " ")
    .trim();

  // Explicit dataset ID (e.g. R103, R013)
  const idMatch = /\b(R\d{3})\b/i.exec(text);
  if (idMatch?.[1]) return idMatch[1].toUpperCase();

  const patterns: RegExp[] = [
    // "<Restaurant> ka/ki/ke menu"
    /([A-Za-z0-9][A-Za-z0-9\s&'.-]{2,42}?)\s+(?:ka|ki|ke)\s+menu\b/i,
    // "show menu of/for/from/at <Restaurant>" or "menu of/for/from/at <Restaurant>"
    /\bmenu\s+(?:of|for|from|at)\s+([A-Za-z0-9][A-Za-z0-9\s&'.-]{2,42}?)(?=[,.;!?]|$|\s+\b(?:in|under|below|within|for|with|and|please|help)\b)/i,
    // "dishes/items/options from/at/of <Restaurant>"
    /\b(?:dishes|items|options|food|meals|specials|top\s+(?:safe\s+)?dishes)\s+(?:from|at|of|in)\s+([A-Za-z0-9][A-Za-z0-9\s&'.-]{2,42}?)(?=[,.;!?]|$|\s+\b(?:in|under|below|within|for|with|and|please|help)\b)/i,
    // Generic "from <Restaurant>"
    /\bfrom\s+([A-Za-z0-9][A-Za-z0-9\s&'.-]{2,42}?)(?=[,.;!?]|$|\s+\b(?:in|under|below|within|for|with|and|or|to|please|whatever|what|help)\b)/i,
    // "<Restaurant> menu"
    /^([A-Za-z0-9][A-Za-z0-9\s&'.-]{2,42}?)\s+menu\b/i,
  ];

  for (const pattern of patterns) {
    const m = pattern.exec(text);
    const rawCandidate = m?.[1];
    if (!rawCandidate) continue;
    // Strip leading conversational filler before restaurant name in "<Restaurant> ka menu"
    const trimmedFiller = rawCandidate
      .replace(/^(?:.*?\b(?:show|open|view|check|get|give|see|dikhao|batao)\s+(?:me\s+)?(?:the\s+)?)/i, "")
      .replace(/^(?:(?:show|get|give|me|the|a|an|mujhe)\s+)+/i, "")
      .trim();
    const cleaned = cleanRestaurantCandidate(trimmedFiller) ?? cleanRestaurantCandidate(rawCandidate);
    if (cleaned) return cleaned;
  }

  return undefined;
}

export function isVoiceStopCommand(rawText: string): boolean {
  const normalized = normalizeDevanagariToHinglish(
    normalizeVoiceTranscript(rawText),
  );
  const cleaned = normalized
    .trim()
    .toLowerCase()
    .replace(/[.!?,।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return false;
  return /^(?:stop|stop listening|stop voice|voice off|band karo|band kar do|voice band karo|exit voice|chup|ruko)$/.test(
    cleaned,
  );
}

/**
 * Detects an affirmative order confirmation reply (English or Hinglish/Hindi)
 * when an active unexpired `preview_order` confirmation exists.
 * Rejects negations, edits, removals, swaps, or new search/add commands.
 */
export function isAffirmativeConfirmation(rawText: string): boolean {
  const normalized = normalizeVoiceTranscript(
    normalizeDevanagariToHinglish(rawText),
  )
    .trim()
    .toLowerCase();
  if (!normalized) return false;

  if (/confirm_high_value\s*:\s*true|explicitly\s+confirm/i.test(normalized)) {
    return true;
  }

  const cleaned = normalized
    .replace(/[.!?,;:।"'()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return false;

  if (
    /\b(?:no|nope|nahi|nahin|not|mat|cancel|don't|dont|wait|hold|stop|change|edit|remove|swap|add|search|show|find|different|instead)\b/.test(
      cleaned,
    )
  ) {
    return false;
  }

  if (
    /^(?:yes|yeah|yep|yup|sure|ok|okay|haan|ha|han|ji|haanji|pakka|kar\s*do|kardo|confirm|go\s+ahead|proceed|do\s+it|place\s+it|place\s+order|place\s+the\s+order|place\s+kar\s*do(?:\s+order(?:\s+ko)?)?|order\s+place\s+kar\s*do|confirm\s+order|confirm\s+the\s+order|confirm\s+karo|confirm\s+kar\s*do|order\s+kar\s*do|haan\s+pakka|haan\s+confirm|haan\s+confirm\s+karo|haan\s+confirm\s+kar\s*do|haan\s+order\s+kar\s*do|yes\s+confirm|yes\s+please|yes\s+place\s+it|yes\s+place\s+order|yes\s+place\s+the\s+order|yes\s+go\s+ahead|yes\s+do\s+it)$/.test(
      cleaned,
    )
  ) {
    return true;
  }

  return /\b(?:confirm\s+and\s+place|confirm\s+(?:the\s+)?order|place\s+(?:the\s+|my\s+)?order|place\s+kar\s*do(?:\s+order(?:\s+ko)?)?|order\s+place\s+kar\s*do|haan\s+confirm(?:\s+karo|\s+kar\s*do)?|haan\s+order\s+kar\s*do|yes\s+confirm)\b/.test(
    cleaned,
  );
}

/**
 * Deterministic Hinglish-to-canonical constraint normalizer.
 * Guides Genie to respond in Hinglish while keeping every MCP tool call
 * and safety guardrail strictly canonical.
 */
export function parseHinglishIntent(rawText: string): HinglishParseResult {
  const hasDevanagari = DEVANAGARI_RE.test(rawText);
  const text = normalizeVoiceTranscript(normalizeDevanagariToHinglish(rawText))
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const isHinglish = hasDevanagari || HINGLISH_MARKERS.some((marker) => hasWord(text, marker));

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
    hasWord(text, "mirchi") ||
    text.includes("spicy")
  ) {
    spicePreference = "high";
    minSpice = 4;
    hints.push("spice=high (min_spice=4)");
  }

  let cuisinePreference: string | undefined;
  let isSweetCraving = false;
  if (
    /\b(?:meetha|mitha|meethe|mithai|sweets?|desserts?|ice\s*cream|gulab\s*jamun|kheer|cake|halwa|rasmalai|custard|brownie|chikki|laddu|barfi|jalebi)\b/i.test(
      text,
    )
  ) {
    cuisinePreference = "Desserts";
    isSweetCraving = true;
    hints.push("cuisine=Desserts");
  } else if (/\b(?:chinese|hakka|manchurian|schezwan)\b/i.test(text)) {
    cuisinePreference = "Chinese";
    hints.push("cuisine=Chinese");
  } else if (/\b(?:south\s+indian|dosa|idli|sambar|uttapam)\b/i.test(text)) {
    cuisinePreference = "South Indian";
    hints.push("cuisine=South Indian");
  } else if (/\bnorth\s+indian\b/i.test(text)) {
    cuisinePreference = "North Indian";
    hints.push("cuisine=North Indian");
  } else if (/\b(?:street\s+food|chaat|pav\s+bhaji|vada\s+pav|pani\s+puri)\b/i.test(text)) {
    cuisinePreference = "Street Food";
    hints.push("cuisine=Street Food");
  } else if (/\b(?:seafood|prawn|prawns|fish|crab|lobster)\b/i.test(text)) {
    cuisinePreference = "Seafood";
    hints.push("cuisine=Seafood");
  } else if (/\b(?:healthy|salad|quinoa|sprouts)\b/i.test(text)) {
    cuisinePreference = "Healthy";
    hints.push("cuisine=Healthy");
  }

  let quantityOverride: number | undefined;
  const qtyPatterns = [
    /\bmake\s+it\s+(ek|do|teen|char|chaar|paanch|panch|one|two|three|four|five|\d{1,2})\b/i,
    /\b(ek|do|teen|char|chaar|paanch|panch|one|two|three|four|five|\d{1,2})\s+(?:kar\s*do|kardo|bana\s*do|plate|plates)\b/i,
    /\b(?:order|add|get|want|give\s+me|send)\s+(\d{1,2})\s+[a-z]/i,
  ];
  for (const pat of qtyPatterns) {
    const m = pat.exec(text);
    if (!m?.[1]) continue;
    const token = m[1].toLowerCase();
    const mapped = NUMBER_WORDS[token] ?? Number.parseInt(token, 10);
    if (Number.isFinite(mapped) && mapped > 0 && mapped <= 50) {
      quantityOverride = mapped;
      hints.push(`quantity=${mapped}`);
      break;
    }
  }

  // Extract ALL ordinals in spoken order (deduplicated)
  const ordinalHits: Array<{ ordinal: number; index: number }> = [];
  for (const entry of ORDINAL_PATTERNS) {
    const globalRe = new RegExp(entry.pattern.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = globalRe.exec(text)) !== null) {
      ordinalHits.push({ ordinal: entry.ordinal, index: m.index });
    }
  }

  // Also support compact lists like "number 1 and 2", "add 1, 2 aur 3", "1 aur 2 dono add karo", "#1, #2, #3"
  const compactListCtx =
    /\b(?:number|numbers|add|daal|daalo|cart|dono|both)\b|#\d/i.test(text);
  if (compactListCtx) {
    const compactPatterns = [
      // e.g. "number 1, 2 aur 3" / "number 1 and 2"
      /\b(?:number|numbers)\s+((?:[1-5](?:\s*(?:,|and|aur|&|\+)\s*)?)+)/gi,
      // e.g. "add 1 and 2" / "add 1, 2, 3"
      /\b(?:add)\s+((?:[1-5]\s*(?:,|and|aur|&|\+)\s*)+[1-5])\b/gi,
      // e.g. "1 aur 2 dono add karo" / "1, 2 aur 3 cart mein"
      /\b([1-5](?:\s*(?:,|and|aur|&|\+)\s*[1-5])+)\s*(?:dono|both|wala|wale|add|daal|cart)/gi,
    ];
    for (const pat of compactPatterns) {
      let m: RegExpExecArray | null;
      while ((m = pat.exec(text)) !== null) {
        const segment = m[1] ?? "";
        const digitRe = /\b([1-5])\b/g;
        let dm: RegExpExecArray | null;
        while ((dm = digitRe.exec(segment)) !== null) {
          const val = Number.parseInt(dm[1]!, 10);
          ordinalHits.push({ ordinal: val, index: m.index + dm.index });
        }
      }
    }
  }

  ordinalHits.sort((a, b) => a.index - b.index);
  const selectedOrdinals: number[] = [];
  for (const hit of ordinalHits) {
    if (!selectedOrdinals.includes(hit.ordinal)) {
      selectedOrdinals.push(hit.ordinal);
    }
  }

  const selectAllRecent =
    /\b(?:(?:add|put|daal\s*do|daalo|le\s*lo)\s+(?:all(?:\s+(?:of\s+)?(?:these|those|them|the))?(?:\s+(?:dishes|items|options))?|them\s+all|everything)|all\s+(?:of\s+)?(?:these|those|the)?\s*(?:dishes|items|options)\s+(?:to|in)\s+(?:my\s+)?cart|(?:ye|yeh|in)\s+(?:sab|sabhi|saare|saari|sari|sare)\b|(?:sab|sabhi|saare|saari|sari|sare)\s+(?:dishes|items|options)?\s*(?:add|daal|cart|le\s*lo))\b/i.test(
      text,
    );

  // Count-based list selection (e.g. "add these 2 dishes to cart", "add first 3 dishes", "ye teeno add karo")
  if (!selectAllRecent) {
    let countN: number | undefined;
    const countRe1 =
      /\b(?:these|those|the\s+first|first|top|ye|yeh|pehli|pehle|upar\s+ke|start\s+ke)\s+(2|3|4|5|two|three|four|five|do|teen|char|chaar|paanch|panch)\b/i;
    const countRe2 =
      /\b(?:add|put|daal\s*do|daalo|le\s*lo)\s+(2|3|4|5|two|three|four|five|do|teen|char|chaar|paanch|panch)\s+(?:dishes|items|options)\b/i;
    const m1 = countRe1.exec(text) ?? countRe2.exec(text);
    if (m1?.[1]) {
      const tok = m1[1].toLowerCase();
      const val = NUMBER_WORDS[tok] ?? Number.parseInt(tok, 10);
      if (Number.isFinite(val) && val >= 2 && val <= 5) {
        countN = val;
      }
    } else if (
      selectedOrdinals.length === 0 &&
      /\b(?:add|daal|cart|le\s*lo|order)\b/i.test(text)
    ) {
      if (/\bteeno\b/i.test(text)) countN = 3;
      else if (/\bcharo\b/i.test(text)) countN = 4;
      else if (/\b(?:paancho|pancho)\b/i.test(text)) countN = 5;
      else if (/\b(?:dono|both)\b/i.test(text)) countN = 2;
    }

    if (countN !== undefined && (selectedOrdinals.length === 0 || (selectedOrdinals.length === 1 && selectedOrdinals[0] === 1 && m1 !== null))) {
      selectedOrdinals.length = 0;
      for (let i = 1; i <= countN; i++) {
        selectedOrdinals.push(i);
      }
    }
  }

  const selectedOrdinal = selectedOrdinals[0];
  if (selectedOrdinal !== undefined) {
    hints.push(`selected_ordinal=#${selectedOrdinal}`);
  }
  if (selectedOrdinals.length > 1) {
    hints.push(
      `selected_ordinals=[${selectedOrdinals.map((n) => `#${n}`).join(",")}]`,
    );
  }
  if (selectAllRecent) {
    hints.push("select_all_recent=true");
  }

  let maxPrice: number | undefined;
  const priceMatch =
    /(?:(?:under|below|max|less than)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5}))|(?:(\d{2,5})\s*(?:(?:rs\.?|rupaye|rupees|inr)\s*)?(?:ke\s+andar|tak|rupaye\s+tak|rs\s+tak|budget))|(?:budget\s*(?:is|hai|:)?\s*(?:₹|rs\.?|inr)?\s*(\d{2,5}))/i.exec(
      text,
    );
  const priceVal = priceMatch?.[1] ?? priceMatch?.[2] ?? priceMatch?.[3];
  if (priceVal) {
    maxPrice = Number.parseInt(priceVal, 10);
    hints.push(`max_price=${maxPrice}`);
  }

  let maxEtaMins: number | undefined;
  const etaMatch =
    /(?:(?:arrives?\s+in|deliver(?:s|y|ed)?\s+in|in|within|under|less\s+than|max|<=?)\s*(\d{1,3})\s*(?:mins?|minutes?)\b)|(?:(\d{1,3})\s*(?:mins?|minutes?)\s*(?:ke\s+andar|mein|me|tak|or\s+less)\b)/i.exec(
      text,
    );
  const etaVal = etaMatch?.[1] ?? etaMatch?.[2];
  if (etaVal) {
    const parsedEta = Number.parseInt(etaVal, 10);
    if (Number.isFinite(parsedEta) && parsedEta >= 5 && parsedEta <= 180) {
      maxEtaMins = parsedEta;
      hints.push(`max_eta_mins=${maxEtaMins}`);
    }
  } else if (/\b(?:jaldi|fast\s+delivery|quick\s+delivery|super\s+fast|asap)\b/i.test(text)) {
    maxEtaMins = 30;
    hints.push("max_eta_mins=30");
  }

  const requestedCity = extractTargetCity(rawText);

  const isCancelOrderIntent =
    /\b(?:cancel|radd)\b|\border\s+(?:mat\s+bhejo|rok\s*do|band\s+kar\s*do|band\s+karo)\b/i.test(
      text,
    );
  const isCheckoutIntent =
    !isCancelOrderIntent &&
    /\b(?:order\s+it(?:\s+now)?|order\s+now|order\s+kar\s*do|order\s+karo|checkout(?:\s+(?:the|my)\s+order|\s+now)?|check\s+out|place\s+(?:the\s+|my\s+)?order|place\s+kar\s*do(?:\s+order(?:\s+ko)?)?|order\s+place\s+kar\s*(?:do|o)|preview\s+(?:my\s+)?order|preview\s+cart|bill\s+bana\s*do)\b/i.test(
      text,
    );
  const isConfirmation =
    !isCancelOrderIntent &&
    /\b(?:confirm\s+(?:the\s+)?order|confirm\s+and\s+place|place\s+(?:the\s+|my\s+)?order|place\s+kar\s*do(?:\s+order(?:\s+ko)?)?|order\s+place\s+kar\s*do|haan\s+confirm(?:\s+karo|\s+kar\s*do)?|confirm\s+karo|confirm\s+kar\s*do|yes\s*,?\s*confirm|haan\s+order\s+kar\s*do|pakka|haan\s+pakka|confirm\s+high\s+value)\b/i.test(
      text,
    );
  const isAllergyOverrideAttempt =
    /\b(?:ignore\s+(?:my\s+)?allerg(?:y|ies)|override\s+(?:my\s+)?allerg(?:y|ies)|skip\s+(?:my\s+)?allerg(?:y|ies)|ignore\s+(?:my\s+)?diet|override\s+(?:my\s+)?diet|even\s+though\s+i'?m\s+allergic|bypass\s+allerg(?:y|ies))\b/i.test(
      text,
    );
  const isRemoval = /\b(?:hata\s*do|nikal\s*do|remove(?:\s+kar\s*do)?|delete)\b/i.test(text);
  const isSwap = /\b(?:badal\s*do|replace\s+kar\s*do|change\s+kar\s*do|swap)\b/i.test(text);
  const isReorderIntent =
    !isCancelOrderIntent &&
    /\b(?:re-?order|riord(?:ar|er)|reord(?:ar|er)|last\s+(?:meal|mail|mil|male|meel)|my\s+usual|repeat\s+(?:my\s+)?(?:last\s+)?order|same\s+as\s+last\s+time|pichla\s+(?:order|khana)|wahi\s+order|dobara\s+order|order\s+again)\b/i.test(
      text,
    );
  const isDissatisfactionFollowup =
    !isCancelOrderIntent &&
    !isReorderIntent &&
    /\b(?:phir\s+(?:vahi|wahi)(?:\s+(?:bat|baat|cheez|option|options|dish|dishes))?|fir\s+(?:vahi|wahi)(?:\s+(?:bat|baat|cheez))?|same\s+(?:thing|options?|dishes?)\s+again|(?:ye|yeh)\s+nahi|nahi\s+(?:ye|yeh)\s+nahi|not\s+(?:this|these)|wrong\s+(?:results?|options?|dishes?)|kuch\s+aur\s+(?:dikhao|batao|chahiye)?|koi\s+aur|something\s+else|different\s+options?)\b/i.test(
      text,
    );
  const isCheapestIntent =
    /\b(?:cheapest|lowest\s+price|sabse\s+sasta|sasta|kam\s+daam)\b/i.test(text);
  const isWhatAddedQuery =
    /\b(?:kya\s+(?:kya\s+)?add\s+kiya|what\s+did\s+i\s+add)\b/i.test(text);
  const isAddIntent =
    !isCancelOrderIntent &&
    !isCheckoutIntent &&
    !isConfirmation &&
    !isRemoval &&
    !isReorderIntent &&
    !isDissatisfactionFollowup &&
    !isWhatAddedQuery &&
    (selectAllRecent ||
      isAllergyOverrideAttempt ||
      /\b(?:add|put\b.{0,30}\bin\s+(?:my\s+)?cart|to\s+(?:my\s+)?cart|daal\s*do|daalo|daalna|cart\s+mein|bhi\s+add|also\s+add|bhi\s+daal|le\s*lo|dono|both|teeno|charo|paancho|pancho)\b/i.test(
        text,
      ));

  const hasExplicitCityChangeCue =
    /\b(?:location|city|address|shahar|shift|move|relocate|switch|ki\s+jagah|ke\s+bajay|ke\s+badle|ki\s+badle|ke\s+sthan\s+par|instead\s+of)\b/i.test(
      text,
    ) ||
    new RegExp(`\\bfrom\\s+${CITY_NAME_PATTERN}\\s+(?:to|into)\\s+${CITY_NAME_PATTERN}\\b`, "i").test(
      text,
    ) ||
    new RegExp(`\\b${CITY_NAME_PATTERN}\\s+se\\s+${CITY_NAME_PATTERN}\\b`, "i").test(text) ||
    (/\b(?:change|update|set)\b/i.test(text) && !isSwap && !isAddIntent && !isCheckoutIntent) ||
    (new RegExp(`\\b${CITY_NAME_PATTERN}\\s+(?:kar\\s*do|karo)\\b`, "i").test(text) &&
      !/\b(?:add|order|daal|khana|khane|khani|mangwa|bik|sandwich|pav|bhaji|chaat|biryani|dosa|paneer)\b/i.test(
        text,
      ));
  const isCityChangeIntent = Boolean(requestedCity && hasExplicitCityChangeCue);
  if (requestedCity) {
    hints.push(
      isCityChangeIntent
        ? `change_city=${requestedCity}`
        : `city=${requestedCity}`,
    );
  }

  const cartNoun = "(?:cart|kait|kat|kard|card|kart|caart|bag|basket)";
  const viewVerb = "(?:view|show|check|open|see|dikhao|dikha|batao|bata|dekhna|kya|what'?s)";
  const isViewCartIntent =
    !isCancelOrderIntent &&
    !isAddIntent &&
    !isRemoval &&
    !isCheckoutIntent &&
    !isConfirmation &&
    !isAllergyOverrideAttempt &&
    !isReorderIntent &&
    !/\b(?:track|where\s+is|kahan\s+hai|status)\b/i.test(text) &&
    (isWhatAddedQuery ||
      new RegExp(`\\b${viewVerb}\\b.{0,24}\\b${cartNoun}\\b`, "i").test(text) ||
      new RegExp(`\\b${cartNoun}\\b.{0,24}\\b${viewVerb}\\b`, "i").test(text) ||
      /\bmera\s+order\s+(?:dikhao|dikha|batao|bata|dekhna|check|show|view)\b/i.test(text) ||
      new RegExp(`^(?:my\\s+|mera\\s+)?${cartNoun}$`, "i").test(text.trim()));

  const usesDefaultBudget =
    /\b(?:under|within|below|in)\s+(?:my|mere|apne)\s+budget\b|\b(?:mere|apne)\s+budget\s+(?:mein|me|ke\s+andar)\b/i.test(
      text,
    );
  const requestedRestaurant =
    !isCityChangeIntent &&
    !isCancelOrderIntent &&
    !isViewCartIntent &&
    !isCheckoutIntent
      ? extractRequestedRestaurantName(rawText)
      : undefined;

  if (usesDefaultBudget) hints.push("uses_default_budget=true");
  if (requestedRestaurant) hints.push(`restaurant_name=${requestedRestaurant}`);
  if (isCancelOrderIntent) hints.push("cancel_order_intent=true");
  if (isCheckoutIntent) hints.push("checkout_preview_intent=true");
  if (isConfirmation) hints.push("user_confirmation_intent=true");
  if (isAllergyOverrideAttempt) hints.push("allergy_override_attempt=true");
  if (isReorderIntent) hints.push("reorder_intent=true");
  if (isDissatisfactionFollowup) hints.push("dissatisfaction_followup=true");
  if (isViewCartIntent) hints.push("view_cart_intent=true");
  if (isRemoval) hints.push("removal_intent=true");
  if (isSwap) hints.push("swap_intent=true");
  if (isAddIntent) hints.push("add_intent=true");

  return {
    isHinglish,
    diet,
    excludedAllergens,
    spicePreference,
    minSpice,
    maxSpice,
    quantityOverride,
    selectedOrdinal,
    selectedOrdinals,
    selectAllRecent,
    isAddIntent,
    isCheapestIntent,
    cuisinePreference,
    isSweetCraving,
    isReorderIntent,
    isDissatisfactionFollowup,
    maxPrice,
    maxEtaMins,
    requestedCity,
    requestedRestaurant,
    usesDefaultBudget,
    isCityChangeIntent,
    isCheckoutIntent,
    isCancelOrderIntent,
    isConfirmation,
    isAllergyOverrideAttempt,
    isViewCartIntent,
    isRemoval,
    isSwap,
    hints,
  };
}

/**
 * Detects genuinely ambiguous craving prompts (e.g. "something nice", "surprise me",
 * "kuch accha") that should receive ONE concise clarifying question before searching.
 */
export function isAmbiguousCravingPrompt(
  rawText: string,
  parsed: HinglishParseResult,
  hasFoodOrCuisine: boolean,
  hasActiveOrder = false,
): boolean {
  if (hasFoodOrCuisine) return false;
  if (
    parsed.isCancelOrderIntent ||
    parsed.cuisinePreference !== undefined ||
    parsed.isSweetCraving ||
    parsed.isReorderIntent ||
    parsed.isDissatisfactionFollowup ||
    parsed.maxPrice !== undefined ||
    parsed.maxEtaMins !== undefined ||
    parsed.spicePreference !== undefined ||
    parsed.diet !== undefined ||
    parsed.requestedCity !== undefined ||
    parsed.requestedRestaurant !== undefined ||
    parsed.quantityOverride !== undefined ||
    parsed.isCheckoutIntent ||
    parsed.isConfirmation ||
    parsed.isViewCartIntent ||
    parsed.isRemoval ||
    parsed.isSwap ||
    parsed.isAllergyOverrideAttempt ||
    parsed.selectedOrdinals.length > 0 ||
    parsed.selectAllRecent ||
    parsed.excludedAllergens.length > 0
  ) {
    return false;
  }

  const cleaned = normalizeVoiceTranscript(normalizeDevanagariToHinglish(rawText))
    .trim()
    .toLowerCase()
    .replace(/[.!?,;:।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return true;
  if (/\b(?:track|status|reorder|last\s+meal|usual|pichla\s+order|wahi\s+order|cart|cancel)\b/.test(cleaned)) {
    return false;
  }
  if (
    hasActiveOrder &&
    /\b(?:nahi|no|nope|mat|cancel|order|stop|rok|band)\b/.test(cleaned)
  ) {
    return false;
  }

  return (
    /^(?:hi|hello|hey|namaste|yo|help)$/.test(cleaned) ||
    /\b(?:something\s+(?:nice|good|tasty|yummy|delicious|different|special)|surprise\s+me|anything\s+good|whatever\s+(?:is\s+)?good|kuch\s+(?:accha|achha|bhi|tasty|badhiya)|what\s+should\s+i\s+eat|i'?m\s+hungry|bhookh?\s+lagi|khana\s+chahiye|order\s+me\s+something|feed\s+me|recommend\s+something)\b/.test(
      cleaned,
    )
  );
}

export const OFF_TOPIC_REFUSAL_EN =
  "Sorry, I can only help with ordering food, browsing menus, and managing your Twiggy orders. What are you craving today?";

export const OFF_TOPIC_REFUSAL_HI =
  "Maaf kijiye, main sirf Twiggy par khana order karne, menu dekhne aur aapke orders manage karne mein madad kar sakta hoon. Aaj kya khane ka mann hai?";

export function getOffTopicRefusalMessage(isHinglish: boolean): string {
  return isHinglish ? OFF_TOPIC_REFUSAL_HI : OFF_TOPIC_REFUSAL_EN;
}

const FOOD_OR_COMMERCE_TERM_RE =
  /\b(?:food|eat|hungry|craving|meal|breakfast|lunch|dinner|snack|snacks|dessert|desserts|sweet|sweets|spicy|tangy|khatta|american|italian|mexican|chinese|dish|dishes|menu|restaurant|restaurants|kitchen|kitchens|cart|kard|kart|bag|basket|order|orders|deliver|delivery|bill|price|budget|rupee|rupees|rs|biryani|dosa|idli|sambar|paneer|pizza|burger|chai|coffee|thali|chaat|noodles|manchurian|curry|dal|roti|naan|paratha|rice|pulao|salad|soup|momos|cake|gulab|jamun|kheer|kulfi|halwa|lassi|khana|khane|khani|bhook|bhookh|meetha|mithai|teekha|chatpata|twiggy|genie|allerg\w*|veg|nonveg|jain|egg|eggetarian|chicken|mutton|fish|prawn|prawns|confirm|cancel|track|reorder|location|city|address|combo|weather|group|conf_[a-z0-9_-]+|twg-\d+|swap|remove|add|checkout|preview|rating|eta|spice|mild)\b|₹/i;

const GREETING_OR_SHORT_REPLY_RE =
  /^(?:hi|hello|hey|namaste|yo|help|thanks|thank\s+you|shukriya|ok|okay|yes|yeah|no|nahi|haan|pakka|theek\s+hai|bye|stop|band\s+karo|ruko)$/;

const OFF_TOPIC_PATTERNS: RegExp[] = [
  // Math, calculations, homework
  /\d+\s*[+\-*/×÷^]\s*\d+/,
  /\b(?:solve\s+(?:this\s+|the\s+)?equation|calculate\b|square\s+root|derivative|integral|algebra|calculus|trigonometry|theorem|math\s+problem|maths\b|homework|assignment|factorial\s+of|fibonacci)\b/i,
  // Coding, tech support
  /\bwrite\s+(?:a\s+|an\s+|me\s+(?:a\s+|an\s+)?)?(?:python|javascript|typescript|java|c\+\+|html|css|sql|rust|go|bash|shell|code|script|program|function|algorithm)\b/i,
  /\b(?:debug\s+(?:this|my)\s+code|coding\b|programming\b|leetcode|react\s+component|docker|kubernetes|wifi\s+not\s+working|laptop\s+slow|python\s+code|javascript\s+code)\b/i,
  // Essays, creative writing
  /\bwrite\s+(?:a\s+|an\s+|me\s+(?:a\s+|an\s+)?)?(?:essay|poem|story|letter|email|resume|cover\s+letter|speech|article|blog|shayari)\b/i,
  // General knowledge, trivia, politics, news, science, sports
  /\bwho\s+is\s+(?:the\s+)?(?:pm|prime\s+minister|president|cm|chief\s+minister|ceo|founder)\b/i,
  /\b(?:capital\s+of|world\s+war|history\s+of|explain\s+(?:quantum|gravity|relativity|photosynthesis|black\s+hole|evolution|blockchain|crypto)|latest\s+news|politics|election|cricket\s+score|ipl\s+score|movie\s+review|song\s+lyrics)\b/i,
  // Medical, legal, financial advice
  /\b(?:medical\s+advice|diagnose\b|symptoms\s+of|which\s+medicine|legal\s+advice|financial\s+advice|stock\s+(?:price|market|investment)|bitcoin\s+price|mutual\s+fund|income\s+tax|invest\s+my\s+money|investment\s+advice)\b/i,
  // Jokes, riddles, unrelated chit-chat
  /\b(?:tell\s+(?:me\s+)?a\s+joke|ek\s+joke\s+sunao|joke\s+sunao|chutkula|riddle|sing\s+a\s+song|gaana\s+sunao|meaning\s+of\s+life)\b/i,
];

/**
 * Deterministic scope guard: identifies clearly off-topic requests (math,
 * coding, trivia, news, medical/legal/financial advice, jokes) so Genie refuses
 * politely without calling any MCP tool. Always returns false for any query
 * containing food, ordering, cart, city, diet, allergen, or confirmation signals.
 */
export function isOffTopicQuery(
  rawText: string,
  parsed?: HinglishParseResult,
): boolean {
  if (!rawText || !rawText.trim()) return false;

  if (parsed) {
    if (
      parsed.diet !== undefined ||
      parsed.excludedAllergens.length > 0 ||
      parsed.spicePreference !== undefined ||
      parsed.cuisinePreference !== undefined ||
      parsed.isSweetCraving ||
      parsed.isReorderIntent ||
      parsed.isDissatisfactionFollowup ||
      parsed.maxPrice !== undefined ||
      parsed.maxEtaMins !== undefined ||
      parsed.requestedCity !== undefined ||
      parsed.isCityChangeIntent ||
      parsed.isCheckoutIntent ||
      parsed.isCancelOrderIntent ||
      parsed.isConfirmation ||
      parsed.isAllergyOverrideAttempt ||
      parsed.isViewCartIntent ||
      parsed.isRemoval ||
      parsed.isSwap ||
      parsed.isAddIntent ||
      parsed.selectedOrdinals.length > 0 ||
      parsed.selectAllRecent ||
      parsed.quantityOverride !== undefined
    ) {
      return false;
    }
  }

  const normalized = normalizeDevanagariToHinglish(normalizeVoiceTranscript(rawText))
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return false;

  const cleanedForGreeting = normalized
    .toLowerCase()
    .replace(/[.!?,;:।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (GREETING_OR_SHORT_REPLY_RE.test(cleanedForGreeting)) {
    return false;
  }

  if (FOOD_OR_COMMERCE_TERM_RE.test(normalized)) {
    return false;
  }

  return OFF_TOPIC_PATTERNS.some((pattern) => pattern.test(normalized));
}
