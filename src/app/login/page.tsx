import { redirect } from "next/navigation";

/** Older login landing. The register/login choice lives at /auth. */
export default function LoginRedirectPage() {
  redirect("/auth");
}
