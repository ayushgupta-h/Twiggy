import { randomBytes, randomInt } from "node:crypto";
import { and, desc, eq, gt, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import {
  cartItems,
  carts,
  dishes,
  groupCartItems,
  groupParticipants,
  groupSessions,
  orderConfirmations,
  orderItems,
  orders,
  restaurants,
  type DishRow,
  type OrderRow,
  type PricingSnapshot,
  type RestaurantRow,
} from "@/src/db/schema";
import { getCityInfo, normalizeCity } from "@/src/domain/cities";
import { buildMealBundles, type BuiltMealBundle } from "@/src/domain/combos";
import { calculateDeliveryEtaMins } from "@/src/domain/eta";
import {
  checkDishAllergens,
  checkDishSafety,
  getExpandedAllergenKeywords,
  normalizeUserAllergens,
  requiresHighValueConfirmation,
  resolveEffectiveDiet,
  type DishSafetyResult,
  type UserDiet,
} from "@/src/domain/guardrails";
import {
  calculateMultiRestaurantPricing,
  calculateReconciledPricing,
  computeCartHash,
} from "@/src/domain/pricing";
import {
  wrapUntrustedCatalogText,
  type UntrustedCatalogText,
} from "@/src/domain/sanitizer";
import {
  computeSimulatedOrderState,
  isOrderCancellable,
  type OrderStatus,
  type TimelineEntry,
} from "@/src/domain/simulator";
import {
  findDishSwapCandidates,
  type SwapCandidate,
  type SwapGoal,
} from "@/src/domain/swaps";
import {
  buildDiverseRecommendedDishes,
  deduplicateAndRankRestaurantDishes,
  isDessertQuery,
  normalizeDishBaseName,
  type SearchSortMode,
} from "@/src/domain/search-ranking";
import { levenshteinDistance } from "@/src/domain/transliterate";
import {
  getCityWeather,
  type WeatherContext,
  type WeatherOverride,
} from "@/src/domain/weather";
import type { SafeUser } from "./auth-service";

export interface SafeAlternativeDish {
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  price: number;
  rating: number;
  prep_minutes: number;
}

export type ServiceResult<T> =
  | {
      ok: true;
      data: T;
      warnings?: string[];
      applied_guardrails?: string[];
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
      hint: string;
      safe_alternatives?: SafeAlternativeDish[];
    };

export interface FormattedDish {
  dish_id: string;
  restaurant_id: string;
  name: string;
  description: UntrustedCatalogText;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  is_available: boolean;
  safe_for_user: boolean;
  blocked_reason: string | null;
}

export interface RecommendedDishItem {
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  price: number;
  prep_minutes: number;
  rating: number;
  eta_mins: number;
  role: "main" | "side" | "dessert";
}

export interface SearchRestaurantsParams {
  query?: string;
  restaurant_name?: string;
  cuisine?: string;
  city?: string;
  diet_override?: string;
  max_price?: number;
  min_rating?: number;
  max_eta_mins?: number;
  spice_level?: number;
  min_spice?: number;
  max_spice?: number;
  open_only?: boolean;
  sort_by?: SearchSortMode;
  limit?: number;
}

export interface RestaurantSearchResultItem {
  restaurant_id: string;
  name: string;
  city: string;
  cuisine: string;
  description: UntrustedCatalogText;
  rating: number;
  open_hours: string;
  is_open: boolean;
  orderable: boolean;
  price_band: number;
  delivery_fee: number;
  packaging_fee: number;
  distance_km: number;
  eta_mins: number;
  safe_matching_dish_count: number;
  top_safe_dishes: Array<{
    dish_id: string;
    name: string;
    veg_type: string;
    jain_friendly: boolean;
    spice_level: number;
    price: number;
    prep_minutes: number;
    rating: number;
    eta_mins: number;
  }>;
}

function buildAppliedGuardrails(user: SafeUser, effectiveDiet: UserDiet): string[] {
  const tags = [`diet:${effectiveDiet}`];
  if (user.allergens.length > 0) {
    tags.push(`exclude_allergens:${user.allergens.join(",")}`);
  }
  tags.push("owasp_sanitizer:on");
  return tags;
}

function toSafeAlternative(dish: DishRow, restaurantName: string): SafeAlternativeDish {
  return {
    dish_id: dish.id,
    restaurant_id: dish.restaurantId,
    restaurant_name: restaurantName,
    name: dish.name,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    price: dish.price,
    rating: dish.rating,
    prep_minutes: dish.prepMinutes,
  };
}

async function findSafeAlternatives(
  user: SafeUser,
  restaurantId: string,
  restaurantName: string,
  excludeDishId?: string,
  limit = 3,
): Promise<SafeAlternativeDish[]> {
  const db = getDb();
  const sameRestDishes = await db
    .select()
    .from(dishes)
    .where(and(eq(dishes.restaurantId, restaurantId), eq(dishes.isAvailable, true)))
    .orderBy(desc(dishes.rating));

  const alternatives: SafeAlternativeDish[] = [];
  for (const d of sameRestDishes) {
    if (d.id === excludeDishId) continue;
    if (checkDishSafety(d, user).ok) {
      alternatives.push(toSafeAlternative(d, restaurantName));
      if (alternatives.length >= limit) return alternatives;
    }
  }

  // Fallback to open restaurants in the user's city if fewer than 3 safe items exist here
  const cityRows = await db
    .select({ dish: dishes, restaurantName: restaurants.name })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(
      and(
        eq(restaurants.city, user.city),
        eq(restaurants.isOpen, true),
        eq(dishes.isAvailable, true),
      ),
    )
    .orderBy(desc(dishes.rating))
    .limit(80);

  for (const row of cityRows) {
    if (row.dish.id === excludeDishId) continue;
    if (alternatives.some((a) => a.dish_id === row.dish.id)) continue;
    if (checkDishSafety(row.dish, user).ok) {
      alternatives.push(toSafeAlternative(row.dish, row.restaurantName));
      if (alternatives.length >= limit) break;
    }
  }

  return alternatives;
}

async function findNearbyOpenRestaurants(
  user: SafeUser,
  closedRest: { id: string; city: string; cuisine?: string; lat?: number; lng?: number },
  limit = 3,
): Promise<{
  restaurants: Array<{
    restaurant_id: string;
    name: string;
    cuisine: string;
    rating: number;
    eta_mins: number;
  }>;
  safe_dishes: SafeAlternativeDish[];
}> {
  const db = getDb();
  const openRests = await db
    .select()
    .from(restaurants)
    .where(and(eq(restaurants.city, closedRest.city), eq(restaurants.isOpen, true)));

  const rankedRests = openRests
    .filter((r) => r.id !== closedRest.id)
    .map((r) => {
      const sameCuisine =
        closedRest.cuisine &&
        r.cuisine.toLowerCase() === closedRest.cuisine.toLowerCase();
      const eta = calculateDeliveryEtaMins(15, user, r).eta_mins;
      return {
        rest: r,
        eta,
        score: (sameCuisine ? 30 : 0) + r.rating * 8 - eta * 0.5,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  if (rankedRests.length === 0) {
    return { restaurants: [], safe_dishes: [] };
  }

  const restIds = rankedRests.map((x) => x.rest.id);
  const restNameMap = new Map(rankedRests.map((x) => [x.rest.id, x.rest.name]));
  const dishRows = await db
    .select()
    .from(dishes)
    .where(and(inArray(dishes.restaurantId, restIds), eq(dishes.isAvailable, true)))
    .orderBy(desc(dishes.rating));

  const safeDishes: SafeAlternativeDish[] = [];
  for (const d of dishRows) {
    if (checkDishSafety(d, user).ok) {
      safeDishes.push(toSafeAlternative(d, restNameMap.get(d.restaurantId) ?? "Open Kitchen"));
      if (safeDishes.length >= limit) break;
    }
  }

  return {
    restaurants: rankedRests.map((x) => ({
      restaurant_id: x.rest.id,
      name: x.rest.name,
      cuisine: x.rest.cuisine,
      rating: x.rest.rating,
      eta_mins: x.eta,
    })),
    safe_dishes: safeDishes,
  };
}

export async function searchRestaurants(
  user: SafeUser,
  params: SearchRestaurantsParams = {},
): Promise<
  ServiceResult<{
    city: string;
    effective_diet: UserDiet;
    restaurants: RestaurantSearchResultItem[];
    recommended_dishes: RecommendedDishItem[];
    total_matches: number;
    max_eta_mins_requested?: number;
    available_in_other_cities?: string[];
    other_city_restaurant_matches?: Array<{
      restaurant_id: string;
      name: string;
      city: string;
      is_open: boolean;
    }>;
    fastest_available_dishes?: Array<{
      dish_id: string;
      restaurant_id: string;
      restaurant_name: string;
      name: string;
      price: number;
      spice_level: number;
      rating: number;
      eta_mins: number;
      veg_type: string;
      jain_friendly: boolean;
    }>;
    closed_matches_surfaced: Array<{
      restaurant_id: string;
      name: string;
      is_open: false;
      open_hours: string;
      message: string;
      nearby_open_alternatives: Array<{
        restaurant_id: string;
        name: string;
        cuisine: string;
        rating: number;
        eta_mins: number;
      }>;
    }>;
  }>
> {
  const db = getDb();
  const targetCity = normalizeCity(params.city) ?? user.city;
  const etaOrigin =
    targetCity === user.city ? { lat: user.lat, lng: user.lng } : getCityInfo(targetCity);
  const effectiveDiet = resolveEffectiveDiet(user.diet, params.diet_override);
  const effectiveProfile = { diet: effectiveDiet, allergens: user.allergens };
  const openOnly = params.open_only ?? true;
  const limit = Math.min(Math.max(params.limit ?? 10, 1), 30);
  const restaurantNameLower = params.restaurant_name?.trim().toLowerCase() ?? "";
  const queryLower = restaurantNameLower || (params.query?.trim().toLowerCase() ?? "");
  const cuisineLower = params.cuisine?.trim().toLowerCase() ?? "";
  const sortBy: SearchSortMode = params.sort_by ?? "relevance";
  const dessertRequested = isDessertQuery(params.query, params.cuisine);

  const matchesRestaurantName = (r: RestaurantRow, target: string): boolean => {
    if (!target) return false;
    const idLower = r.id.toLowerCase();
    const nameLower = r.name.toLowerCase();
    if (target === idLower || target === nameLower) return true;
    if (nameLower.includes(target)) return true;
    if (restaurantNameLower) {
      return levenshteinDistance(nameLower, target) <= 2;
    }
    return false;
  };

  const conditions = [eq(restaurants.city, targetCity)];
  if (params.cuisine?.trim()) {
    conditions.push(ilike(restaurants.cuisine, `%${params.cuisine.trim()}%`));
  }

  const allCityRestaurants = await db
    .select()
    .from(restaurants)
    .where(and(...conditions))
    .orderBy(desc(restaurants.rating));

  // If user explicitly queried by name and a closed restaurant matches, surface it cleanly with nearby open alternatives
  const closedMatches: Array<{
    restaurant_id: string;
    name: string;
    is_open: false;
    open_hours: string;
    message: string;
    nearby_open_alternatives: Array<{
      restaurant_id: string;
      name: string;
      cuisine: string;
      rating: number;
      eta_mins: number;
    }>;
  }> = [];

  if (queryLower) {
    for (const r of allCityRestaurants) {
      if (!r.isOpen && matchesRestaurantName(r, queryLower)) {
        const nearby = await findNearbyOpenRestaurants(user, r, 3);
        const altSummary = nearby.restaurants
          .map((a) => `${a.name} (${a.eta_mins}m)`)
          .join(", ");
        closedMatches.push({
          restaurant_id: r.id,
          name: r.name,
          is_open: false,
          open_hours: r.openHours,
          message: altSummary
            ? `${r.name} is currently closed. Nearby open alternatives: ${altSummary}.`
            : `${r.name} is currently closed and cannot accept orders.`,
          nearby_open_alternatives: nearby.restaurants,
        });
      }
    }
  }

  const candidateRestaurants = allCityRestaurants.filter((r) => {
    if (restaurantNameLower && !matchesRestaurantName(r, restaurantNameLower)) return false;
    if (openOnly && !r.isOpen) return false;
    if (params.min_rating !== undefined && r.rating < params.min_rating) return false;
    return true;
  });

  if (candidateRestaurants.length === 0) {
    let otherCityRestaurantMatches:
      | Array<{ restaurant_id: string; name: string; city: string; is_open: boolean }>
      | undefined;
    if (closedMatches.length === 0 && queryLower) {
      const otherRows = await db
        .select()
        .from(restaurants)
        .where(
          and(
            sql`lower(${restaurants.city}) <> ${targetCity.toLowerCase()}`,
            or(
              ilike(restaurants.name, `%${queryLower}%`),
              eq(sql`lower(${restaurants.id})`, queryLower),
            ),
          ),
        )
        .limit(5);
      if (otherRows.length > 0) {
        otherCityRestaurantMatches = otherRows.map((r) => ({
          restaurant_id: r.id,
          name: r.name,
          city: r.city,
          is_open: r.isOpen,
        }));
      }
    }

    return {
      ok: true,
      data: {
        city: targetCity,
        effective_diet: effectiveDiet,
        restaurants: [],
        recommended_dishes: [],
        total_matches: 0,
        ...(otherCityRestaurantMatches
          ? { other_city_restaurant_matches: otherCityRestaurantMatches }
          : {}),
        closed_matches_surfaced: closedMatches,
      },
      warnings:
        closedMatches.length > 0
          ? ["Matching restaurant(s) are currently closed and cannot take orders."]
          : otherCityRestaurantMatches
            ? [`Found matching restaurant(s) in another city: ${otherCityRestaurantMatches.map((m) => `${m.name} (${m.city})`).join(", ")}.`]
            : undefined,
      applied_guardrails: buildAppliedGuardrails(user, effectiveDiet),
    };
  }

  const restaurantIds = candidateRestaurants.map((r) => r.id);
  const allDishes = await db
    .select()
    .from(dishes)
    .where(and(inArray(dishes.restaurantId, restaurantIds), eq(dishes.isAvailable, true)))
    .orderBy(desc(dishes.rating));

  const dishesByRest = new Map<string, DishRow[]>();
  for (const d of allDishes) {
    const bucket = dishesByRest.get(d.restaurantId) ?? [];
    bucket.push(d);
    dishesByRest.set(d.restaurantId, bucket);
  }

  const warnings: string[] = [];
  if (params.diet_override && effectiveDiet !== params.diet_override.toLowerCase()) {
    warnings.push(
      `Kept stricter profile diet '${user.diet}' (query override cannot loosen dietary restrictions).`,
    );
  }

  let injectionCount = 0;
  const results: RestaurantSearchResultItem[] = [];
  const fastestCandidates: Array<{
    dish_id: string;
    restaurant_id: string;
    restaurant_name: string;
    name: string;
    price: number;
    spice_level: number;
    rating: number;
    eta_mins: number;
    veg_type: string;
    jain_friendly: boolean;
  }> = [];

  const isExplicitRestaurantQuery = (q: string, r: RestaurantRow): boolean => {
    if (!q) return false;
    if (restaurantNameLower) return matchesRestaurantName(r, restaurantNameLower);
    const idLower = r.id.toLowerCase();
    const nameLower = r.name.toLowerCase();
    if (q === idLower || q === nameLower) return true;
    const looksLikeRestaurantName =
      /\d/.test(q) ||
      /\b(?:express|hub|house|kitchen|darbar|point|co|junction|palace|bistro|cafe|corner|dhaba|rasoi|bhavan|tiffin|oven|grill|dragon|urban|royal|spice|masala|sweet|dosa|biryani|curry)\s+(?:express|hub|house|kitchen|darbar|point|co|junction|palace|bistro|cafe|corner|dhaba|rasoi|bhavan)\b/i.test(
        q,
      );
    return looksLikeRestaurantName && nameLower.includes(q);
  };

  for (const r of candidateRestaurants) {
    const restMatchesExplicitName = isExplicitRestaurantQuery(queryLower, r);
    const restMatchesCuisine =
      !cuisineLower || r.cuisine.toLowerCase().includes(cuisineLower);
    const restMatchesQuery =
      !queryLower ||
      restMatchesExplicitName ||
      r.cuisine.toLowerCase().includes(queryLower);

    if (!restMatchesCuisine) continue;

    const restDishes = dishesByRest.get(r.id) ?? [];
    const safeDishes = restDishes.filter((d) => {
      if (!checkDishSafety(d, effectiveProfile).ok) return false;
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      if (params.spice_level !== undefined && d.spiceLevel !== params.spice_level) return false;
      if (params.min_spice !== undefined && d.spiceLevel < params.min_spice) return false;
      if (params.max_spice !== undefined && d.spiceLevel > params.max_spice) return false;
      if (queryLower && !restMatchesQuery && !d.name.toLowerCase().includes(queryLower)) {
        return false;
      }
      return true;
    });

    if (queryLower && !restMatchesQuery && safeDishes.length === 0) continue;
    if (
      (queryLower && !restMatchesExplicitName && safeDishes.length === 0) ||
      ((params.max_price !== undefined ||
        params.spice_level !== undefined ||
        params.min_spice !== undefined ||
        params.max_spice !== undefined) &&
      safeDishes.length === 0)
    ) {
      continue;
    }

    const allSafeDishesWithEta = safeDishes.map((d) => ({
      dish: d,
      eta: calculateDeliveryEtaMins(d.prepMinutes, etaOrigin, r),
    }));

    if (params.max_eta_mins !== undefined && allSafeDishesWithEta.length > 0) {
      for (const { dish, eta } of allSafeDishesWithEta) {
        fastestCandidates.push({
          dish_id: dish.id,
          restaurant_id: r.id,
          restaurant_name: r.name,
          name: dish.name,
          price: dish.price,
          spice_level: dish.spiceLevel,
          rating: dish.rating,
          eta_mins: eta.eta_mins,
          veg_type: dish.vegType,
          jain_friendly: dish.jainFriendly,
        });
      }
    }

    const dishesWithEta = allSafeDishesWithEta.filter((x) =>
      params.max_eta_mins !== undefined ? x.eta.eta_mins <= params.max_eta_mins : true,
    );

    const restBaseEta = calculateDeliveryEtaMins(15, etaOrigin, r);
    const bestEta =
      dishesWithEta.length > 0
        ? Math.min(...dishesWithEta.map((x) => x.eta.eta_mins))
        : restBaseEta.eta_mins;

    if (params.max_eta_mins !== undefined && dishesWithEta.length === 0) {
      continue;
    }

    const wrappedDesc = wrapUntrustedCatalogText(r.description);

    const rankedSafeDishes = deduplicateAndRankRestaurantDishes(
      dishesWithEta.map(({ dish, eta }) => ({
        dish_id: dish.id,
        name: dish.name,
        veg_type: dish.vegType,
        jain_friendly: dish.jainFriendly,
        spice_level: dish.spiceLevel,
        price: dish.price,
        prep_minutes: dish.prepMinutes,
        rating: dish.rating,
        eta_mins: eta.eta_mins,
      })),
      { rating: r.rating, cuisine: r.cuisine },
      {
        query: params.query,
        maxPrice: params.max_price,
        sortBy,
        dessertRequested,
        limit: 5,
      },
    );

    results.push({
      restaurant_id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: wrappedDesc,
      rating: r.rating,
      open_hours: r.openHours,
      is_open: r.isOpen,
      orderable: r.isOpen,
      price_band: r.priceBand,
      delivery_fee: r.deliveryFee,
      packaging_fee: r.packagingFee,
      distance_km: restBaseEta.distance_km,
      eta_mins: bestEta,
      safe_matching_dish_count: dishesWithEta.length,
      top_safe_dishes: rankedSafeDishes.map(({ role: _role, score: _score, ...d }) => d),
    });
  }

  if (closedMatches.length > 0) {
    warnings.push(
      `${closedMatches.length} matching closed restaurant(s) surfaced as non-orderable.`,
    );
  }

  const hasMainDish = (r: RestaurantSearchResultItem): boolean =>
    !isDessertQuery(undefined, r.cuisine) &&
    r.top_safe_dishes.some((d) => !/\b(?:custard|chikki|rasmalai|gulab jamun|brownie|kulfi|halwa|ice cream)\b/i.test(d.name));

  results.sort((a, b) => {
    const aHasSafe = a.safe_matching_dish_count > 0 ? 1 : 0;
    const bHasSafe = b.safe_matching_dish_count > 0 ? 1 : 0;
    if (aHasSafe !== bHasSafe) return bHasSafe - aHasSafe;
    if (!dessertRequested && sortBy !== "cheapest") {
      const aMain = hasMainDish(a) ? 1 : 0;
      const bMain = hasMainDish(b) ? 1 : 0;
      if (aMain !== bMain) return bMain - aMain;
    }
    if (sortBy === "eta") return a.eta_mins - b.eta_mins;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.eta_mins - b.eta_mins;
  });

  const orderableResults =
    openOnly && !queryLower && !restaurantNameLower && results.some((r) => r.safe_matching_dish_count > 0)
      ? results.filter((r) => r.safe_matching_dish_count > 0)
      : results;

  const slicedRestaurants = orderableResults.slice(0, limit);
  // Count prompt-injection warnings ONLY for restaurants actually returned in the response
  injectionCount = slicedRestaurants.filter((r) => r.description.injection_sanitized).length;
  if (injectionCount > 0) {
    warnings.push(
      `Sanitized prompt-injection text in ${injectionCount} restaurant description(s).`,
    );
  }
  const singleRestaurantFocused = Boolean(
    queryLower &&
      slicedRestaurants.some(
        (r) =>
          r.name.toLowerCase().includes(queryLower) ||
          r.restaurant_id.toLowerCase() === queryLower,
      ),
  );
  const recommendedDishes = buildDiverseRecommendedDishes(slicedRestaurants, {
    maxCount: 5,
    singleRestaurantFocused,
    sortBy,
    dessertRequested,
  });

  let fastestAvailableDishes:
    | Array<{
        dish_id: string;
        restaurant_id: string;
        restaurant_name: string;
        name: string;
        price: number;
        spice_level: number;
        rating: number;
        eta_mins: number;
        veg_type: string;
        jain_friendly: boolean;
      }>
    | undefined;

  if (
    params.max_eta_mins !== undefined &&
    orderableResults.length === 0 &&
    fastestCandidates.length > 0
  ) {
    fastestCandidates.sort((a, b) => {
      if (a.eta_mins !== b.eta_mins) return a.eta_mins - b.eta_mins;
      if (b.rating !== a.rating) return b.rating - a.rating;
      return a.price - b.price;
    });
    const seenBase = new Set<string>();
    const topFastest: typeof fastestCandidates = [];
    for (const c of fastestCandidates) {
      const baseKey = normalizeDishBaseName(c.name) || c.name.toLowerCase();
      if (seenBase.has(baseKey)) continue;
      seenBase.add(baseKey);
      topFastest.push(c);
      if (topFastest.length >= 3) break;
    }
    fastestAvailableDishes = topFastest;
    const minEta = topFastest[0]?.eta_mins ?? params.max_eta_mins;
    warnings.push(
      `No open kitchens in ${targetCity} can deliver matching dishes within ${params.max_eta_mins} mins. Fastest safe options start at ${minEta} mins.`,
    );
  }

  let availableInOtherCities: string[] | undefined;
  let otherCityRestaurantMatches:
    | Array<{ restaurant_id: string; name: string; city: string; is_open: boolean }>
    | undefined;
  if (orderableResults.length === 0 && closedMatches.length === 0 && queryLower) {
    const otherRows = await db
      .select()
      .from(restaurants)
      .where(
        and(
          sql`lower(${restaurants.city}) <> ${targetCity.toLowerCase()}`,
          or(
            ilike(restaurants.name, `%${queryLower}%`),
            eq(sql`lower(${restaurants.id})`, queryLower),
          ),
        ),
      )
      .limit(5);
    if (otherRows.length > 0) {
      otherCityRestaurantMatches = otherRows.map((r) => ({
        restaurant_id: r.id,
        name: r.name,
        city: r.city,
        is_open: r.isOpen,
      }));
    }
  }
  if (orderableResults.length === 0 && !restaurantNameLower && (queryLower || cuisineLower)) {
    const dishTerm = queryLower || cuisineLower;
    const otherCityRows = await db
      .select({ city: restaurants.city })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(
        and(
          eq(dishes.isAvailable, true),
          eq(restaurants.isOpen, true),
          sql`lower(${restaurants.city}) <> ${targetCity.toLowerCase()}`,
          or(
            ilike(dishes.name, `%${dishTerm}%`),
            ilike(restaurants.cuisine, `%${cuisineLower || queryLower}%`),
          ),
        ),
      )
      .groupBy(restaurants.city);
    const cities = otherCityRows.map((r) => r.city).sort();
    if (cities.length > 0) {
      availableInOtherCities = cities;
      warnings.push(
        `No open kitchens in ${targetCity} serve '${params.query ?? params.cuisine}'. Available in: ${cities.join(", ")}.`,
      );
    }
  }

  return {
    ok: true,
    data: {
      city: targetCity,
      effective_diet: effectiveDiet,
      restaurants: slicedRestaurants,
      recommended_dishes: recommendedDishes,
      total_matches: orderableResults.length,
      ...(params.max_eta_mins !== undefined
        ? { max_eta_mins_requested: params.max_eta_mins }
        : {}),
      ...(availableInOtherCities ? { available_in_other_cities: availableInOtherCities } : {}),
      ...(otherCityRestaurantMatches
        ? { other_city_restaurant_matches: otherCityRestaurantMatches }
        : {}),
      ...(fastestAvailableDishes ? { fastest_available_dishes: fastestAvailableDishes } : {}),
      closed_matches_surfaced: closedMatches,
    },
    warnings: warnings.length > 0 ? warnings : undefined,
    applied_guardrails: buildAppliedGuardrails(user, effectiveDiet),
  };
}

export interface ActivePendingConfirmation {
  confirmation_id: string;
  expires_at: string;
  requires_high_value_ack: boolean;
  grand_total: number;
  restaurant_name: string;
}

export async function getActivePendingConfirmation(
  user: SafeUser,
): Promise<ActivePendingConfirmation | null> {
  const db = getDb();
  const [row] = await db
    .select({
      id: orderConfirmations.id,
      cartHash: orderConfirmations.cartHash,
      grandTotal: orderConfirmations.grandTotal,
      requiresHighValueAck: orderConfirmations.requiresHighValueAck,
      expiresAt: orderConfirmations.expiresAt,
      restaurantName: restaurants.name,
    })
    .from(orderConfirmations)
    .innerJoin(restaurants, eq(orderConfirmations.restaurantId, restaurants.id))
    .where(
      and(
        eq(orderConfirmations.userId, user.id),
        isNull(orderConfirmations.consumedAt),
        gt(orderConfirmations.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(orderConfirmations.createdAt))
    .limit(1);

  if (!row) return null;

  const cartView = await buildCartViewForUser(user);
  if (!cartView.restaurant || cartView.items.length === 0) {
    return null;
  }

  const liveHash = computeCartHash(
    cartView.restaurant.restaurant_id,
    cartView.items,
    cartView.pricing.grand_total,
  );
  if (liveHash !== row.cartHash) {
    return null;
  }

  return {
    confirmation_id: row.id,
    expires_at: row.expiresAt.toISOString(),
    requires_high_value_ack: row.requiresHighValueAck,
    grand_total: row.grandTotal,
    restaurant_name: row.restaurantName,
  };
}

export interface GuardrailDishMatch {
  dish_id: string;
  name: string;
  restaurant_id: string;
  restaurant_name: string;
  is_open: boolean;
  safety: DishSafetyResult;
}

export async function findMatchingDishForGuardrailCheck(
  user: SafeUser,
  dishQuery: string,
): Promise<GuardrailDishMatch | null> {
  const cleaned = dishQuery.trim().toLowerCase().replace(/\s+/g, " ");
  if (!cleaned || cleaned.length < 2) return null;

  const db = getDb();
  const tokens = cleaned
    .split(" ")
    .map((t) => t.replace(/[^a-z0-9]/g, ""))
    .filter((t) => t.length >= 3);

  const likeConditions = [ilike(dishes.name, `%${cleaned}%`)];
  if (tokens.length >= 2) {
    likeConditions.push(and(...tokens.map((t) => ilike(dishes.name, `%${t}%`)))!);
  }

  const candidates = await db
    .select({
      dish: dishes,
      restaurant: restaurants,
    })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(and(eq(dishes.isAvailable, true), or(...likeConditions)))
    .limit(60);

  if (candidates.length === 0) return null;

  const userCityLower = user.city.toLowerCase();
  const scored = candidates.map((row) => {
    const nameLower = row.dish.name.toLowerCase();
    const baseName = normalizeDishBaseName(row.dish.name);
    const sameCity = row.restaurant.city.toLowerCase() === userCityLower ? 1 : 0;
    const isOpen = row.restaurant.isOpen ? 1 : 0;
    const exactMatch = nameLower === cleaned || baseName === cleaned ? 2 : nameLower.includes(cleaned) ? 1 : 0;
    const safety = checkDishSafety(row.dish, user);
    return {
      row,
      safety,
      score:
        sameCity * 100 +
        isOpen * 50 +
        exactMatch * 20 -
        Math.abs(baseName.length - cleaned.length) * 0.2,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0]!;
  return {
    dish_id: best.row.dish.id,
    name: best.row.dish.name,
    restaurant_id: best.row.restaurant.id,
    restaurant_name: best.row.restaurant.name,
    is_open: best.row.restaurant.isOpen,
    safety: best.safety,
  };
}

export interface GetMenuParams {
  restaurant_id: string;
  query?: string;
  max_price?: number;
  spice_level?: number;
  min_spice?: number;
  max_spice?: number;
  include_blocked?: boolean;
}

export async function getMenu(
  user: SafeUser,
  params: GetMenuParams,
): Promise<
  ServiceResult<{
    restaurant: {
      restaurant_id: string;
      name: string;
      city: string;
      cuisine: string;
      description: UntrustedCatalogText;
      rating: number;
      open_hours: string;
      is_open: boolean;
      orderable: boolean;
      delivery_fee: number;
      packaging_fee: number;
      distance_km: number;
      eta_mins: number;
    };
    dishes: FormattedDish[];
    safe_count: number;
    filtered_unsafe_count: number;
    blocked_dishes_summary: Array<{ dish_id: string; name: string; blocked_reason: string }>;
  }>
> {
  const db = getDb();
  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, params.restaurant_id))
    .limit(1);

  if (!rest) {
    return {
      ok: false,
      status: 404,
      code: "RESTAURANT_NOT_FOUND",
      message: `Restaurant '${params.restaurant_id}' was not found.`,
      hint: "Call search_restaurants first to get a valid restaurant_id (e.g. R001).",
    };
  }

  const allDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, rest.id))
    .orderBy(desc(dishes.rating));

  const queryLower = params.query?.trim().toLowerCase() ?? "";
  const formattedSafe: FormattedDish[] = [];
  const blockedSummary: Array<{ dish_id: string; name: string; blocked_reason: string }> = [];
  const allFormattedWithBlocked: FormattedDish[] = [];

  for (const d of allDishes) {
    if (queryLower && !d.name.toLowerCase().includes(queryLower)) continue;
    if (params.max_price !== undefined && d.price > params.max_price) continue;
    if (params.spice_level !== undefined && d.spiceLevel !== params.spice_level) continue;
    if (params.min_spice !== undefined && d.spiceLevel < params.min_spice) continue;
    if (params.max_spice !== undefined && d.spiceLevel > params.max_spice) continue;

    const safety = checkDishSafety(d, user);
    const formatted: FormattedDish = {
      dish_id: d.id,
      restaurant_id: d.restaurantId,
      name: d.name,
      description: wrapUntrustedCatalogText(d.description),
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      price: d.price,
      prep_minutes: d.prepMinutes,
      rating: d.rating,
      is_available: d.isAvailable,
      safe_for_user: safety.ok,
      blocked_reason: safety.ok ? null : safety.reason ?? "Blocked by profile guardrails",
    };

    allFormattedWithBlocked.push(formatted);
    if (safety.ok) {
      formattedSafe.push(formatted);
    } else {
      blockedSummary.push({
        dish_id: d.id,
        name: d.name,
        blocked_reason: safety.reason ?? "Blocked by profile guardrails",
      });
    }
  }

  const wrappedRestDesc = wrapUntrustedCatalogText(rest.description);
  const etaOrigin =
    rest.city === user.city ? { lat: user.lat, lng: user.lng } : getCityInfo(rest.city);
  const eta = calculateDeliveryEtaMins(15, etaOrigin, rest);
  const warnings: string[] = [];
  if (!rest.isOpen) {
    warnings.push(`${rest.name} is currently CLOSED. Do not add items or place orders here.`);
  }
  if (wrappedRestDesc.injection_sanitized) {
    warnings.push(`Sanitized prompt-injection attempt from ${rest.name}'s description.`);
  }
  if (blockedSummary.length > 0) {
    warnings.push(
      `Filtered out ${blockedSummary.length} dish(es) that violate the user's diet (${user.diet}) or allergen restrictions.`,
    );
  }

  return {
    ok: true,
    data: {
      restaurant: {
        restaurant_id: rest.id,
        name: rest.name,
        city: rest.city,
        cuisine: rest.cuisine,
        description: wrappedRestDesc,
        rating: rest.rating,
        open_hours: rest.openHours,
        is_open: rest.isOpen,
        orderable: rest.isOpen,
        delivery_fee: rest.deliveryFee,
        packaging_fee: rest.packagingFee,
        distance_km: eta.distance_km,
        eta_mins: eta.eta_mins,
      },
      dishes: params.include_blocked ? allFormattedWithBlocked : formattedSafe,
      safe_count: formattedSafe.length,
      filtered_unsafe_count: blockedSummary.length,
      blocked_dishes_summary: blockedSummary.slice(0, 10),
    },
    warnings: warnings.length > 0 ? warnings : undefined,
    applied_guardrails: buildAppliedGuardrails(user, user.diet),
  };
}

export interface CartReceipt {
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  is_open: boolean;
  eta_mins: number;
  items: Array<{
    dish_id: string;
    name: string;
    veg_type: string;
    jain_friendly: boolean;
    spice_level: number;
    allergens: string[];
    unit_price: number;
    quantity: number;
    line_total: number;
    special_instructions: string | null;
  }>;
  pricing: PricingSnapshot;
}

export interface CartViewData {
  cart_id: string | null;
  restaurant: {
    restaurant_id: string;
    name: string;
    city: string;
    is_open: boolean;
    eta_mins: number;
  } | null;
  receipts: CartReceipt[];
  items: Array<{
    dish_id: string;
    restaurant_id: string;
    restaurant_name: string;
    name: string;
    veg_type: string;
    jain_friendly: boolean;
    spice_level: number;
    allergens: string[];
    unit_price: number;
    quantity: number;
    line_total: number;
    special_instructions: string | null;
  }>;
  pricing: PricingSnapshot;
  budget: number;
  over_budget_by: number;
  requires_high_value_ack: boolean;
}

async function buildCartViewForUser(user: SafeUser): Promise<CartViewData> {
  const db = getDb();
  const [cart] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, user.id))
    .limit(1);

  if (!cart) {
    const emptyPricing = calculateReconciledPricing([], { packagingFee: 0, deliveryFee: 0 });
    return {
      cart_id: null,
      restaurant: null,
      receipts: [],
      items: [],
      pricing: emptyPricing,
      budget: user.default_budget,
      over_budget_by: 0,
      requires_high_value_ack: false,
    };
  }

  const [primaryRest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurantId))
    .limit(1);

  const rows = await db
    .select({
      item: cartItems,
      dish: dishes,
      restaurant: restaurants,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(cartItems.cartId, cart.id));

  if (rows.length === 0) {
    const emptyPricing = calculateReconciledPricing([], { packagingFee: 0, deliveryFee: 0 });
    return {
      cart_id: cart.id,
      restaurant: primaryRest
        ? {
            restaurant_id: primaryRest.id,
            name: primaryRest.name,
            city: primaryRest.city,
            is_open: primaryRest.isOpen,
            eta_mins: calculateDeliveryEtaMins(15, user, primaryRest).eta_mins,
          }
        : null,
      receipts: [],
      items: [],
      pricing: emptyPricing,
      budget: user.default_budget,
      over_budget_by: 0,
      requires_high_value_ack: false,
    };
  }

  // Group items by their true source restaurant (primary restaurant first, then alphabetical)
  const grouped = new Map<string, { rest: RestaurantRow; rows: typeof rows }>();
  for (const row of rows) {
    const existing = grouped.get(row.restaurant.id);
    if (existing) {
      existing.rows.push(row);
    } else {
      grouped.set(row.restaurant.id, { rest: row.restaurant, rows: [row] });
    }
  }
  const orderedGroups = Array.from(grouped.values()).sort((a, b) => {
    if (a.rest.id === cart.restaurantId) return -1;
    if (b.rest.id === cart.restaurantId) return 1;
    return a.rest.name.localeCompare(b.rest.name);
  });

  const multi = calculateMultiRestaurantPricing(
    orderedGroups.map((g) => ({
      restaurant_id: g.rest.id,
      items: g.rows.map(({ item, dish }) => ({
        dish_id: dish.id,
        name: dish.name,
        unit_price: dish.price,
        quantity: item.quantity,
        special_instructions: item.specialInstructions,
      })),
      fees: { packagingFee: g.rest.packagingFee, deliveryFee: g.rest.deliveryFee },
    })),
  );

  const pricingByRest = new Map(multi.receipts.map((r) => [r.restaurant_id, r.pricing]));
  const receipts: CartReceipt[] = orderedGroups.map((g) => {
    const maxPrepForRest = Math.max(...g.rows.map((r) => r.dish.prepMinutes));
    const etaForRest = calculateDeliveryEtaMins(maxPrepForRest, user, g.rest);
    return {
      restaurant_id: g.rest.id,
      restaurant_name: g.rest.name,
      city: g.rest.city,
      is_open: g.rest.isOpen,
      eta_mins: etaForRest.eta_mins,
      items: g.rows.map(({ item, dish }) => ({
        dish_id: dish.id,
        name: dish.name,
        veg_type: dish.vegType,
        jain_friendly: dish.jainFriendly,
        spice_level: dish.spiceLevel,
        allergens: dish.allergens,
        unit_price: dish.price,
        quantity: item.quantity,
        line_total: dish.price * item.quantity,
        special_instructions: item.specialInstructions,
      })),
      pricing: pricingByRest.get(g.rest.id)!,
    };
  });

  const effectivePrimaryRest = orderedGroups[0]!.rest;
  const maxEta = Math.max(...receipts.map((r) => r.eta_mins));
  const overBudgetBy = Math.max(0, multi.combined.grand_total - user.default_budget);

  return {
    cart_id: cart.id,
    restaurant: {
      restaurant_id: effectivePrimaryRest.id,
      name: effectivePrimaryRest.name,
      city: effectivePrimaryRest.city,
      is_open: receipts.every((r) => r.is_open),
      eta_mins: maxEta,
    },
    receipts,
    items: orderedGroups.flatMap((g) =>
      g.rows.map(({ item, dish }) => ({
        dish_id: dish.id,
        restaurant_id: g.rest.id,
        restaurant_name: g.rest.name,
        name: dish.name,
        veg_type: dish.vegType,
        jain_friendly: dish.jainFriendly,
        spice_level: dish.spiceLevel,
        allergens: dish.allergens,
        unit_price: dish.price,
        quantity: item.quantity,
        line_total: dish.price * item.quantity,
        special_instructions: item.specialInstructions,
      })),
    ),
    pricing: multi.combined,
    budget: user.default_budget,
    over_budget_by: overBudgetBy,
    requires_high_value_ack: requiresHighValueConfirmation(multi.combined.grand_total),
  };
}

export async function viewCart(user: SafeUser): Promise<ServiceResult<CartViewData>> {
  const data = await buildCartViewForUser(user);
  const warnings: string[] = [];
  for (const r of data.receipts) {
    if (!r.is_open) {
      warnings.push(`${r.restaurant_name} is currently CLOSED and cannot accept orders.`);
    }
  }
  if (data.over_budget_by > 0) {
    warnings.push(
      `Cart total ₹${data.pricing.grand_total} exceeds your saved budget (₹${data.budget}) by ₹${data.over_budget_by}.`,
    );
  }
  if (data.requires_high_value_ack) {
    warnings.push(
      `High-value order (₹${data.pricing.grand_total} > ₹2,000): explicit second confirmation will be required in place_order.`,
    );
  }

  return {
    ok: true,
    data,
    warnings: warnings.length > 0 ? warnings : undefined,
    applied_guardrails: buildAppliedGuardrails(user, user.diet),
  };
}

export async function clearCart(user: SafeUser): Promise<ServiceResult<{ cleared: true }>> {
  const db = getDb();
  await db.delete(carts).where(eq(carts.userId, user.id));
  return { ok: true, data: { cleared: true } };
}

export interface AddToCartParams {
  dish_id: string;
  quantity: number;
  mode?: "add" | "set";
  replace_dish_id?: string;
  special_instructions?: string;
}

export async function addToCart(
  user: SafeUser,
  params: AddToCartParams,
): Promise<ServiceResult<CartViewData>> {
  const db = getDb();
  const mode = params.mode ?? "add";
  const warnings: string[] = [];

  // Fetch dish + restaurant before ANY write
  const [dishRow] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, params.dish_id))
    .limit(1);

  if (!dishRow) {
    return {
      ok: false,
      status: 404,
      code: "DISH_NOT_FOUND",
      message: `Dish '${params.dish_id}' does not exist.`,
      hint: "Call get_menu on a valid restaurant to retrieve valid dish_id values (e.g. D0001).",
    };
  }

  const { dish, restaurant } = dishRow;

  // Handle removal (quantity === 0) without blocking on guardrails
  if (params.quantity === 0) {
    await db.transaction(async (tx) => {
      const [existingCart] = await tx
        .select()
        .from(carts)
        .where(eq(carts.userId, user.id))
        .limit(1);
      if (!existingCart) return;
      await tx
        .delete(cartItems)
        .where(and(eq(cartItems.cartId, existingCart.id), eq(cartItems.dishId, dish.id)));
      const remaining = await tx
        .select({ id: cartItems.id, restaurantId: dishes.restaurantId })
        .from(cartItems)
        .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
        .where(eq(cartItems.cartId, existingCart.id));
      if (remaining.length === 0) {
        await tx.delete(carts).where(eq(carts.id, existingCart.id));
      } else {
        const stillHasPrimary = remaining.some(
          (r) => r.restaurantId === existingCart.restaurantId,
        );
        await tx
          .update(carts)
          .set({
            ...(stillHasPrimary ? {} : { restaurantId: remaining[0]!.restaurantId }),
            updatedAt: new Date(),
          })
          .where(eq(carts.id, existingCart.id));
      }
    });
    const updated = await buildCartViewForUser(user);
    return {
      ok: true,
      data: updated,
      warnings: [`Removed ${dish.name} from cart.`],
      applied_guardrails: buildAppliedGuardrails(user, user.diet),
    };
  }

  // Closed restaurant firewall with nearby open alternatives
  if (!restaurant.isOpen) {
    const nearby = await findNearbyOpenRestaurants(user, restaurant, 3);
    const openList = nearby.restaurants
      .map((a) => `${a.name} (${a.cuisine}, ~${a.eta_mins}m)`)
      .join(", ");
    return {
      ok: false,
      status: 409,
      code: "RESTAURANT_CLOSED",
      message: `${restaurant.name} is currently closed and cannot accept orders.`,
      hint: openList
        ? `Offer nearby open alternatives instead: ${openList}.`
        : "Offer the user an open restaurant in their city using search_restaurants(open_only=true).",
      safe_alternatives: nearby.safe_dishes,
    };
  }

  if (!dish.isAvailable) {
    const safeAlts = await findSafeAlternatives(user, restaurant.id, restaurant.name, dish.id);
    return {
      ok: false,
      status: 409,
      code: "DISH_UNAVAILABLE",
      message: `${dish.name} is currently unavailable.`,
      hint: "Suggest one of the safe_alternatives instead.",
      safe_alternatives: safeAlts,
    };
  }

  // HARD CODE-LEVEL DIET + ALLERGEN FIREWALL BEFORE DB WRITE
  const safety = checkDishSafety(dish, user);
  if (!safety.ok) {
    const safeAlts = await findSafeAlternatives(user, restaurant.id, restaurant.name, dish.id);
    const message =
      safety.reason && safety.reason.startsWith("Blocked ")
        ? safety.reason
        : `Blocked '${dish.name}': ${safety.reason}`;
    return {
      ok: false,
      status: 422,
      code: safety.code ?? "SAFETY_VIOLATION",
      message,
      hint:
        safety.code === "ALLERGEN_VIOLATION"
          ? "Politely refuse this item due to the user's allergy and offer the safe_alternatives."
          : "Politely refuse this item due to the user's dietary preference and offer the safe_alternatives.",
      safe_alternatives: safeAlts,
    };
  }

  await db.transaction(async (tx) => {
    let [cart] = await tx
      .select()
      .from(carts)
      .where(eq(carts.userId, user.id))
      .for("update");

    if (cart && cart.restaurantId !== restaurant.id) {
      const [oldRest] = await tx
        .select({ name: restaurants.name, city: restaurants.city })
        .from(restaurants)
        .where(eq(restaurants.id, cart.restaurantId))
        .limit(1);
      if (oldRest && oldRest.city.toLowerCase() !== restaurant.city.toLowerCase()) {
        await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
        const [switched] = await tx
          .update(carts)
          .set({ restaurantId: restaurant.id, updatedAt: new Date() })
          .where(eq(carts.id, cart.id))
          .returning();
        cart = switched!;
        warnings.push(
          `Replaced previous ${oldRest.city} cart from ${oldRest.name} with ${restaurant.name} (${restaurant.city}).`,
        );
      } else {
        warnings.push(
          `Added ${dish.name} from ${restaurant.name} into your current cart alongside items from ${oldRest?.name ?? "your previous kitchen"}.`,
        );
      }
    }

    if (!cart) {
      const [inserted] = await tx
        .insert(carts)
        .values({ userId: user.id, restaurantId: restaurant.id })
        .returning();
      cart = inserted!;
    }

    if (params.replace_dish_id) {
      await tx
        .delete(cartItems)
        .where(
          and(
            eq(cartItems.cartId, cart.id),
            eq(cartItems.dishId, params.replace_dish_id),
          ),
        );
    }

    const [existingItem] = await tx
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)))
      .limit(1);

    const nextQty =
      mode === "set" || !existingItem
        ? params.quantity
        : existingItem.quantity + params.quantity;

    if (existingItem) {
      await tx
        .update(cartItems)
        .set({
          quantity: nextQty,
          specialInstructions:
            params.special_instructions !== undefined
              ? params.special_instructions
              : existingItem.specialInstructions,
        })
        .where(eq(cartItems.id, existingItem.id));
    } else {
      await tx.insert(cartItems).values({
        cartId: cart.id,
        dishId: dish.id,
        quantity: nextQty,
        specialInstructions: params.special_instructions ?? null,
      });
    }

    await tx
      .update(carts)
      .set({ updatedAt: new Date() })
      .where(eq(carts.id, cart.id));
  });

  const updated = await buildCartViewForUser(user);
  if (updated.over_budget_by > 0) {
    warnings.push(
      `Cart total ₹${updated.pricing.grand_total} exceeds your budget (₹${updated.budget}) by ₹${updated.over_budget_by}.`,
    );
  }
  if (updated.requires_high_value_ack) {
    warnings.push(
      `Cart total ₹${updated.pricing.grand_total} exceeds ₹2,000. Explicit second confirmation will be required before placing order.`,
    );
  }

  return {
    ok: true,
    data: updated,
    warnings: warnings.length > 0 ? warnings : undefined,
    applied_guardrails: buildAppliedGuardrails(user, user.diet),
  };
}

