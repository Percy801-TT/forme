/**
 * Player and generating screen. Routes own navigation.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { GenerateResponse } from "@/app/api/generate/route";
import { ensureAudioContextInUserGesture, fetchAndDecodeAudioBuffer, getSharedAudioContext } from "@/lib/audio";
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
import styles from "@/app/input/flow.module.css";

export const DEFAULT_SOUNDSCAPE = "/soundscapes/miromaxmusic-a-meditations-462553-32k-loop.mp3";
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
  initialPositionSec?: number;
  onPosition?: (seconds: number) => void;
  actions?: ReactNode;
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

/**
 * Dual-track meditation player with voice playback and ambient bed.
 */
export function MeditationPlayer({
  script,
  segments,
  voiceBuffer,
  segmentDurations: initialSegmentDurations,
  ambientUrl,
  playbackSessionId,
  lines,
  meta,
  title,
  initialPositionSec = 0,
  onPosition,
  actions,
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
      {meta ? <p className={styles.meta}>{meta}</p> : null}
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
          <div className={styles.trackHead}>
            <p className={styles.trackName}>Voice · ocean at dusk</p>
            {actions}
          </div>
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
    </div>
  );
}

const GENERATING_LINES = [
  "Listening for what you need…",
  "Finding the right words…",
  "Setting a slower pace…",
  "Almost ready",
];

export function GeneratingStep({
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
        </>
      )}
    </div>
  );
}

