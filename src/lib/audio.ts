/**
 * Client-side audio utilities: hex conversion, shared AudioContext, duration checks.
 */

"use client";

import { estimateMp3DurationSec, hexByteLength } from "@/lib/mp3";

let sharedAudioContext: AudioContext | null = null;
let contextMonitored = false;

type SafariAudioSession = { type: string };

/**
 * Asks iOS to treat this page as media playback so a running Web Audio
 * graph can continue on the lock screen. Must run inside the play gesture.
 * No effect on browsers without Audio Session.
 */
export function enablePlaybackAudioSession(): void {
  if (typeof navigator === "undefined") return;
  const session = (navigator as Navigator & { audioSession?: SafariAudioSession }).audioSession;
  if (!session || session.type === "playback") return;
  session.type = "playback";
}

function monitorAudioContext(ctx: AudioContext): void {
  if (contextMonitored) return;
  contextMonitored = true;

  const resumeIfNeeded = () => {
    const state = ctx.state as string;
    if (state === "suspended" || state === "interrupted") {
      void ctx.resume().then(() => {
      });
    }
  };

  ctx.addEventListener("statechange", () => {
    resumeIfNeeded();
  });

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        resumeIfNeeded();
      }
    });
  }
}

/** Returns the app-wide singleton AudioContext (voice + ambient tracks). */
export function getSharedAudioContext(): AudioContext {
  if (!sharedAudioContext || sharedAudioContext.state === "closed") {
    sharedAudioContext = new AudioContext();
    contextMonitored = false;
    monitorAudioContext(sharedAudioContext);
  }
  return sharedAudioContext;
}

/** Resumes the shared AudioContext synchronously from a user gesture. */
export function resumeSharedAudioContext(): void {
  const ctx = getSharedAudioContext();
  if (ctx.state === "suspended" || (ctx.state as string) === "interrupted") {
    void ctx.resume().then(() => {
    });
  }
}

/**
 * Creates or resumes AudioContext inside a user-gesture handler (required on Safari).
 */
export function ensureAudioContextInUserGesture(): AudioContext {
  enablePlaybackAudioSession();
  const ctx = getSharedAudioContext();
  if (ctx.state === "suspended" || (ctx.state as string) === "interrupted") {
    void ctx.resume().then(() => {
    });
  }
  return ctx;
}

/**
 * Converts hex-encoded MP3 audio from MiniMax into a Blob object URL for playback.
 */
export function hexToObjectUrl(hexAudio: string): string {
  if (typeof hexAudio !== "string" || hexAudio.length === 0) {
    throw new Error("Audio generation failed");
  }
  const hexStr = hexAudio.replace(/^data:.*?;base64,/, "");
  const matches = hexStr.match(/[\da-f]{2}/gi);
  if (!matches || matches.length === 0) {
    throw new Error("Invalid hex audio data");
  }
  const bytes = new Uint8Array(matches.map((h) => parseInt(h, 16)));
  const blob = new Blob([bytes], { type: "audio/mpeg" });
  const url = URL.createObjectURL(blob);
  return url;
}

/**
 * Loads an object URL in a temporary Audio element and returns its duration.
 * Logs estimated vs actual for concatenation debugging.
 */
export function verifyObjectUrlDuration(
  url: string,
  estimatedSec?: number,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    const cleanup = () => {
      audio.removeEventListener("loadedmetadata", onReady);
      audio.removeEventListener("error", onError);
      audio.src = "";
    };
    const onReady = () => {
      const duration = audio.duration;
      if (estimatedSec !== undefined && Number.isFinite(duration)) {
        const delta = Math.abs(duration - estimatedSec);
        if (delta > estimatedSec * 0.15) {
          console.warn("[audio] duration mismatch — possible MP3 frame boundary issue");
        }
      }
      cleanup();
      resolve(duration);
    };
    const onError = () => {
      cleanup();
      reject(new Error("Failed to load audio for duration check"));
    };

    audio.addEventListener("loadedmetadata", onReady);
    audio.addEventListener("error", onError);
    audio.src = url;
    audio.load();
  });
}

/** Estimates MP3 duration from hex before creating an object URL. */
export function estimateHexAudioDuration(hex: string): number {
  return estimateMp3DurationSec(hexByteLength(hex));
}

/** Decodes hex-encoded MP3 into an AudioBuffer. Each segment is decoded on its own. */
export async function decodeHexAudio(
  hexAudio: string,
  ctx: AudioContext = getSharedAudioContext(),
): Promise<AudioBuffer> {
  if (typeof hexAudio !== "string" || hexAudio.length === 0) {
    throw new Error("Audio generation failed");
  }
  const hexStr = hexAudio.replace(/^data:.*?;base64,/, "").replace(/\s/g, "");
  if (hexStr.length < 2 || hexStr.length % 2 !== 0 || !/^[\da-f]+$/i.test(hexStr)) {
    throw new Error("Invalid hex audio data");
  }

  const bytes = new Uint8Array(hexStr.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hexStr.slice(i * 2, i * 2 + 2), 16);
  }

  return ctx.decodeAudioData(bytes.buffer.slice(0));
}

/**
 * Concatenates decoded segments in order.
 * PCM concat keeps every segment's samples, which raw MP3 splicing does not.
 */
export function concatAudioBuffers(ctx: AudioContext, buffers: AudioBuffer[]): AudioBuffer {
  if (buffers.length === 0) {
    throw new Error("No audio buffers to concatenate");
  }
  if (buffers.length === 1) return buffers[0];

  const { sampleRate, numberOfChannels } = buffers[0];
  let length = 0;
  for (const buffer of buffers) {
    if (buffer.sampleRate !== sampleRate || buffer.numberOfChannels !== numberOfChannels) {
      throw new Error("Audio segment format mismatch");
    }
    length += buffer.length;
  }

  const output = ctx.createBuffer(numberOfChannels, length, sampleRate);
  for (let channel = 0; channel < numberOfChannels; channel++) {
    const dest = output.getChannelData(channel);
    let offset = 0;
    for (const buffer of buffers) {
      dest.set(buffer.getChannelData(channel), offset);
      offset += buffer.length;
    }
  }

  return output;
}

/**
 * Decodes each voice segment only after its hex payload is confirmed to be a string.
 */
export async function prepareVoiceBuffers(
  segments: Array<{ audio_hex?: unknown }>,
  ctx: AudioContext = getSharedAudioContext(),
): Promise<{ buffer: AudioBuffer; segmentDurations: number[] }> {
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new Error("Audio generation failed");
  }

  const buffers = await Promise.all(
    segments.map((segment) => {
      const hex = segment?.audio_hex;
      if (typeof hex !== "string" || hex.length === 0) {
        throw new Error("Audio generation failed");
      }
      return decodeHexAudio(hex, ctx);
    }),
  );
  return {
    buffer: concatAudioBuffers(ctx, buffers),
    segmentDurations: buffers.map((buffer) => buffer.duration),
  };
}

/** Fetches a URL and decodes it for BufferSource playback (Safari-safe). */
export async function fetchAndDecodeAudioBuffer(
  url: string,
  ctx: AudioContext = getSharedAudioContext(),
): Promise<AudioBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch audio ${url}: HTTP ${response.status}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const buffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
  return buffer;
}
