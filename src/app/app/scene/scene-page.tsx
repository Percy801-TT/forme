"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppTabs } from "@/components/app-tabs";
import { SessionHome } from "@/components/session-home";
import { startGeneration } from "@/lib/generation-job";
import type { MeditationDuration } from "@/lib/prompts";
import { WORK_CATEGORIES } from "@/lib/work-scenes";
import styles from "@/app/input/flow.module.css";

export default function ScenePage() {
  const router = useRouter();
  const params = useSearchParams();
  const categoryId = params.get("category") ?? "";
  const sceneId = params.get("scene") ?? "";
  const category = WORK_CATEGORIES.find((item) => item.id === categoryId) ?? null;
  const scene = category?.scenes.find((item) => item.id === sceneId) ?? null;
  const [input, setInput] = useState("");
  const [duration, setDuration] = useState<MeditationDuration>(10);

  useEffect(() => {
    if (!category || !scene) router.replace("/app");
  }, [category, scene, router]);

  if (!category || !scene) return null;

  return (
    <div className={`${styles.shell} ${styles.shellHome}`}>
      <div className={`${styles.frame} ${styles.frameHome}`}>
        <SessionHome
          input={input}
          duration={duration}
          onInput={setInput}
          onDuration={setDuration}
          sceneContext={{ categoryId, sceneId }}
          onLeaveScene={() => router.push("/app")}
          onGenerate={(settings) => {
            if (input.trim().length <= 2) return;
            startGeneration({ ...settings, input, duration });
            router.push("/app/generating");
          }}
        />
        <AppTabs />
      </div>
    </div>
  );
}
