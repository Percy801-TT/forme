"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "@/app/input/flow.module.css";

const TABS = [
  { href: "/input", label: "Meditation", icon: "meditation", match: (path: string) => path === "/input" },
  { href: "/library", label: "Library", icon: "library", match: (path: string) => path.startsWith("/library") },
  { href: "/you", label: "You", icon: "you", match: (path: string) => path === "/you" || path.startsWith("/profile") },
];

export function AppTabs() {
  const pathname = usePathname() ?? "";

  return (
    <nav className={styles.appTabs} aria-label="Main">
      {TABS.map((tab) => {
        const current = tab.match(pathname);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`${styles.appTab} ${current ? styles.appTabCurrent : ""}`}
            aria-current={current ? "page" : undefined}
          >
            <TabIcon name={tab.icon} />
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function TabIcon({ name }: { name: string }) {
  if (name === "library") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <path d="M6 4.5h9.5A2.5 2.5 0 0 1 18 7v12.5H8.2A2.2 2.2 0 0 0 6 21.7z" />
        <path d="M6 4.5A2.2 2.2 0 0 0 3.8 6.7V19" />
      </svg>
    );
  }
  if (name === "you") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <circle cx="12" cy="8" r="3.2" />
        <path d="M5.5 19.2c1.2-2.8 3.4-4.2 6.5-4.2s5.3 1.4 6.5 4.2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="12" cy="12" r="7.2" />
      <path d="M12 8.2v4.1l2.4 1.6" />
    </svg>
  );
}
