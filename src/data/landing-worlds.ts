export type IngredientKind =
  | "leaf"
  | "spice"
  | "seed"
  | "ring"
  | "droplet"
  | "petal";

export interface FloatingIngredientSpec {
  id: string;
  kind: IngredientKind;
  color: string;
  layer: "bg" | "mid" | "fg";
  x: number; // % from left
  y: number; // % from top
  size: number; // px
  rotate: number; // deg
  duration: number; // sec
  mobileVisible?: boolean;
}

export interface FoodWorld {
  id: "biryani" | "dosa" | "paneer" | "chaat" | "kulfi";
  name: string;
  shortName: string;
  subtitle: string;
  bgText: string;
  price: number;
  city: string;
  etaMins: number;
  dietBadge: string;
  spiceLabel: string;
  description: string;
  geniePrompt: string;
  image: string;
  alt: string;
  theme: {
    bg: string;
    bgSecondary: string;
    accent: string;
    accentText: string;
    glow: string;
    badgeBg: string;
  };
  guardrailTrace: Array<{
    label: string;
    detail: string;
    tone: "tool" | "safe" | "gate";
  }>;
  ingredients: FloatingIngredientSpec[];
}

export interface ComboOffer {
  id: string;
  name: string;
  tagline: string;
  itemsLabel: string;
  price: number;
  savings: string;
  badge: string;
  bg: string;
  accent: string;
  accentText: string;
  images: string[];
  geniePrompt: string;
}

