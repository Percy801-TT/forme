import { NextResponse } from "next/server";
import { createSupabaseRouteClient } from "@/lib/supabase-server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type {
  AppPlan,
  AppSubscriptionStatus,
  SubscriptionResponse,
} from "@/lib/subscription-types";

/**
 * 计算试用剩余整天数（向上取整天，最低 0）。
 */
function calcTrialDaysLeft(trialEndIso: string | null): number {
  if (!trialEndIso) return 0;
  const end = new Date(trialEndIso).getTime();
  if (!Number.isFinite(end)) return 0;
  const msLeft = end - Date.now();
  if (msLeft <= 0) return 0;
  return Math.ceil(msLeft / (24 * 60 * 60 * 1000));
}

/**
 * 查询当前登录用户的订阅状态（供 Profile / 订阅页使用）。
 * 鉴权用用户 session；读 subscriptions 用 Service Role，避免 RLS 导致读不到。
 */
export async function GET(): Promise<NextResponse> {
  try {
    const supabase = await createSupabaseRouteClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // 用 Admin 读取，确保 Profile Plan 卡片一定能拿到状态
    const admin = getSupabaseAdmin();
    const { data: sub, error } = await admin
      .from("subscriptions")
      .select("status, plan, trial_end, current_period_end, canceled_at")
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      console.error("[subscription] 查询失败:", error.message);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // 无记录 → none
    if (!sub) {
      const empty: SubscriptionResponse = {
        status: "none",
        plan: null,
        trialEnd: null,
        trialDaysLeft: 0,
        currentPeriodEnd: null,
        canceledAt: null,
      };
      return NextResponse.json(empty);
    }

    const trialEnd = typeof sub.trial_end === "string" ? sub.trial_end : null;
    const status = (sub.status as AppSubscriptionStatus) || "none";

    // 试用中：用 trialDaysLeft 区分进行中 / 已过期（仍返回 status=trialing）
    const trialDaysLeft = status === "trialing" ? calcTrialDaysLeft(trialEnd) : 0;

    const response: SubscriptionResponse = {
      status,
      plan: (sub.plan as AppPlan) ?? null,
      trialEnd,
      trialDaysLeft,
      currentPeriodEnd:
        typeof sub.current_period_end === "string" ? sub.current_period_end : null,
      canceledAt: typeof sub.canceled_at === "string" ? sub.canceled_at : null,
    };

    return NextResponse.json(response);
  } catch (err) {
    console.error("[subscription] 异常:", err);
    const message = err instanceof Error ? err.message : "Failed to load subscription";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
