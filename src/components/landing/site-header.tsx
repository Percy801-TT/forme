"use client";

import { useEffect, useState, type MouseEvent } from "react";
import Link from "next/link";
import styles from "./site.module.css";

const LINKS = [
  { href: "#how", id: "how", label: "How it works" },
  { href: "#pricing", id: "pricing", label: "Pricing" },
  { href: "#faq", id: "faq", label: "FAQ" },
];

/**
 * Marketing header. In-page links scroll smoothly; Sign in and Get started go to /login.
 */
export function SiteHeader() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const root = document.documentElement;
    const previous = root.style.scrollBehavior;
    root.style.scrollBehavior = "smooth";
    return () => {
      root.style.scrollBehavior = previous;
    };
  }, []);

  function scrollToSection(event: MouseEvent<HTMLAnchorElement>, id: string) {
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    setOpen(false);
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <>
    <header className={styles.header}>
      <Link href="/" className={styles.logo}>
        FOR ME
      </Link>

      <nav className={styles.nav} aria-label="Primary">
        {LINKS.map((link) => (
          <a key={link.id} href={link.href} onClick={(event) => scrollToSection(event, link.id)}>
            {link.label}
          </a>
        ))}
      </nav>

      <div className={styles.headerActions}>
        <Link href="/login" className={styles.signIn}>
          Sign in
        </Link>
        <Link href="/login" className={styles.btn}>
          Get started
        </Link>
        <button
          type="button"
          className={styles.menuButton}
          aria-expanded={open}
          aria-controls="site-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((value) => !value)}
        >
          <MenuIcon />
        </button>
      </div>
    </header>

      {open && (
        <nav id="site-menu" className={styles.menuPanel} aria-label="Mobile">
          {LINKS.map((link) => (
            <a key={link.id} href={link.href} onClick={(event) => scrollToSection(event, link.id)}>
              {link.label}
            </a>
          ))}
          <Link href="/login">Sign in</Link>
        </nav>
      )}
    </>
  );
}

function MenuIcon() {
  return (
    <svg width="20" height="14" viewBox="0 0 20 14" fill="none" aria-hidden="true">
      <path d="M0 1h20M0 7h20M0 13h20" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
