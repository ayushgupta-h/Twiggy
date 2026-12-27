"use client";

import { useState } from "react";
import { AlertTriangle, Copy, Minus, Plus, ReceiptText, ShoppingBag, Users } from "lucide-react";
import { LiveOrderCard, type TrackedOrderData } from "./live-order-card";

export interface CartReceiptData {
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  is_open: boolean;
  eta_mins: number;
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
}

export interface CartSidebarData {
  cart_id: string | null;
  restaurant: {
    restaurant_id: string;
    name: string;
    city: string;
    is_open: boolean;
    eta_mins: number;
  } | null;
  receipts?: CartReceiptData[];
  items: Array<{
    dish_id: string;
    restaurant_id?: string;
    restaurant_name?: string;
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
  onUpdateItemQty,
  onAskPreview,
  onOrderUpdate,
  onViewAllOrders,
}: {
  cart: CartSidebarData | null;
  activeOrders: TrackedOrderData[];
  onClearCart: () => void;
  onUpdateItemQty?: (dishId: string, quantity: number) => void;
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

  const receipts: CartReceiptData[] =
    cart && cart.receipts && cart.receipts.length > 0
      ? cart.receipts
      : cart && cart.restaurant && cart.items.length > 0
        ? [
            {
              restaurant_id: cart.restaurant.restaurant_id,
              restaurant_name: cart.restaurant.name,
              city: cart.restaurant.city,
              is_open: cart.restaurant.is_open,
              eta_mins: cart.restaurant.eta_mins,
              items: cart.items,
              pricing: cart.pricing,
            },
          ]
        : [];
  const isMultiReceipt = receipts.length >= 2;

  return (
    <aside className="flex h-full flex-col gap-5 overflow-y-auto border-l border-[rgba(61,36,21,0.16)] bg-[#efe0c8]/85 p-4">
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <h2 className="font-display flex items-center gap-1.5 text-[15px] tracking-[0.02em] text-[color:var(--brown)]">
              <ShoppingBag className="h-4 w-4 text-[color:var(--red)]" />
              LIVE CART
            </h2>
            {isMultiReceipt && (
              <span className="rounded-full bg-[color:var(--red)]/12 px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wider text-[color:var(--red)]">
                {receipts.length} Receipts
              </span>
            )}
          </div>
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
            Your cart is empty. Select multiple dishes or ask Genie to add items.
          </div>
        ) : (
          <div className="space-y-3">
            {receipts.map((receipt, idx) => (
              <div
                key={receipt.restaurant_id}
                className="rounded-[20px] border border-[rgba(61,36,21,0.18)] bg-[#fffaf1] p-3.5 shadow-[0_8px_20px_rgba(80,40,10,0.08)] space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    {isMultiReceipt && (
                      <div className="mb-0.5 flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-[color:var(--red)]">
                        <ReceiptText className="h-3 w-3" />
                        Receipt {idx + 1} of {receipts.length}
                      </div>
                    )}
                    <div className="font-display text-base leading-tight text-[color:var(--brown)]">
                      {receipt.restaurant_name}
                    </div>
                    <div className="mt-0.5 text-[11px] font-semibold text-[color:var(--orange)]">
                      {receipt.city} · ETA ~{receipt.eta_mins} min
                    </div>
                  </div>
                  {!receipt.is_open && (
                    <span className="rounded-full bg-[color:var(--red)]/12 px-2 py-0.5 text-[9.5px] font-bold text-[color:var(--red-deep)]">
                      Closed
                    </span>
                  )}
                </div>

                <div className="divide-y divide-dashed divide-[rgba(61,36,21,0.16)] text-xs">
                  {receipt.items.map((item) => (
                    <div
                      key={item.dish_id}
                      className="flex items-center justify-between gap-2 py-1.5"
                    >
                      <span className="min-w-0 flex-1 text-[color:var(--brown)]">
                        <span className="font-bold">{item.quantity}×</span> {item.name}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {onUpdateItemQty && (
                          <div className="flex items-center gap-0.5 rounded-full border border-[rgba(61,36,21,0.18)] bg-white px-0.5 py-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateItemQty(item.dish_id, Math.max(0, item.quantity - 1))
                              }
                              aria-label={`Decrease ${item.name}`}
                              className="grid h-4 w-4 place-items-center rounded-full text-[color:var(--brown)] hover:bg-[color:var(--cream)] cursor-pointer"
                            >
                              <Minus className="h-2.5 w-2.5" />
                            </button>
                            <span className="w-3.5 text-center text-[10px] font-bold text-[color:var(--brown)]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateItemQty(item.dish_id, item.quantity + 1)}
                              aria-label={`Increase ${item.name}`}
                              className="grid h-4 w-4 place-items-center rounded-full text-[color:var(--brown)] hover:bg-[color:var(--cream)] cursor-pointer"
                            >
                              <Plus className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        )}
                        <span className="min-w-[40px] text-right font-bold text-[color:var(--brown)]">
                          ₹{item.line_total}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1 border-t border-dashed border-[rgba(61,36,21,0.2)] pt-2 text-[11px] text-[rgba(61,36,21,0.75)]">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>₹{receipt.pricing.items_subtotal}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Packaging</span>
                    <span>₹{receipt.pricing.packaging_fee}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Delivery</span>
                    <span>₹{receipt.pricing.delivery_fee}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Taxes (5% GST)</span>
                    <span>₹{receipt.pricing.taxes}</span>
                  </div>
                  <div className="flex justify-between pt-1.5 text-xs font-bold text-[color:var(--brown)]">
                    <span>{isMultiReceipt ? `Receipt ${idx + 1} Total` : "Grand Total"}</span>
                    <span
                      className={
                        isMultiReceipt
                          ? "font-display text-sm text-[color:var(--brown)]"
                          : "font-display text-lg text-[color:var(--red)]"
                      }
                    >
                      ₹{receipt.pricing.grand_total}
                    </span>
                  </div>
                </div>
              </div>
            ))}

            {/* Combined Checkout Card */}
            <div className="rounded-[22px] border border-[rgba(61,36,21,0.18)] bg-[#fffaf1] p-4 shadow-[0_10px_24px_rgba(80,40,10,0.09)] space-y-3">
              {isMultiReceipt && (
                <div className="space-y-1 text-xs">
                  <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[rgba(61,36,21,0.58)]">
                    Combined Total ({receipts.length} Receipts)
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-[11px] text-[rgba(61,36,21,0.7)]">
                      {receipts.map((r) => `₹${r.pricing.grand_total}`).join(" + ")}
                    </span>
                    <span className="font-display text-xl text-[color:var(--red)]">
                      ₹{cart.pricing.grand_total}
                    </span>
                  </div>
                </div>
              )}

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

              {!isMultiReceipt && (
                <button
                  type="button"
                  onClick={handleStartGroup}
                  disabled={creatingGroup}
                  className="btn-pill btn-pill--outline w-full text-[11px]!"
                >
                  <Users className="h-3.5 w-3.5 text-[color:var(--red)]" />
                  {creatingGroup ? "CREATING..." : "START GROUP ORDER"}
                </button>
              )}

              {groupLink && !isMultiReceipt && (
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
