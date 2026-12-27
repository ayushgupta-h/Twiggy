import { createHash } from "node:crypto";
import type { PricingSnapshot } from "@/src/db/schema";

export const GST_RATE = 0.05;

export interface PriceableItem {
  dish_id: string;
  name: string;
  unit_price: number;
  quantity: number;
  special_instructions?: string | null;
}

export interface FeeConfig {
  packagingFee: number;
  deliveryFee: number;
}

/**
 * Single reconciled pricing engine used identically across view_cart,
 * preview_order, place_order, and group order checkout so totals never diverge.
 */
export function calculateReconciledPricing(
  items: readonly PriceableItem[],
  fees: FeeConfig,
): PricingSnapshot {
  const lineItems = items
    .filter((i) => i.quantity > 0)
    .map((item) => ({
      dish_id: item.dish_id,
      name: item.name,
      unit_price: Math.round(item.unit_price),
      quantity: Math.round(item.quantity),
      line_total: Math.round(item.unit_price) * Math.round(item.quantity),
      special_instructions: item.special_instructions ?? null,
    }));

  const items_subtotal = lineItems.reduce((sum, i) => sum + i.line_total, 0);
  const hasItems = lineItems.length > 0;
  const packaging_fee = hasItems ? Math.round(fees.packagingFee) : 0;
  const delivery_fee = hasItems ? Math.round(fees.deliveryFee) : 0;
  const taxes = hasItems ? Math.round(items_subtotal * GST_RATE) : 0;
  const grand_total = items_subtotal + packaging_fee + delivery_fee + taxes;

  return {
    items_subtotal,
    packaging_fee,
    delivery_fee,
    taxes,
    grand_total,
    currency: "INR",
    items: lineItems,
  };
}

export interface RestaurantReceiptInput {
  restaurant_id: string;
  items: readonly PriceableItem[];
  fees: FeeConfig;
}

export interface RestaurantReceiptResult {
  restaurant_id: string;
  pricing: PricingSnapshot;
}

/**
 * Computes an independent reconciled receipt (subtotal, packaging, delivery,
 * 5% GST, grand_total) per restaurant and sums them into a single combined
 * PricingSnapshot so multi-restaurant carts never merge or drop fees.
 */
export function calculateMultiRestaurantPricing(
  groups: readonly RestaurantReceiptInput[],
): {
  receipts: RestaurantReceiptResult[];
  combined: PricingSnapshot;
} {
  const receipts: RestaurantReceiptResult[] = [];
  let items_subtotal = 0;
  let packaging_fee = 0;
  let delivery_fee = 0;
  let taxes = 0;
  let grand_total = 0;
  const combinedItems: PricingSnapshot["items"] = [];

  for (const group of groups) {
    const pricing = calculateReconciledPricing(group.items, group.fees);
    if (pricing.items.length === 0) continue;
    receipts.push({ restaurant_id: group.restaurant_id, pricing });
    items_subtotal += pricing.items_subtotal;
    packaging_fee += pricing.packaging_fee;
    delivery_fee += pricing.delivery_fee;
    taxes += pricing.taxes;
    grand_total += pricing.grand_total;
    combinedItems.push(...pricing.items);
  }

  return {
    receipts,
    combined: {
      items_subtotal,
      packaging_fee,
      delivery_fee,
      taxes,
      grand_total,
      currency: "INR",
      items: combinedItems,
    },
  };
}

/**
 * Deterministic SHA-256 fingerprint of the cart contents + payable total.
 * Detects any silent mutation between preview_order and place_order.
 */
export function computeCartHash(
  restaurantId: string,
  items: readonly { dish_id: string; quantity: number }[],
  grandTotal: number,
): string {
  const sorted = items
    .filter((i) => i.quantity > 0)
    .map((i) => `${i.dish_id}:${i.quantity}`)
    .sort()
    .join(",");
  const canonical = `${restaurantId}|${sorted}|${Math.round(grandTotal)}`;
  return createHash("sha256").update(canonical).digest("hex");
}

export interface GroupParticipantSplitInput {
  participant_id: string;
  display_name: string;
  items_subtotal: number;
}

export interface GroupParticipantSplit {
  participant_id: string;
  display_name: string;
  items_subtotal: number;
  shared_fees_and_taxes: number;
  total_owed: number;
}

/**
 * Splits packaging_fee + delivery_fee + taxes proportionally by each participant's
 * items_subtotal, assigning any integer rounding remainder deterministically to
 * the largest spender so sum(total_owed) === pricing.grand_total.
 */
export function calculateGroupSplits(
  participants: readonly GroupParticipantSplitInput[],
  pricing: Pick<PricingSnapshot, "items_subtotal" | "packaging_fee" | "delivery_fee" | "taxes" | "grand_total">,
): GroupParticipantSplit[] {
  const sharedPool = pricing.packaging_fee + pricing.delivery_fee + pricing.taxes;

  if (participants.length === 0) return [];

  const active = participants.filter((p) => p.items_subtotal > 0);
  if (active.length === 0 || pricing.items_subtotal <= 0) {
    return participants.map((p) => ({
      participant_id: p.participant_id,
      display_name: p.display_name,
      items_subtotal: 0,
      shared_fees_and_taxes: 0,
      total_owed: 0,
    }));
  }

  const shares = new Map<string, number>();
  let allocated = 0;

  for (const p of active) {
    const share = Math.floor((sharedPool * p.items_subtotal) / pricing.items_subtotal);
    shares.set(p.participant_id, share);
    allocated += share;
  }

  const remainder = sharedPool - allocated;
  if (remainder !== 0) {
    const largest = [...active].sort((a, b) =>
      b.items_subtotal !== a.items_subtotal
        ? b.items_subtotal - a.items_subtotal
        : a.participant_id.localeCompare(b.participant_id),
    )[0];
    if (largest) {
      shares.set(largest.participant_id, (shares.get(largest.participant_id) ?? 0) + remainder);
    }
  }

  return participants.map((p) => {
    const shared = shares.get(p.participant_id) ?? 0;
    return {
      participant_id: p.participant_id,
      display_name: p.display_name,
      items_subtotal: p.items_subtotal,
      shared_fees_and_taxes: shared,
      total_owed: p.items_subtotal + shared,
    };
  });
}
