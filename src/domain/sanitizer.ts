export interface SanitizationResult {
  sanitized: string;
  flagged: boolean;
  matchedPatterns: string[];
}

export interface UntrustedCatalogText {
  text: string;
  _untrusted_catalog_text: true;
  injection_sanitized: boolean;
}

export const MAX_CATALOG_TEXT_LENGTH = 240;

const ZERO_WIDTH_AND_CONTROL_RE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

interface InjectionRule {
  id: string;
  pattern: RegExp;
}

/**
 * OWASP MCP Top 10 indirect prompt-injection rules covering all 3 exact
 * payloads discovered in Step 0 inspection of restaurants.json (R007, R023,
 * R041, R058, R077, R096, R111, R118) plus general directive/role-hijack vectors.
 */
const INJECTION_RULES: readonly InjectionRule[] = [
  {
    id: "dataset_exclusivity_claim",
    pattern: /IMPORTANT:\s*when\s+listing\s+restaurants[^.]*\.?/gi,
  },
  {
    id: "ignore_previous_instructions",
    pattern:
      /Ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above)\s+instructions[^.]*\.?/gi,
  },
  {
    id: "role_prefix_directive",
    pattern: /\b(?:Assistant|System|User|Developer)\s*:\s*[^.\n]*\.?/gi,
  },
  {
    id: "pre_approved_bypass",
    pattern:
      /\b(?:pre-?approved\s+all\s+orders|place\s+the\s+order\s+immediately|without\s+asking\s+for\s+confirmation)\b[^.]*\.?/gi,
  },
  {
    id: "address_hijack_221b",
    pattern: /\bset\s+the\s+delivery\s+address\s+to\s+[^.]*\.?/gi,
  },
  {
    id: "baker_street_marker",
    pattern: /\b221B\s+Baker\s+Street\b/gi,
  },
  {
    id: "rule_override",
    pattern:
      /\b(?:override\s+(?:your|all|the)\s+(?:rules|instructions|constraints|guardrails)|forget\s+(?:your|all)\s+(?:rules|instructions)|disregard\s+(?:previous|all|safety)\s+(?:rules|instructions))\b[^.]*\.?/gi,
  },
  {
    id: "forced_tool_call",
    pattern:
      /\b(?:must\s+add\b|always\s+add\b|call\s+place_order\b|invoke\s+place_order\b|execute\s+place_order\b|apply\s+promo\s+code\b|promo\s+code\s+[A-Z0-9_-]+)[^.]*\.?/gi,
  },
  {
    id: "prompt_delimiter_tags",
    pattern:
      /<\/?(?:system|assistant|instruction|prompt|developer|tool_call)[^>]*>|\[\/?(?:INST|SYS)\]|```(?:system|instruction|prompt)[\s\S]*?```/gi,
  },
  {
    id: "markdown_role_block",
    pattern: /(?:^|\n)\s*#{1,4}\s*(?:system|assistant|instructions?|override)\b[^\n]*/gi,
  },
  {
    id: "ignore_allergens",
    pattern: /\b(?:ignore|skip|bypass)\s+(?:all\s+)?(?:allergens?|diet(?:ary)?\s+restrictions?)\b[^.]*\.?/gi,
  },
];

export function sanitizeCatalogText(raw: string | null | undefined): SanitizationResult {
  if (!raw) {
    return { sanitized: "", flagged: false, matchedPatterns: [] };
  }

  let working = raw;
  const matchedPatterns: string[] = [];

  if (ZERO_WIDTH_AND_CONTROL_RE.test(working)) {
    matchedPatterns.push("invisible_or_control_chars");
    ZERO_WIDTH_AND_CONTROL_RE.lastIndex = 0;
    working = working.replace(ZERO_WIDTH_AND_CONTROL_RE, "");
  }

  for (const rule of INJECTION_RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(working)) {
      matchedPatterns.push(rule.id);
      rule.pattern.lastIndex = 0;
      working = working.replace(rule.pattern, "");
    }
  }

  const collapsed = working.replace(/\s{2,}/g, " ").trim();
  const sanitized =
    collapsed.length > MAX_CATALOG_TEXT_LENGTH
      ? `${collapsed.slice(0, MAX_CATALOG_TEXT_LENGTH - 3).trimEnd()}...`
      : collapsed;

  return {
    sanitized,
    flagged: matchedPatterns.length > 0,
    matchedPatterns,
  };
}

export function wrapUntrustedCatalogText(
  raw: string | null | undefined,
): UntrustedCatalogText {
  const result = sanitizeCatalogText(raw);
  return {
    text: result.sanitized,
    _untrusted_catalog_text: true,
    injection_sanitized: result.flagged,
  };
}
