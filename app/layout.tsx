import type { Metadata } from "next";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import { SITE_URL } from "@/src/data/twiggy-landing-data";
import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  axes: ["SOFT", "opsz"],
  variable: "--font-fraunces",
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Twiggy Genie — Crave It, Genie Delivers · Guardrailed AI Food Commerce",
  description:
    "Scroll-driven 3D Indian food commerce powered by a stateless MCP server at /mcp — 120 kitchens, 3,000 dishes, 6 cities, diet & allergen firewalls, Hinglish + voice ordering, and live order tracking.",
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Twiggy Genie",
    title: "Twiggy Genie — Crave It, Genie Delivers",
    description:
      "Ask in English, Hinglish, or voice. 120 Indian kitchens and 3,000 dishes guarded by code-level diet, allergen, and budget firewalls.",
    images: [
      {
        url: "/images/landing/biryani.jpg",
        width: 1024,
        height: 1024,
        alt: "Twiggy Genie — Hyderabadi Dum Biryani and guardrailed AI food commerce",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Twiggy Genie — Crave It, Genie Delivers",
    description:
      "120 Indian kitchens and 3,000 dishes guarded by stateless MCP v2 firewalls.",
    images: ["/images/landing/biryani.jpg"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${fraunces.variable} ${plusJakartaSans.variable}`}>
      <body className="antialiased min-h-screen font-sans">{children}</body>
    </html>
  );
}
