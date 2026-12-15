export type DetectedLanguage =
  | 'chinese'
  | 'japanese'
  | 'korean'
  | 'english'
  | 'russian'
  | 'arabic'
  | 'unknown';

export function detectLanguage(text: string, maxChars = 200): DetectedLanguage {
  const sample = text.slice(0, Math.max(10, maxChars));
  let han = 0;
  let kana = 0;
  let hangul = 0;
  let latin = 0;
  let cyrillic = 0;
  let arabic = 0;

  for (const ch of sample) {
    const cp = ch.codePointAt(0) ?? 0;
    if (
      (cp >= 0x4e00 && cp <= 0x9fff) ||
      (cp >= 0x3400 && cp <= 0x4dbf) ||
      (cp >= 0xf900 && cp <= 0xfaff)
    ) {
      han++;
    } else if ((cp >= 0x3040 && cp <= 0x30ff) || (cp >= 0x31f0 && cp <= 0x31ff)) {
      kana++;
    } else if ((cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0x1100 && cp <= 0x11ff)) {
      hangul++;
    } else if ((cp >= 0x0041 && cp <= 0x005a) || (cp >= 0x0061 && cp <= 0x007a)) {
      latin++;
    } else if (cp >= 0x0400 && cp <= 0x04ff) {
      cyrillic++;
    } else if (cp >= 0x0600 && cp <= 0x06ff) {
      arabic++;
    }
  }

  const total = han + kana + hangul + latin + cyrillic + arabic;
  if (total === 0) {
    return 'unknown';
  }
  if (kana >= 2 || (kana > 0 && kana + han > latin)) {
    return 'japanese';
  }
  if (hangul >= 2 || (hangul > 0 && hangul >= han && hangul >= latin)) {
    return 'korean';
  }
  if (han >= 2 && han * 3 >= total) {
    return 'chinese';
  }
  if (cyrillic >= 3 && cyrillic >= latin) {
    return 'russian';
  }
  if (arabic >= 3 && arabic >= latin) {
    return 'arabic';
  }
  if (latin >= 2 && han === 0 && kana === 0 && hangul === 0) {
    return 'english';
  }
  if (han > 0 && han >= latin / 3) {
    return 'chinese';
  }
  return 'unknown';
}

export function normalizeTargetLanguageGroup(targetLanguage: string): DetectedLanguage {
  const lower = targetLanguage.trim().toLowerCase();
  if (
    lower.includes('chinese') ||
    lower.startsWith('zh') ||
    lower.includes('中文') ||
    lower.includes('汉语')
  ) {
    return 'chinese';
  }
  if (lower.includes('japanese') || lower === 'ja' || lower.includes('日本')) {
    return 'japanese';
  }
  if (lower.includes('korean') || lower === 'ko' || lower.includes('韩')) {
    return 'korean';
  }
  if (lower.includes('english') || lower === 'en' || lower.includes('英')) {
    return 'english';
  }
  if (lower.includes('russian') || lower === 'ru' || lower.includes('俄')) {
    return 'russian';
  }
  if (lower.includes('arabic') || lower === 'ar' || lower.includes('阿拉伯')) {
    return 'arabic';
  }
  return 'unknown';
}

export function shouldSkipSameLanguage(
  text: string,
  targetLanguage: string,
  maxChars = 200,
): boolean {
  const detected = detectLanguage(text, maxChars);
  if (detected === 'unknown') {
    return false;
  }
  const target = normalizeTargetLanguageGroup(targetLanguage);
  if (target === 'unknown') {
    return false;
  }
  return detected === target;
}
