"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  ShieldCheck,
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

export interface ToolTracePillProps {
  toolName: string;
  state: string;
  input: unknown;
  output: unknown;
  onConfirmOrder?: (confirmationId: string, highValue: boolean) => void;
}

export function ToolTracePill({
  toolName,
  state,
  input,
  output,
  onConfirmOrder,
}: ToolTracePillProps) {
  const [expanded, setExpanded] = useState(false);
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

  const previewData =
    toolName === "preview_order" && envelope?.ok && envelope.data
      ? (envelope.data as {
          confirmation_id?: string;
          eta_mins?: number;
          requires_high_value_ack?: boolean;
          high_value_warning?: string | null;
          restaurant?: { name?: string };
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
