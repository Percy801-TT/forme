import { NextResponse } from "next/server";
import { AUDIO_BUCKET } from "@/lib/session-audio";
import { createSupabaseRouteClient } from "@/lib/supabase-server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

/**
 * Deletes the signed-in account, its sessions, and stored audio.
 * The user id always comes from the session, never from the request body.
 */
export async function POST(): Promise<NextResponse> {
  try {
    const supabase = await createSupabaseRouteClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const admin = getSupabaseAdmin();
    const { data: files } = await admin.storage.from(AUDIO_BUCKET).list(user.id);
    const paths = (files ?? []).map((file) => `${user.id}/${file.name}`);
    if (paths.length > 0) {
      await admin.storage.from(AUDIO_BUCKET).remove(paths);
    }

    await admin.from("sessions").delete().eq("user_id", user.id);
    await admin.from("subscriptions").delete().eq("user_id", user.id);
    await admin.from("profiles").delete().eq("id", user.id);

    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) {
      console.error("[delete-account]", deleteError.message);
      return NextResponse.json({ error: "Couldn't delete this account." }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[delete-account]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Couldn't delete this account." }, { status: 500 });
  }
}
