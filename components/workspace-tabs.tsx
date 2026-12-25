"use client";

import { Compass, MessageCircle, ReceiptText } from "lucide-react";

export type WorkspaceTab = "chat" | "explore" | "orders";

export function WorkspaceTabs({
  activeTab,
  onTabChange,
  activeOrderCount = 0,
}: {
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  activeOrderCount?: number;
}) {
  const tabs: Array<{
    id: WorkspaceTab;
    label: string;
    icon: typeof MessageCircle;
    badge?: number;
  }> = [
    { id: "chat", label: "Genie chat", icon: MessageCircle },
    { id: "explore", label: "Explore", icon: Compass },
    {
      id: "orders",
      label: "Orders",
      icon: ReceiptText,
      badge: activeOrderCount > 0 ? activeOrderCount : undefined,
    },
  ];

  return (
    <div className="shrink-0 border-b border-[rgba(61,36,21,0.16)] bg-[color:var(--cream-soft)] px-4">
      <nav
        role="tablist"
        aria-label="Workspace views"
        className="mx-auto flex h-12 max-w-4xl items-stretch justify-center gap-6 sm:justify-start sm:gap-10"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onTabChange(tab.id)}
              className={`relative flex items-center gap-2 px-1 text-sm transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? "font-bold text-[color:var(--red)]"
                  : "font-semibold text-[rgba(61,36,21,0.68)] hover:text-[color:var(--brown)]"
              }`}
            >
              <Icon
                className={`h-4 w-4 ${
                  isActive ? "text-[color:var(--red)]" : "text-[rgba(61,36,21,0.58)]"
                }`}
                aria-hidden="true"
              />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className="ml-0.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[color:var(--red)] px-1 text-[10px] font-extrabold text-[color:var(--cream)] shadow-xs">
                  {tab.badge}
                </span>
              )}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[3px] rounded-full bg-[color:var(--red)]"
                />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
