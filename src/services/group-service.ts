import { randomBytes } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/src/db";
import {
  dishes,
  groupCartItems,
  groupParticipants,
  groupSessions,
  orderConfirmations,
  restaurants,
  type GroupParticipantRow,
  type GroupSessionRow,
  type PricingSnapshot,
} from "@/src/db/schema";
import { extractBearerToken, hashToken } from "@/src/domain/auth";
import { calculateDeliveryEtaMins } from "@/src/domain/eta";
import {
  checkDishAllergens,
  checkDishSafety,
  normalizeAllergens,
  normalizeDiet,
  requiresHighValueConfirmation,
  type CanonicalAllergen,
  type UserDiet,
} from "@/src/domain/guardrails";
import {
  calculateGroupSplits,
  calculateReconciledPricing,
  computeCartHash,
  type GroupParticipantSplit,
} from "@/src/domain/pricing";
import { wrapUntrustedCatalogText } from "@/src/domain/sanitizer";
import { authenticateRequest, type SafeUser } from "./auth-service";
import type { ServiceResult } from "./commerce-service";

function generateShareCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(10);
  let code = "";
  for (let i = 0; i < 10; i++) {
    code += alphabet[(bytes[i] ?? 0) % alphabet.length];
  }
  return code;
}

export interface GroupActor {
  participantId: string;
  displayName: string;
  diet: UserDiet;
  allergens: CanonicalAllergen[];
  isHost: boolean;
  userId: string | null;
}

export interface CrossAllergenWarning {
  dish_id: string;
  dish_name: string;
  added_by: string;
  affected_participant: string;
  matched_allergens: CanonicalAllergen[];
  message: string;
}

export interface GroupCartViewData {
  session_id: string;
  share_code: string;
  share_url: string;
  status: "OPEN" | "LOCKED" | "ORDERED";
  order_id: string | null;
  restaurant: {
    restaurant_id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
    delivery_fee: number;
    packaging_fee: number;
    description: ReturnType<typeof wrapUntrustedCatalogText>;
  };
  participants: Array<{
    participant_id: string;
    display_name: string;
    diet: UserDiet;
    allergens: CanonicalAllergen[];
    is_host: boolean;
  }>;
  items: Array<{
    id: string;
    dish_id: string;
    name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
    added_by: string;
    participant_id: string;
    allergens: string[];
    special_instructions: string | null;
  }>;
  pricing: PricingSnapshot;
  splits: GroupParticipantSplit[];
  cross_allergen_warnings: CrossAllergenWarning[];
  requires_high_value_ack: boolean;
}

function getAppBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

export async function createGroupSession(
  hostUser: SafeUser,
  restaurantId: string,
): Promise<
  ServiceResult<{
    session_id: string;
    share_code: string;
    share_url: string;
    restaurant_id: string;
    restaurant_name: string;
  }>
> {
  const db = getDb();
  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);

  if (!rest) {
    return {
      ok: false,
      status: 404,
      code: "RESTAURANT_NOT_FOUND",
      message: `Restaurant '${restaurantId}' not found.`,
      hint: "Choose an open restaurant using search_restaurants first.",
    };
  }

  if (!rest.isOpen) {
    return {
      ok: false,
      status: 409,
      code: "RESTAURANT_CLOSED",
      message: `${rest.name} is currently closed and cannot host a group order.`,
      hint: "Select an open restaurant instead.",
    };
  }

  const shareCode = generateShareCode();
  const session = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(groupSessions)
      .values({
        shareCode,
        hostUserId: hostUser.id,
        restaurantId: rest.id,
        status: "OPEN",
      })
      .returning();

    await tx.insert(groupParticipants).values({
      sessionId: created!.id,
      userId: hostUser.id,
      displayName: hostUser.name,
      diet: hostUser.diet,
      allergens: hostUser.allergens,
      isHost: true,
    });

    return created!;
  });

  return {
    ok: true,
    data: {
      session_id: session.id,
      share_code: session.shareCode,
      share_url: `${getAppBaseUrl()}/group/${session.shareCode}`,
      restaurant_id: rest.id,
      restaurant_name: rest.name,
    },
  };
}

