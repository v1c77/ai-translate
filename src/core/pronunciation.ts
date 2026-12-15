/**
 * Normalizes a code identifier, symbol, or selected text into natural speakable
 * words for TTS engines (splitting camelCase, PascalCase, snake_case, and
 * stripping code/markdown punctuation).
 */
export function normalizeTextForSpeech(raw: string, maxChars = 400): string {
  const cleaned = raw
    // Strip markdown inline code ticks & quotes
    .replace(/[`"']/g, ' ')
    // Strip C++ / Rust / Go scope/member operators into spaces
    .replace(/(::|->|\.)/g, ' ')
    // Replace underscores, hyphens, slashes with spaces
    .replace(/[_\-/\\]+/g, ' ')
    // Split camelCase / PascalCase boundaries: ValidateRange -> Validate Range
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    // Drop non-word noise except apostrophes, commas, periods
    .replace(/[^A-Za-z0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af\s,.'!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxChars) {
    return cleaned;
  }
  return cleaned.slice(0, maxChars).trim();
}

/**
 * Extracts the primary identifier name from a hover target (e.g.
 * `func isClusterConfigEvent(...)` or `variable \`BM_Foo\``) so clicking
 * Pronounce on a symbol hover speaks the symbol name rather than the whole signature.
 */
export function extractSpeakableSymbol(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return '';
  }

  // Prefer inline backticked identifier from clangd metadata (e.g. `### variable \`BM_Foo\``)
  const backtickMatch = trimmed.match(/`([A-Za-z_][A-Za-z0-9_:]*)`/);
  if (backtickMatch) {
    return normalizeTextForSpeech(backtickMatch[1]);
  }

  // Go/TS/Rust/Python function signature: `func (r *Foo) bar(...)` or `function bar(...)`
  const funcMatch = trimmed.match(
    /\b(?:func(?:\s*\([^)]*\))?|function|def|fn|class|struct|interface|type)\s+([A-Za-z_][A-Za-z0-9_]*)/,
  );
  if (funcMatch) {
    return normalizeTextForSpeech(funcMatch[1]);
  }

  // C++ signature: `auto ValidateRange(...)` or `void Run()`
  const callNameMatch = trimmed.match(/([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
  if (callNameMatch) {
    return normalizeTextForSpeech(callNameMatch[1]);
  }

  return normalizeTextForSpeech(trimmed);
}

/**
 * Returns true if the target text is a single word, short phrase, or compound
 * identifier where showing IPA phonetic transcription is helpful.
 */
export function isShortWordOrIdentifier(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 80 || trimmed.includes('\n')) {
    return false;
  }
  // Must contain at least some Latin letters
  if (!/[A-Za-z]{2,}/.test(trimmed)) {
    return false;
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  return words.length <= 4;
}
