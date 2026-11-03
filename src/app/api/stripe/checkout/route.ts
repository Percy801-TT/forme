import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createSupabaseRouteClient } from "@/lib/supabase-server";
import {
  createCheckoutSession,
  resolveStripePriceId,
  type CheckoutPriceAlias,
} from "@/lib/stripe-server";

/**
 * 创建 Stripe Checkout Session。
 * 请求体：{ priceId: 'price_monthly' | 'price_yearly' }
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

    const body = (await request.json()) as { priceId?: string };
    const alias = body.priceId;

    if (alias !== "price_monthly" && alias !== "price_yearly") {
      return NextResponse.json(
        { error: "priceId must be price_monthly or price_yearly" },
        { status: 400 },
      );
    }

    // 别名 → 真实 Stripe Price ID
    const stripePriceId = resolveStripePriceId(alias as CheckoutPriceAlias);
    const origin = new URL(request.url).origin;

    // 支付成功回输入页；取消回到订阅选择页
    const url = await createCheckoutSession(
      user.id,
      stripePriceId,
      `${origin}/input`,
      `${origin}/subscription`,
    );

    return NextResponse.json({ url });
  } catch (err) {
    console.error("[stripe/checkout] 失败:", err);
    const message = err instanceof Error ? err.message : "Checkout failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
