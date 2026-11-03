"use client";

import { useEffect, useState } from "react";

export const WELCOME_TOAST_KEY = "forme-welcome-toast";

/**
 * 首页欢迎 toast，在 onboarding 完成后显示一次。
 */
export function WelcomeToast() {
  const [message, setMessage] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const name = sessionStorage.getItem(WELCOME_TOAST_KEY);
    if (!name) return;

    sessionStorage.removeItem(WELCOME_TOAST_KEY);
    setMessage(`Welcome, ${name} 🎉`);

    const showTimer = window.setTimeout(() => setVisible(true), 50);
    const hideTimer = window.setTimeout(() => {
      setVisible(false);
      window.setTimeout(() => setMessage(null), 400);
    }, 4000);

    return () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  if (!message) return null;

  return (
    <div
      className={`welcome-toast ${visible ? "welcome-toast--visible" : ""}`}
      role="status"
      aria-live="polite"
    >
      {message}
    </div>
  );
}
