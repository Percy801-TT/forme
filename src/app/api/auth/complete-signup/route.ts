import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

/**
 * 完成注册收尾：仅跳过邮箱验证，不创建 profile / 试用。
 * 新用户应进入 /onboarding 填写资料后再开通试用。
 *
 * 请求体：{ userId, email, password }
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = (await request.json()) as {
      userId?: string;
      email?: string;
      password?: string;
    };

    const userId = body.userId?.trim() ?? "";
    const email = body.email?.trim().toLowerCase() ?? "";
    const password = body.password ?? "";

    if (!userId || !email || !password) {
      return NextResponse.json({ error: "Missing userId, email, or password" }, { status: 400 });
    }

    if (password.length < 8) {
      return NextResponse.json({ error: "Password must be at least 8 characters" }, { status: 400 });
    }

    const admin = getSupabaseAdmin();

    // 校验用户存在且邮箱一致
    const { data: userData, error: getUserError } = await admin.auth.admin.getUserById(userId);
    if (getUserError || !userData.user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const userEmail = userData.user.email?.toLowerCase() ?? "";
    if (userEmail !== email) {
      return NextResponse.json({ error: "Email mismatch" }, { status: 403 });
    }

    // 跳过邮箱验证：标记 email 已确认（不写 profiles / subscriptions）
    const { error: confirmError } = await admin.auth.admin.updateUserById(userId, {
      email_confirm: true,
    });
    if (confirmError) {
      console.error("[complete-signup] 确认邮箱失败:", confirmError.message);
      return NextResponse.json({ error: confirmError.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[complete-signup] 异常:", err);
    const message = err instanceof Error ? err.message : "Signup completion failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