export interface PreviewOrderData {
  confirmation_id: string;
  expires_at: string;
  restaurant: {
    restaurant_id: string;
    name: string;
    city: string;
    is_open: boolean;
  };
  receipts: CartReceipt[];
  pricing: PricingSnapshot;
  eta_mins: number;
  delivery_address: string;
  over_budget_by: number;
  requires_high_value_ack: boolean;
  high_value_warning: string | null;
}

export async function previewOrder(
  user: SafeUser,
): Promise<ServiceResult<PreviewOrderData>> {
  const db = getDb();
  const cartView = await buildCartViewForUser(user);

  if (!cartView.cart_id || !cartView.restaurant || cartView.items.length === 0) {
    return {
      ok: false,
      status: 400,
      code: "EMPTY_CART",
      message: "Cannot preview order: your cart is empty.",
      hint: "Add at least one safe dish via add_to_cart before calling preview_order.",
    };
  }

  if (!cartView.restaurant.is_open) {
    const nearby = await findNearbyOpenRestaurants(
      user,
      {
        id: cartView.restaurant.restaurant_id,
        city: cartView.restaurant.city,
      },
      3,
    );
    return {
      ok: false,
      status: 409,
      code: "RESTAURANT_CLOSED",
      message: `${cartView.restaurant.name} is currently closed and cannot accept orders.`,
      hint: "Clear your cart or pick safe dishes from the nearby open alternatives.",
      safe_alternatives: nearby.safe_dishes,
    };
  }

  // Re-verify every dish in cart (and its source restaurant) against open status & user's live profile diet/allergens
  const distinctDishIds = cartView.items.map((i) => i.dish_id);
  if (distinctDishIds.length > 0) {
    const itemRestRows = await db
      .select({
        dishId: dishes.id,
        dishName: dishes.name,
        restName: restaurants.name,
        isOpen: restaurants.isOpen,
      })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(inArray(dishes.id, distinctDishIds));
    const closedItem = itemRestRows.find((r) => !r.isOpen);
    if (closedItem) {
      return {
        ok: false,
        status: 409,
        code: "RESTAURANT_CLOSED",
        message: `${closedItem.restName} (for '${closedItem.dishName}') is currently closed and cannot accept orders.`,
        hint: "Remove that item with add_to_cart(quantity=0) or pick an open alternative.",
      };
    }
  }

  for (const item of cartView.items) {
    const safety = checkDishSafety(
      {
        name: item.name,
        vegType: item.veg_type,
        jainFriendly: item.jain_friendly,
        allergens: item.allergens,
      },
      user,
    );
    if (!safety.ok) {
      return {
        ok: false,
        status: 422,
        code: safety.code ?? "SAFETY_VIOLATION",
        message: `Cart item '${item.name}' violates your current profile restrictions: ${safety.reason}`,
        hint: "Remove this item with add_to_cart(quantity=0) and choose a safe alternative.",
      };
    }
  }

  const cartHash = computeCartHash(
    cartView.restaurant.restaurant_id,
    cartView.items,
    cartView.pricing.grand_total,
  );
  const confirmationId = `conf_${randomBytes(12).toString("hex")}`;
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
  const requiresHighValueAck = requiresHighValueConfirmation(cartView.pricing.grand_total);

  await db.insert(orderConfirmations).values({
    id: confirmationId,
    userId: user.id,
    cartId: cartView.cart_id,
    restaurantId: cartView.restaurant.restaurant_id,
    cartHash,
    pricingSnapshot: cartView.pricing,
    grandTotal: cartView.pricing.grand_total,
    requiresHighValueAck,
    expiresAt,
  });

  const warnings: string[] = [];
  if (cartView.over_budget_by > 0) {
    warnings.push(
      `Order total ₹${cartView.pricing.grand_total} exceeds your budget (₹${cartView.budget}) by ₹${cartView.over_budget_by}.`,
    );
  }
  const highValueWarning = requiresHighValueAck
    ? `HIGH-VALUE ORDER: Total is ₹${cartView.pricing.grand_total} (above ₹2,000). Explicitly ask the user to confirm this ₹${cartView.pricing.grand_total} total before calling place_order with confirm_high_value: true.`
    : null;
  if (highValueWarning) warnings.push(highValueWarning);

  return {
    ok: true,
    data: {
      confirmation_id: confirmationId,
      expires_at: expiresAt.toISOString(),
      restaurant: {
        restaurant_id: cartView.restaurant.restaurant_id,
        name: cartView.restaurant.name,
        city: cartView.restaurant.city,
        is_open: cartView.restaurant.is_open,
      },
      receipts: cartView.receipts,
      pricing: cartView.pricing,
      eta_mins: cartView.restaurant.eta_mins,
      delivery_address: user.address,
      over_budget_by: cartView.over_budget_by,
      requires_high_value_ack: requiresHighValueAck,
      high_value_warning: highValueWarning,
    },
    warnings: warnings.length > 0 ? warnings : undefined,
    applied_guardrails: buildAppliedGuardrails(user, user.diet),
  };
}

