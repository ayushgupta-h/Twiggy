"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, ShieldCheck, X } from "lucide-react";
import { SUPPORTED_CITIES } from "@/src/domain/cities";
import {
  ALLERGEN_SEARCH_CATALOG,
  getExpandedAllergenKeywords,
  normalizeAllergen,
  type UserDiet,
} from "@/src/domain/guardrails";
import {
  isFirebaseBrowserConfigured,
  signInWithEmailFirebase,
  signInWithGooglePopup,
  signInWithGoogleRedirect,
  signUpWithEmailFirebase,
  warmUpFirebaseAuth,
} from "@/src/lib/firebase/client";

export interface ClientUser {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: UserDiet;
  allergens: string[];
  default_budget: number;
}

function GoogleGlyph() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function formatFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === "object" && "code" in err && typeof err.code === "string"
      ? err.code
      : "";
  const host = typeof window !== "undefined" ? window.location.host : "this domain";
  switch (code) {
    case "auth/popup-closed-by-user":
      return "Google sign-in popup was closed before completing.";
    case "auth/cancelled-popup-request":
      return "Another sign-in popup was already open. Please try again.";
    case "auth/popup-blocked":
      return "Popup was blocked by your browser. Redirecting or allow popups for this site.";
    case "auth/unauthorized-domain":
      return `Add '${host}' to Authorized domains in Firebase Console (Authentication -> Settings -> Authorized domains).`;
    case "auth/operation-not-allowed":
      return "This sign-in method isn't enabled yet in Firebase Console (Authentication -> Sign-in method).";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Invalid email or password.";
    case "auth/email-already-in-use":
      return "An account with this email already exists.";
    case "auth/weak-password":
      return "Password should be at least 6 characters.";
    default:
      if (err instanceof DOMException && err.name === "TimeoutError") {
        return "Sign-in took too long to respond. Please try again.";
      }
      return err instanceof Error ? err.message : "Authentication failed.";
  }
}

