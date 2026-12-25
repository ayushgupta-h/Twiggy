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
    <aside className="flex h-full flex-col gap-5 overflow-y-auto border-l border-[rgba(61,36,21,0.16)] bg-[#efe0c8]/85 p-4">
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <h2 className="font-display flex items-center gap-1.5 text-[15px] tracking-[0.02em] text-[color:var(--brown)]">
            <ShoppingBag className="h-4 w-4 text-[color:var(--red)]" />
            LIVE CART
          </h2>
          {cart && cart.items.length > 0 && (
            <button
              type="button"
              onClick={onClearCart}
              className="text-[11px] font-bold text-[rgba(61,36,21,0.6)] hover:text-[color:var(--red)] cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {!cart || cart.items.length === 0 ? (
          <div className="rounded-[20px] border-2 border-dashed border-[rgba(61,36,21,0.2)] bg-[#fffaf1]/80 p-5 text-center text-xs font-medium text-[rgba(61,36,21,0.65)]">
            Your cart is empty. Ask Genie or browse Explore to add safe dishes.
          </div>
        ) : (
          <div className="rounded-[22px] border border-[rgba(61,36,21,0.18)] bg-[#fffaf1] p-4 shadow-[0_10px_24px_rgba(80,40,10,0.09)] space-y-3">
            <div>
              <div className="font-display text-base leading-tight text-[color:var(--brown)]">
                {cart.restaurant?.name}
              </div>
              <div className="mt-0.5 text-[11px] font-semibold text-[color:var(--orange)]">
                {cart.restaurant?.city} · ETA ~{cart.restaurant?.eta_mins} min
              </div>
            </div>

            <div className="divide-y divide-dashed divide-[rgba(61,36,21,0.16)] text-xs">
              {cart.items.map((item) => (
                <div key={item.dish_id} className="flex justify-between py-1.5">
                  <span className="text-[color:var(--brown)]">
                    {item.quantity}× {item.name}
                  </span>
                  <span className="font-bold text-[color:var(--brown)]">₹{item.line_total}</span>
                </div>
              ))}
            </div>

            <div className="space-y-1 border-t border-dashed border-[rgba(61,36,21,0.2)] pt-2 text-[11px] text-[rgba(61,36,21,0.75)]">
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
              <div className="flex justify-between pt-1.5 text-sm font-bold text-[color:var(--brown)]">
                <span>Grand Total</span>
                <span className="font-display text-lg text-[color:var(--red)]">
                  ₹{cart.pricing.grand_total}
                </span>
              </div>
            </div>

            {cart.budget > 0 && (
              <div>
                <div className="flex justify-between text-[10px] font-semibold text-[rgba(61,36,21,0.65)] mb-1">
                  <span>Budget ₹{cart.budget}</span>
                  <span>
                    {cart.over_budget_by > 0
                      ? `Over by ₹${cart.over_budget_by}`
                      : `₹${cart.budget - cart.pricing.grand_total} left`}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[color:var(--cream)] overflow-hidden border border-[rgba(61,36,21,0.1)]">
                  <div
                    className={`h-full transition-all rounded-full ${
                      cart.over_budget_by > 0
                        ? "bg-[color:var(--red)]"
                        : "bg-[color:var(--teal)]"
                    }`}
                    style={{ width: `${budgetPct}%` }}
                  />
                </div>
              </div>
            )}

            {cart.requires_high_value_ack && (
              <div className="flex items-start gap-1.5 rounded-xl border border-[color:var(--orange)]/40 bg-[color:var(--orange)]/12 p-2.5 text-[11px] font-medium text-[color:var(--rust)]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>Total &gt; ₹2,000 requires second confirmation.</span>
              </div>
            )}

            <button
              type="button"
              onClick={onAskPreview}
              className="btn-pill w-full"
            >
              PREVIEW &amp; CHECKOUT
            </button>

            <button
              type="button"
              onClick={handleStartGroup}
              disabled={creatingGroup}
              className="btn-pill btn-pill--outline w-full text-[11px]!"
            >
              <Users className="h-3.5 w-3.5 text-[color:var(--red)]" />
              {creatingGroup ? "CREATING..." : "START GROUP ORDER"}
            </button>

            {groupLink && (
              <div className="rounded-xl border border-[color:var(--wine)]/30 bg-[color:var(--wine)]/10 p-2.5 text-[11px] text-[color:var(--wine)]">
                <div className="font-bold mb-1">Share link with friends:</div>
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
                    className="rounded-lg border border-[color:var(--wine)]/30 bg-[#fffaf1] p-1 hover:bg-white cursor-pointer"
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
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="font-display text-[15px] tracking-[0.02em] text-[color:var(--brown)]">
            ACTIVE &amp; RECENT
          </h2>
          {onViewAllOrders && (
            <button
              type="button"
              onClick={onViewAllOrders}
              className="text-[11px] font-bold text-[color:var(--red)] hover:underline cursor-pointer"
            >
              View all →
            </button>
          )}
        </div>
        {activeOrders.length === 0 ? (
          <div className="rounded-[20px] border-2 border-dashed border-[rgba(61,36,21,0.2)] bg-[#fffaf1]/80 p-5 text-center text-xs font-medium text-[rgba(61,36,21,0.65)]">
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
