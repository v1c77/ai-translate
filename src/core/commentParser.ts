export type CommentStyle = 'line' | 'block' | 'docstring';

export interface CommentSpan {
  /** 0-based start offset in full document text */
  startOffset: number;
  /** 0-based exclusive end offset in full document text */
  endOffset: number;
  /** 0-based start line */
  startLine: number;
  /** 0-based end line (inclusive) */
  endLine: number;
  /** Raw source slice including comment delimiters */
  raw: string;
  /** Extracted clean translatable text (without comment delimiters) */
  content: string;
  /** Comment kind */
  style: CommentStyle;
  /** Line comment prefix (e.g. "//", "///", "#", "--") */
  linePrefix?: string;
  /** Leading indentation on the first line */
  indent: string;
  /** Block open/close tokens */
  blockOpen?: string;
  blockClose?: string;
}

interface SyntaxProfile {
  cStyle?: boolean; // // and /* */
  hashStyle?: boolean; // #
  pythonDocstring?: boolean; // """...""" and '''...'''
  dashStyle?: boolean; // --
  luaBlock?: boolean; // --[[ ... ]]
  htmlStyle?: boolean; // <!-- ... -->
}

const C_LANGS = new Set([
  'javascript',
  'javascriptreact',
  'typescript',
  'typescriptreact',
  'java',
  'c',
  'cpp',
  'csharp',
  'go',
  'rust',
  'swift',
  'kotlin',
  'scala',
  'dart',
  'php',
  'css',
  'scss',
  'less',
  'jsonc',
  'proto',
  'proto3',
  'objective-c',
  'objective-cpp',
  'groovy',
  'zig',
]);

const HASH_LANGS = new Set([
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
  'coffeescript',
  'elixir',
  'powershell',
  'properties',
  'ini',
  'cmake',
]);

const DASH_LANGS = new Set(['sql', 'lua', 'haskell', 'ada']);
const HTML_LANGS = new Set(['html', 'xml', 'markdown', 'vue', 'svelte', 'svg']);

export function getSyntaxProfile(languageId: string): SyntaxProfile {
  const id = languageId.toLowerCase();
  const profile: SyntaxProfile = {};
  if (C_LANGS.has(id)) {
    profile.cStyle = true;
  }
  if (HASH_LANGS.has(id)) {
    profile.hashStyle = true;
  }
  if (id === 'python') {
    profile.pythonDocstring = true;
  }
  if (id === 'php') {
    profile.hashStyle = true;
  }
  if (DASH_LANGS.has(id)) {
    profile.dashStyle = true;
    if (id === 'sql') {
      profile.cStyle = true;
    }
    if (id === 'lua') {
      profile.luaBlock = true;
    }
  }
  if (HTML_LANGS.has(id)) {
    profile.htmlStyle = true;
    if (id === 'vue' || id === 'svelte') {
      profile.cStyle = true;
    }
  }
  // Fallback: support C-style + hash if unknown
  if (
    !profile.cStyle &&
    !profile.hashStyle &&
    !profile.dashStyle &&
    !profile.htmlStyle
  ) {
    profile.cStyle = true;
    profile.hashStyle = true;
  }
  return profile;
}

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      starts.push(i + 1);
    }
  }
  return starts;
}

function offsetToLine(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(0, hi);
}

function getLineIndent(text: string, lineStart: number): string {
  let i = lineStart;
  while (i < text.length && (text[i] === ' ' || text[i] === '\t')) {
    i++;
  }
  return text.slice(lineStart, i);
}

function cleanBlockContent(rawInner: string): string {
  const lines = rawInner.split(/\r?\n/);
  const cleaned = lines.map((line) =>
    line.replace(/^\s*\*\s?/, '').trimEnd(),
  );
  // Drop empty leading/trailing lines
  while (cleaned.length > 0 && cleaned[0].trim() === '') {
    cleaned.shift();
  }
  while (cleaned.length > 0 && cleaned[cleaned.length - 1].trim() === '') {
    cleaned.pop();
  }
  return cleaned.join('\n').trim();
}

