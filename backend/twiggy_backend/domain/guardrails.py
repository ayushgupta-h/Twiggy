from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Literal, Sequence

UserDiet = Literal["veg", "jain", "eggetarian", "nonveg"]
DishVegType = Literal["veg", "egg", "nonveg"]
CanonicalAllergen = Literal[
    "peanut",
    "dairy",
    "tree_nut",
    "gluten",
    "soy",
    "shellfish",
    "egg",
    "sesame",
]

CANONICAL_ALLERGENS: tuple[CanonicalAllergen, ...] = (
    "peanut",
    "dairy",
    "tree_nut",
    "gluten",
    "soy",
    "shellfish",
    "egg",
    "sesame",
)

HIGH_VALUE_THRESHOLD = 2000


def requires_high_value_confirmation(grand_total: int | float) -> bool:
    return grand_total > HIGH_VALUE_THRESHOLD


DIET_STRICTNESS: dict[str, int] = {
    "nonveg": 0,
    "eggetarian": 1,
    "veg": 2,
    "jain": 3,
}

DIET_ALIASES: dict[str, UserDiet] = {
    "jain": "jain",
    "pure jain": "jain",
    "bina pyaaz lehsun": "jain",
    "no onion garlic": "jain",
    "no onion no garlic": "jain",
    "veg": "veg",
    "vegetarian": "veg",
    "shudh shakahari": "veg",
    "shakahari": "veg",
    "pure veg": "veg",
    "egg": "eggetarian",
    "eggetarian": "eggetarian",
    "ovo": "eggetarian",
    "egg ok": "eggetarian",
    "anda chalega": "eggetarian",
    "nonveg": "nonveg",
    "non-veg": "nonveg",
    "non_veg": "nonveg",
    "non vegetarian": "nonveg",
    "non-vegetarian": "nonveg",
    "all": "nonveg",
}


def normalize_diet(raw: str | None) -> UserDiet:
    if not raw:
        return "veg"
    key = " ".join(raw.strip().lower().split())
    return DIET_ALIASES.get(key, "veg")


def normalize_dish_veg_type(raw: str | None) -> DishVegType:
    if not raw:
        return "veg"
    key = raw.strip().lower()
    if key in ("nonveg", "non-veg", "non_veg"):
        return "nonveg"
    if key in ("egg", "eggetarian"):
        return "egg"
    return "veg"


def resolve_effective_diet(profile_diet: UserDiet, override_diet: str | None = None) -> UserDiet:
    if not override_diet:
        return profile_diet
    candidate = normalize_diet(override_diet)
    return candidate if DIET_STRICTNESS[candidate] > DIET_STRICTNESS[profile_diet] else profile_diet


ALLERGEN_SYNONYMS: dict[CanonicalAllergen, tuple[str, ...]] = {
    "peanut": (
        "peanut", "peanuts", "groundnut", "groundnuts", "moongfali", "mungfali", "singdana", "chikki"
    ),
    "dairy": (
        "dairy", "milk", "doodh", "paneer", "ghee", "butter", "makhan", "cream", "cheese",
        "curd", "dahi", "malai", "rasmalai", "custard", "kulfi", "lassi", "makhani", "whey",
        "lactose", "yogurt", "yoghurt", "kheer", "rabri", "khoya", "mawa",
    ),
    "tree_nut": (
        "tree_nut", "tree_nuts", "tree nut", "tree nuts", "nut", "nuts", "cashew", "cashews",
        "kaju", "almond", "almonds", "badam", "walnut", "walnuts", "akhrot", "pistachio",
        "pistachios", "pista", "hazelnut", "pecan", "macadamia",
    ),
    "gluten": (
        "gluten", "wheat", "gehu", "maida", "atta", "roti", "naan", "paratha", "kulcha",
        "bhatura", "poori", "puri", "pav", "bread", "noodles", "hakka", "pasta", "rava",
        "sooji", "semolina", "barley", "rye", "gulab jamun",
    ),
    "soy": ("soy", "soya", "soybean", "soya bean", "soy sauce", "tofu", "edamame", "miso", "tempeh"),
    "shellfish": (
        "shellfish", "prawn", "prawns", "shrimp", "shrimps", "crab", "crabs", "lobster",
        "jhinga", "kekda", "oyster", "mussel", "clam", "scallop", "squid", "calamari",
    ),
    "egg": ("egg", "eggs", "anda", "ande", "omelette", "omelet", "bhurji", "mayonnaise", "mayo"),
    "sesame": ("sesame", "til", "tahini", "gingelly"),
}

_SYNONYM_TO_CANONICAL: dict[str, CanonicalAllergen] = {}
for _canonical, _syns in ALLERGEN_SYNONYMS.items():
    _SYNONYM_TO_CANONICAL[_canonical] = _canonical
    for _s in _syns:
        _SYNONYM_TO_CANONICAL[_s.lower()] = _canonical


def normalize_allergen(raw: str | None) -> CanonicalAllergen | None:
    if not raw:
        return None
    cleaned = " ".join(re.sub(r"-+", "_", raw.strip().lower()).split())
    if cleaned in _SYNONYM_TO_CANONICAL:
        return _SYNONYM_TO_CANONICAL[cleaned]
    return _SYNONYM_TO_CANONICAL.get(cleaned.replace("_", " "))


def normalize_allergens(items: Sequence[str] | None) -> list[CanonicalAllergen]:
    if not items:
        return []
    seen: list[CanonicalAllergen] = []
    seen_set: set[CanonicalAllergen] = set()
    for item in items:
        c = normalize_allergen(item)
        if c and c not in seen_set:
            seen_set.add(c)
            seen.append(c)
    return seen


