"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CloudRain,
  Flame,
  MapPin,
  Moon,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Sun,
  Thermometer,
  Utensils,
} from "lucide-react";
import { getCityInfo, SUPPORTED_CITIES } from "@/src/domain/cities";
import type { UntrustedCatalogText } from "@/src/domain/sanitizer";
import type { ClientUser } from "./auth-profile-modal";

interface ExploreRestaurant {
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

interface MenuDish {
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

interface MenuPayload {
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
  dishes: MenuDish[];
  safe_count: number;
  filtered_unsafe_count: number;
}

interface CityWeather {
  city: string;
  condition: string;
  condition_label: string;
  temperature_c: number;
  meal_window: string;
  ist_time: string;
}

type SortKey = "rating" | "eta" | "delivery";

function VegDot({ vegType, jainFriendly }: { vegType: string; jainFriendly: boolean }) {
  const norm = vegType.toLowerCase();
  const isVeg = norm === "veg" || norm === "jain" || jainFriendly;
  const isEgg = norm === "eggetarian" || norm === "egg";
  const borderColor = isVeg
    ? "border-[color:var(--teal)]"
    : isEgg
      ? "border-[color:var(--orange)]"
      : "border-[color:var(--red)]";
  const dotColor = isVeg
    ? "bg-[color:var(--teal)]"
    : isEgg
      ? "bg-[color:var(--orange)]"
      : "bg-[color:var(--red)]";
  return (
    <span
      title={jainFriendly ? "Jain-friendly Veg" : vegType}
      className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${borderColor}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
    </span>
  );
}

function getDescText(desc: UntrustedCatalogText | string): { text: string; sanitized: boolean } {
  if (typeof desc === "string") return { text: desc, sanitized: false };
  return { text: desc.text, sanitized: Boolean(desc.injection_sanitized) };
}

export function ExplorePanel({
  user,
  onCartChanged,
  onAskGenie,
  onOpenProfile,
}: {
  user: ClientUser;
  onCartChanged: () => void;
  onAskGenie: (prompt: string) => void;
  onOpenProfile: () => void;
}) {
  const [selectedCity, setSelectedCity] = useState<string>(user.city);
  const [openOnly, setOpenOnly] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [cuisineFilter, setCuisineFilter] = useState("All");
  const [sortBy, setSortBy] = useState<SortKey>("rating");

  const [restaurants, setRestaurants] = useState<ExploreRestaurant[]>([]);
  const [weather, setWeather] = useState<CityWeather | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selected restaurant inline menu explorer
  const [selectedRestId, setSelectedRestId] = useState<string | null>(null);
  const [menuData, setMenuData] = useState<MenuPayload | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuQuery, setMenuQuery] = useState("");
  const [showBlocked, setShowBlocked] = useState(false);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [cartNotice, setCartNotice] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const cityInfo = useMemo(() => getCityInfo(selectedCity), [selectedCity]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setSelectedRestId(null);
    setMenuData(null);
    setCuisineFilter("All");
    setSearchQuery("");
    setCartNotice(null);

    Promise.all([
      fetch(
        `/api/restaurants?city=${encodeURIComponent(selectedCity)}&open_only=${
          openOnly ? "true" : "false"
        }&limit=30`,
      ).then((r) => r.json()),
      fetch(`/api/context/suggestions?city=${encodeURIComponent(selectedCity)}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(
        ([restJson, ctxJson]: [
          {
            ok?: boolean;
            data?: { restaurants?: ExploreRestaurant[] };
            error?: { message?: string };
          },
          { ok?: boolean; data?: { weather?: CityWeather } } | null,
        ]) => {
          if (!active) return;
          if (restJson?.ok && restJson.data?.restaurants) {
            setRestaurants(restJson.data.restaurants);
          } else {
            setError(restJson?.error?.message ?? "Could not load restaurants for this city.");
            setRestaurants([]);
          }
          if (ctxJson?.ok && ctxJson.data?.weather) {
            setWeather(ctxJson.data.weather);
          } else {
            setWeather(null);
          }
        },
      )
      .catch(() => {
        if (active) {
          setError("Network error while loading city kitchens.");
          setRestaurants([]);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedCity, openOnly, user.diet, user.allergens.join(",")]);

  const openMenu = useCallback((restaurantId: string) => {
    setSelectedRestId(restaurantId);
    setMenuData(null);
    setMenuLoading(true);
    setMenuQuery("");
    setShowBlocked(false);
    setCartNotice(null);

    fetch(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu?include_blocked=true`,
    )
      .then((r) => r.json())
      .then(
        (json: {
          ok?: boolean;
          data?: MenuPayload;
          error?: { message?: string };
        }) => {
          if (json.ok && json.data) {
            setMenuData(json.data);
          } else {
            setCartNotice({
              kind: "error",
              text: json.error?.message ?? "Failed to load menu.",
            });
          }
        },
      )
      .catch(() => {
        setCartNotice({ kind: "error", text: "Network error while loading menu." });
      })
      .finally(() => setMenuLoading(false));
  }, []);

  // Re-fetch currently open restaurant menu immediately when user updates diet or allergies
  useEffect(() => {
    if (selectedRestId) {
      openMenu(selectedRestId);
    }
  }, [selectedRestId, openMenu, user.diet, user.allergens.join(",")]);

  const handleAddDish = async (dish: MenuDish) => {
    setAddingDishId(dish.dish_id);
    setCartNotice(null);
    try {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dish_id: dish.dish_id,
          quantity: 1,
          mode: "add",
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: { message?: string; hint?: string };
      };
      if (json.ok) {
        onCartChanged();
        setCartNotice({
          kind: "success",
          text: `Added ${dish.name} (₹${dish.price}) to your live cart.`,
        });
      } else {
        setCartNotice({
          kind: "error",
          text: json.error?.message ?? "Blocked by cart guardrails.",
        });
      }
    } catch {
      setCartNotice({ kind: "error", text: "Network error while adding to cart." });
    } finally {
      setAddingDishId(null);
    }
  };

