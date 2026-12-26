"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type { McpTraceEvent, McpTraceStatus } from "@/src/domain/mcp-trace";

type StatusFilter = "ALL" | McpTraceStatus;

function statusBadgeClass(status: McpTraceStatus): string {
  switch (status) {
    case "PASS":
      return "border-emerald-400/35 bg-emerald-500/15 text-emerald-300";
    case "SCRUBBED":
      return "border-fuchsia-400/40 bg-fuchsia-500/15 text-fuchsia-200";
    case "BLOCKED":
      return "border-red-400/45 bg-red-500/20 text-red-200";
    case "ERROR":
      return "border-amber-400/45 bg-amber-500/20 text-amber-200";
  }
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

function TraceEventRow({ event }: { event: McpTraceEvent }) {
  const [expanded, setExpanded] = useState(
    event.status === "BLOCKED" || event.status === "SCRUBBED" || event.status === "ERROR",
  );
  const [copiedOne, setCopiedOne] = useState(false);

  const handleCopyOne = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(event, null, 2));
      setCopiedOne(true);
      window.setTimeout(() => setCopiedOne(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className={`rounded-xl border transition ${
        event.status === "BLOCKED"
          ? "border-red-500/40 bg-[#2d1616]"
          : event.status === "SCRUBBED"
            ? "border-fuchsia-500/35 bg-[#291728]"
            : event.status === "ERROR"
              ? "border-amber-500/40 bg-[#2d2214]"
              : "border-[#4b3324] bg-[#241811]"
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left cursor-pointer"
      >
        <div className="flex min-w-0 items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#c9ae94]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#c9ae94]" />
          )}
          <span
            className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-wide ${statusBadgeClass(
              event.status,
            )}`}
          >
            {event.status}
          </span>
          <span className="truncate font-mono text-[12px] font-semibold text-[#fff3e2]">
            {event.tool}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2 font-mono text-[10px] text-[#bfa58c]">
          <span className="rounded bg-[#1a110b] px-1.5 py-0.5 text-[#f7b955]">
            {event.duration_ms} ms
          </span>
          <span>{formatTime(event.timestamp)}</span>
        </div>
      </button>

      {(event.guardrail_code || event.guardrail_reason) && (
        <div
          className={`mx-3 mb-2 flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug ${
            event.status === "BLOCKED"
              ? "border-red-400/35 bg-red-500/12 text-red-100"
              : event.status === "SCRUBBED"
                ? "border-fuchsia-400/35 bg-fuchsia-500/12 text-fuchsia-100"
                : event.status === "ERROR"
                  ? "border-amber-400/35 bg-amber-500/12 text-amber-100"
                  : "border-emerald-400/25 bg-emerald-500/10 text-emerald-100"
          }`}
        >
          {event.status === "BLOCKED" ? (
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-300" />
          ) : event.status === "SCRUBBED" ? (
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-fuchsia-300" />
          ) : event.status === "ERROR" ? (
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
          ) : (
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />
          )}
          <div className="min-w-0">
            {event.guardrail_code && (
              <span className="mr-1.5 rounded bg-black/30 px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-wide">
                {event.guardrail_code}
              </span>
            )}
            {event.guardrail_reason && <span>{event.guardrail_reason}</span>}
          </div>
        </div>
      )}

      {expanded && (
        <div className="space-y-2 border-t border-white/10 px-3 py-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#b99b81]">
              Sanitized Input JSON
            </span>
            <button
              type="button"
              onClick={handleCopyOne}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-[#d6bfa8] hover:bg-white/10 cursor-pointer"
            >
              {copiedOne ? (
                <>
                  <Check className="h-3 w-3 text-emerald-300" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy event
                </>
              )}
            </button>
          </div>
          <pre className="max-h-36 overflow-auto rounded-lg border border-white/10 bg-[#140d08] p-2 font-mono text-[10.5px] leading-relaxed text-[#f1dfd0]">
            {JSON.stringify(event.input, null, 2)}
          </pre>

          <div className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#b99b81]">
            Output / Guardrail Payload
          </div>
          <pre className="max-h-52 overflow-auto rounded-lg border border-white/10 bg-[#140d08] p-2 font-mono text-[10.5px] leading-relaxed text-[#d9f3e7]">
            {JSON.stringify(event.output, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

export function McpGlassBoxDrawer({
  open,
  events,
  isLive,
  onClose,
  onClear,
}: {
  open: boolean;
  events: McpTraceEvent[];
  isLive: boolean;
  onClose: () => void;
  onClear: () => void;
}) {
  const [filter, setFilter] = useState<StatusFilter>("ALL");
  const [copiedAll, setCopiedAll] = useState(false);

  const stats = useMemo(() => {
    const counts = { PASS: 0, SCRUBBED: 0, BLOCKED: 0, ERROR: 0 };
    let totalMs = 0;
    for (const evt of events) {
      counts[evt.status] += 1;
      totalMs += evt.duration_ms;
    }
    const avgMs = events.length > 0 ? Math.round(totalMs / events.length) : 0;
    return { counts, avgMs };
  }, [events]);

  const filteredEvents = useMemo(() => {
    const list =
      filter === "ALL" ? events : events.filter((e) => e.status === filter);
    return [...list].reverse();
  }, [events, filter]);

  if (!open) return null;

  const handleCopyAll = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(events, null, 2));
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <>
      {/* Blocking slide-over backdrop only on mobile/tablet where side-by-side doesn't fit */}
      <div
        className="fixed inset-0 z-40 bg-[#1a0f08]/45 backdrop-blur-[2px] lg:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        role="complementary"
        aria-label="Live MCP Glass Box"
        className="pointer-events-auto fixed inset-y-0 right-0 z-50 flex h-full w-full max-w-[460px] flex-col border-l border-[#4e3626] bg-[#1b120c] text-[#f8ede0] shadow-2xl lg:static lg:z-auto lg:w-[400px] xl:w-[440px] lg:max-w-none lg:shrink-0 lg:shadow-none"
      >
        {/* Header */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[#3c291d] bg-[#140d08] px-4">
          <div className="flex min-w-0 items-center gap-2">
            <Terminal className="h-4 w-4 shrink-0 text-[#f7b955]" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate font-mono text-xs font-bold uppercase tracking-[0.1em] text-[#fff4e5]">
                  Live MCP Glass Box
                </h2>
                <span className="shrink-0 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2 py-0.5 font-mono text-[9px] font-bold text-emerald-300">
                  STATELESS /mcp
                </span>
              </div>
              {isLive && (
                <p className="flex items-center gap-1.5 font-mono text-[9.5px] text-[#f7b955]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#f7b955] animate-ping" />
                  Streaming live tool invocations...
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleCopyAll}
              disabled={events.length === 0}
              title="Copy full trace JSON"
              className="inline-flex items-center gap-1 rounded-lg border border-[#4b3324] bg-[#241811] px-2 py-1 text-[10.5px] font-semibold text-[#e6ceb6] hover:border-[#f7b955]/60 disabled:opacity-40 cursor-pointer"
            >
              {copiedAll ? (
                <>
                  <Check className="h-3 w-3 text-emerald-300" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  JSON
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClear}
              disabled={events.length === 0}
              title="Clear trace log"
              className="grid h-7 w-7 place-items-center rounded-lg border border-[#4b3324] bg-[#241811] text-[#d4baa1] hover:border-red-400/60 hover:text-red-300 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close MCP Glass Box"
              className="grid h-7 w-7 place-items-center rounded-lg text-[#d4baa1] hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid shrink-0 grid-cols-4 gap-2 border-b border-[#3c291d] bg-[#18100a] px-4 py-2.5">
          <div className="rounded-lg border border-[#3e2a1d] bg-[#21160f] px-2.5 py-1.5">
            <div className="font-mono text-[9.5px] uppercase text-[#a88d74]">Calls</div>
            <div className="font-mono text-sm font-bold text-[#fff4e5]">{events.length}</div>
          </div>
          <div className="rounded-lg border border-[#3e2a1d] bg-[#21160f] px-2.5 py-1.5">
            <div className="font-mono text-[9.5px] uppercase text-[#a88d74]">Avg ms</div>
            <div className="font-mono text-sm font-bold text-[#f7b955]">{stats.avgMs}</div>
          </div>
          <div className="rounded-lg border border-fuchsia-500/25 bg-[#241522] px-2.5 py-1.5">
            <div className="font-mono text-[9.5px] uppercase text-fuchsia-300/80">
              Scrubbed
            </div>
            <div className="font-mono text-sm font-bold text-fuchsia-200">
              {stats.counts.SCRUBBED}
            </div>
          </div>
          <div className="rounded-lg border border-red-500/25 bg-[#281515] px-2.5 py-1.5">
            <div className="font-mono text-[9.5px] uppercase text-red-300/80">
              Blocked
            </div>
            <div className="font-mono text-sm font-bold text-red-200">
              {stats.counts.BLOCKED}
            </div>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[#3c291d] px-4 py-2">
          {(["ALL", "PASS", "SCRUBBED", "BLOCKED", "ERROR"] as const).map((key) => {
            const count = key === "ALL" ? events.length : stats.counts[key];
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold transition cursor-pointer ${
                  active
                    ? "border-[#f7b955] bg-[#f7b955]/18 text-[#ffe2a8]"
                    : "border-[#4b3324] bg-[#21160f] text-[#bfa58c] hover:text-[#fff4e5]"
                }`}
              >
                {key} ({count})
              </button>
            );
          })}
        </div>

        {/* Event Stream */}
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-4">
          {filteredEvents.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-[#4b3324] bg-[#20150e] px-6 text-center">
              <Terminal className="mb-3 h-7 w-7 text-[#f7b955]/75" />
              <p className="font-mono text-xs font-bold text-[#fff3e2]">
                {events.length === 0
                  ? "No MCP trace events yet"
                  : `No ${filter} events in this session`}
              </p>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#b99e84]">
                Ask Genie to search dishes, add items to your cart, preview an order, or
                test an allergen/closed-kitchen guardrail. Every stateless{" "}
                <code className="rounded bg-black/30 px-1 py-0.5 text-[#f7b955]">/mcp</code>{" "}
                call and sanitizer pass streams here live.
              </p>
              <p className="mt-3 font-mono text-[10px] text-[#8f765f]">
                Tip: press Ctrl+Shift+M (or ⌘+Shift+M) anytime to toggle.
              </p>
            </div>
          ) : (
            filteredEvents.map((evt) => <TraceEventRow key={evt.id} event={evt} />)
          )}
        </div>
      </aside>
    </>
  );
}
