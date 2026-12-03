"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

/**
 * 邮箱 + 密码登录页。
 * 登录成功后进入主页；若从 /app 被拦下，则回到原来的路径。
 */
function pathAfterLogin(): string {
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next || next.includes("://") || next.startsWith("//")) return "/app";
  if (next === "/app" || next.startsWith("/app/") || next.startsWith("/app?")) return next;
  return "/app";
}

export default function AuthLoginPage() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * 提交登录：signInWithPassword 成功后进入主页或原先要访问的 /app 路径。
   */
  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Please enter your email address.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }

    setSubmitting(true);

    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: trimmedEmail,
      password,
    });

    if (signInError || !data.user) {
      setSubmitting(false);
      setError(signInError?.message ?? "Login failed");
      return;
    }

    router.replace(pathAfterLogin());
  }

  return (
    <div className="app-screen auth-screen">
      {/* 固定回到登录首页，不依赖浏览器历史 */}
      <button
        type="button"
        className="auth-screen__back"
        aria-label="Back to login home"
        onClick={() => router.push("/auth")}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <path d="M11.5 3.5 6 9l5.5 5.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <div className="auth-screen__content">
        <h1 className="auth-screen__title">Log in your account</h1>
        <p className="auth-screen__subtitle">Enter your email and password to continue.</p>

        <form className="auth-screen__form" onSubmit={(e) => void handleSubmit(e)}>
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            className="auth-screen__input"
          />

          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Password"
            autoComplete="current-password"
            className="auth-screen__input"
          />

          {/* 忘记密码占位（暂无功能） */}
          <p className="auth-screen__forgot">
            <span className="auth-screen__forgot-link">Forgot password?</span>
          </p>

          {error ? <p className="auth-screen__error">{error}</p> : null}

          <button type="submit" className="auth-screen__submit" disabled={submitting}>
            {submitting ? "Logging in…" : "Log in"}
          </button>
        </form>

        <p className="auth-screen__switch">
          Don&apos;t have an account?{" "}
          <Link href="/auth/register" className="auth-screen__switch-link">
            Sign up
          </Link>
        </p>
      </div>
    </div>
  );
}
