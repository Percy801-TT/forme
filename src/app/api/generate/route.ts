/**
 * POST /api/generate — Generates meditation script via GPT and parallel-segment TTS.
 * Streams Server-Sent Events with progress updates until audio is ready.
 */

import { readFile } from "fs/promises";
import path from "path";
import OpenAI from "openai";
import { fetchSpeechSegment, type SpeechCue } from "@/lib/minimax";
import {
  getMeditationSystemPrompt,
  getMeditationWordCount,
  getMeditationWordCountRange,
  type MeditationDuration,
} from "@/lib/prompts";
import { findCategory, findScene } from "@/lib/scenes";
import { findWorkCategory, findWorkScene } from "@/lib/work-scenes";
import { createSupabaseRouteClient } from "@/lib/supabase-server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { generationAccess } from "@/lib/session-api";
import { sessionAudioUrl, uploadSessionAudio } from "@/lib/session-audio";
import { countScriptWords, normalizePauseMarkers, scriptToDisplayLines } from "@/lib/script";

const VOICE_ID = "moss_audio_43fecdad-3bce-11f1-a6d1-22fe355900ca";
const VALID_DURATIONS: MeditationDuration[] = [5, 10, 15, 20];
const PARALLEL_SEGMENTS = 4;

/** 本地测试：跳过 MiniMax，改用 public 下既有 mp3 的短片段 */
const MOCK_TTS_ENABLED = process.env.NEXT_PUBLIC_MOCK_TTS === "true";
const MOCK_AUDIO_RELATIVE_PATH =
  "public/soundscapes/miromaxmusic-a-meditations-462553-32k.mp3";
/** 只取文件前一段字节，避免把整段环境音（数 MB）打成 hex 返回 */
const MOCK_AUDIO_MAX_BYTES = 96_000;

/** 读取预设 mp3 短片段并转为 hex（与正式 TTS 返回格式一致） */
async function loadMockAudioHex(): Promise<string> {
  const filePath = path.join(process.cwd(), MOCK_AUDIO_RELATIVE_PATH);
  const buffer = await readFile(filePath);
  const slice = buffer.subarray(0, Math.min(buffer.length, MOCK_AUDIO_MAX_BYTES));
  return Buffer.from(slice).toString("hex");
}

/** Request body for meditation generation. */
interface GenerateRequest {
  input: string;
  duration: number;
  sceneCategory?: string | null;
  sceneId?: string | null;
  sceneGoal?: string | null;
  voiceId?: string | null;
  musicId?: string | null;
  categoryId?: string | null;
  sessionId?: string | null;
}

/** Appends the chosen situation when the listener picked a scene. */
function scenePrompt(body: GenerateRequest): string {
  if (typeof body.sceneId !== "string" || body.sceneId.length === 0) return "";
  const categoryId =
    (typeof body.categoryId === "string" && body.categoryId.length > 0
      ? body.categoryId
      : typeof body.sceneCategory === "string"
        ? body.sceneCategory
        : "");
  const workScene = findWorkScene(categoryId, body.sceneId);
  const workCategory = findWorkCategory(categoryId);
  if (workCategory && workScene) {
    return [
      `The listener chose this situation: ${workCategory.en} — ${workScene.en}.`,
      `What they are after, in their own words: ${workScene.question}`,
      "Write toward that state without promising it. Do not name the goal back to them more than once.",
    ].join("\n");
  }
  const category = findCategory(categoryId);
  const scene = findScene(categoryId, body.sceneId);
  if (!category || !scene) return "";
  const goal =
    typeof body.sceneGoal === "string" && body.sceneGoal.trim().length > 0
      ? body.sceneGoal.trim()
      : scene.goal;
  return [
    `The listener chose this situation: ${category.name} — ${scene.name}.`,
    `What they are after, in their own words: ${goal}.`,
    "Write toward that state without promising it. Do not name the goal back to them more than once.",
  ].join("\n");
}

/** Sentence cue scoped to one audio segment. Times are milliseconds. */
export interface GenerateSegmentCue {
  text: string;
  start_ms: number;
  end_ms: number;
}