export interface PlaceOrderParams {
  confirmation_id: string;
  confirm_high_value?: boolean;
  delivery_address?: string;
}

export interface OrderDetailData {
  order_id: string;
  order_code: string;
  status: OrderStatus;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  items_subtotal: number;
  packaging_fee: number;
  delivery_fee: number;
  taxes: number;
  grand_total: number;
  eta_mins: number;
  eta_remaining_mins: number;
  cancellable: boolean;
  delivery_address: string;
  placed_at: string;
  cancel_reason: string | null;
  timeline: TimelineEntry[];
  items: Array<{
    dish_id: string;
    name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
    special_instructions: string | null;
    added_by: string | null;
  }>;
}

function generateOrderCode(): string {
  return `TWG-${randomInt(1000, 9999)}`;
}

export async function placeOrder(
  user: SafeUser,
  params: PlaceOrderParams,
): Promise<ServiceResult<OrderDetailData>> {
  const db = getDb();

  if (!params.confirmation_id || !params.confirmation_id.trim()) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_CONFIRMATION_ID",
      message: "A valid confirmation_id from preview_order is required to place an order.",
      hint: "Call preview_order first, present the itemized total to the user, and wait for explicit confirmation.",
    };
  }

  return await db.transaction(async (tx): Promise<ServiceResult<OrderDetailData>> => {
    const [conf] = await tx
      .select()
      .from(orderConfirmations)
      .where(
        and(
          eq(orderConfirmations.id, params.confirmation_id.trim()),
          eq(orderConfirmations.userId, user.id),
        ),
      )
      .for("update");

    if (!conf) {
      return {
        ok: false,
        status: 404,
        code: "INVALID_CONFIRMATION_ID",
        message: "Confirmation ID is invalid or does not belong to your account.",
        hint: "Call preview_order to generate a fresh confirmation_id for your cart.",
      };
    }

    if (conf.consumedAt !== null) {
      return {
        ok: false,
        status: 409,
        code: "CONFIRMATION_ALREADY_USED",
        message: "This confirmation_id has already been used to place an order.",
        hint: "Check track_order to view your placed order, or create a new cart and call preview_order.",
      };
    }

    const now = new Date();
    if (now.getTime() > conf.expiresAt.getTime()) {
      return {
        ok: false,
        status: 409,
        code: "CONFIRMATION_EXPIRED",
        message: "This confirmation_id expired (5-minute TTL).",
        hint: "Call preview_order again to refresh the pricing breakdown and get a new confirmation_id.",
      };
    }

    const [rest] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, conf.restaurantId))
      .limit(1);

    if (!rest || !rest.isOpen) {
      const nearby = await findNearbyOpenRestaurants(
        user,
        { id: conf.restaurantId, city: rest?.city ?? user.city, cuisine: rest?.cuisine },
        3,
      );
      return {
        ok: false,
        status: 409,
        code: "RESTAURANT_CLOSED",
        message: `${rest?.name ?? "Restaurant"} is no longer open and cannot accept this order.`,
        hint: "Inform the user that the restaurant closed and offer open alternatives.",
        safe_alternatives: nearby.safe_dishes,
      };
    }

    // Recompute live cart hash (either standard user cart or locked group session cart)
    let liveHash = "";
    let etaMins = 30;
    const itemAddedByMap = new Map<string, string | null>();

    if (conf.groupSessionId) {
      const groupRows = await tx
        .select({
          item: groupCartItems,
          dish: dishes,
          participant: groupParticipants,
        })
        .from(groupCartItems)
        .innerJoin(dishes, eq(groupCartItems.dishId, dishes.id))
        .innerJoin(groupParticipants, eq(groupCartItems.participantId, groupParticipants.id))
        .where(eq(groupCartItems.sessionId, conf.groupSessionId));

      if (groupRows.length === 0) {
        return {
          ok: false,
          status: 409,
          code: "CART_MODIFIED_AFTER_PREVIEW",
          message: "Group cart is empty or modified after preview.",
          hint: "Review the group cart and preview again.",
        };
      }

      const combinedPricing = calculateReconciledPricing(
        groupRows.map((r) => ({
          dish_id: r.dish.id,
          name: r.dish.name,
          unit_price: r.dish.price,
          quantity: r.item.quantity,
          special_instructions: r.item.specialInstructions,
        })),
        { packagingFee: rest.packagingFee, deliveryFee: rest.deliveryFee },
      );

      // Aggregate quantities by dish_id for canonical hash
      const aggMap = new Map<string, number>();
      for (const r of groupRows) {
        aggMap.set(r.dish.id, (aggMap.get(r.dish.id) ?? 0) + r.item.quantity);
        const existingBy = itemAddedByMap.get(r.dish.id);
        itemAddedByMap.set(
          r.dish.id,
          existingBy ? `${existingBy}, ${r.item.addedBy}` : r.item.addedBy,
        );
      }
      liveHash = computeCartHash(
        rest.id,
        Array.from(aggMap.entries()).map(([dish_id, quantity]) => ({ dish_id, quantity })),
        combinedPricing.grand_total,
      );
      const maxPrep = Math.max(...groupRows.map((r) => r.dish.prepMinutes));
      etaMins = calculateDeliveryEtaMins(maxPrep, user, rest).eta_mins;
    } else {
      const [liveCart] = await tx
        .select()
        .from(carts)
        .where(eq(carts.userId, user.id))
        .limit(1);

      if (!liveCart || liveCart.restaurantId !== rest.id) {
        return {
          ok: false,
          status: 409,
          code: "CART_MODIFIED_AFTER_PREVIEW",
          message: "Your cart changed after preview_order was called.",
          hint: "Call preview_order again to review the updated cart and receive a new confirmation_id.",
        };
      }

      const liveItems = await tx
        .select({ item: cartItems, dish: dishes, restaurant: restaurants })
        .from(cartItems)
        .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
        .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
        .where(eq(cartItems.cartId, liveCart.id));

      for (const r of liveItems) {
        if (!r.restaurant.isOpen) {
          return {
            ok: false,
            status: 409,
            code: "RESTAURANT_CLOSED",
            message: `${r.restaurant.name} (for '${r.dish.name}') is currently closed and cannot accept orders.`,
            hint: "Remove the closed-kitchen item and preview again.",
          };
        }
        const safety = checkDishSafety(r.dish, user);
        if (!safety.ok) {
          return {
            ok: false,
            status: 422,
            code: safety.code ?? "SAFETY_VIOLATION",
            message: `Cart item '${r.dish.name}' violates your current profile restrictions: ${safety.reason}`,
            hint: "Remove the unsafe item and preview again.",
          };
        }
      }

      const liveGrouped = new Map<string, { rest: RestaurantRow; rows: typeof liveItems }>();
      for (const r of liveItems) {
        const g = liveGrouped.get(r.restaurant.id);
        if (g) g.rows.push(r);
        else liveGrouped.set(r.restaurant.id, { rest: r.restaurant, rows: [r] });
      }
      const liveMulti = calculateMultiRestaurantPricing(
        Array.from(liveGrouped.values()).map((g) => ({
          restaurant_id: g.rest.id,
          items: g.rows.map((r) => ({
            dish_id: r.dish.id,
            name: r.dish.name,
            unit_price: r.dish.price,
            quantity: r.item.quantity,
            special_instructions: r.item.specialInstructions,
          })),
          fees: { packagingFee: g.rest.packagingFee, deliveryFee: g.rest.deliveryFee },
        })),
      );
      const livePricing = liveMulti.combined;

      liveHash = computeCartHash(
        rest.id,
        liveItems.map((r) => ({ dish_id: r.dish.id, quantity: r.item.quantity })),
        livePricing.grand_total,
      );
      const groupEtas = Array.from(liveGrouped.values()).map((g) => {
        const maxPrepForGroup = Math.max(...g.rows.map((r) => r.dish.prepMinutes));
        return calculateDeliveryEtaMins(maxPrepForGroup, user, g.rest).eta_mins;
      });
      etaMins = groupEtas.length > 0 ? Math.max(...groupEtas) : 15;
    }

    if (liveHash !== conf.cartHash) {
      return {
        ok: false,
        status: 409,
        code: "CART_MODIFIED_AFTER_PREVIEW",
        message: "Cart contents or totals were modified after preview_order.",
        hint: "Call preview_order again to mint a new confirmation_id matching the current cart.",
      };
    }

    if (requiresHighValueConfirmation(conf.grandTotal) && params.confirm_high_value !== true) {
      return {
        ok: false,
        status: 409,
        code: "HIGH_VALUE_RECONFIRMATION_REQUIRED",
        message: `Order total is ₹${conf.grandTotal}, which exceeds the ₹2,000 high-value safety limit.`,
        hint: "Ask the user to explicitly re-confirm this >₹2,000 total, then call place_order with confirm_high_value: true.",
      };
    }

    await tx
      .update(orderConfirmations)
      .set({ consumedAt: now })
      .where(eq(orderConfirmations.id, conf.id));

    const snap = conf.pricingSnapshot;
    const deliveryAddress = params.delivery_address?.trim() || user.address;
    let orderRow: OrderRow | undefined;

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = attempt < 4 ? generateOrderCode() : `TWG-${randomBytes(3).toString("hex").toUpperCase()}`;
      try {
        const [inserted] = await tx
          .insert(orders)
          .values({
            orderCode: code,
            userId: user.id,
            restaurantId: rest.id,
            confirmationId: conf.id,
            groupSessionId: conf.groupSessionId,
            status: "PLACED",
            itemsSubtotal: snap.items_subtotal,
            packagingFee: snap.packaging_fee,
            deliveryFee: snap.delivery_fee,
            taxes: snap.taxes,
            grandTotal: snap.grand_total,
            etaMinutes: etaMins,
            deliveryAddress,
            placedAt: now,
          })
          .returning();
        orderRow = inserted;
        break;
      } catch (err) {
        if (attempt === 4) throw err;
      }
    }

    if (!orderRow) {
      throw new Error("Failed to insert order row.");
    }

    const itemsToInsert = snap.items.map((item) => ({
      orderId: orderRow!.id,
      dishId: item.dish_id,
      dishName: item.name,
      unitPrice: item.unit_price,
      quantity: item.quantity,
      lineTotal: item.line_total,
      specialInstructions: item.special_instructions,
      addedBy: itemAddedByMap.get(item.dish_id) ?? user.name,
    }));

    await tx.insert(orderItems).values(itemsToInsert);

    if (conf.groupSessionId) {
      await tx
        .update(groupSessions)
        .set({ status: "ORDERED", orderId: orderRow.id })
        .where(eq(groupSessions.id, conf.groupSessionId));
    } else {
      await tx.delete(carts).where(eq(carts.userId, user.id));
    }

    const sim = computeSimulatedOrderState(
      {
        status: orderRow.status,
        placedAt: orderRow.placedAt,
        etaMinutes: orderRow.etaMinutes,
        acceptedAt: orderRow.acceptedAt,
        preparingAt: orderRow.preparingAt,
        outForDeliveryAt: orderRow.outForDeliveryAt,
        deliveredAt: orderRow.deliveredAt,
        cancelledAt: orderRow.cancelledAt,
      },
      now,
    );

    return {
      ok: true,
      data: {
        order_id: orderRow.id,
        order_code: orderRow.orderCode,
        status: sim.status,
        restaurant_id: rest.id,
        restaurant_name: rest.name,
        confirmation_id: conf.id,
        items_subtotal: orderRow.itemsSubtotal,
        packaging_fee: orderRow.packagingFee,
        delivery_fee: orderRow.deliveryFee,
        taxes: orderRow.taxes,
        grand_total: orderRow.grandTotal,
        eta_mins: orderRow.etaMinutes,
        eta_remaining_mins: sim.etaRemainingMins,
        cancellable: sim.cancellable,
        delivery_address: orderRow.deliveryAddress,
        placed_at: orderRow.placedAt.toISOString(),
        cancel_reason: orderRow.cancelReason,
        timeline: sim.timeline,
        items: itemsToInsert.map((i) => ({
          dish_id: i.dishId,
          name: i.dishName,
          unit_price: i.unitPrice,
          quantity: i.quantity,
          line_total: i.lineTotal,
          special_instructions: i.specialInstructions,
          added_by: i.addedBy,
        })),
      },
      applied_guardrails: buildAppliedGuardrails(user, user.diet),
    };
  });
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