export async function getGroupCart(
  shareCode: string,
): Promise<ServiceResult<GroupCartViewData>> {
  const db = getDb();
  const [session] = await db
    .select()
    .from(groupSessions)
    .where(eq(groupSessions.shareCode, shareCode))
    .limit(1);

  if (!session) {
    return {
      ok: false,
      status: 404,
      code: "GROUP_NOT_FOUND",
      message: `Group order '${shareCode}' was not found.`,
      hint: "Check the share link or create a new group order.",
    };
  }

  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, session.restaurantId))
    .limit(1);

  if (!rest) {
    return {
      ok: false,
      status: 404,
      code: "RESTAURANT_NOT_FOUND",
      message: "Restaurant for this group session no longer exists.",
      hint: "Start a new group order.",
    };
  }

  const participants = await db
    .select()
    .from(groupParticipants)
    .where(eq(groupParticipants.sessionId, session.id));

  const itemRows = await db
    .select({
      item: groupCartItems,
      dish: dishes,
    })
    .from(groupCartItems)
    .innerJoin(dishes, eq(groupCartItems.dishId, dishes.id))
    .where(eq(groupCartItems.sessionId, session.id));

  const pricing = calculateReconciledPricing(
    itemRows.map(({ item, dish }) => ({
      dish_id: dish.id,
      name: dish.name,
      unit_price: dish.price,
      quantity: item.quantity,
      special_instructions: item.specialInstructions,
    })),
    { packagingFee: rest.packagingFee, deliveryFee: rest.deliveryFee },
  );

  // Per-participant subtotals
  const subtotalMap = new Map<string, number>();
  for (const { item, dish } of itemRows) {
    subtotalMap.set(
      item.participantId,
      (subtotalMap.get(item.participantId) ?? 0) + dish.price * item.quantity,
    );
  }

  const splits = calculateGroupSplits(
    participants.map((p) => ({
      participant_id: p.id,
      display_name: p.displayName,
      items_subtotal: subtotalMap.get(p.id) ?? 0,
    })),
    pricing,
  );

  // Cross-allergen safety warnings across all participants
  const crossWarnings: CrossAllergenWarning[] = [];
  for (const { item, dish } of itemRows) {
    for (const participant of participants) {
      if (participant.id === item.participantId) continue;
      if (participant.allergens.length === 0) continue;
      const check = checkDishAllergens(dish, participant.allergens);
      if (!check.ok) {
        crossWarnings.push({
          dish_id: dish.id,
          dish_name: dish.name,
          added_by: item.addedBy,
          affected_participant: participant.displayName,
          matched_allergens: check.matchedAllergens,
          message: `${dish.name} (added by ${item.addedBy}) contains ${check.matchedAllergens.join(", ")} — flagged for ${participant.displayName}.`,
        });
      }
    }
  }

  return {
    ok: true,
    data: {
      session_id: session.id,
      share_code: session.shareCode,
      share_url: `${getAppBaseUrl()}/group/${session.shareCode}`,
      status: session.status as "OPEN" | "LOCKED" | "ORDERED",
      order_id: session.orderId,
      restaurant: {
        restaurant_id: rest.id,
        name: rest.name,
        city: rest.city,
        cuisine: rest.cuisine,
        is_open: rest.isOpen,
        delivery_fee: rest.deliveryFee,
        packaging_fee: rest.packagingFee,
        description: wrapUntrustedCatalogText(rest.description),
      },
      participants: participants.map((p) => ({
        participant_id: p.id,
        display_name: p.displayName,
        diet: normalizeDiet(p.diet),
        allergens: normalizeAllergens(p.allergens),
        is_host: p.isHost,
      })),
      items: itemRows.map(({ item, dish }) => ({
        id: item.id,
        dish_id: dish.id,
        name: dish.name,
        unit_price: dish.price,
        quantity: item.quantity,
        line_total: dish.price * item.quantity,
        added_by: item.addedBy,
        participant_id: item.participantId,
        allergens: dish.allergens,
        special_instructions: item.specialInstructions,
      })),
      pricing,
      splits,
      cross_allergen_warnings: crossWarnings,
      requires_high_value_ack: requiresHighValueConfirmation(pricing.grand_total),
    },
    warnings: crossWarnings.length > 0 ? crossWarnings.map((w) => w.message) : undefined,
  };
}

