/**
 * MiniMax Text-to-Speech API wrapper for meditation audio generation (server-side).
 */

const MINIMAX_TTS_ENDPOINT = "https://api.minimax.io/v1/t2a_v2";
const DEFAULT_MODEL = "speech-2.8-turbo";
const DEFAULT_SPEED = 0.85;

/** Sentence timing from MiniMax subtitles. Times are milliseconds. */
export interface SpeechCue {
  text: string;
  startMs: number;
  endMs: number;
}

/** One TTS result: MP3 hex plus sentence cues for lyric sync. */
export interface SpeechResult {
  audioHex: string;
  cues: SpeechCue[];
}

/** MiniMax T2A API response shape. */
interface MiniMaxT2AResponse {
  data?: {
    audio?: string;
    subtitle_file?: string;
    status?: number;
  } | null;
  extra_info?: {
    audio_length?: number;
  };
  base_resp?: {
    status_code: number;
    status_msg: string;
  };
}

/** 将 MiniMax 业务码转成更可读的错误说明（额度 / 鉴权等） */
function describeMiniMaxError(statusCode: number | undefined, statusMsg: string): string {
  switch (statusCode) {
    case 1004:
      return `MiniMax insufficient balance/quota: ${statusMsg}`;
    case 1008:
      return `MiniMax rate limited or over capacity: ${statusMsg}`;
    case 2013:
      return `MiniMax invalid API key or unauthorized: ${statusMsg}`;
    default:
      return `MiniMax TTS error (${statusCode ?? "unknown"}): ${statusMsg}`;
  }
}

function readNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function cueFromRecord(record: Record<string, unknown>): SpeechCue | null {
  const text = typeof record.text === "string" ? record.text.trim() : "";
  if (!text) return null;

  const start = readNumber(
    record.time_begin ?? record.start_time ?? record.start_ms ?? record.start,
  );
  const end = readNumber(record.time_end ?? record.end_time ?? record.end_ms ?? record.end);
  if (start === null || end === null || end < start) return null;

  return { text, startMs: start, endMs: end };
}

function collectCueRecords(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(
      (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object",
    );
  }
  if (!payload || typeof payload !== "object") return [];

  const obj = payload as Record<string, unknown>;
  for (const key of ["subtitles", "subtitle", "sentences", "data"]) {
    if (key in obj) return collectCueRecords(obj[key]);
  }
  return [];
}

/**
 * Parses a MiniMax subtitle JSON payload into sentence cues.
 * Timestamps are milliseconds. Values that are clearly seconds are scaled up.
 */
export function parseMiniMaxSubtitlePayload(
  payload: unknown,
  audioLengthMs?: number,
): SpeechCue[] {
  const cues = collectCueRecords(payload)
    .map(cueFromRecord)
    .filter((cue): cue is SpeechCue => cue !== null)
    .sort((a, b) => a.startMs - b.startMs);

  if (cues.length === 0) return [];

  const maxEnd = Math.max(...cues.map((cue) => cue.endMs));
  const looksLikeSeconds =
    audioLengthMs !== undefined &&
    audioLengthMs > 3000 &&
    maxEnd > 0 &&
    maxEnd < 1000 &&
    maxEnd < audioLengthMs / 5;

  if (!looksLikeSeconds) return cues;

  return cues.map((cue) => ({
    ...cue,
    startMs: cue.startMs * 1000,
    endMs: cue.endMs * 1000,
  }));
}

async function fetchSubtitleCues(
  subtitleFileUrl: string,
  audioLengthMs: number | undefined,
  signal: AbortSignal | undefined,
  label: string,
): Promise<SpeechCue[]> {
  try {
    const response = await fetch(subtitleFileUrl, { signal });
    if (!response.ok) {
      console.warn("[minimax] subtitle download failed", {
        label,
        status: response.status,
      });
      return [];
    }

    const payload: unknown = await response.json();
    const cues = parseMiniMaxSubtitlePayload(payload, audioLengthMs);
    if (cues.length === 0) {
      console.warn("[minimax] subtitle file had no usable cues", { label });
    }
    return cues;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    console.warn(`[minimax] subtitle parse failed (${label}):`, err);
    return [];
  }
}

/**
 * Calls MiniMax TTS API and returns hex-encoded MP3 audio plus sentence cues.
 * Subtitle failure leaves cues empty so playback can fall back to estimated timing.
 * @param text - Meditation script text to synthesize.
 * @param voiceId - MiniMax voice identifier.
 * @param signal - Optional abort signal for cancellation.
 */
export async function fetchSpeechSegment(
  text: string,
  voiceId: string,
  signal?: AbortSignal,
  segmentLabel?: string,
): Promise<SpeechResult> {
  const apiKey = process.env.MINIMAX_API_KEY;
  if (!apiKey) {
    throw new Error("MINIMAX_API_KEY is not configured");
  }

  const label = segmentLabel ?? "full";

  try {
    const response = await fetch(MINIMAX_TTS_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: DEFAULT_MODEL,
        text,
        stream: false,
        voice_setting: {
          voice_id: voiceId,
          speed: DEFAULT_SPEED,
          vol: 1,
          pitch: 0,
        },
        audio_setting: {
          sample_rate: 32000,
          bitrate: 128000,
          format: "mp3",
          channel: 1,
        },
        subtitle_enable: true,
        subtitle_type: "sentence",
        output_format: "hex",
      }),
      signal,
    });

    if (!response.ok) {
      const bodyText = await response.text().catch(() => "");
      console.error("[minimax] HTTP error", {
        label,
        status: response.status,
        statusText: response.statusText,
        body: bodyText.slice(0, 500),
      });
      if (response.status === 401 || response.status === 403) {
        throw new Error(`MiniMax unauthorized (${response.status}): check MINIMAX_API_KEY`);
      }
      if (response.status === 429) {
        throw new Error(`MiniMax rate limited (${response.status}): try again later`);
      }
      throw new Error(
        `MiniMax TTS request failed: ${response.status} ${response.statusText}${bodyText ? ` — ${bodyText.slice(0, 200)}` : ""}`,
      );
    }

    const data = (await response.json()) as MiniMaxT2AResponse;

    if (data.base_resp?.status_code !== 0) {
      const msg = data.base_resp?.status_msg ?? "MiniMax TTS returned an error";
      console.error("[minimax] business error", {
        label,
        status_code: data.base_resp?.status_code,
        status_msg: msg,
      });
      throw new Error(describeMiniMaxError(data.base_resp?.status_code, msg));
    }

    const audioData = data.data;
    const audio = audioData?.audio;
    if (!audioData || !audio) {
      console.error("[minimax] missing audio payload", { label, data });
      throw new Error("MiniMax TTS returned no audio data");
    }

    const audioLengthMs = data.extra_info?.audio_length;
    const subtitleFile = audioData.subtitle_file;
    const cues = subtitleFile
      ? await fetchSubtitleCues(subtitleFile, audioLengthMs, signal, label)
      : [];

    if (!subtitleFile) {
      console.warn("[minimax] response had no subtitle_file", { label });
    }

    console.info("[minimax] segment ready", {
      label,
      audioLengthMs,
      cueCount: cues.length,
    });

    return { audioHex: audio, cues };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    console.error(`[minimax] fetchSpeechSegment failed (${label}):`, err);
    throw err;
  }
}
