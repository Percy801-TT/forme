/**
 * For Me session screen at /input — scene, writing, generation, and listening.
 * Guests are sent to /login.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { GenerateResponse } from "@/app/api/generate/route";
import type { ValidateResponse } from "@/app/api/validate/route";
import { AppToast } from "@/components/app-toast";
import { WelcomeToast } from "@/components/welcome-toast";
import { useAuth } from "@/lib/auth-context";
import { ensureAudioContextInUserGesture, fetchAndDecodeAudioBuffer, getSharedAudioContext, prepareVoiceBuffers } from "@/lib/audio";
import {
  guardAmbientPosition,
  guardPlaybackPosition,
  voicePositionOnForeground,
  type BackgroundSnapshot,
} from "@/lib/playback-resume";
import {
  activateMediaSession,
  bindMediaSessionHandlers,
  clearMediaSession,
  setMediaSessionPlaybackState,
  updateMediaSessionPosition,
} from "@/lib/mediaSession";
import { getCurrentLyricLineIndex, lyricLinesFromSegmentCues, parseScriptIntoLyricLines } from "@/lib/script";
import { TEN_MINUTE_AUDIO_RANGE_SEC, type MeditationDuration } from "@/lib/prompts";
import { AppTabs } from "@/components/app-tabs";
import { cacheSessionAudio, dropCachedAudio } from "@/components/audio-cache";
import { SessionHome, type RecentSession } from "@/components/session-home";
import { readSessionList, writeSessionList, type CachedSessionList } from "@/lib/session-list-cache";
import styles from "./flow.module.css";

const DEFAULT_SOUNDSCAPE = "/soundscapes/miromaxmusic-a-meditations-462553-32k-loop.mp3";
const VOICE_VOLUME = 1.0;
const AMBIENT_VOLUME = 0.25;
const VOICE_INTRO_DELAY_SEC = 5;
const FINAL_FADE_OUT_SEC = 8;
const NATURAL_END_MARGIN_SEC = 0.35;
const PLAYBACK_MARKER_KEY = "forme-playback-active";

interface PlaybackSnapshot {
  sessionId: number;
  voice: number;
  ambient: number;
  playing: boolean;
  ended: boolean;
}

/** Survives a player remount in the same page load. A full reload clears it. */
let playbackSnapshot: PlaybackSnapshot | null = null;

function matchingPlaybackSnapshot(sessionId: number): PlaybackSnapshot | null {
  if (!playbackSnapshot || playbackSnapshot.ended || playbackSnapshot.sessionId !== sessionId) {
    return null;
  }
  return playbackSnapshot;
}

function discardPlaybackSnapshot(): void {
  playbackSnapshot = null;
  try {
    sessionStorage.removeItem(PLAYBACK_MARKER_KEY);
  } catch {
    // sessionStorage can be unavailable in private mode
  }
}

function markPlaybackActive(): void {
  try {
    sessionStorage.setItem(PLAYBACK_MARKER_KEY, "1");
  } catch {
    // ignore
  }
}

type FlowStep = "index" | "generating" | "listening";

interface MeditationPlayerProps {
  script: string;
  segments: GenerateResponse["segments"];
  voiceBuffer: AudioBuffer;
  segmentDurations: number[];
  ambientUrl: string;
  playbackSessionId: number;
  lines: string[];
  meta: string;
  title: string | null;
  onAnother: () => void;
  initialPositionSec?: number;
  saved?: boolean;
  downloaded?: boolean;
  onPosition?: (seconds: number) => void;
  onToggleSaved?: () => void;
  onToggleDownload?: () => void;
  onShare?: () => void;
}

/** Maps generation failures to copy the listener can act on. */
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

/**
 * Formats seconds as mm:ss for the player time display.
 */
function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function recentDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes > 0 ? `${minutes} min` : "";
}

/**
 * Dual-track meditation player with voice playback and ambient bed.
 */