  const cuisines = useMemo(() => {
    const set = new Set<string>();
    for (const r of restaurants) set.add(r.cuisine);
    return ["All", ...Array.from(set).sort()];
  }, [restaurants]);

  const filteredRestaurants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = restaurants.filter((r) => {
      if (cuisineFilter !== "All" && r.cuisine !== cuisineFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.cuisine.toLowerCase().includes(q) ||
        r.top_safe_dishes.some((d) => d.name.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === "eta") return a.eta_mins - b.eta_mins;
      if (sortBy === "delivery") return a.delivery_fee - b.delivery_fee;
      return b.rating - a.rating;
    });
  }, [restaurants, searchQuery, cuisineFilter, sortBy]);

  const cityStats = useMemo(() => {
    const openCount = restaurants.filter((r) => r.is_open).length;
    const totalSafeDishes = restaurants.reduce(
      (sum, r) => sum + r.safe_matching_dish_count,
      0,
    );
    const avgEta =
      restaurants.length > 0
        ? Math.round(
            restaurants.reduce((sum, r) => sum + r.eta_mins, 0) / restaurants.length,
          )
        : 0;
    return { openCount, totalSafeDishes, avgEta };
  }, [restaurants]);

  const weatherIcon =
    weather?.condition === "rain_storm" ? (
      <CloudRain className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
    ) : weather?.condition === "heatwave" ? (
      <Thermometer className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
    ) : weather?.meal_window === "Late Night" ? (
      <Moon className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
    ) : (
      <Sun className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
    );