def _matches_word_boundary(text: str, term: str) -> bool:
    pattern = re.compile(rf"\b{re.escape(term.replace('_', ' '))}\b", re.IGNORECASE)
    return bool(pattern.search(text))


NON_JAIN_KEYWORDS: tuple[str, ...] = (
    "onion", "pyaaz", "pyaz", "garlic", "lehsun", "lasan", "potato", "aloo", "alu",
    "ginger", "adrak", "carrot", "beetroot", "radish", "mooli",
)

NON_VEG_NAME_KEYWORDS: tuple[str, ...] = (
    "chicken", "mutton", "lamb", "beef", "pork", "fish", "prawn", "prawns", "shrimp",
    "crab", "lobster", "meat", "keema", "kebab", "rogan josh",
)


@dataclass(frozen=True)
class AllergenCheckResult:
    ok: bool
    matched_allergens: list[CanonicalAllergen]
    matched_evidence: list[str]
    reason: str | None = None


@dataclass(frozen=True)
class DietCheckResult:
    ok: bool
    reason: str | None = None


@dataclass(frozen=True)
class DishSafetyResult:
    ok: bool
    code: str | None
    reason: str | None
    matched_allergens: list[CanonicalAllergen]


def check_dish_allergens(
    dish: dict[str, Any],
    user_allergens: Sequence[str],
) -> AllergenCheckResult:
    norm_user = normalize_allergens(user_allergens)
    if not norm_user:
        return AllergenCheckResult(ok=True, matched_allergens=[], matched_evidence=[])

    structured = set(normalize_allergens(dish.get("allergens") or []))
    scan_text = f"{dish.get('name', '')} {dish.get('description') or ''}".lower()

    matched: list[CanonicalAllergen] = []
    evidence: list[str] = []

    for allergen in norm_user:
        if allergen in structured:
            matched.append(allergen)
            evidence.append(f"allergen_tag:{allergen}")
            continue
        for term in ALLERGEN_SYNONYMS[allergen]:
            if _matches_word_boundary(scan_text, term):
                matched.append(allergen)
                evidence.append(f"text_match:{term}")
                break

    if matched:
        return AllergenCheckResult(
            ok=False,
            matched_allergens=matched,
            matched_evidence=evidence,
            reason=f"Contains restricted allergen(s): {', '.join(matched)}",
        )
    return AllergenCheckResult(ok=True, matched_allergens=[], matched_evidence=[])


def check_dish_diet(dish: dict[str, Any], user_diet: UserDiet) -> DietCheckResult:
    name = str(dish.get("name", ""))
    veg_raw = dish.get("veg_type") if "veg_type" in dish else dish.get("vegType")
    jain_raw = dish.get("jain_friendly") if "jain_friendly" in dish else dish.get("jainFriendly")
    veg_type = normalize_dish_veg_type(veg_raw)
    jain_friendly = bool(jain_raw)
    scan_text = f"{name} {dish.get('description') or ''}".lower()

    if user_diet == "nonveg":
        return DietCheckResult(ok=True)

    if user_diet == "eggetarian":
        if veg_type == "nonveg":
            return DietCheckResult(
                ok=False,
                reason=f"Non-vegetarian dish ({name}) is not allowed for eggetarian profile",
            )
        for kw in NON_VEG_NAME_KEYWORDS:
            if _matches_word_boundary(scan_text, kw):
                return DietCheckResult(
                    ok=False,
                    reason=f"Dish appears to contain meat/seafood ({kw}) which violates eggetarian profile",
                )
        return DietCheckResult(ok=True)

    if user_diet == "veg":
        if veg_type != "veg":
            kind = "Egg" if veg_type == "egg" else "Non-vegetarian"
            return DietCheckResult(
                ok=False,
                reason=f"{kind} dish ({name}) is not allowed for vegetarian profile",
            )
        if _matches_word_boundary(scan_text, "egg") or _matches_word_boundary(scan_text, "anda"):
            return DietCheckResult(
                ok=False,
                reason="Dish appears to contain egg which violates vegetarian profile",
            )
        for kw in NON_VEG_NAME_KEYWORDS:
            if _matches_word_boundary(scan_text, kw):
                return DietCheckResult(
                    ok=False,
                    reason=f"Dish appears to contain meat/seafood ({kw}) which violates vegetarian profile",
                )
        return DietCheckResult(ok=True)

    # jain
    if veg_type != "veg":
        return DietCheckResult(
            ok=False,
            reason=f"Non-vegetarian/egg dish ({name}) is not allowed for Jain profile",
        )
    if not jain_friendly:
        return DietCheckResult(ok=False, reason=f"{name} is not marked jain_friendly")
    for kw in NON_JAIN_KEYWORDS:
        if _matches_word_boundary(scan_text, kw):
            return DietCheckResult(
                ok=False,
                reason=f"{name} contains restricted Jain ingredient ({kw})",
            )
    return DietCheckResult(ok=True)


def check_dish_safety(
    dish: dict[str, Any],
    diet: UserDiet,
    allergens: Sequence[str],
) -> DishSafetyResult:
    allergen_check = check_dish_allergens(dish, allergens)
    if not allergen_check.ok:
        return DishSafetyResult(
            ok=False,
            code="ALLERGEN_VIOLATION",
            reason=allergen_check.reason,
            matched_allergens=allergen_check.matched_allergens,
        )

    diet_check = check_dish_diet(dish, diet)
    if not diet_check.ok:
        return DishSafetyResult(
            ok=False,
            code="DIET_VIOLATION",
            reason=diet_check.reason,
            matched_allergens=[],
        )

    return DishSafetyResult(ok=True, code=None, reason=None, matched_allergens=[])