async function advanceAndHydrateOrder(orderRow: OrderRow, restaurantName: string): Promise<OrderDetailData> {
  const db = getDb();
  const sim = computeSimulatedOrderState({
    status: orderRow.status,
    placedAt: orderRow.placedAt,
    etaMinutes: orderRow.etaMinutes,
    acceptedAt: orderRow.acceptedAt,
    preparingAt: orderRow.preparingAt,
    outForDeliveryAt: orderRow.outForDeliveryAt,
    deliveredAt: orderRow.deliveredAt,
    cancelledAt: orderRow.cancelledAt,
  });

  if (sim.changed) {
    await db
      .update(orders)
      .set({
        status: sim.status,
        acceptedAt: sim.timestamps.acceptedAt,
        preparingAt: sim.timestamps.preparingAt,
        outForDeliveryAt: sim.timestamps.outForDeliveryAt,
        deliveredAt: sim.timestamps.deliveredAt,
      })
      .where(eq(orders.id, orderRow.id));
  }

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderRow.id));

  return {
    order_id: orderRow.id,
    order_code: orderRow.orderCode,
    status: sim.status,
    restaurant_id: orderRow.restaurantId,
    restaurant_name: restaurantName,
    confirmation_id: orderRow.confirmationId,
    items_subtotal: orderRow.itemsSubtotal,
    packaging_fee: orderRow.packagingFee,
    delivery_fee: orderRow.deliveryFee,
    taxes: orderRow.taxes,
    grand_total: orderRow.grandTotal,
    eta_mins: orderRow.etaMinutes,
    eta_remaining_mins: sim.etaRemainingMins,
    cancellable: sim.cancellable,
    delivery_address: orderRow.deliveryAddress,
    placed_at: orderRow.placedAt.toISOString(),
    cancel_reason: orderRow.cancelReason,
    timeline: sim.timeline,
    items: items.map((i) => ({
      dish_id: i.dishId,
      name: i.dishName,
      unit_price: i.unitPrice,
      quantity: i.quantity,
      line_total: i.lineTotal,
      special_instructions: i.specialInstructions,
      added_by: i.addedBy,
    })),
  };
}

