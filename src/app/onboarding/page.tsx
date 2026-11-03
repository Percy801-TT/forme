"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppToast } from "@/components/app-toast";
import { WELCOME_TOAST_KEY } from "@/components/welcome-toast";
import { useAuth } from "@/lib/auth-context";
import { generateDisplayId } from "@/lib/display-id";
import { resolvePostAuthPath } from "@/lib/post-auth-redirect";
import { AGE_OPTIONS, type AgeRange } from "@/lib/profile-fields";
import { supabase } from "@/lib/supabase";

/**
 * Onboarding 单页：一次填写昵称 / 职业 / 年龄。
 * Continue 后写入 profiles + 创建 7 天试用，再进入 /input。
 */
export default function OnboardingPage() {
  const router = useRouter();
  const { user, loading, refreshProfile } = useAuth();

  const [nickname, setNickname] = useState("");
  const [career, setCareer] = useState("");
  const [ageRange, setAgeRange] = useState<AgeRange | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // 未登录 → 登录页
  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  // 已有昵称的老用户：跳过本页，直接进输入页
  useEffect(() => {
    if (loading || !user) return;

    let cancelled = false;
    void (async () => {
      const result = await resolvePostAuthPath(user.id);
      if (cancelled) return;
      if (!result.ok) {
        setToastMessage(result.message);
        return;
      }
      if (result.path === "/input") {
        router.replace("/input");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loading, user, router]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  /** 三项都填完才可提交 */
  const canContinue =
    nickname.trim().length > 0 && career.trim().length > 0 && ageRange !== null;

  /**
   * Continue：写入 profiles → 开通试用 → /input
   */
  async function handleContinue(): Promise<void> {
    if (!canContinue || !ageRange) return;

    if (!user) {
      router.replace("/login");
      return;
    }

    setSubmitting(true);
    setToastMessage(null);

    const trimmedName = nickname.trim();
    const trimmedCareer = career.trim();

    const { data: existingProfile, error: existingError } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (existingError) {
      console.error("[onboarding] 查询 profile 失败:", existingError);
      setSubmitting(false);
      setToastMessage("Could not load your profile. Please try again.");
      return;
    }

    const profileRow: {
      id: string;
      name: string;
      career: string;
      age_range: AgeRange;
      email: string | null;
      display_id?: string;
    } = {
      id: user.id,
      name: trimmedName,
      career: trimmedCareer,
      age_range: ageRange,
      email: user.email ?? null,
    };

    const existingDisplayId = existingProfile?.display_id;
    if (typeof existingDisplayId !== "string" || !existingDisplayId.trim()) {
      profileRow.display_id = await generateDisplayId();
    }

    const { error: saveError } = await supabase.from("profiles").upsert(profileRow, {
      onConflict: "id",
    });

    if (saveError) {
      console.error("[onboarding] 保存 profile 失败:", saveError);
      setSubmitting(false);
      setToastMessage("Failed to save profile. Please try again.");
      return;
    }

    // 创建 subscriptions：status=trialing，trial_end=now+7天
    try {
      const trialRes = await fetch("/api/auth/start-trial", { method: "POST" });
      if (!trialRes.ok) {
        const trialBody = (await trialRes.json()) as { error?: string };
        console.error("[onboarding] start-trial 非 OK:", trialBody.error);
      }
    } catch (trialErr) {
      console.error("[onboarding] start-trial 异常:", trialErr);
    }

    await refreshProfile();
    sessionStorage.setItem(WELCOME_TOAST_KEY, trimmedName);
    setSubmitting(false);
    router.replace("/input");
  }

  if (loading || !user) {
    return (
      <div className="app-screen onboarding-screen">
        <div className="onboarding-screen__loading">Loading…</div>
      </div>
    );
  }

  return (
    <div className="app-screen onboarding-screen">
      <AppToast message={toastMessage} />

      {/* 返回登录首页：不依赖浏览器历史 */}
      <button
        type="button"
        className="onboarding-screen__back"
        aria-label="Back to login"
        onClick={() => router.push("/login")}
      >
        ←
      </button>

      <div className="onboarding-screen__content">
        <h1 className="onboarding-screen__title">Help us know you</h1>
        <p className="onboarding-screen__subtitle">
          So we can tailor every meditation to your life.
        </p>

        {/* 昵称 */}
        <label className="onboarding-field">
          <span className="onboarding-field__label">Nickname</span>
          <input
            type="text"
            value={nickname}
            onChange={(event) => setNickname(event.target.value)}
            placeholder="e.g. Sarah"
            autoComplete="given-name"
            className="onboarding-screen__input"
          />
        </label>

        {/* 职业：自由文本 */}
        <label className="onboarding-field">
          <span className="onboarding-field__label">What do you do?</span>
          <input
            type="text"
            value={career}
            onChange={(event) => setCareer(event.target.value)}
            placeholder="e.g. Product Manager"
            autoComplete="organization-title"
            className="onboarding-screen__input"
          />
        </label>

        {/* 年龄范围：四选一 */}
        <div className="onboarding-field">
          <span className="onboarding-field__label">Your age range</span>
          <div className="onboarding-screen__age-options" role="group" aria-label="Age range">
            {AGE_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={`onboarding-screen__age-btn ${
                  ageRange === option ? "onboarding-screen__age-btn--selected" : ""
                }`}
                onClick={() => setAgeRange(option)}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
      </div>

      <button
        type="button"
        className="onboarding-screen__continue"
        disabled={!canContinue || submitting}
        onClick={() => void handleContinue()}
      >
        {submitting ? "Saving…" : "Continue"}
      </button>
    </div>
  );
}
