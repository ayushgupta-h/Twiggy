import { GenieWorkspace } from "@/components/genie-workspace";
import type { WorkspaceTab } from "@/components/workspace-tabs";
import { resolveInitialUser } from "@/src/lib/server-user";

export const dynamic = "force-dynamic";

const VALID_TABS = new Set<WorkspaceTab>(["chat", "explore", "orders"]);

export default async function TwiggyAppPage({
  searchParams,
}: {
  searchParams: Promise<{ prompt?: string; tab?: string; onboarding?: string }>;
}) {
  const [initialUser, params] = await Promise.all([
    resolveInitialUser(),
    searchParams,
  ]);
  const initialPrompt =
    typeof params.prompt === "string" && params.prompt.trim().length > 0
      ? params.prompt.trim()
      : undefined;
  const rawTab = typeof params.tab === "string" ? params.tab.trim().toLowerCase() : "";
  const initialTab: WorkspaceTab = VALID_TABS.has(rawTab as WorkspaceTab)
    ? (rawTab as WorkspaceTab)
    : "chat";
  const initialNeedsOnboarding =
    params.onboarding === "1" || params.onboarding === "true";

  return (
    <GenieWorkspace
      initialUser={initialUser}
      initialPrompt={initialPrompt}
      initialTab={initialTab}
      initialNeedsOnboarding={initialNeedsOnboarding}
    />
  );
}