export function parseComments(
  text: string,
  languageId: string,
  multiLineMerge = true,
): CommentSpan[] {
  const profile = getSyntaxProfile(languageId);
  const lineStarts = buildLineStarts(text);
  const rawSpans: CommentSpan[] = [];
  const len = text.length;
  let i = 0;

  while (i < len) {
    const ch = text[i];
    const next = i + 1 < len ? text[i + 1] : '';

    // Python triple-quoted docstrings
    if (
      profile.pythonDocstring &&
      ((ch === '"' && text.slice(i, i + 3) === '"""') ||
        (ch === "'" && text.slice(i, i + 3) === "'''"))
    ) {
      const delim = text.slice(i, i + 3);
      const lineIdx = offsetToLine(lineStarts, i);
      const beforeOnLine = text.slice(lineStarts[lineIdx], i).trim();
      const closeIdx = text.indexOf(delim, i + 3);
      const end = closeIdx === -1 ? len : closeIdx + 3;
      if (beforeOnLine === '') {
        // Standalone docstring
        const raw = text.slice(i, end);
        const inner = text.slice(i + 3, closeIdx === -1 ? len : closeIdx).trim();
        if (inner) {
          rawSpans.push({
            startOffset: i,
            endOffset: end,
            startLine: lineIdx,
            endLine: offsetToLine(lineStarts, Math.max(i, end - 1)),
            raw,
            content: inner,
            style: 'docstring',
            indent: getLineIndent(text, lineStarts[lineIdx]),
            blockOpen: delim,
            blockClose: delim,
          });
        }
      }
      i = end;
      continue;
    }

    // Skip normal string literals so // or # inside strings are ignored
    if (ch === '"' || ch === "'" || (ch === '`' && profile.cStyle)) {
      const quote = ch;
      i++;
      while (i < len) {
        if (text[i] === '\\') {
          i += 2;
          continue;
        }
        if (text[i] === quote) {
          i++;
          break;
        }
        if (quote !== '`' && text[i] === '\n') {
          break;
        }
        i++;
      }
      continue;
    }

    // C-style line comment: // or ///
    if (profile.cStyle && ch === '/' && next === '/') {
      const start = i;
      let prefixEnd = i + 2;
      while (prefixEnd < len && (text[prefixEnd] === '/' || text[prefixEnd] === '!')) {
        prefixEnd++;
      }
      const prefix = text.slice(start, prefixEnd);
      let end = prefixEnd;
      while (end < len && text[end] !== '\n' && text[end] !== '\r') {
        end++;
      }
      const lineIdx = offsetToLine(lineStarts, start);
      const raw = text.slice(start, end);
      const content = text.slice(prefixEnd, end).trim();
      if (content) {
        rawSpans.push({
          startOffset: start,
          endOffset: end,
          startLine: lineIdx,
          endLine: lineIdx,
          raw,
          content,
          style: 'line',
          linePrefix: prefix,
          indent: getLineIndent(text, lineStarts[lineIdx]),
        });
      }
      i = end;
      continue;
    }

    // C-style block comment: /* ... */ or /** ... */
    if (profile.cStyle && ch === '/' && next === '*') {
      const start = i;
      const isJsDoc = i + 2 < len && text[i + 2] === '*' && text[i + 3] !== '/';
      const blockOpen = isJsDoc ? '/**' : '/*';
      const closeIdx = text.indexOf('*/', i + 2);
      const end = closeIdx === -1 ? len : closeIdx + 2;
      const innerStart = i + blockOpen.length;
      const innerEnd = closeIdx === -1 ? len : closeIdx;
      const content = cleanBlockContent(text.slice(innerStart, innerEnd));
      const startLine = offsetToLine(lineStarts, start);
      const endLine = offsetToLine(lineStarts, Math.max(start, end - 1));
      if (content) {
        rawSpans.push({
          startOffset: start,
          endOffset: end,
          startLine,
          endLine,
          raw: text.slice(start, end),
          content,
          style: 'block',
          indent: getLineIndent(text, lineStarts[startLine]),
          blockOpen,
          blockClose: '*/',
        });
      }
      i = end;
      continue;
    }

    // Hash line comment: #
    if (profile.hashStyle && ch === '#') {
      // Skip shebang on line 0
      if (i === 0 && next === '!') {
        while (i < len && text[i] !== '\n') {
          i++;
        }
        continue;
      }
      const start = i;
      let prefixEnd = i + 1;
      while (prefixEnd < len && text[prefixEnd] === '#') {
        prefixEnd++;
      }
      const prefix = text.slice(start, prefixEnd);
      let end = prefixEnd;
      while (end < len && text[end] !== '\n' && text[end] !== '\r') {
        end++;
      }
      const lineIdx = offsetToLine(lineStarts, start);
      const content = text.slice(prefixEnd, end).trim();
      if (content) {
        rawSpans.push({
          startOffset: start,
          endOffset: end,
          startLine: lineIdx,
          endLine: lineIdx,
          raw: text.slice(start, end),
          content,
          style: 'line',
          linePrefix: prefix,
          indent: getLineIndent(text, lineStarts[lineIdx]),
        });
      }
      i = end;
      continue;
    }

    // Lua block comment --[[ ... ]]
    if (profile.luaBlock && text.slice(i, i + 4) === '--[[') {
      const start = i;
      const closeIdx = text.indexOf(']]', i + 4);
      const end = closeIdx === -1 ? len : closeIdx + 2;
      const content = text.slice(i + 4, closeIdx === -1 ? len : closeIdx).trim();
      const startLine = offsetToLine(lineStarts, start);
      const endLine = offsetToLine(lineStarts, Math.max(start, end - 1));
      if (content) {
        rawSpans.push({
          startOffset: start,
          endOffset: end,
          startLine,
          endLine,
          raw: text.slice(start, end),
          content,
          style: 'block',
          indent: getLineIndent(text, lineStarts[startLine]),
          blockOpen: '--[[',
          blockClose: ']]',
        });
      }
      i = end;
      continue;
    }

    // SQL / Lua line comment: --
    if (profile.dashStyle && ch === '-' && next === '-') {
      const start = i;
      let end = i + 2;
      while (end < len && text[end] !== '\n' && text[end] !== '\r') {
        end++;
      }
      const lineIdx = offsetToLine(lineStarts, start);
      const content = text.slice(i + 2, end).trim();
      if (content) {
        rawSpans.push({
          startOffset: start,
          endOffset: end,
          startLine: lineIdx,
          endLine: lineIdx,
          raw: text.slice(start, end),
          content,
          style: 'line',
          linePrefix: '--',
          indent: getLineIndent(text, lineStarts[lineIdx]),
        });
      }
      i = end;
      continue;
    }

    // HTML / XML / Markdown comment: <!-- ... -->
    if (profile.htmlStyle && text.slice(i, i + 4) === '<!--') {
      const start = i;
      const closeIdx = text.indexOf('-->', i + 4);
      const end = closeIdx === -1 ? len : closeIdx + 3;
      const content = text.slice(i + 4, closeIdx === -1 ? len : closeIdx).trim();
      const startLine = offsetToLine(lineStarts, start);
      const endLine = offsetToLine(lineStarts, Math.max(start, end - 1));
      if (content) {
        rawSpans.push({
          startOffset: start,
          endOffset: end,
          startLine,
          endLine,
          raw: text.slice(start, end),
          content,
          style: 'block',
          indent: getLineIndent(text, lineStarts[startLine]),
          blockOpen: '<!--',
          blockClose: '-->',
        });
      }
      i = end;
      continue;
    }

    i++;
  }

  if (!multiLineMerge || rawSpans.length <= 1) {
    return rawSpans;
  }

  // Merge adjacent standalone single-line comments with the same indent & prefix
  const merged: CommentSpan[] = [];
  for (const span of rawSpans) {
    const prev = merged[merged.length - 1];
    const isStandalone = (s: CommentSpan): boolean => {
      const lineStart = lineStarts[s.startLine];
      return text.slice(lineStart, s.startOffset).trim() === '';
    };
    if (
      prev &&
      prev.style === 'line' &&
      span.style === 'line' &&
      span.startLine === prev.endLine + 1 &&
      span.linePrefix === prev.linePrefix &&
      span.indent === prev.indent &&
      isStandalone(prev) &&
      isStandalone(span)
    ) {
      prev.endOffset = span.endOffset;
      prev.endLine = span.endLine;
      prev.raw = text.slice(prev.startOffset, prev.endOffset);
      prev.content = `${prev.content}\n${span.content}`;
    } else {
      merged.push({ ...span });
    }
  }

  return merged;
}

