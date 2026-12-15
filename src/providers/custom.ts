import {
  buildSystemPrompt,
  buildUserPrompt,
  type CodeContext,
  type CustomEngineConfig,
  type TranslateContext,
  type TranslateRequest,
  type TranslationProvider,
} from './types.js';
import {
  consumeNDJSONStream,
  consumeSSEStream,
  fetchWithTimeout,
  interpolateTemplate,
  resolveJsonPath,
} from './http.js';

const DEFAULT_JOIN_DELIMITER = '\n$AI_TRANSLATE_SPLIT$\n';

function mapLanguage(
  lang: string,
  mapping?: Record<string, string>,
  allowAuto = false,
): string {
  if (!lang) {
    return allowAuto ? 'auto' : '';
  }
  if (allowAuto && lang.toLowerCase() === 'auto') {
    if (mapping) {
      for (const [k, v] of Object.entries(mapping)) {
        if (k.toLowerCase() === 'auto' || v.toLowerCase() === 'auto') {
          return v;
        }
      }
    }
    return 'auto';
  }
  if (!mapping || Object.keys(mapping).length === 0) {
    return lang;
  }
  const lower = lang.trim().toLowerCase();
  for (const [k, v] of Object.entries(mapping)) {
    if (k.toLowerCase() === lower || v.toLowerCase() === lower) {
      return v;
    }
  }
  return lang;
}

export class CustomHttpProvider implements TranslationProvider {
  readonly id: string;
  readonly name: string;
  readonly kind = 'custom' as const;
  private readonly cfg: CustomEngineConfig;
  private readonly globalStreamEnabled: boolean;
  private readonly customPrompt?: string;

  constructor(
    cfg: CustomEngineConfig,
    globalStreamEnabled = true,
    customPrompt?: string,
  ) {
    this.cfg = cfg;
    this.globalStreamEnabled = globalStreamEnabled;
    this.customPrompt = customPrompt;
    this.id = cfg.name.trim();
    this.name = cfg.name.trim();
  }

  get configFingerprint(): string {
    return `custom:${this.id}:${this.cfg.apiUrl}:${JSON.stringify(this.cfg.body ?? {})}:${this.cfg.responsePath ?? ''}`;
  }