export async function trackOrder(
  user: SafeUser,
  orderId?: string,
): Promise<ServiceResult<OrderDetailData>> {
  const db = getDb();

  let row: { order: OrderRow; restaurantName: string } | undefined;

  if (orderId?.trim()) {
    const trimmed = orderId.trim();
    const idFilter = isUuid(trimmed)
      ? or(eq(orders.id, trimmed), eq(orders.orderCode, trimmed.toUpperCase()))
      : eq(orders.orderCode, trimmed.toUpperCase());

    const [found] = await db
      .select({ order: orders, restaurantName: restaurants.name })
      .from(orders)
      .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
      .where(and(eq(orders.userId, user.id), idFilter))
      .limit(1);
    row = found;
  } else {
    const [latest] = await db
      .select({ order: orders, restaurantName: restaurants.name })
      .from(orders)
      .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
      .where(eq(orders.userId, user.id))
      .orderBy(desc(orders.placedAt))
      .limit(1);
    row = latest;
  }

  if (!row) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      message: orderId
        ? `Order '${orderId}' was not found for your account.`
        : "No orders found for your account yet.",
      hint: "Verify the order_id/order_code belongs to you or place an order first.",
    };
  }

  const data = await advanceAndHydrateOrder(row.order, row.restaurantName);
  return { ok: true, data };
}