/** One voice segment. Segments are decoded separately and joined as PCM on the client. */
export interface GenerateAudioSegment {
  audio_hex: string;
  cues: GenerateSegmentCue[];
}

/** Successful generation response. */
export interface GenerateResponse {
  script: string;
  segments: GenerateAudioSegment[];
  lines: string[];
  duration: MeditationDuration;
  soundscape: "default";
  word_count: number;
  session_id?: string;
}

type ProgressSender = (progress: number) => void;

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted", "AbortError");
  }
}

function encodeSSE(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function buildInitialMessages(
  input: string,
  duration: MeditationDuration,
  sceneNote: string,
): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  const targetWords = getMeditationWordCount(duration);
  const { min, max } = getMeditationWordCountRange(duration);
  const base = `${input}\n\nWrite a complete ${duration}-minute meditation script (~${targetWords} words, roughly ${min}-${max}). Cover Entry → Anchoring → Deconstruction → Outro in one pass from opening to closing. Insert <#4#> between every sentence.`;

  return [
    { role: "system", content: getMeditationSystemPrompt(duration) },
    {
      role: "user",
      content: sceneNote ? `${base}\n\n${sceneNote}` : base,
    },
  ];
}

async function requestScript(
  openai: OpenAI,
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
): Promise<{ script: string; wordCount: number }> {
  const completion = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages,
    temperature: 0.7,
    max_tokens: 8192,
  });

  const content = completion.choices[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("Empty script response from OpenAI");
  }

  return { script: content, wordCount: countScriptWords(content) };
}

/** Generates a meditation script, retrying once when the draft is below the word-count floor. */
async function generateScript(
  input: string,
  duration: MeditationDuration,
  signal?: AbortSignal,
  sceneNote = "",
): Promise<{ script: string; wordCount: number }> {
  throwIfAborted(signal);

  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  try {
    console.time("GPT");
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const messages = buildInitialMessages(input, duration, sceneNote);
    const first = await requestScript(openai, messages);
    console.timeEnd("GPT");

    throwIfAborted(signal);

    const { min, max } = getMeditationWordCountRange(duration);
    console.info(`[generate] script words: ${first.wordCount} (target ${min}-${max})`);
    if (first.wordCount >= min) {
      return first;
    }

    console.warn(
      `[generate] script short (${first.wordCount} words, need at least ${min}), retrying`,
    );
    console.time("GPT retry");
    const second = await requestScript(openai, [
      ...messages,
      { role: "assistant", content: first.script },
      {
        role: "user",
        content: `That script is only ${first.wordCount} words. Rewrite the full meditation so it is between ${min} and ${max} words. Keep Entry → Anchoring → Deconstruction → Outro, and keep <#4#> between sentences. Do not shorten the middle.`,
      },
    ]);
    console.timeEnd("GPT retry");
    throwIfAborted(signal);
    console.info(`[generate] retry script words: ${second.wordCount}`);

    return second.wordCount >= first.wordCount ? second : first;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }

    console.error("[generate] OpenAI script generation failed:", err);

    // OpenAI SDK 错误：鉴权 / 额度 / 限流
    if (err && typeof err === "object") {
      const status = "status" in err ? Number((err as { status?: number }).status) : undefined;
      const code = "code" in err ? String((err as { code?: string }).code) : undefined;
      const message = err instanceof Error ? err.message : String(err);

      if (status === 401 || code === "invalid_api_key") {
        throw new Error(`OpenAI unauthorized: check OPENAI_API_KEY (${message})`);
      }
      if (status === 429 || code === "insufficient_quota" || /quota|rate.?limit/i.test(message)) {
        throw new Error(`OpenAI quota or rate limit exceeded: ${message}`);
      }
      throw new Error(`OpenAI script generation failed: ${message}`);
    }

    throw err;
  }
}

/**
 * Splits a script into equal word-count segments (does not use "---" delimiters).
 */
function splitScriptByWordCount(script: string, segmentCount: number): string[] {
  const words = script.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [script];

  const wordsPerSegment = Math.ceil(words.length / segmentCount);
  const segments: string[] = [];

  for (let i = 0; i < segmentCount; i++) {
    const chunk = words.slice(i * wordsPerSegment, (i + 1) * wordsPerSegment).join(" ");
    if (chunk) segments.push(chunk);
  }

  return segments.length > 0 ? segments : [script];
}