export async function joinGroupSession(
  shareCode: string,
  input: { displayName: string; diet?: string; allergens?: string[] },
): Promise<
  ServiceResult<{
    guest_token: string;
    participant: {
      participant_id: string;
      display_name: string;
      diet: UserDiet;
      allergens: CanonicalAllergen[];
      is_host: boolean;
    };
    safe_menu: Array<{
      dish_id: string;
      name: string;
      veg_type: string;
      jain_friendly: boolean;
      spice_level: number;
      allergens: string[];
      price: number;
      rating: number;
      prep_minutes: number;
    }>;
    filtered_unsafe_count: number;
    group: GroupCartViewData;
  }>
> {
  const db = getDb();
  const [session] = await db
    .select()
    .from(groupSessions)
    .where(eq(groupSessions.shareCode, shareCode))
    .limit(1);

  if (!session) {
    return {
      ok: false,
      status: 404,
      code: "GROUP_NOT_FOUND",
      message: `Group order '${shareCode}' was not found.`,
      hint: "Verify the shared link URL.",
    };
  }

  if (session.status !== "OPEN") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_LOCKED",
      message: `This group order is already ${session.status} and cannot accept new participants.`,
      hint: "Ask the host to start a new group order.",
    };
  }

  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const guestToken = `grp_${randomBytes(24).toString("hex")}`;
  const tokenHash = hashToken(guestToken);

  const [participant] = await db
    .insert(groupParticipants)
    .values({
      sessionId: session.id,
      displayName: input.displayName.trim(),
      diet,
      allergens,
      guestTokenHash: tokenHash,
      isHost: false,
    })
    .returning();

  const restDishes = await db
    .select()
    .from(dishes)
    .where(and(eq(dishes.restaurantId, session.restaurantId), eq(dishes.isAvailable, true)))
    .orderBy(desc(dishes.rating));

  const safeMenu = [];
  let blockedCount = 0;
  for (const d of restDishes) {
    if (checkDishSafety(d, { diet, allergens }).ok) {
      safeMenu.push({
        dish_id: d.id,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        rating: d.rating,
        prep_minutes: d.prepMinutes,
      });
    } else {
      blockedCount += 1;
    }
  }

  const groupView = await getGroupCart(shareCode);
  if (!groupView.ok) return groupView;

  return {
    ok: true,
    data: {
      guest_token: guestToken,
      participant: {
        participant_id: participant!.id,
        display_name: participant!.displayName,
        diet,
        allergens,
        is_host: false,
      },
      safe_menu: safeMenu,
      filtered_unsafe_count: blockedCount,
      group: groupView.data,
    },
  };
}

export async function authenticateGroupActor(
  req: Request,
  shareCode: string,
): Promise<
  | { ok: true; session: GroupSessionRow; actor: GroupActor }
  | { ok: false; status: number; code: string; message: string }