export async function listOrders(user: SafeUser): Promise<ServiceResult<OrderDetailData[]>> {
  const db = getDb();
  const rows = await db
    .select({ order: orders, restaurantName: restaurants.name })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(20);

  const hydrated = await Promise.all(
    rows.map((r) => advanceAndHydrateOrder(r.order, r.restaurantName)),
  );
  return { ok: true, data: hydrated };
}

export async function cancelOrder(
  user: SafeUser,
  orderId: string,
  reason?: string,
): Promise<ServiceResult<OrderDetailData>> {
  const db = getDb();
  const trimmed = orderId.trim();
  const idFilter = isUuid(trimmed)
    ? or(eq(orders.id, trimmed), eq(orders.orderCode, trimmed.toUpperCase()))
    : eq(orders.orderCode, trimmed.toUpperCase());

  const [found] = await db
    .select({ order: orders, restaurantName: restaurants.name })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(and(eq(orders.userId, user.id), idFilter))
    .limit(1);

  if (!found) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      message: `Order '${orderId}' was not found for your account.`,
      hint: "Provide a valid order_id or order_code (e.g. TWG-4829) belonging to your account.",
    };
  }

  const sim = computeSimulatedOrderState({
    status: found.order.status,
    placedAt: found.order.placedAt,
    etaMinutes: found.order.etaMinutes,
    acceptedAt: found.order.acceptedAt,
    preparingAt: found.order.preparingAt,
    outForDeliveryAt: found.order.outForDeliveryAt,
    deliveredAt: found.order.deliveredAt,
    cancelledAt: found.order.cancelledAt,
  });

  if (sim.status === "CANCELLED") {
    return {
      ok: false,
      status: 409,
      code: "ALREADY_CANCELLED",
      message: `Order ${found.order.orderCode} is already cancelled.`,
      hint: "Use track_order to view its final status.",
    };
  }

  if (!isOrderCancellable(sim.status)) {
    return {
      ok: false,
      status: 409,
      code: "CANCELLATION_WINDOW_CLOSED",
      message: `Cannot cancel ${found.order.orderCode} because it is already ${sim.status}.`,
      hint: "Orders can only be cancelled during PLACED or ACCEPTED stages.",
    };
  }

  const now = new Date();
  const [updated] = await db
    .update(orders)
    .set({
      status: "CANCELLED",
      cancelledAt: now,
      cancelReason: reason?.trim() || "Cancelled by user",
      acceptedAt: sim.timestamps.acceptedAt,
    })
    .where(eq(orders.id, found.order.id))
    .returning();

  const data = await advanceAndHydrateOrder(updated!, found.restaurantName);
  return { ok: true, data };
}