export const FOOD_WORLDS: FoodWorld[] = [
  {
    id: "biryani",
    name: "Royal Hyderabadi Dum Biryani",
    shortName: "Dum Biryani",
    subtitle: "Slow-Sealed Saffron & Ember Spice",
    bgText: "ROYAL DUM",
    price: 329,
    city: "Hyderabad",
    etaMins: 28,
    dietBadge: "Allergen-Checked",
    spiceLabel: "Medium-Hot",
    description:
      "Fragrant long-grain basmati slow-cooked with golden caramelized onions, fresh mint, and royal dum spices — screened against your allergens before a single item enters your cart.",
    geniePrompt: "Order Royal Hyderabadi Dum Biryani under ₹380 arriving under 35 mins",
    image: "/images/landing/biryani.jpg",
    alt: "Steaming Royal Hyderabadi Dum Biryani in a copper handi with saffron rice and mint leaves",
    theme: {
      bg: "#8A1F10",
      bgSecondary: "#521008",
      accent: "#FFC145",
      accentText: "#171108",
      glow: "#E65B19",
      badgeBg: "rgba(255, 193, 69, 0.16)",
    },
    guardrailTrace: [
      { label: "search_restaurants", detail: "Hyderabad · open_only=true · 28m ETA", tone: "tool" },
      { label: "Allergen Firewall", detail: "Scanned nuts & dairy synonyms · PASS", tone: "safe" },
      { label: "preview_order", detail: "Single-use confirmation_id minted (5m TTL)", tone: "gate" },
    ],
    ingredients: [
      { id: "b1", kind: "leaf", color: "#4ADE80", layer: "fg", x: 10, y: 24, size: 38, rotate: -22, duration: 6.2, mobileVisible: true },
      { id: "b2", kind: "spice", color: "#FACC15", layer: "mid", x: 86, y: 20, size: 30, rotate: 42, duration: 5.8, mobileVisible: true },
      { id: "b3", kind: "seed", color: "#FDE68A", layer: "bg", x: 22, y: 74, size: 18, rotate: 18, duration: 7.4 },
      { id: "b4", kind: "ring", color: "#F59E0B", layer: "mid", x: 78, y: 70, size: 34, rotate: -14, duration: 6.8, mobileVisible: true },
      { id: "b5", kind: "petal", color: "#FB923C", layer: "fg", x: 46, y: 12, size: 22, rotate: 35, duration: 5.4 },
      { id: "b6", kind: "leaf", color: "#22C55E", layer: "bg", x: 64, y: 80, size: 24, rotate: 60, duration: 8.1 },
      { id: "b7", kind: "spice", color: "#FDBA74", layer: "mid", x: 14, y: 54, size: 24, rotate: -48, duration: 6.5 },
      { id: "b8", kind: "droplet", color: "#F59E0B", layer: "bg", x: 90, y: 48, size: 16, rotate: 10, duration: 7.2 },
    ],
  },
  {
    id: "dosa",
    name: "Crispy Mysore Masala Dosa",
    shortName: "Masala Dosa",
    subtitle: "Golden Crunch With Three Chutneys",
    bgText: "CRISP IT",
    price: 189,
    city: "Bengaluru",
    etaMins: 22,
    dietBadge: "Veg · Jain Ready",
    spiceLabel: "Medium",
    description:
      "Paper-thin fermented crepe griddled to golden perfection with red garlic spread, fluffy potato masala, and vibrant chutneys — filtered live by your city's weather and meal window.",
    geniePrompt: "Order a crispy Masala Dosa in Bengaluru under ₹250 with quick delivery",
    image: "/images/landing/dosa.jpg",
    alt: "Golden crispy Mysore Masala Dosa rolled on dark slate with coconut, sambar, and garlic chutney",
    theme: {
      bg: "#9E6606",
      bgSecondary: "#5A3703",
      accent: "#FFE47A",
      accentText: "#1C1404",
      glow: "#F6C322",
      badgeBg: "rgba(255, 228, 122, 0.16)",
    },
    guardrailTrace: [
      { label: "get_contextual_suggestions", detail: "Open-Meteo live weather · Breakfast/Chai boost", tone: "tool" },
      { label: "Diet Firewall", detail: "veg & jain rules verified in Postgres", tone: "safe" },
      { label: "view_cart", detail: "Reconciled pricing: GST + fees matched", tone: "gate" },
    ],
    ingredients: [
      { id: "d1", kind: "seed", color: "#FEF08A", layer: "mid", x: 12, y: 20, size: 22, rotate: 30, duration: 6.1, mobileVisible: true },
      { id: "d2", kind: "leaf", color: "#84CC16", layer: "fg", x: 84, y: 24, size: 36, rotate: -35, duration: 6.6, mobileVisible: true },
      { id: "d3", kind: "droplet", color: "#FFF7ED", layer: "mid", x: 20, y: 76, size: 26, rotate: 16, duration: 5.9, mobileVisible: true },
      { id: "d4", kind: "spice", color: "#EF4444", layer: "fg", x: 76, y: 72, size: 30, rotate: 50, duration: 6.9 },
      { id: "d5", kind: "ring", color: "#FDE047", layer: "bg", x: 54, y: 14, size: 32, rotate: -18, duration: 7.7 },
      { id: "d6", kind: "seed", color: "#FDBA74", layer: "bg", x: 88, y: 52, size: 18, rotate: 24, duration: 6.3 },
      { id: "d7", kind: "leaf", color: "#4ADE80", layer: "bg", x: 15, y: 48, size: 22, rotate: -62, duration: 8.0 },
      { id: "d8", kind: "petal", color: "#FDE68A", layer: "mid", x: 64, y: 82, size: 20, rotate: 12, duration: 6.0 },
    ],
  },
  {
    id: "paneer",
    name: "Smoky Tandoori Paneer Tikka",
    shortName: "Paneer Tikka",
    subtitle: "Char-Grilled Over Live Coals",
    bgText: "TANDOOR",
    price: 279,
    city: "Delhi",
    etaMins: 26,
    dietBadge: "Veg · Protein Rich",
    spiceLabel: "Chatpata",
    description:
      "Thick artisan paneer cubes marinated in roasted Kashmiri chili, hung curd, and ajwain — try ordering in Hinglish like 'kam teekha paneer tikka 300 ke andar' and watch Genie normalize every constraint.",
    geniePrompt: "Bhai kam teekha tandoori paneer tikka 300 ke andar dikhao",
    image: "/images/landing/paneer.jpg",
    alt: "Char-grilled Tandoori Paneer Tikka skewers with bell peppers, lime wedge, and fresh cilantro",
    theme: {
      bg: "#991B1B",
      bgSecondary: "#540C0C",
      accent: "#FFDA87",
      accentText: "#1E0E08",
      glow: "#EE6425",
      badgeBg: "rgba(255, 218, 135, 0.16)",
    },
    guardrailTrace: [
      { label: "hinglish.ts", detail: "'kam teekha' → spice=mild · '300 ke andar' → max_price=300", tone: "tool" },
      { label: "OWASP Sanitizer", detail: "Catalog descriptions scrubbed · _untrusted flag", tone: "safe" },
      { label: "add_to_cart", detail: "Atomic swap supported via replace_dish_id", tone: "gate" },
    ],
    ingredients: [
      { id: "p1", kind: "ring", color: "#FCD34D", layer: "fg", x: 11, y: 26, size: 34, rotate: 20, duration: 6.4, mobileVisible: true },
      { id: "p2", kind: "leaf", color: "#4ADE80", layer: "mid", x: 85, y: 18, size: 32, rotate: -28, duration: 5.7, mobileVisible: true },
      { id: "p3", kind: "spice", color: "#FB923C", layer: "fg", x: 80, y: 74, size: 28, rotate: 38, duration: 6.2, mobileVisible: true },
      { id: "p4", kind: "droplet", color: "#FCA5A5", layer: "bg", x: 24, y: 78, size: 22, rotate: -10, duration: 7.3 },
      { id: "p5", kind: "seed", color: "#FDE68A", layer: "bg", x: 48, y: 11, size: 16, rotate: 45, duration: 6.8 },
      { id: "p6", kind: "petal", color: "#F97316", layer: "mid", x: 16, y: 55, size: 24, rotate: -50, duration: 6.1 },
      { id: "p7", kind: "ring", color: "#FDBA74", layer: "bg", x: 90, y: 46, size: 26, rotate: 12, duration: 7.9 },
      { id: "p8", kind: "leaf", color: "#22C55E", layer: "mid", x: 60, y: 84, size: 24, rotate: 52, duration: 6.5 },
    ],
  },
  {
    id: "chaat",
    name: "Crunch Street Dahi Papdi Chaat",
    shortName: "Street Chaat",
    subtitle: "Tangy, Crisp & Bursting With Colour",
    bgText: "CHATPATA",
    price: 169,
    city: "Mumbai",
    etaMins: 19,
    dietBadge: "Veg · Jain Options",
    spiceLabel: "Zesty",
    description:
      "Crisp golden papdi layered with whipped dahi, emerald mint chutney, ruby pomegranate, and fine sev — perfect for evening cravings and shared Group Orders with live cost splits.",
    geniePrompt: "Suggest a tangy street chaat platter under ₹200 with fast delivery",
    image: "/images/landing/chaat.jpg",
    alt: "Vibrant Indian street dahi papdi chaat platter with mint chutney, golden sev, and pomegranate seeds",
    theme: {
      bg: "#144724",
      bgSecondary: "#0B2914",
      accent: "#C2F254",
      accentText: "#0C2111",
      glow: "#9DCB42",
      badgeBg: "rgba(194, 242, 84, 0.16)",
    },
    guardrailTrace: [
      { label: "create_group_order", detail: "Shareable link · per-friend diet filtering", tone: "tool" },
      { label: "Cross-Allergen Check", detail: "Flags shared-cart conflicts before lock", tone: "safe" },
      { label: "track_order (SSE)", detail: "Live PLACED → DELIVERED status stream", tone: "gate" },
    ],
    ingredients: [
      { id: "c1", kind: "petal", color: "#FB7185", layer: "fg", x: 12, y: 22, size: 26, rotate: 14, duration: 5.9, mobileVisible: true },
      { id: "c2", kind: "leaf", color: "#A3E635", layer: "fg", x: 84, y: 26, size: 38, rotate: -30, duration: 6.7, mobileVisible: true },
      { id: "c3", kind: "droplet", color: "#4ADE80", layer: "mid", x: 18, y: 74, size: 24, rotate: 22, duration: 6.2, mobileVisible: true },
      { id: "c4", kind: "seed", color: "#FDE047", layer: "mid", x: 78, y: 70, size: 20, rotate: -40, duration: 5.6 },
      { id: "c5", kind: "ring", color: "#BEF264", layer: "bg", x: 52, y: 12, size: 30, rotate: 18, duration: 7.5 },
      { id: "c6", kind: "petal", color: "#F43F5E", layer: "bg", x: 64, y: 82, size: 20, rotate: 55, duration: 7.1 },
      { id: "c7", kind: "spice", color: "#FACC15", layer: "mid", x: 90, y: 50, size: 26, rotate: -15, duration: 6.4 },
      { id: "c8", kind: "leaf", color: "#22C55E", layer: "bg", x: 14, y: 50, size: 24, rotate: 48, duration: 8.2 },
    ],
  },
  {
    id: "kulfi",
    name: "Royal Mango Kulfi & Rose Falooda",
    shortName: "Mango Kulfi",
    subtitle: "Velvety Saffron, Pistachio & Rose",
    bgText: "SWEET BLISS",
    price: 219,
    city: "Pune",
    etaMins: 24,
    dietBadge: "Veg · Sweet Treat",
    spiceLabel: "Cooling",
    description:
      "Slow-reduced Alphonso mango kulfi crowned with silky rose falooda, saffron strands, and crushed pistachios — with hard-gated >₹2,000 party-order confirmation built right into the backend.",
    geniePrompt: "Find sweet mango kulfi or dessert under ₹250 near me",
    image: "/images/landing/kulfi.jpg",
    alt: "Royal Indian Mango Kulfi and Rose Falooda garnished with saffron strands, pistachios, and rose petals",
    theme: {
      bg: "#4D2B8A",
      bgSecondary: "#2A154E",
      accent: "#FDE68A",
      accentText: "#21113B",
      glow: "#A78BFA",
      badgeBg: "rgba(167, 139, 250, 0.22)",
    },
    guardrailTrace: [
      { label: "search_restaurants", detail: "Pune · min_rating=4.2 · Dessert match", tone: "tool" },
      { label: "Budget Guardrail", detail: "Soft budget alert · >₹2,000 hard-gate active", tone: "safe" },
      { label: "place_order", detail: "Idempotent DB transaction · cart hash locked", tone: "gate" },
    ],
    ingredients: [
      { id: "k1", kind: "petal", color: "#F9A8D4", layer: "fg", x: 12, y: 24, size: 32, rotate: -18, duration: 7.0, mobileVisible: true },
      { id: "k2", kind: "seed", color: "#86EFAC", layer: "mid", x: 85, y: 22, size: 22, rotate: 30, duration: 6.1, mobileVisible: true },
      { id: "k3", kind: "droplet", color: "#FBBF24", layer: "fg", x: 80, y: 74, size: 28, rotate: 14, duration: 6.6, mobileVisible: true },
      { id: "k4", kind: "petal", color: "#FBCFE8", layer: "mid", x: 20, y: 76, size: 26, rotate: 42, duration: 7.3 },
      { id: "k5", kind: "ring", color: "#C4B5FD", layer: "bg", x: 50, y: 12, size: 34, rotate: -22, duration: 8.0 },
      { id: "k6", kind: "spice", color: "#FDE047", layer: "mid", x: 14, y: 52, size: 24, rotate: 60, duration: 6.3 },
      { id: "k7", kind: "leaf", color: "#4ADE80", layer: "bg", x: 64, y: 82, size: 22, rotate: -48, duration: 7.8 },
      { id: "k8", kind: "droplet", color: "#DDD6FE", layer: "bg", x: 90, y: 48, size: 18, rotate: 8, duration: 6.9 },
    ],
  },
];

