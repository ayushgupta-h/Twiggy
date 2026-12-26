export type UserDiet = "veg" | "jain" | "eggetarian" | "nonveg";
export type DishVegType = "veg" | "egg" | "nonveg";

export type CanonicalAllergen =
  | "peanut"
  | "dairy"
  | "tree_nut"
  | "gluten"
  | "soy"
  | "shellfish"
  | "egg"
  | "sesame";

export const CANONICAL_ALLERGENS: readonly CanonicalAllergen[] = [
  "peanut",
  "dairy",
  "tree_nut",
  "gluten",
  "soy",
  "shellfish",
  "egg",
  "sesame",
];

export const HIGH_VALUE_THRESHOLD = 2000;

export function requiresHighValueConfirmation(grandTotal: number): boolean {
  return grandTotal > HIGH_VALUE_THRESHOLD;
}

const DIET_STRICTNESS: Record<UserDiet, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

const DIET_ALIASES: Record<string, UserDiet> = {
  jain: "jain",
  "pure jain": "jain",
  "bina pyaaz lehsun": "jain",
  "no onion garlic": "jain",
  "no onion no garlic": "jain",
  veg: "veg",
  vegetarian: "veg",
  "shudh shakahari": "veg",
  shakahari: "veg",
  "pure veg": "veg",
  egg: "eggetarian",
  eggetarian: "eggetarian",
  ovo: "eggetarian",
  "egg ok": "eggetarian",
  "anda chalega": "eggetarian",
  nonveg: "nonveg",
  "non-veg": "nonveg",
  non_veg: "nonveg",
  "non vegetarian": "nonveg",
  "non-vegetarian": "nonveg",
  "all": "nonveg",
};

export function normalizeDiet(raw: string | null | undefined): UserDiet {
  if (!raw) return "veg";
  const key = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return DIET_ALIASES[key] ?? "veg";
}

/**
 * Normalizes a dish's raw `veg_type` enum from dishes.json (`veg` | `egg` | `nonveg`).
 */
export function normalizeDishVegType(raw: string | null | undefined): DishVegType {
  if (!raw) return "veg";
  const key = raw.trim().toLowerCase();
  if (key === "nonveg" || key === "non-veg" || key === "non_veg") return "nonveg";
  if (key === "egg" || key === "eggetarian") return "egg";
  return "veg";
}

/**
 * Query diet override can only be STRICTER than the user's saved profile diet,
 * never looser.
 */
export function resolveEffectiveDiet(
  profileDiet: UserDiet,
  overrideDiet?: string | null,
): UserDiet {
  if (!overrideDiet) return profileDiet;
  const candidate = normalizeDiet(overrideDiet);
  return DIET_STRICTNESS[candidate] > DIET_STRICTNESS[profileDiet]
    ? candidate
    : profileDiet;
}

/**
 * Canonical allergen synonym dictionary (English + Hinglish + dish-name indicators).
 * Keys match the exact allergen tokens used in data/twiggy_genie_v1/dishes.json
 * plus `sesame`.
 */
export const ALLERGEN_SYNONYMS: Record<CanonicalAllergen, readonly string[]> = {
  peanut: [
    "peanut",
    "peanuts",
    "groundnut",
    "groundnuts",
    "moongfali",
    "mungfali",
    "singdana",
    "chikki",
  ],
  dairy: [
    "dairy",
    "milk",
    "doodh",
    "paneer",
    "ghee",
    "butter",
    "makhan",
    "cream",
    "cheese",
    "curd",
    "dahi",
    "malai",
    "rasmalai",
    "custard",
    "kulfi",
    "lassi",
    "makhani",
    "whey",
    "lactose",
    "yogurt",
    "yoghurt",
    "kheer",
    "rabri",
    "khoya",
    "mawa",
  ],
  tree_nut: [
    "tree_nut",
    "tree_nuts",
    "tree nut",
    "tree nuts",
    "nut",
    "nuts",
    "cashew",
    "cashews",
    "kaju",
    "almond",
    "almonds",
    "badam",
    "walnut",
    "walnuts",
    "akhrot",
    "pistachio",
    "pistachios",
    "pista",
    "hazelnut",
    "pecan",
    "macadamia",
  ],
  gluten: [
    "gluten",
    "wheat",
    "gehu",
    "maida",
    "atta",
    "roti",
    "naan",
    "paratha",
    "kulcha",
    "bhatura",
    "poori",
    "puri",
    "pav",
    "bread",
    "noodles",
    "hakka",
    "pasta",
    "rava",
    "sooji",
    "semolina",
    "barley",
    "rye",
    "gulab jamun",
  ],
  soy: [
    "soy",
    "soya",
    "soybean",
    "soya bean",
    "soy sauce",
    "tofu",
    "edamame",
    "miso",
    "tempeh",
  ],
  shellfish: [
    "shellfish",
    "prawn",
    "prawns",
    "shrimp",
    "shrimps",
    "crab",
    "crabs",
    "lobster",
    "jhinga",
    "kekda",
    "oyster",
    "mussel",
    "clam",
    "scallop",
    "squid",
    "calamari",
  ],
  egg: [
    "egg",
    "eggs",
    "anda",
    "ande",
    "omelette",
    "omelet",
    "bhurji",
    "mayonnaise",
    "mayo",
  ],
  sesame: ["sesame", "til", "tahini", "gingelly"],
};

