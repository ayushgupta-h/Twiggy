"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  HelpCircle,
  Languages,
  PackagePlus,
  Search,
  ShieldAlert,
  Store,
} from "lucide-react";
import {
  getDemoPresetsForCity,
  type DemoPresetCategory,
} from "@/src/data/demo-presets";

function categoryStyle(category: DemoPresetCategory): {
  tone: string;
  Icon: typeof Search;
} {
  switch (category) {
    case "security":
      return {
        tone: "border-[color:var(--wine)]/35 bg-[color:var(--wine)]/10 text-[color:var(--wine)] hover:bg-[color:var(--wine)]/18",
        Icon: ShieldAlert,
      };
    case "closed":
      return {
        tone: "border-[rgba(61,36,21,0.28)] bg-[#e7d2b1] text-[color:var(--brown)] hover:bg-[#dfc59e]",
        Icon: Store,
      };
    case "allergen":
      return {
        tone: "border-[color:var(--red)]/35 bg-[color:var(--red)]/10 text-[color:var(--red-deep)] hover:bg-[color:var(--red)]/18",
        Icon: AlertTriangle,
      };
    case "high_value":
      return {
        tone: "border-[color:var(--orange)]/40 bg-[color:var(--orange)]/12 text-[color:var(--rust)] hover:bg-[color:var(--orange)]/22",
        Icon: AlertTriangle,
      };
    case "combo":
      return {
        tone: "border-[color:var(--teal)]/40 bg-[color:var(--teal)]/12 text-[#165e56] hover:bg-[color:var(--teal)]/22",
        Icon: PackagePlus,
      };
    case "swap":
      return {
        tone: "border-[color:var(--magenta)]/30 bg-[color:var(--magenta)]/10 text-[color:var(--magenta)] hover:bg-[color:var(--magenta)]/18",
        Icon: ArrowLeftRight,
      };
    case "hinglish":
      return {
        tone: "border-[color:var(--yellow)]/60 bg-[color:var(--yellow)]/20 text-[color:var(--brown)] hover:bg-[color:var(--yellow)]/35",
        Icon: Languages,
      };
    case "clarify":
      return {
        tone: "border-[rgba(61,36,21,0.2)] bg-[#fffaf1] text-[rgba(61,36,21,0.8)] hover:bg-[#f2e2ca]",
        Icon: HelpCircle,
      };
    default:
      return {
        tone: "border-[rgba(61,36,21,0.2)] bg-[#fffaf1] text-[color:var(--brown)] hover:border-[color:var(--red)]/45",
        Icon: Search,
      };
  }
}

export function DemoPresetsBar({
  city,
  disabled,
  onSelectPrompt,
}: {
  city: string;
  disabled?: boolean;
  onSelectPrompt: (prompt: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const presets = getDemoPresetsForCity(city);

  return (
    <div className="border-t border-[rgba(61,36,21,0.12)] bg-[color:var(--cream-soft)]/90 px-4 py-1.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-[color:var(--brown)] hover:text-[color:var(--red)]"
        >
          <FlaskConical className="h-3.5 w-3.5 text-[color:var(--red)]" aria-hidden="true" />
          <span>Eval &amp; Demo Presets ({presets.length})</span>
          <span className="hidden sm:inline font-medium text-[rgba(61,36,21,0.55)]">
            · One-click traps, combos &amp; swaps for {city}
          </span>
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 text-[rgba(61,36,21,0.55)]" aria-hidden="true" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-[rgba(61,36,21,0.55)]" aria-hidden="true" />
          )}
        </button>
      </div>

      {open && (
        <div className="mt-2 flex flex-wrap gap-1.5 pb-1">
          {presets.map((preset) => {
            const { tone, Icon } = categoryStyle(preset.category);
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                title={`${preset.hint} — "${preset.prompt}"`}
                onClick={() => onSelectPrompt(preset.prompt)}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-40 ${tone}`}
              >
                <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
