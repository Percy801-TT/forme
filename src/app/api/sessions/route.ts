import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
  expireAudioIfNeeded,
  requireUser,
  toListItem,
  userIsPaid,
  type SessionRow,
} from "@/lib/session-api";

const PAGE = 20;

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  const url = new URL(request.url);
  const segment = url.searchParams.get("segment") ?? "history";
  const cursor = url.searchParams.get("cursor");
  const paid = await userIsPaid(auth.userId);

  if (segment === "downloads" && !paid) {
    return NextResponse.json({ paid: false, items: [], nextCursor: null });
  }

  const admin = getSupabaseAdmin();
  let query = admin
    .from("sessions")
    .select(
      "id, user_id, prompt, script, category_id, scene_id, duration_sec, voice_id, music_id, audio_url, audio_bytes, saved_at, downloaded_at, play_position_sec, created_at",
    )
    .eq("user_id", auth.userId)
    .limit(PAGE);

  if (segment === "saved") {
    query = query.not("saved_at", "is", null).order("saved_at", { ascending: false });
    if (cursor) query = query.lt("saved_at", cursor);
  } else if (segment === "downloads") {
    query = query.not("downloaded_at", "is", null).order("downloaded_at", { ascending: false });
    if (cursor) query = query.lt("downloaded_at", cursor);
  } else {
    query = query.order("created_at", { ascending: false });
    if (cursor) query = query.lt("created_at", cursor);
  }

  const { data, error } = await query;
  if (error) {
    console.error("[sessions] list failed:", error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as SessionRow[];
  const items = await Promise.all(
    rows.map(async (row) => toListItem(row, await expireAudioIfNeeded(row))),
  );
  const last = rows[rows.length - 1];
  const nextCursor =
    rows.length === PAGE
      ? segment === "saved"
        ? last?.saved_at
        : segment === "downloads"
          ? last?.downloaded_at
          : last?.created_at
      : null;

  return NextResponse.json({ paid, items, nextCursor });
}
