import { createHash } from 'node:crypto';
import { createProvider } from '../providers/factory.js';
import type { CodeContext, TranslateContext } from '../providers/types.js';
import { translateGroupedWithFallback } from './batcher.js';
import { TranslationCache } from './cache.js';
import { getConfig } from './config.js';
import { shouldSkipSameLanguage } from './languageDetect.js';
import type { Logger } from './logger.js';
import { isShortWordOrIdentifier } from './pronunciation.js';
import { RequestScheduler } from './scheduler.js';

export interface TranslateOptions {
  from?: string;
  to?: string;
  engine?: string;
  context?: TranslateContext;
  codeContext?: CodeContext;
  skipLanguageDetect?: boolean;
  signal?: AbortSignal;
  onChunk?: (delta: string, accumulated: string) => void;
}

export class TranslationService {
  private readonly cache = new TranslationCache(2000);
  private readonly scheduler: RequestScheduler;
  private readonly logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
    const cfg = getConfig();
    this.scheduler = new RequestScheduler(
      cfg.optimize.concurrencyNum,
      cfg.optimize.requestGapDelay,
    );
  }

  syncLimits(): void {
    const cfg = getConfig();
    this.scheduler.updateLimits(
      cfg.optimize.concurrencyNum,
      cfg.optimize.requestGapDelay,
    );
  }

  clearCache(): void {
    this.cache.clear();
    this.logger.info('Translation cache cleared.');
  }

  async translate(text: string, opts: TranslateOptions = {}): Promise<string> {
    const trimmed = text.trim();
    if (!trimmed) {
      return text;
    }

    const cfg = getConfig();
    const engineName = opts.engine ?? cfg.defaultEngine;
    const from = opts.from ?? 'auto';
    const to = opts.to ?? cfg.parentLanguage;
    const context = opts.context ?? 'general';

    // Only allow same-language skip for pure prose contexts; code symbols,
    // diagnostics, hover selections, and terminal outputs remain valuable even
    // when source and target share the same language (e.g. English -> English).
    const proseOnlyContext =
      context === 'comment' || context === 'markdown' || context === 'gitCommit';
    if (
      !opts.skipLanguageDetect &&
      proseOnlyContext &&
      cfg.optimize.enableLanguageDetect &&
      shouldSkipSameLanguage(trimmed, to, cfg.optimize.languageDetectSize)
    ) {
      this.logger.info(`Skip translation (already ${to}): "${trimmed.slice(0, 40)}"`);
      opts.onChunk?.(text, text);
      return text;
    }

    const provider = createProvider(engineName, cfg);
    const ctxHash =
      opts.codeContext?.surroundingCode || opts.codeContext?.definitionCode
        ? createHash('sha1')
            .update(
              `${opts.codeContext.languageId ?? ''}|${opts.codeContext.fileName ?? ''}|${opts.codeContext.surroundingCode ?? ''}|${opts.codeContext.definitionCode ?? ''}`,
            )
            .digest('hex')
            .slice(0, 10)
        : '';
    const includePhonetic =
      cfg.pronunciation.showPhonetic &&
      (context === 'symbol' ||
        ((context === 'hover' || context === 'general') &&
          isShortWordOrIdentifier(trimmed)));
    const cacheKey = `${provider.configFingerprint}|${context}|${includePhonetic ? 'p1' : 'p0'}|${ctxHash}|${from}|${to}|${trimmed}`;

    if (cfg.cacheTime > 0) {
      const cached = this.cache.get(cacheKey);
      if (cached !== undefined) {
        opts.onChunk?.(cached, cached);
        return cached;
      }
    }

    this.scheduler.updateLimits(
      cfg.optimize.concurrencyNum,
      cfg.optimize.requestGapDelay,
    );

    const start = Date.now();
    // Skip in-flight dedup when a streaming callback is attached so each live UI receives chunks
    const dedupKey = opts.onChunk ? undefined : cacheKey;
    try {
      const translated = await this.scheduler.schedule(dedupKey, () =>
        provider.translate({
          text: trimmed,
          from,
          to,
          context,
          codeContext: opts.codeContext,
          includePhonetic,
          signal: opts.signal,
          onChunk: cfg.stream ? opts.onChunk : undefined,
        }),
      );
      if (!cfg.stream && opts.onChunk) {
        opts.onChunk(translated, translated);
      }

      if (cfg.cacheTime > 0) {
        this.cache.set(cacheKey, translated, cfg.cacheTime);
      }

      const elapsed = Date.now() - start;
      this.logger.info(
        `[${provider.name}] (${from} -> ${to}, ${elapsed}ms) "${trimmed.slice(0, 60).replace(/\n/g, '\\n')}" => "${translated.slice(0, 60).replace(/\n/g, '\\n')}"`,
      );
      if (cfg.openOutputPanel) {
        this.logger.show(true);
      }
      return translated;
    } catch (err) {
      this.logger.error(`[${provider.name}] Translation failed:`, err);
      throw err;
    }
  }

  async translateMany(
    texts: string[],
    opts: TranslateOptions = {},
    onProgress?: (done: number, total: number) => void,
  ): Promise<string[]> {
    if (texts.length === 0) {
      return [];
    }
    const cfg = getConfig();
    const maxBatchChars = cfg.optimize.translateBatchSize;

    return translateGroupedWithFallback(
      texts,
      maxBatchChars,
      (chunk) => this.translate(chunk, opts),
      onProgress,
    );
  }
}
