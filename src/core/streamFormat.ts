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

/**
 * Strips leading/trailing Markdown fenced code wrappers (e.g. ```cpp ... ```)
 * even while tokens are still streaming in, so the native VS Code editor never
 * displays raw fence lines.
 */
export function stripStreamingCodeFences(raw: string, isFinal = false): string {
  let text = raw.replace(/\r\n/g, '\n');

  // Handle opening fence like "```cpp\n" or partial "```c" while streaming
  const trimmedStart = text.trimStart();
  if (trimmedStart.startsWith('`')) {
    if (/^`{1,2}$/.test(trimmedStart)) {
      return '';
    }
    if (trimmedStart.startsWith('```')) {
      const nlIdx = trimmedStart.indexOf('\n');
      if (nlIdx === -1) {
        // Still streaming the opening ```lang line
        return '';
      }
      text = trimmedStart.slice(nlIdx + 1);
    }
  }

  // Strip closing fence at the end
  if (isFinal) {
    text = text.replace(/\n?```[ \t]*$/, '');
  } else {
    // While streaming, hide a trailing complete or partial closing fence line
    text = text.replace(/\n```[ \t]*$/, '');
  }

  return text;
}
