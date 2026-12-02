import { NextResponse } from "next/server";
import { POST as generatePost } from "@/app/api/generate/route";
import { requireUser } from "@/lib/session-api";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params): Promise<NextResponse> {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("sessions")
    .select("id, prompt, duration_sec, voice_id, music_id, category_id, scene_id")
    .eq("id", id)
    .eq("user_id", auth.userId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data || typeof data.prompt !== "string" || data.prompt.length === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const durationMin = Math.round(Number(data.duration_sec ?? 600) / 60);
  const generateResponse = await generatePost(
    new Request(new URL("/api/generate", request.url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: request.headers.get("cookie") ?? "",
      },
      body: JSON.stringify({
        input: data.prompt,
        duration: durationMin,
        voiceId: data.voice_id,
        musicId: data.music_id,
        categoryId: data.category_id,
        sceneId: data.scene_id,
        sessionId: id,
      }),
    }),
  );

  const text = await generateResponse.text();
  const failed = text.includes("event: error");
  if (!generateResponse.ok || failed) {
    return NextResponse.json({ error: "Couldn't regenerate this." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, audioUrl: `/api/sessions/${id}/audio` });
}
