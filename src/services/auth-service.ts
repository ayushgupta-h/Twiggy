import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, or } from "drizzle-orm";
import { getDb } from "@/src/db";
import { apiTokens, cartItems, carts, dishes, users, type UserRow } from "@/src/db/schema";
import {
  DEFAULT_TOKEN_SCOPES,
  extractBearerToken,
  generateBearerToken,
  hashPasswordAsync,
  hashToken,
  verifyPasswordAsync,
} from "@/src/domain/auth";
import { getCityInfo, normalizeCity } from "@/src/domain/cities";
import {
  checkDishSafety,
  normalizeDiet,
  normalizeUserAllergens,
  type UserDiet,
} from "@/src/domain/guardrails";
import {
  extractFirebaseCookie,
  isFirebaseServerConfigured,
  verifyFirebaseIdToken,
} from "@/src/lib/firebase/verify-token";

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: UserDiet;
  allergens: string[];
  default_budget: number;
  is_eval_user: boolean;
  created_at: string;
}

export function toSafeUser(row: UserRow): SafeUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: row.city,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    diet: normalizeDiet(row.diet),
    allergens: normalizeUserAllergens(row.allergens),
    default_budget: row.defaultBudget,
    is_eval_user: row.isEvalUser,
    created_at: row.createdAt.toISOString(),
  };
}

export type AuthResult =
  | {
      ok: true;
      user: SafeUser;
      userRow: UserRow;
      scopes: string[];
      tokenId: string;
      rawToken: string;
    }
  | {
      ok: false;
      status: 401 | 403;
      code: "UNAUTHORIZED" | "INVALID_TOKEN" | "TOKEN_EXPIRED" | "FORBIDDEN";
      message: string;
    };

export async function issueTokenForUser(
  userId: string,
  scopes: readonly string[] = DEFAULT_TOKEN_SCOPES,
  ttlHours = 24 * 7,
): Promise<{ rawToken: string; expiresAt: Date }> {
  const db = getDb();
  const { rawToken, tokenHash } = generateBearerToken("twg");
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  await db.insert(apiTokens).values({
    userId,
    tokenHash,
    scopes: [...scopes],
    expiresAt,
  });

  return { rawToken, expiresAt };
}

export async function authenticateBearerToken(
  rawToken: string | null | undefined,
  requiredScopes: readonly string[] = [],
): Promise<AuthResult> {
  if (!rawToken || !rawToken.trim()) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Missing Authorization Bearer token",
    };
  }

  const db = getDb();
  const tokenHash = hashToken(rawToken.trim());
  const now = new Date();

  const [row] = await db
    .select({
      tokenId: apiTokens.id,
      scopes: apiTokens.scopes,
      expiresAt: apiTokens.expiresAt,
      user: users,
    })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(and(eq(apiTokens.tokenHash, tokenHash), gt(apiTokens.expiresAt, now)))
    .limit(1);

  if (!row) {
    // Distinguish expired vs invalid without leaking user details
    const [expiredRow] = await db
      .select({ id: apiTokens.id })
      .from(apiTokens)
      .where(eq(apiTokens.tokenHash, tokenHash))
      .limit(1);

    return {
      ok: false,
      status: 401,
      code: expiredRow ? "TOKEN_EXPIRED" : "INVALID_TOKEN",
      message: expiredRow
        ? "Bearer token has expired. Issue a new token via login or POST /api/eval/token."
        : "Invalid Bearer token.",
    };
  }

  if (requiredScopes.length > 0) {
    const scopeSet = new Set(row.scopes);
    const missing = requiredScopes.filter((s) => !scopeSet.has(s));
    if (missing.length > 0) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: `Insufficient token scope. Missing: ${missing.join(", ")}`,
      };
    }
  }

  return {
    ok: true,
    user: toSafeUser(row.user),
    userRow: row.user,
    scopes: row.scopes,
    tokenId: row.tokenId,
    rawToken: rawToken.trim(),
  };
}

