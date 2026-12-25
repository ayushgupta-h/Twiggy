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
  PLACED: "bg-blue-50 text-blue-700 border-blue-200",
  ACCEPTED: "bg-indigo-50 text-indigo-700 border-indigo-200",
  PREPARING: "bg-amber-50 text-amber-800 border-amber-200",
  OUT_FOR_DELIVERY: "bg-orange-50 text-orange-700 border-orange-200",
  DELIVERED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  CANCELLED: "bg-red-50 text-red-700 border-red-200",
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
    <div className="flex-1 overflow-y-auto bg-neutral-50/40 px-4 py-5 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Header & Summary KPIs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-neutral-900">Your Orders &amp; Help</h2>
            <p className="text-xs text-neutral-500">
              Live SSE tracking, full GST receipts, one-click reorder, and order support for{" "}
              <span className="font-medium text-neutral-700">{user.city}</span>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="#order-help-section"
              className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100 transition"
            >
              <LifeBuoy className="h-3.5 w-3.5" aria-hidden="true" />
              Order Help
            </a>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-neutral-500">Total orders</p>
            <p className="mt-1 text-xl font-bold text-neutral-900">{orders.length}</p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-neutral-500">Active now</p>
            <p className="mt-1 text-xl font-bold text-orange-600">{activeOrders.length}</p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-neutral-500">Delivered</p>
            <p className="mt-1 text-xl font-bold text-emerald-700">{deliveredOrders.length}</p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-neutral-500">Total spent</p>
            <p className="mt-1 text-xl font-bold text-neutral-900">
              ₹{totalSpent.toLocaleString("en-IN")}
            </p>
          </div>
        </div>

        {actionFeedback && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              actionFeedback.kind === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-700"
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
                className="font-semibold underline hover:opacity-80 cursor-pointer"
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
              <span className="inline-block h-2 w-2 rounded-full bg-orange-500 animate-pulse" />
              <h3 className="text-sm font-bold text-neutral-900">
                Active Orders (Live Tracking)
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
                    className="inline-flex items-center gap-1 px-1 text-[11px] font-medium text-orange-700 hover:underline cursor-pointer"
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
            <h3 className="text-sm font-bold text-neutral-900">Order History</h3>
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
                  className={`rounded-full border px-3 py-1 text-[11px] font-medium transition cursor-pointer ${
                    filter === key
                      ? "border-orange-500 bg-orange-600 text-white"
                      : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-8 text-center">
              <Package className="mx-auto h-8 w-8 text-neutral-300" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-neutral-800">
                {orders.length === 0
                  ? "No orders placed yet"
                  : `No ${filter} orders found`}
              </p>
              <p className="mt-1 text-xs text-neutral-500">
                Browse safe kitchens in Explore or ask Genie to build a meal under your budget.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={onExploreClick}
                  className="rounded-full bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                >
                  Explore City Kitchens
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAskGenie(`Suggest top safe open dishes in ${user.city} under my budget.`)
                  }
                  className="rounded-full border border-neutral-200 bg-white px-4 py-2 text-xs font-semibold text-neutral-800 hover:bg-neutral-50 cursor-pointer"
                >
                  Order with Genie
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((order) => {
                const isExpanded = expandedOrderId === order.order_id;
                const badgeClass =
                  STATUS_BADGES[order.status] ?? "bg-neutral-100 text-neutral-700 border-neutral-200";
                const itemSummary = order.items
                  .map((i) => `${i.quantity}× ${i.name}`)
                  .join(", ");

                return (
                  <article
                    key={order.order_id}
                    className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-neutral-900">
                            {order.order_code}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeClass}`}
                          >
                            {order.status.replaceAll("_", " ")}
                          </span>
                          <span className="flex items-center gap-1 text-[11px] text-neutral-400">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatPlacedAt(order.placed_at)}
                          </span>
                        </div>
                        <h4 className="mt-1 text-sm font-bold text-neutral-900">
                          {order.restaurant_name}
                        </h4>
                        <p className="mt-0.5 line-clamp-1 text-xs text-neutral-600">
                          {itemSummary || "Order items"}
                        </p>
                        <p className="mt-1 flex items-center gap-1 text-[11px] text-neutral-500">
                          <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{order.delivery_address}</span>
                        </p>
                      </div>

                      <div className="text-right">
                        <div className="text-base font-bold text-neutral-900">
                          ₹{order.grand_total}
                        </div>
                        <div className="text-[11px] text-neutral-500">
                          ETA {order.eta_mins} min
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {order.cancellable && (
                          <button
                            type="button"
                            onClick={() => handleCancelOrder(order)}
                            disabled={cancellingId === order.order_id}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            {cancellingId === order.order_id ? "Cancelling..." : "Cancel Order"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleReorder(order)}
                          disabled={reorderingId === order.order_id}
                          className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-[11px] font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          {reorderingId === order.order_id ? "Adding..." : "Reorder"}
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToHelpForOrder(order)}
                          className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer"
                        >
                          <LifeBuoy className="h-3.5 w-3.5 text-neutral-500" aria-hidden="true" />
                          Need Help?
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedOrderId(isExpanded ? null : order.order_id)
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-600 hover:text-neutral-900 cursor-pointer"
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
                      <div className="mt-3 grid grid-cols-1 gap-4 rounded-xl bg-neutral-50 p-3.5 text-xs md:grid-cols-2">
                        <div>
                          <p className="font-semibold text-neutral-800">Itemized Receipt</p>
                          <div className="mt-2 space-y-1.5 border-b border-neutral-200 pb-2 text-neutral-700">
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
                                    <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                                      {item.added_by}
                                    </span>
                                  )}
                                </div>
                                <span className="font-medium">₹{item.line_total}</span>
                              </div>
                            ))}
                          </div>
                          <div className="mt-2 space-y-1 text-[11px] text-neutral-600">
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
                            <div className="flex justify-between border-t border-neutral-200 pt-1 text-xs font-bold text-neutral-900">
                              <span>Grand Total</span>
                              <span>₹{order.grand_total}</span>
                            </div>
                          </div>
                          {order.confirmation_id && (
                            <p className="mt-2 text-[10px] text-neutral-500">
                              Confirmation ID:{" "}
                              <code className="rounded bg-white px-1 py-0.5 font-mono">
                                {order.confirmation_id}
                              </code>
                            </p>
                          )}
                          {order.cancel_reason && (
                            <p className="mt-1.5 rounded bg-red-50 px-2 py-1 text-[11px] text-red-700">
                              Cancel reason: {order.cancel_reason}
                            </p>
                          )}
                        </div>

                        <div>
                          <p className="font-semibold text-neutral-800">Order Timeline</p>
                          <div className="mt-2 space-y-1.5">
                            {order.timeline.map((step) => (
                              <div key={step.status} className="flex items-center gap-2">
                                {step.status === "CANCELLED" ? (
                                  <XCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                                ) : step.completed ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                ) : (
                                  <Clock className="h-3.5 w-3.5 text-neutral-300 shrink-0" />
                                )}
                                <span
                                  className={
                                    step.current
                                      ? "font-semibold text-neutral-900"
                                      : step.completed
                                        ? "text-neutral-700"
                                        : "text-neutral-400"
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

        {/* Dedicated Order Help & Support Section */}
        <section
          id="order-help-section"
          ref={helpSectionRef}
          className="scroll-mt-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-600">
                <LifeBuoy className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-bold text-neutral-900">
                  Order Help &amp; Support
                </h3>
                <p className="text-xs text-neutral-500">
                  Check cancellation rules, raise a support request, or let Genie resolve an
                  issue right away.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenProfile}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Update Diet / Allergen Profile
            </button>
          </div>

          {/* Live Guidance Card */}
          <div
            className={`rounded-xl border p-3.5 text-xs ${
              guidance.canCancelNow
                ? "border-amber-200 bg-amber-50/70 text-amber-950"
                : "border-neutral-200 bg-neutral-50 text-neutral-800"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold">{guidance.headline}</p>
              {selectedHelpOrder && guidance.canCancelNow && (
                <button
                  type="button"
                  onClick={() => handleCancelOrder(selectedHelpOrder)}
                  disabled={cancellingId === selectedHelpOrder.order_id}
                  className="rounded-lg bg-red-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                >
                  {cancellingId === selectedHelpOrder.order_id
                    ? "Cancelling..."
                    : "Cancel Order Now"}
                </button>
              )}
            </div>
            <p className="mt-1 leading-relaxed text-neutral-700">{guidance.guidance}</p>
          </div>

          {/* Support Ticket Form */}
          <form onSubmit={handleSubmitTicket} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs">
                <span className="font-semibold text-neutral-700">Which order?</span>
                <select
                  value={helpOrderCode}
                  onChange={(e) => {
                    setHelpOrderCode(e.target.value);
                    setTicketFeedback(null);
                  }}
                  className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-800 focus:border-orange-500 focus:outline-none"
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
                <span className="font-semibold text-neutral-700">Quick action</span>
                <p className="mt-1.5 text-[11px] text-neutral-500">
                  {guidance.recommendedAction}
                </p>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-neutral-700 mb-2">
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
                      className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                        selected
                          ? "border-orange-500 bg-orange-50 text-orange-700 font-semibold"
                          : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
                      }`}
                    >
                      {topic.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block text-xs">
              <span className="font-semibold text-neutral-700">Describe the issue</span>
              <textarea
                rows={3}
                value={helpNotes}
                onChange={(e) => setHelpNotes(e.target.value)}
                placeholder="Tell us what happened (e.g. missing chutney, late ETA, question about GST, or allergen check)..."
                className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs focus:border-orange-500 focus:outline-none"
              />
            </label>

            {ticketFeedback && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{ticketFeedback}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800 cursor-pointer"
              >
                <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                Submit Support Ticket
              </button>
              <button
                type="button"
                onClick={handleAskGenieSupport}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Ask Genie to Resolve
              </button>
            </div>
          </form>

          {/* Saved Support Tickets */}
          {tickets.length > 0 && (
            <div className="space-y-2 border-t border-neutral-100 pt-4">
              <h4 className="text-xs font-bold text-neutral-900">
                Your Support Requests ({tickets.length})
              </h4>
              <div className="space-y-2">
                {tickets.map((t) => (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-neutral-900">{t.id}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            t.status === "OPEN"
                              ? "bg-orange-100 text-orange-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {t.status}
                        </span>
                        <span className="text-[11px] font-medium text-neutral-600">
                          {t.topicLabel}
                        </span>
                        {t.orderCode && (
                          <span className="font-mono text-[10px] text-neutral-500">
                            · {t.orderCode}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-neutral-600">{t.notes}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleTicketStatus(t.id)}
                      className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100 cursor-pointer"
                    >
                      {t.status === "OPEN" ? "Mark Resolved" : "Reopen"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* FAQ Accordion */}
          <div className="space-y-2 border-t border-neutral-100 pt-4">
            <h4 className="text-xs font-bold text-neutral-900">
              Frequently Asked Questions
            </h4>
            <div className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
              {ORDER_HELP_FAQS.map((faq) => {
                const open = openFaqId === faq.id;
                return (
                  <div key={faq.id}>
                    <button
                      type="button"
                      onClick={() => setOpenFaqId(open ? null : faq.id)}
                      aria-expanded={open}
                      className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs font-semibold text-neutral-800 hover:bg-neutral-50 cursor-pointer"
                    >
                      <span>{faq.question}</span>
                      {open ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-neutral-500" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-neutral-500" />
                      )}
                    </button>
                    {open && (
                      <div className="bg-neutral-50/70 px-3.5 pb-3 pt-1 text-[11.5px] leading-relaxed text-neutral-600">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