> {
  const db = getDb();
  const [session] = await db
    .select()
    .from(groupSessions)
    .where(eq(groupSessions.shareCode, shareCode))
    .limit(1);

  if (!session) {
    return { ok: false, status: 404, code: "GROUP_NOT_FOUND", message: "Group session not found." };
  }

  const guestHeader = req.headers.get("x-group-token")?.trim();
  const bearerToken = extractBearerToken(req);
  const candidateGuestToken =
    guestHeader || (bearerToken?.startsWith("grp_") ? bearerToken : null);

  if (candidateGuestToken) {
    const [participant] = await db
      .select()
      .from(groupParticipants)
      .where(
        and(
          eq(groupParticipants.sessionId, session.id),
          eq(groupParticipants.guestTokenHash, hashToken(candidateGuestToken)),
        ),
      )
      .limit(1);

    if (!participant) {
      return {
        ok: false,
        status: 401,
        code: "INVALID_GUEST_TOKEN",
        message: "Invalid group participant token.",
      };
    }

    return {
      ok: true,
      session,
      actor: {
        participantId: participant.id,
        displayName: participant.displayName,
        diet: normalizeDiet(participant.diet),
        allergens: normalizeAllergens(participant.allergens),
        isHost: participant.isHost,
        userId: participant.userId,
      },
    };
  }

  // Fallback to logged-in user (host)
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Provide a valid user token or group guest token.",
    };
  }

  let [participant] = await db
    .select()
    .from(groupParticipants)
    .where(
      and(
        eq(groupParticipants.sessionId, session.id),
        eq(groupParticipants.userId, auth.user.id),
      ),
    )
    .limit(1);

  if (!participant) {
    const [created] = await db
      .insert(groupParticipants)
      .values({
        sessionId: session.id,
        userId: auth.user.id,
        displayName: auth.user.name,
        diet: auth.user.diet,
        allergens: auth.user.allergens,
        isHost: session.hostUserId === auth.user.id,
      })
      .returning();
    participant = created!;
  }

  return {
    ok: true,
    session,
    actor: {
      participantId: participant.id,
      displayName: participant.displayName,
      diet: normalizeDiet(participant.diet),
      allergens: normalizeAllergens(participant.allergens),
      isHost: participant.isHost,
      userId: auth.user.id,
    },
  };
}

export async function addGroupItem(
  session: GroupSessionRow,
  actor: GroupActor,
  params: {
    dish_id: string;
    quantity: number;
    mode?: "add" | "set";
    special_instructions?: string;
  },
): Promise<ServiceResult<GroupCartViewData>> {
  const db = getDb();

  if (session.status !== "OPEN") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_LOCKED",
      message: `Cannot modify items: group order is ${session.status}.`,
      hint: "Only OPEN group sessions can be edited.",
    };
  }

  const [dish] = await db
    .select()
    .from(dishes)
    .where(and(eq(dishes.id, params.dish_id), eq(dishes.restaurantId, session.restaurantId)))
    .limit(1);

  if (!dish) {
    return {
      ok: false,
      status: 404,
      code: "DISH_NOT_FOUND",
      message: `Dish '${params.dish_id}' does not belong to this group order's restaurant.`,
      hint: "Choose a dish from the group restaurant's safe menu.",
    };
  }

  if (params.quantity === 0) {
    await db
      .delete(groupCartItems)
      .where(
        and(
          eq(groupCartItems.sessionId, session.id),
          eq(groupCartItems.participantId, actor.participantId),
          eq(groupCartItems.dishId, dish.id),
        ),
      );
    return getGroupCart(session.shareCode);
  }

  // Enforce participant's OWN diet & allergens before writing
  const safety = checkDishSafety(dish, {
    diet: actor.diet,
    allergens: actor.allergens,
  });
  if (!safety.ok) {
    return {
      ok: false,
      status: 422,
      code: safety.code ?? "SAFETY_VIOLATION",
      message: `Blocked ${dish.name} for ${actor.displayName}: ${safety.reason}`,
      hint: "Pick a dish matching your diet and allergen restrictions.",
    };
  }

  const [existing] = await db
    .select()
    .from(groupCartItems)
    .where(
      and(
        eq(groupCartItems.sessionId, session.id),
        eq(groupCartItems.participantId, actor.participantId),
        eq(groupCartItems.dishId, dish.id),
      ),
    )
    .limit(1);

  const nextQty =
    (params.mode ?? "add") === "set" || !existing
      ? params.quantity
      : existing.quantity + params.quantity;

  if (existing) {
    await db
      .update(groupCartItems)
      .set({
        quantity: nextQty,
        specialInstructions:
          params.special_instructions !== undefined
            ? params.special_instructions
            : existing.specialInstructions,
      })
      .where(eq(groupCartItems.id, existing.id));
  } else {
    await db.insert(groupCartItems).values({
      sessionId: session.id,
      participantId: actor.participantId,
      dishId: dish.id,
      quantity: nextQty,
      specialInstructions: params.special_instructions ?? null,
      addedBy: actor.displayName,
    });
  }

  return getGroupCart(session.shareCode);
}

