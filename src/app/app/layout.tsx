"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/app/app/app-shell";
import { useAuth } from "@/lib/auth-context";

/**
 * /app 及子路径只对已登录用户开放。
 * 未登录时进入登录页，并带上原本要访问的路径。
 */
export default function AppSectionLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading || user) return;
    const next = window.location.pathname + window.location.search;
    if (!next.startsWith("/app")) return;
    try {
      if (sessionStorage.getItem("forme-signed-out") === "1") {
        sessionStorage.removeItem("forme-signed-out");
        router.replace("/auth/login");
        return;
      }
    } catch {
      // sessionStorage can throw in private mode
    }
    router.replace(`/auth/login?next=${encodeURIComponent(next)}`);
  }, [loading, user, router]);

  if (!user) return <div className="app-section" />;

  return (
    <div className="app-section">
      <AppShell>{children}</AppShell>
    </div>
  );
}
