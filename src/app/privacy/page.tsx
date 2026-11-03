import type { Metadata } from "next";
import Link from "next/link";
import { landingSerif } from "@/components/landing/font";
import styles from "@/components/landing/site.module.css";

export const metadata: Metadata = {
  title: "Privacy Policy — For Me",
  description: "What For Me keeps when you create an account and listen to a meditation.",
};

export default function PrivacyPage() {
  return (
    <div className={`${landingSerif.variable} ${styles.page}`}>
      <header className={styles.header}>
        <Link href="/" className={styles.logo}>
          FOR ME
        </Link>
        <Link href="/login" className={styles.btn}>
          Get started
        </Link>
      </header>
      <div className={styles.legal}>
        <div className={styles.wrap}>
          <Link href="/" className={styles.back}>
            Back home
          </Link>
          <h1>Privacy Policy</h1>
          <article>
            <p>
              For Me is a guided meditation product. This page describes what the service holds so
              it can sign you in, write a session, and manage a subscription.
            </p>
            <h2>Account</h2>
            <p>
              When you register, we store the email and password credentials needed to sign you in.
              Your profile can include a name, the work you do, and an age range.
            </p>
            <h2>What you type</h2>
            <p>
              The words you enter are sent to write a meditation script and to speak it. They are
              used to make that session. We do not sell them.
            </p>
            <h2>Subscription</h2>
            <p>
              If you choose a paid plan, payment is handled by Stripe. We keep the status of your
              trial or subscription so the app knows whether you can listen.
            </p>
            <h2>Contact</h2>
            <p>
              Questions about this policy can go to{" "}
              <a href="mailto:hello@forme.app">hello@forme.app</a>.
            </p>
          </article>
        </div>
      </div>
    </div>
  );
}
