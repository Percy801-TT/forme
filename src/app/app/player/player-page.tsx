"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { GenerateResponse } from "@/app/api/generate/route";
import { cacheSessionAudio, dropCachedAudio } from "@/components/audio-cache";
import { AppToast } from "@/components/app-toast";
import { DEFAULT_SOUNDSCAPE, MeditationPlayer } from "@/components/session-screen";
import { prepareVoiceBuffers } from "@/lib/audio";
import {
  clearGeneration,
  getGenerationJob,
  getServerGenerationJob,
  subscribeGeneration,
  type PlaybackHandoff,
} from "@/lib/generation-job";
import type { MeditationDuration } from "@/lib/prompts";
import styles from "@/app/input/flow.module.css";

const PLAYBACK_MARKER_KEY = "forme-playback-active";

export default function PlayerPage() {
  const router = useRouter();
  const params = useSearchParams();
  const sessionId = params.get("session");
  const job = useSyncExternalStore(subscribeGeneration, getGenerationJob, getServerGenerationJob);
  const memory =
    job.playback && (!sessionId || job.playback.librarySession?.id === sessionId) ? job.playback : null;
  const [loaded, setLoaded] = useState<PlaybackHandoff | null>(null);
  const [missing, setMissing] = useState(false);
  const [resumeNotice, setResumeNotice] = useState<string | null>(null);
  const [playbackSessionId, setPlaybackSessionId] = useState(1);

  useEffect(() => {
    try {
      const marker = sessionStorage.getItem(PLAYBACK_MARKER_KEY);
      if (!marker) return;
      sessionStorage.removeItem(PLAYBACK_MARKER_KEY);
      setResumeNotice("This page was reloaded, so playback started over.");
    } catch {
      // sessionStorage can throw in private mode
    }
  }, []);

  useEffect(() => {
    if (!resumeNotice) return;
    const timer = window.setTimeout(() => setResumeNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [resumeNotice]);

  useEffect(() => {
    if (memory || !sessionId) return;
    let cancelled = false;
    void (async () => {
      const detailRes = await fetch(`/api/sessions/${sessionId}`);
      if (!detailRes.ok) {
        if (!cancelled) setMissing(true);
        return;
      }
      const detail = (await detailRes.json()) as {
        script: string | null;
        lines: string[];
        durationSec: number;
        savedAt: string | null;
        downloadedAt: string | null;
        playPositionSec: number;
        available: boolean;
      };
      if (!detail.available) {
        if (!cancelled) setMissing(true);
        return;
      }
      const audioRes = await fetch(`/api/sessions/${sessionId}/audio`);
      if (!audioRes.ok) {
        if (!cancelled) setMissing(true);
        return;
      }
      const audio = (await audioRes.json()) as { segments: GenerateResponse["segments"] };
      const prepared = await prepareVoiceBuffers(audio.segments);
      if (cancelled) return;
      const minutes = Math.round((detail.durationSec || 600) / 60);
      const durationValue: MeditationDuration = minutes === 5 || minutes === 15 || minutes === 20 ? minutes : 10;
      setLoaded({
        result: {
          script: detail.script ?? "",
          segments: audio.segments,
          lines: detail.lines ?? [],
          duration: durationValue,
          soundscape: "default",
          word_count: 0,
          session_id: sessionId,
        },
        voiceBuffer: prepared.buffer,
        voiceSegmentDurations: prepared.segmentDurations,
        duration: durationValue,
        librarySession: {
          id: sessionId,
          saved: Boolean(detail.savedAt),
          downloaded: Boolean(detail.downloadedAt),
          position: detail.playPositionSec ?? 0,
        },
      });
      setPlaybackSessionId((current) => current + 1);
    })();
    return () => {
      cancelled = true;
    };
  }, [memory, sessionId]);

  useEffect(() => {
    if (memory || loaded || !missing) return;
    router.replace("/app");
  }, [memory, loaded, missing, router]);

  useEffect(() => {
    if (memory || sessionId) return;
    router.replace("/app");
  }, [memory, sessionId, router]);

  const playback = memory ?? loaded;
  const [librarySession, setLibrarySession] = useState(playback?.librarySession ?? null);

  useEffect(() => {
    setLibrarySession(playback?.librarySession ?? null);
  }, [playback]);

  const goHome = useCallback(() => {
    clearGeneration();
    router.push("/app");
  }, [router]);

  const reportPosition = useCallback(
    (seconds: number) => {
      if (!librarySession?.id) return;
      void fetch(`/api/sessions/${librarySession.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playPositionSec: Math.floor(seconds) }),
      });
    },
    [librarySession?.id],
  );

  if (!playback) {
    return (
      <div className={styles.shell}>
        <div className={`${styles.frame} ${styles.frameListen}`}>
          <div className={styles.listenTop}>
            <button type="button" className={styles.listenBack} aria-label="Back" onClick={goHome}>
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                <path d="M11.5 3.5 6 9l5.5 5.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <div className={`${styles.frame} ${styles.frameListen}`}>
        <div className={styles.listenTop}>
          <button type="button" className={styles.listenBack} aria-label="Back" onClick={goHome}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path d="M11.5 3.5 6 9l5.5 5.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
        <MeditationPlayer
          key={librarySession?.id ?? playback.result.script}
          script={playback.result.script}
          segments={playback.result.segments}
          voiceBuffer={playback.voiceBuffer}
          segmentDurations={playback.voiceSegmentDurations}
          ambientUrl={DEFAULT_SOUNDSCAPE}
          playbackSessionId={playbackSessionId}
          lines={playback.result.lines}
          meta=""
          title={null}
          initialPositionSec={librarySession?.position ?? 0}
          onPosition={librarySession ? reportPosition : undefined}
          actions={
            librarySession ? (
              <div className={styles.listenTools}>
                <button
                  type="button"
                  aria-pressed={librarySession.saved}
                  onClick={() => {
                    const next = !librarySession.saved;
                    setLibrarySession({ ...librarySession, saved: next });
                    void fetch(`/api/sessions/${librarySession.id}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ saved: next }),
                    });
                  }}
                >
                  {librarySession.saved ? "Favorited" : "Favorite"}
                </button>
                <button
                  type="button"
                  aria-pressed={librarySession.downloaded}
                  onClick={() => {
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
                  }}
                >
                  {librarySession.downloaded ? "Downloaded" : "Download"}
                </button>
              </div>
            ) : null
          }
        />
      </div>
      <AppToast message={resumeNotice} />
    </div>
  );
}
