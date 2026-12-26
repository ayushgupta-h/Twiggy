import { classifyDishRole, type MealRole } from "./combos";

export type SearchSortMode = "relevance" | "cheapest" | "rating" | "eta";

const DESSERT_QUERY_RE =
  /\b(?:sweet|sweets|dessert|desserts|meetha|mithai|gulab|jamun|custard|chikki|rasmalai|kulfi|brownie|halwa|kheer|ice\s*cream|falooda|jalebi|laddu|barfi)\b/i;

/**
 * Normalizes a dish name by stripping parenthetical size/variant suffixes
 * such as (Regular), (Large), (Special), (Combo), (Half), (Full), etc.
 */
export function normalizeDishBaseName(name: string): string {
  return name
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function isDessertQuery(query?: string, cuisine?: string): boolean {
  if ((cuisine ?? "").trim().toLowerCase() === "desserts") return true;
  if (!query || !query.trim()) return false;
  return DESSERT_QUERY_RE.test(query);
}

export interface RankableDishInput {
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  price: number;
  prep_minutes: number;
  rating: number;
  eta_mins: number;
}

export interface RankedRestaurantDish extends RankableDishInput {
  role: MealRole;
  score: number;
}

export function scoreDishForDiscovery(
  dish: RankableDishInput,
  restaurant: { rating: number; cuisine: string },
  options: {
    query?: string;
    maxPrice?: number;
    sortBy?: SearchSortMode;
    dessertRequested?: boolean;
  },
): { role: MealRole; score: number } {
  const role = classifyDishRole(dish.name, restaurant.cuisine);
  const sortBy = options.sortBy ?? "relevance";

  if (sortBy === "cheapest") {
    return {
      role,
      score: -dish.price * 2 + dish.rating * 5 - dish.eta_mins * 0.1,
    };
  }

  let roleBonus = 0;
  if (options.dessertRequested) {
    roleBonus = role === "dessert" ? 45 : role === "main" ? 12 : 10;
  } else {
    roleBonus = role === "main" ? 45 : role === "side" ? 16 : 0;
  }

  const qLower = options.query?.trim().toLowerCase() ?? "";
  const queryBonus =
    qLower && dish.name.toLowerCase().includes(qLower) ? 25 : 0;

  let budgetFitBonus = 0;
  if (options.maxPrice !== undefined && options.maxPrice >= 200) {
    const ratio = dish.price / options.maxPrice;
    if (ratio >= 0.4 && ratio <= 0.92) {
      budgetFitBonus = 12;
    } else if (ratio >= 0.28 && ratio < 0.4) {
      budgetFitBonus = 6;
    } else if (ratio > 0.92 && ratio <= 1) {
      budgetFitBonus = 8;
    }
  }

  const qualityScore =
    dish.rating * 10 +
    restaurant.rating * 6 +
    Math.max(0, 60 - dish.eta_mins) * 0.35;

  return {
    role,
    score: roleBonus + queryBonus + budgetFitBonus + qualityScore,
  };
}

/**
 * Deduplicates dishes inside a single restaurant by normalized base name
 * (stripping variants like Regular/Large/Special/Combo) and ranks them by
 * meal-worthiness & quality (or price ASC when sortBy === "cheapest").
 */
export function deduplicateAndRankRestaurantDishes(
  dishes: readonly RankableDishInput[],
  restaurant: { rating: number; cuisine: string },
  options: {
    query?: string;
    maxPrice?: number;
    sortBy?: SearchSortMode;
    dessertRequested?: boolean;
    limit?: number;
  },
): RankedRestaurantDish[] {
  const sortBy = options.sortBy ?? "relevance";
  const bestByBase = new Map<string, RankedRestaurantDish>();

  for (const dish of dishes) {
    const { role, score } = scoreDishForDiscovery(dish, restaurant, options);
    const candidate: RankedRestaurantDish = { ...dish, role, score };
    const baseKey = normalizeDishBaseName(dish.name) || dish.name.toLowerCase();
    const existing = bestByBase.get(baseKey);

    if (!existing) {
      bestByBase.set(baseKey, candidate);
      continue;
    }

    const replace =
      sortBy === "cheapest"
        ? candidate.price < existing.price ||
          (candidate.price === existing.price && candidate.score > existing.score)
        : candidate.score > existing.score ||
          (candidate.score === existing.score && candidate.price < existing.price);

    if (replace) {
      bestByBase.set(baseKey, candidate);
    }
  }

  const ranked = Array.from(bestByBase.values());
  ranked.sort((a, b) => {
    if (sortBy === "cheapest") {
      if (a.price !== b.price) return a.price - b.price;
      return b.rating - a.rating;
    }
    if (sortBy === "eta") {
      if (a.eta_mins !== b.eta_mins) return a.eta_mins - b.eta_mins;
      return b.score - a.score;
    }
    if (b.score !== a.score) return b.score - a.score;
    return a.eta_mins - b.eta_mins;
  });

  return ranked.slice(0, options.limit ?? 5);
}

export interface DiverseDishCandidate extends RankableDishInput {
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  restaurant_rating: number;
  role?: MealRole;
}

export interface RestaurantForDiversity {
  restaurant_id: string;
  name: string;
  cuisine: string;
  rating: number;
  is_open: boolean;
  top_safe_dishes: readonly RankableDishInput[];
}

/**
 * Selects up to `maxCount` distinct, meal-worthy dishes spanning multiple open
 * restaurants (at most 1 dish per restaurant in Pass 1, then up to 2 in Pass 2
 * if needed; globally deduplicated by normalized base dish name).
 */
export function buildDiverseRecommendedDishes(
  restaurants: readonly RestaurantForDiversity[],
  options: {
    maxCount?: number;
    singleRestaurantFocused?: boolean;
    sortBy?: SearchSortMode;
    dessertRequested?: boolean;
  } = {},
): Array<RankableDishInput & {
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  role: MealRole;
}> {
  const maxCount = options.maxCount ?? 5;
  const sortBy = options.sortBy ?? "relevance";
  const openRests = restaurants.filter(
    (r) => r.is_open && r.top_safe_dishes.length > 0,
  );
  if (openRests.length === 0) return [];

  if (options.singleRestaurantFocused) {
    const rest = openRests[0]!;
    const ranked = deduplicateAndRankRestaurantDishes(rest.top_safe_dishes, rest, {
      sortBy,
      dessertRequested: options.dessertRequested,
      limit: maxCount,
    });
    return ranked.map(({ score: _s, ...d }) => ({
      ...d,
      restaurant_id: rest.restaurant_id,
      restaurant_name: rest.name,
      cuisine: rest.cuisine,
    }));
  }

  const picked: Array<
    RankableDishInput & {
      restaurant_id: string;
      restaurant_name: string;
      cuisine: string;
      role: MealRole;
      score: number;
    }
  > = [];
  const usedBaseNames = new Set<string>();
  const usedDishIds = new Set<string>();
  const countByRest = new Map<string, number>();

  const tryPickFromRestaurant = (
    rest: RestaurantForDiversity,
    capPerRest: number,
    preferMainOnly: boolean,
  ): boolean => {
    const currentCount = countByRest.get(rest.restaurant_id) ?? 0;
    if (currentCount >= capPerRest) return false;

    const ranked = deduplicateAndRankRestaurantDishes(rest.top_safe_dishes, rest, {
      sortBy,
      dessertRequested: options.dessertRequested,
      limit: rest.top_safe_dishes.length,
    });

    for (const d of ranked) {
      if (preferMainOnly && !options.dessertRequested && d.role !== "main") {
        continue;
      }
      const baseKey = normalizeDishBaseName(d.name) || d.name.toLowerCase();
      if (usedDishIds.has(d.dish_id) || usedBaseNames.has(baseKey)) {
        continue;
      }
      usedDishIds.add(d.dish_id);
      usedBaseNames.add(baseKey);
      countByRest.set(rest.restaurant_id, currentCount + 1);
      picked.push({
        dish_id: d.dish_id,
        name: d.name,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        spice_level: d.spice_level,
        price: d.price,
        prep_minutes: d.prep_minutes,
        rating: d.rating,
        eta_mins: d.eta_mins,
        role: d.role,
        score: d.score,
        restaurant_id: rest.restaurant_id,
        restaurant_name: rest.name,
        cuisine: rest.cuisine,
      });
      return true;
    }
    return false;
  };

  // Pass 1a: strictly 1 main dish per open restaurant (unless dessert query or cheapest)
  if (!options.dessertRequested && sortBy !== "cheapest") {
    for (const rest of openRests) {
      if (picked.length >= maxCount) break;
      tryPickFromRestaurant(rest, 1, true);
    }
  }

  // Pass 1b: strictly 1 dish of any role per open restaurant
  for (const rest of openRests) {
    if (picked.length >= maxCount) break;
    tryPickFromRestaurant(rest, 1, false);
  }

  // Pass 2: if still short of maxCount, allow up to 2 distinct base dishes per restaurant
  if (picked.length < maxCount) {
    for (const rest of openRests) {
      if (picked.length >= maxCount) break;
      tryPickFromRestaurant(rest, 2, false);
    }
  }

  if (sortBy === "cheapest") {
    picked.sort((a, b) => a.price - b.price || b.rating - a.rating);
  } else if (sortBy === "eta") {
    picked.sort((a, b) => a.eta_mins - b.eta_mins || b.score - a.score);
  }

  return picked.slice(0, maxCount).map(({ score: _s, ...rest }) => rest);
}