  validateConfig(): string | null {
    if (!this.cfg.name?.trim()) {
      return 'Custom engine name is required.';
    }
    if (!this.cfg.apiUrl?.trim()) {
      return `Custom engine "${this.cfg.name}" is missing apiUrl.`;
    }
    try {
      new URL(this.cfg.apiUrl);
    } catch {
      return `Custom engine "${this.cfg.name}" has an invalid apiUrl: ${this.cfg.apiUrl}`;
    }
    const method = (this.cfg.method ?? 'POST').toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
      return `Custom engine "${this.cfg.name}" method must be GET or POST.`;
    }
    return null;
  }

  async translate(req: TranslateRequest): Promise<string> {
    const result = await this.execute(
      req.text,
      req.from,
      req.to,
      'none',
      req.signal,
      req.onChunk,
      req.context,
      req.codeContext,
      req.includePhonetic,
    );
    if (typeof result === 'string') {
      return result.trim();
    }
    return result.join('\n').trim();
  }

  async translateBatch(
    texts: string[],
    from: string,
    to: string,
    signal?: AbortSignal,
  ): Promise<string[]> {
    const strategy = this.cfg.batchStrategy ?? 'none';
    if (strategy === 'none' || texts.length <= 1) {
      return Promise.all(
        texts.map((text) => this.translate({ text, from, to, signal })),
      );
    }
    const delimiter = this.cfg.joinDelimiter || DEFAULT_JOIN_DELIMITER;
    const payloadText = strategy === 'array' ? texts : texts.join(delimiter);
    const result = await this.execute(payloadText, from, to, strategy, signal);
    if (Array.isArray(result) && result.length === texts.length) {
      return result.map((s) => s.trim());
    }
    if (typeof result === 'string' && strategy === 'join') {
      const parts = result.split(delimiter.trim()).map((s) => s.trim());
      if (parts.length === texts.length) {
        return parts;
      }
    }
    return Promise.all(
      texts.map((text) => this.translate({ text, from, to, signal })),
    );
  }

  private shouldRequestStream(
    hasCallback: boolean,
    strategy: 'none' | 'join' | 'array',
    bodyObj: unknown,
  ): boolean {
    if (strategy !== 'none') {
      return false;
    }
    // Respect explicit config on the custom engine first
    if (typeof this.cfg.stream === 'boolean') {
      return this.cfg.stream && hasCallback;
    }
    if (
      bodyObj !== null &&
      typeof bodyObj === 'object' &&
      !Array.isArray(bodyObj) &&
      'stream' in (bodyObj as Record<string, unknown>)
    ) {
      const bodyStream = (bodyObj as Record<string, unknown>).stream;
      if (bodyStream === true) {
        return true;
      }
      if (bodyStream === false) {
        return false;
      }
    }
    return this.globalStreamEnabled && hasCallback;
  }

  private extractDelta(parsedChunk: unknown): string {
    const streamPath =
      this.cfg.streamResponsePath?.trim() || 'choices.0.delta.content';
    const val = resolveJsonPath(parsedChunk, streamPath);
    if (typeof val === 'string' && val.length > 0) {
      return val;
    }
    // Fallback for Ollama NDJSON (`{ "response": "..." }`) when streamResponsePath wasn't customized
    if (!this.cfg.streamResponsePath) {
      const ollamaVal = resolveJsonPath(parsedChunk, 'response');
      if (typeof ollamaVal === 'string' && ollamaVal.length > 0) {
        return ollamaVal;
      }
    }
    return '';
  }

  private async execute(
    text: string | string[],
    from: string,
    to: string,
    strategy: 'none' | 'join' | 'array',
    signal?: AbortSignal,
    onChunk?: (delta: string, accumulated: string) => void,
    context?: TranslateContext,
    codeContext?: CodeContext,
    includePhonetic?: boolean,
  ): Promise<string | string[]> {
    const err = this.validateConfig();
    if (err) {
      throw new Error(err);
    }

    const mappedFrom = mapLanguage(from, this.cfg.fromLanguages, true);
    const mappedTo = mapLanguage(to, this.cfg.toLanguages, false);
    const systemPrompt = buildSystemPrompt(
      context ?? 'general',
      this.customPrompt,
      Boolean(includePhonetic),
    );
    const prompt = Array.isArray(text)
      ? buildUserPrompt({ text: text.join('\n'), from: mappedFrom, to: mappedTo, context, codeContext })
      : buildUserPrompt({ text, from: mappedFrom, to: mappedTo, context, codeContext });
    const vars = { from: mappedFrom, to: mappedTo, text, systemPrompt, prompt };

    const method = ((this.cfg.method ?? 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST') as
      | 'GET'
      | 'POST';

    const url = new URL(this.cfg.apiUrl.trim());
    if (this.cfg.query) {
      const resolvedQuery = interpolateTemplate(this.cfg.query, vars) as Record<string, unknown>;
      for (const [k, v] of Object.entries(resolvedQuery)) {
        if (v !== undefined && v !== null) {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers: Record<string, string> = {};
    if (this.cfg.headers) {
      const resolvedHeaders = interpolateTemplate(this.cfg.headers, vars) as Record<string, unknown>;
      for (const [k, v] of Object.entries(resolvedHeaders)) {
        if (v !== undefined && v !== null) {
          headers[k] = String(v);
        }
      }
    }

    const wantStream = this.shouldRequestStream(Boolean(onChunk), strategy, this.cfg.body);

    let bodyStr: string | undefined;
    if (method !== 'GET' && this.cfg.body !== undefined) {
      const resolvedBody = interpolateTemplate(this.cfg.body, vars);
      if (typeof resolvedBody === 'string') {
        bodyStr = resolvedBody;
      } else {
        const bodyRecord =
          resolvedBody !== null && typeof resolvedBody === 'object' && !Array.isArray(resolvedBody)
            ? { ...(resolvedBody as Record<string, unknown>) }
            : resolvedBody;
        if (
          bodyRecord !== null &&
          typeof bodyRecord === 'object' &&
          !Array.isArray(bodyRecord) &&
          typeof this.cfg.stream === 'boolean'
        ) {
          (bodyRecord as Record<string, unknown>).stream = wantStream;
        } else if (
          bodyRecord !== null &&
          typeof bodyRecord === 'object' &&
          !Array.isArray(bodyRecord) &&
          'stream' in (bodyRecord as Record<string, unknown>) &&
          !onChunk &&
          strategy !== 'none'
        ) {
          (bodyRecord as Record<string, unknown>).stream = false;
        }
        bodyStr = JSON.stringify(bodyRecord);
        const hasContentType = Object.keys(headers).some(
          (k) => k.toLowerCase() === 'content-type',
        );
        if (!hasContentType) {
          headers['Content-Type'] = 'application/json';
        }
      }
    }

    const resp = await fetchWithTimeout({
      url: url.toString(),
      method,
      headers,
      body: bodyStr,
      timeoutMs: this.cfg.timeout ?? 30000,
      signal,
    });

    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      throw new Error(
        `Custom engine "${this.name}" failed (${resp.status} ${resp.statusText})${detail ? `: ${detail.slice(0, 300)}` : ''}`,
      );
    }

    const contentType = (resp.headers.get('content-type') ?? '').toLowerCase();

    // Handle SSE stream (OpenAI-compatible / Magpie / GLM / Qwen / DeepSeek)
    if (contentType.includes('text/event-stream')) {
      let accumulated = '';
      await consumeSSEStream(
        resp,
        (raw) => {
          try {
            const parsedChunk = JSON.parse(raw);
            const delta = this.extractDelta(parsedChunk);
            if (delta) {
              accumulated += delta;
              onChunk?.(delta, accumulated);
            }
          } catch {
            // ignore non-JSON SSE frames
          }
        },
        signal,
      );
      if (!accumulated.trim()) {
        throw new Error(`Custom engine "${this.name}" SSE stream returned empty content.`);
      }
      return accumulated;
    }

    // Handle NDJSON stream (Ollama)
    if (contentType.includes('application/x-ndjson') || contentType.includes('application/ndjson')) {
      let accumulated = '';
      await consumeNDJSONStream(
        resp,
        (parsedChunk) => {
          const delta = this.extractDelta(parsedChunk);
          if (delta) {
            accumulated += delta;
            onChunk?.(delta, accumulated);
          }
        },
        signal,
      );
      if (!accumulated.trim()) {
        throw new Error(`Custom engine "${this.name}" NDJSON stream returned empty content.`);
      }
      return accumulated;
    }

    // Non-streaming fallback (application/json or text/plain)
    const parsed: unknown = contentType.includes('application/json')
      ? await resp.json()
      : await resp.text();

    const responsePath =
      this.cfg.responsePath !== undefined ? this.cfg.responsePath : 'choices.0.message.content';
    const extracted =
      typeof parsed === 'string' && !responsePath.trim()
        ? parsed
        : resolveJsonPath(parsed, responsePath);

    if (typeof extracted === 'string') {
      onChunk?.(extracted, extracted);
      return extracted;
    }
    if (typeof extracted === 'number' || typeof extracted === 'boolean') {
      const s = String(extracted);
      onChunk?.(s, s);
      return s;
    }
    if (
      Array.isArray(extracted) &&
      extracted.every((x) => typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean')
    ) {
      return extracted.map(String);
    }

    throw new Error(
      `Custom engine "${this.name}" responsePath "${responsePath}" did not resolve to a string or string[].`,
    );
  }
}