function MeditationPlayer({
  script,
  segments,
  voiceBuffer,
  segmentDurations: initialSegmentDurations,
  ambientUrl,
  playbackSessionId,
  lines,
  meta,
  title,
  onAnother,
  initialPositionSec = 0,
  saved = false,
  downloaded = false,
  onPosition,
  onToggleSaved,
  onToggleDownload,
  onShare,
}: MeditationPlayerProps) {
  const voiceBufferRef = useRef<AudioBuffer | null>(voiceBuffer);
  const voiceSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const voiceGainRef = useRef<GainNode | null>(null);
  const voiceScheduledAtRef = useRef(0);
  const voiceOffsetRef = useRef(
    matchingPlaybackSnapshot(playbackSessionId)?.voice ?? initialPositionSec,
  );
  const ambientBufferRef = useRef<AudioBuffer | null>(null);
  const ambientSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const ambientGainRef = useRef<GainNode | null>(null);
  const ambientScheduledAtRef = useRef(0);
  const ambientOffsetRef = useRef(matchingPlaybackSnapshot(playbackSessionId)?.ambient ?? 0);
  const audioGraphReadyRef = useRef(false);
  const playbackSessionRef = useRef(0);
  const isSeekingRef = useRef(false);
  const fadeOutTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFadingOutRef = useRef(false);
  const isPlayingRef = useRef(false);
  const lastVoicePositionRef = useRef(
    matchingPlaybackSnapshot(playbackSessionId)?.voice ?? initialPositionSec,
  );
  const lastAmbientPositionRef = useRef(matchingPlaybackSnapshot(playbackSessionId)?.ambient ?? 0);
  const lockSuspendedRef = useRef(matchingPlaybackSnapshot(playbackSessionId)?.playing ?? false);
  const backgroundSnapshotRef = useRef<BackgroundSnapshot | null>(null);
  const reconcilingRef = useRef(false);
  const lastContinueAtRef = useRef(0);
  const discardSnapshotRef = useRef(false);
  const playbackEndedRef = useRef(false);
  const playbackSessionIdRef = useRef(playbackSessionId);
  const suspendForBackgroundRef = useRef<() => void>(() => {});
  const reconcilePlaybackRef = useRef<() => void>(() => {});
  const startPlaybackRef = useRef<() => void>(() => {});
  const resumePlaybackRef = useRef<() => void>(() => {});
  const pausePlaybackRef = useRef<() => void>(() => {});

  const restored = matchingPlaybackSnapshot(playbackSessionId);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(() => {
    const duration = voiceBuffer.duration;
    if (!restored || duration <= 0) return 0;
    return restored.voice / duration;
  });
  const [currentTime, setCurrentTime] = useState(() => restored?.voice ?? initialPositionSec);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  useEffect(() => {
    if (!onPosition) return;
    const timer = window.setInterval(() => {
      onPosition(currentTimeRef.current);
    }, 5000);
    return () => {
      window.clearInterval(timer);
      onPosition(currentTimeRef.current);
    };
  }, [onPosition]);
  const [ambientReady, setAmbientReady] = useState(false);
  const totalDuration = voiceBuffer.duration;
  const segmentDurations = initialSegmentDurations;

  const lyricLines = useMemo(() => {
    if (typeof script !== "string" || script.trim().length === 0) return [];
    const hasCues =
      segments.length > 0 &&
      segments.every((segment) => Array.isArray(segment.cues) && segment.cues.length > 0);
    if (hasCues && segmentDurations.length === segments.length) {
      return lyricLinesFromSegmentCues(segments, segmentDurations);
    }
    if (!hasCues && totalDuration > 0) {
      return parseScriptIntoLyricLines(script, totalDuration);
    }
    return [];
  }, [script, segments, segmentDurations, totalDuration]);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const viewportRef = useRef<HTMLDivElement>(null);
  const scrollInnerRef = useRef<HTMLDivElement>(null);

  const currentLineIndex = useMemo(
    () => getCurrentLyricLineIndex(currentTime, lyricLines),
    [currentTime, lyricLines],
  );

  useEffect(() => {
    const line = lineRefs.current[currentLineIndex];
    const viewport = viewportRef.current;
    const scrollInner = scrollInnerRef.current;
    if (!line || !viewport || !scrollInner) return;

    const lineCenter = line.offsetTop + line.offsetHeight / 2;
    const viewportCenter = viewport.clientHeight / 2;
    scrollInner.style.transform = `translateY(${viewportCenter - lineCenter}px)`;
  }, [currentLineIndex, lyricLines]);

  const stopBufferSource = useCallback((sourceRef: React.MutableRefObject<AudioBufferSourceNode | null>) => {
    const source = sourceRef.current;
    if (!source) return;
    try {
      source.onended = null;
      source.stop();
    } catch {
      // already stopped
    }
    try {
      source.disconnect();
    } catch {
      // disconnected
    }
    sourceRef.current = null;
  }, []);

  const stopVoiceSource = useCallback(() => {
    stopBufferSource(voiceSourceRef);
  }, [stopBufferSource]);

  const stopAmbientSource = useCallback(() => {
    stopBufferSource(ambientSourceRef);
  }, [stopBufferSource]);

  const getVoicePlaybackTime = useCallback((): number => {
    const buffer = voiceBufferRef.current;
    if (!buffer) return voiceOffsetRef.current;

    const ctx = getSharedAudioContext();
    const scheduledAt = voiceScheduledAtRef.current;
    if (!voiceSourceRef.current || ctx.currentTime < scheduledAt) {
      return voiceOffsetRef.current;
    }

    const elapsed = ctx.currentTime - scheduledAt + voiceOffsetRef.current;
    return Math.min(Math.max(0, elapsed), buffer.duration);
  }, []);

  const getAmbientPlaybackTime = useCallback((): number => {
    const buffer = ambientBufferRef.current;
    if (!buffer) return ambientOffsetRef.current;

    const ctx = getSharedAudioContext();
    const scheduledAt = ambientScheduledAtRef.current;
    if (!ambientSourceRef.current || ctx.currentTime < scheduledAt) {
      return ambientOffsetRef.current;
    }

    const elapsed = ctx.currentTime - scheduledAt + ambientOffsetRef.current;
    return buffer.duration > 0 ? elapsed % buffer.duration : 0;
  }, []);

  const ensureAudioGraph = useCallback((): boolean => {
    if (!audioGraphReadyRef.current) {
      const ctx = getSharedAudioContext();

      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(VOICE_VOLUME, ctx.currentTime);
      voiceGain.connect(ctx.destination);
      voiceGainRef.current = voiceGain;

      const ambientGain = ctx.createGain();
      ambientGain.gain.setValueAtTime(0, ctx.currentTime);
      ambientGain.connect(ctx.destination);
      ambientGainRef.current = ambientGain;

      audioGraphReadyRef.current = true;
    }

    return voiceGainRef.current !== null && ambientGainRef.current !== null;
  }, []);

  const scheduleAmbientBufferInGesture = useCallback(
    (bufferOffsetSec: number, label: string) => {
      const ctx = getSharedAudioContext();
      const buffer = ambientBufferRef.current;
      const gain = ambientGainRef.current;


      if (!buffer || !gain) {
        console.warn("[player] ambient buffer or gain not ready");
        return;
      }

      stopAmbientSource();

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);

      const startAt = ctx.currentTime;
      const offset = buffer.duration > 0 ? bufferOffsetSec % buffer.duration : 0;

      source.start(startAt, offset);
      ambientSourceRef.current = source;
      ambientScheduledAtRef.current = startAt;
      ambientOffsetRef.current = offset;

    },
    [stopAmbientSource],
  );

  const scheduleVoiceBufferInGesture = useCallback(
    (bufferOffsetSec: number, introElapsedSec: number, label: string) => {
      const ctx = getSharedAudioContext();
      const buffer = voiceBufferRef.current;
      const gain = voiceGainRef.current;


      if (!buffer || !gain) {
        console.warn("[player] voice buffer or gain not ready");
        return;
      }

      stopVoiceSource();

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);

      const introRemaining = Math.max(0, VOICE_INTRO_DELAY_SEC - introElapsedSec);
      const startAt = ctx.currentTime + introRemaining;
      const offset = Math.min(Math.max(0, bufferOffsetSec), buffer.duration);

      source.onended = () => {
        if (voiceSourceRef.current === source) voiceSourceRef.current = null;
        if (isFadingOutRef.current) return;

        const elapsed = ctx.currentTime - voiceScheduledAtRef.current + voiceOffsetRef.current;
        const remembered = lastVoicePositionRef.current;
        const plausibleElapsed =
          Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= buffer.duration + 1;
        const naturalEnd =
          buffer.duration > 0 &&
          plausibleElapsed &&
          elapsed >= buffer.duration - NATURAL_END_MARGIN_SEC &&
          remembered >= buffer.duration - 2;

        // A lock-screen interruption also fires onended. That is not the end of the meditation.
        if (!naturalEnd) {
          const kept = guardPlaybackPosition(
            plausibleElapsed ? elapsed : remembered,
            remembered,
            buffer.duration,
          );
          voiceOffsetRef.current = kept;
          lastVoicePositionRef.current = kept;
          lockSuspendedRef.current = true;
          if (document.visibilityState === "visible") {
            reconcilePlaybackRef.current();
          }
          return;
        }

        handleFinalFadeOutRef.current();
      };

      source.start(startAt, offset);
      voiceSourceRef.current = source;
      voiceScheduledAtRef.current = startAt;
      voiceOffsetRef.current = offset;

    },
    [stopVoiceSource],
  );

  const handleFinalFadeOutRef = useRef<() => void>(() => {});

  const syncMediaSessionPlaying = useCallback(() => {
    activateMediaSession();
    setMediaSessionPlaybackState("playing");
  }, []);

  const syncMediaSessionPaused = useCallback(() => {
    setMediaSessionPlaybackState("paused");
  }, []);

  const cancelAmbientGainSchedule = useCallback(() => {
    const ctx = getSharedAudioContext();
    const gain = ambientGainRef.current;
    if (!gain) return;
    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
  }, []);

  const scheduleAmbientFadeIn = useCallback((elapsedSeconds: number) => {
    const ctx = getSharedAudioContext();
    const gain = ambientGainRef.current;
    if (!gain) return;

    const introRemaining = Math.max(0, VOICE_INTRO_DELAY_SEC - elapsedSeconds);

    gain.gain.cancelScheduledValues(ctx.currentTime);
    if (introRemaining <= 0) {
      gain.gain.setValueAtTime(AMBIENT_VOLUME, ctx.currentTime);
    } else {
      const startLevel = Math.min(
        AMBIENT_VOLUME,
        (elapsedSeconds / VOICE_INTRO_DELAY_SEC) * AMBIENT_VOLUME,
      );
      gain.gain.setValueAtTime(startLevel, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(AMBIENT_VOLUME, ctx.currentTime + introRemaining);
    }
  }, []);

  useEffect(() => {
    voiceBufferRef.current = voiceBuffer;
  }, [voiceBuffer]);

  useEffect(() => {
    if (!ambientUrl) return;

    let cancelled = false;
    const ctx = getSharedAudioContext();

    void fetchAndDecodeAudioBuffer(ambientUrl, ctx)
      .then((buffer) => {
        if (cancelled) return;
        ambientBufferRef.current = buffer;
        setAmbientReady(true);
      })
      .catch((err) => {
        console.error("[player] ambient AudioBuffer decode failed:", err);
      });

    return () => {
      cancelled = true;
    };
  }, [ambientUrl]);

  const clearScheduledPlayback = useCallback(() => {
    if (fadeOutTimeoutRef.current) {
      clearTimeout(fadeOutTimeoutRef.current);
      fadeOutTimeoutRef.current = null;
    }
    isFadingOutRef.current = false;
    stopVoiceSource();
    stopAmbientSource();
    cancelAmbientGainSchedule();
  }, [cancelAmbientGainSchedule, stopAmbientSource, stopVoiceSource]);

  const publishPlaybackUi = useCallback((voiceTime: number, playing: boolean) => {
    const duration = voiceBufferRef.current?.duration ?? totalDuration;
    isPlayingRef.current = playing;
    setIsPlaying(playing);
    if (playing) {
      syncMediaSessionPlaying();
      markPlaybackActive();
    } else {
      syncMediaSessionPaused();
    }
    if (duration > 0 && Number.isFinite(duration) && Number.isFinite(voiceTime)) {
      const clamped = Math.min(Math.max(0, voiceTime), duration);
      setCurrentTime(clamped);
      setProgress(clamped / duration);
      updateMediaSessionPosition(duration, clamped, playing ? 1 : 0);
    }
  }, [syncMediaSessionPaused, syncMediaSessionPlaying, totalDuration]);

  const rememberBackgroundSnapshot = useCallback((contextPaused: boolean) => {
    const duration = voiceBufferRef.current?.duration ?? 0;
    const liveVoice = voiceSourceRef.current ? getVoicePlaybackTime() : voiceOffsetRef.current;
    const voice = guardPlaybackPosition(liveVoice, lastVoicePositionRef.current, duration);
    const ambientDuration = ambientBufferRef.current?.duration ?? 0;
    const liveAmbient = ambientSourceRef.current ? getAmbientPlaybackTime() : ambientOffsetRef.current;
    const ambient = guardAmbientPosition(liveAmbient, lastAmbientPositionRef.current, ambientDuration);
    lastVoicePositionRef.current = voice;
    lastAmbientPositionRef.current = ambient;
    if (!voiceSourceRef.current) voiceOffsetRef.current = voice;
    if (!ambientSourceRef.current) ambientOffsetRef.current = ambient;
    backgroundSnapshotRef.current = {
      voice,
      ambient,
      wallMs: performance.now(),
      contextTime: getSharedAudioContext().currentTime,
      contextPaused,
    };
  }, [getAmbientPlaybackTime, getVoicePlaybackTime]);

  const foregroundPosition = useCallback(() => {
    const duration = voiceBufferRef.current?.duration ?? 0;
    const live = voiceSourceRef.current
      ? getVoicePlaybackTime()
      : Math.max(voiceOffsetRef.current, lastVoicePositionRef.current);
    const voice = voicePositionOnForeground({
      live,
      remembered: lastVoicePositionRef.current,
      duration,
      sourceAlive: voiceSourceRef.current !== null,
      snapshot: backgroundSnapshotRef.current,
      nowWallMs: performance.now(),
      contextTime: getSharedAudioContext().currentTime,
    });
    const snap = backgroundSnapshotRef.current;
    const added = snap && !snap.contextPaused ? Math.max(0, voice - snap.voice) : 0;
    const ambientDuration = ambientBufferRef.current?.duration ?? 0;
    const liveAmbient = ambientSourceRef.current ? getAmbientPlaybackTime() : lastAmbientPositionRef.current;
    let ambient = guardAmbientPosition(liveAmbient, lastAmbientPositionRef.current, ambientDuration);
    if (added > 0.5 && snap) {
      const advanced = snap.ambient + added;
      ambient = ambientDuration > 0 ? advanced % ambientDuration : advanced;
    }
    return { voice, ambient };
  }, [getAmbientPlaybackTime, getVoicePlaybackTime]);

  const continueFromPosition = useCallback((voice: number, ambient: number): boolean => {
    const buffer = voiceBufferRef.current;
    if (!buffer || !ambientBufferRef.current) return false;
    if (!ensureAudioGraph()) return false;
    if (buffer.duration > 0 && voice >= buffer.duration - NATURAL_END_MARGIN_SEC) {
      handleFinalFadeOutRef.current();
      return false;
    }

    const voiceInIntro = voice < 0.05;
    const introElapsed = voiceInIntro ? ambient : VOICE_INTRO_DELAY_SEC;
    voiceOffsetRef.current = voice;
    lastVoicePositionRef.current = voice;
    ambientOffsetRef.current = ambient;
    lastAmbientPositionRef.current = ambient;
    lockSuspendedRef.current = false;
    playbackEndedRef.current = false;

    scheduleAmbientBufferInGesture(ambient, "continue");
    scheduleAmbientFadeIn(introElapsed);
    if (voiceInIntro) {
      scheduleVoiceBufferInGesture(0, introElapsed, "continue-intro");
    } else {
      scheduleVoiceBufferInGesture(voice, VOICE_INTRO_DELAY_SEC, "continue");
    }

    publishPlaybackUi(voice, true);
    return true;
  }, [
    ensureAudioGraph,
    publishPlaybackUi,
    scheduleAmbientBufferInGesture,
    scheduleAmbientFadeIn,
    scheduleVoiceBufferInGesture,
  ]);

  const showPausedAt = useCallback((voice: number, ambient: number) => {
    voiceOffsetRef.current = voice;
    lastVoicePositionRef.current = voice;
    ambientOffsetRef.current = ambient;
    lastAmbientPositionRef.current = ambient;
    lockSuspendedRef.current = true;
    if (voiceSourceRef.current) stopVoiceSource();
    if (ambientSourceRef.current) stopAmbientSource();
    publishPlaybackUi(voice, false);
  }, [publishPlaybackUi, stopAmbientSource, stopVoiceSource]);

  /**
   * Page is visible again. If the buffers are still sounding, only correct the UI.
   * If the system stopped them and the context is still running, continue from the
   * saved position. Otherwise show paused at that position and wait for a tap.
   */
  const reconcilePlayback = useCallback(() => {
    if (isFadingOutRef.current || playbackEndedRef.current || reconcilingRef.current) return;
    reconcilingRef.current = true;
    try {
      const duration = voiceBufferRef.current?.duration ?? 0;
      const state = getSharedAudioContext().state as string;
      const sourceAlive = voiceSourceRef.current !== null;
      const userWantsPlayback = isPlayingRef.current || lockSuspendedRef.current;
      const { voice, ambient } = foregroundPosition();

      if (
        userWantsPlayback &&
        !sourceAlive &&
        duration > 0 &&
        voice >= duration - NATURAL_END_MARGIN_SEC
      ) {
        backgroundSnapshotRef.current = null;
        handleFinalFadeOutRef.current();
        return;
      }

      if (sourceAlive && state === "running") {
        const live = getVoicePlaybackTime();
        const drifted = userWantsPlayback && voice > live + 1.25;
        if (drifted) {
          if (performance.now() - lastContinueAtRef.current < 1500) {
            showPausedAt(voice, ambient);
          } else {
            lastContinueAtRef.current = performance.now();
            continueFromPosition(voice, ambient);
          }
        } else {
          lastVoicePositionRef.current = live;
          lastAmbientPositionRef.current = ambientSourceRef.current
            ? getAmbientPlaybackTime()
            : ambient;
          lockSuspendedRef.current = false;
          publishPlaybackUi(live, true);
        }
        backgroundSnapshotRef.current = null;
        return;
      }

      if (!userWantsPlayback) {
        const pausedVoice = guardPlaybackPosition(
          sourceAlive ? getVoicePlaybackTime() : voiceOffsetRef.current,
          lastVoicePositionRef.current,
          duration,
        );
        voiceOffsetRef.current = pausedVoice;
        lastVoicePositionRef.current = pausedVoice;
        publishPlaybackUi(pausedVoice, false);
        lockSuspendedRef.current = false;
        backgroundSnapshotRef.current = null;
        return;
      }

      if (state === "running") {
        if (performance.now() - lastContinueAtRef.current < 1500) {
          showPausedAt(voice, ambient);
        } else {
          lastContinueAtRef.current = performance.now();
          continueFromPosition(voice, ambient);
        }
        backgroundSnapshotRef.current = null;
        return;
      }

      showPausedAt(voice, ambient);
      backgroundSnapshotRef.current = null;
    } finally {
      reconcilingRef.current = false;
    }
  }, [
    continueFromPosition,
    foregroundPosition,
    getAmbientPlaybackTime,
    getVoicePlaybackTime,
    publishPlaybackUi,
    showPausedAt,
  ]);

  const notePageHidden = useCallback(() => {
    if (isFadingOutRef.current || playbackEndedRef.current) return;
    const state = getSharedAudioContext().state as string;
    const contextPaused = state === "interrupted" || state === "suspended";
    rememberBackgroundSnapshot(contextPaused);
    if (contextPaused && (isPlayingRef.current || lockSuspendedRef.current)) {
      lockSuspendedRef.current = true;
    }
  }, [rememberBackgroundSnapshot]);

  const finishPlaybackAfterFadeOut = useCallback(() => {
    const ctx = getSharedAudioContext();
    const gain = ambientGainRef.current;

    stopAmbientSource();
    if (gain) {
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(0, ctx.currentTime);
    }

    playbackEndedRef.current = true;
    discardPlaybackSnapshot();
    backgroundSnapshotRef.current = null;
    voiceOffsetRef.current = 0;
    voiceScheduledAtRef.current = 0;
    ambientOffsetRef.current = 0;
    ambientScheduledAtRef.current = 0;
    lastVoicePositionRef.current = 0;
    lastAmbientPositionRef.current = 0;
    lockSuspendedRef.current = false;
    isPlayingRef.current = false;
    isFadingOutRef.current = false;
    fadeOutTimeoutRef.current = null;
    setIsPlaying(false);
    syncMediaSessionPaused();
    setProgress(0);
    setCurrentTime(0);
  }, [stopAmbientSource, syncMediaSessionPaused]);

  const handleFinalFadeOut = useCallback(() => {
    if (isFadingOutRef.current) return;

    const ctx = getSharedAudioContext();
    const gain = ambientGainRef.current;
    const buffer = voiceBufferRef.current;
    if (!gain) return;

    isFadingOutRef.current = true;
    playbackEndedRef.current = true;
    discardPlaybackSnapshot();

    const duration = buffer?.duration ?? totalDuration;
    if (duration > 0 && Number.isFinite(duration)) {
      voiceOffsetRef.current = duration;
      setCurrentTime(duration);
      setProgress(1);
      updateMediaSessionPosition(duration, duration);
    }

    stopVoiceSource();

    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0, ctx.currentTime + FINAL_FADE_OUT_SEC);

    fadeOutTimeoutRef.current = setTimeout(() => {
      finishPlaybackAfterFadeOut();
    }, FINAL_FADE_OUT_SEC * 1000);
  }, [finishPlaybackAfterFadeOut, stopVoiceSource, totalDuration]);

  useEffect(() => {
    // onended runs later, so it must call the newest fade-out handler.
    // eslint-disable-next-line react-hooks/immutability
    handleFinalFadeOutRef.current = handleFinalFadeOut;
  }, [handleFinalFadeOut]);

  const startPlayback = useCallback(() => {
    ensureAudioContextInUserGesture();
    if (!ensureAudioGraph()) return;

    if (!voiceBufferRef.current) {
      console.warn("[player] voice buffer not decoded yet");
      return;
    }
    if (!ambientBufferRef.current) {
      console.warn("[player] ambient buffer not decoded yet");
      return;
    }

    playbackSessionRef.current += 1;
    clearScheduledPlayback();
    isFadingOutRef.current = false;
    playbackEndedRef.current = false;
    lockSuspendedRef.current = false;
    backgroundSnapshotRef.current = null;

    setProgress(0);
    setCurrentTime(0);
    voiceOffsetRef.current = 0;
    ambientOffsetRef.current = 0;
    lastVoicePositionRef.current = 0;
    lastAmbientPositionRef.current = 0;
    isPlayingRef.current = true;
    markPlaybackActive();

    scheduleAmbientBufferInGesture(0, "start");
    scheduleAmbientFadeIn(0);
    scheduleVoiceBufferInGesture(0, 0, "start");

    syncMediaSessionPlaying();
    setIsPlaying(true);
  }, [
    clearScheduledPlayback,
    ensureAudioGraph,
    scheduleAmbientBufferInGesture,
    scheduleAmbientFadeIn,
    scheduleVoiceBufferInGesture,
    syncMediaSessionPlaying,
  ]);

  const pausePlayback = useCallback(() => {
    playbackSessionRef.current += 1;
    const duration = voiceBufferRef.current?.duration ?? 0;
    const { voice, ambient } = foregroundPosition();
    const voiceTime = guardPlaybackPosition(voice, lastVoicePositionRef.current, duration);
    const ambientTime = guardAmbientPosition(
      ambient,
      lastAmbientPositionRef.current,
      ambientBufferRef.current?.duration ?? 0,
    );
    voiceOffsetRef.current = voiceTime;
    ambientOffsetRef.current = ambientTime;
    lastVoicePositionRef.current = voiceTime;
    lastAmbientPositionRef.current = ambientTime;
    lockSuspendedRef.current = false;
    backgroundSnapshotRef.current = null;
    clearScheduledPlayback();
    publishPlaybackUi(voiceTime, false);
  }, [clearScheduledPlayback, foregroundPosition, publishPlaybackUi]);

  useEffect(() => {
    return () => {
      if (!discardSnapshotRef.current && !playbackEndedRef.current) {
        const duration = voiceBufferRef.current?.duration ?? 0;
        const voice = guardPlaybackPosition(
          lastVoicePositionRef.current,
          voiceOffsetRef.current,
          duration,
        );
        const ambient = guardAmbientPosition(
          lastAmbientPositionRef.current,
          ambientOffsetRef.current,
          ambientBufferRef.current?.duration ?? 0,
        );
        const playing = isPlayingRef.current || lockSuspendedRef.current;
        if (playing || voice > 0.2) {
          playbackSnapshot = {
            sessionId: playbackSessionIdRef.current,
            voice,
            ambient,
            playing,
            ended: false,
          };
        }
      }
      clearScheduledPlayback();
    };
  }, [clearScheduledPlayback]);

  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    const tick = () => {
      if (!isSeekingRef.current) {
        const duration = voiceBufferRef.current?.duration ?? totalDuration;
        if (duration > 0 && Number.isFinite(duration)) {
          if (isFadingOutRef.current) {
            setCurrentTime(duration);
            setProgress(1);
          } else {
            const sourceAlive = voiceSourceRef.current !== null;
            if (document.visibilityState === "hidden") {
              if (sourceAlive) {
                lastVoicePositionRef.current = guardPlaybackPosition(
                  getVoicePlaybackTime(),
                  lastVoicePositionRef.current,
                  duration,
                );
                lastAmbientPositionRef.current = guardAmbientPosition(
                  getAmbientPlaybackTime(),
                  lastAmbientPositionRef.current,
                  ambientBufferRef.current?.duration ?? 0,
                );
              }
              rafId = requestAnimationFrame(tick);
              return;
            }
            if (sourceAlive) {
              lastVoicePositionRef.current = getVoicePlaybackTime();
              lastAmbientPositionRef.current = getAmbientPlaybackTime();
            }
            const time = sourceAlive
              ? lastVoicePositionRef.current
              : Math.max(voiceOffsetRef.current, lastVoicePositionRef.current);
            setCurrentTime(time);
            setProgress(time / duration);
            if (isPlayingRef.current) {
              updateMediaSessionPosition(duration, time);
            }
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [getAmbientPlaybackTime, getVoicePlaybackTime, isPlaying, totalDuration]);

  const resumePlayback = useCallback(() => {
    ensureAudioContextInUserGesture();
    if (playbackEndedRef.current || isFadingOutRef.current) return;
    if (!ensureAudioGraph()) return;

    if (!voiceBufferRef.current || !ambientBufferRef.current) {
      console.warn("[player] audio buffers not decoded yet");
      return;
    }

    // Already sounding. A lock-screen play event must not rebuild the graph at offset 0.
    if (voiceSourceRef.current && isPlayingRef.current && !lockSuspendedRef.current) {
      publishPlaybackUi(getVoicePlaybackTime(), true);
      return;
    }

    const { voice, ambient } = foregroundPosition();
    const voiceTime = guardPlaybackPosition(
      Math.max(voice, lastVoicePositionRef.current),
      lastVoicePositionRef.current,
      voiceBufferRef.current.duration,
    );
    continueFromPosition(voiceTime, ambient);
  }, [continueFromPosition, ensureAudioGraph, foregroundPosition, getVoicePlaybackTime, publishPlaybackUi]);

  const handlePlayClick = useCallback(() => {
    if (isPlaying) {
      if (!isFadingOutRef.current && (lockSuspendedRef.current || !voiceSourceRef.current)) {
        resumePlayback();
        return;
      }
      pausePlayback();
      return;
    }

    if (!isPlaying && (playbackEndedRef.current || isFadingOutRef.current)) {
      startPlayback();
      return;
    }

    const ambientElapsed = ambientOffsetRef.current;
    const atAbsoluteStart =
      !lockSuspendedRef.current &&
      currentTime === 0 &&
      voiceOffsetRef.current === 0 &&
      lastVoicePositionRef.current < 0.1 &&
      ambientElapsed < 0.1;

    if (atAbsoluteStart) {
      startPlayback();
    } else {
      resumePlayback();
    }
  }, [isPlaying, currentTime, pausePlayback, startPlayback, resumePlayback]);

  useEffect(() => {
    startPlaybackRef.current = startPlayback;
    resumePlaybackRef.current = resumePlayback;
    pausePlaybackRef.current = pausePlayback;
  }, [startPlayback, resumePlayback, pausePlayback]);

  useEffect(() => {
    const unbind = bindMediaSessionHandlers({
      onPlay: () => {
        ensureAudioContextInUserGesture();
        if (playbackEndedRef.current) return;
        if (voiceSourceRef.current && isPlayingRef.current && !lockSuspendedRef.current) {
          reconcilePlaybackRef.current();
          return;
        }
        const duration = voiceBufferRef.current?.duration ?? 0;
        const voice = guardPlaybackPosition(
          Math.max(voiceOffsetRef.current, lastVoicePositionRef.current),
          lastVoicePositionRef.current,
          duration,
        );
        if (voice < 0.1 && !lockSuspendedRef.current) {
          startPlaybackRef.current();
        } else {
          resumePlaybackRef.current();
        }
      },
      onPause: () => {
        pausePlaybackRef.current();
      },
    });

    return () => {
      unbind();
      clearMediaSession();
    };
  }, []);

  useEffect(() => {
    playbackSessionIdRef.current = playbackSessionId;
    // Visibility callbacks run outside render, so they must see the latest closures.
    // eslint-disable-next-line react-hooks/immutability
    suspendForBackgroundRef.current = notePageHidden;
    reconcilePlaybackRef.current = reconcilePlayback;
  }, [notePageHidden, playbackSessionId, reconcilePlayback]);

  useEffect(() => {
    const onHidden = () => {
      suspendForBackgroundRef.current();
    };
    const onVisible = () => {
      reconcilePlaybackRef.current();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        onVisible();
      } else {
        onHidden();
      }
    };
    const ctx = getSharedAudioContext();
    const onState = () => {
      const state = ctx.state as string;
      if (state === "interrupted" || state === "suspended") {
        onHidden();
        return;
      }
      if (state === "running" && document.visibilityState === "visible") {
        onVisible();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("freeze", onHidden);
    window.addEventListener("pagehide", onHidden);
    window.addEventListener("pageshow", onVisible);
    ctx.addEventListener("statechange", onState);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("freeze", onHidden);
      window.removeEventListener("pagehide", onHidden);
      window.removeEventListener("pageshow", onVisible);
      ctx.removeEventListener("statechange", onState);
    };
  }, []);

  const restoredOnceRef = useRef(false);
  useEffect(() => {
    if (restoredOnceRef.current || !ambientReady) return;
    const snap = matchingPlaybackSnapshot(playbackSessionId);
    if (!snap) {
      restoredOnceRef.current = true;
      return;
    }
    restoredOnceRef.current = true;
    playbackSnapshot = null;
    voiceOffsetRef.current = snap.voice;
    lastVoicePositionRef.current = snap.voice;
    ambientOffsetRef.current = snap.ambient;
    lastAmbientPositionRef.current = snap.ambient;

    const ctxState = getSharedAudioContext().state as string;
    if (snap.playing && ctxState === "running") {
      continueFromPosition(snap.voice, snap.ambient);
      return;
    }

    lockSuspendedRef.current = snap.playing;
    isPlayingRef.current = false;
    setIsPlaying(false);
    setCurrentTime(snap.voice);
    const duration = voiceBufferRef.current?.duration ?? 0;
    if (duration > 0) setProgress(snap.voice / duration);
    if (snap.playing) {
      syncMediaSessionPaused();
      if (duration > 0) updateMediaSessionPosition(duration, snap.voice, 0);
    }
  }, [ambientReady, continueFromPosition, playbackSessionId, syncMediaSessionPaused]);

  const handleSeek = (time: number) => {
    const duration = voiceBufferRef.current?.duration ?? totalDuration;
    if (duration <= 0) return;

    const clamped = Math.max(0, Math.min(time, duration));
    voiceOffsetRef.current = clamped;
    lastVoicePositionRef.current = clamped;
    lockSuspendedRef.current = false;
    playbackEndedRef.current = false;
    backgroundSnapshotRef.current = null;

    if (isPlayingRef.current) {
      ensureAudioContextInUserGesture();
      ensureAudioGraph();
      scheduleVoiceBufferInGesture(clamped, VOICE_INTRO_DELAY_SEC, "seek");

      const ambientDuration = ambientBufferRef.current?.duration ?? 0;
      if (ambientDuration > 0) {
        const ambientOffset = clamped % ambientDuration;
        ambientOffsetRef.current = ambientOffset;
        lastAmbientPositionRef.current = ambientOffset;
        scheduleAmbientBufferInGesture(ambientOffset, "seek");
        scheduleAmbientFadeIn(VOICE_INTRO_DELAY_SEC);
      }
    }

    setCurrentTime(clamped);
    setProgress(clamped / duration);
  };

  const handleSeekStart = () => {
    isSeekingRef.current = true;
  };

  const handleSeekEnd = () => {
    isSeekingRef.current = false;
  };

  const spoken =
    lines.length > 0
      ? lines
      : script
          .replace(/<#\d+#>/g, " ")
          .split(/\n+/)
          .map((line) => line.trim())
          .filter(Boolean);
  const played = Math.min(100, Math.max(0, progress * 100));

  return (
    <div className={styles.step}>
      <p className={styles.meta}>{meta}</p>
      {title ? <h1 className={styles.listenTitle}>{title}</h1> : null}
      <div ref={viewportRef} className={styles.lyricViewport}>
        <div ref={scrollInnerRef} className={styles.lyricScroll}>
          {(lyricLines.length > 0 ? lyricLines.map((line) => line.text) : spoken).map((line, index) => (
            <p
              key={`${index}-${line.slice(0, 24)}`}
              ref={(node) => {
                lineRefs.current[index] = node;
              }}
              className={index === currentLineIndex ? styles.lyricCurrent : styles.lyricOther}
            >
              {line}
            </p>
          ))}
        </div>
      </div>
      <p className={`${styles.kicker} ${styles.listenLabel}`}>Now listening</p>
      <div className={styles.playerRow}>
        <button
          type="button"
          onClick={handlePlayClick}
          aria-label={isPlaying ? "Pause" : "Play"}
          className={styles.play}
        >
          {isPlaying ? <span className={styles.pauseIcon} /> : <span className={styles.playIcon} />}
        </button>
        <div className={styles.track}>
          <p className={styles.trackName}>Voice · ocean at dusk</p>
          <div className={styles.bar}>
            <span className={styles.barBase} />
            <span className={styles.barFill} style={{ width: `${played}%` }} />
            <input
              type="range"
              min={0}
              max={totalDuration || 0}
              step={0.1}
              value={currentTime}
              disabled={totalDuration <= 0}
              onChange={(e) => handleSeek(Number(e.target.value))}
              onMouseDown={handleSeekStart}
              onMouseUp={handleSeekEnd}
              onTouchStart={handleSeekStart}
              onTouchEnd={handleSeekEnd}
              aria-label="Playback progress"
              className={styles.seek}
            />
          </div>
          <div className={styles.times}>
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(totalDuration)}</span>
          </div>
        </div>
      </div>
      {onToggleSaved || onToggleDownload || onShare ? (
        <div className={styles.libraryActions}>
          {onToggleSaved ? (
            <button type="button" aria-pressed={saved} onClick={onToggleSaved}>
              {saved ? "Saved" : "Save"}
            </button>
          ) : null}
          {onToggleDownload ? (
            <button type="button" aria-pressed={downloaded} onClick={onToggleDownload}>
              {downloaded ? "Offline" : "Keep offline"}
            </button>
          ) : null}
          {onShare ? (
            <button type="button" onClick={onShare}>
              Share
            </button>
          ) : null}
        </div>
      ) : null}
      <div className={styles.pair}>
        <button type="button" className={styles.pairBtn} onClick={() => startPlayback()}>
          Play again
        </button>
        <button
          type="button"
          className={styles.pairBtn}
          onClick={() => {
            pausePlayback();
            discardSnapshotRef.current = true;
            discardPlaybackSnapshot();
            onAnother();
          }}
        >
          Another
        </button>
      </div>
    </div>
  );
}

/** Parses SSE chunks and invokes handlers for each complete event. */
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

/** Consumes the generate API SSE stream and resolves when audio is ready. */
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
        const message =
          typeof payload.error === "string" ? payload.error : "Generation failed";
        console.error("[generate] SSE error event:", message, payload);
        throw new Error(message);
      }
    }
  }

  throw new Error("Generation stream ended unexpectedly");
}

