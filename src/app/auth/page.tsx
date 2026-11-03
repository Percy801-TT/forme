import { redirect } from "next/navigation";

/**
 * 旧 /auth?mode= 入口：统一重定向到登录首页。
 * 实际登录/注册已拆到 /auth/login 与 /auth/signup。
 */
export default function AuthIndexPage() {
  redirect("/login");
}
