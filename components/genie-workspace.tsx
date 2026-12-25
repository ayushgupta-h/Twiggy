"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { LogOut, Send, ShieldCheck, Sparkles, User } from "lucide-react";
import { signOutFirebase } from "@/src/lib/firebase/client";
import { AuthProfileModal, type ClientUser } from "./auth-profile-modal";
import { CartSidebar, type CartSidebarData } from "./cart-sidebar";
import { DemoPresetsBar } from "./demo-presets-bar";
import { ExplorePanel } from "./explore-panel";
import { LiveOrderCard, type TrackedOrderData } from "./live-order-card";
import { OrdersPanel } from "./orders-panel";
import { hasInjectionNeutralized, ToolTracePill } from "./tool-trace-pill";
import {
  speakTextWithFallback,
  stopActiveSpeech,
  VoiceControls,
} from "./voice-controls";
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

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const lastSpokenMsgIdRef = useRef<string | null>(null);

  const { messages, sendMessage, status, error, setMessages } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });

  const isBusy = status === "streaming" || status === "submitted";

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
    }
  }, [user, refreshSidebar]);

  useEffect(() => {
    if (status === "ready" && user && messages.length > 0) {
      refreshSidebar();

      if (voiceEnabled) {
        const last = messages[messages.length - 1];
        if (last && last.role === "assistant" && last.id !== lastSpokenMsgIdRef.current) {
          lastSpokenMsgIdRef.current = last.id;
          const text = last.parts
            .filter((p): p is { type: "text"; text: string } => p.type === "text")
            .map((p) => p.text)
            .join(" ");
          if (text.trim()) {
            speakTextWithFallback(text, audioRef);
          }
        }
      }
    }
  }, [status, messages, user, voiceEnabled, refreshSidebar]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  const handleSend = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isBusy || !user) return;
    stopActiveSpeech(audioRef);
    setInput("");
    void sendMessage({ text: trimmed });
  };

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
    <div className="flex h-screen flex-col bg-white text-neutral-900">
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-neutral-200 bg-white px-4">
        <Link href="/" className="flex items-center gap-2.5 hover:opacity-85 transition">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-600 text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold leading-none tracking-tight">Twiggy Genie</h1>
            <p className="mt-0.5 text-[11px] text-neutral-500">
              MCP-native food commerce · Guardrailed
            </p>
          </div>
        </Link>

        {user && (
          <div className="flex items-center gap-2">
            <div
              title={
                shieldNeutralizedCount > 0
                  ? `${shieldNeutralizedCount} prompt-injection payload(s) neutralized by OWASP sanitizer`
                  : "OWASP prompt-injection sanitizer is active on all catalog responses"
              }
              className={`hidden sm:flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                shieldNeutralizedCount > 0
                  ? "border-purple-300 bg-purple-100 text-purple-900"
                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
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
              className="flex items-center gap-1.5 rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-100"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span>{user.city}</span>
              <span className="text-neutral-300">|</span>
              <span className="uppercase">{user.diet}</span>
              {user.allergens.length > 0 && (
                <>
                  <span className="text-neutral-300">|</span>
                  <span className="text-red-600">No {user.allergens.join(", ")}</span>
                </>
              )}
              <User className="h-3.5 w-3.5 ml-0.5 text-neutral-500" />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title="Log out"
              className="rounded-lg border border-neutral-200 p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800"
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
        <main className={`${activeTab === "chat" ? "flex" : "hidden"} min-h-0 flex-col`}>
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {messages.length === 0 && (
              <div className="mx-auto mt-10 max-w-xl text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-100 text-orange-600">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="text-lg font-bold text-neutral-900">
                  What are you craving today{user ? `, ${user.name.split(" ")[0]}` : ""}?
                </h2>
                <p className="mt-1 text-xs text-neutral-500">
                  Every search, cart mutation, and order flows through our stateless{" "}
                  <code className="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[11px]">
                    /mcp
                  </code>{" "}
                  server with hard-coded diet, allergen, and confirmation guardrails.
                </p>
                <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                  {STARTER_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleSend(p)}
                      className="rounded-xl border border-neutral-200 bg-neutral-50/70 px-3 py-2.5 text-xs text-neutral-700 hover:border-orange-300 hover:bg-orange-50/50 transition"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "bg-orange-600 text-white"
                      : "bg-neutral-100 text-neutral-900"
                  }`}
                >
                  {msg.parts.map((part, idx) => {
                    if (part.type === "text") {
                      return (
                        <div key={`${msg.id}-t-${idx}`} className="whitespace-pre-wrap">
                          {part.text}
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
              </div>
            ))}

            {isBusy && (
              <div className="flex justify-start">
                <div className="rounded-2xl bg-neutral-100 px-4 py-2 text-xs text-neutral-500 animate-pulse">
                  Genie is thinking &amp; calling /mcp tools...
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error.message}
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>

          {/* One-Click Eval & Demo Presets Bar */}
          {user && (
            <DemoPresetsBar
              city={user.city}
              disabled={isBusy}
              onSelectPrompt={(prompt) => handleSend(prompt)}
            />
          )}

          {/* Weather & IST Suggestions Bar */}
          {user && (
            <WeatherBar
              city={user.city}
              refreshKey={weatherRefreshKey}
              onPickSuggestion={(prompt) => handleSend(prompt)}
            />
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend(input);
            }}
            className="flex items-center gap-2 border-t border-neutral-200 bg-white px-4 py-3"
          >
            <VoiceControls
              voiceEnabled={voiceEnabled}
              onToggleVoice={() => {
                if (voiceEnabled) stopActiveSpeech(audioRef);
                setVoiceEnabled((v) => !v);
              }}
              onBargeIn={() => stopActiveSpeech(audioRef)}
              onTranscript={(text) => handleSend(text)}
            />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={!user || isBusy}
              placeholder="Ask in English or Hinglish (e.g. 'bina pyaaz lehsun kuch spicy under 350')..."
              className="flex-1 rounded-xl border border-neutral-300 px-3.5 py-2 text-sm focus:border-orange-500 focus:outline-none disabled:bg-neutral-50"
            />
            <button
              type="submit"
              disabled={!user || isBusy || !input.trim()}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-orange-600 px-4 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-40 transition"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </form>

          {/* Footer Attribution */}
          <footer className="border-t border-neutral-100 bg-white px-4 py-1 text-center text-[10px] text-neutral-400">
            Weather data by{" "}
            <a
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-neutral-600"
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
          <div className="flex flex-1 items-center justify-center p-6 text-xs text-neutral-500">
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
          <div className="flex flex-1 items-center justify-center p-6 text-xs text-neutral-500">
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
