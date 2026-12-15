import * as vscode from 'vscode';
import type {
  CustomEngineConfig,
  ProviderSettingsSnapshot,
} from '../providers/types.js';
import {
  DEFAULT_NAMING_CONVENTIONS,
  type NamingConventionsMap,
} from './naming.js';

export const CONFIG_SECTION = 'aiTranslate';

export interface ExtensionConfig extends ProviderSettingsSnapshot {
  targetLanguage: string;
  parentLanguage: string;
  hover: {
    enable: boolean;
    extensions: string;
    selection: boolean;
    comment: boolean;
    diagnostics: boolean;
    prompt: boolean;
    gitCommit: boolean;
    string: boolean;
    variable: boolean;
  };
  multiLineMerge: boolean;
  openOutputPanel: boolean;
  showTerminalSelectTranslateBar: boolean;
  cacheTime: number;
  optimize: {
    concurrencyNum: number;
    requestGapDelay: number;
    enableLanguageDetect: boolean;
    languageDetectSize: number;
    translateBatchSize: number;
  };
  pronunciation: {
    showPhonetic: boolean;
    accent: 'en-US' | 'en-GB';
    rate: number;
  };
  namingConventions: NamingConventionsMap;
}

export function getConfig(): ExtensionConfig {
  const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
  return {
    defaultEngine: cfg.get<string>('defaultEngine', 'openai'),
    stream: cfg.get<boolean>('stream', true),
    targetLanguage: cfg.get<string>('targetLanguage', 'English'),
    parentLanguage: cfg.get<string>('parentLanguage', 'Chinese'),
    customPrompt: cfg.get<string>('customPrompt', ''),
    openai: {
      apiKey: cfg.get<string>('openai.apiKey', ''),
      baseUrl: cfg.get<string>('openai.baseUrl', 'https://api.openai.com/v1'),
      model: cfg.get<string>('openai.model', 'gpt-4.1-mini'),
      timeout: cfg.get<number>('openai.timeout', 30000),
    },
    anthropic: {
      apiKey: cfg.get<string>('anthropic.apiKey', ''),
      baseUrl: cfg.get<string>('anthropic.baseUrl', 'https://api.anthropic.com'),
      model: cfg.get<string>('anthropic.model', 'claude-haiku-4-5'),
      maxTokens: cfg.get<number>('anthropic.maxTokens', 4096),
      timeout: cfg.get<number>('anthropic.timeout', 30000),
    },
    gemini: {
      apiKey: cfg.get<string>('gemini.apiKey', ''),
      baseUrl: cfg.get<string>('gemini.baseUrl', 'https://generativelanguage.googleapis.com'),
      model: cfg.get<string>('gemini.model', 'gemini-2.5-flash-lite'),
      timeout: cfg.get<number>('gemini.timeout', 30000),
    },
    deepseek: {
      apiKey: cfg.get<string>('deepseek.apiKey', ''),
      baseUrl: cfg.get<string>('deepseek.baseUrl', 'https://api.deepseek.com'),
      model: cfg.get<string>('deepseek.model', 'deepseek-chat'),
      disableThinking: cfg.get<boolean>('deepseek.disableThinking', true),
      timeout: cfg.get<number>('deepseek.timeout', 30000),
    },
    customEngines: cfg.get<CustomEngineConfig[]>('customEngines', []),
    hover: {
      enable: cfg.get<boolean>('hover.enable', true),
      extensions: cfg.get<string>(
        'hover.extensions',
        'js,jsx,ts,tsx,java,py,c,h,cpp,cc,cxx,hpp,hh,hxx,rs,go,cs,php,rb,swift,kt,kts,scala,dart,lua',
      ),
      selection: cfg.get<boolean>('hover.selection', true),
      comment: cfg.get<boolean>('hover.comment', true),
      diagnostics: cfg.get<boolean>('hover.diagnostics', true),
      prompt: cfg.get<boolean>('hover.prompt', true),
      gitCommit: cfg.get<boolean>('hover.gitCommit', true),
      string: cfg.get<boolean>('hover.string', false),
      variable: cfg.get<boolean>('hover.variable', false),
    },
    multiLineMerge: cfg.get<boolean>('multiLineMerge', true),
    openOutputPanel: cfg.get<boolean>('openOutputPanel', false),
    showTerminalSelectTranslateBar: cfg.get<boolean>('showTerminalSelectTranslateBar', true),
    cacheTime: cfg.get<number>('cacheTime', 600000),
    optimize: {
      concurrencyNum: cfg.get<number>('optimize.concurrencyNum', 4),
      requestGapDelay: cfg.get<number>('optimize.requestGapDelay', 20),
      enableLanguageDetect: cfg.get<boolean>('optimize.enableLanguageDetect', false),
      languageDetectSize: cfg.get<number>('optimize.languageDetectSize', 200),
      translateBatchSize: cfg.get<number>('optimize.translateBatchSize', 500),
    },
    pronunciation: {
      showPhonetic: cfg.get<boolean>('pronunciation.showPhonetic', true),
      accent: cfg.get<'en-US' | 'en-GB'>('pronunciation.accent', 'en-US'),
      rate: cfg.get<number>('pronunciation.rate', 1.0),
    },
    namingConventions: cfg.get<NamingConventionsMap>(
      'namingConventions',
      DEFAULT_NAMING_CONVENTIONS,
    ),
  };
}

export async function updateConfig(
  key: string,
  value: unknown,
  target: vscode.ConfigurationTarget = vscode.ConfigurationTarget.Global,
): Promise<void> {
  await vscode.workspace.getConfiguration(CONFIG_SECTION).update(key, value, target);
}

export function isHoverEnabledForDocument(
  doc: vscode.TextDocument,
  extensionsSetting: string,
): boolean {
  const raw = extensionsSetting.trim();
  if (!raw || raw === '*') {
    return true;
  }
  const allowed = new Set(
    raw
      .split(',')
      .map((s) => s.trim().replace(/^\./, '').toLowerCase())
      .filter(Boolean),
  );
  if (allowed.has('*')) {
    return true;
  }
  const fileName = doc.uri.fsPath || doc.fileName || '';
  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx !== -1 && dotIdx < fileName.length - 1) {
    const ext = fileName.slice(dotIdx + 1).toLowerCase();
    if (allowed.has(ext)) {
      return true;
    }
  }
  // Also match languageId directly (useful for untitled documents)
  const langId = doc.languageId.toLowerCase();
  const langToExt: Record<string, string[]> = {
    typescript: ['ts'],
    typescriptreact: ['tsx'],
    javascript: ['js'],
    javascriptreact: ['jsx'],
    python: ['py'],
    rust: ['rs'],
    csharp: ['cs'],
    ruby: ['rb'],
    kotlin: ['kt'],
    shellscript: ['sh'],
  };
  if (allowed.has(langId)) {
    return true;
  }
  const mapped = langToExt[langId] ?? [];
  return mapped.some((ext) => allowed.has(ext));
}
