import { describe, expect, it } from "vitest";
import {
  calculateDeliveryEtaMins,
  DISPATCH_BUFFER_MINS,
  haversineKm,
  URBAN_SPEED_KMH,
} from "@/src/domain/eta";

describe("eta engine", () => {
  it("computes zero distance for identical coordinates", () => {
    expect(haversineKm(12.9715, 77.5877, 12.9715, 77.5877)).toBe(0);
    const res = calculateDeliveryEtaMins(
      15,
      { lat: 12.9715, lng: 77.5877 },
      { lat: 12.9715, lng: 77.5877 },
    );
    expect(res.travel_minutes).toBe(0);
    expect(res.eta_mins).toBe(15 + DISPATCH_BUFFER_MINS);
  });

  it("matches deterministic Haversine formula with 22 km/h urban speed + 5 min buffer", () => {
    const user = { lat: 12.9715, lng: 77.5877 };
    const rest = { lat: 13.04221, lng: 77.61355 }; // R001
    const dist = haversineKm(user.lat, user.lng, rest.lat, rest.lng);
    expect(dist).toBeGreaterThan(7);
    expect(dist).toBeLessThan(9);

    const eta = calculateDeliveryEtaMins(10, user, rest);
    const expectedTravel = Math.ceil((dist / URBAN_SPEED_KMH) * 60);
    expect(eta.travel_minutes).toBe(expectedTravel);
    expect(eta.eta_mins).toBe(10 + expectedTravel + DISPATCH_BUFFER_MINS);
  });
});
