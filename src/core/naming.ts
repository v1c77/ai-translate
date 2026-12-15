export type NamingStyle =
  | 'camelCase'
  | 'PascalCase'
  | 'snake_case'
  | 'UPPER_SNAKE_CASE'
  | 'kebab-case';

export type SemanticKind =
  | 'variable'
  | 'constant'
  | 'function'
  | 'class'
  | 'interface'
  | 'type'
  | 'cssClass';

export type NamingConventionsMap = Record<string, Partial<Record<SemanticKind, NamingStyle>>>;

const ALL_STYLES: NamingStyle[] = [
  'camelCase',
  'PascalCase',
  'snake_case',
  'UPPER_SNAKE_CASE',
  'kebab-case',
];

export const DEFAULT_NAMING_CONVENTIONS: NamingConventionsMap = {
  default: {
    variable: 'camelCase',
    constant: 'UPPER_SNAKE_CASE',
    function: 'camelCase',
    class: 'PascalCase',
    interface: 'PascalCase',
    type: 'PascalCase',
    cssClass: 'kebab-case',
  },
  python: {
    variable: 'snake_case',
    constant: 'UPPER_SNAKE_CASE',
    function: 'snake_case',
    class: 'PascalCase',
  },
  rust: {
    variable: 'snake_case',
    constant: 'UPPER_SNAKE_CASE',
    function: 'snake_case',
    class: 'PascalCase',
    type: 'PascalCase',
  },
  go: {
    variable: 'camelCase',
    constant: 'PascalCase',
    function: 'camelCase',
    class: 'PascalCase',
    interface: 'PascalCase',
    type: 'PascalCase',
  },
  c: {
    variable: 'snake_case',
    constant: 'UPPER_SNAKE_CASE',
    function: 'snake_case',
    class: 'snake_case',
    type: 'snake_case',
  },
  cpp: {
    variable: 'snake_case',
    constant: 'UPPER_SNAKE_CASE',
    function: 'snake_case',
    class: 'PascalCase',
    type: 'PascalCase',
  },
};

export function isAsciiIdentifierOrPhrase(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return false;
  }
  return /^[A-Za-z][A-Za-z0-9_\-\s]*$/.test(trimmed);
}

export function splitIntoWords(phrase: string): string[] {
  const normalized = phrase
    // Split camelCase / PascalCase boundaries: getUserID -> get User ID
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    // Replace separators and non-alphanumeric chars with spaces
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim();

  if (!normalized) {
    return [];
  }
  return normalized
    .split(/\s+/)
    .map((w) => w.toLowerCase())
    .filter(Boolean);
}

export function formatNamingStyle(words: string[], style: NamingStyle): string {
  if (words.length === 0) {
    return '';
  }
  switch (style) {
    case 'camelCase':
      return words
        .map((w, idx) => (idx === 0 ? w : w[0].toUpperCase() + w.slice(1)))
        .join('');
    case 'PascalCase':
      return words.map((w) => w[0].toUpperCase() + w.slice(1)).join('');
    case 'snake_case':
      return words.join('_');
    case 'UPPER_SNAKE_CASE':
      return words.join('_').toUpperCase();
    case 'kebab-case':
      return words.join('-');
  }
}

export function detectSemanticKind(
  linePrefixBeforeSelection: string,
  lineSuffixAfterSelection: string,
  languageId: string,
): SemanticKind {
  const lang = languageId.toLowerCase();
  if (lang === 'css' || lang === 'scss' || lang === 'less') {
    return 'cssClass';
  }

  const before = linePrefixBeforeSelection.trimEnd();
  const after = lineSuffixAfterSelection.trimStart();

  if (/\b(class|struct|enum|trait)\s*$/.test(before)) {
    return 'class';
  }
  if (/\binterface\s*$/.test(before)) {
    return 'interface';
  }
  if (/\b(type|typedef|using)\s*$/.test(before)) {
    return 'type';
  }
  if (/\b(function|func|fn|def|async\s+function|async\s+def)\s*$/.test(before) || after.startsWith('(')) {
    return 'function';
  }
  if (/\b(#define|constexpr|static\s+final|readonly)\s*$/.test(before)) {
    return 'constant';
  }
  if (/\bconst\s*$/.test(before)) {
    // In C/C++/Rust/Go `const` is typically constant; in JS/TS `const` is often variable unless ALL_CAPS
    if (lang === 'c' || lang === 'cpp' || lang === 'rust' || lang === 'go') {
      return 'constant';
    }
    return 'variable';
  }
  if (/\.\s*$/.test(before) && (lang === 'html' || lang === 'vue' || lang === 'svelte')) {
    return 'cssClass';
  }
  return 'variable';
}

export interface NamingCandidate {
  style: NamingStyle;
  identifier: string;
}

export function generateNamingCandidates(
  englishPhrase: string,
  languageId: string,
  kind: SemanticKind,
  conventions: NamingConventionsMap = DEFAULT_NAMING_CONVENTIONS,
): NamingCandidate[] {
  const words = splitIntoWords(englishPhrase);
  if (words.length === 0) {
    return [];
  }

  const langRule = conventions[languageId.toLowerCase()] ?? {};
  const defaultRule = conventions.default ?? DEFAULT_NAMING_CONVENTIONS.default;
  const preferred: NamingStyle =
    langRule[kind] ?? defaultRule[kind] ?? 'camelCase';

  const orderedStyles: NamingStyle[] = [
    preferred,
    ...ALL_STYLES.filter((s) => s !== preferred),
  ];

  const seen = new Set<string>();
  const result: NamingCandidate[] = [];
  for (const style of orderedStyles) {
    const id = formatNamingStyle(words, style);
    if (id && !seen.has(id)) {
      seen.add(id);
      result.push({ style, identifier: id });
    }
  }
  return result;
}