export async function previewGroupOrder(
  hostUser: SafeUser,
  shareCode: string,
): Promise<
  ServiceResult<{
    confirmation_id: string;
    expires_at: string;
    share_code: string;
    status: "LOCKED";
    pricing: PricingSnapshot;
    splits: GroupParticipantSplit[];
    cross_allergen_warnings: CrossAllergenWarning[];
    eta_mins: number;
    requires_high_value_ack: boolean;
    high_value_warning: string | null;
  }>
> {
  const db = getDb();

  const [session] = await db
    .select()
    .from(groupSessions)
    .where(eq(groupSessions.shareCode, shareCode))
    .limit(1);

  if (!session) {
    return {
      ok: false,
      status: 404,
      code: "GROUP_NOT_FOUND",
      message: `Group order '${shareCode}' not found.`,
      hint: "Verify the shareCode.",
    };
  }

  if (session.hostUserId !== hostUser.id) {
    return {
      ok: false,
      status: 403,
      code: "HOST_ONLY",
      message: "Only the group order host can lock and preview the group order.",
      hint: "Ask the host to click Lock & Preview.",
    };
  }

  if (session.status === "ORDERED") {
    return {
      ok: false,
      status: 409,
      code: "ALREADY_ORDERED",
      message: "This group order has already been placed.",
      hint: "Check track_order for status.",
    };
  }

  const cartView = await getGroupCart(shareCode);
  if (!cartView.ok) return cartView;

  if (cartView.data.items.length === 0) {
    return {
      ok: false,
      status: 400,
      code: "EMPTY_CART",
      message: "Group cart has no items yet.",
      hint: "Add at least one item before locking the group order.",
    };
  }

  if (!cartView.data.restaurant.is_open) {
    return {
      ok: false,
      status: 409,
      code: "RESTAURANT_CLOSED",
      message: `${cartView.data.restaurant.name} is currently closed.`,
      hint: "Start a new group order from an open restaurant.",
    };
  }

  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, session.restaurantId))
    .limit(1);

  const eta = calculateDeliveryEtaMins(20, hostUser, rest!);

  // Canonical dish quantity hash matching placeOrder's group hash calculation
  const aggMap = new Map<string, number>();
  for (const item of cartView.data.items) {
    aggMap.set(item.dish_id, (aggMap.get(item.dish_id) ?? 0) + item.quantity);
  }
  const cartHash = computeCartHash(
    session.restaurantId,
    Array.from(aggMap.entries()).map(([dish_id, quantity]) => ({ dish_id, quantity })),
    cartView.data.pricing.grand_total,
  );

  const confirmationId = `conf_${randomBytes(12).toString("hex")}`;
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
  const requiresHighValue = requiresHighValueConfirmation(cartView.data.pricing.grand_total);

  await db.transaction(async (tx) => {
    await tx
      .update(groupSessions)
      .set({ status: "LOCKED", lockedAt: new Date() })
      .where(eq(groupSessions.id, session.id));

    await tx.insert(orderConfirmations).values({
      id: confirmationId,
      userId: hostUser.id,
      cartId: null,
      restaurantId: session.restaurantId,
      groupSessionId: session.id,
      cartHash,
      pricingSnapshot: cartView.data.pricing,
      grandTotal: cartView.data.pricing.grand_total,
      requiresHighValueAck: requiresHighValue,
      expiresAt,
    });
  });

  const highValueWarning = requiresHighValue
    ? `Combined group total ₹${cartView.data.pricing.grand_total} exceeds ₹2,000. Explicitly confirm before placing the order.`
    : null;

  return {
    ok: true,
    data: {
      confirmation_id: confirmationId,
      expires_at: expiresAt.toISOString(),
      share_code: shareCode,
      status: "LOCKED",
      pricing: cartView.data.pricing,
      splits: cartView.data.splits,
      cross_allergen_warnings: cartView.data.cross_allergen_warnings,
      eta_mins: eta.eta_mins,
      requires_high_value_ack: requiresHighValue,
      high_value_warning: highValueWarning,
    },
    warnings: [
      ...(cartView.data.cross_allergen_warnings.map((w) => w.message)),
      ...(highValueWarning ? [highValueWarning] : []),
    ],
  };
}

export type { GroupParticipantRow };