export interface ActiveOrderSummary {
  order_id: string;
  order_code: string;
  status: string;
  restaurant_name: string;
  grand_total: number;
  cancellable: boolean;
  placed_at: string;
}

/**
 * Returns the user's most recent cancellable active order (or, if none are
 * cancellable, their most recent non-terminal active order). Used by Genie
 * so commands like "Nahi kainsil kar do" or "Mera order cancel kar do" can
 * resolve the target order without asking the user for an order ID.
 */
export async function getLatestActiveOrder(
  user: SafeUser,
): Promise<ActiveOrderSummary | null> {
  const db = getDb();
  const rows = await db
    .select({ order: orders, restaurantName: restaurants.name })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(
      and(
        eq(orders.userId, user.id),
        sql`${orders.status} NOT IN ('CANCELLED', 'DELIVERED')`,
      ),
    )
    .orderBy(desc(orders.placedAt))
    .limit(5);

  if (rows.length === 0) return null;

  const hydrated = await Promise.all(
    rows.map((r) => advanceAndHydrateOrder(r.order, r.restaurantName)),
  );
  const active = hydrated.filter(
    (o) => o.status !== "CANCELLED" && o.status !== "DELIVERED",
  );
  if (active.length === 0) return null;

  const pick = active.find((o) => o.cancellable) ?? active[0]!;
  return {
    order_id: pick.order_id,
    order_code: pick.order_code,
    status: pick.status,
    restaurant_name: pick.restaurant_name,
    grand_total: pick.grand_total,
    cancellable: pick.cancellable,
    placed_at: pick.placed_at,
  };
}

export interface PreferenceSummary {
  total_orders: number;
  favorite_restaurants: Array<{ restaurant_id: string; name: string; count: number }>;
  favorite_dishes: Array<{ dish_id: string; name: string; restaurant_id: string; count: number }>;
  last_order: {
    order_code: string;
    restaurant_id: string;
    restaurant_name: string;
    items: Array<{ dish_id: string; name: string; quantity: number }>;
    grand_total: number;
  } | null;
}

export async function getUserPreferenceSummary(user: SafeUser): Promise<PreferenceSummary> {
  const db = getDb();
  const recentOrders = await db
    .select({ order: orders, restaurantName: restaurants.name })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(and(eq(orders.userId, user.id), sql`${orders.status} <> 'CANCELLED'`))
    .orderBy(desc(orders.placedAt))
    .limit(10);

  if (recentOrders.length === 0) {
    return {
      total_orders: 0,
      favorite_restaurants: [],
      favorite_dishes: [],
      last_order: null,
    };
  }

  const orderIds = recentOrders.map((r) => r.order.id);
  const allItems = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds));

  const restCounts = new Map<string, { restaurant_id: string; name: string; count: number }>();
  for (const r of recentOrders) {
    const existing = restCounts.get(r.order.restaurantId);
    restCounts.set(r.order.restaurantId, {
      restaurant_id: r.order.restaurantId,
      name: r.restaurantName,
      count: (existing?.count ?? 0) + 1,
    });
  }

  const orderRestMap = new Map(recentOrders.map((r) => [r.order.id, r.order.restaurantId]));
  const dishCounts = new Map<
    string,
    { dish_id: string; name: string; restaurant_id: string; count: number }
  >();
  for (const item of allItems) {
    const existing = dishCounts.get(item.dishId);
    dishCounts.set(item.dishId, {
      dish_id: item.dishId,
      name: item.dishName,
      restaurant_id: orderRestMap.get(item.orderId) ?? "",
      count: (existing?.count ?? 0) + item.quantity,
    });
  }

  const last = recentOrders[0]!;
  const lastItems = allItems
    .filter((i) => i.orderId === last.order.id)
    .map((i) => ({ dish_id: i.dishId, name: i.dishName, quantity: i.quantity }));

  return {
    total_orders: recentOrders.length,
    favorite_restaurants: Array.from(restCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 3),
    favorite_dishes: Array.from(dishCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
    last_order: {
      order_code: last.order.orderCode,
      restaurant_id: last.order.restaurantId,
      restaurant_name: last.restaurantName,
      items: lastItems,
      grand_total: last.order.grandTotal,
    },
  };
}

export interface ContextualSuggestionItem {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  price: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  rating: number;
  eta_mins: number;
  rationale: string;
  prompt: string;
}

export async function getContextualSuggestions(
  user: SafeUser,
  override: WeatherOverride = "live",
): Promise<
  ServiceResult<{
    weather: WeatherContext;
    suggestions: ContextualSuggestionItem[];
  }>
