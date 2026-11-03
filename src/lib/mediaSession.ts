/**
 * Media Session API helpers for lock-screen controls and background playback.
 */

const MEDIA_TITLE = "For Me Meditation";
const MEDIA_ARTIST = "For Me";

export function isMediaSessionSupported(): boolean {
  return typeof navigator !== "undefined" && "mediaSession" in navigator;
}

/** Registers lock-screen metadata (call when playback starts). */
export function activateMediaSession(): void {
  if (!isMediaSessionSupported()) return;

  navigator.mediaSession.metadata = new MediaMetadata({
    title: MEDIA_TITLE,
    artist: MEDIA_ARTIST,
    album: "For Me",
  });
}

export function setMediaSessionPlaybackState(state: MediaSessionPlaybackState): void {
  if (!isMediaSessionSupported()) return;
  navigator.mediaSession.playbackState = state;
}

export function updateMediaSessionPosition(
  duration: number,
  position: number,
  playbackRate = 1,
): void {
  if (!isMediaSessionSupported() || !("setPositionState" in navigator.mediaSession)) return;
  if (!Number.isFinite(duration) || duration <= 0) return;

  const clampedPosition = Math.max(0, Math.min(position, duration));
  try {
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate,
      position: clampedPosition,
    });
  } catch {
    // setPositionState throws if position > duration on some browsers
  }
}

export function bindMediaSessionHandlers(handlers: {
  onPlay: () => void;
  onPause: () => void;
}): () => void {
  if (!isMediaSessionSupported()) return () => {};

  const session = navigator.mediaSession;

  try {
    session.setActionHandler("play", () => {
      handlers.onPlay();
    });
    session.setActionHandler("pause", () => {
      handlers.onPause();
    });
    session.setActionHandler("stop", () => {
      handlers.onPause();
    });
  } catch (err) {
    console.warn("[mediaSession] failed to bind handlers:", err);
    return () => {};
  }

  return () => {
    try {
      session.setActionHandler("play", null);
      session.setActionHandler("pause", null);
      session.setActionHandler("stop", null);
    } catch {
      // ignore cleanup errors
    }
  };
}

export function clearMediaSession(): void {
  if (!isMediaSessionSupported()) return;
  setMediaSessionPlaybackState("none");
  navigator.mediaSession.metadata = null;
}
