import { NextResponse } from "next/server";
import { createSupabaseRouteClient } from "@/lib/supabase-server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { audioExpired, deleteSessionAudio } from "@/lib/session-audio";
import { titleFromPrompt } from "@/lib/session-title";

export type SessionRow = {
  id: string;
  user_id: string;
  prompt: string | null;
  script: string | null;
  category_id: string | null;
  scene_id: string | null;
  duration_sec: number | null;
  voice_id: string | null;
  music_id: string | null;
  audio_url: string | null;
  audio_bytes: number | null;
  saved_at: string | null;
  downloaded_at: string | null;
  play_position_sec: number | null;
  created_at: string;
};

export type SessionListItem = {
  id: string;
  title: string;
  durationSec: number;
  createdAt: string;
  savedAt: string | null;
  downloadedAt: string | null;
  playPositionSec: number;
  audioUrl: string | null;
  audioBytes: number | null;
  available: boolean;
};

export async function requireUser(): Promise<
  { userId: string } | { error: NextResponse }
> {
  const supabase = await createSupabaseRouteClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  return { userId: user.id };
}

export async function userIsPaid(userId: string): Promise<boolean> {
  const admin = getSupabaseAdmin();
  const { data } = await admin
    .from("subscriptions")
    .select("status")
    .eq("user_id", userId)
    .maybeSingle();
  return data?.status === "active";
}

const TRIAL_ENDED = "Your trial has ended. Subscribe to keep going.";

/** Whether this account may start a generation. Uses the subscription row, not the device clock. */
export async function generationAccess(
  userId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("subscriptions")
    .select("status, trial_end")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error("[generate] subscription lookup failed:", error.message);
    return { ok: false, error: "Couldn't check your plan. Please try again." };
  }
  if (!data) return { ok: false, error: TRIAL_ENDED };
  if (data.status === "active") return { ok: true };
  if (data.status === "trialing") {
    const end = typeof data.trial_end === "string" ? new Date(data.trial_end).getTime() : 0;
    if (Number.isFinite(end) && end > Date.now()) return { ok: true };
    return { ok: false, error: TRIAL_ENDED };
  }
  return { ok: false, error: TRIAL_ENDED };
}

export function toListItem(row: SessionRow, available: boolean): SessionListItem {
  return {
    id: row.id,
    title: titleFromPrompt(row.prompt ?? ""),
    durationSec: row.duration_sec ?? 0,
    createdAt: row.created_at,
    savedAt: row.saved_at,
    downloadedAt: row.downloaded_at,
    playPositionSec: row.play_position_sec ?? 0,
    audioUrl: available ? row.audio_url : null,
    audioBytes: row.audio_bytes,
    available,
  };
}

export async function expireAudioIfNeeded(row: SessionRow): Promise<boolean> {
  if (!row.audio_url) return false;
  if (!audioExpired(row.created_at)) return true;
  await deleteSessionAudio(row.user_id, row.id);
  const admin = getSupabaseAdmin();
  await admin
    .from("sessions")
    .update({ audio_url: null, audio_bytes: null })
    .eq("id", row.id)
    .eq("user_id", row.user_id);
  return false;
}
