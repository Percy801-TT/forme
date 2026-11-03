import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getStripe, handleWebhook } from "@/lib/stripe-server";

/**
 * Stripe Webhook 入口。
 * 必须用原始 body 校验 stripe-signature，不能先 JSON.parse。
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error("[stripe/webhook] 缺少 STRIPE_WEBHOOK_SECRET");
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  // Stripe 签名头
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing stripe-signature" }, { status: 400 });
  }

  // 原始请求体（用于验签）
  const rawBody = await request.text();

  try {
    const stripe = getStripe();
    const event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);

    await handleWebhook(event);

    // 返回 200 确认已接收
    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("[stripe/webhook] 处理失败:", err);
    const message = err instanceof Error ? err.message : "Webhook error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
