/**
 * 登录/注册成功后的统一跳转判断。
 * 查询 profiles：有记录 → /input，确实没有记录 → /onboarding。
 * 查询失败不能当成「未填写」。
 */
import { supabase } from "@/lib/supabase";

/** 登录后落地路径 */
export type PostAuthPath = "/input" | "/onboarding";

export type PostAuthResult =
  | { ok: true; path: PostAuthPath }
  | { ok: false; message: string };

/**
 * 根据 userId 查询 profiles，决定下一步路由。
 * - 查询成功且有记录 → /input
 * - 查询成功且 data 为 null → /onboarding
 * - 查询报错 → 不返回 onboarding
 */
export async function resolvePostAuthPath(userId: string): Promise<PostAuthResult> {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.error("[post-auth] 查询 profile 失败:", error);
    return { ok: false, message: "Could not load your profile. Please try again." };
  }

  if (data) {
    return { ok: true, path: "/input" };
  }

  return { ok: true, path: "/onboarding" };
}
