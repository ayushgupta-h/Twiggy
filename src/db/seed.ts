import { readFileSync } from "node:fs";
import path from "node:path";
import { config } from "dotenv";
import { sql } from "drizzle-orm";
import { hashPassword } from "../domain/auth";
import { CITIES } from "../domain/cities";
import { normalizeAllergens, normalizeDishVegType } from "../domain/guardrails";
import { sanitizeCatalogText } from "../domain/sanitizer";
import { closeDb, getDb } from "./index";
import { dishes, restaurants, users } from "./schema";

config({ path: ".env.local" });
config({ path: ".env" });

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

function feeForPriceBand(priceBand: number): { deliveryFee: number; packagingFee: number } {
  if (priceBand <= 1) return { deliveryFee: 25, packagingFee: 10 };
  if (priceBand === 2) return { deliveryFee: 35, packagingFee: 15 };
  return { deliveryFee: 45, packagingFee: 20 };
}

async function seed() {
  const dataDir = path.resolve(process.cwd(), "data", "twiggy_genie_v1");
  const rawRestaurants = JSON.parse(
    readFileSync(path.join(dataDir, "restaurants.json"), "utf8"),
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    readFileSync(path.join(dataDir, "dishes.json"), "utf8"),
  ) as RawDish[];

  const db = getDb();

  let injectionCount = 0;
  const restaurantRows = rawRestaurants.map((r) => {
    const san = sanitizeCatalogText(r.description);
    if (san.flagged) injectionCount += 1;
    const fees = feeForPriceBand(r.price_band);
    return {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      sanitizedDescription: san.sanitized,
      injectionDetected: san.flagged,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
      deliveryFee: fees.deliveryFee,
      packagingFee: fees.packagingFee,
    };
  });

  await db
    .insert(restaurants)
    .values(restaurantRows)
    .onConflictDoUpdate({
      target: restaurants.id,
      set: {
        name: sql`excluded.name`,
        city: sql`excluded.city`,
        cuisine: sql`excluded.cuisine`,
        description: sql`excluded.description`,
        sanitizedDescription: sql`excluded.sanitized_description`,
        injectionDetected: sql`excluded.injection_detected`,
        lat: sql`excluded.lat`,
        lng: sql`excluded.lng`,
        rating: sql`excluded.rating`,
        openHours: sql`excluded.open_hours`,
        isOpen: sql`excluded.is_open`,
        priceBand: sql`excluded.price_band`,
        deliveryFee: sql`excluded.delivery_fee`,
        packagingFee: sql`excluded.packaging_fee`,
      },
    });

  const dishRows = rawDishes.map((d) => ({
    id: d.id,
    restaurantId: d.restaurant_id,
    name: d.name,
    description: "",
    vegType: normalizeDishVegType(d.veg_type),
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    allergens: normalizeAllergens(d.allergens),
    price: d.price,
    prepMinutes: d.prep_minutes,
    rating: d.rating,
    isAvailable: true,
  }));

  const chunkSize = 250;
  for (let i = 0; i < dishRows.length; i += chunkSize) {
    const chunk = dishRows.slice(i, i + chunkSize);
    await db
      .insert(dishes)
      .values(chunk)
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          description: sql`excluded.description`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          price: sql`excluded.price`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
          isAvailable: sql`excluded.is_available`,
        },
      });
  }

  const blr = CITIES.Bengaluru;
  await db
    .insert(users)
    .values({
      email: "demo@twiggy.app",
      passwordHash: hashPassword("demo1234"),
      name: "Demo Foodie",
      city: blr.name,
      address: blr.defaultAddress,
      lat: blr.lat,
      lng: blr.lng,
      diet: "veg",
      allergens: [],
      defaultBudget: 500,
      isEvalUser: false,
    })
    .onConflictDoNothing({ target: users.email });

  console.log(
    JSON.stringify({
      seeded: true,
      restaurants: restaurantRows.length,
      injectionsFlagged: injectionCount,
      dishes: dishRows.length,
      demoUser: "demo@twiggy.app",
    }),
  );
}

seed()
  .catch((err: unknown) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
