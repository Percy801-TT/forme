import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createSupabaseRouteClient } from "@/lib/supabase-server";
import { createPortalSession } from "@/lib/stripe-server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

/**
 * 创建 Stripe Customer Portal Session。
 * 用于已订阅用户管理计划 / 换卡 / 取消 / 发票。
 * 成功返回：{ url }
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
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

    // 优先从 subscriptions 取 customer id，其次 profiles
    const { data: sub } = await admin
      .from("subscriptions")
      .select("stripe_customer_id")
      .eq("user_id", user.id)
      .maybeSingle();

    let customerId =
      typeof sub?.stripe_customer_id === "string" ? sub.stripe_customer_id.trim() : "";

    if (!customerId) {
      const { data: profile } = await admin
        .from("profiles")
        .select("stripe_customer_id")
        .eq("id", user.id)
        .maybeSingle();
      customerId =
        typeof profile?.stripe_customer_id === "string" ? profile.stripe_customer_id.trim() : "";
    }

    if (!customerId) {
      return NextResponse.json(
        { error: "No Stripe customer found. Please subscribe first." },
        { status: 400 },
      );
    }

    const origin = new URL(request.url).origin;
    const url = await createPortalSession(customerId, `${origin}/profile`);

    return NextResponse.json({ url });
  } catch (err) {
    console.error("[stripe/portal] 失败:", err);
    const message = err instanceof Error ? err.message : "Portal failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