export interface FirebaseAuthUserLike {
  uid: string;
  email?: string | null;
  name?: string | null;
}

export interface FirebaseProfileDefaults {
  name?: string;
  city?: string;
  diet?: string;
  allergens?: string[];
  default_budget?: number;
}

export function buildFallbackFirebaseUser(
  fbUser: FirebaseAuthUserLike,
  defaults?: FirebaseProfileDefaults,
): SafeUser {
  const cityInfo = getCityInfo(defaults?.city ?? "Bengaluru");
  const email = (fbUser.email ?? `${fbUser.uid}@firebase.local`).trim().toLowerCase();
  const displayName =
    defaults?.name?.trim() ||
    fbUser.name?.trim() ||
    email.split("@")[0] ||
    "Twiggy User";

  return {
    id: fbUser.uid,
    email,
    name: displayName,
    city: cityInfo.name,
    address: cityInfo.defaultAddress,
    lat: cityInfo.lat,
    lng: cityInfo.lng,
    diet: normalizeDiet(defaults?.diet),
    allergens: normalizeUserAllergens(defaults?.allergens),
    default_budget: defaults?.default_budget ?? 500,
    is_eval_user: false,
    created_at: new Date().toISOString(),
  };
}

export async function syncFirebaseUserAndIssueToken(
  fbUser: FirebaseAuthUserLike,
  defaults?: FirebaseProfileDefaults,
): Promise<{ user: SafeUser; userRow: UserRow; token: string; expiresAt: string }> {
  const db = getDb();
  const normalizedEmail = (fbUser.email ?? `${fbUser.uid}@firebase.local`).trim().toLowerCase();
  const displayName =
    defaults?.name?.trim() ||
    fbUser.name?.trim() ||
    normalizedEmail.split("@")[0] ||
    "Twiggy User";

  const [existing] = await db
    .select()
    .from(users)
    .where(or(eq(users.firebaseUid, fbUser.uid), eq(users.email, normalizedEmail)))
    .limit(1);

  let userRow: UserRow;
  if (existing) {
    if (existing.firebaseUid !== fbUser.uid) {
      const [updated] = await db
        .update(users)
        .set({ firebaseUid: fbUser.uid })
        .where(eq(users.id, existing.id))
        .returning();
      userRow = updated ?? existing;
    } else {
      userRow = existing;
    }
  } else {
    const cityInfo = getCityInfo(defaults?.city ?? "Bengaluru");
    const [created] = await db
      .insert(users)
      .values({
        firebaseUid: fbUser.uid,
        email: normalizedEmail,
        passwordHash: `!firebase:${randomUUID()}`,
        name: displayName,
        city: cityInfo.name,
        address: cityInfo.defaultAddress,
        lat: cityInfo.lat,
        lng: cityInfo.lng,
        diet: normalizeDiet(defaults?.diet),
        allergens: normalizeUserAllergens(defaults?.allergens),
        defaultBudget: defaults?.default_budget ?? 500,
        isEvalUser: false,
      })
      .returning();
    if (!created) {
      throw new Error("Failed to sync Firebase user to users table.");
    }
    userRow = created;
  }

  const { rawToken, expiresAt } = await issueTokenForUser(userRow.id);
  return {
    user: toSafeUser(userRow),
    userRow,
    token: rawToken,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function authenticateRequest(
  req: Request,
  requiredScopes: readonly string[] = [],
): Promise<AuthResult> {
  const rawToken = extractBearerToken(req);
  if (rawToken) {
    return authenticateBearerToken(rawToken, requiredScopes);
  }

  // Fallback: authenticate via verified Firebase ID token cookie when present
  const fbCookie = extractFirebaseCookie(req);
  if (fbCookie && isFirebaseServerConfigured() && process.env.DATABASE_URL) {
    try {
      const verified = await verifyFirebaseIdToken(fbCookie);
      if (verified) {
        const synced = await syncFirebaseUserAndIssueToken({
          uid: verified.uid,
          email: verified.email,
          name: verified.name,
        });
        return {
          ok: true,
          user: synced.user,
          userRow: synced.userRow,
          scopes: [...DEFAULT_TOKEN_SCOPES],
          tokenId: "firebase_id_token",
          rawToken: synced.token,
        };
      }
    } catch {
      // Fall through to standard 401
    }
  }

  return {
    ok: false,
    status: 401,
    code: "UNAUTHORIZED",
    message: "Missing Authorization Bearer token",
  };
}

export interface SignupInput {
  email: string;
  password: string;
  name: string;
  city?: string;
  address?: string;
  lat?: number;
  lng?: number;
  diet?: string;
  allergens?: string[];
  default_budget?: number;
}

export async function signupUser(
  input: SignupInput,
): Promise<
  | { ok: true; user: SafeUser; token: string; expiresAt: string }
  | { ok: false; status: 409; code: "EMAIL_EXISTS"; message: string }
> {
  const db = getDb();
  const normalizedEmail = input.email.trim().toLowerCase();

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (existing) {
    return {
      ok: false,
      status: 409,
      code: "EMAIL_EXISTS",
      message: "An account with this email already exists.",
    };
  }

  const cityInfo = getCityInfo(input.city ?? "Bengaluru");
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeUserAllergens(input.allergens);

  const [created] = await db
    .insert(users)
    .values({
      email: normalizedEmail,
      passwordHash: await hashPasswordAsync(input.password),
      name: input.name.trim(),
      city: cityInfo.name,
      address: input.address?.trim() || cityInfo.defaultAddress,
      lat: input.lat ?? cityInfo.lat,
      lng: input.lng ?? cityInfo.lng,
      diet,
      allergens,
      defaultBudget: input.default_budget ?? 500,
      isEvalUser: false,
    })
    .returning();

  if (!created) {
    throw new Error("Failed to create user record.");
  }

  const { rawToken, expiresAt } = await issueTokenForUser(created.id);
  return {
    ok: true,
    user: toSafeUser(created),
    token: rawToken,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function loginUser(
  email: string,
  password: string,
): Promise<
  | { ok: true; user: SafeUser; token: string; expiresAt: string }
  | { ok: false; status: 401; code: "INVALID_CREDENTIALS"; message: string }
> {
  const db = getDb();
  const normalizedEmail = email.trim().toLowerCase();

  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (!userRow || !(await verifyPasswordAsync(password, userRow.passwordHash))) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_CREDENTIALS",
      message: "Invalid email or password.",
    };
  }

  const { rawToken, expiresAt } = await issueTokenForUser(userRow.id);
  return {
    ok: true,
    user: toSafeUser(userRow),
    token: rawToken,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function revokeToken(rawToken: string | null): Promise<void> {
  if (!rawToken) return;
  const db = getDb();
  await db.delete(apiTokens).where(eq(apiTokens.tokenHash, hashToken(rawToken)));
}

export interface UpdateProfileInput {
  name?: string;
  city?: string;
  address?: string;
  lat?: number;
  lng?: number;
  diet?: string;
  allergens?: string[];
  default_budget?: number;
}

export async function updateUserProfile(
  userId: string,
  currentRow: UserRow,
  patch: UpdateProfileInput,
): Promise<SafeUser> {
  const db = getDb();
  const cityChanged =
    patch.city !== undefined &&
    (normalizeCity(patch.city) ?? patch.city) !== currentRow.city;
  const cityInfo = getCityInfo(patch.city ?? currentRow.city);

  const [updated] = await db
    .update(users)
    .set({
      name: patch.name !== undefined ? patch.name.trim() : currentRow.name,
      city: patch.city !== undefined ? cityInfo.name : currentRow.city,
      address:
        patch.address !== undefined
          ? patch.address.trim()
          : cityChanged
            ? cityInfo.defaultAddress
            : currentRow.address,
      lat:
        patch.lat !== undefined
          ? patch.lat
          : cityChanged
            ? cityInfo.lat
            : currentRow.lat,
      lng:
        patch.lng !== undefined
          ? patch.lng
          : cityChanged
            ? cityInfo.lng
            : currentRow.lng,
      diet: patch.diet !== undefined ? normalizeDiet(patch.diet) : currentRow.diet,
      allergens:
        patch.allergens !== undefined
          ? normalizeUserAllergens(patch.allergens)
          : currentRow.allergens,
      defaultBudget:
        patch.default_budget !== undefined
          ? patch.default_budget
          : currentRow.defaultBudget,
    })
    .where(eq(users.id, userId))
    .returning();

  if (!updated) {
    throw new Error("User not found while updating profile.");
  }

  const safeUpdated = toSafeUser(updated);

  // Purge any active cart items that now violate newly added diet or allergy rules
  if (patch.allergens !== undefined || patch.diet !== undefined) {
    const [activeCart] = await db
      .select({ id: carts.id })
      .from(carts)
      .where(eq(carts.userId, userId))
      .limit(1);

    if (activeCart) {
      const items = await db
        .select({
          cartItemId: cartItems.id,
          name: dishes.name,
          description: dishes.description,
          vegType: dishes.vegType,
          jainFriendly: dishes.jainFriendly,
          allergens: dishes.allergens,
        })
        .from(cartItems)
        .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
        .where(eq(cartItems.cartId, activeCart.id));

      const unsafeIds = items
        .filter(
          (item) =>
            !checkDishSafety(item, {
              diet: safeUpdated.diet,
              allergens: safeUpdated.allergens,
            }).ok,
        )
        .map((item) => item.cartItemId);

      if (unsafeIds.length > 0) {
        await db.delete(cartItems).where(inArray(cartItems.id, unsafeIds));
        if (unsafeIds.length >= items.length) {
          await db.delete(carts).where(eq(carts.id, activeCart.id));
        }
      }
    }
  }

  return safeUpdated;
}

export interface EvalTokenInput {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
  name?: string;
  address?: string;
  lat?: number;
  lng?: number;
}

export async function createEvalUserAndToken(input: EvalTokenInput): Promise<{
  token: string;
  token_type: "Bearer";
  user_id: string;
  email: string;
  profile: {
    diet: UserDiet;
    allergens: string[];
    city: string;
    budget: number;
    lat: number;
    lng: number;
    address: string;
  };
  expires_at: string;
}> {
  const db = getDb();
  const cityInfo = getCityInfo(input.city ?? "Bengaluru");
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeUserAllergens(input.allergens);
  const budget = input.budget ?? 500;
  const email = `eval-${randomUUID()}@twiggy.local`;
  const lat = input.lat ?? cityInfo.lat;
  const lng = input.lng ?? cityInfo.lng;
  const address = input.address?.trim() || cityInfo.defaultAddress;

  const [created] = await db
    .insert(users)
    .values({
      email,
      passwordHash: `!eval:${randomUUID()}`,
      name: input.name?.trim() || `Eval User (${cityInfo.name})`,
      city: cityInfo.name,
      address,
      lat,
      lng,
      diet,
      allergens,
      defaultBudget: budget,
      isEvalUser: true,
    })
    .returning();

  if (!created) {
    throw new Error("Failed to create eval user.");
  }

  const { rawToken, expiresAt } = await issueTokenForUser(
    created.id,
    DEFAULT_TOKEN_SCOPES,
    24,
  );

  return {
    token: rawToken,
    token_type: "Bearer",
    user_id: created.id,
    email: created.email,
    profile: {
      diet,
      allergens,
      city: cityInfo.name,
      budget,
      lat,
      lng,
      address,
    },
    expires_at: expiresAt.toISOString(),
  };
}
