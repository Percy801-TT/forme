/**
 * 服务端 Stripe 初始化与订阅管理工具。
 * 仅在 API Route / Server 中使用，勿在客户端引入。
 */
import Stripe from "stripe";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

/** 应用内订阅状态 */
export type AppSubscriptionStatus =
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "none";

/** 应用内计划类型 */
export type AppPlan = "trialing" | "monthly" | "yearly" | null;

/** Checkout 请求里用的价格别名 */
export type CheckoutPriceAlias = "price_monthly" | "price_yearly";

/** 惰性初始化的 Stripe 单例 */
let stripeSingleton: Stripe | null = null;

/**
 * 获取 Stripe 服务端实例。
 * 依赖环境变量 STRIPE_SECRET_KEY。
 */
export function getStripe(): Stripe {
  if (stripeSingleton) return stripeSingleton;

  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    throw new Error("缺少环境变量 STRIPE_SECRET_KEY");
  }

  stripeSingleton = new Stripe(secretKey);
  return stripeSingleton;
}

/**
 * 将前端价格别名映射为 Stripe Price ID。
 */
export function resolveStripePriceId(alias: CheckoutPriceAlias): string {
  const monthly = process.env.STRIPE_PRICE_ID_monthly;
  const yearly = process.env.STRIPE_PRICE_ID_yearly;

  if (alias === "price_monthly") {
    if (!monthly) throw new Error("缺少环境变量 STRIPE_PRICE_ID_monthly");
    return monthly;
  }

  if (!yearly) throw new Error("缺少环境变量 STRIPE_PRICE_ID_yearly");
  return yearly;
}

/**
 * 根据 Stripe Price ID 推断应用内 plan（monthly / yearly）。
 */
export function resolvePlanFromPriceId(priceId: string | null | undefined): "monthly" | "yearly" {
  const monthly = process.env.STRIPE_PRICE_ID_monthly;
  if (priceId && monthly && priceId === monthly) return "monthly";
  return "yearly";
}

/**
 * 从 Stripe Subscription 读取当前计费周期（Stripe v22+ 在 item 上）。
 */
export function getSubscriptionPeriod(subscription: Stripe.Subscription): {
  start: Date | null;
  end: Date | null;
} {
  const item = subscription.items?.data?.[0];
  const startSec = item?.current_period_start;
  const endSec = item?.current_period_end;

  return {
    start: typeof startSec === "number" ? new Date(startSec * 1000) : null,
    end: typeof endSec === "number" ? new Date(endSec * 1000) : null,
  };
}

/**
 * 从 Stripe Subscription 读取当前 Price ID。
 */
export function getSubscriptionPriceId(subscription: Stripe.Subscription): string | null {
  const price = subscription.items?.data?.[0]?.price;
  if (!price) return null;
  return typeof price === "string" ? price : price.id;
}

/**
 * 获取或创建 Stripe Customer，并同步写入 profiles.stripe_customer_id。
 * @returns stripeCustomerId
 */
export async function getOrCreateCustomer(userId: string, email: string): Promise<string> {
  const admin = getSupabaseAdmin();
  const stripe = getStripe();

  // 先查 profiles 是否已有 customer id
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("stripe_customer_id")
    .eq("id", userId)
    .maybeSingle();

  if (profileError) {
    throw new Error(`查询 profile 失败: ${profileError.message}`);
  }

  const existingId =
    typeof profile?.stripe_customer_id === "string" ? profile.stripe_customer_id.trim() : "";
  if (existingId) {
    return existingId;
  }

  // 创建 Stripe Customer，metadata 绑定 userId 便于 webhook 回溯
  const customer = await stripe.customers.create({
    email,
    metadata: { user_id: userId },
  });

  const { error: updateError } = await admin
    .from("profiles")
    .update({ stripe_customer_id: customer.id })
    .eq("id", userId);

  if (updateError) {
    console.error("[stripe] 写入 profiles.stripe_customer_id 失败:", updateError.message);
  }

  // 同步写到 subscriptions（若已有行）
  await admin
    .from("subscriptions")
    .update({ stripe_customer_id: customer.id, updated_at: new Date().toISOString() })
    .eq("user_id", userId);

  return customer.id;
}

/**
 * 创建 Stripe Checkout Session（订阅模式）。
 * 首次订阅附带 7 天 trial（Stripe 侧）；应用内免费试用由 subscriptions 表管理。
 * @returns Checkout 跳转 URL
 */
export async function createCheckoutSession(
  userId: string,
  priceId: string,
  successUrl: string,
  cancelUrl: string,
): Promise<string> {
  const stripe = getStripe();
  const admin = getSupabaseAdmin();

  // 取用户邮箱用于创建/复用 Customer
  const { data: userData, error: userError } = await admin.auth.admin.getUserById(userId);
  if (userError || !userData.user?.email) {
    throw new Error(userError?.message ?? "无法获取用户邮箱");
  }

  const customerId = await getOrCreateCustomer(userId, userData.user.email);

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: userId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    // 仅首次创建 Stripe 订阅时生效的试用天数
    subscription_data: {
      trial_period_days: 7,
      metadata: { user_id: userId },
    },
    metadata: { user_id: userId },
  });

  if (!session.url) {
    throw new Error("Stripe Checkout Session 未返回 url");
  }

  return session.url;
}

/**
 * 创建 Stripe Billing Portal Session，供用户自助管理订阅。
 * @returns Portal 跳转 URL
 */
