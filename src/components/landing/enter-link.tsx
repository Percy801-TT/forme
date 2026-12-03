"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";

/**
 * Marketing call to action.
 * Logged-out visitors go to the login page. Logged-in visitors go into the app.
 */
export function EnterLink({
  className,
  children,
  hideWhenSignedIn = false,
}: {
  className?: string;
  children: ReactNode;
  hideWhenSignedIn?: boolean;
}) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) {
    if (hideWhenSignedIn) return null;
    return (
      <Link href="/app" className={className}>
        {children}
      </Link>
    );
  }
  return (
    <Link href="/auth" className={className}>
      {children}
    </Link>
  );
}
