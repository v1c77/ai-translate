export type BuiltInProviderKind = 'openai' | 'anthropic' | 'gemini' | 'deepseek';
export type ProviderKind = BuiltInProviderKind | 'custom';

export type TranslateContext =
  | 'general'
  | 'comment'
  | 'identifier'
  | 'markdown'
  | 'hover'
  | 'symbol'
  | 'gitCommit'
  | 'terminal';

export interface CodeContext {
  languageId?: string;
  fileName?: string;
  surroundingCode?: string;
  definitionCode?: string;
}

export interface TranslateRequest {
  text: string;
  from: string;
  to: string;
  context?: TranslateContext;
  codeContext?: CodeContext;
  signal?: AbortSignal;
  /** When provided and streaming is supported, called progressively as text deltas arrive. */
  onChunk?: (delta: string, accumulated: string) => void;
}

export interface TranslationProvider {
  readonly id: string;
  readonly name: string;
  readonly kind: ProviderKind;
  readonly configFingerprint: string;
  translate(req: TranslateRequest): Promise<string>;
  translateBatch?(
    texts: string[],
    from: string,
    to: string,
    signal?: AbortSignal,
  ): Promise<string[]>;
  validateConfig(): string | null;
}

export interface OpenAIProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeout: number;
  customPrompt?: string;
}

export interface AnthropicProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
  timeout: number;
  customPrompt?: string;
}

export interface GeminiProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeout: number;
  customPrompt?: string;
}

export interface DeepSeekProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  disableThinking: boolean;
  timeout: number;
  customPrompt?: string;
}

export interface CustomEngineConfig {
  enabled?: boolean;
  name: string;
  apiUrl: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
  responsePath?: string;
  stream?: boolean;
  streamResponsePath?: string;
  batchStrategy?: 'none' | 'join' | 'array';
  joinDelimiter?: string;
  fromLanguages?: Record<string, string>;
  toLanguages?: Record<string, string>;
  timeout?: number;
}

export interface ProviderSettingsSnapshot {
  defaultEngine: string;
  stream: boolean;
  customPrompt: string;
  openai: OpenAIProviderConfig;
  anthropic: AnthropicProviderConfig;
  gemini: GeminiProviderConfig;
  deepseek: DeepSeekProviderConfig;
  customEngines: CustomEngineConfig[];
}

export interface EngineDescriptor {
  id: string;
  name: string;
  kind: ProviderKind;
  detail: string;
  configured: boolean;
}

export const SUPPORTED_LANGUAGES = [
  'Chinese',
  'English',
  'Traditional Chinese',
  'Japanese',
  'Korean',
  'French',
  'German',
  'Spanish',
  'Russian',
  'Portuguese',
  'Italian',
  'Arabic',
] as const;

export function buildSystemPrompt(
  context: TranslateContext = 'general',
  customPrompt?: string,
): string {
  if (customPrompt && customPrompt.trim()) {
    return customPrompt.trim();
  }
  switch (context) {
    case 'comment':
      return 'You are a precise software engineering translator. Translate the given code comment accurately. Keep code identifiers, inline backticks, URLs, and tags like @param/@returns intact. Return ONLY the translated text without extra explanation or quotes.';
    case 'identifier':
      return 'You are a software naming assistant. Translate the given concept into a concise English phrase (2 to 5 plain words separated by spaces) suitable for forming a programming identifier. Return ONLY the English words in lowercase with no punctuation or explanation.';
    case 'markdown':
      return 'You are a precise technical documentation translator. Translate the given Markdown text while preserving all Markdown syntax, inline code, links, and formatting. Return ONLY the translated Markdown without extra explanation.';
    case 'terminal':
      return 'You are a precise technical translator for CLI and terminal output. Translate error messages and logs clearly while keeping file paths, flags, commands, and stack symbols intact. Return ONLY the translated result.';
    case 'symbol':
      return (
        'You are a concise code reading assistant. Given a target code identifier/signature and any surrounding or definition code context, respond in the target language with:\n' +
        '1. **Name meaning**: concisely translate and unpack the identifier name itself (breaking down compound camelCase/snake_case words and abbreviations like BM, RPC, etc.).\n' +
        '2. **Technical role**: in 1 to 2 clear sentences, explain what it technically represents or does based on its signature, definition, and surrounding code.\n' +
        'Keep exact identifier and type names in inline backticks. Be direct and concise with no preamble.'
      );
    case 'gitCommit':
      return 'You are a precise software engineering translator. Translate the given Git commit message clearly while keeping ticket IDs (e.g. PROJ-1234), component/API/RPC names, code identifiers, and list numbering intact. Return ONLY the translated commit message without extra explanation.';
    case 'hover':
      return 'You are a precise software engineering translator. Use any surrounding code context ONLY to accurately disambiguate technical terms and domain meaning. Translate ONLY the target text into the target language and return ONLY the translated result without extra explanation or commentary.';
    case 'general':
    default:
      return 'You are a helpful and precise assistant for translation. Use any surrounding code context ONLY to disambiguate technical terms. Translate ONLY the target text and return ONLY the translated result without any extra explanation, quotes, or commentary. Preserve original formatting and line breaks.';
  }
}

export function buildUserPrompt(req: TranslateRequest): string {
  const fromPart = req.from && req.from.toLowerCase() !== 'auto'
    ? `from ${req.from} `
    : '';

  const ctx = req.codeContext;
  const ctxLines: string[] = [];
  if (ctx?.languageId) {
    ctxLines.push(`Language: ${ctx.languageId}`);
  }
  if (ctx?.fileName) {
    ctxLines.push(`File: ${ctx.fileName}`);
  }
  if (ctx?.surroundingCode) {
    const langTag = ctx.languageId ?? '';
    ctxLines.push(`Surrounding code context (for reference only, do NOT translate this block):\n\`\`\`${langTag}\n${ctx.surroundingCode}\n\`\`\``);
  }
  if (ctx?.definitionCode) {
    const langTag = ctx.languageId ?? '';
    ctxLines.push(`Symbol definition context (for reference only):\n\`\`\`${langTag}\n${ctx.definitionCode}\n\`\`\``);
  }

  const contextPrefix = ctxLines.length > 0 ? `${ctxLines.join('\n')}\n\n` : '';

  if (req.context === 'symbol') {
    return `${contextPrefix}Target symbol / signature to explain in ${req.to}:\n${req.text}`;
  }
  return `${contextPrefix}Translate ONLY the following target text ${fromPart}to ${req.to}:\n${req.text}`;
}
