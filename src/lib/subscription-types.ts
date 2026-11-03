/**
 * 订阅状态相关类型（供 API / Profile / Subscription 页共用）。
 */

/** 应用内订阅状态 */
export type AppSubscriptionStatus =
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "none";

/** 应用内计划类型 */
export type AppPlan = "trialing" | "monthly" | "yearly" | null;

/** GET /api/subscription 响应体 */
export interface SubscriptionResponse {
  status: AppSubscriptionStatus;
  plan: AppPlan;
  trialEnd: string | null;
  trialDaysLeft: number;
  currentPeriodEnd: string | null;
  canceledAt: string | null;
}
