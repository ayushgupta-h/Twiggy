import { extractDishBaseName } from "./combos";
import { checkDishSafety, type CanonicalAllergen, type UserDiet } from "./guardrails";

interface SwapUserProfile {
  diet: UserDiet;
  allergens: readonly CanonicalAllergen[];
}

export type SwapGoal = "less_spicy" | "spicier" | "cheaper" | "faster" | "similar_safe";

export interface SwapReferenceDish {
  id: string;
  restaurant_id: string;
  cuisine: string;
  name: string;
  spice_level: number;
  price: number;
  prep_minutes: number;
}

export interface SwapCandidateInput {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  is_open: boolean;
  is_available?: boolean;
  name: string;
  description?: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface SwapCandidate {
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  same_restaurant: boolean;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  price: number;
  prep_minutes: number;
  rating: number;
  spice_delta: number;
  price_delta: number;
  prep_delta: number;
}

export interface FindDishSwapOptions {
  goal: SwapGoal;
  max_spice?: number;
  max_price?: number;
  same_restaurant_only?: boolean;
  limit?: number;
}

function meetsGoal(
  current: SwapReferenceDish,
  candidate: SwapCandidateInput,
  goal: SwapGoal,
): boolean {
  switch (goal) {
    case "less_spicy":
      return candidate.spice_level < current.spice_level;
    case "spicier":
      return candidate.spice_level > current.spice_level;
    case "cheaper":
      return candidate.price < current.price;
    case "faster":
      return candidate.prep_minutes < current.prep_minutes;
    case "similar_safe":
      return true;
  }
}

export function findDishSwapCandidates(
  currentDish: SwapReferenceDish,
  candidates: SwapCandidateInput[],
  profile: SwapUserProfile,
  options: FindDishSwapOptions,
): SwapCandidate[] {
  const limit = Math.max(1, Math.min(10, options.limit ?? 5));
  const currentBase = extractDishBaseName(currentDish.name).toLowerCase();
  const currentCuisine = currentDish.cuisine.toLowerCase();

  const filtered = candidates.filter((c) => {
    if (c.id === currentDish.id) return false;
    if (!c.is_open || c.is_available === false) return false;
    if (options.same_restaurant_only && c.restaurant_id !== currentDish.restaurant_id) {
      return false;
    }
    if (
      !checkDishSafety(
        {
          name: c.name,
          vegType: c.veg_type,
          jainFriendly: c.jain_friendly,
          allergens: c.allergens,
          description: c.description,
        },
        profile,
      ).ok
    ) {
      return false;
    }
    if (!meetsGoal(currentDish, c, options.goal)) return false;
    if (options.max_spice !== undefined && c.spice_level > options.max_spice) return false;
    if (options.max_price !== undefined && c.price > options.max_price) return false;
    return true;
  });

  const scored = filtered.map((c) => {
    const sameRestaurant = c.restaurant_id === currentDish.restaurant_id;
    const sameCuisine = c.cuisine.toLowerCase() === currentCuisine;
    const distinctBase = extractDishBaseName(c.name).toLowerCase() !== currentBase;

    const spiceDelta = c.spice_level - currentDish.spice_level;
    const priceDelta = c.price - currentDish.price;
    const prepDelta = c.prep_minutes - currentDish.prep_minutes;

    let goalBonus = 0;
    if (options.goal === "less_spicy") goalBonus = -spiceDelta * 6;
    if (options.goal === "spicier") goalBonus = spiceDelta * 6;
    if (options.goal === "cheaper") goalBonus = -priceDelta * 0.08;
    if (options.goal === "faster") goalBonus = -prepDelta * 1.5;

    const score =
      (sameRestaurant ? 100 : 0) +
      (sameCuisine ? 40 : 0) +
      (distinctBase ? 15 : 0) +
      c.rating * 6 +
      goalBonus;

    return {
      score,
      item: {
        dish_id: c.id,
        restaurant_id: c.restaurant_id,
        restaurant_name: c.restaurant_name,
        cuisine: c.cuisine,
        same_restaurant: sameRestaurant,
        name: c.name,
        veg_type: c.veg_type,
        jain_friendly: c.jain_friendly,
        spice_level: c.spice_level,
        price: c.price,
        prep_minutes: c.prep_minutes,
        rating: c.rating,
        spice_delta: spiceDelta,
        price_delta: priceDelta,
        prep_delta: prepDelta,
      } satisfies SwapCandidate,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate by restaurant + base dish name so results offer real variety
  const seen = new Set<string>();
  const results: SwapCandidate[] = [];
  for (const entry of scored) {
    const key = `${entry.item.restaurant_id}:${extractDishBaseName(entry.item.name).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(entry.item);
    if (results.length >= limit) break;
  }

  return results;
}
