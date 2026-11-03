/**
 * 新用户开通：写入 profiles + 7 天试用 subscriptions。
 * 仅服务端调用（需 Service Role）。
 */
import { getSupabaseAdmin } from "@/lib/supabase-admin";

/** display_id 前缀 */
const DISPLAY_ID_PREFIX = "#FM";

/**
 * 服务端生成下一个 display_id（#FM001 起）。
 */
async function generateDisplayIdServer(): Promise<string> {
  const admin = getSupabaseAdmin();
  try {
    const { data, error } = await admin.from("profiles").select("display_id");
    if (error) {
      console.error("[provision] 查询 display_id 失败:", error.message);
      return `${DISPLAY_ID_PREFIX}${String(Date.now() % 1000).padStart(3, "0")}`;
    }

    let maxNumber = 0;
    for (const row of data ?? []) {
      const raw = row.display_id;
      if (typeof raw !== "string") continue;
      const match = /^#FM(\d+)$/i.exec(raw.trim());
      if (!match) continue;
      const num = Number.parseInt(match[1]!, 10);
      if (Number.isFinite(num) && num > maxNumber) maxNumber = num;
    }

    return `${DISPLAY_ID_PREFIX}${String(maxNumber + 1).padStart(3, "0")}`;
  } catch (err) {
    console.error("[provision] 生成 display_id 异常:", err);
    return `${DISPLAY_ID_PREFIX}${String(Date.now() % 1000).padStart(3, "0")}`;
  }
}

/**
 * 为用户确保 profiles 与试用订阅存在。
 * - 无 profile → 创建 profile + trialing 订阅
 * - 有 profile 无订阅 → 仅补写试用订阅
 */
export async function ensureProfileAndTrial(
  userId: string,
  email: string | undefined,
): Promise<void> {
  const admin = getSupabaseAdmin();

  const { data: existingProfile, error: profileQueryError } = await admin
    .from("profiles")
    .select("id")
    .eq("id", userId)
    .maybeSingle();

  if (profileQueryError) {
    throw new Error(`查询 profile 失败: ${profileQueryError.message}`);
  }

  if (existingProfile) {
    const { data: existingSub } = await admin
      .from("subscriptions")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();

    if (!existingSub) {
      const now = new Date();
      const trialEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      const { error: subInsertError } = await admin.from("subscriptions").insert({
        user_id: userId,
        status: "trialing",
        plan: "trialing",
        trial_start: now.toISOString(),
        trial_end: trialEnd.toISOString(),
      });
      if (subInsertError) {
        console.error("[provision] 补写 subscription 失败:", subInsertError.message);
      }
    }
    return;
  }

  const displayId = await generateDisplayIdServer();
  const emailLocal = email?.split("@")[0]?.trim() || "friend";

  const { error: insertProfileError } = await admin.from("profiles").insert({
    id: userId,
    email: email ?? null,
    name: emailLocal,
    display_id: displayId,
  });

  if (insertProfileError) {
    throw new Error(`创建 profile 失败: ${insertProfileError.message}`);
  }

  const now = new Date();
  const trialEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const { error: insertSubError } = await admin.from("subscriptions").insert({
    user_id: userId,
    status: "trialing",
    plan: "trialing",
    trial_start: now.toISOString(),
    trial_end: trialEnd.toISOString(),
  });

  if (insertSubError) {
    throw new Error(`创建 subscription 试用失败: ${insertSubError.message}`);
  }
}
