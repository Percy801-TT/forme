"use client";

import type { GenerateResponse } from "@/app/api/generate/route";
import type { ValidateResponse } from "@/app/api/validate/route";
import { prepareVoiceBuffers } from "@/lib/audio";
import { TEN_MINUTE_AUDIO_RANGE_SEC, type MeditationDuration } from "@/lib/prompts";

export type GenerationDraft = {
  input: string;
  duration: MeditationDuration;
  categoryId: string | null;
  sceneId: string | null;
  voice: string;
  music: string;
};

export type PlaybackHandoff = {
  result: GenerateResponse;
  voiceBuffer: AudioBuffer;
  voiceSegmentDurations: number[];
  duration: MeditationDuration;
  librarySession: {
    id: string;
    saved: boolean;
    downloaded: boolean;
    position: number;
  } | null;
};

export type GenerationJob = {
  status: "idle" | "running" | "failed" | "done";
  progress: number;
  failureMessage: string | null;
  playback: PlaybackHandoff | null;
};

const SERVER_JOB: GenerationJob = {
  status: "idle",
  progress: 0,
  failureMessage: null,
  playback: null,
};

let job: GenerationJob = SERVER_JOB;
let draft: GenerationDraft | null = null;
let runId = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeGeneration(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getGenerationJob(): GenerationJob {
  return job;
}

export function getServerGenerationJob(): GenerationJob {
  return SERVER_JOB;
}

/** Drops an in-memory job. A refresh already starts from idle. */
export function clearGeneration(): void {
  runId += 1;
  draft = null;
  job = SERVER_JOB;
  emit();
}

export function startGeneration(next: GenerationDraft): void {
  if (job.status === "running") return;
  draft = next;
  void execute();
}

export function retryGeneration(): void {
  if (!draft || job.status === "running") return;
  void execute();
}

function userFacingGenerateError(err: unknown): string {
  const message = err instanceof Error ? err.message : "";
  if (/^Please |^Validate |^Duration |^Input |^Generation failed \(HTTP|trial has ended|Subscribe to keep going|Couldn't check your plan/i.test(message)) {
    return message;
  }
  if (/script is empty|script was empty/i.test(message)) {
    return "Meditation script was empty. Please try again.";
  }
  if (
    /unavailable|OPENAI|MiniMax|quota|rate limit|fetch failed|failed to fetch|network|timeout|ECONN|502|503|504/i.test(
      message,
    )
  ) {
    return "The meditation service is temporarily unavailable. Please try again later.";
  }
  return "Audio generation failed. Please try again.";
}

function parseSSEChunk(
  buffer: string,
): { events: Array<{ event: string; data: string }>; rest: string } {
  const events: Array<{ event: string; data: string }> = [];
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";

  for (const part of parts) {
    if (!part.trim()) continue;

    let event = "message";
    let data = "";

    for (const line of part.split("\n")) {
      if (line.startsWith("event: ")) {
        event = line.slice(7);
      } else if (line.startsWith("data: ")) {
        data = line.slice(6);
      }
    }

    if (data) {
      events.push({ event, data });
    }
  }

  return { events, rest };
}

async function consumeGenerateStream(
  response: Response,
  onProgress: (progress: number) => void,
): Promise<GenerateResponse> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("No response stream");
  }

  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseSSEChunk(buffer);
    buffer = rest;

    for (const { event, data } of events) {
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(data) as Record<string, unknown>;
      } catch (err) {
        console.error("[generate] SSE JSON parse failed:", err, { event, data });
        throw new Error("Invalid generation stream payload");
      }

      if (event === "progress" && typeof payload.progress === "number") {
        onProgress(payload.progress);
      } else if (event === "complete") {
        onProgress(100);
        return payload as unknown as GenerateResponse;
      } else if (event === "error") {
        const message = typeof payload.error === "string" ? payload.error : "Generation failed";
        console.error("[generate] SSE error event:", message, payload);
        throw new Error(message);
      }
    }
  }

  throw new Error("Generation stream ended unexpectedly");
}

async function execute(): Promise<void> {
  const current = draft;
  if (!current) return;
  const id = ++runId;
  const trimmed = current.input.trim();
  if (trimmed.length <= 2) return;

  job = { status: "running", progress: 0, failureMessage: null, playback: null };
  emit();

  const report = (progress: number) => {
    if (id !== runId) return;
    job = { ...job, progress };
    emit();
  };

  try {
    let validateRes: Response;
    try {
      validateRes = await fetch("/api/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: trimmed }),
      });
    } catch (err) {
      console.error("[generate] validate fetch failed:", err);
      throw new Error(
        err instanceof Error ? `Validate request failed: ${err.message}` : "Validate request failed",
      );
    }

    let validateData: ValidateResponse;
    try {
      validateData = (await validateRes.json()) as ValidateResponse;
    } catch (err) {
      console.error("[generate] validate JSON parse failed:", err, { status: validateRes.status });
      throw new Error("Validate response was invalid");
    }

    if (!validateData.valid) {
      console.error("[generate] input rejected:", validateData.reason);
      if (id !== runId) return;
      job = { status: "failed", progress: 0, failureMessage: null, playback: null };
      emit();
      return;
    }

    let generateRes: Response;
    try {
      generateRes = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: trimmed,
          duration: current.duration,
          voiceId: current.voice,
          musicId: current.music,
          categoryId: current.categoryId,
          sceneId: current.sceneId,
        }),
      });
    } catch (err) {
      console.error("[generate] generate fetch failed:", err);
      throw new Error(
        err instanceof Error ? `Generate request failed: ${err.message}` : "Generate request failed",
      );
    }

    if (!generateRes.ok) {
      let errMessage = `Generation failed (HTTP ${generateRes.status})`;
      try {
        const errBody = (await generateRes.json()) as { error?: string };
        if (errBody.error) errMessage = errBody.error;
      } catch (parseErr) {
        console.error("[generate] failed to parse error body:", parseErr);
      }
      console.error("[generate] non-OK response:", { status: generateRes.status, message: errMessage });
      throw new Error(errMessage);
    }

    const generateData = await consumeGenerateStream(generateRes, report);
    if (typeof generateData.script !== "string" || generateData.script.trim().length === 0) {
      throw new Error("Meditation script is empty");
    }
    if (!generateData.segments?.length) {
      throw new Error("Audio generation failed");
    }

    const prepared = await prepareVoiceBuffers(generateData.segments);
    if (generateData.duration === 10) {
      const seconds = prepared.buffer.duration;
      const { min, max } = TEN_MINUTE_AUDIO_RANGE_SEC;
      if (seconds < min || seconds > max) {
        console.warn("[generate] 10-minute voice outside 8–13 min:", seconds);
      }
    }

    if (id !== runId) return;
    job = {
      status: "done",
      progress: 100,
      failureMessage: null,
      playback: {
        result: generateData,
        voiceBuffer: prepared.buffer,
        voiceSegmentDurations: prepared.segmentDurations,
        duration: current.duration,
        librarySession: generateData.session_id
          ? { id: generateData.session_id, saved: false, downloaded: false, position: 0 }
          : null,
      },
    };
    emit();
  } catch (err) {
    console.error("[generate] runGenerate error:", err);
    if (id !== runId) return;
    const facing = userFacingGenerateError(err);
    console.error("[generate] facing:", facing);
    job = { status: "failed", progress: job.progress, failureMessage: facing, playback: null };
    emit();
  }
}
