/**
 * Script splitting and pause-marker normalization for meditation TTS.
 */

const TARGET_SEGMENTS = 4;
const PAUSE_MARKER_RE = /<#(\d+)#>/g;
const PAUSE_TOKEN_RE = /^<#(\d+)#>$/;

/** A lyric line with word/pause-weighted timing for playback sync. */
export interface LyricLine {
  text: string;
  wordCount: number;
  pauseDuration: number;
  /** Line total duration: speech share + pause after the line. */
  estimatedDuration: number;
  cumulativeStart: number;
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function splitIntoDisplaySentences(text: string): string[] {
  if (typeof text !== "string") {
    throw new Error("Meditation script is empty");
  }
  const trimmed = text.replace(PAUSE_MARKER_RE, "").trim();
  if (!trimmed) return [];

  const sentences = trimmed
    .split(/(?<=[。.])\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  return sentences.length > 0 ? sentences : [trimmed];
}

interface RawLyricLine {
  text: string;
  wordCount: number;
  pauseDuration: number;
}

/** Splits script into display lines; pause markers attach to the preceding line. */
function parseRawLyricLines(script: string): RawLyricLine[] {
  if (typeof script !== "string") {
    throw new Error("Meditation script is empty");
  }
  const tokens = script.split(/(<#\d+#>)/g).filter((token) => token.length > 0);
  const rawLines: RawLyricLine[] = [];
  let pendingPauseSec = 0;

  for (const token of tokens) {
    const pauseMatch = token.match(PAUSE_TOKEN_RE);
    if (pauseMatch) {
      const pauseSec = parseInt(pauseMatch[1], 10);
      if (rawLines.length > 0) {
        rawLines[rawLines.length - 1].pauseDuration += pauseSec;
      } else {
        pendingPauseSec += pauseSec;
      }
      continue;
    }

    for (const sentence of splitIntoDisplaySentences(token)) {
      const line: RawLyricLine = {
        text: sentence,
        wordCount: countWords(sentence),
        pauseDuration: 0,
      };
      if (rawLines.length === 0 && pendingPauseSec > 0) {
        line.pauseDuration = pendingPauseSec;
        pendingPauseSec = 0;
      }
      rawLines.push(line);
    }
  }

  return rawLines;
}

/**
 * Parses a meditation script into timed lyric lines.
 * Timing uses actual audio duration: speech time is allocated by word count; pauses are additive.
 */
export function parseScriptIntoLyricLines(
  script: string,
  audioDurationSec: number,
): LyricLine[] {
  const rawLines = parseRawLyricLines(script);
  if (rawLines.length === 0) return [];

  const totalWords = rawLines.reduce((sum, line) => sum + line.wordCount, 0);
  const totalPauseSec = rawLines.reduce((sum, line) => sum + line.pauseDuration, 0);
  const speechTotal = Math.max(0, audioDurationSec - totalPauseSec);

  let cumulative = 0;
  const lines = rawLines.map((raw) => {
    const speechDuration =
      totalWords > 0 ? (raw.wordCount / totalWords) * speechTotal : 0;
    const estimatedDuration = speechDuration + raw.pauseDuration;
    const entry: LyricLine = {
      text: raw.text,
      wordCount: raw.wordCount,
      pauseDuration: raw.pauseDuration,
      estimatedDuration,
      cumulativeStart: cumulative,
    };
    cumulative += estimatedDuration;
    return entry;
  });

  return lines;
}

/** Sentence cue returned with one TTS segment. Times are milliseconds within that segment. */
export interface SegmentCue {
  text: string;
  start_ms: number;
  end_ms: number;
}

/**
 * Builds lyric lines from per-segment sentence cues.
 * Each cue's start is shifted by the decoded duration of earlier segments, so pauses
 * between segments stay aligned with the concatenated voice buffer.
 */
export function lyricLinesFromSegmentCues(
  segments: Array<{ cues?: SegmentCue[] | null }>,
  segmentDurationSec: number[],
): LyricLine[] {
  let offsetSec = 0;
  const lines: LyricLine[] = [];

  segments.forEach((segment, index) => {
    const cues = Array.isArray(segment.cues) ? segment.cues : [];
    const sorted = [...cues].sort((a, b) => a.start_ms - b.start_ms);
    for (const cue of sorted) {
      if (typeof cue.text !== "string") continue;
      const text = cue.text.trim();
      if (!text || !Number.isFinite(cue.start_ms) || !Number.isFinite(cue.end_ms)) continue;
      if (cue.end_ms < cue.start_ms) continue;

      const start = offsetSec + cue.start_ms / 1000;
      const end = offsetSec + cue.end_ms / 1000;
      lines.push({
        text,
        wordCount: countWords(text),
        pauseDuration: 0,
        estimatedDuration: Math.max(0, end - start),
        cumulativeStart: start,
      });
    }

    const duration = segmentDurationSec[index];
    offsetSec += Number.isFinite(duration) && duration > 0 ? duration : 0;
  });

  return lines;
}

/**
 * Returns the index of the line whose cumulativeStart is <= currentTime (last match wins).
 */
export function getCurrentLyricLineIndex(currentTime: number, lines: LyricLine[]): number {
  if (lines.length === 0 || currentTime < 0) return 0;

  let index = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].cumulativeStart <= currentTime) {
      index = i;
    } else {
      break;
    }
  }
  return index;
}

/**
 * Splits a meditation script into ~4 segments for progressive TTS generation.
 * Prefers `---` delimiters, then double newlines; merges or splits to reach 4 parts.
 */
export function splitScriptIntoSegments(script: string): string[] {
  let parts: string[];
  if (/\n*---\n*/.test(script)) {
    parts = script.split(/\n*---\n*/).map((s) => s.trim()).filter(Boolean);
  } else {
    parts = script.split(/\n\n+/).map((s) => s.trim()).filter(Boolean);
  }

  if (parts.length === 0) return [script];
  if (parts.length === TARGET_SEGMENTS) return parts;

  if (parts.length > TARGET_SEGMENTS) {
    const segments: string[] = Array.from({ length: TARGET_SEGMENTS }, () => "");
    parts.forEach((part, i) => {
      const segIdx = Math.min(
        TARGET_SEGMENTS - 1,
        Math.floor((i * TARGET_SEGMENTS) / parts.length),
      );
      segments[segIdx] = segments[segIdx] ? `${segments[segIdx]}\n\n${part}` : part;
    });
    return segments;
  }

  const full = parts.join("\n\n");
  const words = full.split(/\s+/);
  const wordsPerSeg = Math.ceil(words.length / TARGET_SEGMENTS);
  const segments: string[] = [];
  for (let i = 0; i < TARGET_SEGMENTS; i++) {
    const chunk = words.slice(i * wordsPerSeg, (i + 1) * wordsPerSeg).join(" ");
    if (chunk) segments.push(chunk);
  }
  return segments.length > 0 ? segments : [script];
}

/**
 * Spoken lines for the player. Pause markers are read first, then removed.
 * A missing script returns no lines instead of calling string methods on it.
 */
export function scriptToDisplayLines(script: unknown): string[] {
  if (typeof script !== "string" || script.trim().length === 0) return [];
  return parseRawLyricLines(script)
    .map((line) => line.text.trim())
    .filter(Boolean);
}

/**
 * Converts GPT pause markers to MiniMax TTS format (<#4#>).
 */
export function normalizePauseMarkers(script: string): string {
  if (typeof script !== "string") {
    throw new Error("Meditation script is empty");
  }
  return script
    .replace(/[\(\[]\s*pause\s*[\)\]]/gi, "<#4#>")
    .replace(/-{2,}pause-{2,}/gi, "<#4#>");
}

/** Counts pause markers in a script. */
export function countPauseMarkers(script: string): number {
  if (typeof script !== "string") {
    throw new Error("Meditation script is empty");
  }
  return (script.match(/<#\d+#>/g) || []).length;
}

/** Counts spoken English words in a script (pause markers excluded). */
export function countScriptWords(script: string): number {
  if (typeof script !== "string") {
    throw new Error("Meditation script is empty");
  }
  const withoutPauses = script.replace(/<#\d+#>/g, " ");
  return withoutPauses.split(/\s+/).filter(Boolean).length;
}

/** Sums pause-marker seconds in a script (<#4#> → 4). */
export function sumPauseMarkerSeconds(script: string): number {
  if (typeof script !== "string") {
    throw new Error("Meditation script is empty");
  }
  let total = 0;
  for (const match of script.matchAll(/<#(\d+)#>/g)) {
    total += parseInt(match[1], 10);
  }
  return total;
}