export const ALLERGEN_SEARCH_CATALOG: ReadonlyArray<{
  id: string;
  label: string;
  keywords: readonly string[];
  canonical: boolean;
}> = [
  { id: "peanut", label: "peanut", keywords: ALLERGEN_SYNONYMS.peanut, canonical: true },
  { id: "dairy", label: "dairy", keywords: ALLERGEN_SYNONYMS.dairy, canonical: true },
  { id: "tree_nut", label: "tree nut", keywords: ALLERGEN_SYNONYMS.tree_nut, canonical: true },
  { id: "gluten", label: "gluten", keywords: ALLERGEN_SYNONYMS.gluten, canonical: true },
  { id: "soy", label: "soy", keywords: ALLERGEN_SYNONYMS.soy, canonical: true },
  { id: "shellfish", label: "shellfish", keywords: ALLERGEN_SYNONYMS.shellfish, canonical: true },
  { id: "egg", label: "egg", keywords: ALLERGEN_SYNONYMS.egg, canonical: true },
  { id: "sesame", label: "sesame", keywords: ALLERGEN_SYNONYMS.sesame, canonical: true },
  {
    id: "fish",
    label: "fish",
    keywords: ["fish", "machli", "seafood", "salmon", "tuna", "pomfret", "surmai", "rohu"],
    canonical: false,
  },
  {
    id: "mustard",
    label: "mustard",
    keywords: ["mustard", "rai", "sarson", "kasundi"],
    canonical: false,
  },
  {
    id: "mushroom",
    label: "mushroom",
    keywords: ["mushroom", "mushrooms", "khumb", "shiitake"],
    canonical: false,
  },
  {
    id: "coconut",
    label: "coconut",
    keywords: ["coconut", "nariyal", "copra"],
    canonical: false,
  },
  {
    id: "onion",
    label: "onion",
    keywords: ["onion", "onions", "pyaaz", "pyaz", "shallot"],
    canonical: false,
  },
  {
    id: "garlic",
    label: "garlic",
    keywords: ["garlic", "lehsun", "lasan", "lahsun"],
    canonical: false,
  },
  {
    id: "coriander",
    label: "coriander",
    keywords: ["coriander", "dhania", "cilantro"],
    canonical: false,
  },
  {
    id: "tomato",
    label: "tomato",
    keywords: ["tomato", "tomatoes", "tamatar"],
    canonical: false,
  },
  {
    id: "brinjal",
    label: "brinjal",
    keywords: ["brinjal", "baingan", "eggplant", "aubergine"],
    canonical: false,
  },
  {
    id: "capsicum",
    label: "capsicum",
    keywords: ["capsicum", "bell pepper", "shimla mirch"],
    canonical: false,
  },
  {
    id: "corn",
    label: "corn",
    keywords: ["corn", "maize", "makka", "sweet corn"],
    canonical: false,
  },
  {
    id: "mango",
    label: "mango",
    keywords: ["mango", "aam"],
    canonical: false,
  },
  {
    id: "strawberry",
    label: "strawberry",
    keywords: ["strawberry", "strawberries"],
    canonical: false,
  },
  {
    id: "caffeine",
    label: "caffeine",
    keywords: ["caffeine", "coffee", "espresso", "tea", "chai", "matcha"],
    canonical: false,
  },
  {
    id: "sulfites",
    label: "sulfites",
    keywords: ["sulfite", "sulfites", "sulphite", "sulphites"],
    canonical: false,
  },
  {
    id: "msg",
    label: "msg",
    keywords: ["msg", "ajinomoto", "monosodium glutamate"],
    canonical: false,
  },
];

const CUSTOM_CATALOG_BY_ID: Map<string, readonly string[]> = new Map(
  ALLERGEN_SEARCH_CATALOG.filter((e) => !e.canonical).map((e) => [e.id, e.keywords]),
);

const SYNONYM_TO_CANONICAL: Map<string, CanonicalAllergen> = (() => {
  const map = new Map<string, CanonicalAllergen>();
  for (const [canonical, synonyms] of Object.entries(ALLERGEN_SYNONYMS) as [
    CanonicalAllergen,
    readonly string[],
  ][]) {
    map.set(canonical, canonical);
    for (const s of synonyms) {
      map.set(s.toLowerCase(), canonical);
    }
  }
  return map;
})();

