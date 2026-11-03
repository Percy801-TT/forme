"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import type { SubscriptionResponse } from "@/lib/subscription-types";

/** 可选计划：试用 / 月付 / 年付 */
type PlanChoice = "trial" | "monthly" | "yearly";

/** Checkout 价格别名（与 /api/stripe/checkout 约定一致） */
type CheckoutPriceAlias = "price_monthly" | "price_yearly";

/** 试用 UI 状态：进行中 / 已过期 / 从未试用（none） */
type TrialUiState = "active" | "expired" | "never";

/**
 * 根据订阅 API 结果推导试用展示状态。
 */
function resolveTrialUi(sub: SubscriptionResponse | null): TrialUiState {
  if (!sub || sub.status === "none") return "never";
  if (sub.status === "trialing") {
    return sub.trialDaysLeft > 0 ? "active" : "expired";
  }
  // 已付费/取消等：试用卡片视为已结束
  return "expired";
}

/**
 * 订阅选择页：从 Profile「Upgrade to Pro」进入。
 * Trial 仅跳转输入页；Monthly / Yearly 走 Stripe Checkout。
 */
export default function SubscriptionPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [sub, setSub] = useState<SubscriptionResponse | null>(null);
  const [loadingSub, setLoadingSub] = useState(true);
  const [selected, setSelected] = useState<PlanChoice>("trial");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 未登录 → 登录页
  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/login");
    }
  }, [authLoading, user, router]);

  // 拉取订阅状态，并设置默认选中项
  useEffect(() => {
    if (!user) return;

    let cancelled = false;

    async function load(): Promise<void> {
      setLoadingSub(true);
      try {
        const res = await fetch("/api/subscription");
        if (!res.ok) throw new Error("Failed to load subscription");
        const data = (await res.json()) as SubscriptionResponse;
        if (cancelled) return;

        setSub(data);
        const trialUi = resolveTrialUi(data);
        // 试用中/从未试用默认选 Trial；已过期默认选 Monthly
        setSelected(trialUi === "expired" ? "monthly" : "trial");
      } catch (err) {
        console.error("[subscription page]", err);
        if (!cancelled) setError("Could not load plan info.");
      } finally {
        if (!cancelled) setLoadingSub(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const trialUi = resolveTrialUi(sub);
  const trialSelectable = trialUi === "never" || trialUi === "active";
  const trialDaysLeft = sub?.trialDaysLeft ?? 0;

  /** 副标题文案 */
  const subtitle =
    trialUi === "expired"
      ? "Unlock unlimited personalized meditations."
      : trialUi === "active"
        ? "Your free trial is active. Subscribe to keep access after it ends."
        : "Start with a free trial, then subscribe to keep going.";

  /** CTA 副文案 */
  const ctaHint =
    trialUi === "expired"
      ? "Cancel anytime. No commitment."
      : trialUi === "active"
        ? `Your trial ends in ${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"}. Subscribe now to avoid interruption.`
        : "No credit card required. Subscribe anytime during or after trial.";

  /** 主按钮是否禁用：试用中且未选付费计划 */
  const ctaDisabled =
    submitting ||
    (trialUi === "active" && selected === "trial") ||
    (trialUi === "expired" && selected === "trial");

  /** 主按钮文案 */
  const ctaLabel =
    selected === "trial"
      ? trialUi === "active"
        ? "Choose a paid plan"
        : "Start Free Trial"
      : selected === "monthly"
        ? "Subscribe Monthly"
        : "Subscribe Yearly";

  /**
   * 点击 CTA：Trial → /input；付费 → Stripe Checkout。
   */
  async function handleCta(): Promise<void> {
    setError(null);

    if (selected === "trial") {
      if (!trialSelectable) return;
      router.push("/input");
      return;
    }

    setSubmitting(true);
    try {
      const priceId: CheckoutPriceAlias =
        selected === "monthly" ? "price_monthly" : "price_yearly";

      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priceId }),
      });

      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error ?? "Checkout failed");
      }

      // 跳转 Stripe Checkout
      window.location.href = data.url;
    } catch (err) {
      console.error("[subscription] checkout:", err);
      setError(err instanceof Error ? err.message : "Something went wrong");
      setSubmitting(false);
    }
  }

  if (authLoading || !user || loadingSub) {
    return (
      <div className="app-screen subscription-page">
        <div className="subscription-page__loading">Loading…</div>
      </div>
    );
  }

  return (
    <div className="app-screen subscription-page">
      {/* 固定回到 Profile，不依赖浏览器历史 */}
      <button
        type="button"
        className="subscription-page__back"
        aria-label="Back to profile"
        onClick={() => router.push("/profile")}
      >
        ←
      </button>

      <h1 className="subscription-page__title">Choose your plan</h1>
      <p className="subscription-page__subtitle">{subtitle}</p>

      <div className="subscription-page__plans">
        {/* 7 天免费试用卡片 */}
        <button
          type="button"
          className={[
            "plan-card",
            "plan-card--trial",
            selected === "trial" && trialSelectable ? "plan-card--selected-trial" : "",
            trialUi === "expired" ? "plan-card--expired" : "",
            trialUi !== "expired" ? "plan-card--trial-active" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          disabled={trialUi === "expired"}
          onClick={() => trialSelectable && setSelected("trial")}
        >
          <div className="plan-card__main">
            <div className="plan-card__row">
              <span className="plan-card__name">7-Day Free Trial</span>
              <span className="plan-card__price">$0</span>
            </div>
            {trialUi === "active" && (
              <span className="plan-card__tag plan-card__tag--green">
                {trialDaysLeft} day{trialDaysLeft === 1 ? "" : "s"} left
              </span>
            )}
            {trialUi === "expired" && (
              <span className="plan-card__tag plan-card__tag--muted">Expired</span>
            )}
            {trialUi === "never" && (
              <span className="plan-card__tag plan-card__tag--green">Get started free</span>
            )}
          </div>
          <span
            className={`plan-card__check ${selected === "trial" && trialSelectable ? "plan-card__check--trial-on" : ""}`}
            aria-hidden="true"
          >
            {selected === "trial" && trialSelectable ? "✓" : ""}
          </span>
        </button>

        {/* Monthly */}
        <button
          type="button"
          className={`plan-card ${selected === "monthly" ? "plan-card--selected" : ""}`}
          onClick={() => setSelected("monthly")}
        >
          <div className="plan-card__main">
            <div className="plan-card__row">
              <span className="plan-card__name">Monthly</span>
              <span className="plan-card__price">$14.99/month</span>
            </div>
            <span className="plan-card__tag plan-card__tag--popular">Most Popular</span>
          </div>
          <span
            className={`plan-card__check ${selected === "monthly" ? "plan-card__check--on" : ""}`}
            aria-hidden="true"
          >
            {selected === "monthly" ? "✓" : ""}
          </span>
        </button>

        {/* Yearly */}
        <button
          type="button"
          className={`plan-card ${selected === "yearly" ? "plan-card--selected" : ""}`}
          onClick={() => setSelected("yearly")}
        >
          <div className="plan-card__main">
            <div className="plan-card__row">
              <span className="plan-card__name">Yearly</span>
              <span className="plan-card__price">$89.99/year</span>
            </div>
            <span className="plan-card__tag plan-card__tag--green">Save $89.89 (50%)</span>
            <p className="plan-card__hint">Only $7.50/month — save half compared to monthly.</p>
          </div>
          <span
            className={`plan-card__check ${selected === "yearly" ? "plan-card__check--on" : ""}`}
            aria-hidden="true"
          >
            {selected === "yearly" ? "✓" : ""}
          </span>
        </button>
      </div>

      {/* 底部 CTA */}
      <div className="subscription-page__cta">
        <button
          type="button"
          className={`subscription-page__btn ${
            selected === "trial" && trialUi !== "active"
              ? "subscription-page__btn--green"
              : "subscription-page__btn--dark"
          } ${ctaDisabled ? "subscription-page__btn--disabled" : ""}`}
          disabled={ctaDisabled}
          onClick={() => void handleCta()}
        >
          {submitting ? "Redirecting…" : ctaLabel}
        </button>
        <p className="subscription-page__cta-hint">{ctaHint}</p>
        {error && <p className="subscription-page__error">{error}</p>}
        <p className="subscription-page__secure">🔒 Secured by Stripe</p>
      </div>
    </div>
  );
}
