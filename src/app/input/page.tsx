import { redirect } from "next/navigation";

/** Older session URL. Home is /app; a shared session opens the player. */
export default async function LegacyInputPage({
  searchParams,
}: {
  searchParams: Promise<{ session?: string }>;
}) {
  const params = await searchParams;
  if (params.session) {
    redirect(`/app/player?session=${encodeURIComponent(params.session)}`);
  }
  redirect("/app");
}
