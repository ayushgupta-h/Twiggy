import { GenieWorkspace } from "@/components/genie-workspace";
import { resolveInitialUser } from "@/src/lib/server-user";

export const dynamic = "force-dynamic";

export default async function TwiggyAppPage({
  searchParams,
}: {
  searchParams: Promise<{ prompt?: string }>;
}) {
  const [initialUser, params] = await Promise.all([
    resolveInitialUser(),
    searchParams,
  ]);
  const initialPrompt =
    typeof params.prompt === "string" && params.prompt.trim().length > 0
      ? params.prompt.trim()
      : undefined;

  return <GenieWorkspace initialUser={initialUser} initialPrompt={initialPrompt} />;
}
