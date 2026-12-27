"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import {
  Check,
  Compass,
  Copy,
  LogOut,
  Menu,
  MessageCircle,
  Plus,
  ReceiptText,
  RotateCcw,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Terminal,
  User,
  Volume2,
  X,
} from "lucide-react";
import {
  consumeGoogleRedirectResult,
  isFirebaseBrowserConfigured,
  signOutFirebase,
} from "@/src/lib/firebase/client";
import { isVoiceStopCommand } from "@/src/domain/hinglish";
import type { McpTraceEvent } from "@/src/domain/mcp-trace";
import { normalizeVoiceTranscript } from "@/src/domain/transliterate";
import {
  buildVoiceReplySummary,
  type VoiceToolSummary,
} from "@/src/domain/speech";
import { AuthProfileModal, type ClientUser } from "./auth-profile-modal";
import { CartSidebar, type CartSidebarData } from "./cart-sidebar";
import { ExplorePanel } from "./explore-panel";
import { GenieMarkdown } from "./genie-markdown";
import { GenieThinkingCard } from "./genie-thinking-card";
import { LiveOrderCard, type TrackedOrderData } from "./live-order-card";
import { OrdersPanel } from "./orders-panel";
import { Sparkle } from "./landing/Sparkle";
import { hasInjectionNeutralized, ToolTracePill } from "./tool-trace-pill";
import {
  speakTextWithFallback,
  speakWithIndianWebSpeech,
  stopActiveSpeech,
  useVoiceFlow,
  VoiceControls,
} from "./voice-controls";
import { VoiceFlowBar } from "./voice-flow-bar";
import { WeatherBar } from "./weather-bar";
import { McpGlassBoxDrawer } from "./mcp-glass-box-drawer";
import type { WorkspaceTab } from "./workspace-tabs";

const STARTER_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes",
  "Bhai bina pyaaz lehsun kuch chatpata 350 ke andar dikhao",
  "Reorder my last meal",
  "What's in my cart?",
];

function formatChatError(err: Error): string {
  const raw = err.message ?? "";
  const lower = raw.toLowerCase();
  if (
    lower.includes("<!doctype html") ||
    lower.includes("<html") ||
    lower.includes("bad gateway") ||
    lower.includes("service is currently unavailable") ||
    /\b(502|503|504)\b/.test(lower)
  ) {
    return "Genie's backend is waking up or restarting. Please wait a moment and tap Retry.";
  }
  try {
    const parsed = JSON.parse(raw) as {
      error?: { message?: string };
      message?: string;
    };
    const msg = parsed.error?.message ?? parsed.message;
    if (typeof msg === "string" && msg.trim()) return msg.trim();
  } catch {
    // not JSON
  }
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("aborterror") ||
    lower.includes("timeouterror")
  ) {
    return "Connection was interrupted while reaching Genie. Tap Retry to try again.";
  }
  const stripped = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!stripped) return "Something went wrong while reaching Genie. Please try again.";
  return stripped.length > 220 ? `${stripped.slice(0, 217)}...` : stripped;
}

const chatFetchWithRetry: typeof fetch = async (input, init) => {
  const attempt = async () => fetch(input, init);
  let res = await attempt();
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    await new Promise((r) => setTimeout(r, 2500));
    res = await attempt();
  }
  const ct = res.headers.get("content-type") ?? "";
  if (
    !res.ok &&
    (ct.includes("text/html") || res.status === 502 || res.status === 503 || res.status === 504)
  ) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: {
          code: "BACKEND_UNAVAILABLE",
          message:
            "Genie's backend is waking up or restarting. Please wait a moment and tap Retry.",
        },
      }),
      {
        status: res.status,
        headers: { "Content-Type": "application/json" },
      },
    );
  }
  return res;
};

function extractOrderIdFromOutput(output: unknown): string | null {
  if (!output || typeof output !== "object") return null;
  const obj = output as Record<string, unknown>;
  const root =
    "structuredContent" in obj && obj.structuredContent && typeof obj.structuredContent === "object"
      ? (obj.structuredContent as Record<string, unknown>)
      : obj;
  if (root.ok === true && root.data && typeof root.data === "object") {
    const data = root.data as Record<string, unknown>;
    if (typeof data.order_id === "string") return data.order_id;
  }
  return null;
}

