const HASH_COMMENT_LANGS = new Set([
  'python',
  'shellscript',
  'bash',
  'zsh',
  'sh',
  'yaml',
  'yml',
  'toml',
  'ruby',
  'perl',
  'r',
  'dockerfile',
  'makefile',
  'powershell',
  'cmake',
  'ini',
  'properties',
]);

const DASH_COMMENT_LANGS = new Set(['sql', 'lua', 'haskell']);

const PROSE_LANGS = new Set(['markdown', 'plaintext', 'log', 'git-commit']);

const CONTROL_KEYWORDS = new Set([
  'if',
  'else',
  'for',
  'while',
  'switch',
  'catch',
  'return',
  'sizeof',
  'typeof',
  'decltype',
  'alignof',
  'static_cast',
  'dynamic_cast',
  'reinterpret_cast',
  'const_cast',
  'new',
  'delete',
  'throw',
  'assert',
  'BENCHMARK',
]);

export function isCodeLanguage(languageId: string): boolean {
  return !PROSE_LANGS.has(languageId.toLowerCase());
}

export function getLineCommentPrefix(languageId: string): string {
  const id = languageId.toLowerCase();
  if (HASH_COMMENT_LANGS.has(id)) {
    return '#';
  }
  if (DASH_COMMENT_LANGS.has(id)) {
    return '--';
  }
  return '//';
}

export function formatHeaderComment(languageId: string, text: string): string {
  const id = languageId.toLowerCase();
  if (id === 'html' || id === 'xml' || id === 'svg') {
    return `<!-- ${text} -->`;
  }
  if (id === 'markdown') {
    return `> ${text}`;
  }
  if (id === 'plaintext' || id === 'log' || id === 'git-commit') {
    return `[${text}]`;
  }
  return `${getLineCommentPrefix(id)} ${text}`;
}

/** Formats a multi-line comment section cleanly using the language's native comment syntax. */
export function formatCommentSection(
  languageId: string,
  title: string,
  body: string,
): string {
  const lines = body
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l, idx, arr) => l.length > 0 || (idx > 0 && idx < arr.length - 1));

  const id = languageId.toLowerCase();
  if (id === 'markdown') {
    return [`> **${title}**`, ...lines.map((l) => (l ? `> ${l}` : '>'))].join('\n');
  }
  if (id === 'html' || id === 'xml' || id === 'svg') {
    return ['<!--', `  ${title}`, ...lines.map((l) => `  ${l}`), '-->'].join('\n');
  }
  if (id === 'plaintext' || id === 'log' || id === 'git-commit') {
    return [`[${title}]`, ...lines].join('\n');
  }

  const prefix = getLineCommentPrefix(id);
  const out = [`${prefix} ${title}`];
  for (const line of lines) {
    // Avoid doubling prefix if the model already emitted `// ` or `# `
    const cleaned = line.startsWith(prefix) ? line.slice(prefix.length).trimStart() : line;
    out.push(cleaned ? `${prefix} ${cleaned}` : prefix);
  }
  return out.join('\n');
}

/**
 * Strips leading/trailing Markdown fenced code wrappers (e.g. ```cpp ... ```)
 * even while tokens are still streaming in. If the model disobeys and appends
 * trailing prose after a closing fence, converts that trailing prose into native
 * comments so the editor remains valid, cleanly highlighted source code.
 */
export function stripStreamingCodeFences(
  raw: string,
  isFinal = false,
  languageId = 'cpp',
): string {
  let text = raw.replace(/\r\n/g, '\n');

  const trimmedStart = text.trimStart();
  if (trimmedStart.startsWith('`')) {
    if (/^`{1,2}$/.test(trimmedStart)) {
      return '';
    }
    if (trimmedStart.startsWith('```')) {
      const nlIdx = trimmedStart.indexOf('\n');
      if (nlIdx === -1) {
        return '';
      }
      text = trimmedStart.slice(nlIdx + 1);
    }
  }

  // Check if a closing fence appeared (possibly followed by trailing summary prose)
  const closeFenceMatch = text.match(/\n```[ \t]*(?:\n([\s\S]*))?$/);
  if (closeFenceMatch && closeFenceMatch.index !== undefined) {
    const codePart = text.slice(0, closeFenceMatch.index);
    const trailingProse = (closeFenceMatch[1] ?? '').trim();
    if (!trailingProse) {
      return codePart;
    }
    const prefix = getLineCommentPrefix(languageId);
    const commentedTrailing = trailingProse
      .split('\n')
      .map((l) => (l.trim() ? `${prefix} ${l.trim()}` : prefix))
      .join('\n');
    // Move any trailing summary prose to the top as a function-header comment!
    return `${commentedTrailing}\n\n${codePart}`;
  }

  if (isFinal) {
    text = text.replace(/\n?```[ \t]*$/, '');
  }

  return text;
}

export interface DetectedPrimarySymbol {
  name: string;
  /** 0-based offset of `name` inside `selectedText` */
  offset: number;
}

/**
 * Finds the primary declared function/method/class/struct/type identifier near
 * the start of a selected code snippet so we can query LSP references for it.
 */
export function findPrimarySymbolInSelection(
  selectedText: string,
): DetectedPrimarySymbol | null {
  // Scan the first 600 chars (enough for multi-line signatures & leading comments)
  const head = selectedText.slice(0, 600);

  // Mask single-line & block comments with spaces while preserving exact character offsets!
  const masked = head
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length))
    .replace(/#[^\n]*/g, (m) => ' '.repeat(m.length));

  // 1. Go receiver method or function: `func (r *Foo) bar(` or `func bar(`
  const goMatch = masked.match(/\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[|\()/);
  if (goMatch && goMatch.index !== undefined) {
    const name = goMatch[1];
    const relIdx = goMatch[0].lastIndexOf(name);
    return { name, offset: goMatch.index + relIdx };
  }

  // 2. Explicit keyword declaration: function / def / fn / class / struct / interface / trait / type
  const kwMatch = masked.match(
    /\b(?:function|def|fn|class|struct|interface|trait|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/,
  );
  if (kwMatch && kwMatch.index !== undefined) {
    const name = kwMatch[1];
    const relIdx = kwMatch[0].lastIndexOf(name);
    return { name, offset: kwMatch.index + relIdx };
  }

  // 3. C / C++ / Java / C# / Dart function or method signature: `<ret> [Scope::]name(`
  const callRe = /(?:[A-Za-z_][A-Za-z0-9_]*::)*([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>{;]*>)?\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = callRe.exec(masked)) !== null) {
    const name = m[1];
    if (CONTROL_KEYWORDS.has(name)) {
      continue;
    }
    // Find exact position of `name` inside match
    const namePos = m.index + m[0].indexOf(name);
    return { name, offset: namePos };
  }

  // 4. Fallback: first meaningful identifier token (length >= 3)
  const idRe = /\b([A-Za-z_][A-Za-z0-9_]{2,})\b/g;
  while ((m = idRe.exec(masked)) !== null) {
    if (!CONTROL_KEYWORDS.has(m[1])) {
      return { name: m[1], offset: m.index };
    }
  }

  return null;
}
