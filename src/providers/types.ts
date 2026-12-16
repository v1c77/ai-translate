export type BuiltInProviderKind = 'openai' | 'anthropic' | 'gemini' | 'deepseek';
export type ProviderKind = BuiltInProviderKind | 'custom';

export type TranslateContext =
  | 'general'
  | 'comment'
  | 'codeAnnotate'
  | 'codeUsages'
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
  /** When true, include IPA phonetic transcription for single words / non-trivial English terms. */
  includePhonetic?: boolean;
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
  includePhonetic = false,
): string {
  if (customPrompt && customPrompt.trim()) {
    return customPrompt.trim();
  }
  const phoneticHint = includePhonetic
    ? ' Include concise IPA phonetic pronunciation (e.g. `/ˈvæl.ɪ.deɪt/`) for unfamiliar or key English words.'
    : '';
  switch (context) {
    case 'comment':
      return 'You are a precise software engineering translator. Translate the given code comment accurately. Keep code identifiers, inline backticks, URLs, and tags like @param/@returns intact. Return ONLY the translated text without extra explanation or quotes.';
    case 'codeAnnotate':
      return (
        'You are a senior software engineer helping a teammate quickly warm up on unfamiliar code. ' +
        'Given a selected code snippet and optional surrounding context, return a SINGLE clean source code block in the exact same programming language:\n' +
        '1. **Function / block overview at the very top (函数头)**: Start immediately with a concise 2–4 line native comment block summarizing the overall purpose, inputs/outputs, and core algorithm in the target language.\n' +
        '2. **Full code with inline reading comments**: Immediately below the header comment, preserve EVERY line of the original code intact (do NOT omit or rewrite code logic). Translate existing comments into the target language and add brief inline/above-line comments explaining non-obvious logic, invariants, parameter meanings, and edge cases.\n' +
        '3. **Strict format**: Output ONLY raw source code and native comments. Do NOT wrap in Markdown code fences (no ```), and do NOT write any text outside comments before or after the code.'
      );
    case 'codeUsages':
      return (
        'You are a senior software engineer summarizing where and how a function/symbol is used across a codebase. ' +
        'Given the target symbol and its call-site snippets (with `path:line`), output ONE concise bullet line per call site in the target language:\n' +
        '- `<path>:<line>` — <1 concise sentence explaining the concrete purpose/context of this call>\n' +
        'Keep exact file paths, line numbers, and key identifiers intact. Output ONLY the bullet list with no intro or closing remarks.'
      );
    case 'identifier':
      return 'You are a software naming assistant. Translate the given concept into a concise English phrase (2 to 5 plain words separated by spaces) suitable for forming a programming identifier. Return ONLY the English words in lowercase with no punctuation or explanation.';
    case 'markdown':
      return 'You are a precise technical documentation translator. Translate the given Markdown text while preserving all Markdown syntax, inline code, links, and formatting. Return ONLY the translated Markdown without extra explanation.';
    case 'terminal':
      return 'You are a precise technical translator and explainer for CLI/terminal output. Translate or explain error messages and logs clearly in the target language (even if the input is already in the target language, clarify cryptic errors/flags concisely) while keeping file paths, flags, commands, and stack symbols intact. Return ONLY the result.';
    case 'symbol':
      return (
        'You are a concise code reading assistant. Given a target code identifier/signature and any surrounding or definition code context, respond in the target language with:\n' +
        `1. **Name meaning**: concisely translate and unpack the identifier name itself (breaking down compound camelCase/snake_case words and abbreviations like BM, RPC, CAS, etc.).${phoneticHint}\n` +
        '2. **Technical role**: in 1 to 2 clear sentences, explain what it technically represents or does based on its signature, definition, and surrounding code.\n' +
        'Keep exact identifier and type names in inline backticks. Be direct and concise with no preamble.'
      );
    case 'gitCommit':
      return 'You are a precise software engineering translator. Translate or clarify the given Git commit message in the target language while keeping ticket IDs (e.g. PROJ-1234), component/API/RPC names, code identifiers, and list numbering intact. Return ONLY the translated/clarified commit message without extra explanation.';
    case 'hover':
      return `You are a concise software engineering translator and code reading assistant. Use any surrounding code context ONLY to accurately disambiguate technical terms and domain meaning. Express the target text clearly in the target language — if it is already in the target language but dense with jargon, abbreviations, or terse code phrasing, clarify it concisely in plain target language.${phoneticHint} Return ONLY the result without preamble.`;
    case 'general':
    default:
      return `You are a helpful and precise assistant for technical translation. Use any surrounding code context ONLY to disambiguate technical terms. Translate or clearly rewrite the target text into the target language and return ONLY the result without any extra explanation, quotes, or commentary. Preserve original formatting and line breaks.${phoneticHint}`;
  }
}

export function buildUserPrompt(req: TranslateRequest): string {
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
    return `${contextPrefix}Target symbol / signature to unpack and explain in ${req.to}:\n${req.text}`;
  }
  if (req.context === 'codeAnnotate') {
    return `${contextPrefix}Start with a concise header comment summarizing the overall purpose of this code, then output the full code with inline reading comments in ${req.to} (raw code & native comments only, NO markdown fences):\n${req.text}`;
  }
  if (req.context === 'codeUsages') {
    return `${contextPrefix}Summarize each call site below in ${req.to} (one bullet per call site):\n${req.text}`;
  }
  if (req.context === 'hover' || req.context === 'terminal') {
    return `${contextPrefix}Target text to translate or explain clearly in ${req.to}:\n${req.text}`;
  }
  return `${contextPrefix}Translate ONLY the following target text into ${req.to}:\n${req.text}`;
}
