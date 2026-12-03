"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

/**
 * 邮箱 + 密码注册页。
 * 注册成功后进入主页 /app。
 */
export default function AuthSignupPage() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * 提交注册：
   * 1. 校验密码
   * 2. signUp
   * 3. complete-signup（仅确认邮箱，不写 profile）
   * 4. 确保 session 后跳转 /app
   */
  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Please enter your email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);

    const { data, error: signUpError } = await supabase.auth.signUp({
      email: trimmedEmail,
      password,
    });

    if (signUpError) {
      setSubmitting(false);
      setError(signUpError.message);
      return;
    }

    const userId = data.user?.id;
    if (!userId) {
      setSubmitting(false);
      setError("Sign up failed. Please try again.");
      return;
    }

    // 仅跳过邮箱验证，不创建 profile / 试用
    try {
      const completeRes = await fetch("/api/auth/complete-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          email: trimmedEmail,
          password,
        }),
      });
      const completeBody = (await completeRes.json()) as { error?: string };
      if (!completeRes.ok) {
        throw new Error(completeBody.error ?? "Could not complete signup");
      }
    } catch (completeErr) {
      setSubmitting(false);
      setError(completeErr instanceof Error ? completeErr.message : "Could not complete signup");
      return;
    }

    // 确保浏览器端有 session
    if (!data.session) {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (signInError) {
        setSubmitting(false);
        setError(signInError.message);
        return;
      }
    }

    // 注册成功进入主页
    router.replace("/app");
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
        <h1 className="auth-screen__title">Create your account</h1>
        <p className="auth-screen__subtitle">Sign up with email and password to get started.</p>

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
            autoComplete="new-password"
            className="auth-screen__input"
          />

          <input
            type="password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder="Confirm password"
            autoComplete="new-password"
            className="auth-screen__input"
          />

          {error ? <p className="auth-screen__error">{error}</p> : null}

          <button type="submit" className="auth-screen__submit" disabled={submitting}>
            {submitting ? "Creating…" : "Sign up"}
          </button>
        </form>

        <p className="auth-screen__switch">
          Already have an account?{" "}
          <Link href="/auth/login" className="auth-screen__switch-link">
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
}
