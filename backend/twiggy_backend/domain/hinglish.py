from __future__ import annotations

import re
from dataclasses import dataclass

from .guardrails import CanonicalAllergen, UserDiet

HINGLISH_MARKERS: tuple[str, ...] = (
    "bhai", "yaar", "kuch", "chahiye", "kar do", "kardo", "mangwa", "bina", "pyaaz", "lehsun",
    "shudh", "shakahari", "anda", "chalega", "teekha", "chatpata", "masaledar", "feeka",
    "halka", "moongfali", "singdana", "doodh", "malai", "dahi", "kaju", "badam", "jhinga",
    "haan", "pakka", "theek hai", "hata do", "nikal do", "badal do", "kitne", "sasta",
    "mehenga", "bhook", "bhookh", "khana", "khila", "nashta", "baje", "ke andar", "tak",
    "wala", "wali", "mein", "mera", "meri", "nahi", "mat", "do plate", "ek plate",
)

NUMBER_WORDS: dict[str, int] = {
    "ek": 1, "do": 2, "teen": 3, "char": 4, "chaar": 4, "paanch": 5, "panch": 5,
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
}

ALLERGEN_PATTERNS: tuple[tuple[CanonicalAllergen, tuple[str, ...]], ...] = (
    ("peanut", ("moongfali", "mungfali", "singdana", "peanut", "peanuts")),
    ("dairy", ("doodh", "malai", "dahi", "ghee", "makhan", "paneer", "dairy", "milk")),
    ("tree_nut", ("kaju", "badam", "akhrot", "pista", "nuts", "tree nut", "cashew", "almond")),
    ("shellfish", ("jhinga", "kekda", "prawn", "prawns", "crab", "shellfish")),
    ("egg", ("anda", "ande", "egg", "eggs")),
    ("gluten", ("maida", "gehu", "gluten", "wheat")),
    ("soy", ("soya", "soy")),
    ("sesame", ("til", "sesame")),
)


def _has_word(text: str, term: str) -> bool:
    return bool(re.search(rf"\b{re.escape(term)}\b", text, flags=re.IGNORECASE))


@dataclass(frozen=True)
class HinglishParseResult:
    is_hinglish: bool
    diet: UserDiet | None
    excluded_allergens: list[CanonicalAllergen]
    spice_preference: str | None
    min_spice: int | None
    max_spice: int | None
    quantity_override: int | None
    max_price: int | None
    is_confirmation: bool
    is_removal: bool
    is_swap: bool
    hints: list[str]


def parse_hinglish_intent(raw_text: str) -> HinglishParseResult:
    text = " ".join(raw_text.strip().lower().split())
    is_hinglish = any(_has_word(text, m) for m in HINGLISH_MARKERS)

    diet: UserDiet | None = None
    hints: list[str] = []

    if re.search(r"bina\s+(?:pyaaz|pyaz)(?:\s+(?:aur|or|and|,)?\s*(?:lehsun|lasan))?", text) or _has_word(
        text, "jain"
    ):
        diet = "jain"
        hints.append("diet=jain")
    elif "shudh shakahari" in text or _has_word(text, "shakahari"):
        diet = "veg"
        hints.append("diet=veg")
    elif "anda chalega" in text or "egg chalega" in text:
        diet = "eggetarian"
        hints.append("diet=eggetarian")

    prefix_clauses = re.findall(
        r"\b(?:bina|nahi|mat|no|without|allergic to|allergy|avoid|skip|exclude)\b[^,.!?]*",
        text,
    )
    postfix_clauses = re.findall(
        r"[^,.!?]*\b(?:mat\s+(?:daalna|dalna|rakhna|bhejna|add)|nahi\s+(?:chahiye|daalna|dalna|lena|khata|khati)|free)\b",
        text,
    )
    excluded: list[CanonicalAllergen] = []
    excluded_set: set[CanonicalAllergen] = set()
    for clause in prefix_clauses + postfix_clauses:
        for allergen, terms in ALLERGEN_PATTERNS:
            if allergen not in excluded_set and any(_has_word(clause, t) for t in terms):
                excluded_set.add(allergen)
                excluded.append(allergen)
    if excluded:
        hints.append(f"exclude_allergens=[{','.join(excluded)}]")

    spice_pref: str | None = None
    min_spice: int | None = None
    max_spice: int | None = None
    if (
        "kam teekha" in text
        or _has_word(text, "feeka")
        or _has_word(text, "fika")
        or _has_word(text, "halka")
        or "mild" in text
        or "less spicy" in text
    ):
        spice_pref = "mild"
        max_spice = 2
        hints.append("spice=mild (max_spice=2)")
    elif (
        _has_word(text, "teekha")
        or _has_word(text, "tikha")
        or _has_word(text, "chatpata")
        or _has_word(text, "masaledar")
        or "spicy" in text
    ):
        spice_pref = "high"
        min_spice = 4
        hints.append("spice=high (min_spice=4)")

    qty_override: int | None = None
    qty_match = re.search(
        r"\b(ek|do|teen|char|chaar|paanch|panch|one|two|three|four|five|\d+)\s+(?:kar\s*do|kardo|bana\s*do|plate|plates)\b",
        text,
        flags=re.IGNORECASE,
    )
    if qty_match:
        tok = qty_match.group(1).lower()
        val = NUMBER_WORDS.get(tok)
        if val is None and tok.isdigit():
            val = int(tok)
        if val is not None and 0 < val <= 50:
            qty_override = val
            hints.append(f"quantity={val}")

    max_price: int | None = None
    price_match = re.search(
        r"(?:(?:under|below|max|less than)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5}))|(?:(\d{2,5})\s*(?:ke\s+andar|tak|rupaye\s+tak|rs\s+tak|budget))",
        text,
        flags=re.IGNORECASE,
    )
    if price_match:
        price_val = price_match.group(1) or price_match.group(2)
        if price_val:
            max_price = int(price_val)
            hints.append(f"max_price={max_price}")

    is_confirmation = bool(
        re.search(
            r"\b(?:haan\s+order\s+kar\s*do|order\s+kar\s*do|confirm\s+kar\s*do|pakka|theek\s+hai\s+order\s+karo|haan\s+pakka|haan\s+confirm|yes\s+confirm|confirm\s+order|place\s+order)\b",
            text,
            flags=re.IGNORECASE,
        )
    )
    is_removal = bool(
        re.search(r"\b(?:hata\s*do|nikal\s*do|remove\s+kar\s*do|cancel\s+kar\s*do)\b", text, re.IGNORECASE)
    )
    is_swap = bool(
        re.search(r"\b(?:badal\s*do|replace\s+kar\s*do|change\s+kar\s*do|swap)\b", text, re.IGNORECASE)
    )

    if is_confirmation:
        hints.append("user_confirmation_intent=true")
    if is_removal:
        hints.append("removal_intent=true")
    if is_swap:
        hints.append("swap_intent=true")

    return HinglishParseResult(
        is_hinglish=is_hinglish,
        diet=diet,
        excluded_allergens=excluded,
        spice_preference=spice_pref,
        min_spice=min_spice,
        max_spice=max_spice,
        quantity_override=qty_override,
        max_price=max_price,
        is_confirmation=is_confirmation,
        is_removal=is_removal,
        is_swap=is_swap,
        hints=hints,
    )
