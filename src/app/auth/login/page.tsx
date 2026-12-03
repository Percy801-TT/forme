"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { resolvePostAuthPath } from "@/lib/post-auth-redirect";
import { supabase } from "@/lib/supabase";

/**
 * 邮箱 + 密码登录页。
 * 登录成功后按 profile 昵称分流：有昵称 → /input，否则 → /onboarding。
 */
export default function AuthLoginPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [routing, setRouting] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const keepExistingSession = useRef(false);

  // 打开页面时已经登录：留在表单，避免 Sign in 点进来又被送走。
  // 这次提交后新出现的会话仍按 profile 进入 /input 或 /onboarding。
  useEffect(() => {
    if (authLoading) return;
    if (user && !submitting && !keepExistingSession.current) {
      keepExistingSession.current = true;
      return;
    }
    if (keepExistingSession.current || !user || submitting || profileError) return;

    let cancelled = false;
    setRouting(true);

    void (async () => {
      const result = await resolvePostAuthPath(user.id);
      if (cancelled) return;
      if (!result.ok) {
        setProfileError(result.message);
        setRouting(false);
        return;
      }
      router.replace(result.path);
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, user, submitting, profileError, router]);

  /**
   * 提交登录：signInWithPassword → resolvePostAuthPath → /input 或 /onboarding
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

    const result = await resolvePostAuthPath(data.user.id);
    if (!result.ok) {
      setSubmitting(false);
      setError(result.message);
      return;
    }
    router.replace(result.path);
  }

  if (profileError) {
    return (
      <div className="app-screen auth-screen">
        <p className="auth-screen__error">{profileError}</p>
      </div>
    );
  }

  if (authLoading || routing) {
    return (
      <div className="app-screen auth-screen">
        <div className="auth-screen__loading">Loading…</div>
      </div>
    );
  }

  return (
    <div className="app-screen auth-screen">
      {/* 固定回到登录首页，不依赖浏览器历史 */}
      <button
        type="button"
        className="auth-screen__back"
        aria-label="Back to login home"
        onClick={() => router.push("/login")}
      >
        ←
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

          {(error || profileError) && (
            <p className="auth-screen__error">{error ?? profileError}</p>
          )}

          <button type="submit" className="auth-screen__submit" disabled={submitting}>
            {submitting ? "Logging in…" : "Log in"}
          </button>
        </form>

        <p className="auth-screen__switch">
          Don&apos;t have an account?{" "}
          <Link href="/auth/signup" className="auth-screen__switch-link">
            Sign up
          </Link>
        </p>
      </div>
    </div>
  );
}
