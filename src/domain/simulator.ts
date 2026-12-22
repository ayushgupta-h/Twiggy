export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

/**
 * Deterministic elapsed-time thresholds (seconds since placed_at) for lazy
 * Postgres progression and SSE streaming without external cron jobs.
 */
export const STATUS_THRESHOLDS_SEC = {
  ACCEPTED: 15,
  PREPARING: 35,
  OUT_FOR_DELIVERY: 65,
  DELIVERED: 100,
} as const;

export const ORDER_TIMELINE_STEPS: readonly Exclude<OrderStatus, "CANCELLED">[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export interface OrderSimulationInput {
  status: string;
  placedAt: Date;
  etaMinutes: number;
  acceptedAt: Date | null;
  preparingAt: Date | null;
  outForDeliveryAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
}

export interface TimelineEntry {
  status: OrderStatus;
  label: string;
  timestamp: string | null;
  completed: boolean;
  current: boolean;
}

export interface OrderSimulationResult {
  status: OrderStatus;
  changed: boolean;
  elapsedSeconds: number;
  etaRemainingMins: number;
  cancellable: boolean;
  timestamps: {
    acceptedAt: Date | null;
    preparingAt: Date | null;
    outForDeliveryAt: Date | null;
    deliveredAt: Date | null;
  };
  timeline: TimelineEntry[];
}

const STATUS_LABELS: Record<OrderStatus, string> = {
  PLACED: "Order placed",
  ACCEPTED: "Restaurant accepted",
  PREPARING: "Preparing your food",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

const STATUS_RANK: Record<Exclude<OrderStatus, "CANCELLED">, number> = {
  PLACED: 0,
  ACCEPTED: 1,
  PREPARING: 2,
  OUT_FOR_DELIVERY: 3,
  DELIVERED: 4,
};

export function normalizeOrderStatus(raw: string): OrderStatus {
  const upper = raw.toUpperCase();
  if (
    upper === "PLACED" ||
    upper === "ACCEPTED" ||
    upper === "PREPARING" ||
    upper === "OUT_FOR_DELIVERY" ||
    upper === "DELIVERED" ||
    upper === "CANCELLED"
  ) {
    return upper;
  }
  return "PLACED";
}

export function isOrderCancellable(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}

function buildTimeline(
  currentStatus: OrderStatus,
  placedAt: Date,
  timestamps: OrderSimulationResult["timestamps"],
  cancelledAt: Date | null,
): TimelineEntry[] {
  if (currentStatus === "CANCELLED") {
    const entries: TimelineEntry[] = [
      {
        status: "PLACED",
        label: STATUS_LABELS.PLACED,
        timestamp: placedAt.toISOString(),
        completed: true,
        current: false,
      },
    ];
    if (timestamps.acceptedAt) {
      entries.push({
        status: "ACCEPTED",
        label: STATUS_LABELS.ACCEPTED,
        timestamp: timestamps.acceptedAt.toISOString(),
        completed: true,
        current: false,
      });
    }
    entries.push({
      status: "CANCELLED",
      label: STATUS_LABELS.CANCELLED,
      timestamp: cancelledAt?.toISOString() ?? new Date().toISOString(),
      completed: true,
      current: true,
    });
    return entries;
  }

  const currentRank = STATUS_RANK[currentStatus];
  const tsMap: Record<Exclude<OrderStatus, "CANCELLED">, Date | null> = {
    PLACED: placedAt,
    ACCEPTED: timestamps.acceptedAt,
    PREPARING: timestamps.preparingAt,
    OUT_FOR_DELIVERY: timestamps.outForDeliveryAt,
    DELIVERED: timestamps.deliveredAt,
  };

  return ORDER_TIMELINE_STEPS.map((step) => {
    const rank = STATUS_RANK[step];
    return {
      status: step,
      label: STATUS_LABELS[step],
      timestamp: tsMap[step]?.toISOString() ?? null,
      completed: rank <= currentRank,
      current: step === currentStatus,
    };
  });
}

export function computeSimulatedOrderState(
  order: OrderSimulationInput,
  now: Date = new Date(),
): OrderSimulationResult {
  const initialStatus = normalizeOrderStatus(order.status);
  const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - order.placedAt.getTime()) / 1000));

  const timestamps = {
    acceptedAt: order.acceptedAt,
    preparingAt: order.preparingAt,
    outForDeliveryAt: order.outForDeliveryAt,
    deliveredAt: order.deliveredAt,
  };

  if (initialStatus === "CANCELLED" || initialStatus === "DELIVERED") {
    return {
      status: initialStatus,
      changed: false,
      elapsedSeconds,
      etaRemainingMins: 0,
      cancellable: false,
      timestamps,
      timeline: buildTimeline(initialStatus, order.placedAt, timestamps, order.cancelledAt),
    };
  }

  let nextStatus: Exclude<OrderStatus, "CANCELLED"> = "PLACED";
  if (elapsedSeconds >= STATUS_THRESHOLDS_SEC.DELIVERED) {
    nextStatus = "DELIVERED";
  } else if (elapsedSeconds >= STATUS_THRESHOLDS_SEC.OUT_FOR_DELIVERY) {
    nextStatus = "OUT_FOR_DELIVERY";
  } else if (elapsedSeconds >= STATUS_THRESHOLDS_SEC.PREPARING) {
    nextStatus = "PREPARING";
  } else if (elapsedSeconds >= STATUS_THRESHOLDS_SEC.ACCEPTED) {
    nextStatus = "ACCEPTED";
  }

  const nextRank = STATUS_RANK[nextStatus];
  const initialRank = STATUS_RANK[initialStatus];
  const finalStatus = nextRank > initialRank ? nextStatus : initialStatus;
  const finalRank = STATUS_RANK[finalStatus];

  const addSec = (s: number) => new Date(order.placedAt.getTime() + s * 1000);
  if (finalRank >= 1 && !timestamps.acceptedAt) {
    timestamps.acceptedAt = addSec(STATUS_THRESHOLDS_SEC.ACCEPTED);
  }
  if (finalRank >= 2 && !timestamps.preparingAt) {
    timestamps.preparingAt = addSec(STATUS_THRESHOLDS_SEC.PREPARING);
  }
  if (finalRank >= 3 && !timestamps.outForDeliveryAt) {
    timestamps.outForDeliveryAt = addSec(STATUS_THRESHOLDS_SEC.OUT_FOR_DELIVERY);
  }
  if (finalRank >= 4 && !timestamps.deliveredAt) {
    timestamps.deliveredAt = addSec(STATUS_THRESHOLDS_SEC.DELIVERED);
  }

  const remainingRatio = Math.max(0, 1 - elapsedSeconds / STATUS_THRESHOLDS_SEC.DELIVERED);
  const etaRemainingMins =
    finalStatus === "DELIVERED" ? 0 : Math.max(1, Math.ceil(order.etaMinutes * remainingRatio));

  return {
    status: finalStatus,
    changed: finalStatus !== initialStatus,
    elapsedSeconds,
    etaRemainingMins,
    cancellable: isOrderCancellable(finalStatus),
    timestamps,
    timeline: buildTimeline(finalStatus, order.placedAt, timestamps, order.cancelledAt),
  };
}
