import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export interface PricingSnapshot {
  items_subtotal: number;
  packaging_fee: number;
  delivery_fee: number;
  taxes: number;
  grand_total: number;
  currency: "INR";
  items: Array<{
    dish_id: string;
    name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
    special_instructions: string | null;
  }>;
}

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    firebaseUid: text("firebase_uid"),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    name: text("name").notNull(),
    city: text("city").notNull().default("Bengaluru"),
    address: text("address").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    diet: text("diet").notNull().default("veg"),
    allergens: text("allergens")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    defaultBudget: integer("default_budget").notNull().default(500),
    isEvalUser: boolean("is_eval_user").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("users_email_unique_idx").on(table.email),
    uniqueIndex("users_firebase_uid_unique_idx").on(table.firebaseUid),
    index("users_city_idx").on(table.city),
    check("users_diet_check", sql`${table.diet} in ('veg', 'jain', 'eggetarian', 'nonveg')`),
    check("users_default_budget_check", sql`${table.defaultBudget} >= 0`),
  ],
);

export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    scopes: text("scopes")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("api_tokens_token_hash_unique_idx").on(table.tokenHash),
    index("api_tokens_user_id_idx").on(table.userId),
    index("api_tokens_expires_at_idx").on(table.expiresAt),
  ],
);

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description: text("description").notNull(),
    sanitizedDescription: text("sanitized_description").notNull(),
    injectionDetected: boolean("injection_detected").notNull().default(false),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull().default(true),
    priceBand: integer("price_band").notNull(),
    deliveryFee: integer("delivery_fee").notNull().default(35),
    packagingFee: integer("packaging_fee").notNull().default(15),
  },
  (table) => [
    index("restaurants_city_open_idx").on(table.city, table.isOpen),
    index("restaurants_cuisine_idx").on(table.cuisine),
    index("restaurants_rating_idx").on(table.rating),
    check("restaurants_price_band_check", sql`${table.priceBand} between 1 and 4`),
  ],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    vegType: text("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull().default(false),
    spiceLevel: integer("spice_level").notNull().default(0),
    allergens: text("allergens")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
    isAvailable: boolean("is_available").notNull().default(true),
  },
  (table) => [
    index("dishes_restaurant_id_idx").on(table.restaurantId),
    index("dishes_veg_jain_idx").on(table.vegType, table.jainFriendly),
    index("dishes_price_idx").on(table.price),
    index("dishes_spice_level_idx").on(table.spiceLevel),
    check("dishes_veg_type_check", sql`${table.vegType} in ('veg', 'egg', 'nonveg')`),
    // Dataset actually contains spice_level 0..5 (430 dishes have 0) despite README saying 1..5
    check("dishes_spice_level_check", sql`${table.spiceLevel} between 0 and 5`),
    check("dishes_price_check", sql`${table.price} >= 0`),
    check("dishes_prep_minutes_check", sql`${table.prepMinutes} >= 0`),
  ],
);

export const carts = pgTable(
  "carts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("carts_user_id_unique_idx").on(table.userId),
    index("carts_restaurant_id_idx").on(table.restaurantId),
  ],
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    specialInstructions: text("special_instructions"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("cart_items_cart_dish_unique_idx").on(table.cartId, table.dishId),
    index("cart_items_cart_id_idx").on(table.cartId),
    index("cart_items_dish_id_idx").on(table.dishId),
    check("cart_items_quantity_check", sql`${table.quantity} > 0`),
  ],
);

