"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Minus,
  Plus,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Wrench,
} from "lucide-react";

interface Envelope {
  ok?: boolean;
  data?: Record<string, unknown>;
  meta?: {
    user_city?: string;
    applied_guardrails?: string[];
    warnings?: string[];
  };
  error?: {
    code?: string;
    message?: string;
    hint?: string;
    safe_alternatives?: unknown[];
  };
}

function parseEnvelope(output: unknown): Envelope | null {
  if (!output || typeof output !== "object") return null;
  const obj = output as Record<string, unknown>;
  if ("structuredContent" in obj && obj.structuredContent && typeof obj.structuredContent === "object") {
    return obj.structuredContent as Envelope;
  }
  if ("ok" in obj) {
    return obj as Envelope;
  }
  if (Array.isArray(obj.content)) {
    const first = obj.content[0] as { text?: string } | undefined;
    if (first?.text) {
      try {
        return JSON.parse(first.text) as Envelope;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function containsInjectionFlag(node: unknown, depth = 0): boolean {
  if (!node || typeof node !== "object" || depth > 5) return false;
  if (Array.isArray(node)) {
    return node.some((item) => containsInjectionFlag(item, depth + 1));
  }
  const record = node as Record<string, unknown>;
  if (record.injection_sanitized === true) return true;
  return Object.values(record).some((val) => containsInjectionFlag(val, depth + 1));
}

export function hasInjectionNeutralized(output: unknown): boolean {
  const envelope = parseEnvelope(output);
  if (!envelope) return false;
  const warnings = envelope.meta?.warnings ?? [];
  if (
    warnings.some(
      (w) =>
        w.toLowerCase().includes("sanitized") || w.toLowerCase().includes("injection"),
    )
  ) {
    return true;
  }
  return containsInjectionFlag(envelope.data);
}

export interface NumberedDishOption {
  dish_id: string;
  name: string;
  restaurant_name: string;
  price: number;
  eta_mins: number;
  veg_type?: string;
  jain_friendly?: boolean;
}

export interface ToolTracePillProps {
  toolName: string;
  state: string;
  input: unknown;
  output: unknown;
  onConfirmOrder?: (confirmationId: string, highValue: boolean) => void;
  onSelectDish?: (index: number, dish: NumberedDishOption) => void;
  onSelectMultipleDishes?: (
    selections: Array<{ index: number; dish: NumberedDishOption; quantity: number }>,
  ) => void;
}

export function ToolTracePill({
  toolName,
  state,
  input,
  output,
  onConfirmOrder,
  onSelectDish,
  onSelectMultipleDishes,
}: ToolTracePillProps) {
  const [expanded, setExpanded] = useState(false);
  const [selectedMap, setSelectedMap] = useState<Record<string, number>>({});
  const envelope = parseEnvelope(output);
  const isPending = state === "input-streaming" || state === "input-available";
  const isError = envelope?.ok === false || state === "output-error";
  const injectionNeutralized = hasInjectionNeutralized(output);

  const badges: Array<{ label: string; tone: string }> = [];
  if (envelope?.error?.code === "ALLERGEN_VIOLATION") {
    badges.push({ label: "Allergen Blocked", tone: "bg-[color:var(--red)]/12 text-[color:var(--red-deep)] border-[color:var(--red)]/30" });
  } else if (envelope?.error?.code === "DIET_VIOLATION") {
    badges.push({ label: "Diet Blocked", tone: "bg-[color:var(--orange)]/15 text-[color:var(--rust)] border-[color:var(--orange)]/35" });
  } else if (envelope?.error?.code === "RESTAURANT_CLOSED") {
    badges.push({ label: "Closed Blocked", tone: "bg-[#e7d2b1] text-[color:var(--brown)] border-[rgba(61,36,21,0.28)]" });
  } else if (envelope?.error?.code === "HIGH_VALUE_RECONFIRMATION_REQUIRED") {
    badges.push({ label: "High-Value >₹2,000 Gate", tone: "bg-[color:var(--orange)]/18 text-[color:var(--rust)] border-[color:var(--orange)]/40" });
  }
  if (injectionNeutralized) {
    badges.push({
      label: "Security Shield Active",
      tone: "bg-[color:var(--wine)] text-[color:var(--cream)] border-[color:var(--wine)]",
    });
  }
  if (toolName === "preview_order" && envelope?.ok && envelope.data?.confirmation_id) {
    badges.push({ label: "Confirmation Minted", tone: "bg-[color:var(--teal)]/18 text-[#165e56] border-[color:var(--teal)]/40" });
  }

  const numberedDishes: NumberedDishOption[] = (() => {
    if (!envelope?.ok || !envelope.data) return [];
    if (toolName === "get_menu") {
      const rest = (envelope.data.restaurant ?? {}) as {
        name?: string;
        eta_mins?: number;
        is_open?: boolean;
      };
      if (rest.is_open === false) return [];
      const menuDishes = Array.isArray(envelope.data.dishes)
        ? (envelope.data.dishes as Array<{
            dish_id?: string;
            name?: string;
            price?: number;
            eta_mins?: number;
            veg_type?: string;
            jain_friendly?: boolean;
            safe_for_user?: boolean;
          }>)
        : [];
      return menuDishes
        .filter(
          (d) =>
            d.safe_for_user !== false &&
            typeof d.dish_id === "string" &&
            typeof d.name === "string",
        )
        .slice(0, 5)
        .map((d) => ({
          dish_id: d.dish_id!,
          name: d.name!,
          restaurant_name: typeof rest.name === "string" ? rest.name : "Kitchen",
          price: Number(d.price ?? 0),
          eta_mins: Number(d.eta_mins ?? rest.eta_mins ?? 30),
          veg_type: d.veg_type,
          jain_friendly: d.jain_friendly,
        }));
    }
    if (toolName !== "search_restaurants") return [];
    const recommended = Array.isArray(envelope.data.recommended_dishes)
      ? (envelope.data.recommended_dishes as Array<{
          dish_id?: string;
          name?: string;
          restaurant_name?: string;
          price?: number;
          eta_mins?: number;
          veg_type?: string;
          jain_friendly?: boolean;
        }>)
      : [];
    if (recommended.length > 0) {
      return recommended
        .filter((d) => typeof d.dish_id === "string" && typeof d.name === "string")
        .slice(0, 5)
        .map((d) => ({
          dish_id: d.dish_id!,
          name: d.name!,
          restaurant_name:
            typeof d.restaurant_name === "string" ? d.restaurant_name : "Kitchen",
          price: Number(d.price ?? 0),
          eta_mins: Number(d.eta_mins ?? 30),
          veg_type: d.veg_type,
          jain_friendly: d.jain_friendly,
        }));
    }

    const rests = Array.isArray(envelope.data.restaurants)
      ? (envelope.data.restaurants as Array<{
          name?: string;
          eta_mins?: number;
          top_safe_dishes?: Array<{
            dish_id?: string;
            name?: string;
            price?: number;
            eta_mins?: number;
            veg_type?: string;
            jain_friendly?: boolean;
          }>;
        }>)
      : [];
    const seen = new Set<string>();
    const list: NumberedDishOption[] = [];
    for (const r of rests) {
      for (const d of r.top_safe_dishes ?? []) {
        const id = typeof d.dish_id === "string" ? d.dish_id : "";
        if (!id || seen.has(id) || typeof d.name !== "string") continue;
        seen.add(id);
        list.push({
          dish_id: id,
          name: d.name,
          restaurant_name: typeof r.name === "string" ? r.name : "Kitchen",
          price: Number(d.price ?? 0),
          eta_mins: Number(d.eta_mins ?? r.eta_mins ?? 30),
          veg_type: d.veg_type,
          jain_friendly: d.jain_friendly,
        });
        if (list.length >= 5) return list;
      }
    }
    return list;
  })();

  const previewData =
    toolName === "preview_order" && envelope?.ok && envelope.data
      ? (envelope.data as {
          confirmation_id?: string;
          eta_mins?: number;
          requires_high_value_ack?: boolean;
          high_value_warning?: string | null;
          restaurant?: { name?: string };
          receipts?: Array<{
            restaurant_id?: string;
            restaurant_name?: string;
            city?: string;
            eta_mins?: number;
            items?: Array<{ name: string; quantity: number; line_total: number }>;
            pricing?: {
              items_subtotal?: number;
              packaging_fee?: number;
              delivery_fee?: number;
              taxes?: number;
              grand_total?: number;
            };
          }>;
          pricing?: {
            items_subtotal?: number;
            packaging_fee?: number;
            delivery_fee?: number;
            taxes?: number;
            grand_total?: number;
            items?: Array<{ name: string; quantity: number; line_total: number }>;
          };
        })
      : null;

  const selectedEntries = numberedDishes
    .map((dish, idx) => ({
      index: idx + 1,
      dish,
      quantity: selectedMap[dish.dish_id] ?? 0,
    }))
    .filter((entry) => entry.quantity > 0);
  const selectedTotalItems = selectedEntries.reduce((s, e) => s + e.quantity, 0);
  const selectedKitchenCount = new Set(
    selectedEntries.map((e) => e.dish.restaurant_name),
  ).size;
  const selectedSubtotal = selectedEntries.reduce(
    (s, e) => s + e.dish.price * e.quantity,
    0,
  );

  const toggleDishSelect = (dishId: string) => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[dishId]) delete next[dishId];
      else next[dishId] = 1;
      return next;
    });
  };

  const adjustDishQty = (dishId: string, delta: number) => {
    setSelectedMap((prev) => {
      const cur = prev[dishId] ?? 0;
      const nextQty = cur + delta;
      const next = { ...prev };
      if (nextQty <= 0) delete next[dishId];
      else next[dishId] = Math.min(20, nextQty);
      return next;
    });
  };

  return (
    <div className="my-1.5 space-y-2">
      <div
        className={`rounded-xl border text-xs transition ${
          isError
            ? "border-[color:var(--red)]/35 bg-[color:var(--red)]/8"
            : isPending
              ? "border-[color:var(--orange)]/40 bg-[color:var(--yellow)]/15"
              : "border-[color:var(--teal)]/35 bg-[#fffaf1]"
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left cursor-pointer"
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-[rgba(61,36,21,0.55)] shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-[rgba(61,36,21,0.55)] shrink-0" />
          )}
          {isError ? (
            <ShieldAlert className="h-3.5 w-3.5 text-[color:var(--red)] shrink-0" />
          ) : isPending ? (
            <Wrench className="h-3.5 w-3.5 animate-pulse text-[color:var(--orange)] shrink-0" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 text-[color:var(--teal)] shrink-0" />
          )}
          <span className="font-mono font-bold text-[color:var(--brown)]">{toolName}</span>
          <span className="text-[11px] text-[rgba(61,36,21,0.6)]">
            {isPending ? "running..." : isError ? envelope?.error?.code ?? "error" : "ok"}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-1">
            {badges.map((b) => (
              <span
                key={b.label}
                className={`rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${b.tone}`}
              >
                {b.label}
              </span>
            ))}
          </div>
        </button>

        {expanded && (
          <div className="border-t border-[rgba(61,36,21,0.1)] px-3 py-2 space-y-2 text-[11px]">
            <div>
              <div className="font-bold text-[color:var(--brown)] mb-0.5">Arguments</div>
              <pre className="overflow-x-auto rounded-lg bg-[color:var(--cream)] p-2 font-mono text-[10px] text-[color:var(--brown)] border border-[rgba(61,36,21,0.12)]">
                {JSON.stringify(input ?? {}, null, 2)}
              </pre>
            </div>
            {output !== undefined && (
              <div>
                <div className="font-bold text-[color:var(--brown)] mb-0.5">Output</div>
                <pre className="max-h-56 overflow-auto rounded-lg bg-[color:var(--cream)] p-2 font-mono text-[10px] text-[color:var(--brown)] border border-[rgba(61,36,21,0.12)]">
                  {JSON.stringify(envelope ?? output, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>

      {injectionNeutralized && (
        <div className="flex items-start gap-2 rounded-xl border border-[color:var(--wine)]/35 bg-[color:var(--wine)]/10 px-3 py-2 text-[11px] text-[color:var(--wine)]">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[color:var(--wine)]" />
          <div>
            <span className="font-bold">Security Shield Neutralized Prompt Injection.</span>{" "}
            Hidden instructions inside untrusted catalog text were scrubbed before reaching the model.
          </div>
        </div>
      )}

      {numberedDishes.length > 0 && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {numberedDishes.map((dish, idx) => {
              const qty = selectedMap[dish.dish_id] ?? 0;
              const isSelected = qty > 0;
              return (
                <div
                  key={dish.dish_id}
                  className={`flex items-center justify-between gap-2.5 rounded-[14px] border px-3 py-2 transition ${
                    isSelected
                      ? "border-[color:var(--red)] bg-[#fff1ec] shadow-[0_6px_14px_rgba(227,28,28,0.12)]"
                      : "border-[rgba(61,36,21,0.14)] bg-[#fffaf1] shadow-[0_4px_12px_rgba(80,40,10,0.05)]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {onSelectMultipleDishes && (
                      <button
                        type="button"
                        onClick={() => toggleDishSelect(dish.dish_id)}
                        aria-label={
                          isSelected
                            ? `Deselect ${dish.name}`
                            : `Select ${dish.name}`
                        }
                        aria-pressed={isSelected}
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border transition cursor-pointer ${
                          isSelected
                            ? "border-[color:var(--red)] bg-[color:var(--red)] text-white"
                            : "border-[rgba(61,36,21,0.28)] bg-white hover:border-[color:var(--red)]"
                        }`}
                      >
                        {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                      </button>
                    )}
                    <span className="font-display flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[color:var(--red)] text-xs font-black text-white shadow-xs">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-[color:var(--brown)]">
                        {dish.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-[rgba(61,36,21,0.68)]">
                        <span className="truncate max-w-[120px]">{dish.restaurant_name}</span>
                        <span>·</span>
                        <span className="font-bold text-[color:var(--brown)]">₹{dish.price}</span>
                        <span>·</span>
                        <span className="font-bold text-[color:var(--teal)]">{dish.eta_mins}m</span>
                        {dish.jain_friendly && (
                          <span className="rounded-full bg-[color:var(--teal)]/15 px-1.5 text-[9.5px] font-bold text-[#165e56]">
                            Jain
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {isSelected && onSelectMultipleDishes ? (
                    <div className="flex shrink-0 items-center gap-1 rounded-full border border-[color:var(--red)]/40 bg-white px-1 py-0.5">
                      <button
                        type="button"
                        onClick={() => adjustDishQty(dish.dish_id, -1)}
                        aria-label={`Decrease ${dish.name} quantity`}
                        className="grid h-5 w-5 place-items-center rounded-full text-[color:var(--brown)] hover:bg-[color:var(--cream)] cursor-pointer"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-4 text-center text-[11px] font-extrabold text-[color:var(--red)]">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustDishQty(dish.dish_id, 1)}
                        aria-label={`Increase ${dish.name} quantity`}
                        className="grid h-5 w-5 place-items-center rounded-full text-[color:var(--brown)] hover:bg-[color:var(--cream)] cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    onSelectDish && (
                      <button
                        type="button"
                        onClick={() => onSelectDish(idx + 1, dish)}
                        className="shrink-0 rounded-full border border-[color:var(--red)]/35 bg-[color:var(--cream)] px-2.5 py-1 text-[10.5px] font-extrabold text-[color:var(--red)] hover:bg-[color:var(--red)] hover:text-white transition cursor-pointer"
                      >
                        + Add
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>

          {onSelectMultipleDishes && selectedEntries.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[color:var(--red)]/35 bg-[#fffaf1] px-3 py-2 shadow-[0_6px_16px_rgba(80,40,10,0.08)]">
              <div className="flex items-center gap-2 text-[11.5px] font-semibold text-[color:var(--brown)]">
                <ShoppingBag className="h-3.5 w-3.5 text-[color:var(--red)]" />
                <span>
                  <strong>{selectedTotalItems}</strong>{" "}
                  {selectedTotalItems === 1 ? "item" : "items"}
                  {selectedKitchenCount >= 2 && (
                    <span className="ml-1 rounded-full bg-[color:var(--orange)]/15 px-1.5 py-0.5 text-[10px] font-bold text-[color:var(--rust)]">
                      {selectedKitchenCount} separate receipts
                    </span>
                  )}{" "}
                  · Est. ₹{selectedSubtotal}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedMap({})}
                  className="rounded-full px-2.5 py-1 text-[10.5px] font-bold text-[rgba(61,36,21,0.65)] hover:text-[color:var(--brown)] cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectMultipleDishes(selectedEntries);
                    setSelectedMap({});
                  }}
                  className="rounded-full bg-[color:var(--red)] px-3 py-1 text-[10.5px] font-extrabold text-white shadow-xs hover:bg-[color:var(--red-deep)] transition cursor-pointer"
                >
                  Add Selected ({selectedTotalItems})
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {previewData?.confirmation_id && previewData.pricing && onConfirmOrder && (
        <div className="rounded-[20px] border-2 border-[rgba(61,36,21,0.2)] bg-[#fffaf1] p-4 shadow-[0_10px_24px_rgba(80,40,10,0.12)]">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div>
              <div className="text-[10.5px] font-extrabold uppercase tracking-[0.16em] text-[color:var(--orange)]">
                Order Preview
              </div>
              <div className="font-display text-base text-[color:var(--brown)]">
                {previewData.restaurant?.name ?? "Restaurant"} · ~{previewData.eta_mins ?? 30} min
              </div>
            </div>
            <span className="rounded-full bg-[color:var(--cream)] px-2.5 py-0.5 font-mono text-[10px] font-bold text-[color:var(--brown)] border border-[rgba(61,36,21,0.14)]">
              {previewData.confirmation_id}
            </span>
          </div>

          {previewData.receipts && previewData.receipts.length >= 2 ? (
            <div className="space-y-2.5 mb-2.5">
              {previewData.receipts.map((rec, rIdx) => (
                <div
                  key={rec.restaurant_id ?? rIdx}
                  className="rounded-xl border border-dashed border-[rgba(61,36,21,0.28)] bg-[color:var(--cream)]/45 p-3"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[color:var(--red)]">
                      Receipt {rIdx + 1} of {previewData.receipts!.length} ·{" "}
                      {rec.restaurant_name}
                    </span>
                    <span className="text-[10px] font-bold text-[color:var(--teal)]">
                      ~{rec.eta_mins ?? 30}m
                    </span>
                  </div>
                  <div className="divide-y divide-dashed divide-[rgba(61,36,21,0.14)] text-xs mb-1.5">
                    {(rec.items ?? []).map((item, idx) => (
                      <div key={`${item.name}-${idx}`} className="flex justify-between py-1">
                        <span className="text-[color:var(--brown)]">
                          {item.quantity}× {item.name}
                        </span>
                        <span className="font-bold text-[color:var(--brown)]">
                          ₹{item.line_total}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-0.5 border-t border-dashed border-[rgba(61,36,21,0.18)] pt-1.5 text-[11px] text-[rgba(61,36,21,0.78)]">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span>₹{rec.pricing?.items_subtotal ?? 0}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Packaging</span>
                      <span>₹{rec.pricing?.packaging_fee ?? 0}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Delivery</span>
                      <span>₹{rec.pricing?.delivery_fee ?? 0}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Taxes (5% GST)</span>
                      <span>₹{rec.pricing?.taxes ?? 0}</span>
                    </div>
                    <div className="flex justify-between pt-1 text-xs font-bold text-[color:var(--brown)]">
                      <span>Receipt Total</span>
                      <span>₹{rec.pricing?.grand_total ?? 0}</span>
                    </div>
                  </div>
                </div>
              ))}
              <div className="flex justify-between border-t-2 border-[rgba(61,36,21,0.18)] pt-2 text-sm font-bold text-[color:var(--brown)]">
                <span>Combined Grand Total</span>
                <span className="font-display text-lg text-[color:var(--red)]">
                  ₹{previewData.pricing.grand_total}
                </span>
              </div>
            </div>
          ) : (
            <>
              <div className="divide-y divide-dashed divide-[rgba(61,36,21,0.16)] text-xs mb-2.5">
                {(previewData.pricing.items ?? []).map((item, idx) => (
                  <div key={`${item.name}-${idx}`} className="flex justify-between py-1.5">
                    <span className="text-[color:var(--brown)]">
                      {item.quantity}× {item.name}
                    </span>
                    <span className="font-bold text-[color:var(--brown)]">₹{item.line_total}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-0.5 border-t border-dashed border-[rgba(61,36,21,0.2)] pt-2 text-xs text-[rgba(61,36,21,0.78)]">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>₹{previewData.pricing.items_subtotal}</span>
                </div>
                <div className="flex justify-between">
                  <span>Packaging</span>
                  <span>₹{previewData.pricing.packaging_fee}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery</span>
                  <span>₹{previewData.pricing.delivery_fee}</span>
                </div>
                <div className="flex justify-between">
                  <span>Taxes (5% GST)</span>
                  <span>₹{previewData.pricing.taxes}</span>
                </div>
                <div className="flex justify-between pt-1.5 text-sm font-bold text-[color:var(--brown)]">
                  <span>Grand Total</span>
                  <span className="font-display text-lg text-[color:var(--red)]">
                    ₹{previewData.pricing.grand_total}
                  </span>
                </div>
              </div>
            </>
          )}

          {previewData.requires_high_value_ack && (
            <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[color:var(--orange)]/40 bg-[color:var(--orange)]/12 p-2.5 text-xs text-[color:var(--rust)] font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{previewData.high_value_warning}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() =>
              onConfirmOrder(
                previewData.confirmation_id!,
                Boolean(previewData.requires_high_value_ack),
              )
            }
            className={`btn-pill mt-3 w-full ${
              previewData.requires_high_value_ack
                ? "bg-[color:var(--orange)]!"
                : "bg-[color:var(--teal)]!"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {previewData.requires_high_value_ack
              ? `CONFIRM HIGH-VALUE (₹${previewData.pricing.grand_total})`
              : `CONFIRM & PLACE ORDER (₹${previewData.pricing.grand_total})`}
          </button>
        </div>
      )}
    </div>
  );
}