export function AuthProfileModal({
  mode,
  user,
  closable = false,
  onClose,
  onSuccess,
}: {
  mode: "auth" | "profile" | "onboarding";
  user: ClientUser | null;
  closable?: boolean;
  onClose: () => void;
  onSuccess: (user: ClientUser) => void;
}) {
  const [authTab, setAuthTab] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState(user?.name ?? "");
  const [city, setCity] = useState(user?.city ?? "Bengaluru");
  const [address, setAddress] = useState(user?.address ?? "");
  const [diet, setDiet] = useState<UserDiet>(user?.diet ?? "veg");
  const [allergens, setAllergens] = useState<string[]>(user?.allergens ?? []);
  const [allergySearch, setAllergySearch] = useState("");
  const [allergyImpact, setAllergyImpact] = useState<{
    city: string;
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
    }>;
  } | null>(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [showBlockedPreview, setShowBlockedPreview] = useState(false);
  const [budget, setBudget] = useState(String(user?.default_budget ?? 500));
  const [submitting, setSubmitting] = useState(false);
  const [googleStage, setGoogleStage] = useState<
    "idle" | "popup" | "verifying" | "redirecting"
  >("idle");
  const [error, setError] = useState<string | null>(null);

  const googleLoading = googleStage !== "idle";
  const isProfileForm = mode === "profile" || mode === "onboarding";
  const canClose = mode === "profile" || (mode === "auth" && closable);

  const hydratedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isProfileForm || !user) return;
    const key = `${mode}:${user.id}`;
    if (hydratedKeyRef.current === key) return;
    hydratedKeyRef.current = key;
    setName(user.name ?? "");
    setCity(user.city ?? "Bengaluru");
    setAddress(user.address ?? "");
    setDiet(user.diet ?? "veg");
    setAllergens(user.allergens ?? []);
    setBudget(String(user.default_budget ?? 500));
  }, [isProfileForm, mode, user]);

  // Live city-wide preview of dishes blocked across all restaurants in the user's selected city
  useEffect(() => {
    if (!isProfileForm || allergens.length === 0) {
      setAllergyImpact(null);
      setImpactLoading(false);
      setShowBlockedPreview(false);
      return;
    }

    const controller = new AbortController();
    setImpactLoading(true);
    const timer = window.setTimeout(() => {
      fetch("/api/profile/allergy-impact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ city, diet, allergens }),
        signal: controller.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            json: {
              ok?: boolean;
              data?: typeof allergyImpact;
            } | null,
          ) => {
            if (json?.ok && json.data) {
              setAllergyImpact(json.data);
            }
          },
        )
        .catch(() => {
          // ignore aborted or transient network errors
        })
        .finally(() => {
          if (!controller.signal.aborted) setImpactLoading(false);
        });
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isProfileForm, city, diet, allergens]);

  useEffect(() => {
    if (mode !== "auth") return;
    warmUpFirebaseAuth();
    // Pre-warm the backend in parallel while the user interacts with the modal
    fetch("/api/health").catch(() => {});
  }, [mode]);

  useEffect(() => {
    if (!canClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canClose, onClose]);

  const toggleAllergen = (a: string) => {
    const targetLower = a.trim().toLowerCase();
    setAllergens((prev) =>
      prev.some((x) => x.toLowerCase() === targetLower)
        ? prev.filter((x) => x.toLowerCase() !== targetLower)
        : [...prev, a],
    );
  };

  const trimmedAllergyQuery = allergySearch.trim().toLowerCase();
  const filteredAllergens = useMemo(() => {
    if (!trimmedAllergyQuery) {
      // Show all 8 canonical allergens plus popular Indian specific allergens by default
      return ALLERGEN_SEARCH_CATALOG.slice(0, 12).map((entry) => ({
        ...entry,
        matchedKeyword: null as string | null,
      }));
    }
    return ALLERGEN_SEARCH_CATALOG.map((entry) => {
      const labelHit =
        entry.label.toLowerCase().includes(trimmedAllergyQuery) ||
        entry.id.toLowerCase().includes(trimmedAllergyQuery);
      const kwHit =
        entry.keywords.find((kw) => kw.toLowerCase().includes(trimmedAllergyQuery)) ??
        null;
      if (!labelHit && !kwHit) return null;
      return {
        ...entry,
        matchedKeyword:
          !labelHit && kwHit && kwHit.toLowerCase() !== entry.label.toLowerCase()
            ? kwHit
            : null,
      };
    }).filter(
      (
        x,
      ): x is (typeof ALLERGEN_SEARCH_CATALOG)[number] & {
        matchedKeyword: string | null;
      } => x !== null,
    );
  }, [trimmedAllergyQuery]);

  const customAllergyCandidate = useMemo(() => {
    if (!trimmedAllergyQuery) return null;
    const sanitized = trimmedAllergyQuery
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (sanitized.length < 2 || sanitized.length > 40) return null;
    const canonical = normalizeAllergen(sanitized);
    if (canonical) return null;
    const exactCatalogMatch = ALLERGEN_SEARCH_CATALOG.some(
      (e) => e.id === sanitized || e.label.toLowerCase() === sanitized,
    );
    if (exactCatalogMatch) return null;
    return sanitized;
  }, [trimmedAllergyQuery]);

  const appendAllergenDedup = (value: string) => {
    const lower = value.trim().toLowerCase();
    if (!lower) return;
    setAllergens((prev) =>
      prev.some((x) => x.toLowerCase() === lower) ? prev : [...prev, value],
    );
  };

  const addAllergyFromSearch = () => {
    const q = allergySearch.trim();
    if (!q) return;
    const canonical = normalizeAllergen(q);
    if (canonical) {
      appendAllergenDedup(canonical);
      setAllergySearch("");
      return;
    }
    if (filteredAllergens.length === 1 && !customAllergyCandidate) {
      appendAllergenDedup(filteredAllergens[0]!.id);
      setAllergySearch("");
      return;
    }
    const sanitized = q
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (sanitized.length >= 2 && sanitized.length <= 40) {
      appendAllergenDedup(sanitized);
      setAllergySearch("");
    }
  };

  const exchangeFirebaseToken = async (
    idToken: string,
    profile?: {
      name?: string;
      city?: string;
      diet?: UserDiet;
      allergens?: string[];
      default_budget?: number;
    },
  ): Promise<boolean> => {
    const res = await fetch("/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken, profile }),
      signal: AbortSignal.timeout(15000),
    });
    const json = (await res.json()) as {
      ok: boolean;
      data?: { user?: ClientUser };
      error?: { message?: string };
    };
    if (!json.ok || !json.data?.user) {
      setError(json.error?.message ?? "Could not verify Firebase session.");
      return false;
    }
    onSuccess(json.data.user);
    return true;
  };

  const handleGoogleSignIn = async () => {
    if (!isFirebaseBrowserConfigured()) {
      setError(
        "Firebase Auth keys are missing in .env.local (NEXT_PUBLIC_FIREBASE_API_KEY / APP_ID).",
      );
      return;
    }
    setGoogleStage("popup");
    setError(null);
    let redirecting = false;
    try {
      const cred = await signInWithGooglePopup();
      setGoogleStage("verifying");
      const idToken = await cred.user.getIdToken();
      await exchangeFirebaseToken(idToken);
    } catch (err) {
      const code =
        err && typeof err === "object" && "code" in err && typeof err.code === "string"
          ? err.code
          : "";
      if (
        code === "auth/popup-blocked" ||
        code === "auth/operation-not-supported-in-this-environment"
      ) {
        redirecting = true;
        setGoogleStage("redirecting");
        await signInWithGoogleRedirect();
        return;
      }
      setError(formatFirebaseAuthError(err));
    } finally {
      if (!redirecting) {
        setGoogleStage("idle");
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      if (mode === "auth" && isFirebaseBrowserConfigured()) {
        if (authTab === "login") {
          const cred = await signInWithEmailFirebase(email, password);
          const idToken = await cred.user.getIdToken();
          await exchangeFirebaseToken(idToken);
        } else {
          const cred = await signUpWithEmailFirebase(
            email,
            password,
            name || "Twiggy User",
          );
          const idToken = await cred.user.getIdToken();
          await exchangeFirebaseToken(idToken, {
            name: name || "Twiggy User",
            city,
            diet,
            allergens,
            default_budget: Number.parseInt(budget, 10) || 500,
          });
        }
        return;
      }

      let url = "/api/profile";
      let method = "PATCH";
      let body: Record<string, unknown> = {
        name,
        city,
        address: address || undefined,
        diet,
        allergens,
        default_budget: Number.parseInt(budget, 10) || 500,
      };

      if (mode === "auth") {
        if (authTab === "login") {
          url = "/api/auth/login";
          method = "POST";
          body = { email, password };
        } else {
          url = "/api/auth/signup";
          method = "POST";
          body = {
            email,
            password,
            name: name || "Twiggy User",
            city,
            diet,
            allergens,
            default_budget: Number.parseInt(budget, 10) || 500,
          };
        }
      }

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { user?: ClientUser; profile?: ClientUser };
        error?: { message?: string };
      };
      if (!json.ok) {
        setError(json.error?.message ?? "Request failed.");
        return;
      }
      const nextUser = json.data?.user ?? json.data?.profile;
      if (nextUser) onSuccess(nextUser);
    } catch (err) {
      setError(
        mode === "auth" && isFirebaseBrowserConfigured()
          ? formatFirebaseAuthError(err)
          : "Network error. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "demo@twiggy.app", password: "demo1234" }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { user?: ClientUser };
        error?: { message?: string };
      };
      if (json.ok && json.data?.user) {
        onSuccess(json.data.user);
      } else {
        setError(json.error?.message ?? "Demo user not configured yet.");
      }
    } catch {
      setError("Could not reach /api/auth/login.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (canClose && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full max-w-md rounded-2xl border p-5 text-neutral-900 shadow-2xl max-h-[92vh] overflow-y-auto ${
          mode === "onboarding"
            ? "border-[rgba(61,36,21,0.16)] bg-[#fffaf1] text-[color:var(--brown)]"
            : "border-neutral-200 bg-white"
        }`}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            {mode === "onboarding" && (
              <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-[color:var(--teal)]/35 bg-[color:var(--teal)]/12 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#165e56]">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Step 1 of 1 · Safety &amp; Preferences
              </div>
            )}
            <h2 className="text-base font-bold text-neutral-900">
              {mode === "onboarding"
                ? "Complete Your Profile & Allergies"
                : mode === "profile"
                  ? "Dietary Profile & Guardrails"
                  : authTab === "login"
                    ? "Sign in to Twiggy Genie"
                    : "Create Account"}
            </h2>
            {mode === "onboarding" && (
              <p className="mt-1 text-xs leading-relaxed text-[rgba(61,36,21,0.72)]">
                Tell Genie your city, diet, and any specific allergies (enforced in code
                on every dish) before entering Genie Chat.
              </p>
            )}
          </div>
          {canClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="cursor-pointer rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {mode === "auth" && (
          <div className="mb-4 space-y-3">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={googleLoading || submitting}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 shadow-xs hover:bg-neutral-50 transition disabled:opacity-50"
            >
              <GoogleGlyph />
              {googleStage === "popup"
                ? "Opening Google sign-in..."
                : googleStage === "verifying"
                  ? "Completing sign-in..."
                  : googleStage === "redirecting"
                    ? "Redirecting to Google..."
                    : "Continue with Google"}
            </button>

            <div className="relative flex items-center justify-center">
              <div className="w-full border-t border-neutral-200" />
              <span className="bg-white px-2.5 text-[11px] font-medium text-neutral-400 whitespace-nowrap">
                or continue with email
              </span>
              <div className="w-full border-t border-neutral-200" />
            </div>

            <div className="flex rounded-lg bg-neutral-100 p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setAuthTab("login")}
                className={`flex-1 rounded-md py-1.5 transition ${
                  authTab === "login" ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-600"
                }`}
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => setAuthTab("signup")}
                className={`flex-1 rounded-md py-1.5 transition ${
                  authTab === "signup" ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-600"
                }`}
              >
                Sign up
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {mode === "auth" && (
            <>
              <div>
                <label className="mb-1 block font-medium text-neutral-700">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                  placeholder="you@example.com"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-neutral-700">Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                  placeholder="••••••"
                />
              </div>
            </>
          )}

          {(isProfileForm || authTab === "signup") && (
            <>
              <div>
                <label className="mb-1 block font-medium text-neutral-700">Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                  placeholder="Aarav Sharma"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-medium text-neutral-700">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-sm"
                  >
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-neutral-700">Diet</label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as UserDiet)}
                    className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-sm"
                  >
                    <option value="veg">Veg</option>
                    <option value="jain">Jain</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-Veg</option>
                  </select>
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block font-medium text-neutral-700">
                    Restricted Allergens (blocked in code)
                  </label>
                  {allergens.length > 0 && (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                      {allergens.length} selected
                    </span>
                  )}
                </div>

                {allergens.length > 0 ? (
                  <div className="space-y-2 rounded-xl border border-[color:var(--red)]/35 bg-red-50/90 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-red-900">
                        Selected Allergens — allergic ingredients blocked:
                      </span>
                      <button
                        type="button"
                        onClick={() => setAllergens([])}
                        className="text-[10.5px] font-semibold text-red-700 underline hover:opacity-80 cursor-pointer"
                      >
                        Clear all
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10.5px] font-bold uppercase tracking-wide text-red-800/80">
                        Blocked:
                      </span>
                      {allergens.map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          title={`Remove ${a.replace("_", " ")}`}
                          className="inline-flex items-center gap-1 rounded-full border border-[color:var(--red)] bg-[color:var(--red)] px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs hover:bg-[color:var(--red-deep)] transition cursor-pointer"
                        >
                          <span>{a.replace("_", " ")}</span>
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      ))}
                    </div>

                    <div className="space-y-0.5 text-[10.5px] text-red-800/85">
                      {allergens.map((a) => (
                        <p key={`kw-${a}`} className="leading-snug">
                          <span className="font-semibold capitalize">
                            {a.replace("_", " ")}:
                          </span>{" "}
                          {getExpandedAllergenKeywords(a).join(", ")}
                        </p>
                      ))}
                    </div>

                    {isProfileForm && (
                      <div className="border-t border-red-200/80 pt-2">
                        {impactLoading ? (
                          <p className="text-[11px] font-medium text-red-800/75 animate-pulse">
                            Checking all restaurants in {city}...
                          </p>
                        ) : allergyImpact ? (
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-red-900">
                                Blocking{" "}
                                <strong>{allergyImpact.blocked_by_allergy_count}</strong>{" "}
                                dish{allergyImpact.blocked_by_allergy_count === 1 ? "" : "es"}{" "}
                                across{" "}
                                <strong>
                                  {allergyImpact.affected_restaurant_count}/
                                  {allergyImpact.total_restaurants}
                                </strong>{" "}
                                restaurants in {allergyImpact.city}
                              </span>
                              {allergyImpact.blocked_dishes.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setShowBlockedPreview((v) => !v)}
                                  className="text-[10.5px] font-bold text-red-700 underline hover:opacity-80 cursor-pointer"
                                >
                                  {showBlockedPreview
                                    ? "Hide blocked"
                                    : `View blocked (${allergyImpact.blocked_dishes.length}${allergyImpact.blocked_by_allergy_count > allergyImpact.blocked_dishes.length ? "+" : ""})`}
                                </button>
                              )}
                            </div>
                            <p className="text-[10.5px] text-emerald-800">
                              {allergyImpact.safe_dishes_count} safe dish
                              {allergyImpact.safe_dishes_count === 1 ? "" : "es"} available
                              for your diet &amp; allergies in {allergyImpact.city}.
                            </p>
                            {showBlockedPreview && allergyImpact.blocked_dishes.length > 0 && (
                              <ul className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-red-200 bg-white p-2">
                                {allergyImpact.blocked_dishes.map((bd) => (
                                  <li
                                    key={bd.dish_id}
                                    className="flex items-center justify-between gap-2 text-[10.5px]"
                                  >
                                    <span className="truncate text-neutral-800">
                                      <strong className="font-semibold">{bd.name}</strong>
                                      <span className="text-neutral-500">
                                        {" "}
                                        · {bd.restaurant_name}
                                      </span>
                                    </span>
                                    <span className="shrink-0 rounded-full bg-red-100 px-1.5 py-0.5 text-[9.5px] font-bold text-red-800">
                                      {bd.matched_allergens.join(", ")}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-[11px] text-neutral-500">
                    No allergies selected — search below or pick ingredients to block dishes
                    across all restaurants in {city}.
                  </p>
                )}

                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={allergySearch}
                      onChange={(e) => setAllergySearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addAllergyFromSearch();
                        }
                      }}
                      placeholder="Search allergies (e.g. kaju, milk, fish)..."
                      className="w-full rounded-lg border border-neutral-300 bg-white py-2 pl-8 pr-7 text-xs focus:border-orange-500 focus:outline-none"
                    />
                    {allergySearch && (
                      <button
                        type="button"
                        onClick={() => setAllergySearch("")}
                        aria-label="Clear allergy search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={addAllergyFromSearch}
                    disabled={!allergySearch.trim()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-neutral-700 hover:border-orange-400 hover:text-orange-700 disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {filteredAllergens.map((entry) => {
                    const active = allergens.some(
                      (x) => x.toLowerCase() === entry.id.toLowerCase(),
                    );
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => {
                          toggleAllergen(entry.id);
                          if (trimmedAllergyQuery) setAllergySearch("");
                        }}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                          active
                            ? "border-[color:var(--red)] bg-[color:var(--red)] text-white shadow-xs hover:bg-[color:var(--red-deep)]"
                            : "border-neutral-200 bg-neutral-50 text-neutral-600 hover:bg-neutral-100"
                        }`}
                      >
                        <span>{entry.label}</span>
                        {entry.matchedKeyword ? (
                          <span
                            className={`text-[10px] ${
                              active ? "text-white/85" : "opacity-70"
                            }`}
                          >
                            · matches &ldquo;{entry.matchedKeyword}&rdquo;
                          </span>
                        ) : null}
                        {active && <X className="h-3 w-3" aria-hidden="true" />}
                      </button>
                    );
                  })}

                  {customAllergyCandidate &&
                    !allergens.some(
                      (x) => x.toLowerCase() === customAllergyCandidate.toLowerCase(),
                    ) && (
                    <button
                      type="button"
                      onClick={() => {
                        appendAllergenDedup(customAllergyCandidate);
                        setAllergySearch("");
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-dashed border-orange-400 bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100 transition cursor-pointer"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      Add &ldquo;{customAllergyCandidate}&rdquo; as specific allergy
                    </button>
                  )}

                  {filteredAllergens.length === 0 && !customAllergyCandidate && (
                    <p className="text-[11px] text-neutral-500">
                      Type at least 2 letters to add a custom allergy keyword.
                    </p>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block font-medium text-neutral-700">
                  Default Budget (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              {isProfileForm && (
                <div>
                  <label className="mb-1 block font-medium text-neutral-700">
                    Delivery Address
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Optional delivery landmark or street"
                    className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              )}
            </>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || googleLoading}
            className={`w-full rounded-lg py-2.5 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer ${
              mode === "onboarding"
                ? "bg-[color:var(--red)] hover:bg-[color:var(--red-deep)] shadow-[0_6px_18px_rgba(227,28,28,0.24)]"
                : "bg-orange-600 hover:bg-orange-700"
            }`}
          >
            {submitting
              ? "Please wait..."
              : mode === "onboarding"
                ? "Save & Enter Genie Chat"
                : mode === "profile"
                  ? "Save Profile"
                  : authTab === "login"
                    ? "Sign in"
                    : "Create Account"}
          </button>

          {mode === "auth" && (
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={submitting || googleLoading}
              className="w-full rounded-lg border border-neutral-300 bg-white py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
            >
              Quick Demo Login (demo@twiggy.app)
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
