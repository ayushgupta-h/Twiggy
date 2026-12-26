"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { Check, Copy, LogOut, Send, ShieldCheck, Sparkles, User, Volume2 } from "lucide-react";
import {
  consumeGoogleRedirectResult,
  isFirebaseBrowserConfigured,
  signOutFirebase,
} from "@/src/lib/firebase/client";
import { isVoiceStopCommand } from "@/src/domain/hinglish";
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
import { WorkspaceTabs, type WorkspaceTab } from "./workspace-tabs";

const STARTER_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes",
  "Bhai bina pyaaz lehsun kuch chatpata 350 ke andar dikhao",
  "Reorder my last meal",
  "What's in my cart?",
];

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
}: {
  initialUser: ClientUser | null;
  initialPrompt?: string;
  initialTab?: WorkspaceTab;
}) {
  const router = useRouter();
  const [user, setUser] = useState<ClientUser | null>(initialUser);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  const [showProfile, setShowProfile] = useState(false);
  const [cart, setCart] = useState<CartSidebarData | null>(null);
  const [orders, setOrders] = useState<TrackedOrderData[]>([]);
  const [input, setInput] = useState(initialPrompt ?? "");
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [weatherRefreshKey, setWeatherRefreshKey] = useState(0);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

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

  const { messages, sendMessage, status, error, setMessages } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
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

  const handleSendRef = useRef<(text: string) => void>(() => {});
  const endVoiceRef = useRef<() => void>(() => {});

  const handleVoiceTranscript = useCallback((text: string) => {
    if (isVoiceStopCommand(text)) {
      endVoiceRef.current();
      return;
    }
    handleSendRef.current(text);
  }, []);

  const voiceFlow = useVoiceFlow({
    onTranscript: handleVoiceTranscript,
    onBargeIn: handleVoiceBargeIn,
  });

  useEffect(() => {
    endVoiceRef.current = voiceFlow.endVoiceMode;
  }, [voiceFlow.endVoiceMode]);

  const continuousVoiceRef = useRef(false);
  useEffect(() => {
    continuousVoiceRef.current = voiceFlow.continuousMode;
  }, [voiceFlow.continuousMode]);

  // Keep VoiceFlowBar in "thinking" while the agent streams
  useEffect(() => {
    if (isBusy && (voiceFlow.continuousMode || voiceFlow.flowState === "transcribing")) {
      voiceFlow.setFlowState("thinking");
    }
  }, [isBusy, voiceFlow]);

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
      const [cartRes, ordersRes] = await Promise.all([
        fetch("/api/cart"),
        fetch("/api/orders"),
      ]);
      if (cartRes.ok) {
        const cJson = (await cartRes.json()) as { ok: boolean; data?: CartSidebarData };
        if (cJson.ok && cJson.data) setCart(cJson.data);
      }
      if (ordersRes.ok) {
        const oJson = (await ordersRes.json()) as { ok: boolean; data?: TrackedOrderData[] };
        if (oJson.ok && oJson.data) setOrders(oJson.data);
      }
    } catch {
      // ignore network blip
    }
  }, []);

  useEffect(() => {
    if (user) {
      refreshSidebar();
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
        }
      } catch {
        // ignore redirect completion error
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, refreshSidebar]);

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

      const last = messages[messages.length - 1];
      if (!last || last.role !== "assistant" || last.id === lastSpokenMsgIdRef.current) {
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

      const scheduleAutoListen = () => {
        if (!continuousVoiceRef.current) {
          voiceFlow.setFlowState("idle");
          return;
        }
        clearAutoListen();
        autoListenTimerRef.current = window.setTimeout(() => {
          if (continuousVoiceRef.current && !isBusyRef.current) {
            voiceFlow.startListening();
          }
        }, 350);
      };

      if (voiceEnabledRef.current) {
        const spokenSummary = buildVoiceReplySummary(text, toolSummaries);
        if (spokenSummary) {
          voiceFlow.setFlowState("speaking");
          speakWithIndianWebSpeech(spokenSummary, () => {
            scheduleAutoListen();
          });
          return;
        }
      }

      if (continuousVoiceRef.current) {
        scheduleAutoListen();
      } else if (voiceFlow.flowState === "thinking") {
        voiceFlow.setFlowState("idle");
      }
    }
  }, [status, messages, user, refreshSidebar, clearAutoListen, voiceFlow]);

  useEffect(() => {
    if (error && !continuousVoiceRef.current) {
      voiceFlow.setFlowState("idle");
    }
  }, [error, voiceFlow]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  const handleSend = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isBusyRef.current || !userRef.current) return;
      clearAutoListen();
      stopActiveSpeech(audioRef);
      setInput("");
      void sendMessage({ text: trimmed });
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
    if (tab === "orders" && user) {
      void refreshSidebar();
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
    setCart(null);
    setOrders([]);
    setMessages([]);
    router.push("/");
    router.refresh();
  };

  const handleClearCart = async () => {
    await fetch("/api/cart", { method: "DELETE" });
    refreshSidebar();
  };

  return (
    <div className="twiggy-app flex h-screen flex-col">
      {/* Header */}
      <header className="flex h-15 shrink-0 items-center justify-between border-b border-[rgba(61,36,21,0.16)] bg-[color:var(--cream)] px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 hover:opacity-85 transition">
          <span className="font-display text-[22px] leading-none text-[color:var(--red)] tracking-tight">
            TWIGGY
          </span>
          <span className="rounded-full bg-[color:var(--brown)] px-2.5 py-0.5 text-[10px] font-extrabold tracking-[0.14em] text-[color:var(--cream)]">
            GENIE
          </span>
        </Link>

        {user && (
          <div className="flex items-center gap-2">
            <div
              title={
                shieldNeutralizedCount > 0
                  ? `${shieldNeutralizedCount} prompt-injection payload(s) neutralized by OWASP sanitizer`
                  : "OWASP prompt-injection sanitizer is active on all catalog responses"
              }
              className={`hidden sm:flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                shieldNeutralizedCount > 0
                  ? "border-[color:var(--wine)] bg-[color:var(--wine)] text-[color:var(--cream)]"
                  : "border-[color:var(--teal)]/40 bg-[color:var(--teal)]/12 text-[#165e56]"
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {shieldNeutralizedCount > 0
                  ? `Security Shield · ${shieldNeutralizedCount} Blocked`
                  : "Security Shield"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowProfile(true)}
              className="flex items-center gap-1.5 rounded-full border border-[rgba(61,36,21,0.22)] bg-[color:var(--cream-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--brown)] shadow-xs hover:bg-[#fffaf1] cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[color:var(--teal)]" />
              <span>{user.city}</span>
              <span className="text-[rgba(61,36,21,0.28)]">|</span>
              <span className="uppercase">{user.diet}</span>
              {user.allergens.length > 0 && (
                <>
                  <span className="text-[rgba(61,36,21,0.28)]">|</span>
                  <span className="text-[color:var(--red)]">No {user.allergens.join(", ")}</span>
                </>
              )}
              <User className="h-3.5 w-3.5 ml-0.5 text-[rgba(61,36,21,0.6)]" />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title="Log out"
              className="grid h-9 w-9 place-items-center rounded-full border border-[rgba(61,36,21,0.22)] bg-[color:var(--cream-soft)] text-[color:var(--brown)] hover:bg-[#fffaf1] cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        )}
      </header>

      {/* Workspace Tabs: Genie chat | Explore | Orders */}
      <WorkspaceTabs
        activeTab={activeTab}
        onTabChange={handleTabChange}
        activeOrderCount={activeOrderCount}
      />

      {/* Main Split Layout */}
      <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-[1fr_360px]">
        {/* Chat Column (kept mounted so tab switches never drop history or streaming replies) */}
        <main className={`${activeTab === "chat" ? "flex" : "hidden"} min-h-0 flex-col bg-[color:var(--cream)]`}>
          <div className="flex-1 overflow-y-auto px-4 py-5 space-y-6 sm:px-6">
            {messages.length === 0 && (
              <div className="mx-auto mt-8 max-w-2xl text-center">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[color:var(--red)] shadow-[0_12px_28px_rgba(196,19,9,0.28)] ring-4 ring-[color:var(--cream-soft)]">
                  <Sparkle size={28} color="var(--cream)" />
                </div>
                <p className="text-[11px] font-extrabold tracking-[0.2em] text-[color:var(--orange)]">
                  MCP-NATIVE AI FOOD COMMERCE
                </p>
                <h2 className="font-display mt-2 text-[clamp(28px,4vw,42px)] leading-[1.05] text-[color:var(--brown)]">
                  What Are You{" "}
                  <span className="hl-pill text-[0.92em]">Craving</span>
                  {user ? `, ${user.name.split(" ")[0]}?` : "?"}
                </h2>
                <p className="mx-auto mt-3 max-w-lg text-xs font-medium leading-relaxed text-[rgba(61,36,21,0.75)]">
                  Every search, cart mutation, and order flows through our stateless{" "}
                  <code className="rounded-md bg-[color:var(--cream-soft)] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[color:var(--red-deep)] border border-[rgba(61,36,21,0.14)]">
                    /mcp
                  </code>{" "}
                  server with hard-coded diet, allergen, and confirmation guardrails.
                </p>
                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
                  {STARTER_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleSend(p)}
                      className="twiggy-card group flex items-start gap-2.5 rounded-[18px] px-4 py-3 text-xs font-semibold text-[color:var(--brown)] hover:-translate-y-0.5 hover:border-[color:var(--red)]/45 hover:bg-[#fffaf1] transition cursor-pointer"
                    >
                      <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[color:var(--red)]" />
                      <span>{p}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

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
              <div className="rounded-[16px] border border-[color:var(--red)]/30 bg-[color:var(--red)]/8 px-3.5 py-2.5 text-xs font-medium text-[color:var(--red-deep)]">
                {error.message}
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>

          {/* Suggested Dish Chips */}
          {user && (
            <WeatherBar
              city={user.city}
              refreshKey={weatherRefreshKey}
              onPickSuggestion={(prompt) => handleSend(prompt)}
            />
          )}

          {/* Live Hands-Free Voice Flow Bar */}
          <VoiceFlowBar
            state={voiceFlow.flowState}
            levels={voiceFlow.levels}
            interimTranscript={voiceFlow.interimTranscript}
            sttEngine={voiceFlow.sttEngine}
            continuousMode={voiceFlow.continuousMode}
            muted={!voiceEnabled}
            onInterrupt={() => {
              handleVoiceBargeIn();
              if (voiceFlow.continuousMode) {
                voiceFlow.startListening();
              } else {
                voiceFlow.setFlowState("idle");
              }
            }}
            onEndVoice={() => voiceFlow.endVoiceMode()}
          />

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend(input);
            }}
            className="flex items-center gap-2 border-t border-[rgba(61,36,21,0.16)] bg-[color:var(--cream-soft)] px-4 py-3"
          >
            <VoiceControls
              voiceEnabled={voiceEnabled}
              onToggleVoice={() => {
                if (voiceEnabled) {
                  stopActiveSpeech(audioRef);
                  if (voiceFlow.flowState === "speaking") {
                    if (voiceFlow.continuousMode) {
                      voiceFlow.startListening();
                    } else {
                      voiceFlow.setFlowState("idle");
                    }
                  }
                }
                setVoiceEnabled((v) => !v);
              }}
              continuousMode={voiceFlow.continuousMode}
              flowState={voiceFlow.flowState}
              onToggleContinuous={() => voiceFlow.toggleContinuousMode()}
            />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={!user || isBusy}
              placeholder="Ask in English or Hinglish (e.g. 'bina pyaaz lehsun kuch spicy under 350')..."
              className="flex-1 rounded-full border border-[rgba(61,36,21,0.25)] bg-[#fffaf1] px-4 py-2 text-sm text-[color:var(--brown)] placeholder:text-[rgba(61,36,21,0.45)] focus:border-[color:var(--red)] focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!user || isBusy || !input.trim()}
              className="btn-pill disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              SEND
            </button>
          </form>

          {/* Footer Attribution */}
          <footer className="border-t border-[rgba(61,36,21,0.1)] bg-[color:var(--cream)] px-4 py-1 text-center text-[10px] font-medium text-[rgba(61,36,21,0.58)]">
            Weather data by{" "}
            <a
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-[color:var(--brown)]"
            >
              Open-Meteo
            </a>{" "}
            (CC BY 4.0) · Twiggy Genie MCP v1
          </footer>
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

        {/* Live Cart & Orders Sidebar */}
        <CartSidebar
          cart={cart}
          activeOrders={orders}
          onClearCart={handleClearCart}
          onAskPreview={() =>
            switchToChatWithPrompt(
              "Please preview my order and show the final itemized total.",
            )
          }
          onOrderUpdate={handleOrderUpdate}
          onViewAllOrders={() => handleTabChange("orders")}
        />
      </div>

      {/* Auth / Profile Modal */}
      {!user && (
        <AuthProfileModal
          mode="auth"
          closable
          user={null}
          onClose={() => router.push("/")}
          onSuccess={(u) => {
            setUser(u);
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
