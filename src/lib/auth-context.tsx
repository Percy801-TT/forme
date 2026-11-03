"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

/** profiles 表行数据（字段随表结构扩展） */
export interface Profile {
  id: string;
  [key: string]: unknown;
}

interface AuthContextValue {
  /** 当前登录用户；未登录时为 null */
  user: User | null;
  /** profiles 表中与当前用户对应的记录；未登录或查询失败时为 null */
  profile: Profile | null;
  /** 是否正在初始化会话或拉取 profile */
  loading: boolean;
  /** 退出登录 */
  signOut: () => Promise<void>;
  /** 重新从 Supabase 拉取当前用户的 profile */
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

/**
 * 根据用户 ID 从 Supabase profiles 表查询一条记录。
 * 使用 maybeSingle：没有记录时 data 为 null 且不报 406。
 */
async function fetchProfileByUserId(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.error("[AuthProvider] 查询 profile 失败:", error);
    return null;
  }

  return (data as Profile | null) ?? null;
}

interface AuthProviderProps {
  children: ReactNode;
}

/**
 * 兼容旧版 Magic Link 的 hash token（#access_token=...）。
 * 仅完成 setSession，不在此处跳转。
 * 主流程已改为邮箱+密码（signInWithPassword / signUp）。
 */
async function handleLegacyHashTokens(): Promise<void> {
  if (typeof window === "undefined") return;

  const hash = window.location.hash;
  if (!hash || (!hash.includes("access_token") && !hash.includes("refresh_token"))) {
    return;
  }

  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (!accessToken || !refreshToken) return;

  const { error } = await supabase.auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  });

  window.history.replaceState(null, "", window.location.pathname + window.location.search);

  if (error) {
    console.error("[AuthProvider] 旧版 Magic Link hash 登录失败:", error.message);
  }
}

/**
 * 全局认证状态 Provider：
 * - 监听 SIGNED_IN / INITIAL_SESSION：同步 user / profile，不强制跳转中间页
 * - SIGNED_OUT：只清状态，不跳转
 * - /login、/auth 页的「已登录回首页」由各页面自行处理，此处不干预
 */
export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const hasUserRef = useRef(false);

  /** 退出登录并清空本地 user / profile 状态 */
  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.error("[AuthProvider] 退出登录失败:", error.message);
      throw error;
    }
    setUser(null);
    setProfile(null);
  }, []);

  /** 重新拉取 profiles 表数据（编辑 profile 后调用） */
  const refreshProfile = useCallback(async () => {
    if (!user) {
      setProfile(null);
      return;
    }

    const profileData = await fetchProfileByUserId(user.id);
    setProfile(profileData);
  }, [user]);

  useEffect(() => {
    let isMounted = true;

    /**
     * 登录态就绪后同步 user / profile。
     * 不再因缺少 profile 强制跳转 /onboarding，登录后由页面自行进入需求输入页。
     */
    async function syncUserAndProfile(session: Session | null, blockUi: boolean) {
      const nextUser = session?.user ?? null;
      hasUserRef.current = Boolean(nextUser);
      setUser(nextUser);

      if (!nextUser) {
        setProfile(null);
        if (isMounted) setLoading(false);
        return;
      }

      // Token refresh on unlock must not flip loading, or the player unmounts and restarts.
      if (blockUi) setLoading(true);
      const profileData = await fetchProfileByUserId(nextUser.id);

      if (!isMounted) return;

      setProfile(profileData);
      setLoading(false);
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, session) => {
      // 登出：只清状态，页面自行处理 UI；AuthProvider 不跳转
      if (event === "SIGNED_OUT") {
        hasUserRef.current = false;
        setUser(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      // 登录、初始 session、token 刷新：仅同步状态，不跳中间页
      if (event === "INITIAL_SESSION") {
        void syncUserAndProfile(session, true);
        return;
      }
      if (event === "SIGNED_IN") {
        void syncUserAndProfile(session, !hasUserRef.current);
        return;
      }
      if (event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
        void syncUserAndProfile(session, false);
      }
    });

    // 兼容旧 hash token（若有）；主流程依赖 onAuthStateChange 的 INITIAL_SESSION / SIGNED_IN
    void handleLegacyHashTokens();

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      loading,
      signOut,
      refreshProfile,
    }),
    [user, profile, loading, signOut, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** 在子组件中读取认证上下文 */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth 必须在 AuthProvider 内部使用");
  }
  return context;
}