export function GenieWorkspace({
  initialUser,
  initialPrompt,
  initialTab = "chat",
  initialNeedsOnboarding = false,
}: {
  initialUser: ClientUser | null;
  initialPrompt?: string;
  initialTab?: WorkspaceTab;
  initialNeedsOnboarding?: boolean;
}) {
  const router = useRouter();
  const [user, setUser] = useState<ClientUser | null>(initialUser);
  const [needsOnboarding, setNeedsOnboarding] = useState(
    Boolean(initialUser && initialNeedsOnboarding),
  );
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  const [showProfile, setShowProfile] = useState(false);
  const [cart, setCart] = useState<CartSidebarData | null>(null);
  const [orders, setOrders] = useState<TrackedOrderData[]>([]);
  const [input, setInput] = useState(initialPrompt ?? "");
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [weatherRefreshKey, setWeatherRefreshKey] = useState(0);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [glassBoxOpen, setGlassBoxOpen] = useState(false);
  const [traceEvents, setTraceEvents] = useState<McpTraceEvent[]>([]);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const appendTraceEvent = useCallback((evt: McpTraceEvent) => {
    setTraceEvents((prev) => {
      if (prev.some((e) => e.id === evt.id)) return prev;
      const next = [...prev, evt];
      return next.length > 100 ? next.slice(next.length - 100) : next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCartDrawerOpen(false);
        setGlassBoxOpen(false);
        setMobileSidebarOpen(false);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        setGlassBoxOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const copyResetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  const handleCopyMessage = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = window.setTimeout(() => {
        setCopiedMsgId((current) => (current === id ? null : current));
      }, 1800);
    } catch {
      // ignore clipboard permission errors
    }
  }, []);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const lastSpokenMsgIdRef = useRef<string | null>(null);
  const autoListenTimerRef = useRef<number | null>(null);
  const lastSyncedToolCountRef = useRef(0);
  const isBusyRef = useRef(false);
  const userRef = useRef<ClientUser | null>(initialUser);
  const voiceEnabledRef = useRef(false);

  const {
    messages,
    sendMessage,
    regenerate,
    clearError,
    status,
    error,
    setMessages,
  } = useChat({
    transport: new DefaultChatTransport({
      api: "/api/chat",
      fetch: chatFetchWithRetry,
    }),
    onData: (dataPart) => {
      if (dataPart.type === "data-mcp-trace" && dataPart.data) {
        appendTraceEvent(dataPart.data as McpTraceEvent);
      }
    },
  });

  const isBusy = status === "streaming" || status === "submitted";

  useEffect(() => {
    isBusyRef.current = isBusy;
  }, [isBusy]);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
  }, [voiceEnabled]);
  useEffect(() => {
    return () => {
      if (autoListenTimerRef.current !== null) {
        window.clearTimeout(autoListenTimerRef.current);
      }
    };
  }, []);

  const clearAutoListen = useCallback(() => {
    if (autoListenTimerRef.current !== null) {
      window.clearTimeout(autoListenTimerRef.current);
      autoListenTimerRef.current = null;
    }
  }, []);

  const handleVoiceBargeIn = useCallback(() => {
    clearAutoListen();
    stopActiveSpeech(audioRef);
  }, [clearAutoListen]);

  const handleSendRef = useRef<(text: string) => boolean>(() => false);
  const endVoiceRef = useRef<() => void>(() => {});
  const setVoiceFlowStateRef = useRef<(s: "idle" | "listening" | "transcribing" | "thinking" | "speaking") => void>(() => {});

  const handleVoiceTranscript = useCallback((text: string) => {
    const normalized = normalizeVoiceTranscript(text);
    if (isVoiceStopCommand(normalized)) {
      endVoiceRef.current();
      return;
    }
    const dispatched = handleSendRef.current(normalized);
    if (!dispatched) {
      setVoiceFlowStateRef.current("idle");
    }
  }, []);

  const voiceFlow = useVoiceFlow({
    onTranscript: handleVoiceTranscript,
    onBargeIn: handleVoiceBargeIn,
  });

  const {
    setFlowState: setVoiceFlowState,
    startListening: startVoiceListening,
    endVoiceMode: endVoiceFlowMode,
    toggleContinuousMode: toggleVoiceContinuous,
    toggleVoiceLang: toggleVoiceFlowLang,
    continuousMode: voiceContinuousMode,
    flowState: voiceFlowState,
    voiceLang: currentVoiceLang,
  } = voiceFlow;

  useEffect(() => {
    endVoiceRef.current = endVoiceFlowMode;
  }, [endVoiceFlowMode]);

  useEffect(() => {
    setVoiceFlowStateRef.current = setVoiceFlowState;
  }, [setVoiceFlowState]);

  const continuousVoiceRef = useRef(false);
  useEffect(() => {
    continuousVoiceRef.current = voiceContinuousMode;
  }, [voiceContinuousMode]);

  // Keep VoiceFlowBar in "thinking" while the agent streams
  useEffect(() => {
    if (isBusy && (voiceContinuousMode || voiceFlowState === "transcribing")) {
      setVoiceFlowState("thinking");
    }
  }, [isBusy, voiceContinuousMode, voiceFlowState, setVoiceFlowState]);

  const activeToolName = (() => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant") return null;
    for (let i = last.parts.length - 1; i >= 0; i--) {
      const part = last.parts[i];
      if (!part) continue;
      if (part.type.startsWith("tool-") || part.type === "dynamic-tool") {
        const p = part as {
          type: string;
          toolName?: string;
          state?: string;
        };
        if (
          p.state !== "output-available" &&
          p.state !== "output-error"
        ) {
          return p.toolName ?? part.type.replace(/^tool-/, "");
        }
      }
    }
    return null;
  })();

  const shieldNeutralizedCount = messages.reduce((count, msg) => {
    for (const part of msg.parts) {
      if (part.type.startsWith("tool-") || part.type === "dynamic-tool") {
        const p = part as { output?: unknown };
        if (hasInjectionNeutralized(p.output)) count += 1;
      }
    }
    return count;
  }, 0);

  const refreshSidebar = useCallback(async () => {
    try {
      const [cartRes, ordersRes, meRes] = await Promise.all([
        fetch("/api/cart", { cache: "no-store" }),
        fetch("/api/orders", { cache: "no-store" }),
        fetch("/api/auth/me", { cache: "no-store" }),
      ]);
      if (cartRes.ok) {
        const cJson = (await cartRes.json()) as { ok: boolean; data?: CartSidebarData };
        if (cJson.ok && cJson.data) setCart(cJson.data);
      }
      if (ordersRes.ok) {
        const oJson = (await ordersRes.json()) as { ok: boolean; data?: TrackedOrderData[] };
        if (oJson.ok && oJson.data) setOrders(oJson.data);
      }
      if (meRes.ok) {
        const mJson = (await meRes.json()) as { ok: boolean; data?: { user?: ClientUser } };
        if (mJson.ok && mJson.data?.user) {
          const next = mJson.data.user;
          setUser((prev) => {
            if (
              prev &&
              prev.id === next.id &&
              prev.name === next.name &&
              prev.email === next.email &&
              prev.city === next.city &&
              prev.address === next.address &&
              prev.diet === next.diet &&
              prev.default_budget === next.default_budget &&
              prev.allergens.join(",") === next.allergens.join(",")
            ) {
              return prev;
            }
            if (
              !prev ||
              prev.city !== next.city ||
              prev.diet !== next.diet ||
              prev.allergens.join(",") !== next.allergens.join(",")
            ) {
              setWeatherRefreshKey((k) => k + 1);
            }
            return next;
          });
        }
      }
    } catch {
      // ignore network blip
    }
  }, []);

  const currentUserId = user?.id ?? null;

  useEffect(() => {
    if (currentUserId) {
      void refreshSidebar();
      return;
    }
    if (!isFirebaseBrowserConfigured()) return;
    let cancelled = false;
    void (async () => {
      const cred = await consumeGoogleRedirectResult();
      if (!cred || cancelled) return;
      try {
        const idToken = await cred.user.getIdToken();
        const res = await fetch("/auth/firebase", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          data?: { user?: ClientUser };
        };
        if (!cancelled && json.ok && json.data?.user) {
          setUser(json.data.user);
          setNeedsOnboarding(true);
        }
      } catch {
        // ignore redirect completion error
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUserId, refreshSidebar]);

  // Immediately refresh Live Cart & Orders whenever add_to_cart / place_order / cancel_order finishes
  useEffect(() => {
    if (!user) return;
    let completedMutatingTools = 0;
    for (const msg of messages) {
      if (msg.role !== "assistant") continue;
      for (const part of msg.parts) {
        if (part.type.startsWith("tool-") || part.type === "dynamic-tool") {
          const p = part as { type: string; toolName?: string; state?: string };
          const name = p.toolName ?? part.type.replace(/^tool-/, "");
          if (
            p.state === "output-available" &&
            (name === "add_to_cart" || name === "place_order" || name === "cancel_order")
          ) {
            completedMutatingTools += 1;
          }
        }
      }
    }
    if (completedMutatingTools !== lastSyncedToolCountRef.current) {
      lastSyncedToolCountRef.current = completedMutatingTools;
      void refreshSidebar();
    }
  }, [messages, user, refreshSidebar]);

  useEffect(() => {
    if (status === "ready" && user && messages.length > 0) {
      void refreshSidebar();

      const scheduleAutoListen = () => {
        if (!continuousVoiceRef.current) {
          setVoiceFlowState("idle");
          return;
        }
        clearAutoListen();
        autoListenTimerRef.current = window.setTimeout(() => {
          if (continuousVoiceRef.current && !isBusyRef.current) {
            startVoiceListening();
          }
        }, 350);
      };

      const last = messages[messages.length - 1];
      if (!last || last.role !== "assistant" || last.id === lastSpokenMsgIdRef.current) {
        if (voiceFlowState === "thinking") {
          scheduleAutoListen();
        }
        return;
      }
      lastSpokenMsgIdRef.current = last.id;

      const text = last.parts
        .filter((p): p is { type: "text"; text: string } => p.type === "text")
        .map((p) => p.text)
        .join(" ");
      const toolSummaries: VoiceToolSummary[] = [];
      for (const part of last.parts) {
        if (part.type.startsWith("tool-") || part.type === "dynamic-tool") {
          const p = part as { type: string; toolName?: string; output?: unknown };
          toolSummaries.push({
            toolName: p.toolName ?? part.type.replace(/^tool-/, ""),
            output: p.output,
          });
        }
      }

      if (voiceEnabledRef.current) {
        const spokenSummary = buildVoiceReplySummary(
          text,
          toolSummaries,
          currentVoiceLang,
        );
        if (spokenSummary) {
          setVoiceFlowState("speaking");
          speakWithIndianWebSpeech(spokenSummary, () => {
            scheduleAutoListen();
          });
          return;
        }
      }

      if (continuousVoiceRef.current) {
        scheduleAutoListen();
      } else if (voiceFlowState === "thinking") {
        setVoiceFlowState("idle");
      }
    }
  }, [
    status,
    messages,
    user,
    refreshSidebar,
    clearAutoListen,
    setVoiceFlowState,
    startVoiceListening,
    currentVoiceLang,
    voiceFlowState,
  ]);

  useEffect(() => {
    if (error) {
      clearAutoListen();
      setVoiceFlowState("idle");
      if (continuousVoiceRef.current) {
        autoListenTimerRef.current = window.setTimeout(() => {
          if (continuousVoiceRef.current && !isBusyRef.current) {
            startVoiceListening();
          }
        }, 800);
      }
    }
  }, [error, clearAutoListen, setVoiceFlowState, startVoiceListening]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  const handleSend = useCallback(
    (text: string): boolean => {
      const trimmed = text.trim();
      if (!trimmed || isBusyRef.current || !userRef.current) return false;
      clearAutoListen();
      stopActiveSpeech(audioRef);
      setInput("");
      void sendMessage({ text: trimmed });
      return true;
    },
    [clearAutoListen, sendMessage],
  );

  useEffect(() => {
    handleSendRef.current = handleSend;
  }, [handleSend]);

  const switchToChatWithPrompt = (prompt: string) => {
    setActiveTab("chat");
    handleSend(prompt);
  };

  const handleTabChange = (tab: WorkspaceTab) => {
    setActiveTab(tab);
    setMobileSidebarOpen(false);
    if (tab === "orders" && user) {
      void refreshSidebar();
    }
  };

  const handleNewChat = () => {
    clearAutoListen();
    stopActiveSpeech(audioRef);
    voiceFlow.endVoiceMode();
    setMessages([]);
    setTraceEvents([]);
    setInput("");
    setActiveTab("chat");
    setMobileSidebarOpen(false);
  };

  const cartItemCount =
    cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const cartReceiptCount = cart?.receipts?.length ?? (cartItemCount > 0 ? 1 : 0);
  const cartGrandTotal = cart?.pricing.grand_total ?? 0;

  const handleUpdateCartItemQty = useCallback(
    async (dishId: string, quantity: number) => {
      try {
        await fetch("/api/cart", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dish_id: dishId, quantity, mode: "set" }),
        });
        await refreshSidebar();
      } catch {
        // ignore transient errors
      }
    },
    [refreshSidebar],
  );

  const formatSidebarOrderStatus = (status: string) => {
    switch (status) {
      case "DELIVERED":
        return {
          label: "Delivered",
          cls: "bg-[color:var(--teal)]/18 text-[#165e56]",
        };
      case "CANCELLED":
        return {
          label: "Cancelled",
          cls: "bg-[color:var(--red)]/12 text-[color:var(--red-deep)]",
        };
      case "OUT_FOR_DELIVERY":
        return {
          label: "On the way",
          cls: "bg-[color:var(--yellow)]/35 text-[color:var(--rust)]",
        };
      case "PREPARING":
        return {
          label: "Preparing",
          cls: "bg-[color:var(--orange)]/18 text-[color:var(--rust)]",
        };
      case "ACCEPTED":
        return {
          label: "Accepted",
          cls: "bg-[color:var(--orange)]/15 text-[color:var(--rust)]",
        };
      default:
        return {
          label: "Placed",
          cls: "bg-[color:var(--yellow)]/28 text-[color:var(--brown)]",
        };
    }
  };

  const activeOrderCount = orders.filter((o) =>
    ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"].includes(o.status),
  ).length;

  const handleOrderUpdate = useCallback((updated: TrackedOrderData) => {
    setOrders((prev) => {
      const exists = prev.some((o) => o.order_id === updated.order_id);
      if (!exists) return [updated, ...prev];
      return prev.map((o) => (o.order_id === updated.order_id ? updated : o));
    });
  }, []);

  const handleLogout = async () => {
    await signOutFirebase().catch(() => {});
    await fetch("/api/auth/logout", { method: "POST" });
    stopActiveSpeech(audioRef);
    setUser(null);
    setNeedsOnboarding(false);
    setCart(null);
    setOrders([]);
    setMessages([]);
    setTraceEvents([]);
    setGlassBoxOpen(false);
    router.push("/");
    router.refresh();
  };

  const handleClearCart = async () => {
    await fetch("/api/cart", { method: "DELETE" });
    refreshSidebar();
  };

  const handleGoToLanding = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    clearAutoListen();
    stopActiveSpeech(audioRef);
    endVoiceFlowMode();
    setMobileSidebarOpen(false);
    window.location.assign("/");
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-[color:var(--cream-soft)]">
      {/* Brand Row */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[rgba(61,36,21,0.1)] px-4">
        <a
          href="/"
          onClick={handleGoToLanding}
          title="Go to landing page"
          className="flex items-center gap-2 hover:opacity-85 transition cursor-pointer"
        >
          <span className="font-display text-[20px] leading-none tracking-tight text-[color:var(--brown)]">
            TWIGGY
          </span>
          <span className="rounded-full border border-[rgba(61,36,21,0.14)] bg-[color:var(--cream)] px-2 py-0.5 text-[9.5px] font-extrabold tracking-[0.14em] text-[color:var(--rust)]">
            GENIE
          </span>
        </a>
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(false)}
          aria-label="Close navigation"
          className="grid h-8 w-8 place-items-center rounded-full text-[color:var(--brown)] hover:bg-[color:var(--cream)] lg:hidden cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* + New Chat */}
      <div className="px-3 pb-2 pt-3">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex w-full items-center justify-center gap-1.5 rounded-[12px] border border-[rgba(61,36,21,0.16)] bg-[#fffaf1] py-2 text-xs font-semibold text-[color:var(--brown)] shadow-[0_2px_6px_rgba(80,40,10,0.04)] transition hover:border-[color:var(--red)]/45 hover:bg-white cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          New Chat
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="space-y-0.5 px-2.5 py-1" aria-label="Workspace navigation">
        {[
          { id: "chat" as const, label: "Genie Chat", icon: MessageCircle },
          { id: "explore" as const, label: "Explore", icon: Compass },
          { id: "orders" as const, label: "Orders", icon: ReceiptText },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleTabChange(item.id)}
              className={`flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-[13px] transition cursor-pointer ${
                active
                  ? "border-l-[3px] border-[color:var(--red)] bg-[#fffaf1] font-bold text-[color:var(--red)] shadow-[0_2px_8px_rgba(80,40,10,0.05)]"
                  : "border-l-[3px] border-transparent font-medium text-[rgba(61,36,21,0.78)] hover:bg-[#fffaf1]/65 hover:text-[color:var(--brown)]"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
              {item.id === "orders" && activeOrderCount > 0 && (
                <span className="ml-auto rounded-full bg-[color:var(--red)] px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                  {activeOrderCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Recent Orders */}
      <div className="mt-3 flex-1 overflow-y-auto border-t border-[rgba(61,36,21,0.1)] px-3.5 pb-3 pt-4">
        <div className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[rgba(61,36,21,0.52)]">
          Recent Orders
        </div>
        {orders.length === 0 ? (
          <p className="text-[11px] text-[rgba(61,36,21,0.48)]">
            No orders yet. Start a chat to order safely.
          </p>
        ) : (
          <div className="space-y-1.5">
            {orders.slice(0, 6).map((o) => {
              const badge = formatSidebarOrderStatus(o.status);
              return (
                <button
                  key={o.order_id}
                  type="button"
                  onClick={() => handleTabChange("orders")}
                  className="flex w-full items-center gap-1.5 rounded-[10px] px-2 py-1.5 text-left text-[11.5px] transition hover:bg-[#fffaf1] cursor-pointer"
                >
                  <span className="font-mono font-bold text-[color:var(--brown)]">
                    {o.order_code}
                  </span>
                  <span className="text-[rgba(61,36,21,0.3)]">·</span>
                  <span
                    className={`truncate rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Sidebar Bottom Footer */}
      <div className="shrink-0 space-y-2 border-t border-[rgba(61,36,21,0.1)] p-3">
        <button
          type="button"
          onClick={() => {
            setMobileSidebarOpen(false);
            setCartDrawerOpen(true);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-[12px] border border-[rgba(61,36,21,0.16)] bg-[#fffaf1] px-3 py-2 text-xs font-semibold text-[color:var(--brown)] shadow-[0_2px_6px_rgba(80,40,10,0.04)] transition hover:border-[color:var(--red)]/50 hover:bg-white cursor-pointer"
        >
          <ShoppingCart className="h-3.5 w-3.5 text-[color:var(--brown)]" />
          <span>
            Cart ({cartItemCount} {cartItemCount === 1 ? "item" : "items"}
            {cartReceiptCount >= 2 ? ` · ${cartReceiptCount} receipts` : ""}
            {cartItemCount > 0 ? ` · ₹${cartGrandTotal}` : ""})
          </span>
        </button>

        {user && (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                setMobileSidebarOpen(false);
                setShowProfile(true);
              }}
              title="Edit city, diet & allergen guardrails"
              className="flex min-w-0 items-center gap-1.5 rounded-full px-2 py-1 text-[11.5px] font-semibold text-[color:var(--brown)] transition hover:bg-[#fffaf1] cursor-pointer"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-[color:var(--teal)]"
                aria-hidden="true"
              />
              <span className="truncate">{user.city}</span>
              <span className="text-[rgba(61,36,21,0.28)]">|</span>
              <span className="uppercase">{user.diet}</span>
            </button>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setMobileSidebarOpen(false);
                  setShowProfile(true);
                }}
                title="Profile & Guardrails"
                className="grid h-7 w-7 place-items-center rounded-full text-[rgba(61,36,21,0.68)] hover:bg-[#fffaf1] hover:text-[color:var(--brown)] cursor-pointer"
              >
                <User className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        {user && (
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-1.5 rounded-[10px] border border-[rgba(61,36,21,0.14)] bg-[#fffaf1] py-1.5 text-[11px] font-bold text-[rgba(61,36,21,0.75)] transition hover:border-[color:var(--red)]/45 hover:bg-[color:var(--red)]/8 hover:text-[color:var(--red)] cursor-pointer"
          >
            <LogOut className="h-3 w-3" aria-hidden="true" />
            Sign out
          </button>
        )}
      </div>
    </div>
  );

  if (user && needsOnboarding) {
    const cleanNextUrl = (() => {
      const sp = new URLSearchParams();
      if (initialTab !== "chat") sp.set("tab", initialTab);
      if (initialPrompt) sp.set("prompt", initialPrompt);
      const qs = sp.toString();
      return qs ? `/app?${qs}` : "/app";
    })();

    return (
      <div className="twiggy-app flex min-h-screen items-center justify-center bg-[color:var(--cream)] p-4">
        <AuthProfileModal
          mode="onboarding"
          user={user}
          onClose={() => {}}
          onSuccess={(updatedUser) => {
            setUser(updatedUser);
            setNeedsOnboarding(false);
            setWeatherRefreshKey((k) => k + 1);
            router.replace(cleanNextUrl);
            void refreshSidebar();
          }}
        />
      </div>
    );
  }

  return (
    <div className="twiggy-app flex h-screen overflow-hidden bg-[color:var(--cream)]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-[252px] shrink-0 border-r border-[rgba(61,36,21,0.12)] lg:block">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Left Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fixed inset-0 bg-[#2b170c]/40 backdrop-blur-[2px]"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside className="relative z-10 h-full w-[264px] max-w-[82vw] border-r border-[rgba(61,36,21,0.16)] shadow-2xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Right Main Stage */}
      <div className="flex min-w-0 flex-1 flex-col bg-[color:var(--cream)]">
        {/* Minimal Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-[rgba(61,36,21,0.08)] px-4 sm:px-6">
          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open navigation"
              className="grid h-9 w-9 place-items-center rounded-full border border-[rgba(61,36,21,0.16)] bg-[#fffaf1] text-[color:var(--brown)] cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <a
              href="/"
              onClick={handleGoToLanding}
              title="Go to landing page"
              className="flex items-center gap-2 hover:opacity-85 transition cursor-pointer"
            >
              <span className="font-display text-lg leading-none text-[color:var(--brown)]">
                TWIGGY
              </span>
              <span className="rounded-full border border-[rgba(61,36,21,0.14)] bg-[color:var(--cream)] px-2 py-0.5 text-[9px] font-extrabold tracking-[0.14em] text-[color:var(--rust)]">
                GENIE
              </span>
            </a>
          </div>
          <div className="hidden lg:block" />

          {user && (
            <div className="flex items-center gap-2">
              {(() => {
                const blockedCount = traceEvents.filter((e) => e.status === "BLOCKED").length;
                const scrubbedCount = traceEvents.filter((e) => e.status === "SCRUBBED").length;
                const dotCls =
                  blockedCount > 0
                    ? "bg-red-500"
                    : scrubbedCount > 0
                      ? "bg-fuchsia-500"
                      : traceEvents.length > 0
                        ? "bg-emerald-500"
                        : "bg-[rgba(61,36,21,0.3)]";
                return (
                  <button
                    type="button"
                    onClick={() => setGlassBoxOpen((v) => !v)}
                    title="Toggle Live MCP Glass Box Drawer (Ctrl+Shift+M)"
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-bold transition cursor-pointer ${
                      glassBoxOpen
                        ? "border-[#f7b955] bg-[#1b120c] text-[#ffe2a8]"
                        : "border-[rgba(61,36,21,0.16)] bg-[#fffaf1] text-[color:var(--brown)] hover:border-[#1b120c]/50"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${dotCls} ${isBusy ? "animate-ping" : ""}`} />
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">MCP Glass Box</span>
                    {traceEvents.length > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                          glassBoxOpen
                            ? "bg-[#f7b955]/20 text-[#ffe2a8]"
                            : "bg-[color:var(--brown)]/10 text-[color:var(--brown)]"
                        }`}
                      >
                        {traceEvents.length}
                      </span>
                    )}
                  </button>
                );
              })()}

              <button
                type="button"
                onClick={() => setShowProfile(true)}
                title={
                  shieldNeutralizedCount > 0
                    ? `${shieldNeutralizedCount} prompt-injection payload(s) neutralized by OWASP sanitizer`
                    : "OWASP prompt-injection sanitizer and diet/allergen firewalls are active"
                }
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-bold transition cursor-pointer ${
                  shieldNeutralizedCount > 0
                    ? "border-[color:var(--wine)] bg-[color:var(--wine)] text-[color:var(--cream)]"
                    : "border-[rgba(61,36,21,0.16)] bg-[#fffaf1] text-[color:var(--brown)] hover:border-[color:var(--teal)]/60"
                }`}
              >
                <ShieldCheck
                  className={`h-3.5 w-3.5 ${
                    shieldNeutralizedCount > 0
                      ? "text-[color:var(--cream)]"
                      : "text-[color:var(--teal)]"
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {shieldNeutralizedCount > 0
                    ? `Security Shield · ${shieldNeutralizedCount}`
                    : "Security Shield"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowProfile(true)}
                title="Profile & Dietary Guardrails"
                className="grid h-8 w-8 place-items-center rounded-full border border-[rgba(61,36,21,0.14)] bg-[#fffaf1] text-[color:var(--brown)] hover:border-[color:var(--red)]/45 cursor-pointer"
              >
                <User className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleLogout}
                title="Log out"
                aria-label="Log out"
                className="flex items-center gap-1.5 rounded-full border border-[rgba(61,36,21,0.16)] bg-[#fffaf1] px-3 py-1.5 text-[11.5px] font-bold text-[color:var(--brown)] transition hover:border-[color:var(--red)]/50 hover:bg-[color:var(--red)]/8 hover:text-[color:var(--red)] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Log out</span>
              </button>
            </div>
          )}
        </header>

        {/* Chat View (kept mounted so tab switches never drop history or streaming replies) */}
        <main
          className={`${activeTab === "chat" ? "flex" : "hidden"} min-h-0 flex-1 flex-col`}
        >
          <div className="flex-1 overflow-y-auto">
            {messages.length === 0 ? (
              <div className="mx-auto flex min-h-full max-w-[700px] flex-col items-center justify-center px-4 py-8 text-center">
                <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-[color:var(--red)] shadow-[0_14px_30px_rgba(227,28,28,0.28)] ring-4 ring-[#fffaf1]">
                  <Sparkle size={28} color="#fffaf1" />
                </div>
                <p className="text-[10.5px] font-extrabold tracking-[0.22em] text-[rgba(61,36,21,0.52)]">
                  MCP-NATIVE AI FOOD COMMERCE
                </p>
                <h2 className="font-display mt-2.5 text-[clamp(30px,4.2vw,44px)] leading-[1.08] tracking-tight text-[color:var(--brown)]">
                  What are you{" "}
                  <span className="inline-block rounded-[10px] bg-[color:var(--red)]/14 px-2.5 py-0.5 text-[color:var(--red)]">
                    craving
                  </span>
                  {user ? `, ${user.name.split(" ")[0]}?` : "?"}
                </h2>
                <p className="mx-auto mt-3.5 max-w-md text-[12.5px] font-medium leading-relaxed text-[rgba(61,36,21,0.68)]">
                  Every search, cart mutation, and order flows through our stateless{" "}
                  <code className="rounded-md border border-[rgba(61,36,21,0.14)] bg-[#fffaf1] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[color:var(--red-deep)]">
                    /mcp
                  </code>{" "}
                  server with dietary, allergen, and confirmation guardrails.
                </p>
                <div className="mt-7 grid w-full max-w-[660px] grid-cols-1 gap-3 text-left sm:grid-cols-2">
                  {STARTER_PROMPTS.map((p) => {
                    const isCartPrompt = p.toLowerCase().includes("cart");
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => handleSend(p)}
                        className="flex items-start gap-2.5 rounded-[14px] border border-[rgba(61,36,21,0.14)] bg-[#fffaf1] px-4 py-3.5 text-[12.5px] font-medium leading-snug text-[color:var(--brown)] shadow-[0_3px_10px_rgba(80,40,10,0.04)] transition hover:-translate-y-0.5 hover:border-[color:var(--red)]/45 hover:bg-white cursor-pointer"
                      >
                        {isCartPrompt ? (
                          <ShoppingCart className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[rgba(61,36,21,0.52)]" />
                        ) : (
                          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[rgba(61,36,21,0.48)]" />
                        )}
                        <span>{p}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mx-auto w-full max-w-[820px] space-y-6 px-4 py-6 sm:px-6">

            {messages.map((msg, msgIndex) => {
              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[78%] rounded-[22px] rounded-br-[6px] bg-[color:var(--red)] px-4 py-2.5 text-[14.5px] font-medium leading-relaxed text-white shadow-[0_8px_18px_rgba(196,19,9,0.22)]">
                      {msg.parts.map((part, idx) =>
                        part.type === "text" ? (
                          <div key={`${msg.id}-t-${idx}`} className="whitespace-pre-wrap">
                            {part.text}
                          </div>
                        ) : null,
                      )}
                    </div>
                  </div>
                );
              }

              const fullAssistantText = msg.parts
                .filter((p): p is { type: "text"; text: string } => p.type === "text")
                .map((p) => p.text)
                .join("\n\n")
                .trim();
              const isStreamingThis = isBusy && msgIndex === messages.length - 1;
              const isCopied = copiedMsgId === msg.id;

              return (
                <div
                  key={msg.id}
                  className="flex w-full max-w-[820px] items-start gap-3 sm:gap-3.5"
                >
                  <div
                    className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[color:var(--red)] text-[#fffaf1] shadow-[0_4px_12px_rgba(196,19,9,0.25)] ring-2 ring-[#fffaf1]"
                    aria-hidden="true"
                  >
                    <Sparkles className="h-4 w-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex items-center gap-2">
                      <span className="text-xs font-extrabold tracking-tight text-[color:var(--brown)]">
                        Twiggy Genie
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {msg.parts.map((part, idx) => {
                        if (part.type === "text") {
                          return (
                            <div key={`${msg.id}-t-${idx}`} className="py-0.5">
                              <GenieMarkdown content={part.text} />
                            </div>
                          );
                        }

                        if (part.type.startsWith("tool-") || part.type === "dynamic-tool") {
                          const p = part as {
                            type: string;
                            toolName?: string;
                            state?: string;
                            input?: unknown;
                            output?: unknown;
                          };
                          const toolName =
                            p.toolName ?? part.type.replace(/^tool-/, "");
                          const placedOrderId =
                            toolName === "place_order"
                              ? extractOrderIdFromOutput(p.output)
                              : null;

                          return (
                            <div key={`${msg.id}-tool-${idx}`}>
                              <ToolTracePill
                                toolName={toolName}
                                state={p.state ?? "output-available"}
                                input={p.input}
                                output={p.output}
                                onConfirmOrder={(confId, highValue) =>
                                  handleSend(
                                    highValue
                                      ? `Yes, I explicitly confirm the high-value order above ₹2,000. Please place order with confirmation_id ${confId} and confirm_high_value: true.`
                                      : `Yes, confirmed! Please place order with confirmation_id ${confId}.`,
                                  )
                                }
                                onSelectDish={(num, dish) =>
                                  handleSend(
                                    `Add number ${num} (${dish.name}, dish_id ${dish.dish_id}) to my cart.`,
                                  )
                                }
                                onSelectMultipleDishes={(selections) => {
                                  const parts = selections.map(
                                    (s) =>
                                      `${s.quantity}x ${s.dish.name} (dish_id ${s.dish.dish_id})`,
                                  );
                                  handleSend(`Add ${parts.join(" and ")} to my cart.`);
                                }}
                              />
                              {placedOrderId && (
                                <div className="mt-2">
                                  <LiveOrderCard
                                    orderId={placedOrderId}
                                    onOrderUpdate={handleOrderUpdate}
                                  />
                                </div>
                              )}
                            </div>
                          );
                        }

                        return null;
                      })}
                    </div>

                    {fullAssistantText && !isStreamingThis && (
                      <div className="mt-2 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(msg.id, fullAssistantText)}
                          title="Copy answer"
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[rgba(61,36,21,0.68)] transition hover:bg-[rgba(61,36,21,0.08)] hover:text-[color:var(--brown)] cursor-pointer"
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-700" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => speakTextWithFallback(fullAssistantText, audioRef)}
                          title="Read answer aloud"
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[rgba(61,36,21,0.68)] transition hover:bg-[rgba(61,36,21,0.08)] hover:text-[color:var(--brown)] cursor-pointer"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>Listen</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {isBusy && (
              <div className="flex justify-start">
                <GenieThinkingCard
                  city={user?.city ?? "Bengaluru"}
                  diet={user?.diet ?? "veg"}
                  activeTool={activeToolName}
                />
              </div>
            )}

            {error && (
              <div className="flex items-center justify-between gap-3 rounded-[16px] border border-[color:var(--red)]/30 bg-[#fffaf1] px-4 py-3 text-xs font-medium text-[color:var(--red-deep)] shadow-xs">
                <span className="leading-relaxed">{formatChatError(error)}</span>
                <button
                  type="button"
                  onClick={() => {
                    clearError();
                    void regenerate();
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[color:var(--red)] px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-[color:var(--red-deep)] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Retry
                </button>
              </div>
            )}

            <div ref={scrollEndRef} />
            <div className="h-2" />
              </div>
            )}
          </div>

          {/* Centered Floating Bottom Composer Dock */}
          <div className="mx-auto w-full max-w-[780px] shrink-0 px-4 pb-3 pt-1">
            {user && (
              <WeatherBar
                city={user.city}
                refreshKey={weatherRefreshKey}
                onPickSuggestion={(prompt) => handleSend(prompt)}
              />
            )}

            <VoiceFlowBar
              state={voiceFlowState}
              levels={voiceFlow.levels}
              interimTranscript={voiceFlow.interimTranscript}
              sttEngine={voiceFlow.sttEngine}
              voiceLang={currentVoiceLang}
              onToggleLang={toggleVoiceFlowLang}
              continuousMode={voiceContinuousMode}
              muted={!voiceEnabled}
              micError={voiceFlow.micError}
              onResumeListening={startVoiceListening}
              onInterrupt={() => {
                handleVoiceBargeIn();
                if (voiceContinuousMode) {
                  startVoiceListening();
                } else {
                  setVoiceFlowState("idle");
                }
              }}
              onEndVoice={endVoiceFlowMode}
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend(input);
              }}
              className="flex items-center gap-1.5 rounded-full border border-[rgba(61,36,21,0.16)] bg-[#fffaf1] p-1.5 pl-2.5 shadow-[0_10px_28px_rgba(80,40,10,0.09)] focus-within:border-[color:var(--red)]/50"
            >
              <VoiceControls
                variant="inline"
                voiceEnabled={voiceEnabled}
                onToggleVoice={() => {
                  if (voiceEnabled) {
                    stopActiveSpeech(audioRef);
                    if (voiceFlowState === "speaking") {
                      if (voiceContinuousMode) {
                        startVoiceListening();
                      } else {
                        setVoiceFlowState("idle");
                      }
                    }
                  }
                  setVoiceEnabled((v) => !v);
                }}
                continuousMode={voiceContinuousMode}
                flowState={voiceFlowState}
                onToggleContinuous={toggleVoiceContinuous}
              />
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={!user || isBusy}
                placeholder="Ask in English or Hinglish (e.g. 'bina pyaaz lehsun kuch spicy under 350')..."
                className="min-w-0 flex-1 bg-transparent px-2 py-2 text-[13.5px] text-[color:var(--brown)] placeholder:text-[rgba(61,36,21,0.44)] focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={!user || isBusy || !input.trim()}
                className="flex shrink-0 items-center gap-1.5 rounded-full bg-[color:var(--red)] px-4 py-2 text-xs font-bold text-white shadow-[0_4px_12px_rgba(227,28,28,0.26)] transition hover:bg-[color:var(--red-deep)] disabled:opacity-45 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </form>

            <footer className="mt-2 text-center text-[10px] font-medium text-[rgba(61,36,21,0.52)]">
              Weather data by{" "}
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-[color:var(--brown)]"
              >
                Open-Meteo
              </a>{" "}
              · Twiggy Genie MCP v1
            </footer>
          </div>
        </main>

        {/* Explore Tab */}
        {activeTab === "explore" && user && (
          <ExplorePanel
            user={user}
            onCartChanged={refreshSidebar}
            onAskGenie={switchToChatWithPrompt}
            onOpenProfile={() => setShowProfile(true)}
          />
        )}
        {activeTab === "explore" && !user && (
          <div className="flex flex-1 items-center justify-center bg-[color:var(--cream)] p-6 text-xs font-semibold text-[rgba(61,36,21,0.65)]">
            Sign in to explore live city restaurants and menus.
          </div>
        )}

        {/* Orders Tab (History + Live SSE + Order Help) */}
        {activeTab === "orders" && user && (
          <OrdersPanel
            user={user}
            orders={orders}
            onOrdersRefresh={refreshSidebar}
            onOrderUpdate={handleOrderUpdate}
            onCartChanged={refreshSidebar}
            onAskGenie={switchToChatWithPrompt}
            onExploreClick={() => handleTabChange("explore")}
            onOpenProfile={() => setShowProfile(true)}
          />
        )}
        {activeTab === "orders" && !user && (
          <div className="flex flex-1 items-center justify-center bg-[color:var(--cream)] p-6 text-xs font-semibold text-[rgba(61,36,21,0.65)]">
            Sign in to view your order history and order help.
          </div>
        )}
      </div>

      {/* Right Slide-Over Live Cart Drawer */}
      {cartDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Live Cart"
        >
          <div
            className="fixed inset-0 bg-[#2b170c]/35 backdrop-blur-[2px]"
            onClick={() => setCartDrawerOpen(false)}
          />
          <div className="relative z-10 flex h-full w-full max-w-[380px] flex-col bg-[#efe0c8] shadow-2xl">
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-[rgba(61,36,21,0.14)] bg-[color:var(--cream-soft)] px-4">
              <span className="text-xs font-extrabold uppercase tracking-[0.12em] text-[color:var(--brown)]">
                Cart &amp; Active Orders
              </span>
              <button
                type="button"
                onClick={() => setCartDrawerOpen(false)}
                aria-label="Close cart drawer"
                className="grid h-8 w-8 place-items-center rounded-full text-[color:var(--brown)] hover:bg-[color:var(--cream)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <CartSidebar
                cart={cart}
                activeOrders={orders}
                onClearCart={handleClearCart}
                onUpdateItemQty={handleUpdateCartItemQty}
                onAskPreview={() => {
                  setCartDrawerOpen(false);
                  switchToChatWithPrompt(
                    "Please preview my order and show the final itemized total.",
                  );
                }}
                onOrderUpdate={handleOrderUpdate}
                onViewAllOrders={() => {
                  setCartDrawerOpen(false);
                  handleTabChange("orders");
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Live MCP Glass Box Drawer */}
      <McpGlassBoxDrawer
        open={glassBoxOpen}
        events={traceEvents}
        isLive={isBusy}
        onClose={() => setGlassBoxOpen(false)}
        onClear={() => setTraceEvents([])}
      />

      {/* Auth / Profile Modal */}
      {!user && (
        <AuthProfileModal
          mode="auth"
          closable
          user={null}
          onClose={() => router.push("/")}
          onSuccess={(u) => {
            setUser(u);
            setNeedsOnboarding(true);
            setWeatherRefreshKey((k) => k + 1);
          }}
        />
      )}
      {user && showProfile && (
        <AuthProfileModal
          mode="profile"
          user={user}
          onClose={() => setShowProfile(false)}
          onSuccess={(u) => {
            setUser(u);
            setShowProfile(false);
            setWeatherRefreshKey((k) => k + 1);
            refreshSidebar();
          }}
        />
      )}
    </div>
  );
}
