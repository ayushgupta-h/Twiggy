"use client";

import { useState } from "react";
import { AlertTriangle, Copy, ShoppingBag, Users } from "lucide-react";
import { LiveOrderCard, type TrackedOrderData } from "./live-order-card";

export interface CartSidebarData {
  cart_id: string | null;
  restaurant: {
    restaurant_id: string;
    name: string;
    city: string;
    is_open: boolean;
    eta_mins: number;
  } | null;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  pricing: {
    items_subtotal: number;
    packaging_fee: number;
    delivery_fee: number;
    taxes: number;
    grand_total: number;
  };
  budget: number;
  over_budget_by: number;
  requires_high_value_ack: boolean;
}

export function CartSidebar({
  cart,
  activeOrders,
  onClearCart,
  onAskPreview,
  onOrderUpdate,
  onViewAllOrders,
}: {
  cart: CartSidebarData | null;
  activeOrders: TrackedOrderData[];
  onClearCart: () => void;
  onAskPreview: () => void;
  onOrderUpdate: (order: TrackedOrderData) => void;
  onViewAllOrders?: () => void;
}) {
  const [groupLink, setGroupLink] = useState<string | null>(null);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const handleStartGroup = async () => {
    const restId = cart?.restaurant?.restaurant_id;
    if (!restId) return;
    setCreatingGroup(true);
    try {
      const res = await fetch("/api/group", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurant_id: restId }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { share_url: string; share_code: string };
      };
      if (json.ok && json.data) {
        setGroupLink(`/group/${json.data.share_code}`);
      }
    } finally {
      setCreatingGroup(false);
    }
  };

  const budgetPct =
    cart && cart.budget > 0
      ? Math.min(100, Math.round((cart.pricing.grand_total / cart.budget) * 100))
      : 0;

  return (
    <aside className="flex h-full flex-col gap-4 overflow-y-auto border-l border-neutral-200 bg-neutral-50/70 p-4">
      <div>
        <div className="flex items-center justify-between mb-2">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-neutral-900">
            <ShoppingBag className="h-4 w-4 text-orange-600" />
            Live Cart
          </h2>
          {cart && cart.items.length > 0 && (
            <button
              type="button"
              onClick={onClearCart}
              className="text-[11px] font-medium text-neutral-500 hover:text-red-600"
            >
              Clear
            </button>
          )}
        </div>

        {!cart || cart.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-neutral-300 bg-white p-4 text-center text-xs text-neutral-500">
            Your cart is empty. Ask Genie for a safe dish to get started.
          </div>
        ) : (
          <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm space-y-3">
            <div>
              <div className="text-sm font-semibold text-neutral-900">
                {cart.restaurant?.name}
              </div>
              <div className="text-[11px] text-neutral-500">
                {cart.restaurant?.city} · ETA ~{cart.restaurant?.eta_mins} min
              </div>
            </div>

            <div className="divide-y divide-neutral-100 text-xs">
              {cart.items.map((item) => (
                <div key={item.dish_id} className="flex justify-between py-1.5">
                  <span className="text-neutral-800">
                    {item.quantity}× {item.name}
                  </span>
                  <span className="font-medium">₹{item.line_total}</span>
                </div>
              ))}
            </div>

            <div className="space-y-1 border-t border-neutral-200 pt-2 text-[11px] text-neutral-600">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>₹{cart.pricing.items_subtotal}</span>
              </div>
              <div className="flex justify-between">
                <span>Packaging</span>
                <span>₹{cart.pricing.packaging_fee}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery</span>
                <span>₹{cart.pricing.delivery_fee}</span>
              </div>
              <div className="flex justify-between">
                <span>Taxes (5% GST)</span>
                <span>₹{cart.pricing.taxes}</span>
              </div>
              <div className="flex justify-between pt-1 text-sm font-bold text-neutral-900">
                <span>Grand Total</span>
                <span>₹{cart.pricing.grand_total}</span>
              </div>
            </div>

            {cart.budget > 0 && (
              <div>
                <div className="flex justify-between text-[10px] text-neutral-500 mb-1">
                  <span>Budget ₹{cart.budget}</span>
                  <span>
                    {cart.over_budget_by > 0
                      ? `Over by ₹${cart.over_budget_by}`
                      : `₹${cart.budget - cart.pricing.grand_total} left`}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-neutral-100 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      cart.over_budget_by > 0 ? "bg-red-500" : "bg-emerald-500"
                    }`}
                    style={{ width: `${budgetPct}%` }}
                  />
                </div>
              </div>
            )}

            {cart.requires_high_value_ack && (
              <div className="flex items-start gap-1.5 rounded-lg border border-orange-200 bg-orange-50 p-2 text-[11px] text-orange-800">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>Total &gt; ₹2,000 requires second confirmation.</span>
              </div>
            )}

            <button
              type="button"
              onClick={onAskPreview}
              className="w-full rounded-lg bg-orange-600 px-3 py-2 text-xs font-semibold text-white hover:bg-orange-700 transition"
            >
              Preview &amp; Checkout
            </button>

            <button
              type="button"
              onClick={handleStartGroup}
              disabled={creatingGroup}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
            >
              <Users className="h-3.5 w-3.5 text-orange-600" />
              {creatingGroup ? "Creating..." : "Start Group Order"}
            </button>

            {groupLink && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-2 text-[11px] text-indigo-900">
                <div className="font-semibold mb-1">Share link with friends:</div>
                <div className="flex items-center gap-1">
                  <a
                    href={groupLink}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate font-mono underline flex-1"
                  >
                    {groupLink}
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      navigator.clipboard?.writeText(`${window.location.origin}${groupLink}`)
                    }
                    className="rounded border border-indigo-200 bg-white p-1 hover:bg-indigo-100"
                    title="Copy link"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-bold text-neutral-900">Active &amp; Recent Orders</h2>
          {onViewAllOrders && (
            <button
              type="button"
              onClick={onViewAllOrders}
              className="text-[11px] font-semibold text-orange-600 hover:text-orange-700 cursor-pointer"
            >
              View all →
            </button>
          )}
        </div>
        {activeOrders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-neutral-300 bg-white p-4 text-center text-xs text-neutral-500">
            Placed orders stream live here (PLACED → DELIVERED).
          </div>
        ) : (
          <div className="space-y-2.5">
            {activeOrders.slice(0, 3).map((ord) => (
              <LiveOrderCard
                key={ord.order_id}
                orderId={ord.order_id}
                initialOrder={ord}
                compact
                onOrderUpdate={onOrderUpdate}
              />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