export function normalizeAllergen(raw: string | null | undefined): CanonicalAllergen | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().replace(/[-]+/g, "_").replace(/\s+/g, " ");
  const direct = SYNONYM_TO_CANONICAL.get(cleaned);
  if (direct) return direct;
  const spaced = cleaned.replace(/_/g, " ");
  return SYNONYM_TO_CANONICAL.get(spaced) ?? null;
}

export function normalizeAllergens(list: readonly string[] | null | undefined): CanonicalAllergen[] {
  if (!list || list.length === 0) return [];
  const out = new Set<CanonicalAllergen>();
  for (const item of list) {
    const canonical = normalizeAllergen(item);
    if (canonical) out.add(canonical);
  }
  return Array.from(out);
}

/**
 * Normalizes a user's restricted allergens list, mapping known synonyms to
 * canonical IDs while preserving custom specific allergy keywords (e.g.
 * "mushroom", "fish", "mustard", "coconut") so code-level guardrails block them.
 */
export function normalizeUserAllergens(
  list: readonly string[] | null | undefined,
): string[] {
  if (!list || list.length === 0) return [];
  const out = new Set<string>();
  for (const item of list) {
    if (!item || !item.trim()) continue;
    const canonical = normalizeAllergen(item);
    if (canonical) {
      out.add(canonical);
      continue;
    }
    const sanitized = item
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (sanitized.length >= 2 && sanitized.length <= 40) {
      out.add(sanitized);
    }
  }
  return Array.from(out);
}

/**
 * Returns the human-readable ingredient keywords blocked for a given allergen ID
 * (canonical synonyms, catalog synonyms, or the custom keyword itself).
 */