export const orderConfirmations = pgTable(
  "order_confirmations",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cartId: uuid("cart_id").references(() => carts.id, { onDelete: "set null" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "restrict" }),
    groupSessionId: uuid("group_session_id"),
    cartHash: text("cart_hash").notNull(),
    pricingSnapshot: jsonb("pricing_snapshot").$type<PricingSnapshot>().notNull(),
    grandTotal: integer("grand_total").notNull(),
    requiresHighValueAck: boolean("requires_high_value_ack").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("order_confirmations_user_id_idx").on(table.userId),
    index("order_confirmations_restaurant_id_idx").on(table.restaurantId),
    index("order_confirmations_cart_id_idx").on(table.cartId),
    index("order_confirmations_expires_at_idx").on(table.expiresAt),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderCode: text("order_code").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "restrict" }),
    confirmationId: text("confirmation_id")
      .notNull()
      .references(() => orderConfirmations.id, { onDelete: "restrict" }),
    groupSessionId: uuid("group_session_id"),
    status: text("status").notNull().default("PLACED"),
    itemsSubtotal: integer("items_subtotal").notNull(),
    packagingFee: integer("packaging_fee").notNull(),
    deliveryFee: integer("delivery_fee").notNull(),
    taxes: integer("taxes").notNull(),
    grandTotal: integer("grand_total").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    deliveryAddress: text("delivery_address").notNull(),
    cancelReason: text("cancel_reason"),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    preparingAt: timestamp("preparing_at", { withTimezone: true }),
    outForDeliveryAt: timestamp("out_for_delivery_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("orders_order_code_unique_idx").on(table.orderCode),
    uniqueIndex("orders_confirmation_id_unique_idx").on(table.confirmationId),
    index("orders_user_id_placed_at_idx").on(table.userId, table.placedAt),
    index("orders_restaurant_id_idx").on(table.restaurantId),
    check(
      "orders_status_check",
      sql`${table.status} in ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')`,
    ),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "restrict" }),
    dishName: text("dish_name").notNull(),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
    lineTotal: integer("line_total").notNull(),
    specialInstructions: text("special_instructions"),
    addedBy: text("added_by"),
  },
  (table) => [
    index("order_items_order_id_idx").on(table.orderId),
    index("order_items_dish_id_idx").on(table.dishId),
    check("order_items_quantity_check", sql`${table.quantity} > 0`),
  ],
);

export const groupSessions = pgTable(
  "group_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    shareCode: text("share_code").notNull(),
    hostUserId: uuid("host_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("OPEN"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("group_sessions_share_code_unique_idx").on(table.shareCode),
    index("group_sessions_host_user_id_idx").on(table.hostUserId),
    index("group_sessions_restaurant_id_idx").on(table.restaurantId),
    check("group_sessions_status_check", sql`${table.status} in ('OPEN', 'LOCKED', 'ORDERED')`),
  ],
);

export const groupParticipants = pgTable(
  "group_participants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => groupSessions.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    displayName: text("display_name").notNull(),
    diet: text("diet").notNull().default("veg"),
    allergens: text("allergens")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    guestTokenHash: text("guest_token_hash"),
    isHost: boolean("is_host").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("group_participants_session_id_idx").on(table.sessionId),
    index("group_participants_user_id_idx").on(table.userId),
    uniqueIndex("group_participants_guest_token_hash_idx").on(table.guestTokenHash),
    check(
      "group_participants_diet_check",
      sql`${table.diet} in ('veg', 'jain', 'eggetarian', 'nonveg')`,
    ),
  ],
);

export const groupCartItems = pgTable(
  "group_cart_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => groupSessions.id, { onDelete: "cascade" }),
    participantId: uuid("participant_id")
      .notNull()
      .references(() => groupParticipants.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    specialInstructions: text("special_instructions"),
    addedBy: text("added_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("group_cart_items_session_id_idx").on(table.sessionId),
    index("group_cart_items_participant_id_idx").on(table.participantId),
    index("group_cart_items_dish_id_idx").on(table.dishId),
    uniqueIndex("group_cart_items_participant_dish_unique_idx").on(
      table.participantId,
      table.dishId,
    ),
    check("group_cart_items_quantity_check", sql`${table.quantity} > 0`),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type RestaurantRow = typeof restaurants.$inferSelect;
export type DishRow = typeof dishes.$inferSelect;
export type CartRow = typeof carts.$inferSelect;
export type CartItemRow = typeof cartItems.$inferSelect;
export type OrderConfirmationRow = typeof orderConfirmations.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;
export type OrderItemRow = typeof orderItems.$inferSelect;
export type GroupSessionRow = typeof groupSessions.$inferSelect;
export type GroupParticipantRow = typeof groupParticipants.$inferSelect;
export type GroupCartItemRow = typeof groupCartItems.$inferSelect;
