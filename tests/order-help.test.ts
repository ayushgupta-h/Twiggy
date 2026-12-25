import { describe, expect, it } from "vitest";
import {
  createHelpTicketId,
  evaluateOrderHelpGuidance,
  ORDER_HELP_FAQS,
  ORDER_HELP_TOPICS,
} from "@/src/domain/order-help";

const baseOrder = {
  order_code: "TWG-4829",
  restaurant_name: "Spice Garden",
  grand_total: 420,
  eta_remaining_mins: 18,
};

describe("order help guidance & support helpers", () => {
  it("returns general guidance when no order is selected", () => {
    const res = evaluateOrderHelpGuidance(null);
    expect(res.canCancelNow).toBe(false);
    expect(res.headline).toMatch(/Select an order/i);
    expect(res.geniePrompt.length).toBeGreaterThan(10);
  });

  it("marks PLACED and ACCEPTED orders as eligible for instant cancellation", () => {
    for (const status of ["PLACED", "ACCEPTED"]) {
      const res = evaluateOrderHelpGuidance({
        ...baseOrder,
        status,
        cancellable: true,
      });
      expect(res.canCancelNow).toBe(true);
      expect(res.headline).toContain("TWG-4829");
      expect(res.guidance).toContain(status);
    }
  });

  it("closes cancellation window for PREPARING, OUT_FOR_DELIVERY, DELIVERED, and CANCELLED", () => {
    for (const status of ["PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]) {
      const res = evaluateOrderHelpGuidance({
        ...baseOrder,
        status,
        cancellable: false,
      });
      expect(res.canCancelNow).toBe(false);
      expect(res.headline).toContain("TWG-4829");
    }
  });

  it("provides topics, FAQs, and SUP-XXXX ticket IDs", () => {
    expect(ORDER_HELP_TOPICS.length).toBe(6);
    expect(ORDER_HELP_FAQS.length).toBe(5);
    expect(createHelpTicketId(42)).toBe("SUP-1042");
    expect(createHelpTicketId()).toMatch(/^SUP-\d{4}$/);
  });
});