const GENERATING_LINES = [
  "Listening for what you need…",
  "Finding the right words…",
  "Setting a slower pace…",
  "Almost ready",
];

function GeneratingStep({
  failed,
  failureMessage,
  progress,
  onRetry,
}: {
  failed: boolean;
  failureMessage: string | null;
  progress: number;
  onRetry: () => void;
}) {
  const [lineIndex, setLineIndex] = useState(0);

  useEffect(() => {
    if (failed) return;
    setLineIndex(0);
    const interval = window.setInterval(() => {
      setLineIndex((current) => (current + 1) % GENERATING_LINES.length);
    }, 3200);
    return () => window.clearInterval(interval);
  }, [failed]);

  return (
    <div className={`${styles.step} ${styles.stage}`} aria-live="polite">
      <div className={styles.orb} aria-hidden="true">
        <span className={styles.ring} />
        <span className={styles.ring} />
        <span className={styles.ring} />
        <span className={styles.dot} />
      </div>
      {failed ? (
        <>
          <p className={styles.err}>
            {failureMessage ?? (
              <>
                The ink did not settle this time.
                <br />
                Nothing is lost — try once more.
              </>
            )}
          </p>
          <button type="button" className={styles.retry} onClick={onRetry}>
            Try again
          </button>
        </>
      ) : (
        <>
          <p className={styles.phrase}>{GENERATING_LINES[lineIndex]}</p>
          <div
            className={styles.genTrack}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress)}
            aria-label="Generation progress"
          >
            <span className={styles.genFill} style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
          </div>
          <p className={styles.wait}>about fifteen seconds</p>
        </>
      )}
    </div>
  );
}

