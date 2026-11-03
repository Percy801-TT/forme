import { NextResponse } from "next/server";
import { createSupabaseRouteClient } from "@/lib/supabase-server";
import { ensureProfileAndTrial } from "@/lib/provision-user";

/**
 * 为当前已登录用户确保 profile + 试用订阅存在。
 * 登录成功后可调用，用于补齐旧账号缺失记录。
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

    await ensureProfileAndTrial(user.id, user.email);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[provision] 异常:", err);
    const message = err instanceof Error ? err.message : "Provision failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
