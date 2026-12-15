import {
  buildSystemPrompt,
  buildUserPrompt,
  type OpenAIProviderConfig,
  type TranslateRequest,
  type TranslationProvider,
} from './types.js';
import { consumeSSEStream, fetchWithTimeout, trimTrailingSlash } from './http.js';

export class OpenAIProvider implements TranslationProvider {
  readonly id = 'openai';
  readonly name = 'OpenAI';
  readonly kind = 'openai' as const;
  private readonly cfg: OpenAIProviderConfig;
  private readonly streamEnabled: boolean;

  constructor(cfg: OpenAIProviderConfig, streamEnabled = true) {
    this.cfg = cfg;
    this.streamEnabled = streamEnabled;
  }

  get configFingerprint(): string {
    return `openai:${this.cfg.baseUrl}:${this.cfg.model}:${this.cfg.customPrompt ?? ''}`;
  }

  validateConfig(): string | null {
    if (!this.cfg.apiKey.trim()) {
      return 'OpenAI API key is not configured (set aiTranslate.openai.apiKey).';
    }
    if (!this.cfg.model.trim()) {
      return 'OpenAI model is not configured (set aiTranslate.openai.model).';
    }
    return null;
  }

  async translate(req: TranslateRequest): Promise<string> {
    const err = this.validateConfig();
    if (err) {
      throw new Error(err);
    }

    const baseUrl = trimTrailingSlash(this.cfg.baseUrl || 'https://api.openai.com/v1');
    const url = baseUrl.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl}/chat/completions`;
    const wantStream = this.streamEnabled && Boolean(req.onChunk);

    const payload = {
      model: this.cfg.model.trim(),
      messages: [
        { role: 'system', content: buildSystemPrompt(req.context, this.cfg.customPrompt, req.includePhonetic) },
        { role: 'user', content: buildUserPrompt(req) },
      ],
      stream: wantStream,
    };

    const resp = await fetchWithTimeout({
      url,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.cfg.apiKey.trim()}`,
      },
      body: JSON.stringify(payload),
      timeoutMs: this.cfg.timeout,
      signal: req.signal,
    });

    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      throw new Error(`OpenAI request failed (${resp.status} ${resp.statusText})${detail ? `: ${detail.slice(0, 300)}` : ''}`);
    }

    const contentType = resp.headers.get('content-type') ?? '';
    if (wantStream && contentType.includes('text/event-stream')) {
      let accumulated = '';
      await consumeSSEStream(
        resp,
        (raw) => {
          try {
            const chunk = JSON.parse(raw) as {
              choices?: Array<{ delta?: { content?: string | null } }>;
            };
            const delta = chunk.choices?.[0]?.delta?.content;
            if (typeof delta === 'string' && delta.length > 0) {
              accumulated += delta;
              req.onChunk?.(delta, accumulated);
            }
          } catch {
            // ignore non-JSON SSE frames
          }
        },
        req.signal,
      );
      if (!accumulated.trim()) {
        throw new Error('OpenAI stream ended without content');
      }
      return accumulated.trim();
    }

    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new Error('OpenAI response did not contain choices[0].message.content');
    }
    const result = content.trim();
    req.onChunk?.(result, result);
    return result;
  }
}
