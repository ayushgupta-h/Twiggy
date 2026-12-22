import { describe, expect, it } from "vitest";
import {
  calculateGroupSplits,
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
});
