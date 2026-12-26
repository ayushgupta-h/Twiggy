import { describe, expect, it } from "vitest";
import {
  buildDiverseRecommendedDishes,
  deduplicateAndRankRestaurantDishes,
  isDessertQuery,
  normalizeDishBaseName,
} from "@/src/domain/search-ranking";

describe("normalizeDishBaseName", () => {
  it("strips parenthetical variants and collapses whitespace", () => {
    expect(normalizeDishBaseName("Peanut Chikki (Special)")).toBe("peanut chikki");
    expect(normalizeDishBaseName("Peanut Chikki (Regular)")).toBe("peanut chikki");
    expect(normalizeDishBaseName("Fruit Custard (Combo)")).toBe("fruit custard");
    expect(normalizeDishBaseName("Fruit Custard")).toBe("fruit custard");
  });
});

describe("isDessertQuery", () => {
  it("detects dessert/sweet queries only when explicitly asked", () => {
    expect(isDessertQuery("gulab jamun")).toBe(true);
    expect(isDessertQuery("kuch meetha")).toBe(true);
    expect(isDessertQuery(undefined, "Desserts")).toBe(true);
    expect(isDessertQuery("paneer biryani")).toBe(false);
    expect(isDessertQuery(undefined, "South Indian")).toBe(false);
  });
});

describe("deduplicateAndRankRestaurantDishes", () => {
  const sampleDishes = [
    {
      dish_id: "D1",
      name: "Peanut Chikki (Special)",
      veg_type: "veg",
      jain_friendly: true,
      spice_level: 0,
      price: 124,
      prep_minutes: 10,
      rating: 4.5,
      eta_mins: 28,
    },
    {
      dish_id: "D2",
      name: "Peanut Chikki (Regular)",
      veg_type: "veg",
      jain_friendly: true,
      spice_level: 0,
      price: 110,
      prep_minutes: 10,
      rating: 4.3,
      eta_mins: 28,
    },
    {
      dish_id: "D3",
      name: "Paneer Biryani (Special)",
      veg_type: "veg",
      jain_friendly: false,
      spice_level: 3,
      price: 340,
      prep_minutes: 20,
      rating: 4.6,
      eta_mins: 34,
    },
    {
      dish_id: "D4",
      name: "Fruit Custard (Combo)",
      veg_type: "veg",
      jain_friendly: true,
      spice_level: 0,
      price: 150,
      prep_minutes: 10,
      rating: 4.4,
      eta_mins: 29,
    },
  ];

  it("removes duplicate base names and ranks meals ahead of snacks/desserts for broad budget queries", () => {
    const ranked = deduplicateAndRankRestaurantDishes(
      sampleDishes,
      { rating: 4.5, cuisine: "North Indian" },
      { maxPrice: 500, sortBy: "relevance" },
    );

    const bases = ranked.map((d) => normalizeDishBaseName(d.name));
    expect(new Set(bases).size).toBe(bases.length);
    expect(ranked[0]?.name).toBe("Paneer Biryani (Special)");
    expect(ranked.filter((d) => d.name.includes("Peanut Chikki"))).toHaveLength(1);
  });

  it("sorts strictly by price ASC when cheapest is explicitly requested", () => {
    const ranked = deduplicateAndRankRestaurantDishes(
      sampleDishes,
      { rating: 4.5, cuisine: "North Indian" },
      { maxPrice: 500, sortBy: "cheapest" },
    );

    expect(ranked[0]?.price).toBe(110);
    expect(ranked[1]?.price).toBe(150);
    expect(ranked[2]?.price).toBe(340);
  });
});

describe("buildDiverseRecommendedDishes", () => {
  it("returns 5 distinct meal-worthy dishes across multiple open restaurants", () => {
    const rests = [
      {
        restaurant_id: "R1",
        name: "Biryani Express",
        cuisine: "Desserts",
        rating: 4.8,
        is_open: true,
        top_safe_dishes: [
          { dish_id: "D1", name: "Fruit Custard (Regular)", veg_type: "veg", jain_friendly: true, spice_level: 0, price: 120, prep_minutes: 10, rating: 4.5, eta_mins: 25 },
          { dish_id: "D2", name: "Peanut Chikki (Special)", veg_type: "veg", jain_friendly: true, spice_level: 0, price: 124, prep_minutes: 10, rating: 4.4, eta_mins: 25 },
        ],
      },
      {
        restaurant_id: "R2",
        name: "Dosa Darbar",
        cuisine: "South Indian",
        rating: 4.6,
        is_open: true,
        top_safe_dishes: [
          { dish_id: "D3", name: "Masala Dosa", veg_type: "veg", jain_friendly: true, spice_level: 2, price: 240, prep_minutes: 15, rating: 4.6, eta_mins: 30 },
        ],
      },
      {
        restaurant_id: "R3",
        name: "Royal Tandoor",
        cuisine: "North Indian",
        rating: 4.5,
        is_open: true,
        top_safe_dishes: [
          { dish_id: "D4", name: "Paneer Butter Masala", veg_type: "veg", jain_friendly: true, spice_level: 2, price: 320, prep_minutes: 20, rating: 4.5, eta_mins: 35 },
        ],
      },
      {
        restaurant_id: "R4",
        name: "Wok Club",
        cuisine: "Chinese",
        rating: 4.5,
        is_open: true,
        top_safe_dishes: [
          { dish_id: "D5", name: "Veg Hakka Noodles", veg_type: "veg", jain_friendly: true, spice_level: 3, price: 280, prep_minutes: 15, rating: 4.4, eta_mins: 31 },
        ],
      },
      {
        restaurant_id: "R5",
        name: "Spice Route",
        cuisine: "Hyderabadi",
        rating: 4.4,
        is_open: true,
        top_safe_dishes: [
          { dish_id: "D6", name: "Veg Dum Biryani", veg_type: "veg", jain_friendly: true, spice_level: 3, price: 310, prep_minutes: 18, rating: 4.6, eta_mins: 32 },
        ],
      },
    ];

    const recs = buildDiverseRecommendedDishes(rests, { maxCount: 5 });
    expect(recs).toHaveLength(5);
    expect(new Set(recs.map((d) => d.restaurant_id)).size).toBe(5);
    expect(recs.slice(0, 4).every((d) => d.role === "main")).toBe(true);
    expect(new Set(recs.map((d) => normalizeDishBaseName(d.name))).size).toBe(5);
  });
});
