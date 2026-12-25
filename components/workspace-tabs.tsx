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
    <div className="shrink-0 border-b border-neutral-200 bg-white px-4">
      <nav
        role="tablist"
        aria-label="Workspace views"
        className="mx-auto flex h-11 max-w-4xl items-stretch justify-center gap-6 sm:justify-start sm:gap-10"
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
                  ? "font-semibold text-orange-600"
                  : "font-medium text-neutral-600 hover:text-neutral-900"
              }`}
            >
              <Icon
                className={`h-4 w-4 ${isActive ? "text-orange-600" : "text-neutral-500"}`}
                aria-hidden="true"
              />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-orange-600 px-1 text-[10px] font-bold text-white">
                  {tab.badge}
                </span>
              )}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[3px] rounded-full bg-orange-600"
                />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
