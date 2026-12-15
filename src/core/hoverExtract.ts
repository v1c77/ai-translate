export interface ExtractedHoverParts {
  prose: string;
  signature: string;
  /** True when `prose` contains actual human-written documentation rather than LSP structural labels. */
  hasRealProse: boolean;
}

const LSP_METADATA_WORDS = new Set([
  'variable',
  'var',
  'local',
  'global',
  'parameter',
  'param',
  'parameters',
  'params',
  'field',
  'property',
  'member',
  'function',
  'func',
  'method',
  'instance',
  'static',
  'constructor',
  'destructor',
  'class',
  'struct',
  'union',
  'enum',
  'enumerator',
  'interface',
  'trait',
  'namespace',
  'module',
  'package',
  'macro',
  'typedef',
  'type',
  'alias',
  'constant',
  'const',
  'constexpr',
  'public',
  'private',
  'protected',
  'inline',
  'virtual',
  'override',
  'extern',
  'in',
  'of',
  'size',
  'offset',
  'alignment',
  'align',
  'padding',
  'value',
  'returns',
  'return',
  'passed',
  'as',
  'template',
  'typename',
  'bytes',
  'byte',
  'bits',
  'bit',
  'defined',
  'declared',
  'unknown',
  'auto',
  'void',
  'bool',
  'int',
  'float',
  'double',
  'char',
  'string',
]);

/**
 * Determines whether text outside fenced code blocks in an LSP hover is merely
 * structural metadata (such as clangd's `### variable \`Foo\`\nType: \`int\`` or
 * `### instance-method \`Run\`\n→ \`void\``) rather than real documentation prose.
 */
export function isLspMetadataOnly(prose: string): boolean {
  if (!prose.trim()) {
    return true;
  }

  // Strip inline code spans, markdown headings/links/formatting, arrows, numbers, and punctuation
  const stripped = prose
    .replace(/`[^`]*`/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s*/gm, ' ')
    .replace(/→|->|=>|::/g, ' ')
    .replace(/\b0x[0-9a-f]+\b/gi, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/[*_~|:;,()[\]{}<>/\\=+-]/g, ' ')
    .trim();

  if (!stripped) {
    return true;
  }

  // If CJK / non-Latin script prose exists, treat as real prose
  if (/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(stripped)) {
    return false;
  }

  const remainingWords = stripped
    .split(/\s+/)
    .map((w) => w.toLowerCase())
    .filter((w) => w.length > 0 && !LSP_METADATA_WORDS.has(w));

  // Need at least 3 meaningful non-metadata words to consider it real documentation prose
  return remainingWords.length < 3;
}

export function extractHoverParts(markdownChunks: string[]): ExtractedHoverParts {
  const combined = markdownChunks.join('\n').trim();
  if (!combined) {
    return { prose: '', signature: '', hasRealProse: false };
  }

  const codeBlocks: string[] = [];
  const prose = combined
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, (_match, inner: string) => {
      const cleaned = inner.trim();
      if (cleaned) {
        codeBlocks.push(cleaned);
      }
      return '';
    })
    .replace(/^\s*---+\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const signature = codeBlocks.join('\n').trim();
  const hasRealProse = prose.length >= 4 && !isLspMetadataOnly(prose);
  return { prose, signature, hasRealProse };
}
