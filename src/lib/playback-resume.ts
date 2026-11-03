/**
 * Position math for resuming a Web Audio meditation after the screen unlocks.
 * The AudioContext clock can freeze or jump backward while audio keeps playing.
 */

export interface BackgroundSnapshot {
  voice: number;
  ambient: number;
  wallMs: number;
  contextTime: number;
  /** True when the audio context was already interrupted, so wall time must not be added. */
  contextPaused: boolean;
}

/** Keeps a collapsed clock reading from wiping a later playback position. */
export function guardPlaybackPosition(live: number, remembered: number, duration: number): number {
  let position = Number.isFinite(live) ? live : remembered;
  if (!Number.isFinite(position)) position = 0;
  if (remembered > 0.5 && position + 1 < remembered) {
    position = remembered;
  }
  if (position < 0) position = 0;
  if (duration > 0 && position > duration) position = duration;
  return position;
}

/** Ambient audio loops, so a jump from the end back to 0 is progress, not a reset. */
export function guardAmbientPosition(live: number, remembered: number, duration: number): number {
  if (!Number.isFinite(live)) {
    return Number.isFinite(remembered) ? remembered : 0;
  }
  if (duration > 0) {
    if (remembered > duration - 1 && live < 1) return live;
    const wrapped = ((live % duration) + duration) % duration;
    if (remembered > 1 && wrapped + 1 < remembered) return remembered;
    return wrapped;
  }
  if (remembered > 1 && live + 1 < remembered) return remembered;
  return live < 0 ? 0 : live;
}

/**
 * Where the voice actually is when the page becomes visible again.
 * Trust the live clock when it moved forward. If it reset or froze, extend the
 * lock-screen snapshot by the time that passed while playback was still running.
 */
export function voicePositionOnForeground(input: {
  live: number;
  remembered: number;
  duration: number;
  sourceAlive: boolean;
  snapshot: BackgroundSnapshot | null;
  nowWallMs: number;
  contextTime: number;
}): number {
  const { snapshot, duration, sourceAlive } = input;
  const raw = Number.isFinite(input.live) ? input.live : input.remembered;
  const guarded = guardPlaybackPosition(raw, input.remembered, duration);
  if (!snapshot) return guarded;
  if (snapshot.contextPaused) {
    return guardPlaybackPosition(Math.max(guarded, snapshot.voice), snapshot.voice, duration);
  }

  const wallDelta = Math.max(0, (input.nowWallMs - snapshot.wallMs) / 1000);
  const ctxDelta = input.contextTime - snapshot.contextTime;
  const clockAdvanced = ctxDelta > 0.4;
  const jumpedBack = raw + 0.75 < snapshot.voice;
  const clockStalled =
    sourceAlive && wallDelta > 1 && (!clockAdvanced || ctxDelta + 1 < wallDelta);

  if (jumpedBack) {
    const delta =
      clockAdvanced && ctxDelta + 0.5 >= wallDelta * 0.5 ? ctxDelta : wallDelta;
    return guardPlaybackPosition(snapshot.voice + Math.max(0, delta), snapshot.voice, duration);
  }
  if (clockStalled) {
    return guardPlaybackPosition(snapshot.voice + wallDelta, guarded, duration);
  }
  return guarded;
}
