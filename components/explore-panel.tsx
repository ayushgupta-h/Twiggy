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
    ? "border-emerald-600"
    : isEgg
      ? "border-amber-600"
      : "border-red-600";
  const dotColor = isVeg ? "bg-emerald-600" : isEgg ? "bg-amber-600" : "bg-red-600";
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
    <div className="flex-1 overflow-y-auto bg-neutral-50/40 px-4 py-5 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-5">
        {/* City Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-neutral-900">Explore {selectedCity}</h2>
            <p className="text-xs text-neutral-500">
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
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition cursor-pointer ${
                    active
                      ? "border-orange-500 bg-orange-600 text-white shadow-xs"
                      : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50"
                  }`}
                >
                  {city}
                </button>
              );
            })}
          </div>
        </div>

        {/* City Info Summary Card */}
        <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold text-orange-700">
                  <MapPin className="h-3 w-3" aria-hidden="true" />
                  {cityInfo.defaultAddress}
                </span>
                {weather && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-0.5 text-[11px] font-medium text-neutral-700">
                    {weatherIcon}
                    {weather.condition_label} · {weather.meal_window}
                  </span>
                )}
              </div>
              <p className="text-xs text-neutral-500">
                Showing kitchens filtered for{" "}
                <span className="font-semibold uppercase text-neutral-800">{user.diet}</span>
                {user.allergens.length > 0
                  ? ` and excluding ${user.allergens.join(", ")}`
                  : " (no saved allergens)"}
                .
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenProfile}
              className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Guardrails
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5 border-t border-neutral-100 pt-3">
            <div>
              <p className="text-[11px] text-neutral-500">Open kitchens</p>
              <p className="text-lg font-bold text-neutral-900">
                {loading ? "—" : cityStats.openCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-neutral-500">Safe dishes available</p>
              <p className="text-lg font-bold text-emerald-700">
                {loading ? "—" : cityStats.totalSafeDishes}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-neutral-500">Avg delivery ETA</p>
              <p className="text-lg font-bold text-orange-600">
                {loading || !cityStats.avgEta ? "—" : `${cityStats.avgEta} min`}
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
                className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to {selectedCity} kitchens
              </button>

              {menuData && (
                <button
                  type="button"
                  onClick={() =>
                    onAskGenie(
                      `Recommend the best safe dishes from ${menuData.restaurant.name} in ${menuData.restaurant.city} under my budget.`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-full bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Ask Genie about this menu
                </button>
              )}
            </div>

            {cartNotice && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  cartNotice.kind === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-red-200 bg-red-50 text-red-700"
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
                    className="font-semibold underline hover:opacity-80 cursor-pointer"
                  >
                    Checkout in Genie →
                  </button>
                )}
              </div>
            )}

            {menuLoading || !menuData ? (
              <div className="rounded-2xl border border-neutral-200 bg-white p-8 text-center text-xs text-neutral-500 animate-pulse">
                Loading sanitized menu &amp; running diet/allergen checks...
              </div>
            ) : (
              <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs space-y-4">
                {(() => {
                  const restDesc = getDescText(menuData.restaurant.description);
                  return (
                    <div className="space-y-2 border-b border-neutral-100 pb-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-bold text-neutral-900">
                              {menuData.restaurant.name}
                            </h3>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                menuData.restaurant.is_open
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-red-50 text-red-700 border border-red-200"
                              }`}
                            >
                              {menuData.restaurant.is_open ? "Open Now" : "Closed"}
                            </span>
                            {restDesc.sanitized && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-800">
                                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                                Security Shield · Sanitized
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-neutral-500">
                            {menuData.restaurant.cuisine} · {menuData.restaurant.open_hours} ·{" "}
                            {menuData.restaurant.distance_km} km away
                          </p>
                          <p className="mt-1.5 text-xs text-neutral-600">{restDesc.text}</p>
                        </div>
                        <div className="text-right text-xs">
                          <div className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 font-bold text-white">
                            <Star className="h-3 w-3 fill-current" />
                            {menuData.restaurant.rating.toFixed(1)}
                          </div>
                          <div className="mt-1 font-semibold text-orange-600">
                            ~{menuData.restaurant.eta_mins} min ETA
                          </div>
                          <div className="text-[11px] text-neutral-500">
                            Del ₹{menuData.restaurant.delivery_fee} · Pkg ₹
                            {menuData.restaurant.packaging_fee}
                          </div>
                        </div>
                      </div>

                      {!menuData.restaurant.is_open && (
                        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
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
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-neutral-400" />
                    <input
                      type="text"
                      value={menuQuery}
                      onChange={(e) => setMenuQuery(e.target.value)}
                      placeholder="Search dishes in this menu..."
                      className="w-full rounded-xl border border-neutral-300 pl-8 pr-3 py-1.5 text-xs focus:border-orange-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-neutral-500">
                      <strong className="text-emerald-700">{menuData.safe_count}</strong> safe
                    </span>
                    {menuData.filtered_unsafe_count > 0 && (
                      <label className="flex items-center gap-1.5 cursor-pointer text-neutral-600">
                        <input
                          type="checkbox"
                          checked={showBlocked}
                          onChange={(e) => setShowBlocked(e.target.checked)}
                          className="accent-orange-600"
                        />
                        Show blocked ({menuData.filtered_unsafe_count})
                      </label>
                    )}
                  </div>
                </div>

                {/* Dishes List */}
                <div className="divide-y divide-neutral-100">
                  {visibleMenuDishes.length === 0 ? (
                    <p className="py-6 text-center text-xs text-neutral-500">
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
                              <h4 className="text-sm font-semibold text-neutral-900">
                                {dish.name}
                              </h4>
                              {dish.jain_friendly && (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                  Jain
                                </span>
                              )}
                              {dish.spice_level > 0 && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-[10px] text-orange-600"
                                  title={`Spice level ${dish.spice_level}/5`}
                                >
                                  <Flame className="h-3 w-3" />
                                  {dish.spice_level}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-neutral-500">{dDesc.text}</p>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-neutral-500">
                              <span className="font-bold text-neutral-900">₹{dish.price}</span>
                              <span>Prep {dish.prep_minutes}m</span>
                              <span className="inline-flex items-center gap-0.5">
                                <Star className="h-3 w-3 text-amber-500 fill-amber-500" />
                                {dish.rating.toFixed(1)}
                              </span>
                              {dish.allergens.length > 0 && (
                                <span className="text-neutral-400">
                                  Allergens: {dish.allergens.join(", ")}
                                </span>
                              )}
                            </div>
                            {!dish.safe_for_user && dish.blocked_reason && (
                              <p className="inline-flex items-center gap-1 rounded bg-red-50 px-2 py-0.5 text-[10.5px] font-medium text-red-700">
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
                                className="inline-flex items-center gap-1 rounded-xl border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-600 hover:text-white disabled:opacity-40 transition cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                {addingDishId === dish.dish_id ? "Adding..." : "Add to Cart"}
                              </button>
                            ) : (
                              <span className="inline-block rounded-xl border border-neutral-200 bg-neutral-100 px-3 py-1.5 text-[11px] font-medium text-neutral-500">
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
            {/* Search, Sort & Open Toggle */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-neutral-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search restaurants, cuisines, or dishes in ${selectedCity}...`}
                  className="w-full rounded-xl border border-neutral-300 bg-white pl-8 pr-3 py-2 text-xs focus:border-orange-500 focus:outline-none"
                />
              </div>
              <select
                aria-label="Sort restaurants"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-700 focus:border-orange-500 focus:outline-none"
              >
                <option value="rating">Sort: Top Rated</option>
                <option value="eta">Sort: Fastest ETA</option>
                <option value="delivery">Sort: Lowest Delivery Fee</option>
              </select>
              <label className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-medium text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={openOnly}
                  onChange={(e) => setOpenOnly(e.target.checked)}
                  className="accent-orange-600"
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
                    className={`rounded-full border px-3 py-1 text-[11px] font-medium transition cursor-pointer ${
                      cuisineFilter === c
                        ? "border-neutral-900 bg-neutral-900 text-white"
                        : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                {error}
              </div>
            )}

            {loading ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {Array.from({ length: 4 }, (_, i) => (
                  <div
                    key={i}
                    className="h-44 rounded-2xl border border-neutral-200 bg-white p-4 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredRestaurants.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-8 text-center">
                <Store className="mx-auto h-8 w-8 text-neutral-300" aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold text-neutral-800">
                  No kitchens match your filter in {selectedCity}
                </p>
                <p className="mt-1 text-xs text-neutral-500">
                  Try clearing your search, switching cuisine, or showing closed kitchens.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredRestaurants.map((rest) => {
                  const desc = getDescText(rest.description);
                  return (
                    <article
                      key={rest.restaurant_id}
                      className="flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs transition hover:border-orange-300"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="truncate text-sm font-bold text-neutral-900">
                                {rest.name}
                              </h3>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  rest.is_open
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-red-50 text-red-700"
                                }`}
                              >
                                {rest.is_open ? "Open" : "Closed"}
                              </span>
                            </div>
                            <p className="text-[11px] text-neutral-500">
                              {rest.cuisine} · {rest.open_hours}
                            </p>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                            <Star className="h-3 w-3 fill-current" />
                            {rest.rating.toFixed(1)}
                          </span>
                        </div>

                        <p className="line-clamp-2 text-xs text-neutral-600">{desc.text}</p>

                        {desc.sanitized && (
                          <div className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-800">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            Security Shield · Injection Neutralized
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-neutral-500">
                          <span className="inline-flex items-center gap-1 font-medium text-orange-600">
                            <Clock className="h-3 w-3" />
                            {rest.eta_mins} min
                          </span>
                          <span>{rest.distance_km} km</span>
                          <span>Del ₹{rest.delivery_fee}</span>
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <Utensils className="h-3 w-3" />
                            {rest.safe_matching_dish_count} safe dishes
                          </span>
                        </div>

                        {rest.top_safe_dishes.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {rest.top_safe_dishes.slice(0, 3).map((d) => (
                              <span
                                key={d.dish_id}
                                className="rounded-md bg-neutral-100 px-2 py-0.5 text-[10.5px] text-neutral-700"
                              >
                                {d.name} · ₹{d.price}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="mt-3 flex items-center gap-2 border-t border-neutral-100 pt-3">
                        <button
                          type="button"
                          onClick={() => openMenu(rest.restaurant_id)}
                          className="flex-1 rounded-xl bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800 cursor-pointer"
                        >
                          View Menu
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onAskGenie(
                              `Show me top safe dishes from ${rest.name} in ${rest.city} and help me pick something under my budget.`,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100 cursor-pointer"
                        >
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          Ask Genie
                        </button>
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