/**
 * 输入页（/input）：已登录用户在此生成冥想。
 * 未登录进入 /login。登录成功后落在此页。
 */
export default function Home() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [input, setInput] = useState("");
  const [duration, setDuration] = useState<MeditationDuration>(10);
  const [step, setStep] = useState<FlowStep>("index");
  const [failed, setFailed] = useState(false);
  const [failureMessage, setFailureMessage] = useState<string | null>(null);
  const generateLock = useRef(false);
  const [result, setResult] = useState<GenerateResponse | null>(null);
  const [voiceBuffer, setVoiceBuffer] = useState<AudioBuffer | null>(null);
  const [voiceSegmentDurations, setVoiceSegmentDurations] = useState<number[]>([]);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [playbackSessionId, setPlaybackSessionId] = useState(0);
  const [resumeNotice, setResumeNotice] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentSession[]>(() =>
    (readSessionList("history")?.items ?? []).slice(0, 3).map((item) => ({
      id: item.id,
      title: item.title,
      duration: recentDuration(item.durationSec),
    })),
  );
  const [recentReady, setRecentReady] = useState(() => (readSessionList("history")?.items.length ?? 0) > 0);
  const [librarySession, setLibrarySession] = useState<{
    id: string;
    saved: boolean;
    downloaded: boolean;
    position: number;
  } | null>(null);
  const generationRef = useRef({
    categoryId: null as string | null,
    sceneId: null as string | null,
    voice: "Ava",
    music: "Room",
  });

  useEffect(() => {
    try {
      const marker = sessionStorage.getItem(PLAYBACK_MARKER_KEY);
      if (!marker) return;
      if (!playbackSnapshot) {
        sessionStorage.removeItem(PLAYBACK_MARKER_KEY);
        setResumeNotice("This page was reloaded, so playback started over.");
        return;
      }
      discardPlaybackSnapshot();
    } catch {
      // sessionStorage can throw in private mode
    }
  }, []);

  useEffect(() => {
    if (!resumeNotice || !user) return;
    const timer = window.setTimeout(() => setResumeNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [resumeNotice, user]);

  // 未登录用户默认进入登录首页
  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/login");
    }
  }, [authLoading, user, router]);

  /**
   * 点击 Generate：校验输入后进入生成流程。
   */
  function handleGenerateClick(settings: {
    categoryId: string | null;
    sceneId: string | null;
    voice: string;
    music: string;
  }): void {
    generationRef.current = settings;
    if (generateLock.current || step === "generating") return;
    if (input.trim().length <= 2) return;
    void runGenerate();
  }

  /**
   * Runs validate → generate pipeline on user input.
   */
  async function runGenerate(): Promise<void> {
    const trimmed = input.trim();
    if (trimmed.length <= 2 || generateLock.current) return;
    generateLock.current = true;

    setStep("generating");
    setFailed(false);
    setFailureMessage(null);
    setResult(null);
    setVoiceBuffer(null);
    setVoiceSegmentDurations([]);
    setLoadingProgress(0);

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
          err instanceof Error
            ? `Validate request failed: ${err.message}`
            : "Validate request failed",
        );
      }

      let validateData: ValidateResponse;
      try {
        validateData = (await validateRes.json()) as ValidateResponse;
      } catch (err) {
        console.error("[generate] validate JSON parse failed:", err, {
          status: validateRes.status,
        });
        throw new Error("Validate response was invalid");
      }

      if (!validateData.valid) {
        console.error("[generate] input rejected:", validateData.reason);
        setFailed(true);
        return;
      }

      let generateRes: Response;
      try {
        generateRes = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            input: trimmed,
            duration,
            voiceId: generationRef.current.voice,
            musicId: generationRef.current.music,
            categoryId: generationRef.current.categoryId,
            sceneId: generationRef.current.sceneId,
          }),
        });
      } catch (err) {
        console.error("[generate] generate fetch failed:", err);
        throw new Error(
          err instanceof Error
            ? `Generate request failed: ${err.message}`
            : "Generate request failed",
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
        console.error("[generate] non-OK response:", {
          status: generateRes.status,
          message: errMessage,
        });
        throw new Error(errMessage);
      }

      let generateData: GenerateResponse;
      try {
        generateData = await consumeGenerateStream(generateRes, setLoadingProgress);
      } catch (err) {
        console.error("[generate] stream consume failed:", err);
        throw err;
      }

      if (typeof generateData.script !== "string" || generateData.script.trim().length === 0) {
        throw new Error("Meditation script is empty");
      }
      if (!generateData.segments?.length) {
        throw new Error("Audio generation failed");
      }

      let prepared: Awaited<ReturnType<typeof prepareVoiceBuffers>>;
      try {
        prepared = await prepareVoiceBuffers(generateData.segments);
      } catch (err) {
        console.error("[generate] audio prepare failed:", err);
        throw err;
      }

      if (generateData.duration === 10) {
        const seconds = prepared.buffer.duration;
        const { min, max } = TEN_MINUTE_AUDIO_RANGE_SEC;
        if (seconds < min || seconds > max) {
          console.warn("[generate] 10-minute voice outside 8–13 min:", seconds);
        }
      }

      setResult(generateData);
      if (generateData.session_id) {
        setLibrarySession({
          id: generateData.session_id,
          saved: false,
          downloaded: false,
          position: 0,
        });
      }
      setVoiceBuffer(prepared.buffer);
      setVoiceSegmentDurations(prepared.segmentDurations);
      setPlaybackSessionId((id) => id + 1);
      setLoadingProgress(100);
      setFailed(false);
      setStep("listening");
    } catch (err) {
      console.error("[generate] runGenerate error:", err);
      if (err instanceof Error) {
        console.error("[generate] message:", err.message);
        console.error("[generate] stack:", err.stack);
      } else {
        console.error("[generate] non-Error value:", err);
      }
      const facing = userFacingGenerateError(err);
      console.error("[generate] facing:", facing);
      setFailureMessage(facing);
      setFailed(true);
    } finally {
      generateLock.current = false;
    }
  }

  function handleAnother() {
    setInput("");
    setDuration(10);
    setFailed(false);
    setResult(null);
    setVoiceBuffer(null);
    setVoiceSegmentDurations([]);
    setLoadingProgress(0);
    setLibrarySession(null);
    setStep("index");
    router.replace("/input");
  }

  const reportPosition = useCallback((seconds: number) => {
    if (!librarySession?.id) return;
    void fetch(`/api/sessions/${librarySession.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playPositionSec: Math.floor(seconds) }),
    });
  }, [librarySession?.id]);

  useEffect(() => {
    if (!user) return;
    const id = new URLSearchParams(window.location.search).get("session");
    if (!id) return;
    let cancelled = false;
    void (async () => {
      const detailRes = await fetch(`/api/sessions/${id}`);
      if (!detailRes.ok) return;
      const detail = (await detailRes.json()) as {
        script: string | null;
        lines: string[];
        durationSec: number;
        savedAt: string | null;
        downloadedAt: string | null;
        playPositionSec: number;
        available: boolean;
      };
      if (!detail.available) return;
      const audioRes = await fetch(`/api/sessions/${id}/audio`);
      if (!audioRes.ok) return;
      const audio = (await audioRes.json()) as { segments: GenerateResponse["segments"] };
      const prepared = await prepareVoiceBuffers(audio.segments);
      if (cancelled) return;
      const minutes = Math.round((detail.durationSec || 600) / 60);
      const durationValue: MeditationDuration =
        minutes === 5 || minutes === 15 || minutes === 20 ? minutes : 10;
      setDuration(durationValue);
      setResult({
        script: detail.script ?? "",
        segments: audio.segments,
        lines: detail.lines ?? [],
        duration: durationValue,
        soundscape: "default",
        word_count: 0,
        session_id: id,
      });
      setVoiceBuffer(prepared.buffer);
      setVoiceSegmentDurations(prepared.segmentDurations);
      setLibrarySession({
        id,
        saved: Boolean(detail.savedAt),
        downloaded: Boolean(detail.downloadedAt),
        position: detail.playPositionSec ?? 0,
      });
      setPlaybackSessionId((current) => current + 1);
      setStep("listening");
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user || step !== "index") return;
    let cancelled = false;
    void fetch("/api/sessions?segment=history")
      .then(async (response) => {
        if (!response.ok) return;
        const body = (await response.json()) as CachedSessionList;
        const items = body.items ?? [];
        writeSessionList("history", {
          paid: body.paid ?? true,
          items,
          nextCursor: body.nextCursor ?? null,
        });
        if (!cancelled) {
          setRecent(items.slice(0, 3).map((item) => ({
            id: item.id,
            title: item.title,
            duration: recentDuration(item.durationSec),
          })));
        }
      })
      .catch((error) => {
        console.error("[home] recent sessions failed:", error);
      })
      .finally(() => {
        if (!cancelled) setRecentReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user, step]);

  if (!user || (authLoading && !voiceBuffer) || (step === "index" && !recentReady)) {
    return (
      <div className="flex min-h-dvh flex-1 flex-col items-center justify-center bg-background">
        <p className="text-sm text-muted">Loading…</p>
      </div>
    );
  }

  const listenMeta = `${duration} min`;

  return (
    <div className={`${styles.shell} ${step === "index" ? styles.shellHome : ""}`}>
      <div
        className={`${styles.frame} ${step === "listening" ? styles.frameListen : ""} ${step === "index" ? styles.frameHome : ""}`}
      >
        {step === "generating" ? (
          <GeneratingStep
            failed={failed}
            failureMessage={failureMessage}
            progress={loadingProgress}
            onRetry={() => void runGenerate()}
          />
        ) : step === "listening" && result && voiceBuffer ? (
          <MeditationPlayer
            key={librarySession?.id ?? result.script}
            script={result.script}
            segments={result.segments}
            voiceBuffer={voiceBuffer}
            segmentDurations={voiceSegmentDurations}
            ambientUrl={DEFAULT_SOUNDSCAPE}
            playbackSessionId={playbackSessionId}
            lines={result.lines}
            meta={listenMeta}
            title={null}
            onAnother={handleAnother}
            initialPositionSec={librarySession?.position ?? 0}
            saved={librarySession?.saved ?? false}
            downloaded={librarySession?.downloaded ?? false}
            onPosition={librarySession ? reportPosition : undefined}
            onToggleSaved={
              librarySession
                ? () => {
                    const next = !librarySession.saved;
                    setLibrarySession({ ...librarySession, saved: next });
                    void fetch(`/api/sessions/${librarySession.id}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ saved: next }),
                    });
                  }
                : undefined
            }
            onToggleDownload={
              librarySession
                ? () => {
                    const next = !librarySession.downloaded;
                    void (async () => {
                      const ok = next
                        ? await cacheSessionAudio(librarySession.id)
                        : (await dropCachedAudio(librarySession.id), true);
                      if (!ok) return;
                      setLibrarySession({ ...librarySession, downloaded: next });
                      await fetch(`/api/sessions/${librarySession.id}`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ downloaded: next }),
                      });
                    })();
                  }
                : undefined
            }
            onShare={
              librarySession
                ? () => {
                    const url = `${window.location.origin}/input?session=${librarySession.id}`;
                    if (navigator.share) {
                      void navigator.share({ url }).catch(() => undefined);
                      return;
                    }
                    void navigator.clipboard.writeText(url);
                  }
                : undefined
            }
          />
        ) : (
          <>
            <SessionHome
              input={input}
              duration={duration}
              recent={recent}
              onInput={setInput}
              onDuration={setDuration}
              onGenerate={handleGenerateClick}
            />
            <AppTabs />
          </>
        )}
      </div>
      <WelcomeToast />
      <AppToast message={resumeNotice} />
    </div>
  );
}
