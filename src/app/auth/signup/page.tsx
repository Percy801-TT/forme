import { redirect } from "next/navigation";

/** Older signup path. Registration lives at /auth/register. */
export default function SignupRedirectPage() {
  redirect("/auth/register");
}
