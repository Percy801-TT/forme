"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppTabs } from "@/components/app-tabs";
import { SessionHome, type RecentSession } from "@/components/session-home";
import { WelcomeToast } from "@/components/welcome-toast";
import { useAuth } from "@/lib/auth-context";
import { startGeneration } from "@/lib/generation-job";
import type { MeditationDuration } from "@/lib/prompts";
import { readSessionList, writeSessionList, type CachedSessionList } from "@/lib/session-list-cache";
import styles from "@/app/input/flow.module.css";

function recentDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes > 0 ? `${minutes} min` : "";
}

export default function AppHomePage() {
  const router = useRouter();
  const { user } = useAuth();
  const [input, setInput] = useState("");
  const [duration, setDuration] = useState<MeditationDuration>(10);
  const [recent, setRecent] = useState<RecentSession[]>(() =>
    (readSessionList("history")?.items ?? []).slice(0, 3).map((item) => ({
      id: item.id,
      title: item.title,
      duration: recentDuration(item.durationSec),
    })),
  );
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void fetch("/api/sessions?segment=history")
      .then(async (response) => {
        if (!response.ok) return;
        const body = (await response.json()) as CachedSessionList;
        const items = body.items ?? [];
        writeSessionList("history", {
          paid: body.paid ?? true,
          items,
          nextCursor: body.nextCursor ?? null,
        });
        if (!cancelled) {
          setRecent(
            items.slice(0, 3).map((item) => ({
              id: item.id,
              title: item.title,
              duration: recentDuration(item.durationSec),
            })),
          );
        }
      })
      .catch((error) => {
        console.error("[home] recent sessions failed:", error);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  return (
    <div className={`${styles.shell} ${styles.shellHome}`}>
      <div className={`${styles.frame} ${styles.frameHome}`}>
        <SessionHome
          input={input}
          duration={duration}
          recent={recent}
          onInput={setInput}
          onDuration={setDuration}
          onGenerate={(settings) => {
            if (input.trim().length <= 2) return;
            startGeneration({ ...settings, input, duration });
            router.push("/app/generating");
          }}
          onOpenScene={(categoryId, sceneId) => {
            router.push(
              `/app/scene?category=${encodeURIComponent(categoryId)}&scene=${encodeURIComponent(sceneId)}`,
            );
          }}
          onOpenRecent={(sessionId) => router.push(`/app/player?session=${encodeURIComponent(sessionId)}`)}
        />
        <AppTabs />
      </div>
      <WelcomeToast />
    </div>
  );
}
