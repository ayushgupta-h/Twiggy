import type { PricingSnapshot } from "@/src/db/schema";
import { calculateDeliveryEtaMins, type GeoPoint } from "./eta";
import { checkDishSafety, type CanonicalAllergen, type UserDiet } from "./guardrails";
import { calculateReconciledPricing } from "./pricing";

export interface UserSafetyProfile {
  diet: UserDiet;
  allergens: readonly CanonicalAllergen[];
}

export type MealRole = "main" | "side" | "dessert";

export interface ComboCandidateDish {
  id: string;
  name: string;
  description?: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  is_available?: boolean;
}

export interface ComboCandidateRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  is_open: boolean;
  lat: number;
  lng: number;
  delivery_fee: number;
  packaging_fee: number;
  dishes: ComboCandidateDish[];
}

export interface BuildMealBundlesOptions {
  max_budget: number;
  max_spice?: number;
  max_eta_mins?: number;
  min_items?: number;
  max_items?: number;
  limit?: number;
}

export interface BuiltMealBundleItem {
  dish_id: string;
  name: string;
  role: MealRole;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface BuiltMealBundle {
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  cuisine: string;
  rating: number;
  eta_mins: number;
  roles: MealRole[];
  items: BuiltMealBundleItem[];
  pricing: PricingSnapshot;
  budget_remaining: number;
}

const DESSERT_RE =
  /\b(?:rasmalai|fruit custard|custard|chikki|gulab jamun|brownie|kulfi|halwa|ice cream|falooda)\b/i;

const SIDE_RE =
  /\b(?:medu vada|vada|manchurian|chilli paneer|fish fry|pani puri|dabeli|bhel puri|kathi roll|sprouts chaat|salad|jeera rice|raita|soup|fries|momos|upma)\b/i;

export function extractDishBaseName(name: string): string {
  return name.replace(/\s*\((?:Regular|Large|Special|Combo)\)\s*$/i, "").trim();
}

export function classifyDishRole(name: string, cuisine?: string): MealRole {
  if ((cuisine ?? "").toLowerCase() === "desserts" || DESSERT_RE.test(name)) {
    return "dessert";
  }
  if (SIDE_RE.test(name)) {
    return "side";
  }
  return "main";
}

function scoreBundle(
  items: BuiltMealBundleItem[],
  restaurantRating: number,
  etaMins: number,
  grandTotal: number,
  maxBudget: number,
): number {
  const uniqueRoles = new Set(items.map((i) => i.role)).size;
  const avgDishRating = items.reduce((s, i) => s + i.rating, 0) / Math.max(1, items.length);
  const budgetUtilization = maxBudget > 0 ? Math.min(1, grandTotal / maxBudget) : 0;

  return (
    uniqueRoles * 30 +
    items.length * 10 +
    avgDishRating * 10 +
    restaurantRating * 5 +
    budgetUtilization * 6 -
    etaMins * 0.25
  );
}

/**
 * Deterministic multi-item meal-bundle builder that strictly respects diet,
 * allergen, open-restaurant, spice ceiling, ETA cap, and reconciled grand_total budget.
 */
export function buildMealBundles(
  restaurants: ComboCandidateRestaurant[],
  userLoc: GeoPoint,
  profile: UserSafetyProfile,
  options: BuildMealBundlesOptions,
): BuiltMealBundle[] {
  const maxBudget = options.max_budget;
  if (maxBudget <= 0) return [];

  const minItems = Math.max(2, Math.min(3, options.min_items ?? 2));
  const maxItems = Math.max(minItems, Math.min(3, options.max_items ?? 3));
  const limit = Math.max(1, Math.min(10, options.limit ?? 3));

  const bestBundles: Array<{ bundle: BuiltMealBundle; score: number }> = [];

  for (const rest of restaurants) {
    if (!rest.is_open) continue;

    // 1. Filter dishes strictly by safety, availability, spice ceiling, and ETA cap
    const safeByBase = new Map<string, { dish: ComboCandidateDish; role: MealRole; eta: number }>();

    for (const d of rest.dishes) {
      if (d.is_available === false) continue;
      if (
        !checkDishSafety(
          {
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            allergens: d.allergens,
            description: d.description,
          },
          profile,
        ).ok
      ) {
        continue;
      }
      if (options.max_spice !== undefined && d.spice_level > options.max_spice) continue;
      if (d.price >= maxBudget) continue;

      const eta = calculateDeliveryEtaMins(d.prep_minutes, userLoc, rest).eta_mins;
      if (options.max_eta_mins !== undefined && eta > options.max_eta_mins) continue;

      const baseKey = extractDishBaseName(d.name).toLowerCase();
      const role = classifyDishRole(d.name, rest.cuisine);
      const existing = safeByBase.get(baseKey);

      if (
        !existing ||
        d.price < existing.dish.price ||
        (d.price === existing.dish.price && d.rating > existing.dish.rating)
      ) {
        safeByBase.set(baseKey, { dish: d, role, eta });
      }
    }

    const candidates = [...safeByBase.values()]
      .sort((a, b) => a.dish.price - b.dish.price || b.dish.rating - a.dish.rating)
      .slice(0, 12);

    if (candidates.length < minItems) continue;

    let bestForRest: { bundle: BuiltMealBundle; score: number } | null = null;

    const evaluateCombo = (picked: typeof candidates) => {
      const pricing = calculateReconciledPricing(
        picked.map((p) => ({
          dish_id: p.dish.id,
          name: p.dish.name,
          unit_price: p.dish.price,
          quantity: 1,
        })),
        { packagingFee: rest.packaging_fee, deliveryFee: rest.delivery_fee },
      );

      if (pricing.grand_total > maxBudget) return;

      const etaMins = Math.max(...picked.map((p) => p.eta));
      const items: BuiltMealBundleItem[] = picked.map((p) => ({
        dish_id: p.dish.id,
        name: p.dish.name,
        role: p.role,
        veg_type: p.dish.veg_type,
        jain_friendly: p.dish.jain_friendly,
        spice_level: p.dish.spice_level,
        price: p.dish.price,
        prep_minutes: p.dish.prep_minutes,
        rating: p.dish.rating,
      }));
      const score = scoreBundle(items, rest.rating, etaMins, pricing.grand_total, maxBudget);

      if (!bestForRest || score > bestForRest.score) {
        bestForRest = {
          score,
          bundle: {
            restaurant_id: rest.id,
            restaurant_name: rest.name,
            city: rest.city,
            cuisine: rest.cuisine,
            rating: rest.rating,
            eta_mins: etaMins,
            roles: [...new Set(items.map((i) => i.role))],
            items,
            pricing,
            budget_remaining: maxBudget - pricing.grand_total,
          },
        };
      }
    };

    // Search 2-item combos
    if (minItems <= 2) {
      for (let i = 0; i < candidates.length; i++) {
        for (let j = i + 1; j < candidates.length; j++) {
          evaluateCombo([candidates[i]!, candidates[j]!]);
        }
      }
    }

    // Search 3-item combos
    if (maxItems >= 3 && candidates.length >= 3) {
      for (let i = 0; i < candidates.length; i++) {
        for (let j = i + 1; j < candidates.length; j++) {
          for (let k = j + 1; k < candidates.length; k++) {
            evaluateCombo([candidates[i]!, candidates[j]!, candidates[k]!]);
          }
        }
      }
    }

    if (bestForRest) {
      bestBundles.push(bestForRest);
    }
  }

  return bestBundles
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.bundle);
}
