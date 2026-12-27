"use client";

import { use, useEffect, useState } from "react";
import { AlertTriangle, Lock, Plus, Users } from "lucide-react";
import { CANONICAL_ALLERGENS, type UserDiet } from "@/src/domain/guardrails";

interface SafeMenuDish {
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  rating: number;
  prep_minutes: number;
}

interface GroupData {
  share_code: string;
  status: "OPEN" | "LOCKED" | "ORDERED";
  restaurant: {
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
  };
  participants: Array<{
    participant_id: string;
    display_name: string;
    diet: string;
    allergens: string[];
    is_host: boolean;
  }>;
  items: Array<{
    id: string;
    dish_id: string;
    name: string;
    quantity: number;
    line_total: number;
    added_by: string;
  }>;
  pricing: {
    items_subtotal: number;
    packaging_fee: number;
    delivery_fee: number;
    taxes: number;
    grand_total: number;
  };
  splits: Array<{
    participant_id: string;
    display_name: string;
    items_subtotal: number;
    shared_fees_and_taxes: number;
    total_owed: number;
  }>;
  cross_allergen_warnings: Array<{
    dish_name: string;
    added_by: string;
    affected_participant: string;
    message: string;
  }>;
  requires_high_value_ack: boolean;
}

export default function GroupOrderPage({
  params,
}: {
  params: Promise<{ shareCode: string }>;
}) {
  const { shareCode } = use(params);
  const [group, setGroup] = useState<GroupData | null>(null);
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [diet, setDiet] = useState<UserDiet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [menu, setMenu] = useState<SafeMenuDish[]>([]);
  const [filteredCount, setFilteredCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [previewInfo, setPreviewInfo] = useState<{
    confirmation_id: string;
    grand_total: number;
    requires_high_value_ack: boolean;
  } | null>(null);
  const [highValueAcked, setHighValueAcked] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);

  useEffect(() => {
    const es = new EventSource(`/api/group/${encodeURIComponent(shareCode)}/stream`);
    const onGroup = (ev: MessageEvent) => {
      try {
        setGroup(JSON.parse(ev.data) as GroupData);
      } catch {
        // ignore
      }
    };
    es.addEventListener("group", onGroup as EventListener);
    es.onerror = () => es.close();
    return () => {
      es.removeEventListener("group", onGroup as EventListener);
      es.close();
    };
  }, [shareCode]);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await fetch(`/api/group/${encodeURIComponent(shareCode)}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        display_name: displayName,
        diet,
        allergens,
      }),
    });
    const json = (await res.json()) as {
      ok: boolean;
      data?: {
        guest_token: string;
        safe_menu: SafeMenuDish[];
        filtered_unsafe_count: number;
        group: GroupData;
      };
      error?: { message?: string };
    };
    if (!json.ok || !json.data) {
      setError(json.error?.message ?? "Could not join group order.");
      return;
    }
    setGuestToken(json.data.guest_token);
    setMenu(json.data.safe_menu);
    setFilteredCount(json.data.filtered_unsafe_count);
    setGroup(json.data.group);
  };

  const handleAddItem = async (dishId: string) => {
    setError(null);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (guestToken) headers["x-group-token"] = guestToken;
    const res = await fetch(`/api/group/${encodeURIComponent(shareCode)}/items`, {
      method: "POST",
      headers,
      body: JSON.stringify({ dish_id: dishId, quantity: 1, mode: "add" }),
    });
    const json = (await res.json()) as {
      ok: boolean;
      data?: GroupData;
      error?: { message?: string };
    };
    if (!json.ok) {
      setError(json.error?.message ?? "Could not add item.");
      return;
    }
    if (json.data) setGroup(json.data);
  };

  const handleHostLockAndPreview = async () => {
    setError(null);
    const res = await fetch(`/api/group/${encodeURIComponent(shareCode)}/preview`, {
      method: "POST",
    });
    const json = (await res.json()) as {
      ok: boolean;
      data?: {
        confirmation_id: string;
        pricing: { grand_total: number };
        requires_high_value_ack: boolean;
      };
      error?: { message?: string };
    };
    if (!json.ok || !json.data) {
      setError(json.error?.message ?? "Only the host can lock & preview.");
      return;
    }
    setHighValueAcked(false);
    setPreviewInfo({
      confirmation_id: json.data.confirmation_id,
      grand_total: json.data.pricing.grand_total,
      requires_high_value_ack: json.data.requires_high_value_ack,
    });
  };

  const handleHostPlaceOrder = async () => {
    if (!previewInfo) return;
    if (previewInfo.requires_high_value_ack && !highValueAcked) {
      setError(
        `Please check the confirmation box below to explicitly acknowledge the ₹${previewInfo.grand_total} (>₹2,000) group order total.`,
      );
      return;
    }
    setPlacingOrder(true);
    setError(null);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "place",
          confirmation_id: previewInfo.confirmation_id,
          confirm_high_value: previewInfo.requires_high_value_ack ? highValueAcked : false,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: { message?: string };
      };
      if (!json.ok) {
        setError(json.error?.message ?? "Failed to place group order.");
      }
    } finally {
      setPlacingOrder(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-50 p-4 md:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-orange-600">
              <Users className="h-4 w-4" />
              Group Order · {shareCode}
            </div>
            <h1 className="mt-1 text-xl font-bold text-neutral-900">
              {group ? group.restaurant.name : "Loading group order..."}
            </h1>
            {group && (
              <p className="text-xs text-neutral-500">
                {group.restaurant.city} · {group.restaurant.cuisine} · Status:{" "}
                <strong className="text-neutral-800">{group.status}</strong>
              </p>
            )}
          </div>
          {group?.status === "OPEN" && (
            <button
              type="button"
              onClick={handleHostLockAndPreview}
              className="flex items-center gap-1.5 rounded-xl bg-neutral-900 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800"
            >
              <Lock className="h-3.5 w-3.5" />
              Host: Lock &amp; Preview
            </button>
          )}
        </header>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        {previewInfo && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-emerald-900">
                <div className="font-bold">Group order locked! Total: ₹{previewInfo.grand_total}</div>
                <div className="font-mono text-[11px]">{previewInfo.confirmation_id}</div>
              </div>
              <button
                type="button"
                disabled={placingOrder || (previewInfo.requires_high_value_ack && !highValueAcked)}
                onClick={handleHostPlaceOrder}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {placingOrder
                  ? "Placing..."
                  : previewInfo.requires_high_value_ack
                    ? `Confirm >₹2,000 Group Order (₹${previewInfo.grand_total})`
                    : `Place Group Order (₹${previewInfo.grand_total})`}
              </button>
            </div>
            {previewInfo.requires_high_value_ack && (
              <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={highValueAcked}
                  onChange={(e) => setHighValueAcked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-amber-600"
                />
                <span>
                  I explicitly re-confirm placing this high-value group order totaling{" "}
                  <strong>₹{previewInfo.grand_total}</strong> (above the ₹2,000 safety limit).
                </span>
              </label>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
          <section className="space-y-4">
            {!guestToken ? (
              <form
                onSubmit={handleJoin}
                className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm space-y-3"
              >
                <h2 className="text-sm font-bold text-neutral-900">
                  Join with your diet &amp; allergens
                </h2>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your name (e.g. Rohan)"
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                />
                <div className="flex flex-wrap gap-1.5">
                  {(["veg", "jain", "eggetarian", "nonveg"] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDiet(d)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium capitalize ${
                        diet === d
                          ? "border-orange-500 bg-orange-600 text-white"
                          : "border-neutral-200 bg-neutral-50 text-neutral-700"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CANONICAL_ALLERGENS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => toggleAllergen(a)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                        allergens.includes(a)
                          ? "border-red-400 bg-red-100 text-red-800"
                          : "border-neutral-200 bg-neutral-50 text-neutral-600"
                      }`}
                    >
                      No {a.replace("_", " ")}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  className="w-full rounded-xl bg-orange-600 py-2.5 text-xs font-semibold text-white hover:bg-orange-700"
                >
                  Browse My Safe Menu
                </button>
              </form>
            ) : (
              <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-bold text-neutral-900">
                    Safe Menu for {displayName}
                  </h2>
                  <span className="text-[11px] text-neutral-500">
                    {menu.length} safe · {filteredCount} filtered out
                  </span>
                </div>
                <div className="divide-y divide-neutral-100">
                  {menu.map((dish) => (
                    <div
                      key={dish.dish_id}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div>
                        <div className="text-xs font-semibold text-neutral-900">{dish.name}</div>
                        <div className="text-[11px] text-neutral-500">
                          {dish.veg_type} · Spice {dish.spice_level}/5 · ₹{dish.price}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={group?.status !== "OPEN"}
                        onClick={() => handleAddItem(dish.dish_id)}
                        className="flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <aside className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm space-y-4 h-fit">
            <h2 className="text-sm font-bold text-neutral-900">Live Group Cart</h2>

            {(group?.cross_allergen_warnings.length ?? 0) > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-1 text-[11px] text-amber-900">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Cross-Allergen Warning
                </div>
                {group?.cross_allergen_warnings.map((w, idx) => (
                  <p key={idx}>{w.message}</p>
                ))}
              </div>
            )}

            <div className="divide-y divide-neutral-100 text-xs">
              {(group?.items ?? []).map((item) => (
                <div key={item.id} className="flex justify-between py-1.5">
                  <div>
                    <div className="font-medium text-neutral-900">
                      {item.quantity}× {item.name}
                    </div>
                    <div className="text-[10px] text-neutral-500">Added by {item.added_by}</div>
                  </div>
                  <div className="font-semibold">₹{item.line_total}</div>
                </div>
              ))}
              {group && group.items.length === 0 && (
                <div className="py-3 text-center text-neutral-400">No items added yet.</div>
              )}
            </div>

            {group && (
              <div className="border-t border-neutral-200 pt-2.5 text-xs space-y-1 text-neutral-600">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>₹{group.pricing.items_subtotal}</span>
                </div>
                <div className="flex justify-between">
                  <span>Packaging + Delivery</span>
                  <span>₹{group.pricing.packaging_fee + group.pricing.delivery_fee}</span>
                </div>
                <div className="flex justify-between">
                  <span>Taxes (5% GST)</span>
                  <span>₹{group.pricing.taxes}</span>
                </div>
                <div className="flex justify-between pt-1 text-sm font-bold text-neutral-900">
                  <span>Grand Total</span>
                  <span>₹{group.pricing.grand_total}</span>
                </div>
              </div>
            )}

            {(group?.splits.length ?? 0) > 0 && (
              <div className="border-t border-neutral-200 pt-3">
                <h3 className="text-xs font-bold text-neutral-800 mb-1.5">Per-Person Splits</h3>
                <div className="space-y-1 text-xs">
                  {group?.splits.map((s) => (
                    <div key={s.participant_id} className="flex justify-between">
                      <span className="text-neutral-600">{s.display_name}</span>
                      <span className="font-semibold text-neutral-900">₹{s.total_owed}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
