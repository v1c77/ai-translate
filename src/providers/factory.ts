import { AnthropicProvider } from './anthropic.js';
import { CustomHttpProvider } from './custom.js';
import { DeepSeekProvider } from './deepseek.js';
import { GeminiProvider } from './gemini.js';
import { OpenAIProvider } from './openai.js';
import type {
  EngineDescriptor,
  ProviderSettingsSnapshot,
  TranslationProvider,
} from './types.js';

export function listAvailableEngines(settings: ProviderSettingsSnapshot): EngineDescriptor[] {
  const list: EngineDescriptor[] = [
    {
      id: 'openai',
      name: 'openai',
      kind: 'openai',
      detail: `OpenAI · ${settings.openai.model}`,
      configured: Boolean(settings.openai.apiKey.trim()),
    },
    {
      id: 'anthropic',
      name: 'anthropic',
      kind: 'anthropic',
      detail: `Anthropic · ${settings.anthropic.model}`,
      configured: Boolean(settings.anthropic.apiKey.trim()),
    },
    {
      id: 'gemini',
      name: 'gemini',
      kind: 'gemini',
      detail: `Google Gemini · ${settings.gemini.model}`,
      configured: Boolean(settings.gemini.apiKey.trim()),
    },
    {
      id: 'deepseek',
      name: 'deepseek',
      kind: 'deepseek',
      detail: `DeepSeek · ${settings.deepseek.model}`,
      configured: Boolean(settings.deepseek.apiKey.trim()),
    },
  ];

  const seen = new Set(list.map((e) => e.id));
  for (const custom of settings.customEngines) {
    if (!custom || custom.enabled === false) {
      continue;
    }
    const name = (custom.name ?? '').trim();
    if (!name || seen.has(name)) {
      continue;
    }
    seen.add(name);
    let hostDetail = custom.apiUrl;
    try {
      hostDetail = new URL(custom.apiUrl).host;
    } catch {
      // keep raw
    }
    const model =
      custom.body &&
      typeof custom.body === 'object' &&
      'model' in (custom.body as Record<string, unknown>)
        ? String((custom.body as Record<string, unknown>).model)
        : '';
    list.push({
      id: name,
      name,
      kind: 'custom',
      detail: `Custom · ${model ? `${model} @ ` : ''}${hostDetail}`,
      configured: Boolean(custom.apiUrl?.trim()),
    });
  }

  return list;
}

export function createProvider(
  engineName: string,
  settings: ProviderSettingsSnapshot,
): TranslationProvider {
  const name = (engineName || settings.defaultEngine || 'openai').trim();

  switch (name) {
    case 'openai':
      return new OpenAIProvider(
        {
          ...settings.openai,
          customPrompt: settings.customPrompt,
        },
        settings.stream,
      );
    case 'anthropic':
      return new AnthropicProvider(
        {
          ...settings.anthropic,
          customPrompt: settings.customPrompt,
        },
        settings.stream,
      );
    case 'gemini':
      return new GeminiProvider(
        {
          ...settings.gemini,
          customPrompt: settings.customPrompt,
        },
        settings.stream,
      );
    case 'deepseek':
      return new DeepSeekProvider(
        {
          ...settings.deepseek,
          customPrompt: settings.customPrompt,
        },
        settings.stream,
      );
    default: {
      const custom = settings.customEngines.find(
        (c) => c && c.enabled !== false && c.name?.trim() === name,
      );
      if (!custom) {
        throw new Error(
          `Unknown or disabled AI translation engine "${name}". Configure it in aiTranslate.customEngines or pick openai/anthropic/gemini/deepseek.`,
        );
      }
      return new CustomHttpProvider(custom, settings.stream, settings.customPrompt);
    }
  }
}
