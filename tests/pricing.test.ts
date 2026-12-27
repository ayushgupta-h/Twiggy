import { describe, expect, it } from "vitest";
import {
  calculateGroupSplits,
  calculateMultiRestaurantPricing,
  calculateReconciledPricing,
  computeCartHash,
  GST_RATE,
} from "@/src/domain/pricing";

describe("pricing engine", () => {
  it("reconciles subtotal, fees, 5% GST, and grand_total identically", () => {
    const pricing = calculateReconciledPricing(
      [
        { dish_id: "D0001", name: "Mysore Masala Dosa", unit_price: 200, quantity: 2 },
        { dish_id: "D0002", name: "Idli Sambar", unit_price: 100, quantity: 1 },
      ],
      { packagingFee: 15, deliveryFee: 35 },
    );

    expect(pricing.items_subtotal).toBe(500);
    expect(pricing.taxes).toBe(Math.round(500 * GST_RATE));
    expect(pricing.packaging_fee).toBe(15);
    expect(pricing.delivery_fee).toBe(35);
    expect(pricing.grand_total).toBe(500 + 25 + 15 + 35);
  });

  it("charges zero fees and taxes for an empty cart", () => {
    const pricing = calculateReconciledPricing([], { packagingFee: 20, deliveryFee: 40 });
    expect(pricing.items_subtotal).toBe(0);
    expect(pricing.packaging_fee).toBe(0);
    expect(pricing.delivery_fee).toBe(0);
    expect(pricing.taxes).toBe(0);
    expect(pricing.grand_total).toBe(0);
  });

  it("produces order-independent cart hash that changes on any mutation", () => {
    const h1 = computeCartHash(
      "R001",
      [
        { dish_id: "D0002", quantity: 1 },
        { dish_id: "D0001", quantity: 2 },
      ],
      575,
    );
    const h2 = computeCartHash(
      "R001",
      [
        { dish_id: "D0001", quantity: 2 },
        { dish_id: "D0002", quantity: 1 },
      ],
      575,
    );
    const h3 = computeCartHash("R001", [{ dish_id: "D0001", quantity: 3 }], 575);

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it("splits group fees and taxes so participant totals sum exactly to grand_total", () => {
    const pricing = calculateReconciledPricing(
      [
        { dish_id: "D0001", name: "A", unit_price: 100, quantity: 1 },
        { dish_id: "D0002", name: "B", unit_price: 100, quantity: 1 },
        { dish_id: "D0003", name: "C", unit_price: 100, quantity: 1 },
      ],
      { packagingFee: 15, deliveryFee: 35 },
    );

    const splits = calculateGroupSplits(
      [
        { participant_id: "p1", display_name: "Asha", items_subtotal: 100 },
        { participant_id: "p2", display_name: "Rohan", items_subtotal: 100 },
        { participant_id: "p3", display_name: "Maya", items_subtotal: 100 },
      ],
      pricing,
    );

    const totalSplit = splits.reduce((sum, s) => sum + s.total_owed, 0);
    expect(totalSplit).toBe(pricing.grand_total);
  });

  it("computes independent receipts per restaurant and reconciles combined totals exactly", () => {
    const { receipts, combined } = calculateMultiRestaurantPricing([
      {
        restaurant_id: "R043",
        items: [
          { dish_id: "D1055", name: "Paneer Butter Masala", unit_price: 286, quantity: 2 },
          { dish_id: "D1052", name: "Dal Makhani", unit_price: 286, quantity: 1 },
        ],
        fees: { packagingFee: 15, deliveryFee: 35 },
      },
      {
        restaurant_id: "R031",
        items: [
          { dish_id: "D0800", name: "Veg Biryani", unit_price: 240, quantity: 1 },
        ],
        fees: { packagingFee: 20, deliveryFee: 45 },
      },
    ]);

    expect(receipts).toHaveLength(2);
    expect(receipts[0]!.restaurant_id).toBe("R043");
    expect(receipts[0]!.pricing.items_subtotal).toBe(858);
    expect(receipts[0]!.pricing.packaging_fee).toBe(15);
    expect(receipts[0]!.pricing.delivery_fee).toBe(35);
    expect(receipts[0]!.pricing.taxes).toBe(Math.round(858 * GST_RATE));

    expect(receipts[1]!.restaurant_id).toBe("R031");
    expect(receipts[1]!.pricing.items_subtotal).toBe(240);
    expect(receipts[1]!.pricing.packaging_fee).toBe(20);
    expect(receipts[1]!.pricing.delivery_fee).toBe(45);
    expect(receipts[1]!.pricing.taxes).toBe(Math.round(240 * GST_RATE));

    expect(combined.items_subtotal).toBe(
      receipts[0]!.pricing.items_subtotal + receipts[1]!.pricing.items_subtotal,
    );
    expect(combined.packaging_fee).toBe(35);
    expect(combined.delivery_fee).toBe(80);
    expect(combined.taxes).toBe(
      receipts[0]!.pricing.taxes + receipts[1]!.pricing.taxes,
    );
    expect(combined.grand_total).toBe(
      receipts[0]!.pricing.grand_total + receipts[1]!.pricing.grand_total,
    );
    expect(combined.items).toHaveLength(3);
  });
});