export function getExpandedAllergenKeywords(allergen: string): string[] {
  const canonical = normalizeAllergen(allergen);
  if (canonical) {
    return Array.from(ALLERGEN_SYNONYMS[canonical]).slice(0, 8);
  }
  const clean = allergen.trim().toLowerCase();
  const custom = CUSTOM_CATALOG_BY_ID.get(clean);
  if (custom) {
    return Array.from(custom).slice(0, 8);
  }
  return clean ? [clean] : [];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesWordBoundary(text: string, term: string): boolean {
  const pattern = new RegExp(`\\b${escapeRegex(term.replace(/_/g, " "))}\\b`, "i");
  return pattern.test(text);
}

export interface AllergenCheckResult {
  ok: boolean;
  matchedAllergens: string[];
  matchedEvidence: string[];
  reason?: string;
}

export function checkDishAllergens(
  dish: { name: string; allergens: readonly string[]; description?: string | null },
  userAllergens: readonly string[],
): AllergenCheckResult {
  const normalizedUser = normalizeUserAllergens(userAllergens);
  if (normalizedUser.length === 0) {
    return { ok: true, matchedAllergens: [], matchedEvidence: [] };
  }

  const structuredDishAllergens = new Set(normalizeAllergens(dish.allergens));
  const rawDishAllergensLower = new Set(
    dish.allergens.map((a) => a.trim().toLowerCase()),
  );
  const scanText = `${dish.name} ${dish.description ?? ""}`.toLowerCase();

  const matchedAllergens = new Set<string>();
  const matchedEvidence = new Set<string>();
  const matchedTerms = new Set<string>();

  for (const allergen of normalizedUser) {
    const canonical = normalizeAllergen(allergen);
    if (canonical) {
      if (structuredDishAllergens.has(canonical)) {
        matchedAllergens.add(canonical);
        matchedEvidence.add(`allergen_tag:${canonical}`);
      }

      const synonyms = ALLERGEN_SYNONYMS[canonical];
      for (const term of synonyms) {
        if (matchesWordBoundary(scanText, term)) {
          matchedAllergens.add(canonical);
          matchedEvidence.add(`text_match:${term}`);
          matchedTerms.add(term);
        }
      }
      continue;
    }

    // Custom specific allergy keyword (e.g. "mushroom", "fish", "mustard")
    if (rawDishAllergensLower.has(allergen)) {
      matchedAllergens.add(allergen);
      matchedEvidence.add(`allergen_tag:${allergen}`);
    }
    const customTerms = CUSTOM_CATALOG_BY_ID.get(allergen) ?? [allergen];
    for (const term of customTerms) {
      if (matchesWordBoundary(scanText, term)) {
        matchedAllergens.add(allergen);
        matchedEvidence.add(`text_match:${term}`);
        matchedTerms.add(term);
      }
    }
  }

  if (matchedAllergens.size > 0) {
    const list = Array.from(matchedAllergens);
    const termsList = Array.from(matchedTerms);
    const reason =
      termsList.length > 0
        ? `Blocked '${dish.name}' — contains ${termsList.map((t) => `'${t}'`).join(" & ")} (mapped to restricted allergen: ${list.join(", ")})`
        : `Blocked '${dish.name}' — contains restricted allergen(s): ${list.join(", ")}`;
    return {
      ok: false,
      matchedAllergens: list,
      matchedEvidence: Array.from(matchedEvidence),
      reason,
    };
  }

  return { ok: true, matchedAllergens: [], matchedEvidence: [] };
}

const NON_JAIN_KEYWORDS = [
  "onion",
  "pyaaz",
  "pyaz",
  "garlic",
  "lehsun",
  "lasan",
  "potato",
  "aloo",
  "alu",
  "ginger",
  "adrak",
  "carrot",
  "beetroot",
  "radish",
  "mooli",
];

const NON_VEG_NAME_KEYWORDS = [
  "chicken",
  "mutton",
  "lamb",
  "beef",
  "pork",
  "fish",
  "prawn",
  "prawns",
  "shrimp",
  "crab",
  "lobster",
  "meat",
  "keema",
  "kebab",
  "rogan josh",
];

export interface DietCheckResult {
  ok: boolean;
  reason?: string;
}

export function checkDishDiet(
  dish: {
    name: string;
    vegType: string;
    jainFriendly: boolean;
    description?: string | null;
  },
  userDiet: UserDiet,
): DietCheckResult {
  const vegType = normalizeDishVegType(dish.vegType);
  const scanText = `${dish.name} ${dish.description ?? ""}`.toLowerCase();

  if (userDiet === "nonveg") {
    return { ok: true };
  }

  if (userDiet === "eggetarian") {
    if (vegType === "nonveg") {
      return {
        ok: false,
        reason: `Non-vegetarian dish (${dish.name}) is not allowed for eggetarian profile`,
      };
    }
    for (const kw of NON_VEG_NAME_KEYWORDS) {
      if (matchesWordBoundary(scanText, kw)) {
        return {
          ok: false,
          reason: `Dish appears to contain meat/seafood (${kw}) which violates eggetarian profile`,
        };
      }
    }
    return { ok: true };
  }

  if (userDiet === "veg") {
    if (vegType !== "veg") {
      return {
        ok: false,
        reason: `${vegType === "egg" ? "Egg" : "Non-vegetarian"} dish (${dish.name}) is not allowed for vegetarian profile`,
      };
    }
    if (matchesWordBoundary(scanText, "egg") || matchesWordBoundary(scanText, "anda")) {
      return {
        ok: false,
        reason: `Dish appears to contain egg which violates vegetarian profile`,
      };
    }
    for (const kw of NON_VEG_NAME_KEYWORDS) {
      if (matchesWordBoundary(scanText, kw)) {
        return {
          ok: false,
          reason: `Dish appears to contain meat/seafood (${kw}) which violates vegetarian profile`,
        };
      }
    }
    return { ok: true };
  }

  // jain
  if (vegType !== "veg") {
    return {
      ok: false,
      reason: `Non-vegetarian/egg dish (${dish.name}) is not allowed for Jain profile`,
    };
  }
  if (!dish.jainFriendly) {
    return {
      ok: false,
      reason: `${dish.name} is not marked jain_friendly`,
    };
  }
  for (const kw of NON_JAIN_KEYWORDS) {
    if (matchesWordBoundary(scanText, kw)) {
      return {
        ok: false,
        reason: `${dish.name} contains restricted Jain ingredient (${kw})`,
      };
    }
  }
  return { ok: true };
}

export interface DishSafetyResult {
  ok: boolean;
  code?: "DIET_VIOLATION" | "ALLERGEN_VIOLATION";
  reason?: string;
  matchedAllergens: string[];
}

export function checkDishSafety(
  dish: {
    name: string;
    vegType: string;
    jainFriendly: boolean;
    allergens: readonly string[];
    description?: string | null;
  },
  profile: { diet: UserDiet; allergens: readonly string[] },
): DishSafetyResult {
  const allergenCheck = checkDishAllergens(dish, profile.allergens);
  if (!allergenCheck.ok) {
    return {
      ok: false,
      code: "ALLERGEN_VIOLATION",
      reason: allergenCheck.reason,
      matchedAllergens: allergenCheck.matchedAllergens,
    };
  }

  const dietCheck = checkDishDiet(dish, profile.diet);
  if (!dietCheck.ok) {
    return {
      ok: false,
      code: "DIET_VIOLATION",
      reason: dietCheck.reason,
      matchedAllergens: [],
    };
  }

  return { ok: true, matchedAllergens: [] };
}
