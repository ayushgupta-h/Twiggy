import { TwiggyFoodoraLanding } from "@/components/landing/TwiggyFoodoraLanding";
import { SITE_URL } from "@/src/data/twiggy-landing-data";
import { resolveInitialUser } from "@/src/lib/server-user";

export const dynamic = "force-dynamic";

const orgJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Twiggy Genie",
  alternateName: "Twiggy",
  url: SITE_URL,
  logo: `${SITE_URL}/images/landing/biryani.jpg`,
  slogan: "Crave It, Genie Delivers",
  description:
    "MCP-native Indian food commerce with 120 kitchens, 3,000 dishes, 6 cities, diet and allergen firewalls, Hinglish + voice ordering, and live order tracking.",
};

export default async function HomePage() {
  const initialUser = await resolveInitialUser();

  return (
    <>
      <TwiggyFoodoraLanding initialUser={initialUser} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />
    </>
  );
}
