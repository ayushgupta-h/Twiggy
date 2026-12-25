import type { SupportedCity } from "@/src/domain/cities";

export const SITE_URL = "https://twiggy-rosy.vercel.app";

export interface LandingCityPoster {
  city: SupportedCity;
  greeting: string;
  tagline: string;
  kitchens: number;
  dishes: number;
  bg: string;
  image: string;
  alt: string;
  prompt: string;
}

export const TWIGGY_TICKER_ITEMS = [
  "BIRYANI",
  "MASALA DOSA",
  "JAIN SAFE",
  "PANEER TIKKA",
  "STREET CHAAT",
  "SMART COMBOS",
  "HINGLISH VOICE",
  "KULFI FALOODA",
] as const;

export const TWIGGY_CITIES: readonly LandingCityPoster[] = [
  {
    city: "Bengaluru",
    greeting: "Namaskara!",
    tagline: "Filter coffee mornings, crisp dosas, and allergen-checked bowls across Indiranagar & MG Road.",
    kitchens: 20,
    dishes: 500,
    bg: "var(--orange)",
    image: "/images/landing/dosa.jpg",
    alt: "Crispy golden Mysore masala dosa served with chutneys and sambar in Bengaluru",
    prompt: "Find open veg restaurants in Bengaluru with crispy masala dosa under ₹350",
  },
  {
    city: "Hyderabad",
    greeting: "Adaab!",
    tagline: "Saffron dum biryani sealed in copper handis with exact Haversine ETAs from Banjara Hills.",
    kitchens: 20,
    dishes: 500,
    bg: "#d0200f",
    image: "/images/landing/biryani.jpg",
    alt: "Hyderabadi dum biryani in a copper handi with saffron rice and mint",
    prompt: "Order Hyderabadi dum biryani under ₹380 arriving in under 35 minutes",
  },
  {
    city: "Mumbai",
    greeting: "Namaskar!",
    tagline: "Tangy chaat, smoky grills, and Jain-safe dinners guarded by code-level allergen firewalls.",
    kitchens: 20,
    dishes: 500,
    bg: "var(--wine)",
    image: "/images/landing/chaat.jpg",
    alt: "Vibrant Indian street chaat garnished with pomegranate, chutneys, and sev",
    prompt: "Show spicy street chaat and Jain-safe snacks in Mumbai under ₹300",
  },
  {
    city: "Delhi",
    greeting: "Sat Sri Akal!",
    tagline: "Charred tandoori paneer, buttery naans, and smart combos built under your budget ceiling.",
    kitchens: 20,
    dishes: 500,
    bg: "var(--rust)",
    image: "/images/landing/paneer.jpg",
    alt: "Charred tandoori paneer tikka skewers with mint chutney and lime",
    prompt: "Build a smart combo with paneer tikka, bread, and drink in Delhi under ₹500",
  },
  {
    city: "Chennai",
    greeting: "Vanakkam!",
    tagline: "Authentic Chettinad feasts, coastal flavors, and closed-kitchen guardrails that never mislead.",
    kitchens: 20,
    dishes: 500,
    bg: "var(--teal)",
    image: "/images/landing/chennai-thali.jpg",
    alt: "South Indian Chettinad banana-leaf thali with dosa, sambar, chutneys, and filter coffee",
    prompt: "Find open South Indian meals in Chennai under 30 minutes delivery ETA",
  },
  {
    city: "Pune",
    greeting: "Kasa Kay!",
    tagline: "Late-night kulfi falooda, Hinglish voice ordering, and live group carts from Koregaon Park.",
    kitchens: 20,
    dishes: 500,
    bg: "var(--magenta)",
    image: "/images/landing/kulfi.jpg",
    alt: "Royal mango kulfi falooda dessert garnished with pistachios and saffron",
    prompt: "Find sweet desserts and mango kulfi falooda in Pune under ₹250",
  },
];

export const TWIGGY_STATS = [
  { key: "dishes", value: 3000, suffix: "+", label: "VERIFIED DISHES" },
  { key: "kitchens", value: 120, suffix: "", label: "LIVE KITCHENS" },
  { key: "tools", value: 13, suffix: "", label: "STATELESS MCP TOOLS" },
] as const;

export const TWIGGY_MENU_LINKS = [
  {
    label: "ORDER WITH GENIE",
    note: "Launch the live AI chat & cart workspace",
    action: "auth" as const,
  },
  {
    label: "6 INDIAN CITIES",
    note: "Bengaluru, Hyderabad, Mumbai, Delhi, Chennai & Pune",
    href: "#cities",
    action: "scroll" as const,
  },
  {
    label: "SAFETY & MCP",
    note: "Allergen firewalls, prompt-injection shield & GST math",
    href: "#guardrails",
    action: "scroll" as const,
  },
  {
    label: "HOW GENIE WORKS",
    note: "Two-step confirmation_id lock & live SSE tracking",
    href: "#delivering",
    action: "scroll" as const,
  },
  {
    label: "SIGN IN / DEMO",
    note: "Google Sign-In or demo@twiggy.app in one click",
    action: "auth" as const,
  },
] as const;

export const TWIGGY_HERO_DISH = {
  name: "HYDERABADI DUM BIRYANI",
  meta: "₹320 · 28m ETA · MCP SAFE",
  image: "/images/landing/biryani.jpg",
  alt: "Steaming Hyderabadi Dum Biryani in a copper handi with saffron rice",
} as const;

export const TWIGGY_DELIVERING_MEDIA = {
  badgeImage: "/images/landing/chennai-thali.jpg",
  badgeAlt: "South Indian Chettinad banana-leaf thali prepared by Twiggy Genie kitchens",
  topCapsuleImage: "/images/landing/kulfi.jpg",
  topCapsuleAlt: "Royal mango kulfi falooda dessert",
  bottomCapsuleImage: "/images/landing/dosa.jpg",
  bottomCapsuleAlt: "Crispy Mysore masala dosa",
} as const;

export const TWIGGY_BENTO_MEDIA = {
  guardrailsImage: "/images/landing/paneer.jpg",
  guardrailsAlt: "Charred tandoori paneer tikka guarded by allergen checks",
  feastImage: "/images/landing/group-feast.jpg",
  feastAlt: "Indian group feast with biryani, paneer tikka, naan, and mango lassi",
  chaatImage: "/images/landing/chaat.jpg",
  chaatAlt: "Indian street chaat with live order tracking",
} as const;

export const TWIGGY_LANDING_ASSETS = [
  TWIGGY_HERO_DISH.image,
  TWIGGY_DELIVERING_MEDIA.badgeImage,
  TWIGGY_DELIVERING_MEDIA.topCapsuleImage,
  TWIGGY_DELIVERING_MEDIA.bottomCapsuleImage,
  TWIGGY_BENTO_MEDIA.guardrailsImage,
  TWIGGY_BENTO_MEDIA.feastImage,
  TWIGGY_BENTO_MEDIA.chaatImage,
  ...TWIGGY_CITIES.map((c) => c.image),
];
