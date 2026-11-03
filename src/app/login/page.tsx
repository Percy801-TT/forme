"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";

/** Apple 图标：灰色描边，用于「Continue with Apple」按钮 */
function AppleIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path d="M16.365 1.43c0 1.14-.418 2.202-1.176 3.046-.82.91-2.17 1.61-3.308 1.51-.146-1.1.424-2.228 1.162-3.02.82-.88 2.23-1.52 3.322-1.536zM20.5 17.2c-.62 1.42-1.37 2.74-2.46 2.76-1.08.02-1.43-.72-2.67-.72-1.24 0-1.63.7-2.66.74-1.07.04-1.88-1.28-2.51-2.69-1.28-2.85-2.25-8.05-.94-10.36.64-1.14 1.78-1.86 3.02-1.88 1.06-.02 2.06.71 2.67.71.61 0 1.84-.88 3.1-.75.53.02 2.02.21 2.97 1.61-.08.05-1.77 1.03-1.75 3.08.03 2.44 2.14 3.25 2.17 3.26-.02.06-.34 1.16-.94 2.24z" />
    </svg>
  );
}

/** Google「G」图标：灰色，用于「Continue with Google」按钮 */
function GoogleIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        fill="currentColor"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="currentColor"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="currentColor"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="currentColor"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

/**
 * 登录首页：未登录用户的默认入口。
 * 提供 Log in / Create account，以及暂未开放的 Apple / Google 入口。
 */
export default function LoginPage() {
  const router = useRouter();
  const { user, loading } = useAuth();

  // 已登录用户无需再看登录首页，进入输入页（官网占用 /）
  useEffect(() => {
    if (!loading && user) {
      router.replace("/input");
    }
  }, [loading, user, router]);

  if (loading || user) {
    return (
      <div className="app-screen login-landing">
        <div className="login-landing__loading">Loading…</div>
      </div>
    );
  }

  return (
    <div className="app-screen login-landing">
      {/* 顶部品牌与标语 */}
      <header className="login-landing__header">
        <p className="login-landing__brand">For Me</p>
        <p className="login-landing__tagline">Made for this moment.</p>
      </header>

      {/* 主文案区 */}
      <div className="login-landing__copy">
        <h1 className="login-landing__headline">
          Meditation
          <br />
          that knows you.
        </h1>
        <p className="login-landing__subhead">
          Personalized AI meditations shaped to how you feel, what you do, and who you are.
        </p>
      </div>

      {/* 操作按钮：登录 / 注册 / 第三方（即将推出） */}
      <div className="login-landing__actions">
        <Link href="/auth/login" className="login-landing__btn login-landing__btn--primary">
          Log in
        </Link>
        <Link href="/auth/signup" className="login-landing__btn login-landing__btn--outline">
          Create a free account
        </Link>

        <p className="login-landing__or">or</p>

        <button type="button" className="login-landing__btn login-landing__btn--social" disabled>
          <span className="login-landing__social-left">
            <AppleIcon />
            <span>Continue with Apple</span>
          </span>
          <span className="login-landing__soon">Coming soon</span>
        </button>

        <button type="button" className="login-landing__btn login-landing__btn--social" disabled>
          <span className="login-landing__social-left">
            <GoogleIcon />
            <span>Continue with Google</span>
          </span>
          <span className="login-landing__soon">Coming soon</span>
        </button>
      </div>

      {/* 底部法律声明 */}
      <p className="login-landing__legal">
        By signing up, you agree to our Terms of Service and Privacy Policy.
      </p>
    </div>
  );
}
