"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { SUPPORTED_CITIES } from "@/src/domain/cities";
import { CANONICAL_ALLERGENS, type UserDiet } from "@/src/domain/guardrails";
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
  mode: "auth" | "profile";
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
  const [budget, setBudget] = useState(String(user?.default_budget ?? 500));
  const [submitting, setSubmitting] = useState(false);
  const [googleStage, setGoogleStage] = useState<
    "idle" | "popup" | "verifying" | "redirecting"
  >("idle");
  const [error, setError] = useState<string | null>(null);

  const googleLoading = googleStage !== "idle";
  const canClose = mode === "profile" || closable;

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
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );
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
        className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-5 text-neutral-900 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-neutral-900">
            {mode === "profile"
              ? "Dietary Profile & Guardrails"
              : authTab === "login"
                ? "Sign in to Twiggy Genie"
                : "Create Account"}
          </h2>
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

          {(mode === "profile" || authTab === "signup") && (
            <>
              <div>
                <label className="mb-1 block font-medium text-neutral-700">Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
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
              <div>
                <label className="mb-1 block font-medium text-neutral-700">
                  Restricted Allergens (blocked in code)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {CANONICAL_ALLERGENS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergen(a)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                          active
                            ? "border-red-400 bg-red-100 text-red-800"
                            : "border-neutral-200 bg-neutral-50 text-neutral-600 hover:bg-neutral-100"
                        }`}
                      >
                        {a.replace("_", " ")}
                      </button>
                    );
                  })}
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
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                />
              </div>
              {mode === "profile" && (
                <div>
                  <label className="mb-1 block font-medium text-neutral-700">
                    Delivery Address
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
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
            className="w-full rounded-lg bg-orange-600 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {submitting
              ? "Please wait..."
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
