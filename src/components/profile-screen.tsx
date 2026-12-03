"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { AppTabs } from "@/components/app-tabs";
import { AppToast } from "@/components/app-toast";
import { ProfileEditDrawer } from "@/components/profile-edit-drawer";
import { useAuth } from "@/lib/auth-context";
import { AGE_OPTIONS, type AgeRange, type ProfileEditField } from "@/lib/profile-fields";
import { supabase } from "@/lib/supabase";
import type { SubscriptionResponse } from "@/lib/subscription-types";

function getProfileString(profile: Record<string, unknown> | null, key: string): string {
  const value = profile?.[key];
  return typeof value === "string" ? value : "";
}

function getInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : "·";
}

function getLoginMethod(user: User): string {
  const providers = user.identities?.map((identity) => identity.provider) ?? [];
  if (providers.includes("google")) return "Google";
  if (providers.includes("apple")) return "Apple";
  if (user.app_metadata?.provider === "google") return "Google";
  if (user.app_metadata?.provider === "apple") return "Apple";
  // 邮箱+密码登录统一展示为 Password
  return "Password";
}

/**
 * 将 ISO 日期格式化为 MM/DD（本地时区）。
 */
function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "—";
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${month}/${day}`;
}

/** Plan 卡片根据订阅状态拼出的展示模型 */
interface PlanCardView {
  /** 徽章主文案 */
  badge: string;
  /** 徽章颜色：绿 / 灰 / 红 / 默认深色 */
  badgeTone: "green" | "muted" | "red" | "default";
  /** 描述文字 */
  description: string;
  /** 按钮文案；null 表示不显示按钮 */
  buttonLabel: string | null;
  /** 按钮动作类型 */
  buttonAction: "subscription" | "portal" | null;
}

/**
 * 按 GET /api/subscription 结果生成 Plan 卡片展示内容。
 */
function buildPlanCardView(sub: SubscriptionResponse): PlanCardView {
  // trialing 且仍有剩余天数：可进入订阅页提前升级
  if (sub.status === "trialing" && sub.trialDaysLeft > 0) {
    const days = sub.trialDaysLeft;
    return {
      badge: `Free Trial — ${days} day${days === 1 ? "" : "s"} left`,
      badgeTone: "green",
      description: "Personalized meditations during your free trial.",
      buttonLabel: "Upgrade to Pro",
      buttonAction: "subscription",
    };
  }

  // trialing 已过期
  if (sub.status === "trialing" && sub.trialDaysLeft === 0) {
    return {
      badge: "Free Trial — Expired",
      badgeTone: "muted",
      description: "Your trial has ended. Subscribe to keep going.",
      buttonLabel: "Upgrade to Pro",
      buttonAction: "subscription",
    };
  }

  // 已付费月付
  if (sub.status === "active" && sub.plan === "monthly") {
    return {
      badge: "Pro Monthly — $14.99/mo",
      badgeTone: "default",
      description: "Unlimited personalized meditations.",
      buttonLabel: "Manage",
      buttonAction: "portal",
    };
  }

  // 已付费年付
  if (sub.status === "active" && sub.plan === "yearly") {
    return {
      badge: "Pro Yearly — $89.99/yr",
      badgeTone: "default",
      description: "Unlimited personalized meditations.",
      buttonLabel: "Manage",
      buttonAction: "portal",
    };
  }

  // active 但 plan 未识别
  if (sub.status === "active") {
    return {
      badge: "Pro — Active",
      badgeTone: "default",
      description: "Unlimited personalized meditations.",
      buttonLabel: "Manage",
      buttonAction: "portal",
    };
  }

  // 已取消：仍可用到周期结束
  if (sub.status === "canceled") {
    return {
      badge: `Cancelled — ends ${formatShortDate(sub.currentPeriodEnd)}`,
      badgeTone: "red",
      description: "Access continues until the end of your billing period.",
      buttonLabel: "Reactivate",
      buttonAction: "portal",
    };
  }

  // 扣款失败
  if (sub.status === "past_due") {
    return {
      badge: "Payment Failed",
      badgeTone: "red",
      description: "Please update your payment method to keep access.",
      buttonLabel: "Update",
      buttonAction: "portal",
    };
  }

  // none：无订阅记录
  return {
    badge: "No active plan",
    badgeTone: "default",
    description: "Subscribe to unlock unlimited personalized meditations.",
    buttonLabel: "Upgrade to Pro",
    buttonAction: "subscription",
  };
}

/**
 * Profile Plan 卡片：调用订阅状态后按状态渲染徽章 / 描述 / 按钮。
 */
function PlanCard({
  sub,
  loading,
  onToast,
}: {
  sub: SubscriptionResponse | null;
  loading: boolean;
  onToast: (message: string) => void;
}) {
  const router = useRouter();
  const [portalLoading, setPortalLoading] = useState(false);

  /**
   * Manage / Reactivate / Update：打开 Stripe Customer Portal。
   */
  async function openPortal(): Promise<void> {
    setPortalLoading(true);
    try {
      const res = await fetch("/api/stripe/portal", { method: "POST" });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error ?? "Could not open billing portal");
      }
      // 跳转 Stripe Portal
      window.location.href = data.url;
    } catch (err) {
      console.error("[profile] portal:", err);
      onToast(err instanceof Error ? err.message : "Something went wrong");
      setPortalLoading(false);
    }
  }

  if (loading || !sub) {
    return (
      <div className="profile-plan-card" aria-busy="true">
        <span className="profile-plan-card__badge">PLAN</span>
        <p className="profile-plan-card__desc">Loading…</p>
      </div>
    );
  }

  const view = buildPlanCardView(sub);

  function handleButtonClick(): void {
    if (view.buttonAction === "subscription") {
      router.push("/subscription");
      return;
    }
    if (view.buttonAction === "portal") {
      void openPortal();
    }
  }

  return (
    <div className="profile-plan-card">
      {/* 计划徽章（按状态变色） */}
      <span
        className={[
          "profile-plan-card__badge",
          view.badgeTone === "green" ? "profile-plan-card__badge--green" : "",
          view.badgeTone === "red" ? "profile-plan-card__badge--red" : "",
          view.badgeTone === "muted" ? "profile-plan-card__badge--muted" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {view.badge}
      </span>

      {/* 描述文字 */}
      <p className="profile-plan-card__desc">{view.description}</p>

      {/* 操作按钮：Upgrade / Manage / Reactivate / Update */}
      {view.buttonLabel && view.buttonAction && (
        <button
          type="button"
          className="profile-plan-card__upgrade"
          disabled={portalLoading}
          onClick={handleButtonClick}
        >
          {portalLoading && view.buttonAction === "portal" ? "Opening…" : view.buttonLabel}
        </button>
      )}
    </div>
  );
}

/**
 * Profile 页：个人资料 + 订阅 Plan 卡片入口。
 */
export default function ProfilePage() {
  const router = useRouter();
  const { user, profile, loading, signOut, refreshProfile } = useAuth();

  const [editField, setEditField] = useState<ProfileEditField | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionResponse | null>(null);
  const [subLoading, setSubLoading] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [upgradeBusy, setUpgradeBusy] = useState<"price_monthly" | "price_yearly" | null>(null);

  const displayName = getProfileString(profile, "name");
  const displayWork = getProfileString(profile, "career");
  const displayAge = getProfileString(profile, "age_range") || "—";
  const displayEmail = user?.email ?? getProfileString(profile, "email");
  const displayId = getProfileString(profile, "display_id").trim();

  const ageRange = useMemo(() => {
    return AGE_OPTIONS.includes(displayAge as AgeRange)
      ? (displayAge as AgeRange)
      : AGE_OPTIONS[0];
  }, [displayAge]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace(`/auth/login?next=${encodeURIComponent("/app/me")}`);
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  /**
   * 拉取订阅状态（GET /api/subscription）。
   */
  const loadSubscription = useCallback(async (): Promise<void> => {
    setSubLoading(true);
    try {
      const res = await fetch("/api/subscription", { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`Failed to load subscription (${res.status})`);
      }
      const data = (await res.json()) as SubscriptionResponse;
      setSubscription(data);
    } catch (err) {
      console.error("[profile] subscription:", err);
      // 失败时回退为 none，保证卡片仍可见
      setSubscription({
        status: "none",
        plan: null,
        trialEnd: null,
        trialDaysLeft: 0,
        currentPeriodEnd: null,
        canceledAt: null,
      });
    } finally {
      setSubLoading(false);
    }
  }, []);

  // 登录后加载；回到前台时刷新（从 Stripe Portal 返回）
  useEffect(() => {
    if (!user) return;
    void loadSubscription();

    function onVisible(): void {
      if (document.visibilityState === "visible") {
        void loadSubscription();
      }
    }

    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [user, loadSubscription]);

  async function handleSaveField(field: ProfileEditField, value: string): Promise<void> {
    if (!user) return;

    const column = field === "work" ? "career" : field === "age" ? "age_range" : "name";
    const { error } = await supabase
      .from("profiles")
      .update({ [column]: value })
      .eq("id", user.id);

    if (error) {
      throw new Error(error.message);
    }

    await refreshProfile();
  }

  async function handleSignOut(): Promise<void> {
    try {
      sessionStorage.setItem("forme-signed-out", "1");
    } catch {
      // sessionStorage can throw in private mode
    }
    await signOut();
    router.replace("/auth/login");
  }

  async function upgrade(priceId: "price_monthly" | "price_yearly"): Promise<void> {
    const plan = priceId === "price_monthly" ? "monthly" : "yearly";
    if (subscription?.status === "active" && subscription.plan === plan) return;
    if (subscription?.status === "active") {
      setUpgradeBusy(priceId);
      try {
        const res = await fetch("/api/stripe/portal", { method: "POST" });
        const data = (await res.json()) as { url?: string; error?: string };
        if (!res.ok || !data.url) throw new Error(data.error ?? "Could not open billing");
        window.location.href = data.url;
      } catch (err) {
        setToastMessage(err instanceof Error ? err.message : "Something went wrong");
        setUpgradeBusy(null);
      }
      return;
    }

    setUpgradeBusy(priceId);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priceId }),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error ?? "Checkout failed");
      window.location.href = data.url;
    } catch (err) {
      setToastMessage(err instanceof Error ? err.message : "Something went wrong");
      setUpgradeBusy(null);
    }
  }

  async function deleteAccount(): Promise<void> {
    setDeleting(true);
    try {
      const res = await fetch("/api/auth/delete-account", { method: "POST" });
      if (!res.ok) throw new Error("Couldn't delete this account.");
      try {
        sessionStorage.setItem("forme-signed-out", "1");
      } catch {
        // sessionStorage can throw in private mode
      }
      await signOut();
      router.replace("/auth/login");
    } catch (err) {
      setToastMessage(err instanceof Error ? err.message : "Couldn't delete this account.");
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  const trialDays = subscription?.status === "trialing" ? subscription.trialDaysLeft : null;
  const trialActive = trialDays != null && trialDays > 0;
  const trialWidth = trialDays == null ? 0 : Math.max(0, Math.min(100, Math.round((trialDays / 7) * 100)));

  if (!user) return null;

  return (
    <div className="profile-page">
      <AppToast message={toastMessage} />

      <header className="profile-page__header">
        {/* 固定回到输入页，不依赖浏览器历史 */}
        <button
          type="button"
          className="profile-page__back"
          aria-label="Back"
          onClick={() => router.push("/app")}
        >
          ←
        </button>
        <h1 className="profile-page__title">You</h1>
      </header>

      <div className="profile-page__identity">
        <div className="profile-page__avatar" aria-hidden="true">
          {getInitial(displayName)}
        </div>
        <div>
          <p className="profile-page__email">{displayEmail || "—"}</p>
          {trialDays != null ? (
            <p className="profile-page__trial">
              Free trial · {trialDays} day{trialDays === 1 ? "" : "s"} left
            </p>
          ) : null}
        </div>
      </div>

      <section className="profile-section">
        <h2 className="profile-section__heading">ABOUT YOU</h2>
        {displayId && <p className="profile-display-id">ID: {displayId}</p>}
        <ProfileRow label="Name" value={displayName || "—"} onEdit={() => setEditField("name")} />
        <ProfileRow label="Work" value={displayWork || "—"} onEdit={() => setEditField("work")} />
        <ProfileRow label="Age" value={displayAge} onEdit={() => setEditField("age")} />
      </section>

      <section className="profile-section">
        <h2 className="profile-section__heading">ACCOUNT</h2>
        <ProfileRow
          label="Email"
          value={displayEmail || "—"}
          onEdit={() => setToastMessage("Email change coming soon")}
        />
        <div className="profile-row profile-row--readonly">
          <span className="profile-row__label">Login method</span>
          <span className="profile-row__value">{getLoginMethod(user)}</span>
        </div>
        <button type="button" className="profile-delete" onClick={() => setConfirmDelete(true)}>
          Delete account
        </button>
      </section>

      <section className="profile-section" aria-busy={subLoading}>
        <h2 className="profile-section__heading">PLAN</h2>
        <article className={`profile-offer ${trialActive ? "profile-offer--active" : ""}`}>
          <div className="profile-offer__head">
            <div className="profile-offer__copy">
              <p className="profile-offer__name">Free trial</p>
              <p className="profile-offer__meta">7 days · no card needed</p>
            </div>
            {trialActive ? <span className="profile-offer__badge">ACTIVE</span> : null}
          </div>
          {trialDays != null ? (
            <>
              <div className="profile-offer__track" aria-hidden="true">
                <span style={{ width: `${trialWidth}%` }} />
              </div>
              <p className="profile-offer__left">{trialDays} of 7 days left</p>
            </>
          ) : null}
        </article>
        <article className="profile-offer">
          <div className="profile-offer__head">
            <div className="profile-offer__copy">
              <p className="profile-offer__name">Monthly</p>
              <p className="profile-offer__meta">$14.99 / month · cancel anytime</p>
            </div>
            <button
              type="button"
              className="profile-offer__upgrade"
              disabled={upgradeBusy != null || (subscription?.status === "active" && subscription.plan === "monthly")}
              onClick={() => void upgrade("price_monthly")}
            >
              {upgradeBusy === "price_monthly" ? "Opening…" : "Upgrade"}
            </button>
          </div>
        </article>
        <article className="profile-offer">
          <div className="profile-offer__head">
            <div className="profile-offer__copy">
              <p className="profile-offer__name">
                Annual <span className="profile-offer__off">50% off</span>
              </p>
              <p className="profile-offer__meta">$89.99 / year · $7.50 per month</p>
            </div>
            <button
              type="button"
              className="profile-offer__upgrade"
              disabled={upgradeBusy != null || (subscription?.status === "active" && subscription.plan === "yearly")}
              onClick={() => void upgrade("price_yearly")}
            >
              {upgradeBusy === "price_yearly" ? "Opening…" : "Upgrade"}
            </button>
          </div>
        </article>
      </section>

      <section className="profile-section">
        <h2 className="profile-section__heading">OTHER</h2>
        <a href="#" className="profile-link">
          Privacy Policy
        </a>
        <a href="#" className="profile-link">
          Terms of Service
        </a>
      </section>

      <button type="button" className="profile-page__signout" onClick={() => void handleSignOut()}>
        Sign out
      </button>

      {confirmDelete ? (
        <div className="profile-confirm" role="dialog" aria-label="Delete account">
          <p>Delete this account? This cannot be undone. Your sessions and sign-in will be removed.</p>
          <button type="button" disabled={deleting} onClick={() => void deleteAccount()}>
            {deleting ? "Deleting…" : "Delete"}
          </button>
          <button type="button" className="profile-confirm__cancel" disabled={deleting} onClick={() => setConfirmDelete(false)}>
            Cancel
          </button>
        </div>
      ) : null}

      <AppTabs />
      <ProfileEditDrawer
        open={editField !== null}
        field={editField}
        name={displayName}
        work={displayWork}
        ageRange={ageRange}
        onClose={() => setEditField(null)}
        onSave={handleSaveField}
      />
    </div>
  );
}

interface ProfileRowProps {
  label: string;
  value: string;
  onEdit?: () => void;
}

function ProfileRow({ label, value, onEdit }: ProfileRowProps) {
  return (
    <div className="profile-row">
      <div className="profile-row__main">
        <span className="profile-row__label">{label}</span>
        <span className="profile-row__value">{value}</span>
      </div>
      {onEdit && (
        <button type="button" className="profile-row__edit" onClick={onEdit}>
          Edit
        </button>
      )}
    </div>
  );
}
