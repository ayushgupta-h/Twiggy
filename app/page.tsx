import { cookies } from "next/headers";
import { GenieWorkspace } from "@/components/genie-workspace";
import { TOKEN_COOKIE_NAME } from "@/src/domain/auth";
import {
  FIREBASE_SESSION_COOKIE_NAME,
  isFirebaseServerConfigured,
  verifyFirebaseIdToken,
} from "@/src/lib/firebase/verify-token";
import {
  authenticateBearerToken,
  buildFallbackFirebaseUser,
  syncFirebaseUserAndIssueToken,
} from "@/src/services/auth-service";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(TOKEN_COOKIE_NAME)?.value ?? null;
  let initialUser = null;

  if (token && process.env.DATABASE_URL) {
    try {
      const auth = await authenticateBearerToken(token);
      if (auth.ok) {
        initialUser = {
          id: auth.user.id,
          email: auth.user.email,
          name: auth.user.name,
          city: auth.user.city,
          address: auth.user.address,
          diet: auth.user.diet,
          allergens: auth.user.allergens,
          default_budget: auth.user.default_budget,
        };
      }
    } catch {
      initialUser = null;
    }
  }

  if (!initialUser && isFirebaseServerConfigured()) {
    const fbCookie = cookieStore.get(FIREBASE_SESSION_COOKIE_NAME)?.value ?? null;
    if (fbCookie) {
      try {
        const verified = await verifyFirebaseIdToken(fbCookie);
        if (verified) {
          if (process.env.DATABASE_URL) {
            try {
              const synced = await syncFirebaseUserAndIssueToken({
                uid: verified.uid,
                email: verified.email,
                name: verified.name,
              });
              initialUser = {
                id: synced.user.id,
                email: synced.user.email,
                name: synced.user.name,
                city: synced.user.city,
                address: synced.user.address,
                diet: synced.user.diet,
                allergens: synced.user.allergens,
                default_budget: synced.user.default_budget,
              };
            } catch {
              const fallback = buildFallbackFirebaseUser({
                uid: verified.uid,
                email: verified.email,
                name: verified.name,
              });
              initialUser = {
                id: fallback.id,
                email: fallback.email,
                name: fallback.name,
                city: fallback.city,
                address: fallback.address,
                diet: fallback.diet,
                allergens: fallback.allergens,
                default_budget: fallback.default_budget,
              };
            }
          } else {
            const fallback = buildFallbackFirebaseUser({
              uid: verified.uid,
              email: verified.email,
              name: verified.name,
            });
            initialUser = {
              id: fallback.id,
              email: fallback.email,
              name: fallback.name,
              city: fallback.city,
              address: fallback.address,
              diet: fallback.diet,
              allergens: fallback.allergens,
              default_budget: fallback.default_budget,
            };
          }
        }
      } catch {
        initialUser = null;
      }
    }
  }

  return <GenieWorkspace initialUser={initialUser} />;
}
