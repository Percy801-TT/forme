import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { deleteSessionAudio } from "@/lib/session-audio";
import { expireAudioIfNeeded, requireUser, type SessionRow } from "@/lib/session-api";
import { scriptToDisplayLines } from "@/lib/script";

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
  return NextResponse.json({
    id: row.id,
    prompt: row.prompt,
    script: row.script,
    lines: scriptToDisplayLines(row.script ?? ""),
    durationSec: row.duration_sec ?? 0,
    voiceId: row.voice_id,
    musicId: row.music_id,
    categoryId: row.category_id,
    sceneId: row.scene_id,
    savedAt: row.saved_at,
    downloadedAt: row.downloaded_at,
    playPositionSec: row.play_position_sec ?? 0,
    audioUrl: available ? row.audio_url : null,
    available,
  });
}

export async function PATCH(request: Request, { params }: Params): Promise<NextResponse> {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const body = (await request.json()) as {
    saved?: boolean;
    downloaded?: boolean;
    playPositionSec?: number;
  };
  const update: Record<string, string | number | null> = {};
  if (typeof body.saved === "boolean") {
    update.saved_at = body.saved ? new Date().toISOString() : null;
  }
  if (typeof body.downloaded === "boolean") {
    update.downloaded_at = body.downloaded ? new Date().toISOString() : null;
  }
  if (typeof body.playPositionSec === "number" && Number.isFinite(body.playPositionSec)) {
    update.play_position_sec = Math.max(0, Math.floor(body.playPositionSec));
  }
  const admin = getSupabaseAdmin();
  const { error } = await admin
    .from("sessions")
    .update(update)
    .eq("id", id)
    .eq("user_id", auth.userId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, { params }: Params): Promise<NextResponse> {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  await deleteSessionAudio(auth.userId, id);
  const admin = getSupabaseAdmin();
  const { error } = await admin.from("sessions").delete().eq("id", id).eq("user_id", auth.userId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
