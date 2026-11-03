import type { Metadata } from "next";
import Link from "next/link";
import { landingSerif } from "@/components/landing/font";
import styles from "@/components/landing/site.module.css";

export const metadata: Metadata = {
  title: "Terms of Service — For Me",
  description: "The terms for using For Me, including the free trial and paid plans.",
};

export default function TermsPage() {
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
          <h1>Terms of Service</h1>
          <article>
            <p>
              For Me provides short, personalized guided meditations in the browser. By creating an
              account you agree to these terms.
            </p>
            <h2>The trial and paid plans</h2>
            <p>
              A new account includes a 7-day free trial. Monthly is $14.99. Yearly is $89.99, billed
              once. You can cancel a paid plan at any time. Access you have already paid for lasts
              until the end of that period.
            </p>
            <h2>Not medical care</h2>
            <p>
              For Me is a wellness practice. It is not therapy, diagnosis, or a substitute for a
              clinician. If you are in crisis, contact local emergency services.
            </p>
            <h2>Your account</h2>
            <p>
              You are responsible for the activity under your login. Do not misuse the service or
              attempt to break it.
            </p>
            <h2>Contact</h2>
            <p>
              Questions about these terms can go to{" "}
              <a href="mailto:hello@forme.app">hello@forme.app</a>.
            </p>
          </article>
        </div>
      </div>
    </div>
  );
}
