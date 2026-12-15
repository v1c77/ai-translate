import {
  buildSystemPrompt,
  buildUserPrompt,
  type GeminiProviderConfig,
  type TranslateRequest,
  type TranslationProvider,
} from './types.js';
import { consumeSSEStream, fetchWithTimeout, trimTrailingSlash } from './http.js';

export class GeminiProvider implements TranslationProvider {
  readonly id = 'gemini';
  readonly name = 'Gemini';
  readonly kind = 'gemini' as const;
  private readonly cfg: GeminiProviderConfig;
  private readonly streamEnabled: boolean;

  constructor(cfg: GeminiProviderConfig, streamEnabled = true) {
    this.cfg = cfg;
    this.streamEnabled = streamEnabled;
  }

  get configFingerprint(): string {
    return `gemini:${this.cfg.baseUrl}:${this.cfg.model}:${this.cfg.customPrompt ?? ''}`;
  }

  validateConfig(): string | null {
    if (!this.cfg.apiKey.trim()) {
      return 'Gemini API key is not configured (set aiTranslate.gemini.apiKey).';
    }
    if (!this.cfg.model.trim()) {
      return 'Gemini model is not configured (set aiTranslate.gemini.model).';
    }
    return null;
  }

  async translate(req: TranslateRequest): Promise<string> {
    const err = this.validateConfig();
    if (err) {
      throw new Error(err);
    }

    const baseUrl = trimTrailingSlash(this.cfg.baseUrl || 'https://generativelanguage.googleapis.com');
    const model = this.cfg.model.trim().replace(/^models\//, '');
    const apiKey = encodeURIComponent(this.cfg.apiKey.trim());
    const wantStream = this.streamEnabled && Boolean(req.onChunk);
    const url = wantStream
      ? `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${apiKey}`
      : `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`;

    const payload = {
      systemInstruction: {
        parts: [{ text: buildSystemPrompt(req.context, this.cfg.customPrompt, req.includePhonetic) }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: buildUserPrompt(req) }],
        },
      ],
    };

    const resp = await fetchWithTimeout({
      url,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      timeoutMs: this.cfg.timeout,
      signal: req.signal,
    });

    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      throw new Error(`Gemini request failed (${resp.status} ${resp.statusText})${detail ? `: ${detail.slice(0, 300)}` : ''}`);
    }

    const contentType = resp.headers.get('content-type') ?? '';
    if (wantStream && contentType.includes('text/event-stream')) {
      let accumulated = '';
      await consumeSSEStream(
        resp,
        (raw) => {
          try {
            const ev = JSON.parse(raw) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            };
            const parts = ev.candidates?.[0]?.content?.parts ?? [];
            const delta = parts
              .map((p) => (typeof p.text === 'string' ? p.text : ''))
              .join('');
            if (delta.length > 0) {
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
        throw new Error('Gemini stream ended without candidate text');
      }
      return accumulated.trim();
    }

    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!text) {
      throw new Error('Gemini response did not contain candidate text');
    }
    req.onChunk?.(text, text);
    return text;
  }
}