  const visibleMenuDishes = useMemo(() => {
    if (!menuData) return [];
    const q = menuQuery.trim().toLowerCase();
    return menuData.dishes.filter((d) => {
      if (!showBlocked && !d.safe_for_user) return false;
      if (q && !d.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [menuData, menuQuery, showBlocked]);

  return (
    <div className="flex-1 overflow-y-auto bg-[color:var(--cream)] px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-5">
        {/* City Switcher */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold tracking-[0.2em] text-[color:var(--orange)]">
              01 — 6 INDIAN CITIES
            </p>
            <h2 className="font-display mt-1 text-[clamp(26px,3.2vw,36px)] leading-none text-[color:var(--brown)]">
              EXPLORE {selectedCity.toUpperCase()}
            </h2>
            <p className="mt-1.5 text-xs font-medium text-[rgba(61,36,21,0.72)]">
              Live city kitchens, cuisines, ETAs, and guardrail-checked menus.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SUPPORTED_CITIES.map((city) => {
              const active = city === selectedCity;
              return (
                <button
                  key={city}
                  type="button"
                  onClick={() => setSelectedCity(city)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                    active
                      ? "border-[color:var(--red)] bg-[color:var(--red)] text-white shadow-[0_6px_14px_rgba(196,19,9,0.24)]"
                      : "border-[rgba(61,36,21,0.22)] bg-[color:var(--cream-soft)] text-[color:var(--brown)] hover:bg-[#fffaf1]"
                  }`}
                >
                  {city}
                </button>
              );
            })}
          </div>
        </div>

        {/* City Info Summary Card */}
        <section className="twiggy-card rounded-[24px] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--orange)]/15 px-3 py-1 text-[11px] font-bold text-[color:var(--rust)]">
                  <MapPin className="h-3 w-3" aria-hidden="true" />
                  {cityInfo.defaultAddress}
                </span>
                {weather && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[rgba(61,36,21,0.16)] bg-[#fffaf1] px-3 py-1 text-[11px] font-semibold text-[color:var(--brown)]">
                    {weatherIcon}
                    {weather.condition_label} · {weather.meal_window}
                  </span>
                )}
              </div>
              <p className="text-xs font-medium text-[rgba(61,36,21,0.72)]">
                Showing kitchens filtered for{" "}
                <span className="font-extrabold uppercase text-[color:var(--brown)]">{user.diet}</span>
                {user.allergens.length > 0
                  ? ` and excluding ${user.allergens.join(", ")}`
                  : " (no saved allergens)"}
                .
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenProfile}
              className="btn-pill btn-pill--outline text-[11px]! py-1.5!"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[color:var(--teal)]" aria-hidden="true" />
              EDIT GUARDRAILS
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3 border-t border-dashed border-[rgba(61,36,21,0.16)] pt-4">
            <div>
              <p className="text-[11px] font-bold tracking-[0.08em] text-[rgba(61,36,21,0.58)]">
                OPEN KITCHENS
              </p>
              <p className="font-display mt-0.5 text-[28px] leading-none text-[color:var(--brown)]">
                {loading ? "—" : cityStats.openCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-bold tracking-[0.08em] text-[rgba(61,36,21,0.58)]">
                SAFE DISHES
              </p>
              <p className="font-display mt-0.5 text-[28px] leading-none text-[color:var(--teal)]">
                {loading ? "—" : cityStats.totalSafeDishes}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-bold tracking-[0.08em] text-[rgba(61,36,21,0.58)]">
                AVG ETA
              </p>
              <p className="font-display mt-0.5 text-[28px] leading-none text-[color:var(--red)]">
                {loading || !cityStats.avgEta ? "—" : `${cityStats.avgEta}m`}
              </p>
            </div>
          </div>
        </section>

        {/* Inline Menu Explorer View */}
        {selectedRestId ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedRestId(null);
                  setMenuData(null);
                  setCartNotice(null);
                }}
                className="btn-pill btn-pill--outline text-[11px]!"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                BACK TO {selectedCity.toUpperCase()}
              </button>

              {menuData && (
                <button
                  type="button"
                  onClick={() =>
                    onAskGenie(
                      `Recommend the best safe dishes from ${menuData.restaurant.name} in ${menuData.restaurant.city} under my budget.`,
                    )
                  }
                  className="btn-pill text-[11px]!"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  ASK GENIE ABOUT MENU
                </button>
              )}
            </div>

            {cartNotice && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-xs font-semibold ${
                  cartNotice.kind === "success"
                    ? "border-[color:var(--teal)]/40 bg-[color:var(--teal)]/12 text-[#165e56]"
                    : "border-[color:var(--red)]/35 bg-[color:var(--red)]/10 text-[color:var(--red-deep)]"
                }`}
              >
                <div className="flex items-center gap-2">
                  {cartNotice.kind === "success" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{cartNotice.text}</span>
                </div>
                {cartNotice.kind === "success" && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskGenie("Please preview my cart and show the final itemized total.")
                    }
                    className="font-bold underline hover:opacity-80 cursor-pointer"
                  >
                    Checkout in Genie →
                  </button>
                )}
              </div>
            )}

            {menuLoading || !menuData ? (
              <div className="twiggy-paper rounded-[24px] p-10 text-center text-xs font-semibold text-[rgba(61,36,21,0.6)] animate-pulse">
                Loading sanitized menu &amp; running diet/allergen checks...
              </div>
            ) : (
              <div className="twiggy-paper rounded-[24px] p-5 shadow-[0_12px_28px_rgba(80,40,10,0.09)] space-y-4">
                {(() => {
                  const restDesc = getDescText(menuData.restaurant.description);
                  return (
                    <div className="space-y-2 border-b border-dashed border-[rgba(61,36,21,0.18)] pb-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-xl text-[color:var(--brown)]">
                              {menuData.restaurant.name}
                            </h3>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                menuData.restaurant.is_open
                                  ? "bg-[color:var(--teal)] text-white"
                                  : "bg-[color:var(--red)] text-white"
                              }`}
                            >
                              {menuData.restaurant.is_open ? "OPEN NOW" : "CLOSED"}
                            </span>
                            {restDesc.sanitized && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--wine)] px-2.5 py-0.5 text-[10px] font-bold text-[color:var(--cream)]">
                                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                                Security Shield · Sanitized
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs font-semibold text-[color:var(--rust)]">
                            {menuData.restaurant.cuisine} · {menuData.restaurant.open_hours} ·{" "}
                            {menuData.restaurant.distance_km} km away
                          </p>
                          <p className="mt-1.5 text-xs text-[rgba(61,36,21,0.75)]">{restDesc.text}</p>
                        </div>
                        <div className="text-right text-xs">
                          <div className="inline-flex items-center gap-1 rounded-full bg-[color:var(--brown)] px-2.5 py-1 font-bold text-[color:var(--yellow)]">
                            <Star className="h-3 w-3 fill-current" />
                            {menuData.restaurant.rating.toFixed(1)}
                          </div>
                          <div className="mt-1 font-bold text-[color:var(--orange)]">
                            ~{menuData.restaurant.eta_mins} min ETA
                          </div>
                          <div className="text-[11px] text-[rgba(61,36,21,0.62)]">
                            Del ₹{menuData.restaurant.delivery_fee} · Pkg ₹
                            {menuData.restaurant.packaging_fee}
                          </div>
                        </div>
                      </div>

                      {!menuData.restaurant.is_open && (
                        <div className="flex items-center gap-2 rounded-xl border border-[color:var(--red)]/35 bg-[color:var(--red)]/10 px-3 py-2 text-xs font-medium text-[color:var(--red-deep)]">
                          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>
                            This kitchen is currently closed. Cart additions are blocked by the
                            Closed-Kitchen Guardrail.
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Menu Search & Blocked Toggle */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="pointer-events-none absolute left-3.5 top-2.5 h-3.5 w-3.5 text-[rgba(61,36,21,0.45)]" />
                    <input
                      type="text"
                      value={menuQuery}
                      onChange={(e) => setMenuQuery(e.target.value)}
                      placeholder="Search dishes in this menu..."
                      className="w-full rounded-full border border-[rgba(61,36,21,0.24)] bg-[color:var(--cream)]/60 pl-9 pr-4 py-1.5 text-xs text-[color:var(--brown)] focus:border-[color:var(--red)] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="font-semibold text-[rgba(61,36,21,0.72)]">
                      <strong className="text-[color:var(--teal)]">{menuData.safe_count}</strong> safe
                    </span>
                    {menuData.filtered_unsafe_count > 0 && (
                      <label className="flex items-center gap-1.5 cursor-pointer font-medium text-[rgba(61,36,21,0.72)]">
                        <input
                          type="checkbox"
                          checked={showBlocked}
                          onChange={(e) => setShowBlocked(e.target.checked)}
                          className="accent-[color:var(--red)]"
                        />
                        Show blocked ({menuData.filtered_unsafe_count})
                      </label>
                    )}
                  </div>
                </div>

                {/* Dishes List */}
                <div className="divide-y divide-dashed divide-[rgba(61,36,21,0.14)]">
                  {visibleMenuDishes.length === 0 ? (
                    <p className="py-6 text-center text-xs font-medium text-[rgba(61,36,21,0.58)]">
                      No matching dishes found with the current filter.
                    </p>
                  ) : (
                    visibleMenuDishes.map((dish) => {
                      const dDesc = getDescText(dish.description);
                      return (
                        <div
                          key={dish.dish_id}
                          className={`flex flex-wrap items-start justify-between gap-3 py-3.5 ${
                            !dish.safe_for_user ? "opacity-65" : ""
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <VegDot
                                vegType={dish.veg_type}
                                jainFriendly={dish.jain_friendly}
                              />
                              <h4 className="text-sm font-bold text-[color:var(--brown)]">
                                {dish.name}
                              </h4>
                              {dish.jain_friendly && (
                                <span className="rounded-full bg-[color:var(--teal)]/15 px-2 py-0.5 text-[10px] font-bold text-[#165e56]">
                                  Jain
                                </span>
                              )}
                              {dish.spice_level > 0 && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[color:var(--orange)]"
                                  title={`Spice level ${dish.spice_level}/5`}
                                >
                                  <Flame className="h-3 w-3" />
                                  {dish.spice_level}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[rgba(61,36,21,0.7)]">{dDesc.text}</p>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[rgba(61,36,21,0.65)]">
                              <span className="font-display text-sm text-[color:var(--red)]">
                                ₹{dish.price}
                              </span>
                              <span>Prep {dish.prep_minutes}m</span>
                              <span className="inline-flex items-center gap-0.5 font-semibold">
                                <Star className="h-3 w-3 text-[color:var(--yellow)] fill-[color:var(--yellow)]" />
                                {dish.rating.toFixed(1)}
                              </span>
                              {dish.allergens.length > 0 && (
                                <span className="text-[rgba(61,36,21,0.5)]">
                                  Allergens: {dish.allergens.join(", ")}
                                </span>
                              )}
                            </div>
                            {!dish.safe_for_user && dish.blocked_reason && (
                              <p className="inline-flex items-center gap-1 rounded-full bg-[color:var(--red)]/10 px-2.5 py-0.5 text-[10.5px] font-semibold text-[color:var(--red-deep)]">
                                <ShieldAlert className="h-3 w-3 shrink-0" />
                                {dish.blocked_reason}
                              </p>
                            )}
                          </div>

                          <div className="shrink-0">
                            {dish.safe_for_user && menuData.restaurant.is_open ? (
                              <button
                                type="button"
                                disabled={addingDishId === dish.dish_id || !dish.is_available}
                                onClick={() => handleAddDish(dish)}
                                className="btn-pill text-[11px]! py-1.5! disabled:opacity-40"
                              >
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                {addingDishId === dish.dish_id ? "ADDING..." : "ADD TO CART"}
                              </button>
                            ) : (
                              <span className="inline-block rounded-full border border-[rgba(61,36,21,0.18)] bg-[color:var(--cream)] px-3 py-1.5 text-[11px] font-bold text-[rgba(61,36,21,0.55)]">
                                {!menuData.restaurant.is_open ? "Closed" : "Blocked"}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </section>
        ) : (
          /* Restaurant Discovery Grid */
          <section className="space-y-4">
            {user.allergens.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[color:var(--red)]/30 bg-[color:var(--red)]/8 px-3.5 py-2 text-[11.5px] text-[color:var(--red-deep)]">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  <strong>Allergy Shield active:</strong> Blocking all dishes containing{" "}
                  <strong>{user.allergens.map((a) => a.replace("_", " ")).join(", ")}</strong>{" "}
                  across all {restaurants.length} restaurants in {selectedCity}.
                </span>
              </div>
            )}
            {/* Search, Sort & Open Toggle */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3.5 top-2.5 h-3.5 w-3.5 text-[rgba(61,36,21,0.45)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search restaurants, cuisines, or dishes in ${selectedCity}...`}
                  className="w-full rounded-full border border-[rgba(61,36,21,0.24)] bg-[#fffaf1] pl-9 pr-4 py-2 text-xs text-[color:var(--brown)] placeholder:text-[rgba(61,36,21,0.45)] focus:border-[color:var(--red)] focus:outline-none"
                />
              </div>
              <select
                aria-label="Sort restaurants"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="rounded-full border border-[rgba(61,36,21,0.24)] bg-[#fffaf1] px-3.5 py-2 text-xs font-semibold text-[color:var(--brown)] focus:border-[color:var(--red)] focus:outline-none"
              >
                <option value="rating">Sort: Top Rated</option>
                <option value="eta">Sort: Fastest ETA</option>
                <option value="delivery">Sort: Lowest Delivery Fee</option>
              </select>
              <label className="flex items-center gap-1.5 rounded-full border border-[rgba(61,36,21,0.24)] bg-[#fffaf1] px-3.5 py-2 text-xs font-bold text-[color:var(--brown)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={openOnly}
                  onChange={(e) => setOpenOnly(e.target.checked)}
                  className="accent-[color:var(--red)]"
                />
                Open only
              </label>
            </div>

            {/* Cuisine Filter Pills */}
            {cuisines.length > 2 && (
              <div className="flex flex-wrap gap-1.5">
                {cuisines.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCuisineFilter(c)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                      cuisineFilter === c
                        ? "border-[color:var(--brown)] bg-[color:var(--brown)] text-[color:var(--cream)]"
                        : "border-[rgba(61,36,21,0.2)] bg-[color:var(--cream-soft)] text-[color:var(--brown)] hover:bg-[#fffaf1]"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}

            {error && (
              <div className="rounded-2xl border border-[color:var(--red)]/35 bg-[color:var(--red)]/10 px-4 py-2.5 text-xs font-semibold text-[color:var(--red-deep)]">
                {error}
              </div>
            )}

            {loading ? (
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                {Array.from({ length: 4 }, (_, i) => (
                  <div
                    key={i}
                    className="h-48 rounded-[22px] border border-[rgba(61,36,21,0.14)] bg-[color:var(--cream-soft)] p-4 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredRestaurants.length === 0 ? (
              <div className="rounded-[24px] border-2 border-dashed border-[rgba(61,36,21,0.2)] bg-[color:var(--cream-soft)] p-8 text-center">
                <Store className="mx-auto h-8 w-8 text-[rgba(61,36,21,0.3)]" aria-hidden="true" />
                <p className="font-display mt-2 text-base text-[color:var(--brown)]">
                  No kitchens match in {selectedCity}
                </p>
                <p className="mt-1 text-xs font-medium text-[rgba(61,36,21,0.65)]">
                  Try clearing your search, switching cuisine, or showing closed kitchens.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {filteredRestaurants.map((rest) => {
                  const desc = getDescText(rest.description);
                  return (
                    <article
                      key={rest.restaurant_id}
                      className="twiggy-card flex flex-col justify-between overflow-hidden rounded-[22px] transition hover:-translate-y-0.5 hover:border-[color:var(--red)]/40"
                    >
                      <div className="h-1.5 w-full bg-gradient-to-r from-[color:var(--red)] via-[color:var(--orange)] to-[color:var(--yellow)]" />
                      <div className="flex flex-1 flex-col justify-between p-4">
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h3 className="font-display truncate text-[17px] leading-tight text-[color:var(--brown)]">
                                  {rest.name}
                                </h3>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    rest.is_open
                                      ? "bg-[color:var(--teal)] text-white"
                                      : "bg-[color:var(--red)] text-white"
                                  }`}
                                >
                                  {rest.is_open ? "Open" : "Closed"}
                                </span>
                              </div>
                              <p className="mt-0.5 text-[11px] font-semibold text-[color:var(--rust)]">
                                {rest.cuisine} · {rest.open_hours}
                              </p>
                            </div>
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[color:var(--brown)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--yellow)]">
                              <Star className="h-3 w-3 fill-current" />
                              {rest.rating.toFixed(1)}
                            </span>
                          </div>

                          <p className="line-clamp-2 text-xs text-[rgba(61,36,21,0.74)]">{desc.text}</p>

                          {desc.sanitized && (
                            <div className="inline-flex items-center gap-1 rounded-full bg-[color:var(--wine)] px-2.5 py-0.5 text-[10px] font-bold text-[color:var(--cream)]">
                              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                              Security Shield · Injection Neutralized
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[rgba(61,36,21,0.68)]">
                            <span className="inline-flex items-center gap-1 font-bold text-[color:var(--orange)]">
                              <Clock className="h-3 w-3" />
                              {rest.eta_mins} min
                            </span>
                            <span>{rest.distance_km} km</span>
                            <span>Del ₹{rest.delivery_fee}</span>
                            <span className="inline-flex items-center gap-1 text-[#165e56] font-bold">
                              <Utensils className="h-3 w-3" />
                              {rest.safe_matching_dish_count} safe dishes
                            </span>
                          </div>

                          {rest.top_safe_dishes.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {rest.top_safe_dishes.slice(0, 3).map((d) => (
                                <span
                                  key={d.dish_id}
                                  className="rounded-full border border-[rgba(61,36,21,0.12)] bg-[#fffaf1] px-2.5 py-0.5 text-[10.5px] font-medium text-[color:var(--brown)]"
                                >
                                  {d.name} · ₹{d.price}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="mt-3.5 flex items-center gap-2 border-t border-dashed border-[rgba(61,36,21,0.15)] pt-3">
                          <button
                            type="button"
                            onClick={() => openMenu(rest.restaurant_id)}
                            className="btn-pill flex-1 bg-[color:var(--brown)]! text-[color:var(--cream)]! text-[11px]! py-1.5!"
                          >
                            VIEW MENU
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onAskGenie(
                                `Show me top safe dishes from ${rest.name} in ${rest.city} and help me pick something under my budget.`,
                              )
                            }
                            className="btn-pill text-[11px]! py-1.5!"
                          >
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                            ASK GENIE
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
