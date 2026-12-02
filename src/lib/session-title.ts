const SKIPPED = new Set([
  "a",
  "an",
  "the",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "with",
  "from",
  "by",
  "about",
  "as",
  "into",
  "like",
  "through",
  "after",
  "over",
  "between",
  "out",
  "against",
  "during",
  "without",
  "before",
  "under",
  "around",
  "among",
  "past",
]);

function capitalize(word: string): string {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** Title from the first five content words of a prompt. No model call. */
export function titleFromPrompt(prompt: string): string {
  const words = prompt
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, ""))
    .filter(Boolean)
    .filter((word) => !SKIPPED.has(word.toLowerCase()));
  const picked = words.slice(0, 5).map(capitalize);
  return picked.join(" ") || "Session";
}
