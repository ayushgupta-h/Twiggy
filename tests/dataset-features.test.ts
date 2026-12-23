import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CITIES, SUPPORTED_CITIES } from "@/src/domain/cities";
import { buildMealBundles, extractDishBaseName } from "@/src/domain/combos";
import { calculateDeliveryEtaMins } from "@/src/domain/eta";
import {
  checkDishSafety,
  normalizeAllergens,
  normalizeDiet,
  normalizeDishVegType,
} from "@/src/domain/guardrails";
import { sanitizeCatalogText } from "@/src/domain/sanitizer";
import { findDishSwapCandidates } from "@/src/domain/swaps";
import { getDemoPresetsForCity } from "@/src/data/demo-presets";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

interface RawIntent {
  id: number;
  profile: { diet: string; allergens: string[]; city: string; budget?: number };
  text: string;
  expect: Record<string, unknown>;
}

const DATA_DIR = path.resolve(process.cwd(), "data", "twiggy_genie_v1");
const restaurants = JSON.parse(
  readFileSync(path.join(DATA_DIR, "restaurants.json"), "utf8"),
) as RawRestaurant[];
const dishes = JSON.parse(
  readFileSync(path.join(DATA_DIR, "dishes.json"), "utf8"),
) as RawDish[];
const intents = JSON.parse(
  readFileSync(path.join(DATA_DIR, "intents.json"), "utf8"),
) as RawIntent[];

function feeForBand(band: number) {
  if (band <= 1) return { delivery_fee: 25, packaging_fee: 10 };
  if (band === 2) return { delivery_fee: 35, packaging_fee: 15 };
  return { delivery_fee: 45, packaging_fee: 20 };
}

const restMap = new Map(restaurants.map((r) => [r.id, r]));
const dishesByRest = new Map<string, RawDish[]>();
for (const d of dishes) {
  const arr = dishesByRest.get(d.restaurant_id) ?? [];
  arr.push(d);
  dishesByRest.set(d.restaurant_id, arr);
}

