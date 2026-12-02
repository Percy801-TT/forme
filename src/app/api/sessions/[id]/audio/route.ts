import { NextResponse } from "next/server";
import { readSessionAudio } from "@/lib/session-audio";
import { expireAudioIfNeeded, requireUser, type SessionRow } from "@/lib/session-api";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params): Promise<NextResponse> {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("sessions")
    .select(
      "id, user_id, prompt, script, category_id, scene_id, duration_sec, voice_id, music_id, audio_url, audio_bytes, saved_at, downloaded_at, play_position_sec, created_at",
    )
    .eq("id", id)
    .eq("user_id", auth.userId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const row = data as SessionRow;
  const available = await expireAudioIfNeeded(row);
  if (!available) return NextResponse.json({ error: "Unavailable" }, { status: 404 });
  const segments = await readSessionAudio(auth.userId, id);
  if (!segments) return NextResponse.json({ error: "Unavailable" }, { status: 404 });
  return NextResponse.json({ segments });
}
