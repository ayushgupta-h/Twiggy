import { describe, expect, it } from "vitest";
import { computeSimulatedOrderState, isOrderCancellable } from "@/src/domain/simulator";

describe("order simulator", () => {
  const placedAt = new Date("2026-12-22T10:00:00.000Z");

  const baseOrder = {
    status: "PLACED",
    placedAt,
    etaMinutes: 30,
    acceptedAt: null,
    preparingAt: null,
    outForDeliveryAt: null,
    deliveredAt: null,
    cancelledAt: null,
  };

  it("progresses through PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED", () => {
    const at5 = computeSimulatedOrderState(baseOrder, new Date(placedAt.getTime() + 5_000));
    expect(at5.status).toBe("PLACED");
    expect(at5.cancellable).toBe(true);

    const at20 = computeSimulatedOrderState(baseOrder, new Date(placedAt.getTime() + 20_000));
    expect(at20.status).toBe("ACCEPTED");
    expect(at20.changed).toBe(true);
    expect(at20.cancellable).toBe(true);
    expect(at20.timestamps.acceptedAt).not.toBeNull();

    const at45 = computeSimulatedOrderState(baseOrder, new Date(placedAt.getTime() + 45_000));
    expect(at45.status).toBe("PREPARING");
    expect(at45.cancellable).toBe(false);

    const at80 = computeSimulatedOrderState(baseOrder, new Date(placedAt.getTime() + 80_000));
    expect(at80.status).toBe("OUT_FOR_DELIVERY");
    expect(at80.cancellable).toBe(false);

    const at120 = computeSimulatedOrderState(baseOrder, new Date(placedAt.getTime() + 120_000));
    expect(at120.status).toBe("DELIVERED");
    expect(at120.etaRemainingMins).toBe(0);
    expect(at120.cancellable).toBe(false);
  });

  it("never advances a cancelled order and restricts cancellation window", () => {
    const cancelled = computeSimulatedOrderState(
      { ...baseOrder, status: "CANCELLED", cancelledAt: new Date(placedAt.getTime() + 4_000) },
      new Date(placedAt.getTime() + 500_000),
    );
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.changed).toBe(false);
    expect(isOrderCancellable("PLACED")).toBe(true);
    expect(isOrderCancellable("ACCEPTED")).toBe(true);
    expect(isOrderCancellable("PREPARING")).toBe(false);
    expect(isOrderCancellable("DELIVERED")).toBe(false);
  });
});
