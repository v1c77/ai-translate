import {
  buildSystemPrompt,
  buildUserPrompt,
  type DeepSeekProviderConfig,
  type TranslateRequest,
  type TranslationProvider,
} from './types.js';
import { consumeSSEStream, fetchWithTimeout, trimTrailingSlash } from './http.js';

export class DeepSeekProvider implements TranslationProvider {
  readonly id = 'deepseek';
  readonly name = 'DeepSeek';
  readonly kind = 'deepseek' as const;
  private readonly cfg: DeepSeekProviderConfig;
  private readonly streamEnabled: boolean;

  constructor(cfg: DeepSeekProviderConfig, streamEnabled = true) {
    this.cfg = cfg;
    this.streamEnabled = streamEnabled;
  }

  get configFingerprint(): string {
    return `deepseek:${this.cfg.baseUrl}:${this.cfg.model}:${this.cfg.disableThinking}:${this.cfg.customPrompt ?? ''}`;
  }

  validateConfig(): string | null {
    if (!this.cfg.apiKey.trim()) {
      return 'DeepSeek API key is not configured (set aiTranslate.deepseek.apiKey).';
    }
    if (!this.cfg.model.trim()) {
      return 'DeepSeek model is not configured (set aiTranslate.deepseek.model).';
    }
    return null;
  }

  async translate(req: TranslateRequest): Promise<string> {
    const err = this.validateConfig();
    if (err) {
      throw new Error(err);
    }

    const baseUrl = trimTrailingSlash(this.cfg.baseUrl || 'https://api.deepseek.com');
    const url = baseUrl.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl}/chat/completions`;
    const wantStream = this.streamEnabled && Boolean(req.onChunk);

    const payload: Record<string, unknown> = {
      model: this.cfg.model.trim(),
      messages: [
        { role: 'system', content: buildSystemPrompt(req.context, this.cfg.customPrompt, req.includePhonetic) },
        { role: 'user', content: buildUserPrompt(req) },
      ],
      stream: wantStream,
    };
    if (this.cfg.disableThinking) {
      payload.thinking = { type: 'disabled' };
    }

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
      throw new Error(`DeepSeek request failed (${resp.status} ${resp.statusText})${detail ? `: ${detail.slice(0, 300)}` : ''}`);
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
            // ignore
          }
        },
        req.signal,
      );
      if (!accumulated.trim()) {
        throw new Error('DeepSeek stream ended without content');
      }
      return accumulated.trim();
    }

    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new Error('DeepSeek response did not contain choices[0].message.content');
    }
    const result = content.trim();
    req.onChunk?.(result, result);
    return result;
  }
}