export const COMBO_OFFERS: ComboOffer[] = [
  {
    id: "morning-duo",
    name: "Bengaluru Morning Duo",
    tagline: "Crisp & Cooling",
    itemsLabel: "Masala Dosa + Mango Kulfi",
    price: 349,
    savings: "Save ₹59",
    badge: "Quick Breakfast",
    bg: "#7A4F04",
    accent: "#FFE47A",
    accentText: "#1C1404",
    images: ["/images/landing/dosa.jpg", "/images/landing/kulfi.jpg"],
    geniePrompt: "Help me order a Masala Dosa and a sweet dessert combo under ₹400 in Bengaluru",
  },
  {
    id: "tandoor-feast",
    name: "Tandoor & Dum Feast",
    tagline: "House Favourite",
    itemsLabel: "Hyderabadi Dum Biryani + Paneer Tikka",
    price: 529,
    savings: "Save ₹79",
    badge: "Best Seller",
    bg: "#7D1612",
    accent: "#FFC145",
    accentText: "#1C0D06",
    images: ["/images/landing/biryani.jpg", "/images/landing/paneer.jpg"],
    geniePrompt: "Find a dinner combo with biryani and paneer tikka around ₹550",
  },
  {
    id: "chatpata-box",
    name: "Jain Chatpata Box",
    tagline: "Zero Onion & Garlic",
    itemsLabel: "Dahi Papdi Chaat + Masala Dosa",
    price: 299,
    savings: "Save ₹59",
    badge: "Chai-Time Pick",
    bg: "#123C1F",
    accent: "#C2F254",
    accentText: "#0C2111",
    images: ["/images/landing/chaat.jpg", "/images/landing/dosa.jpg"],
    geniePrompt: "Bina pyaaz lehsun ek chatpata snack aur dosa 350 ke andar order karo",
  },
  {
    id: "group-box",
    name: "Ultimate Group Order Box",
    tagline: "Shareable /group Link",
    itemsLabel: "All 5 Signature Worlds · Auto Split",
    price: 999,
    savings: "Save ₹186",
    badge: "Group Ready",
    bg: "#3B1E6E",
    accent: "#FDE68A",
    accentText: "#1E1138",
    images: [
      "/images/landing/biryani.jpg",
      "/images/landing/dosa.jpg",
      "/images/landing/paneer.jpg",
      "/images/landing/chaat.jpg",
      "/images/landing/kulfi.jpg",
    ],
    geniePrompt: "Start a group order for friends with veg and spice options under ₹1,000 total",
  },
];

export function computeDirection(
  fromIdx: number,
  toIdx: number,
  total: number,
): 1 | -1 {
  if (total <= 1) return 1;
  if (fromIdx === total - 1 && toIdx === 0) return 1;
  if (fromIdx === 0 && toIdx === total - 1) return -1;
  return toIdx >= fromIdx ? 1 : -1;
}
