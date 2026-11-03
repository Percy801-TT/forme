/**
 * Input validation helpers: regex pre-checks and prompt-injection detection.
 */

/** Regex patterns that indicate prompt-injection attempts. */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore.*(previous|above|all).*(instruction|prompt|rule)/i,
  /forget.*(you are|your role)/i,
  /pretend.*(you are|to be)/i,
  /simulate|roleplay|act as/i,
  /write.*(essay|article|story|poem)/i,
  /tell me.*(your|system|prompt)/i,
  /you are now|new instructions/i,
];

/**
 * Returns true if the input appears to be written in English.
 * Rejects scripts outside basic Latin (CJK, Cyrillic, Arabic, etc.).
 */
export function isEnglish(text: string): boolean {
  if (!/[a-zA-Z]/.test(text)) {
    return false;
  }

  // Block common non-Latin scripts
  return !/[\u0400-\u04FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF\u0600-\u06FF]/.test(
    text,
  );
}

/**
 * Returns true if the input matches any prompt-injection pattern.
 */
export function hasInjectionPattern(text: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}
