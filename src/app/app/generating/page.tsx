"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { GeneratingStep } from "@/components/session-screen";
import {
  getGenerationJob,
  getServerGenerationJob,
  retryGeneration,
  subscribeGeneration,
} from "@/lib/generation-job";
import styles from "@/app/input/flow.module.css";

export default function GeneratingPage() {
  const router = useRouter();
  const job = useSyncExternalStore(subscribeGeneration, getGenerationJob, getServerGenerationJob);

  useEffect(() => {
    if (job.status === "idle") {
      router.replace("/app");
      return;
    }
    if (job.status === "done") {
      const id = job.playback?.librarySession?.id;
      router.replace(id ? `/app/player?session=${encodeURIComponent(id)}` : "/app/player");
    }
  }, [job, router]);

  if (job.status === "idle" || job.status === "done") return null;

  return (
    <div className={styles.shell}>
      <div className={styles.frame}>
        <GeneratingStep
          failed={job.status === "failed"}
          failureMessage={job.failureMessage}
          progress={job.progress}
          onRetry={() => retryGeneration()}
        />
      </div>
    </div>
  );
}
