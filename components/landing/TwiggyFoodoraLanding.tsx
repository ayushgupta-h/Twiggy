"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthProfileModal, type ClientUser } from "@/components/auth-profile-modal";
import { signOutFirebase } from "@/src/lib/firebase/client";
import SmoothScroll, { lenisRef } from "./SmoothScroll";
import Preloader from "./Preloader";
import MenuOverlay from "./MenuOverlay";
import Hero from "./Hero";
import Cities from "./Cities";
import Community from "./Community";
import Delivering from "./Delivering";
import Footer from "./Footer";

export function TwiggyFoodoraLanding({
  initialUser,
}: {
  initialUser: ClientUser | null;
}) {
  const router = useRouter();
  const [user, setUser] = useState<ClientUser | null>(initialUser);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  useEffect(() => {
    if (authModalOpen) {
      lenisRef.current?.stop();
    } else {
      lenisRef.current?.start();
    }
    return () => {
      lenisRef.current?.start();
    };
  }, [authModalOpen]);

  const handleOpenAuth = (prompt?: string) => {
    setPendingPrompt(prompt ?? null);
    if (user) {
      const dest = prompt ? `/app?prompt=${encodeURIComponent(prompt)}` : "/app";
      router.push(dest);
      return;
    }
    setAuthModalOpen(true);
  };

  const handleAuthSuccess = (nextUser: ClientUser) => {
    setUser(nextUser);
    setAuthModalOpen(false);
    const dest = pendingPrompt
      ? `/app?prompt=${encodeURIComponent(pendingPrompt)}`
      : "/app";
    router.push(dest);
    router.refresh();
  };

  const handleLogout = async () => {
    await signOutFirebase().catch(() => {});
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    router.refresh();
  };

  return (
    <SmoothScroll>
      <div className="twiggy-landing min-h-screen overflow-x-hidden">
        <Preloader />
        <MenuOverlay user={user} onOpenAuth={handleOpenAuth} />
        <main>
          <Hero user={user} onOpenAuth={handleOpenAuth} onLogout={handleLogout} />
          <Cities onSelectCity={handleOpenAuth} />
          <Community onLaunchPrompt={handleOpenAuth} />
          <Delivering onLaunchApp={() => handleOpenAuth()} />
          <Footer onLaunchPrompt={handleOpenAuth} />
        </main>
        {authModalOpen && (
          <AuthProfileModal
            mode="auth"
            user={user}
            closable
            onClose={() => setAuthModalOpen(false)}
            onSuccess={handleAuthSuccess}
          />
        )}
      </div>
    </SmoothScroll>
  );
}
