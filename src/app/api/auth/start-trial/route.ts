import { NextResponse } from "next/server";
import { createSupabaseRouteClient } from "@/lib/supabase-server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

/**
 * Onboarding 完成后开通 7 天试用订阅。
 * 仅写入 subscriptions（profiles 由 onboarding 页面写入）。
 */
export async function POST(): Promise<NextResponse> {
  try {
    const supabase = await createSupabaseRouteClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const admin = getSupabaseAdmin();

    // 已有订阅则不重复创建
    const { data: existingSub } = await admin
      .from("subscriptions")
      .select("id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (existingSub) {
      return NextResponse.json({ ok: true, alreadyExists: true });
    }

    const now = new Date();
    const trialEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const { error: insertError } = await admin.from("subscriptions").insert({
      user_id: user.id,
      status: "trialing",
      plan: "trialing",
      trial_start: now.toISOString(),
      trial_end: trialEnd.toISOString(),
    });

    if (insertError) {
      console.error("[start-trial] 插入失败:", insertError.message);
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[start-trial] 异常:", err);
    const message = err instanceof Error ? err.message : "Failed to start trial";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
