export interface HttpRequestOptions {
  url: string;
  method: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export async function fetchWithTimeout(opts: HttpRequestOptions): Promise<Response> {
  const controller = new AbortController();
  const timeout = Math.max(1000, opts.timeoutMs || 30000);
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeout}ms`)), timeout);

  const onExternalAbort = () => {
    controller.abort(opts.signal?.reason ?? new Error('Request aborted'));
  };
  if (opts.signal) {
    if (opts.signal.aborted) {
      clearTimeout(timer);
      throw new Error('Request aborted');
    }
    opts.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    return await fetch(opts.url, {
      method: opts.method,
      headers: opts.headers,
      body: opts.method === 'GET' ? undefined : opts.body,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(opts.signal?.aborted ? 'Translation cancelled' : `Request timed out after ${timeout}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (opts.signal) {
      opts.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function parseResponsePath(pathExpr: string): string[] {
  const segments: string[] = [];
  const trimmed = pathExpr.trim();
  if (!trimmed) {
    return segments;
  }
  trimmed.replace(/[^.[\]]+|\[(.*?)\]/g, (full, bracketed: string | undefined) => {
    const raw = typeof bracketed === 'string' ? bracketed.trim() : full.trim();
    if (!raw) {
      return '';
    }
    const unquoted =
      (raw.startsWith('"') && raw.endsWith('"')) ||
      (raw.startsWith("'") && raw.endsWith("'"))
        ? raw.slice(1, -1)
        : raw;
    segments.push(unquoted);
    return '';
  });
  return segments;
}

export function resolveJsonPath(data: unknown, pathExpr: string): unknown {
  if (!pathExpr || !pathExpr.trim()) {
    return data;
  }
  const segments = parseResponsePath(pathExpr);
  let cur: unknown = data;
  for (const seg of segments) {
    if (cur === null || cur === undefined) {
      return undefined;
    }
    if (Array.isArray(cur) && /^\d+$/.test(seg)) {
      cur = cur[Number(seg)];
      continue;
    }
    if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[seg];
      continue;
    }
    return undefined;
  }
  return cur;
}

const PLACEHOLDER_RE = /{{\s*(from|to|text|systemPrompt|prompt)\s*}}/g;

export interface TemplateVars {
  from: string;
  to: string;
  text: string | string[];
  systemPrompt?: string;
  prompt?: string;
}

export function interpolateTemplate(
  value: unknown,
  vars: TemplateVars,
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => interpolateTemplate(item, vars));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = interpolateTemplate(v, vars);
    }
    return out;
  }
  if (typeof value !== 'string') {
    return value;
  }
  if (value.trim() === '{{text}}' && Array.isArray(vars.text)) {
    return vars.text;
  }
  return value.replace(
    PLACEHOLDER_RE,
    (_, key: 'from' | 'to' | 'text' | 'systemPrompt' | 'prompt') => {
      const v = vars[key];
      if (v === undefined) {
        return '';
      }
      return Array.isArray(v) ? v.join('\n') : v;
    },
  );
}

export function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * Reads an SSE (`text/event-stream`) HTTP response line by line and calls
 * `onEvent` for each `data:` payload (stopping on `[DONE]`).
 */
export async function consumeSSEStream(
  resp: Response,
  onEvent: (data: string, eventName?: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!resp.body) {
    throw new Error('Streaming response has no body');
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let currentEvent: string | undefined;

  try {
    while (true) {
      if (signal?.aborted) {
        throw new Error('Translation cancelled');
      }
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });

      let newlineIdx: number;
      while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newlineIdx).replace(/\r$/, '');
        buffer = buffer.slice(newlineIdx + 1);

        if (line === '') {
          currentEvent = undefined;
          continue;
        }
        if (line.startsWith(':')) {
          // SSE comment / keep-alive
          continue;
        }
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
          continue;
        }
        if (line.startsWith('data:')) {
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') {
            continue;
          }
          onEvent(payload, currentEvent);
        }
      }
    }

    // Flush trailing buffered line if any
    const tail = (buffer + decoder.decode()).trim();
    if (tail.startsWith('data:')) {
      const payload = tail.slice(5).trim();
      if (payload && payload !== '[DONE]') {
        onEvent(payload, currentEvent);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Reads a newline-delimited JSON stream (e.g. Ollama `/api/generate`).
 */
export async function consumeNDJSONStream(
  resp: Response,
  onJson: (obj: unknown) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!resp.body) {
    throw new Error('Streaming response has no body');
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      if (signal?.aborted) {
        throw new Error('Translation cancelled');
      }
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });

      let newlineIdx: number;
      while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (!line) {
          continue;
        }
        try {
          onJson(JSON.parse(line));
        } catch {
          // ignore malformed partial line
        }
      }
    }
    const tail = (buffer + decoder.decode()).trim();
    if (tail) {
      try {
        onJson(JSON.parse(tail));
      } catch {
        // ignore
      }
    }
  } finally {
    reader.releaseLock();
  }
}

