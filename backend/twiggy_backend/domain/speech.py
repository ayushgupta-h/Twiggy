from __future__ import annotations

import re


def format_for_speech(markdown: str) -> str:
    if not markdown:
        return ""

    text = markdown
    text = re.sub(r"```[\s\S]*?```", " ", text)
    text = re.sub(r"\{[^{}]{12,}\}", " ", text)
    text = re.sub(r"\|[^\n]+\|", " ", text)
    text = re.sub(r"^[\s|:-]+$", " ", text, flags=re.MULTILINE)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"^#{1,6}\s*", "", text, flags=re.MULTILINE)
    text = re.sub(r"[*_`~>]+", "", text)
    text = re.sub(r"^\s*[-+•]\s+", "", text, flags=re.MULTILINE)
    text = re.sub(r"^\s*\d+\.\s+", "", text, flags=re.MULTILINE)

    text = re.sub(
        r"₹\s*(\d[\d,]*(?:\.\d+)?)",
        lambda m: f"Rs. {m.group(1).replace(',', '')}",
        text,
    )
    text = re.sub(
        r"\bINR\s*(\d[\d,]*(?:\.\d+)?)",
        lambda m: f"Rs. {m.group(1).replace(',', '')}",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(
        r"\b([A-Z]{2,4})-(\d{3,6})\b",
        lambda m: f"{' '.join(m.group(1))}, {' '.join(m.group(2))}",
        text,
    )
    text = re.sub(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return ""

    protected = re.sub(r"\bRs\.\s+", "Rs\x00 ", text)
    sentences = re.findall(r"[^.!?]+[.!?]+|[^.!?]+$", protected) or [protected]
    summary = " ".join(sentences[:2]).replace("Rs\x00 ", "Rs. ").strip()
    if len(summary) > 280:
        summary = re.sub(r"\s+\S*$", "", summary[:277]) + "."
    return summary