export function formatTranslatedComment(
  span: CommentSpan,
  translated: string,
  eol = '\n',
): string {
  const lines = translated.trim().split(/\r?\n/);

  if (span.style === 'line') {
    const prefix = span.linePrefix ?? '//';
    if (lines.length === 1) {
      return `${prefix} ${lines[0]}`;
    }
    return lines
      .map((line, idx) =>
        idx === 0
          ? `${prefix} ${line}`
          : `${span.indent}${prefix} ${line}`,
      )
      .join(eol);
  }

  if (span.style === 'docstring') {
    const delim = span.blockOpen ?? '"""';
    if (lines.length === 1 && span.startLine === span.endLine) {
      return `${delim}${lines[0]}${delim}`;
    }
    const body = lines.map((l) => `${span.indent}${l}`).join(eol);
    return `${delim}${eol}${body}${eol}${span.indent}${delim}`;
  }

  // Block comment
  const open = span.blockOpen ?? '/*';
  const close = span.blockClose ?? '*/';
  if (lines.length === 1 && span.startLine === span.endLine) {
    return `${open} ${lines[0]} ${close}`;
  }
  if (open === '/*' || open === '/**') {
    const body = lines.map((l) => `${span.indent} * ${l}`).join(eol);
    return `${open}${eol}${body}${eol}${span.indent} ${close}`;
  }
  const body = lines.map((l) => `${span.indent}${l}`).join(eol);
  return `${open}${eol}${body}${eol}${span.indent}${close}`;
}
