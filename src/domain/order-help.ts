export type OrderHelpTopicId =
  | "cancel_modify"
  | "missing_wrong_item"
  | "late_delivery"
  | "allergen_diet"
  | "billing_gst"
  | "general";

export interface OrderHelpTopic {
  id: OrderHelpTopicId;
  label: string;
  description: string;
}

export interface OrderHelpFaq {
  id: string;
  question: string;
  answer: string;
}

export interface OrderHelpInput {
  order_code: string;
  status: string;
  restaurant_name: string;
  grand_total: number;
  eta_remaining_mins: number;
  cancellable: boolean;
}

export interface OrderHelpGuidance {
  canCancelNow: boolean;
  headline: string;
  guidance: string;
  recommendedAction: string;
  geniePrompt: string;
}

export const ORDER_HELP_TOPICS: readonly OrderHelpTopic[] = [
  {
    id: "cancel_modify",
    label: "Cancel / Modify Order",
    description: "Check cancellation eligibility or ask Genie about changes.",
  },
  {
    id: "missing_wrong_item",
    label: "Missing / Wrong Item",
    description: "Report an item mismatch, missing side, or packaging issue.",
  },
  {
    id: "late_delivery",
    label: "Late Delivery / ETA",
    description: "Verify live Haversine ETA progress and order stage.",
  },
  {
    id: "allergen_diet",
    label: "Allergen / Diet Concern",
    description: "Verify diet labels, allergen guardrails, or update safety profile.",
  },
  {
    id: "billing_gst",
    label: "Billing & GST Breakdown",
    description: "Review subtotal, packaging, delivery fees, and 5% GST math.",
  },
  {
    id: "general",
    label: "General Help",
    description: "Questions about group carts, reordering, or live tracking.",
  },
] as const;

export const ORDER_HELP_FAQS: readonly OrderHelpFaq[] = [
  {
    id: "faq-cancel",
    question: "When can I cancel an order?",
    answer:
      "Orders can be cancelled instantly while in PLACED or ACCEPTED states. Once the kitchen moves the order to PREPARING, OUT FOR DELIVERY, or DELIVERED, the cancellation window closes automatically.",
  },
  {
    id: "faq-eta-gst",
    question: "How are delivery ETAs and GST calculated?",
    answer:
      "Delivery ETA uses a deterministic Haversine distance formula: dish prep time + travel time (22 km/h urban speed) + 5-minute dispatch buffer. Checkout reconciles subtotal + packaging fee + delivery fee + 5% GST from one single pricing engine so cart and receipt totals always match.",
  },
  {
    id: "faq-high-value",
    question: "Why does Twiggy Genie ask twice for orders over ₹2,000?",
    answer:
      "Any order with grand_total > ₹2,000 triggers a hard backend confirmation gate inside place_order. You must explicitly confirm the high-value total after preview_order before the single-use confirmation_id is consumed.",
  },
  {
    id: "faq-sse",
    question: "How does live order tracking update?",
    answer:
      "Active orders advance deterministically through PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED and stream live into both the chat thread and Orders tab over Server-Sent Events (SSE).",
  },
  {
    id: "faq-group",
    question: "How do group order splits and cross-allergen warnings work?",
    answer:
      "Share a group order link so friends can browse with their own diet and allergen filters. Only the host can preview and place the locked order, and Twiggy Genie flags cross-allergen risks across participants while showing per-person cost splits.",
  },
] as const;

export function evaluateOrderHelpGuidance(
  order: OrderHelpInput | null,
): OrderHelpGuidance {
  if (!order) {
    return {
      canCancelNow: false,
      headline: "Select an order or send a general support question",
      guidance:
        "Choose any order from your history to see exact cancellation eligibility, receipt checks, and instant Genie resolution prompts.",
      recommendedAction: "Pick an order or browse the FAQs below.",
      geniePrompt: "Help me review my recent orders and check if any order is still active.",
    };
  }

  const status = order.status.toUpperCase();

  switch (status) {
    case "PLACED":
    case "ACCEPTED":
      return {
        canCancelNow: true,
        headline: `Order ${order.order_code} is eligible for instant cancellation`,
        guidance: `Because ${order.order_code} from ${order.restaurant_name} is still in ${status}, you can cancel it right now before kitchen prep begins. Estimated arrival is ~${order.eta_remaining_mins} min.`,
        recommendedAction: "Cancel now if you ordered by mistake, or track it live.",
        geniePrompt: `Check status and help options for my ${status} order ${order.order_code} from ${order.restaurant_name} (₹${order.grand_total}).`,
      };
    case "PREPARING":
      return {
        canCancelNow: false,
        headline: `${order.order_code} is already being prepared`,
        guidance: `The kitchen at ${order.restaurant_name} has started preparing your order, so the automated cancellation window is closed. You can submit a support request below or ask Genie for ETA updates (~${order.eta_remaining_mins} min left).`,
        recommendedAction: "Monitor live status or log a support ticket for assistance.",
        geniePrompt: `My order ${order.order_code} from ${order.restaurant_name} is PREPARING (~${order.eta_remaining_mins} min left). Can you check the latest timeline and help options?`,
      };
    case "OUT_FOR_DELIVERY":
      return {
        canCancelNow: false,
        headline: `${order.order_code} is on the way`,
        guidance: `Your order from ${order.restaurant_name} is out for delivery with ~${order.eta_remaining_mins} min remaining. If it runs late or anything arrives missing, submit a ticket below.`,
        recommendedAction: "Keep tracking live until drop-off.",
        geniePrompt: `My order ${order.order_code} from ${order.restaurant_name} is OUT_FOR_DELIVERY. Can you confirm the ETA and receipt details?`,
      };
    case "DELIVERED":
      return {
        canCancelNow: false,
        headline: `${order.order_code} was delivered`,
        guidance: `Need help with a missing item, billing check (₹${order.grand_total}), or allergen question for ${order.restaurant_name}? Log a support request below or ask Genie to help you reorder safely.`,
        recommendedAction: "Open a ticket for post-delivery support or reorder safely.",
        geniePrompt: `I need help with my delivered order ${order.order_code} from ${order.restaurant_name} (₹${order.grand_total}).`,
      };
    case "CANCELLED":
      return {
        canCancelNow: false,
        headline: `${order.order_code} is cancelled`,
        guidance: `This order from ${order.restaurant_name} was already cancelled. You can reorder safe alternatives anytime from Explore or Genie chat.`,
        recommendedAction: "Browse safe restaurants or ask Genie for an alternative.",
        geniePrompt: `My order ${order.order_code} from ${order.restaurant_name} was cancelled. Suggest safe similar dishes under my budget.`,
      };
    default:
      return {
        canCancelNow: Boolean(order.cancellable),
        headline: `Status for ${order.order_code}: ${status.replaceAll("_", " ")}`,
        guidance: `Track your order from ${order.restaurant_name} (₹${order.grand_total}) or submit a support note below.`,
        recommendedAction: "Check live order status or ask Genie.",
        geniePrompt: `Help me with order ${order.order_code} from ${order.restaurant_name}.`,
      };
  }
}

export function createHelpTicketId(seed?: number): string {
  const num =
    typeof seed === "number" && Number.isFinite(seed)
      ? Math.abs(Math.floor(seed)) % 9000
      : Math.floor(Math.random() * 9000);
  return `SUP-${1000 + num}`;
}
