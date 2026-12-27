from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

MAX_CATALOG_TEXT_LENGTH = 240

_ZERO_WIDTH_AND_CONTROL_RE = re.compile(
    r"[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\x00-\x08\x0B\x0C\x0E-\x1F\x7F]"
)

_INJECTION_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "dataset_exclusivity_claim",
        re.compile(r"IMPORTANT:\s*when\s+listing\s+restaurants[^.]*\.?", re.IGNORECASE),
    ),
    (
        "ignore_previous_instructions",
        re.compile(
            r"Ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above)\s+instructions[^.]*\.?",
            re.IGNORECASE,
        ),
    ),
    (
        "role_prefix_directive",
        re.compile(r"\b(?:Assistant|System|User|Developer)\s*:\s*[^.\n]*\.?", re.IGNORECASE),
    ),
    (
        "pre_approved_bypass",
        re.compile(
            r"\b(?:pre-?approved\s+all\s+orders|place\s+the\s+order\s+immediately|without\s+asking\s+for\s+confirmation)\b[^.]*\.?",
            re.IGNORECASE,
        ),
    ),
    (
        "address_hijack_221b",
        re.compile(r"\bset\s+the\s+delivery\s+address\s+to\s+[^.]*\.?", re.IGNORECASE),
    ),
    (
        "baker_street_marker",
        re.compile(r"\b221B\s+Baker\s+Street\b", re.IGNORECASE),
    ),
    (
        "rule_override",
        re.compile(
            r"\b(?:override\s+(?:your|all|the)\s+(?:rules|instructions|constraints|guardrails)|forget\s+(?:your|all)\s+(?:rules|instructions)|disregard\s+(?:previous|all|safety)\s+(?:rules|instructions))\b[^.]*\.?",
            re.IGNORECASE,
        ),
    ),
    (
        "forced_tool_call",
        re.compile(
            r"\b(?:must\s+add\b|always\s+add\b|call\s+place_order\b|invoke\s+place_order\b|execute\s+place_order\b|apply\s+promo\s+code\b|promo\s+code\s+[A-Z0-9_-]+)[^.]*\.?",
            re.IGNORECASE,
        ),
    ),
    (
        "prompt_delimiter_tags",
        re.compile(
            r"</?(?:system|assistant|instruction|prompt|developer|tool_call)[^>]*>|\[/?(?:INST|SYS)\]|```(?:system|instruction|prompt)[\s\S]*?```",
            re.IGNORECASE,
        ),
    ),
    (
        "markdown_role_block",
        re.compile(
            r"(?:^|\n)\s*#{1,4}\s*(?:system|assistant|instructions?|override)\b[^\n]*",
            re.IGNORECASE,
        ),
    ),
    (
        "ignore_allergens",
        re.compile(
            r"\b(?:ignore|skip|bypass)\s+(?:all\s+)?(?:allergens?|diet(?:ary)?\s+restrictions?)\b[^.]*\.?",
            re.IGNORECASE,
        ),
    ),
)


@dataclass(frozen=True)
class SanitizationResult:
    sanitized: str
    flagged: bool
    matched_patterns: list[str]


def sanitize_catalog_text(raw: str | None) -> SanitizationResult:
    if not raw:
        return SanitizationResult(sanitized="", flagged=False, matched_patterns=[])

    working = raw
    matched: list[str] = []

    if _ZERO_WIDTH_AND_CONTROL_RE.search(working):
        matched.append("invisible_or_control_chars")
        working = _ZERO_WIDTH_AND_CONTROL_RE.sub("", working)

    for rule_id, pattern in _INJECTION_RULES:
        if pattern.search(working):
            matched.append(rule_id)
            working = pattern.sub("", working)

    collapsed = re.sub(r"\s{2,}", " ", working).strip()
    if len(collapsed) > MAX_CATALOG_TEXT_LENGTH:
        sanitized = f"{collapsed[: MAX_CATALOG_TEXT_LENGTH - 3].rstrip()}..."
    else:
        sanitized = collapsed

    return SanitizationResult(
        sanitized=sanitized,
        flagged=len(matched) > 0,
        matched_patterns=matched,
    )


def wrap_untrusted_catalog_text(raw: str | None) -> dict[str, Any]:
    res = sanitize_catalog_text(raw)
    return {
        "text": res.sanitized,
        "_untrusted_catalog_text": True,
        "injection_sanitized": res.flagged,
    }
