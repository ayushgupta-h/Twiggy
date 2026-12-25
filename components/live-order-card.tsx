"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, PackageCheck, XCircle } from "lucide-react";

export interface TrackedOrderData {
  order_id: string;
  order_code: string;
  status: string;
  restaurant_id?: string;
  restaurant_name: string;
  confirmation_id?: string;
  items_subtotal?: number;
  packaging_fee?: number;
  delivery_fee?: number;
  taxes?: number;
  grand_total: number;
  eta_mins: number;
  eta_remaining_mins: number;
  cancellable: boolean;
  delivery_address: string;
  placed_at?: string;
  cancel_reason?: string | null;
  timeline: Array<{
    status: string;
    label: string;
    timestamp: string | null;
    completed: boolean;
    current: boolean;
  }>;
  items: Array<{
    dish_id?: string;
    name: string;
    unit_price?: number;
    quantity: number;
    line_total: number;
    special_instructions?: string | null;
    added_by?: string | null;
  }>;
}

const STEP_COLORS: Record<string, string> = {
  PLACED: "bg-[color:var(--wine)]",
  ACCEPTED: "bg-[color:var(--magenta)]",
  PREPARING: "bg-[color:var(--orange)]",
  OUT_FOR_DELIVERY: "bg-[color:var(--red)]",
  DELIVERED: "bg-[color:var(--teal)]",
  CANCELLED: "bg-[color:var(--brown)]",
};

export function LiveOrderCard({
  orderId,
  initialOrder,
  compact = false,
  onOrderUpdate,
}: {
  orderId: string;
  initialOrder?: TrackedOrderData | null;
  compact?: boolean;
  onOrderUpdate?: (order: TrackedOrderData) => void;
}) {
  const [order, setOrder] = useState<TrackedOrderData | null>(initialOrder ?? null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    if (!orderId) return;
    const es = new EventSource(`/api/orders/${encodeURIComponent(orderId)}/stream`);

    const onStatus = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as TrackedOrderData;
        setOrder(data);
        onOrderUpdate?.(data);
      } catch {
        // ignore malformed event
      }
    };

    es.addEventListener("status", onStatus as EventListener);
    es.onerror = () => {
      es.close();
    };

    return () => {
      es.removeEventListener("status", onStatus as EventListener);
      es.close();
    };
  }, [orderId, onOrderUpdate]);

  const handleCancel = async () => {
    if (!order) return;
    setCancelling(true);
    setCancelError(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.order_id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled by user from live tracker" }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: TrackedOrderData;
        error?: { message?: string };
      };
      if (json.ok && json.data) {
        setOrder(json.data);
        onOrderUpdate?.(json.data);
      } else {
        setCancelError(json.error?.message ?? "Could not cancel order.");
      }
    } catch {
      setCancelError("Network error while cancelling.");
    } finally {
      setCancelling(false);
    }
  };

  if (!order) {
    return (
      <div className="rounded-[18px] border border-[rgba(61,36,21,0.16)] bg-[#fffaf1] p-3 text-xs font-medium text-[rgba(61,36,21,0.6)] animate-pulse">
        Connecting to live order stream...
      </div>
    );
  }

  const badgeColor = STEP_COLORS[order.status] ?? "bg-[color:var(--brown)]";

  return (
    <div className="rounded-[20px] border border-[rgba(61,36,21,0.16)] bg-[#fffaf1] p-3.5 shadow-[0_6px_18px_rgba(80,40,10,0.07)]">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-bold text-[color:var(--brown)]">
              {order.order_code}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold text-white ${badgeColor}`}
            >
              {order.status.replaceAll("_", " ")}
            </span>
          </div>
          <div className="mt-0.5 text-xs font-semibold text-[rgba(61,36,21,0.75)]">
            {order.restaurant_name}
          </div>
        </div>
        <div className="text-right">
          <div className="font-display text-sm text-[color:var(--brown)]">₹{order.grand_total}</div>
          {order.status !== "DELIVERED" && order.status !== "CANCELLED" && (
            <div className="flex items-center justify-end gap-1 text-[11px] text-[color:var(--orange)] font-bold">
              <Clock className="h-3 w-3" />
              {order.eta_remaining_mins} min
            </div>
          )}
        </div>
      </div>

      <div className={`mt-3 space-y-1.5 ${compact ? "text-[11px]" : "text-xs"}`}>
        {order.timeline.map((step) => (
          <div key={step.status} className="flex items-center gap-2">
            {step.status === "CANCELLED" ? (
              <XCircle className="h-3.5 w-3.5 text-[color:var(--red)] shrink-0" />
            ) : step.completed ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-[color:var(--teal)] shrink-0" />
            ) : (
              <PackageCheck className="h-3.5 w-3.5 text-[rgba(61,36,21,0.28)] shrink-0" />
            )}
            <span
              className={
                step.current
                  ? "font-bold text-[color:var(--brown)]"
                  : step.completed
                    ? "text-[rgba(61,36,21,0.78)]"
                    : "text-[rgba(61,36,21,0.42)]"
              }
            >
              {step.label}
            </span>
          </div>
        ))}
      </div>

      {!compact && order.items.length > 0 && (
        <div className="mt-2.5 border-t border-dashed border-[rgba(61,36,21,0.16)] pt-2 text-[11px] text-[rgba(61,36,21,0.78)]">
          {order.items.map((i, idx) => (
            <div key={`${i.name}-${idx}`} className="flex justify-between">
              <span>
                {i.quantity}× {i.name}
              </span>
              <span className="font-semibold">₹{i.line_total}</span>
            </div>
          ))}
        </div>
      )}

      {cancelError && (
        <div className="mt-2 rounded-lg bg-[color:var(--red)]/10 px-2 py-1 text-[11px] font-medium text-[color:var(--red-deep)]">
          {cancelError}
        </div>
      )}

      {order.cancellable && (
        <button
          type="button"
          onClick={handleCancel}
          disabled={cancelling}
          className="mt-2.5 w-full rounded-full border border-[color:var(--red)]/35 bg-[color:var(--red)]/8 px-2.5 py-1.5 text-[11px] font-bold text-[color:var(--red-deep)] hover:bg-[color:var(--red)] hover:text-white disabled:opacity-50 transition cursor-pointer"
        >
          {cancelling ? "Cancelling..." : "Cancel Order"}
        </button>
      )}
    </div>
  );
}
