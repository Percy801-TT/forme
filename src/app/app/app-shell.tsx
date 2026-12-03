"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppTabs } from "@/components/app-tabs";
import styles from "./app-shell.module.css";

function routeHadTabs(path: string): boolean {
  return (
    path === "/app" ||
    path.startsWith("/app/library") ||
    path.startsWith("/app/me") ||
    path.startsWith("/app/scene")
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "";
  const railClass = routeHadTabs(path) ? styles.rail : `${styles.rail} ${styles.railQuiet}`;

  return (
    <div className={styles.frame}>
      <div className={railClass}>
        <AppTabs />
      </div>
      <div className={styles.main}>{children}</div>
      <div className={styles.dock} />
    </div>
  );
}
