import {
  buildSystemPrompt,
  buildUserPrompt,
  type AnthropicProviderConfig,
  type TranslateRequest,
  type TranslationProvider,
} from './types.js';
import { consumeSSEStream, fetchWithTimeout, trimTrailingSlash } from './http.js';

export class AnthropicProvider implements TranslationProvider {
  readonly id = 'anthropic';
  readonly name = 'Anthropic';
  readonly kind = 'anthropic' as const;
  private readonly cfg: AnthropicProviderConfig;
  private readonly streamEnabled: boolean;

  constructor(cfg: AnthropicProviderConfig, streamEnabled = true) {
    this.cfg = cfg;
    this.streamEnabled = streamEnabled;
  }

  get configFingerprint(): string {
    return `anthropic:${this.cfg.baseUrl}:${this.cfg.model}:${this.cfg.customPrompt ?? ''}`;
  }

  validateConfig(): string | null {
    if (!this.cfg.apiKey.trim()) {
      return 'Anthropic API key is not configured (set aiTranslate.anthropic.apiKey).';
    }
    if (!this.cfg.model.trim()) {
      return 'Anthropic model is not configured (set aiTranslate.anthropic.model).';
    }
    return null;
  }

  async translate(req: TranslateRequest): Promise<string> {
    const err = this.validateConfig();
    if (err) {
      throw new Error(err);
    }

    const baseUrl = trimTrailingSlash(this.cfg.baseUrl || 'https://api.anthropic.com');
    const url = baseUrl.endsWith('/v1/messages')
      ? baseUrl
      : baseUrl.endsWith('/v1')
        ? `${baseUrl}/messages`
        : `${baseUrl}/v1/messages`;
    const wantStream = this.streamEnabled && Boolean(req.onChunk);

    const payload = {
      model: this.cfg.model.trim(),
      max_tokens: this.cfg.maxTokens || 4096,
      system: buildSystemPrompt(req.context, this.cfg.customPrompt, req.includePhonetic),
      messages: [
        { role: 'user', content: buildUserPrompt(req) },
      ],
      stream: wantStream,
    };

    const resp = await fetchWithTimeout({
      url,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.cfg.apiKey.trim(),
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(payload),
      timeoutMs: this.cfg.timeout,
      signal: req.signal,
    });

    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      throw new Error(`Anthropic request failed (${resp.status} ${resp.statusText})${detail ? `: ${detail.slice(0, 300)}` : ''}`);
    }

    const contentType = resp.headers.get('content-type') ?? '';
    if (wantStream && contentType.includes('text/event-stream')) {
      let accumulated = '';
      await consumeSSEStream(
        resp,
        (raw) => {
          try {
            const ev = JSON.parse(raw) as {
              type?: string;
              delta?: { type?: string; text?: string };
            };
            if (
              ev.type === 'content_block_delta' &&
              ev.delta?.type === 'text_delta' &&
              typeof ev.delta.text === 'string' &&
              ev.delta.text.length > 0
            ) {
              accumulated += ev.delta.text;
              req.onChunk?.(ev.delta.text, accumulated);
            }
          } catch {
            // ignore non-JSON frames
          }
        },
        req.signal,
      );
      if (!accumulated.trim()) {
        throw new Error('Anthropic stream ended without text content');
      }
      return accumulated.trim();
    }

    const data = (await resp.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const texts = (data.content ?? [])
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text as string);

    if (texts.length === 0) {
      throw new Error('Anthropic response did not contain any text content block');
    }
    const result = texts.join('').trim();
    req.onChunk?.(result, result);
    return result;
  }
}