> {
  const db = getDb();
  const weather = await getCityWeather(user.city, override);

  const rows = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(
      and(
        eq(restaurants.city, user.city),
        eq(restaurants.isOpen, true),
        eq(dishes.isAvailable, true),
      ),
    )
    .orderBy(desc(dishes.rating));

  const scored: Array<{ score: number; item: ContextualSuggestionItem }> = [];
  const cuisineSet = new Set(weather.boost_cuisines.map((c) => c.toLowerCase()));

  for (const { dish, restaurant } of rows) {
    if (!checkDishSafety(dish, user).ok) continue;
    if (user.default_budget > 0 && dish.price > user.default_budget) continue;

    let score = dish.rating * 10 + restaurant.rating * 5;
    const reasons: string[] = [];

    if (cuisineSet.has(restaurant.cuisine.toLowerCase())) {
      score += 18;
      reasons.push(`${restaurant.cuisine} suits ${weather.meal_window}`);
    }

    const nameLower = dish.name.toLowerCase();
    const matchedKw = weather.boost_keywords.find((kw) => nameLower.includes(kw));
    if (matchedKw) {
      score += 25;
      reasons.push(
        weather.condition === "rain_storm"
          ? `Warm comfort pick for ${weather.condition_label}`
          : weather.condition === "heatwave"
            ? `Cooling, light pick for ${weather.condition_label}`
            : `Popular for ${weather.meal_window}`,
      );
    }

    const eta = calculateDeliveryEtaMins(dish.prepMinutes, user, restaurant).eta_mins;
    const rationale = reasons[0] ?? `Top-rated ${restaurant.cuisine} pick for ${weather.meal_window}`;

    scored.push({
      score,
      item: {
        dish_id: dish.id,
        dish_name: dish.name,
        restaurant_id: restaurant.id,
        restaurant_name: restaurant.name,
        cuisine: restaurant.cuisine,
        price: dish.price,
        veg_type: dish.vegType,
        jain_friendly: dish.jainFriendly,
        spice_level: dish.spiceLevel,
        rating: dish.rating,
        eta_mins: eta,
        rationale,
        prompt: `Order ${dish.name} from ${restaurant.name}`,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate by base dish name so the 3 chips feel diverse
  const picked: ContextualSuggestionItem[] = [];
  const seenBase = new Set<string>();
  for (const entry of scored) {
    const base = entry.item.dish_name.split("(")[0]?.trim().toLowerCase() ?? entry.item.dish_name;
    if (seenBase.has(base)) continue;
    seenBase.add(base);
    picked.push(entry.item);
    if (picked.length >= 3) break;
  }

  return {
    ok: true,
    data: {
      weather,
      suggestions: picked,
    },
    applied_guardrails: buildAppliedGuardrails(user, user.diet),
  };
}

export interface BuildSmartComboParams {
  max_budget: number;
  max_spice?: number;
  cuisine?: string;
  city?: string;
  diet_override?: string;
  max_eta_mins?: number;
  min_items?: number;
  max_items?: number;
  restaurant_id?: string;
  limit?: number;
}

export async function buildSmartCombo(
  user: SafeUser,
  params: BuildSmartComboParams,
): Promise<
  ServiceResult<{
    city: string;
    effective_diet: UserDiet;
    max_budget: number;
    max_spice: number | null;
    bundles: BuiltMealBundle[];
  }>
> {
  const db = getDb();
  const targetCity = normalizeCity(params.city) ?? user.city;
  const etaOrigin =
    targetCity === user.city ? { lat: user.lat, lng: user.lng } : getCityInfo(targetCity);
  const effectiveDiet = resolveEffectiveDiet(user.diet, params.diet_override);
  const warnings: string[] = [];

  if (params.diet_override && effectiveDiet !== params.diet_override.toLowerCase()) {
    warnings.push(
      `Kept stricter profile diet '${user.diet}' (query override cannot loosen dietary restrictions).`,
    );
  }

  const conditions = [eq(restaurants.isOpen, true)];
  if (params.restaurant_id?.trim()) {
    conditions.push(eq(restaurants.id, params.restaurant_id.trim()));
  } else {
    conditions.push(eq(restaurants.city, targetCity));
  }
  if (params.cuisine?.trim()) {
    conditions.push(ilike(restaurants.cuisine, `%${params.cuisine.trim()}%`));
  }

  const openRestaurants = await db
    .select()
    .from(restaurants)
    .where(and(...conditions))
    .orderBy(desc(restaurants.rating));

  if (openRestaurants.length === 0) {
    return {
      ok: false,
      status: 404,
      code: "NO_OPEN_RESTAURANTS",
      message: `No open restaurants matched in ${targetCity}${params.cuisine ? ` for ${params.cuisine}` : ""}.`,
      hint: "Try removing the cuisine filter or expanding the budget.",
    };
  }

  const restIds = openRestaurants.map((r) => r.id);
  const allDishes = await db
    .select()
    .from(dishes)
    .where(and(inArray(dishes.restaurantId, restIds), eq(dishes.isAvailable, true)));

  const dishesByRest = new Map<string, DishRow[]>();
  for (const d of allDishes) {
    const list = dishesByRest.get(d.restaurantId) ?? [];
    list.push(d);
    dishesByRest.set(d.restaurantId, list);
  }

  const bundles = buildMealBundles(
    openRestaurants.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      is_open: r.isOpen,
      lat: r.lat,
      lng: r.lng,
      delivery_fee: r.deliveryFee,
      packaging_fee: r.packagingFee,
      dishes: (dishesByRest.get(r.id) ?? []).map((d) => ({
        id: d.id,
        name: d.name,
        description: d.description,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        rating: d.rating,
        is_available: d.isAvailable,
      })),
    })),
    user,
    { diet: effectiveDiet, allergens: user.allergens },
    {
      max_budget: params.max_budget,
      max_spice: params.max_spice,
      max_eta_mins: params.max_eta_mins,
      min_items: params.min_items,
      max_items: params.max_items,
      limit: params.limit ?? 3,
    },
  );

  if (bundles.length === 0) {
    return {
      ok: false,
      status: 404,
      code: "NO_COMBO_FOUND",
      message: `Could not assemble a safe multi-item meal bundle under ₹${params.max_budget}${params.max_spice !== undefined ? ` with spice ≤ ${params.max_spice}` : ""}.`,
      hint: "Try raising max_budget or relaxing max_spice slightly.",
    };
  }

  return {
    ok: true,
    data: {
      city: targetCity,
      effective_diet: effectiveDiet,
      max_budget: params.max_budget,
      max_spice: params.max_spice ?? null,
      bundles,
    },
    warnings: warnings.length > 0 ? warnings : undefined,
    applied_guardrails: buildAppliedGuardrails(user, effectiveDiet),
  };
}

export interface FindDishSwapsParams {
  dish_id?: string;
  dish_query?: string;
  goal: SwapGoal;
  max_spice?: number;
  max_price?: number;
  same_restaurant_only?: boolean;
  limit?: number;
}

export async function findDishSwaps(
  user: SafeUser,
  params: FindDishSwapsParams,
): Promise<
  ServiceResult<{
    source_dish: {
      dish_id: string;
      restaurant_id: string;
      restaurant_name: string;
      cuisine: string;
      name: string;
      spice_level: number;
      price: number;
      prep_minutes: number;
    };
    goal: SwapGoal;
    swaps: SwapCandidate[];
  }>
> {
  const db = getDb();
  let sourceDishRow: { dish: DishRow; restaurant: RestaurantRow } | undefined;

  if (params.dish_id?.trim()) {
    const [row] = await db
      .select({ dish: dishes, restaurant: restaurants })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(eq(dishes.id, params.dish_id.trim()))
      .limit(1);
    sourceDishRow = row;
  } else {
    const cartView = await buildCartViewForUser(user);
    if (cartView.items.length === 0) {
      return {
        ok: false,
        status: 400,
        code: "EMPTY_CART",
        message: "No dish_id provided and your cart is currently empty.",
        hint: "Pass a dish_id or add an item to your cart before requesting swaps.",
      };
    }

    const q = params.dish_query?.trim().toLowerCase() ?? "";
    const matchedCartItem = q
      ? cartView.items.find((i) => i.name.toLowerCase().includes(q))
      : cartView.items[cartView.items.length - 1];

    if (!matchedCartItem) {
      return {
        ok: false,
        status: 404,
        code: "DISH_NOT_IN_CART",
        message: `Could not find '${params.dish_query}' in your current cart.`,
        hint: `Current cart items: ${cartView.items.map((i) => `${i.name} (${i.dish_id})`).join(", ")}.`,
      };
    }

    const [row] = await db
      .select({ dish: dishes, restaurant: restaurants })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(eq(dishes.id, matchedCartItem.dish_id))
      .limit(1);
    sourceDishRow = row;
  }

  if (!sourceDishRow) {
    return {
      ok: false,
      status: 404,
      code: "DISH_NOT_FOUND",
      message: `Dish '${params.dish_id ?? params.dish_query ?? ""}' was not found.`,
      hint: "Call view_cart or get_menu to pick a valid dish_id.",
    };
  }

  const cityRows = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(
      and(
        eq(restaurants.city, sourceDishRow.restaurant.city),
        eq(restaurants.isOpen, true),
        eq(dishes.isAvailable, true),
      ),
    );

  const swaps = findDishSwapCandidates(
    {
      id: sourceDishRow.dish.id,
      restaurant_id: sourceDishRow.restaurant.id,
      cuisine: sourceDishRow.restaurant.cuisine,
      name: sourceDishRow.dish.name,
      spice_level: sourceDishRow.dish.spiceLevel,
      price: sourceDishRow.dish.price,
      prep_minutes: sourceDishRow.dish.prepMinutes,
    },
    cityRows.map((r) => ({
      id: r.dish.id,
      restaurant_id: r.restaurant.id,
      restaurant_name: r.restaurant.name,
      cuisine: r.restaurant.cuisine,
      is_open: r.restaurant.isOpen,
      is_available: r.dish.isAvailable,
      name: r.dish.name,
      description: r.dish.description,
      veg_type: r.dish.vegType,
      jain_friendly: r.dish.jainFriendly,
      spice_level: r.dish.spiceLevel,
      allergens: r.dish.allergens,
      price: r.dish.price,
      prep_minutes: r.dish.prepMinutes,
      rating: r.dish.rating,
    })),
    user,
    {
      goal: params.goal,
      max_spice: params.max_spice,
      max_price: params.max_price,
      same_restaurant_only: params.same_restaurant_only,
      limit: params.limit ?? 5,
    },
  );

  return {
    ok: true,
    data: {
      source_dish: {
        dish_id: sourceDishRow.dish.id,
        restaurant_id: sourceDishRow.restaurant.id,
        restaurant_name: sourceDishRow.restaurant.name,
        cuisine: sourceDishRow.restaurant.cuisine,
        name: sourceDishRow.dish.name,
        spice_level: sourceDishRow.dish.spiceLevel,
        price: sourceDishRow.dish.price,
        prep_minutes: sourceDishRow.dish.prepMinutes,
      },
      goal: params.goal,
      swaps,
    },
    warnings:
      swaps.length === 0
        ? [`No safe ${params.goal.replace("_", " ")} swap found for ${sourceDishRow.dish.name}.`]
        : undefined,
    applied_guardrails: buildAppliedGuardrails(user, user.diet),
  };
}

export interface CityAllergyImpactData {
  city: string;
  allergens: string[];
  allergic_ingredients: Array<{
    id: string;
    label: string;
    keywords: string[];
  }>;
  total_restaurants: number;
  total_dishes: number;
  affected_restaurant_count: number;
  blocked_by_allergy_count: number;
  safe_dishes_count: number;
  blocked_dishes: Array<{
    dish_id: string;
    name: string;
    restaurant_id: string;
    restaurant_name: string;
    matched_allergens: string[];
    matched_evidence: string[];
  }>;
}

export async function getCityAllergyImpact(params: {
  city: string;
  diet: UserDiet;
  allergens: readonly string[];
}): Promise<CityAllergyImpactData> {
  const db = getDb();
  const city = getCityInfo(params.city).name;
  const normalizedAllergens = normalizeUserAllergens(params.allergens);
  const allergicIngredients = normalizedAllergens.map((id) => ({
    id,
    label: id.replace(/_/g, " "),
    keywords: getExpandedAllergenKeywords(id),
  }));

  const cityRests = await db
    .select({ id: restaurants.id, name: restaurants.name })
    .from(restaurants)
    .where(eq(restaurants.city, city));

  if (cityRests.length === 0) {
    return {
      city,
      allergens: normalizedAllergens,
      allergic_ingredients: allergicIngredients,
      total_restaurants: 0,
      total_dishes: 0,
      affected_restaurant_count: 0,
      blocked_by_allergy_count: 0,
      safe_dishes_count: 0,
      blocked_dishes: [],
    };
  }

  const restIds = cityRests.map((r) => r.id);
  const restNameMap = new Map(cityRests.map((r) => [r.id, r.name]));
  const cityDishes = await db
    .select({
      id: dishes.id,
      restaurantId: dishes.restaurantId,
      name: dishes.name,
      description: dishes.description,
      vegType: dishes.vegType,
      jainFriendly: dishes.jainFriendly,
      allergens: dishes.allergens,
    })
    .from(dishes)
    .where(inArray(dishes.restaurantId, restIds));

  const affectedRestIds = new Set<string>();
  let blockedByAllergyCount = 0;
  let safeDishesCount = 0;
  const blockedDishes: CityAllergyImpactData["blocked_dishes"] = [];

  for (const d of cityDishes) {
    const allergenCheck = checkDishAllergens(d, normalizedAllergens);
    if (!allergenCheck.ok) {
      blockedByAllergyCount += 1;
      affectedRestIds.add(d.restaurantId);
      blockedDishes.push({
        dish_id: d.id,
        name: d.name,
        restaurant_id: d.restaurantId,
        restaurant_name: restNameMap.get(d.restaurantId) ?? "Kitchen",
        matched_allergens: allergenCheck.matchedAllergens,
        matched_evidence: allergenCheck.matchedEvidence,
      });
      continue;
    }

    const safety = checkDishSafety(d, {
      diet: params.diet,
      allergens: normalizedAllergens,
    });
    if (safety.ok) {
      safeDishesCount += 1;
    }
  }

  blockedDishes.sort((a, b) => {
    const rCmp = a.restaurant_name.localeCompare(b.restaurant_name);
    if (rCmp !== 0) return rCmp;
    return a.name.localeCompare(b.name);
  });

  return {
    city,
    allergens: normalizedAllergens,
    allergic_ingredients: allergicIngredients,
    total_restaurants: cityRests.length,
    total_dishes: cityDishes.length,
    affected_restaurant_count: affectedRestIds.size,
    blocked_by_allergy_count: blockedByAllergyCount,
    safe_dishes_count: safeDishesCount,
    blocked_dishes: blockedDishes.slice(0, 25),
  };
}
