import { TwiggyLanding } from "@/components/landing/twiggy-landing";
import { resolveInitialUser } from "@/src/lib/server-user";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialUser = await resolveInitialUser();
  return <TwiggyLanding initialUser={initialUser} />;
}
