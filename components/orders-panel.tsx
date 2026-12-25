"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  HelpCircle,
  LifeBuoy,
  MapPin,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Ticket,
  XCircle,
} from "lucide-react";
import {
  createHelpTicketId,
  evaluateOrderHelpGuidance,
  ORDER_HELP_FAQS,
  ORDER_HELP_TOPICS,
  type OrderHelpTopicId,
} from "@/src/domain/order-help";
import type { ClientUser } from "./auth-profile-modal";
import { Sparkle } from "./landing/Sparkle";
import { LiveOrderCard, type TrackedOrderData } from "./live-order-card";

type OrderFilter = "all" | "active" | "delivered" | "cancelled";

interface SupportTicket {
  id: string;
  orderCode: string | null;
  topicLabel: string;
  notes: string;
  status: "OPEN" | "RESOLVED";
  createdAt: string;
}

const ACTIVE_STATUSES = new Set(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"]);
const TICKETS_STORAGE_KEY = "twiggy_order_help_tickets_v1";

const STATUS_BADGES: Record<string, string> = {
  PLACED: "bg-[color:var(--wine)] text-[color:var(--cream)] border-[color:var(--wine)]",
  ACCEPTED: "bg-[color:var(--magenta)] text-white border-[color:var(--magenta)]",
  PREPARING: "bg-[color:var(--orange)] text-white border-[color:var(--orange)]",
  OUT_FOR_DELIVERY: "bg-[color:var(--red)] text-white border-[color:var(--red)]",
  DELIVERED: "bg-[color:var(--teal)] text-white border-[color:var(--teal)]",
  CANCELLED: "bg-[color:var(--cream)] text-[color:var(--brown)] border-[rgba(61,36,21,0.28)]",
};

function formatPlacedAt(iso?: string): string {
  if (!iso) return "Just now";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Recent";
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function OrdersPanel({
  user,
  orders,
  onOrdersRefresh,
  onOrderUpdate,
  onCartChanged,
  onAskGenie,
  onExploreClick,
  onOpenProfile,
}: {
  user: ClientUser;
  orders: TrackedOrderData[];
  onOrdersRefresh: () => Promise<void>;
  onOrderUpdate: (order: TrackedOrderData) => void;
  onCartChanged: () => void;
  onAskGenie: (prompt: string) => void;
  onExploreClick: () => void;
  onOpenProfile: () => void;
}) {
  const [filter, setFilter] = useState<OrderFilter>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    kind: "success" | "error";
    text: string;
    showCheckout?: boolean;
  } | null>(null);

  // Order Help state
  const helpSectionRef = useRef<HTMLElement | null>(null);
  const [helpOrderCode, setHelpOrderCode] = useState<string>("general");
  const [helpTopic, setHelpTopic] = useState<OrderHelpTopicId>("cancel_modify");
  const [helpNotes, setHelpNotes] = useState("");
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [openFaqId, setOpenFaqId] = useState<string | null>(ORDER_HELP_FAQS[0]?.id ?? null);
  const [ticketFeedback, setTicketFeedback] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(TICKETS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setTickets(parsed as SupportTicket[]);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistTickets = (next: SupportTicket[]) => {
    setTickets(next);
    try {
      window.localStorage.setItem(TICKETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const activeOrders = useMemo(
    () => orders.filter((o) => ACTIVE_STATUSES.has(o.status)),
    [orders],
  );
  const deliveredOrders = useMemo(
    () => orders.filter((o) => o.status === "DELIVERED"),
    [orders],
  );
  const cancelledOrders = useMemo(
    () => orders.filter((o) => o.status === "CANCELLED"),
    [orders],
  );
  const totalSpent = useMemo(
    () =>
      orders
        .filter((o) => o.status !== "CANCELLED")
        .reduce((sum, o) => sum + o.grand_total, 0),
    [orders],
  );

  const filteredOrders = useMemo(() => {
    switch (filter) {
      case "active":
        return activeOrders;
      case "delivered":
        return deliveredOrders;
      case "cancelled":
        return cancelledOrders;
      default:
        return orders;
    }
  }, [filter, orders, activeOrders, deliveredOrders, cancelledOrders]);

  const selectedHelpOrder = useMemo(
    () =>
      helpOrderCode === "general"
        ? null
        : orders.find((o) => o.order_code === helpOrderCode) ?? null,
    [helpOrderCode, orders],
  );

  const guidance = useMemo(
    () => evaluateOrderHelpGuidance(selectedHelpOrder),
    [selectedHelpOrder],
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onOrdersRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleCancelOrder = async (order: TrackedOrderData) => {
    setCancellingId(order.order_id);
    setActionFeedback(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.order_id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled by user from Orders tab" }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: TrackedOrderData;
        error?: { message?: string };
      };
      if (json.ok && json.data) {
        onOrderUpdate(json.data);
        setActionFeedback({
          kind: "success",
          text: `Order ${order.order_code} has been cancelled.`,
        });
      } else {
        setActionFeedback({
          kind: "error",
          text: json.error?.message ?? `Could not cancel ${order.order_code}.`,
        });
      }
    } catch {
      setActionFeedback({
        kind: "error",
        text: "Network error while cancelling order.",
      });
    } finally {
      setCancellingId(null);
    }
  };

  const handleReorder = async (order: TrackedOrderData) => {
    const itemsWithId = order.items.filter((i): i is typeof i & { dish_id: string } =>
      Boolean(i.dish_id),
    );
    if (itemsWithId.length === 0) {
      onAskGenie(
        `Reorder my order ${order.order_code} from ${order.restaurant_name} if safe and open.`,
      );
      return;
    }

    setReorderingId(order.order_id);
    setActionFeedback(null);
    let addedCount = 0;
    let firstError: string | null = null;

    try {
      for (const item of itemsWithId) {
        const res = await fetch("/api/cart", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            dish_id: item.dish_id,
            quantity: Math.max(1, item.quantity),
            mode: "add",
          }),
        });
        const json = (await res.json()) as {
          ok: boolean;
          error?: { message?: string };
        };
        if (json.ok) {
          addedCount += 1;
        } else if (!firstError) {
          firstError = json.error?.message ?? `Could not add ${item.name}.`;
        }
      }

      if (addedCount > 0) {
        onCartChanged();
        setActionFeedback({
          kind: firstError ? "error" : "success",
          text: firstError
            ? `Added ${addedCount}/${itemsWithId.length} item(s) from ${order.order_code}. ${firstError}`
            : `Added ${addedCount} item(s) from ${order.order_code} to your live cart!`,
          showCheckout: true,
        });
      } else {
        setActionFeedback({
          kind: "error",
          text: firstError ?? `Unable to reorder from ${order.restaurant_name}.`,
        });
      }
    } catch {
      setActionFeedback({
        kind: "error",
        text: "Network error while reordering items.",
      });
    } finally {
      setReorderingId(null);
    }
  };

  const jumpToHelpForOrder = (order: TrackedOrderData) => {
    setHelpOrderCode(order.order_code);
    setHelpTopic(order.cancellable ? "cancel_modify" : "general");
    setTicketFeedback(null);
    helpSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleSubmitTicket = (e: React.FormEvent) => {
    e.preventDefault();
    const topicObj =
      ORDER_HELP_TOPICS.find((t) => t.id === helpTopic) ?? ORDER_HELP_TOPICS[0]!;
    const trimmedNotes = helpNotes.trim();
    const ticket: SupportTicket = {
      id: createHelpTicketId(),
      orderCode: helpOrderCode === "general" ? null : helpOrderCode,
      topicLabel: topicObj.label,
      notes:
        trimmedNotes ||
        `Requested assistance with ${topicObj.label.toLowerCase()}${
          helpOrderCode === "general" ? "." : ` for order ${helpOrderCode}.`
        }`,
      status: "OPEN",
      createdAt: new Date().toISOString(),
    };
    const next = [ticket, ...tickets];
    persistTickets(next);
    setHelpNotes("");
    setTicketFeedback(`Support request ${ticket.id} created and saved below.`);
  };

  const toggleTicketStatus = (ticketId: string) => {
    const next = tickets.map((t) =>
      t.id === ticketId
        ? { ...t, status: (t.status === "OPEN" ? "RESOLVED" : "OPEN") as "OPEN" | "RESOLVED" }
        : t,
    );
    persistTickets(next);
  };

  const handleAskGenieSupport = () => {
    const topicObj =
      ORDER_HELP_TOPICS.find((t) => t.id === helpTopic) ?? ORDER_HELP_TOPICS[0]!;
    const notePart = helpNotes.trim() ? ` Details: ${helpNotes.trim()}` : "";
    if (selectedHelpOrder) {
      onAskGenie(
        `I need order help for ${selectedHelpOrder.order_code} (${selectedHelpOrder.status}, ₹${selectedHelpOrder.grand_total} from ${selectedHelpOrder.restaurant_name}). Topic: ${topicObj.label}.${notePart}`,
      );
    } else {
      onAskGenie(`Order help question — Topic: ${topicObj.label}.${notePart}`);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[color:var(--cream)] px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Header & Summary KPIs */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold tracking-[0.2em] text-[color:var(--orange)]">
              02 — LIVE TRACKING &amp; SUPPORT
            </p>
            <h2 className="font-display mt-1 text-[clamp(26px,3.2vw,36px)] leading-none text-[color:var(--brown)]">
              YOUR ORDERS
            </h2>
            <p className="mt-1.5 text-xs font-medium text-[rgba(61,36,21,0.72)]">
              Live SSE tracking, GST receipts, one-click reorder, and order support for{" "}
              <span className="font-bold text-[color:var(--brown)]">{user.city}</span>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="#order-help-section"
              className="btn-pill text-[11px]! py-1.5!"
            >
              <LifeBuoy className="h-3.5 w-3.5" aria-hidden="true" />
              ORDER HELP
            </a>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="btn-pill btn-pill--outline text-[11px]! py-1.5! disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              REFRESH
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="twiggy-card rounded-[22px] p-4">
            <p className="text-[10.5px] font-extrabold tracking-[0.12em] text-[rgba(61,36,21,0.58)]">
              TOTAL ORDERS
            </p>
            <p className="font-display mt-1 text-[30px] leading-none text-[color:var(--brown)]">
              {orders.length}
            </p>
          </div>
          <div className="twiggy-card rounded-[22px] p-4">
            <p className="text-[10.5px] font-extrabold tracking-[0.12em] text-[rgba(61,36,21,0.58)]">
              ACTIVE NOW
            </p>
            <p className="font-display mt-1 text-[30px] leading-none text-[color:var(--red)]">
              {activeOrders.length}
            </p>
          </div>
          <div className="twiggy-card rounded-[22px] p-4">
            <p className="text-[10.5px] font-extrabold tracking-[0.12em] text-[rgba(61,36,21,0.58)]">
              DELIVERED
            </p>
            <p className="font-display mt-1 text-[30px] leading-none text-[color:var(--teal)]">
              {deliveredOrders.length}
            </p>
          </div>
          <div className="twiggy-card rounded-[22px] p-4">
            <p className="text-[10.5px] font-extrabold tracking-[0.12em] text-[rgba(61,36,21,0.58)]">
              TOTAL SPENT
            </p>
            <p className="font-display mt-1 text-[28px] leading-none text-[color:var(--orange)]">
              ₹{totalSpent.toLocaleString("en-IN")}
            </p>
          </div>
        </div>

        {actionFeedback && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-xs font-semibold ${
              actionFeedback.kind === "success"
                ? "border-[color:var(--teal)]/40 bg-[color:var(--teal)]/12 text-[#165e56]"
                : "border-[color:var(--red)]/35 bg-[color:var(--red)]/10 text-[color:var(--red-deep)]"
            }`}
          >
            <div className="flex items-center gap-2">
              {actionFeedback.kind === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{actionFeedback.text}</span>
            </div>
            {actionFeedback.showCheckout && (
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

        {/* Active Live Orders */}
        {activeOrders.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[color:var(--red)] animate-pulse" />
              <h3 className="font-display text-base tracking-[0.02em] text-[color:var(--brown)]">
                ACTIVE ORDERS (LIVE)
              </h3>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {activeOrders.map((ord) => (
                <div key={ord.order_id} className="space-y-1.5">
                  <LiveOrderCard
                    orderId={ord.order_id}
                    initialOrder={ord}
                    onOrderUpdate={onOrderUpdate}
                  />
                  <button
                    type="button"
                    onClick={() => jumpToHelpForOrder(ord)}
                    className="inline-flex items-center gap-1 px-1 text-[11px] font-bold text-[color:var(--red)] hover:underline cursor-pointer"
                  >
                    <HelpCircle className="h-3 w-3" aria-hidden="true" />
                    Get help on {ord.order_code}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Order History */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base tracking-[0.02em] text-[color:var(--brown)]">
              ORDER HISTORY
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["all", `All (${orders.length})`],
                  ["active", `Active (${activeOrders.length})`],
                  ["delivered", `Delivered (${deliveredOrders.length})`],
                  ["cancelled", `Cancelled (${cancelledOrders.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded-full border px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                    filter === key
                      ? "border-[color:var(--red)] bg-[color:var(--red)] text-white"
                      : "border-[rgba(61,36,21,0.2)] bg-[color:var(--cream-soft)] text-[color:var(--brown)] hover:bg-[#fffaf1]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="rounded-[24px] border-2 border-dashed border-[rgba(61,36,21,0.2)] bg-[color:var(--cream-soft)] p-8 text-center">
              <Package className="mx-auto h-9 w-9 text-[rgba(61,36,21,0.3)]" aria-hidden="true" />
              <p className="font-display mt-2 text-lg text-[color:var(--brown)]">
                {orders.length === 0
                  ? "No Orders Placed Yet"
                  : `No ${filter} Orders Found`}
              </p>
              <p className="mt-1 text-xs font-medium text-[rgba(61,36,21,0.68)]">
                Browse safe kitchens in Explore or ask Genie to build a meal under your budget.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                <button
                  type="button"
                  onClick={onExploreClick}
                  className="btn-pill"
                >
                  EXPLORE CITY KITCHENS
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAskGenie(`Suggest top safe open dishes in ${user.city} under my budget.`)
                  }
                  className="btn-pill btn-pill--outline"
                >
                  ORDER WITH GENIE
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((order) => {
                const isExpanded = expandedOrderId === order.order_id;
                const badgeClass =
                  STATUS_BADGES[order.status] ??
                  "bg-[color:var(--cream)] text-[color:var(--brown)] border-[rgba(61,36,21,0.2)]";
                const itemSummary = order.items
                  .map((i) => `${i.quantity}× ${i.name}`)
                  .join(", ");

                return (
                  <article
                    key={order.order_id}
                    className="twiggy-paper rounded-[22px] p-4 shadow-[0_8px_20px_rgba(80,40,10,0.07)]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[color:var(--brown)]">
                            {order.order_code}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${badgeClass}`}
                          >
                            {order.status.replaceAll("_", " ")}
                          </span>
                          <span className="flex items-center gap-1 text-[11px] font-medium text-[rgba(61,36,21,0.55)]">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatPlacedAt(order.placed_at)}
                          </span>
                        </div>
                        <h4 className="font-display mt-1.5 text-base text-[color:var(--brown)]">
                          {order.restaurant_name}
                        </h4>
                        <p className="mt-0.5 line-clamp-1 text-xs text-[rgba(61,36,21,0.75)]">
                          {itemSummary || "Order items"}
                        </p>
                        <p className="mt-1 flex items-center gap-1 text-[11px] text-[rgba(61,36,21,0.58)]">
                          <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{order.delivery_address}</span>
                        </p>
                      </div>

                      <div className="text-right">
                        <div className="font-display text-lg text-[color:var(--red)]">
                          ₹{order.grand_total}
                        </div>
                        <div className="text-[11px] font-semibold text-[color:var(--orange)]">
                          ETA {order.eta_mins} min
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[rgba(61,36,21,0.16)] pt-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {order.cancellable && (
                          <button
                            type="button"
                            onClick={() => handleCancelOrder(order)}
                            disabled={cancellingId === order.order_id}
                            className="inline-flex items-center gap-1 rounded-full border border-[color:var(--red)]/35 bg-[color:var(--red)]/10 px-3 py-1.5 text-[11px] font-bold text-[color:var(--red-deep)] hover:bg-[color:var(--red)] hover:text-white disabled:opacity-50 transition cursor-pointer"
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            {cancellingId === order.order_id ? "Cancelling..." : "Cancel Order"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleReorder(order)}
                          disabled={reorderingId === order.order_id}
                          className="btn-pill text-[11px]! py-1.5! px-3! disabled:opacity-50"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          {reorderingId === order.order_id ? "ADDING..." : "REORDER"}
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToHelpForOrder(order)}
                          className="btn-pill btn-pill--outline text-[11px]! py-1.5! px-3!"
                        >
                          <LifeBuoy className="h-3 w-3 text-[color:var(--wine)]" aria-hidden="true" />
                          NEED HELP?
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedOrderId(isExpanded ? null : order.order_id)
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[rgba(61,36,21,0.72)] hover:text-[color:var(--red)] cursor-pointer"
                      >
                        {isExpanded ? "Hide receipt" : "Receipt & timeline"}
                        {isExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 grid grid-cols-1 gap-4 rounded-2xl border border-[rgba(61,36,21,0.12)] bg-[color:var(--cream)]/60 p-4 text-xs md:grid-cols-2">
                        <div>
                          <p className="font-display text-sm text-[color:var(--brown)]">
                            ITEMIZED RECEIPT
                          </p>
                          <div className="mt-2 space-y-1.5 border-b border-dashed border-[rgba(61,36,21,0.18)] pb-2 text-[color:var(--brown)]">
                            {order.items.map((item, idx) => (
                              <div
                                key={`${order.order_id}-item-${idx}`}
                                className="flex items-start justify-between gap-2"
                              >
                                <div>
                                  <span>
                                    {item.quantity}× {item.name}
                                  </span>
                                  {item.added_by && (
                                    <span className="ml-1.5 rounded-full bg-[color:var(--wine)]/12 px-2 py-0.5 text-[10px] font-bold text-[color:var(--wine)]">
                                      {item.added_by}
                                    </span>
                                  )}
                                </div>
                                <span className="font-bold">₹{item.line_total}</span>
                              </div>
                            ))}
                          </div>
                          <div className="mt-2 space-y-1 text-[11px] text-[rgba(61,36,21,0.75)]">
                            {order.items_subtotal !== undefined && (
                              <div className="flex justify-between">
                                <span>Items subtotal</span>
                                <span>₹{order.items_subtotal}</span>
                              </div>
                            )}
                            {order.packaging_fee !== undefined && (
                              <div className="flex justify-between">
                                <span>Packaging fee</span>
                                <span>₹{order.packaging_fee}</span>
                              </div>
                            )}
                            {order.delivery_fee !== undefined && (
                              <div className="flex justify-between">
                                <span>Delivery fee</span>
                                <span>₹{order.delivery_fee}</span>
                              </div>
                            )}
                            {order.taxes !== undefined && (
                              <div className="flex justify-between">
                                <span>Taxes (5% GST)</span>
                                <span>₹{order.taxes}</span>
                              </div>
                            )}
                            <div className="flex justify-between border-t border-dashed border-[rgba(61,36,21,0.2)] pt-1.5 text-xs font-bold text-[color:var(--brown)]">
                              <span>Grand Total</span>
                              <span className="font-display text-sm text-[color:var(--red)]">
                                ₹{order.grand_total}
                              </span>
                            </div>
                          </div>
                          {order.confirmation_id && (
                            <p className="mt-2 text-[10px] text-[rgba(61,36,21,0.6)]">
                              Confirmation ID:{" "}
                              <code className="rounded bg-[#fffaf1] px-1.5 py-0.5 font-mono font-bold">
                                {order.confirmation_id}
                              </code>
                            </p>
                          )}
                          {order.cancel_reason && (
                            <p className="mt-1.5 rounded-lg bg-[color:var(--red)]/10 px-2 py-1 text-[11px] font-medium text-[color:var(--red-deep)]">
                              Cancel reason: {order.cancel_reason}
                            </p>
                          )}
                        </div>

                        <div>
                          <p className="font-display text-sm text-[color:var(--brown)]">
                            ORDER TIMELINE
                          </p>
                          <div className="mt-2 space-y-1.5">
                            {order.timeline.map((step) => (
                              <div key={step.status} className="flex items-center gap-2">
                                {step.status === "CANCELLED" ? (
                                  <XCircle className="h-3.5 w-3.5 text-[color:var(--red)] shrink-0" />
                                ) : step.completed ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-[color:var(--teal)] shrink-0" />
                                ) : (
                                  <Clock className="h-3.5 w-3.5 text-[rgba(61,36,21,0.28)] shrink-0" />
                                )}
                                <span
                                  className={
                                    step.current
                                      ? "font-bold text-[color:var(--brown)]"
                                      : step.completed
                                        ? "text-[rgba(61,36,21,0.78)]"
                                        : "text-[rgba(61,36,21,0.42)]"
                                  }
                                >
                                  {step.label}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Dedicated Order Help & Support Section (Wine Banner matching landing bento) */}
        <section
          id="order-help-section"
          ref={helpSectionRef}
          className="scroll-mt-4 overflow-hidden rounded-[24px] border border-[rgba(61,36,21,0.18)] shadow-[0_14px_30px_rgba(80,40,10,0.12)]"
        >
          {/* Wine Header Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[color:var(--wine)] px-5 py-4 text-[color:var(--cream)]">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[color:var(--cream)]/15">
                <LifeBuoy className="h-5 w-5 text-[color:var(--yellow)]" aria-hidden="true" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-lg leading-tight text-white">
                    ORDER HELP &amp; SUPPORT
                  </h3>
                  <Sparkle size={14} color="var(--yellow)" />
                </div>
                <p className="text-xs text-white/85">
                  Check cancellation rules, raise a support request, or let Genie resolve an
                  issue right away.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenProfile}
              className="btn-pill btn-pill--cream text-[11px]! py-1.5!"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[color:var(--teal)]" aria-hidden="true" />
              EDIT DIET / ALLERGENS
            </button>
          </div>

          <div className="bg-[color:var(--cream-soft)] p-5 space-y-5">
            {/* Live Guidance Card */}
            <div
              className={`rounded-2xl border p-4 text-xs ${
                guidance.canCancelNow
                  ? "border-[color:var(--orange)]/45 bg-[color:var(--yellow)]/20 text-[color:var(--brown)]"
                  : "border-[rgba(61,36,21,0.16)] bg-[#fffaf1] text-[color:var(--brown)]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-[color:var(--brown)]">{guidance.headline}</p>
                {selectedHelpOrder && guidance.canCancelNow && (
                  <button
                    type="button"
                    onClick={() => handleCancelOrder(selectedHelpOrder)}
                    disabled={cancellingId === selectedHelpOrder.order_id}
                    className="btn-pill text-[11px]! py-1.5! disabled:opacity-50"
                  >
                    {cancellingId === selectedHelpOrder.order_id
                      ? "CANCELLING..."
                      : "CANCEL ORDER NOW"}
                  </button>
                )}
              </div>
              <p className="mt-1 leading-relaxed text-[rgba(61,36,21,0.78)]">{guidance.guidance}</p>
            </div>

            {/* Support Ticket Form */}
            <form onSubmit={handleSubmitTicket} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs">
                  <span className="font-bold text-[color:var(--brown)]">Which order?</span>
                  <select
                    value={helpOrderCode}
                    onChange={(e) => {
                      setHelpOrderCode(e.target.value);
                      setTicketFeedback(null);
                    }}
                    className="mt-1 w-full rounded-full border border-[rgba(61,36,21,0.24)] bg-[#fffaf1] px-3.5 py-2 text-xs font-medium text-[color:var(--brown)] focus:border-[color:var(--red)] focus:outline-none"
                  >
                    <option value="general">General / No specific order</option>
                    {orders.map((o) => (
                      <option key={o.order_id} value={o.order_code}>
                        {o.order_code} · {o.restaurant_name} (₹{o.grand_total} ·{" "}
                        {o.status.replaceAll("_", " ")})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="text-xs">
                  <span className="font-bold text-[color:var(--brown)]">Quick action</span>
                  <p className="mt-1.5 text-[11px] font-medium text-[rgba(61,36,21,0.68)]">
                    {guidance.recommendedAction}
                  </p>
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold text-[color:var(--brown)] mb-2">
                  Select issue type
                </span>
                <div className="flex flex-wrap gap-2">
                  {ORDER_HELP_TOPICS.map((topic) => {
                    const selected = helpTopic === topic.id;
                    return (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => setHelpTopic(topic.id)}
                        className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                          selected
                            ? "border-[color:var(--red)] bg-[color:var(--red)] text-white"
                            : "border-[rgba(61,36,21,0.2)] bg-[#fffaf1] text-[color:var(--brown)] hover:border-[color:var(--red)]/45"
                        }`}
                      >
                        {topic.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block text-xs">
                <span className="font-bold text-[color:var(--brown)]">Describe the issue</span>
                <textarea
                  rows={3}
                  value={helpNotes}
                  onChange={(e) => setHelpNotes(e.target.value)}
                  placeholder="Tell us what happened (e.g. missing chutney, late ETA, question about GST, or allergen check)..."
                  className="mt-1 w-full rounded-2xl border border-[rgba(61,36,21,0.24)] bg-[#fffaf1] px-3.5 py-2.5 text-xs text-[color:var(--brown)] placeholder:text-[rgba(61,36,21,0.45)] focus:border-[color:var(--red)] focus:outline-none"
                />
              </label>

              {ticketFeedback && (
                <div className="flex items-center gap-2 rounded-xl border border-[color:var(--teal)]/40 bg-[color:var(--teal)]/12 px-3 py-2 text-xs font-semibold text-[#165e56]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{ticketFeedback}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  className="btn-pill bg-[color:var(--brown)]! text-[color:var(--cream)]!"
                >
                  <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                  SUBMIT SUPPORT TICKET
                </button>
                <button
                  type="button"
                  onClick={handleAskGenieSupport}
                  className="btn-pill"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  ASK GENIE TO RESOLVE
                </button>
              </div>
            </form>

            {/* Saved Support Tickets */}
            {tickets.length > 0 && (
              <div className="space-y-2 border-t border-dashed border-[rgba(61,36,21,0.18)] pt-4">
                <h4 className="font-display text-sm text-[color:var(--brown)]">
                  YOUR SUPPORT REQUESTS ({tickets.length})
                </h4>
                <div className="space-y-2">
                  {tickets.map((t) => (
                    <div
                      key={t.id}
                      className="twiggy-paper flex flex-wrap items-start justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-[color:var(--brown)]">{t.id}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              t.status === "OPEN"
                                ? "bg-[color:var(--orange)]/20 text-[color:var(--rust)]"
                                : "bg-[color:var(--teal)]/20 text-[#165e56]"
                            }`}
                          >
                            {t.status}
                          </span>
                          <span className="text-[11px] font-semibold text-[rgba(61,36,21,0.75)]">
                            {t.topicLabel}
                          </span>
                          {t.orderCode && (
                            <span className="font-mono text-[10px] text-[rgba(61,36,21,0.55)]">
                              · {t.orderCode}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-[rgba(61,36,21,0.72)]">{t.notes}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleTicketStatus(t.id)}
                        className="rounded-full border border-[rgba(61,36,21,0.2)] bg-[color:var(--cream)] px-2.5 py-1 text-[11px] font-bold text-[color:var(--brown)] hover:bg-white cursor-pointer"
                      >
                        {t.status === "OPEN" ? "Mark Resolved" : "Reopen"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* FAQ Accordion */}
            <div className="space-y-2 border-t border-dashed border-[rgba(61,36,21,0.18)] pt-4">
              <h4 className="font-display text-sm text-[color:var(--brown)]">
                FREQUENTLY ASKED QUESTIONS
              </h4>
              <div className="divide-y divide-dashed divide-[rgba(61,36,21,0.16)] overflow-hidden rounded-2xl border border-[rgba(61,36,21,0.16)] bg-[#fffaf1]">
                {ORDER_HELP_FAQS.map((faq) => {
                  const open = openFaqId === faq.id;
                  return (
                    <div key={faq.id}>
                      <button
                        type="button"
                        onClick={() => setOpenFaqId(open ? null : faq.id)}
                        aria-expanded={open}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-bold text-[color:var(--brown)] hover:bg-[color:var(--cream-soft)] cursor-pointer"
                      >
                        <span>{faq.question}</span>
                        {open ? (
                          <ChevronUp className="h-4 w-4 shrink-0 text-[color:var(--red)]" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0 text-[rgba(61,36,21,0.5)]" />
                        )}
                      </button>
                      {open && (
                        <div className="bg-[color:var(--cream)]/55 px-4 pb-3.5 pt-1 text-[11.5px] leading-relaxed text-[rgba(61,36,21,0.78)]">
                          {faq.answer}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
