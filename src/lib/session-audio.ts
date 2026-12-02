import { getSupabaseAdmin } from "@/lib/supabase-admin";

type StoredSegment = {
  audio_hex: string;
  cues: { text: string; start_ms: number; end_ms: number }[];
};

export const AUDIO_BUCKET = "session-audio";
export const AUDIO_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export function sessionAudioPath(userId: string, sessionId: string): string {
  return `${userId}/${sessionId}.json`;
}

export function sessionAudioUrl(sessionId: string): string {
  return `/api/sessions/${sessionId}/audio`;
}

async function ensureBucket(): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data } = await admin.storage.getBucket(AUDIO_BUCKET);
  if (data) return;
  const { error } = await admin.storage.createBucket(AUDIO_BUCKET, { public: false });
  if (error && !/already exists/i.test(error.message)) {
    throw error;
  }
}

export async function uploadSessionAudio(
  userId: string,
  sessionId: string,
  segments: StoredSegment[],
): Promise<number> {
  await ensureBucket();
  const body = JSON.stringify({ segments });
  const path = sessionAudioPath(userId, sessionId);
  const admin = getSupabaseAdmin();
  const { error } = await admin.storage.from(AUDIO_BUCKET).upload(path, body, {
    contentType: "application/json",
    upsert: true,
  });
  if (error) throw error;
  return Buffer.byteLength(body);
}

export async function deleteSessionAudio(userId: string, sessionId: string): Promise<void> {
  const admin = getSupabaseAdmin();
  await admin.storage.from(AUDIO_BUCKET).remove([sessionAudioPath(userId, sessionId)]);
}

export async function readSessionAudio(
  userId: string,
  sessionId: string,
): Promise<StoredSegment[] | null> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin.storage
    .from(AUDIO_BUCKET)
    .download(sessionAudioPath(userId, sessionId));
  if (error || !data) return null;
  const parsed = JSON.parse(await data.text()) as { segments?: StoredSegment[] };
  if (!Array.isArray(parsed.segments) || parsed.segments.length === 0) return null;
  return parsed.segments;
}

export function audioExpired(createdAt: string): boolean {
  const time = new Date(createdAt).getTime();
  if (!Number.isFinite(time)) return false;
  return Date.now() - time > AUDIO_RETENTION_MS;
}
