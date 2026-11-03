import { createBrowserClient } from "@supabase/ssr";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    "缺少 Supabase 环境变量：请设置 NEXT_PUBLIC_SUPABASE_URL 和 NEXT_PUBLIC_SUPABASE_ANON_KEY",
  );
}

/**
 * Supabase 浏览器端客户端（使用 anon key）。
 * 使用 @supabase/ssr 的 createBrowserClient，将 session 写入 Cookie，
 * 以便 Route Handler 能通过 cookies 识别当前登录用户。
 */
export const supabase = createBrowserClient(supabaseUrl, supabaseAnonKey);
