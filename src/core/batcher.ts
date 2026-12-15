export const BATCH_SENTINEL = '<<<AI_TRANSLATE_SEG>>>';

export interface BatchGroup {
  indices: number[];
  texts: string[];
}

export function groupForBatching(texts: string[], maxBatchChars: number): BatchGroup[] {
  if (maxBatchChars <= 1) {
    return texts.map((text, idx) => ({ indices: [idx], texts: [text] }));
  }

  const groups: BatchGroup[] = [];
  let current: BatchGroup = { indices: [], texts: [] };
  let currentChars = 0;

  for (let i = 0; i < texts.length; i++) {
    const t = texts[i];
    const added = t.length + BATCH_SENTINEL.length + 2;
    if (current.texts.length > 0 && currentChars + added > maxBatchChars) {
      groups.push(current);
      current = { indices: [i], texts: [t] };
      currentChars = t.length;
    } else {
      current.indices.push(i);
      current.texts.push(t);
      currentChars += added;
    }
  }
  if (current.texts.length > 0) {
    groups.push(current);
  }
  return groups;
}

export async function translateGroupedWithFallback(
  texts: string[],
  maxBatchChars: number,
  translateSingle: (text: string) => Promise<string>,
  onProgress?: (completedCount: number, total: number) => void,
): Promise<string[]> {
  const results = new Array<string>(texts.length);
  const groups = groupForBatching(texts, maxBatchChars);
  let completed = 0;

  await Promise.all(
    groups.map(async (group) => {
      if (group.texts.length === 1) {
        const idx = group.indices[0];
        results[idx] = await translateSingle(group.texts[0]);
        completed += 1;
        onProgress?.(completed, texts.length);
        return;
      }

      // Skip joining if any item already contains the sentinel
      const hasConflict = group.texts.some((t) => t.includes(BATCH_SENTINEL));
      if (!hasConflict) {
        const joined = group.texts.join(`\n${BATCH_SENTINEL}\n`);
        try {
          const translatedJoined = await translateSingle(joined);
          const split = translatedJoined
            .split(BATCH_SENTINEL)
            .map((part) => part.replace(/^\r?\n|\r?\n$/g, ''));
          if (split.length === group.texts.length) {
            for (let j = 0; j < group.indices.length; j++) {
              results[group.indices[j]] = split[j];
            }
            completed += group.indices.length;
            onProgress?.(completed, texts.length);
            return;
          }
        } catch {
          // Fall through to individual translation
        }
      }

      // Fallback: translate each item individually
      for (let j = 0; j < group.indices.length; j++) {
        const idx = group.indices[j];
        results[idx] = await translateSingle(group.texts[j]);
        completed += 1;
        onProgress?.(completed, texts.length);
      }
    }),
  );

  return results;
}