const LEADING_PAUSE_RE = /^(?:<#\d+(?:\.\d+)?#>\s*)+/;

/** Moves a leading pause onto the previous segment so MiniMax still has text before it. */
function attachLeadingPauses(segments: string[]): string[] {
  const result = segments.map((segment) => segment.trim()).filter(Boolean);

  for (let i = 1; i < result.length; i++) {
    const leading = result[i].match(LEADING_PAUSE_RE);
    if (!leading) continue;
    result[i - 1] = `${result[i - 1]} ${leading[0].trim()}`;
    result[i] = result[i].slice(leading[0].length).trim();
  }

  return result.filter(Boolean);
}

function toGenerateSegment(audioHex: string, cues: SpeechCue[]): GenerateAudioSegment {
  if (typeof audioHex !== "string" || audioHex.length === 0) {
    throw new Error("Audio generation failed");
  }
  return {
    audio_hex: audioHex,
    cues: cues
      .filter((cue) => typeof cue.text === "string" && cue.text.trim().length > 0)
      .map((cue) => ({
        text: cue.text,
        start_ms: cue.startMs,
        end_ms: cue.endMs,
      })),
  };
}

/**
 * Generates audio as separate segments. The client decodes each MP3 and joins PCM.
 * Raw MP3 splicing kept only the first segment's duration header, so playback stopped early.
 */
async function generateAudioSegments(
  script: string,
  onProgress: ProgressSender,
  signal?: AbortSignal,
): Promise<GenerateAudioSegment[]> {
  try {
    const segmentTexts = attachLeadingPauses(splitScriptByWordCount(script, PARALLEL_SEGMENTS));
    onProgress(50);
    throwIfAborted(signal);

    let completed = 0;
    console.time("TTS parallel (all segments)");
    const segments = await Promise.all(
      segmentTexts.map(async (text, index) => {
        throwIfAborted(signal);
        const speech = await fetchSpeechSegment(text, VOICE_ID, signal, `segment-${index + 1}`);
        completed += 1;
        onProgress(50 + completed * 10);
        return toGenerateSegment(speech.audioHex, speech.cues);
      }),
    );
    console.timeEnd("TTS parallel (all segments)");

    onProgress(90);
    throwIfAborted(signal);
    return segments;
  } catch (parallelError) {
    if (parallelError instanceof DOMException && parallelError.name === "AbortError") {
      throw parallelError;
    }

    console.warn(
      "[generate] Parallel segment TTS failed, falling back to full audio:",
      parallelError,
    );
    if (parallelError instanceof Error) {
      console.error("[generate] parallel TTS message:", parallelError.message);
    }

    try {
      onProgress(50);
      throwIfAborted(signal);
      const speech = await fetchSpeechSegment(script, VOICE_ID, signal, "full");
      onProgress(90);
      return [toGenerateSegment(speech.audioHex, speech.cues)];
    } catch (fallbackError) {
      console.error("[generate] full-script TTS fallback failed:", fallbackError);
      throw fallbackError;
    }
  }
}

async function saveGeneratedSession(args: {
  userId: string | null;
  body: GenerateRequest;
  input: string;
  duration: MeditationDuration;
  script: string;
  segments: GenerateAudioSegment[];
}): Promise<string | null> {
  try {
    if (!args.userId) return null;
    const user = { id: args.userId };

    const admin = getSupabaseAdmin();
    const existingId =
      typeof args.body.sessionId === "string" && args.body.sessionId.length > 0
        ? args.body.sessionId
        : null;
    const row = {
      user_id: user.id,
      prompt: args.input,
      script: args.script,
      category_id: args.body.categoryId ?? args.body.sceneCategory ?? null,
      scene_id: args.body.sceneId ?? null,
      duration_sec: args.duration * 60,
      voice_id: args.body.voiceId ?? null,
      music_id: args.body.musicId ?? null,
      play_position_sec: 0,
    };

    let sessionId = existingId;
    if (existingId) {
      const { error } = await admin
        .from("sessions")
        .update(row)
        .eq("id", existingId)
        .eq("user_id", user.id);
      if (error) throw error;
    } else {
      const { data, error } = await admin
        .from("sessions")
        .insert(row)
        .select("id")
        .single();
      if (error || !data) throw error ?? new Error("Session insert failed");
      sessionId = data.id as string;
    }
    if (!sessionId) return null;

    const bytes = await uploadSessionAudio(user.id, sessionId, args.segments);
    const { error: urlError } = await admin
      .from("sessions")
      .update({ audio_url: sessionAudioUrl(sessionId), audio_bytes: bytes })
      .eq("id", sessionId)
      .eq("user_id", user.id);
    if (urlError) throw urlError;
    return sessionId;
  } catch (error) {
    console.error("[generate] session save failed:", error);
    return null;
  }
}

/**
 * POST handler — streams progress via SSE, then emits the final generation payload.
 */
export async function POST(request: Request): Promise<Response> {
  let body: GenerateRequest;

  try {
    body = (await request.json()) as GenerateRequest;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid request body" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!body.input || typeof body.input !== "string") {
    return new Response(JSON.stringify({ error: "Input is required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const duration = body.duration as MeditationDuration;
  if (!VALID_DURATIONS.includes(duration)) {
    return new Response(JSON.stringify({ error: "Duration must be 5, 10, 15, or 20 minutes" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const input = body.input.trim();
  if (input.length === 0) {
    return new Response(JSON.stringify({ error: "Input is required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
  const signal = request.signal;
  let userId: string | null = null;
  try {
    const supabase = await createSupabaseRouteClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    userId = user?.id ?? null;
  } catch (error) {
    console.error("[generate] auth lookup failed:", error);
  }

  if (userId) {
    const access = await generationAccess(userId);
    if (!access.ok) {
      return new Response(JSON.stringify({ error: access.error }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }
  }


  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendProgress = (progress: number) => {
        controller.enqueue(encodeSSE("progress", { progress }));
      };

      try {
        sendProgress(0);
        console.time("generate total");

        console.time("GPT phase");
        const { script: rawScript } = await generateScript(
          input,
          duration,
          signal,
          scenePrompt(body),
        );
        console.timeEnd("GPT phase");

        if (typeof rawScript !== "string" || rawScript.trim().length === 0) {
          throw new Error("Meditation script is empty");
        }
        const script = normalizePauseMarkers(rawScript);
        if (script.trim().length === 0) {
          throw new Error("Meditation script is empty");
        }
        const wordCount = countScriptWords(script);
        sendProgress(20);

        let segments: GenerateAudioSegment[];
        if (MOCK_TTS_ENABLED) {
          console.log("[MOCK] Skipping MiniMax TTS, using mock audio");
          sendProgress(50);
          segments = [{ audio_hex: await loadMockAudioHex(), cues: [] }];
          sendProgress(90);
        } else {
          console.time("TTS phase");
          segments = await generateAudioSegments(script, sendProgress, signal);
          console.timeEnd("TTS phase");
        }

        console.timeEnd("generate total");

        const payload: GenerateResponse = {
          script,
          segments,
          lines: scriptToDisplayLines(script),
          duration,
          soundscape: "default",
          word_count: wordCount,
        };

        const sessionId = await saveGeneratedSession({
          userId,
          body,
          input,
          duration,
          script,
          segments,
        });
        if (sessionId) payload.session_id = sessionId;

        controller.enqueue(encodeSSE("complete", payload));
        controller.enqueue(encodeSSE("progress", { progress: 100 }));
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          controller.close();
          return;
        }

        console.error("[generate] pipeline failed:", error);
        if (error instanceof Error) {
          console.error("[generate] message:", error.message);
          console.error("[generate] stack:", error.stack);
        }

        try {
          console.timeEnd("generate total");
        } catch {
          // timer may not have started
        }

        const detail =
          error instanceof Error ? error.message : "Generation failed. Please try again.";
        controller.enqueue(encodeSSE("error", { error: detail }));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