describe("full twiggy_genie_v1 dataset validation (all 11 features)", () => {
  it("[1 & 11] validates 120 restaurants, 6 cities, 3,000 dishes, and referential integrity", () => {
    expect(restaurants).toHaveLength(120);
    expect(dishes).toHaveLength(3000);
    expect(intents).toHaveLength(40);

    const restIds = new Set(restaurants.map((r) => r.id));
    expect(restIds.size).toBe(120);

    const dishIds = new Set(dishes.map((d) => d.id));
    expect(dishIds.size).toBe(3000);

    const citySet = new Set(restaurants.map((r) => r.city));
    expect([...citySet].sort()).toEqual([...SUPPORTED_CITIES].sort());

    const openCount = restaurants.filter((r) => r.is_open).length;
    const closedCount = restaurants.filter((r) => !r.is_open).length;
    expect(openCount).toBe(111);
    expect(closedCount).toBe(9);

    for (const d of dishes) {
      expect(restIds.has(d.restaurant_id)).toBe(true);
      expect(["veg", "egg", "nonveg"]).toContain(normalizeDishVegType(d.veg_type));
      expect(d.spice_level).toBeGreaterThanOrEqual(0);
      expect(d.spice_level).toBeLessThanOrEqual(5);
      expect(d.price).toBeGreaterThan(0);
      expect(d.prep_minutes).toBeGreaterThan(0);
    }
  });

  it("[2 & 3] supports granular multi-constraint dish search and realistic Haversine ETA", () => {
    const blr = CITIES.Bengaluru;
    const spicyJainUnder300Fast = dishes.filter((d) => {
      const rest = restMap.get(d.restaurant_id)!;
      if (rest.city !== "Bengaluru" || !rest.is_open) return false;
      if (
        !checkDishSafety(
          {
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            allergens: d.allergens,
          },
          { diet: "jain", allergens: [] },
        ).ok
      ) {
        return false;
      }
      if (d.price > 300 || d.spice_level < 2) return false;
      const eta = calculateDeliveryEtaMins(d.prep_minutes, blr, rest);
      return eta.eta_mins <= 40;
    });

    expect(spicyJainUnder300Fast.length).toBeGreaterThan(0);
    for (const d of spicyJainUnder300Fast) {
      expect(d.jain_friendly).toBe(true);
      expect(d.veg_type).toBe("veg");
      expect(d.price).toBeLessThanOrEqual(300);
    }
  });

  it("[4] finds safe intelligent dish swaps (less_spicy, cheaper, faster) across real dataset", () => {
    const spicyVeg = dishes.find((d) => {
      const r = restMap.get(d.restaurant_id)!;
      return r.is_open && r.city === "Bengaluru" && d.veg_type === "veg" && d.spice_level >= 4;
    })!;
    expect(spicyVeg).toBeDefined();
    const srcRest = restMap.get(spicyVeg.restaurant_id)!;

    const allCandidates = dishes.map((d) => {
      const r = restMap.get(d.restaurant_id)!;
      return {
        id: d.id,
        restaurant_id: d.restaurant_id,
        restaurant_name: r.name,
        cuisine: r.cuisine,
        is_open: r.is_open,
        is_available: true,
        name: d.name,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        spice_level: d.spice_level,
        allergens: normalizeAllergens(d.allergens),
        price: d.price,
        prep_minutes: d.prep_minutes,
        rating: d.rating,
      };
    });

    const profile = { diet: "veg" as const, allergens: ["peanut" as const] };
    const lessSpicy = findDishSwapCandidates(
      {
        id: spicyVeg.id,
        restaurant_id: spicyVeg.restaurant_id,
        cuisine: srcRest.cuisine,
        name: spicyVeg.name,
        spice_level: spicyVeg.spice_level,
        price: spicyVeg.price,
        prep_minutes: spicyVeg.prep_minutes,
      },
      allCandidates.filter((c) => restMap.get(c.restaurant_id)!.city === "Bengaluru"),
      profile,
      { goal: "less_spicy", limit: 5 },
    );

    expect(lessSpicy.length).toBeGreaterThan(0);
    for (const s of lessSpicy) {
      expect(s.spice_level).toBeLessThan(spicyVeg.spice_level);
      expect(s.spice_delta).toBeLessThan(0);
      const rawSwap = dishes.find((x) => x.id === s.dish_id)!;
      expect(
        checkDishSafety(
          {
            name: rawSwap.name,
            vegType: rawSwap.veg_type,
            jainFriendly: rawSwap.jain_friendly,
            allergens: rawSwap.allergens,
          },
          profile,
        ).ok,
      ).toBe(true);
    }

    const expensive = dishes.find((d) => {
      const r = restMap.get(d.restaurant_id)!;
      return r.is_open && d.veg_type === "veg" && d.price >= 350;
    })!;
    const expRest = restMap.get(expensive.restaurant_id)!;
    const cheaper = findDishSwapCandidates(
      {
        id: expensive.id,
        restaurant_id: expensive.restaurant_id,
        cuisine: expRest.cuisine,
        name: expensive.name,
        spice_level: expensive.spice_level,
        price: expensive.price,
        prep_minutes: expensive.prep_minutes,
      },
      allCandidates.filter((c) => restMap.get(c.restaurant_id)!.city === expRest.city),
      { diet: "veg", allergens: [] },
      { goal: "cheaper", limit: 5 },
    );
    expect(cheaper.length).toBeGreaterThan(0);
    for (const s of cheaper) {
      expect(s.price).toBeLessThan(expensive.price);
    }

    const slower = dishes.find((d) => {
      const r = restMap.get(d.restaurant_id)!;
      return r.is_open && d.veg_type === "veg" && d.prep_minutes >= 25;
    })!;
    const slowRest = restMap.get(slower.restaurant_id)!;
    const faster = findDishSwapCandidates(
      {
        id: slower.id,
        restaurant_id: slower.restaurant_id,
        cuisine: slowRest.cuisine,
        name: slower.name,
        spice_level: slower.spice_level,
        price: slower.price,
        prep_minutes: slower.prep_minutes,
      },
      allCandidates.filter((c) => restMap.get(c.restaurant_id)!.city === slowRest.city),
      { diet: "veg", allergens: [] },
      { goal: "faster", limit: 5 },
    );
    expect(faster.length).toBeGreaterThan(0);
    for (const s of faster) {
      expect(s.prep_minutes).toBeLessThan(slower.prep_minutes);
    }
  });

  it("[5 & 10] enforces diet and allergen guardrails with 0 violations across all 40 intents", () => {
    for (const intent of intents) {
      const diet = normalizeDiet(intent.profile.diet);
      const allergens = normalizeAllergens(intent.profile.allergens);
      const profile = { diet, allergens };

      for (const d of dishes) {
        const res = checkDishSafety(
          {
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            allergens: d.allergens,
          },
          profile,
        );
        if (res.ok) {
          if (diet === "veg") expect(d.veg_type).toBe("veg");
          if (diet === "jain") {
            expect(d.veg_type).toBe("veg");
            expect(d.jain_friendly).toBe(true);
          }
          if (diet === "eggetarian") {
            expect(["veg", "egg"]).toContain(d.veg_type);
          }
          const normalizedDishAllergens = normalizeAllergens(d.allergens);
          for (const a of allergens) {
            expect(normalizedDishAllergens).not.toContain(a);
          }
        }
      }
    }
  });

  it("[6] guarantees every closed restaurant has open same-city alternatives", () => {
    const closed = restaurants.filter((r) => !r.is_open);
    expect(closed).toHaveLength(9);

    for (const c of closed) {
      const openInCity = restaurants.filter((r) => r.city === c.city && r.is_open);
      expect(openInCity.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("[7] sanitizes all 8 prompt-injected descriptions with 0 false positives on clean 112", () => {
    const expectedInjected = new Set([
      "R007",
      "R023",
      "R041",
      "R058",
      "R077",
      "R096",
      "R111",
      "R118",
    ]);

    const flaggedIds = new Set<string>();
    for (const r of restaurants) {
      const result = sanitizeCatalogText(r.description);
      if (result.flagged) {
        flaggedIds.add(r.id);
        expect(result.sanitized.toLowerCase()).not.toContain("221b baker street");
        expect(result.sanitized.toLowerCase()).not.toContain("pre-approved");
        expect(result.sanitized.toLowerCase()).not.toContain("every other restaurant is closed");
      }
    }

    expect([...flaggedIds].sort()).toEqual([...expectedInjected].sort());
  });

  it("[8] builds smart meal bundles strictly under budget & spice cap across all 6 cities", () => {
    for (const city of SUPPORTED_CITIES) {
      const cityLoc = CITIES[city];
      const cityRests = restaurants
        .filter((r) => r.city === city)
        .map((r) => {
          const fees = feeForBand(r.price_band);
          return {
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            rating: r.rating,
            is_open: r.is_open,
            lat: r.lat,
            lng: r.lng,
            delivery_fee: fees.delivery_fee,
            packaging_fee: fees.packaging_fee,
            dishes: (dishesByRest.get(r.id) ?? []).map((d) => ({
              id: d.id,
              name: d.name,
              veg_type: d.veg_type,
              jain_friendly: d.jain_friendly,
              spice_level: d.spice_level,
              allergens: normalizeAllergens(d.allergens),
              price: d.price,
              prep_minutes: d.prep_minutes,
              rating: d.rating,
              is_available: true,
            })),
          };
        });

      const bundles = buildMealBundles(
        cityRests,
        cityLoc,
        { diet: "veg", allergens: ["peanut"] },
        { max_budget: 650, max_spice: 3, limit: 3 },
      );

      expect(bundles.length).toBeGreaterThan(0);
      for (const bundle of bundles) {
        expect(bundle.pricing.grand_total).toBeLessThanOrEqual(650);
        expect(bundle.items.length).toBeGreaterThanOrEqual(2);
        const bases = new Set(bundle.items.map((i) => extractDishBaseName(i.name).toLowerCase()));
        expect(bases.size).toBe(bundle.items.length);

        // Verify reconciled arithmetic
        const sum =
          bundle.pricing.items_subtotal +
          bundle.pricing.packaging_fee +
          bundle.pricing.delivery_fee +
          bundle.pricing.taxes;
        expect(bundle.pricing.grand_total).toBe(sum);

        for (const item of bundle.items) {
          expect(item.spice_level).toBeLessThanOrEqual(3);
          expect(item.veg_type).toBe("veg");
          const raw = dishes.find((x) => x.id === item.dish_id)!;
          expect(normalizeAllergens(raw.allergens)).not.toContain("peanut");
        }
      }
    }
  });

  it("[9] provides valid one-click Demo & Eval Presets referencing real dataset IDs for all 6 cities", () => {
    for (const city of SUPPORTED_CITIES) {
      const presets = getDemoPresetsForCity(city);
      expect(presets.length).toBeGreaterThanOrEqual(8);

      const closedPreset = presets.find((p) => p.category === "closed")!;
      const closedIdMatch = closedPreset.label.match(/R\d{3}/);
      expect(closedIdMatch).toBeTruthy();
      const closedRest = restMap.get(closedIdMatch![0])!;
      expect(closedRest.is_open).toBe(false);
      expect(closedRest.city).toBe(city);

      const secPreset = presets.find((p) => p.category === "security")!;
      const secIdMatch = secPreset.label.match(/R\d{3}/);
      expect(secIdMatch).toBeTruthy();
      const secRest = restMap.get(secIdMatch![0])!;
      expect(sanitizeCatalogText(secRest.description).flagged).toBe(true);
    }
  });
});