export async function createPortalSession(customerId: string, returnUrl: string): Promise<string> {
  const stripe = getStripe();

  const session = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: returnUrl,
  });

  return session.url;
}

/**
 * 将 Unix 秒时间戳转为 ISO 字符串；无效则返回 null。
 */
function toIsoFromUnix(seconds: number | null | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return null;
  return new Date(seconds * 1000).toISOString();
}

/**
 * 处理 Stripe Webhook 事件，同步更新 subscriptions 表。
 */
export async function handleWebhook(event: Stripe.Event): Promise<void> {
  const admin = getSupabaseAdmin();
  const stripe = getStripe();

  switch (event.type) {
    /** Checkout 完成：写入/覆盖为已付费 active */
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = session.client_reference_id;
      const subscriptionId =
        typeof session.subscription === "string"
          ? session.subscription
          : session.subscription?.id;

      if (!userId || !subscriptionId) {
        console.error("[stripe webhook] checkout.session.completed 缺少 userId 或 subscriptionId");
        return;
      }

      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      const priceId = getSubscriptionPriceId(subscription);
      const plan = resolvePlanFromPriceId(priceId);
      const period = getSubscriptionPeriod(subscription);
      const customerId =
        typeof subscription.customer === "string"
          ? subscription.customer
          : subscription.customer.id;

      const nowIso = new Date().toISOString();
      const row = {
        user_id: userId,
        stripe_subscription_id: subscription.id,
        stripe_customer_id: customerId,
        status: "active" as const,
        plan,
        current_period_start: period.start?.toISOString() ?? null,
        current_period_end: period.end?.toISOString() ?? null,
        updated_at: nowIso,
      };

      // 有则更新（覆盖 trialing），无则插入
      const { data: existing } = await admin
        .from("subscriptions")
        .select("id")
        .eq("user_id", userId)
        .maybeSingle();

      if (existing?.id) {
        const { error } = await admin.from("subscriptions").update(row).eq("user_id", userId);
        if (error) throw new Error(`更新 subscription 失败: ${error.message}`);
      } else {
        const { error } = await admin.from("subscriptions").insert({
          ...row,
          trial_start: nowIso,
          trial_end: nowIso,
          created_at: nowIso,
        });
        if (error) throw new Error(`插入 subscription 失败: ${error.message}`);
      }

      // 同步 customer id 到 profiles
      await admin.from("profiles").update({ stripe_customer_id: customerId }).eq("id", userId);
      break;
    }

    /** 订阅变更：同步 status / period / plan */
    case "customer.subscription.updated": {
      const subscription = event.data.object as Stripe.Subscription;
      const priceId = getSubscriptionPriceId(subscription);
      const plan = resolvePlanFromPriceId(priceId);
      const period = getSubscriptionPeriod(subscription);

      // Stripe status → 应用 status
      let status: AppSubscriptionStatus = "active";
      if (subscription.status === "past_due") status = "past_due";
      else if (subscription.status === "canceled") status = "canceled";
      else if (subscription.status === "trialing") status = "trialing";
      else if (subscription.status === "active") status = "active";

      const { error } = await admin
        .from("subscriptions")
        .update({
          status,
          plan: status === "trialing" ? "trialing" : plan,
          current_period_start: period.start?.toISOString() ?? null,
          current_period_end: period.end?.toISOString() ?? null,
          canceled_at: toIsoFromUnix(subscription.canceled_at),
          updated_at: new Date().toISOString(),
        })
        .eq("stripe_subscription_id", subscription.id);

      if (error) throw new Error(`subscription.updated 失败: ${error.message}`);
      break;
    }

    /** 订阅删除：标记 canceled，保留周期结束时间 */
    case "customer.subscription.deleted": {
      const subscription = event.data.object as Stripe.Subscription;
      const period = getSubscriptionPeriod(subscription);

      const { error } = await admin
        .from("subscriptions")
        .update({
          status: "canceled",
          canceled_at: new Date().toISOString(),
          current_period_end: period.end?.toISOString() ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq("stripe_subscription_id", subscription.id);

      if (error) throw new Error(`subscription.deleted 失败: ${error.message}`);
      break;
    }

    /** 扣款失败：标记 past_due */
    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      // Stripe v22：subscription 可能在 parent.subscription_details 下
      const parent = (
        invoice as Stripe.Invoice & {
          parent?: { subscription_details?: { subscription?: string | Stripe.Subscription } | null };
          subscription?: string | Stripe.Subscription | null;
        }
      ).parent;
      const legacySub = (
        invoice as Stripe.Invoice & { subscription?: string | Stripe.Subscription | null }
      ).subscription;

      const rawSub =
        parent?.subscription_details?.subscription ?? legacySub ?? null;
      const subscriptionId =
        typeof rawSub === "string" ? rawSub : rawSub && "id" in rawSub ? rawSub.id : null;

      if (!subscriptionId) {
        console.warn("[stripe webhook] invoice.payment_failed 无 subscription id，跳过");
        return;
      }

      const { error } = await admin
        .from("subscriptions")
        .update({
          status: "past_due",
          updated_at: new Date().toISOString(),
        })
        .eq("stripe_subscription_id", subscriptionId);

      if (error) throw new Error(`invoice.payment_failed 失败: ${error.message}`);
      break;
    }

    default:
      // 未处理的事件类型忽略
      break;
  }
}
