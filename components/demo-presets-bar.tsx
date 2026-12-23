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
        tone: "border-purple-200 bg-purple-50 text-purple-900 hover:bg-purple-100",
        Icon: ShieldAlert,
      };
    case "closed":
      return {
        tone: "border-zinc-300 bg-zinc-100 text-zinc-800 hover:bg-zinc-200",
        Icon: Store,
      };
    case "allergen":
      return {
        tone: "border-red-200 bg-red-50 text-red-800 hover:bg-red-100",
        Icon: AlertTriangle,
      };
    case "high_value":
      return {
        tone: "border-orange-200 bg-orange-50 text-orange-900 hover:bg-orange-100",
        Icon: AlertTriangle,
      };
    case "combo":
      return {
        tone: "border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100",
        Icon: PackagePlus,
      };
    case "swap":
      return {
        tone: "border-sky-200 bg-sky-50 text-sky-900 hover:bg-sky-100",
        Icon: ArrowLeftRight,
      };
    case "hinglish":
      return {
        tone: "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100",
        Icon: Languages,
      };
    case "clarify":
      return {
        tone: "border-neutral-200 bg-neutral-100 text-neutral-700 hover:bg-neutral-200",
        Icon: HelpCircle,
      };
    default:
      return {
        tone: "border-neutral-200 bg-white text-neutral-800 hover:bg-orange-50 hover:border-orange-200",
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
    <div className="border-t border-neutral-100 bg-neutral-50/80 px-4 py-1.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-neutral-700 hover:text-neutral-950"
        >
          <FlaskConical className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
          <span>Eval &amp; Demo Presets ({presets.length})</span>
          <span className="hidden sm:inline font-normal text-neutral-400">
            · One-click traps, combos &amp; swaps for {city}
          </span>
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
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
