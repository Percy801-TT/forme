import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * 创建用于 Route Handler / Server Component 的 Supabase 客户端。
 * 通过 cookies 读写 session，供服务端识别当前登录用户。
 */
export async function createSupabaseRouteClient() {
  const cookieStore = await cookies();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "缺少 Supabase 环境变量：请设置 NEXT_PUBLIC_SUPABASE_URL 和 NEXT_PUBLIC_SUPABASE_ANON_KEY",
    );
  }

  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      /** 读取请求中带入的全部 cookie */
      getAll() {
        return cookieStore.getAll();
      },
      /** 将 session 相关 cookie 写回响应 */
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Component 中 set 可能失败，Route Handler 中一般可用；忽略即可
        }
      },
    },
  });
}
