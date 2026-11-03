/**
 * MP3 utilities for duration estimation and concatenation validation.
 * MiniMax TTS uses 32 kHz, 128 kbps, mono MP3.
 */

export const MINIMAX_SAMPLE_RATE = 32000;
export const MINIMAX_BITRATE = 128000;

/** Byte length of a hex-encoded audio string. */
export function hexByteLength(hex: string): number {
  if (typeof hex !== "string" || hex.length === 0) {
    throw new Error("Audio generation failed");
  }
  const clean = hex.replace(/^data:.*?;base64,/, "").replace(/\s/g, "");
  return clean.length / 2;
}

/** Estimates MP3 duration from byte size and nominal bitrate. */
export function estimateMp3DurationSec(
  byteLength: number,
  bitrate = MINIMAX_BITRATE,
): number {
  if (byteLength <= 0 || bitrate <= 0) return 0;
  return (byteLength * 8) / bitrate;
}

export interface ConcatDurationCheck {
  ok: boolean;
  expectedSec: number;
  actualSec: number;
  segmentSec: number[];
}

/**
 * Validates that concatenated MP3 duration is close to the sum of segment durations.
 * A large shortfall suggests frame-boundary / ID3 stripping issues.
 */
export function validateConcatenatedDuration(
  segmentHexes: string[],
  combinedHex: string,
  toleranceRatio = 0.08,
): ConcatDurationCheck {
  const segmentSec = segmentHexes.map((hex) =>
    estimateMp3DurationSec(hexByteLength(hex)),
  );
  const expectedSec = segmentSec.reduce((sum, d) => sum + d, 0);
  const actualSec = estimateMp3DurationSec(hexByteLength(combinedHex));
  const ok = actualSec >= expectedSec * (1 - toleranceRatio);

  return { ok, expectedSec, actualSec, segmentSec };
}
