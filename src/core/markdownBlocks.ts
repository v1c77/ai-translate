export interface MarkdownBlock {
  type: 'code' | 'heading' | 'paragraph' | 'list' | 'blockquote' | 'hr' | 'html';
  raw: string;
  translatable: boolean;
  /** Heading level 1-6 if type === 'heading' */
  level?: number;
  /** Extracted text for heading */
  text?: string;
}

/**
 * Splits a Markdown document into coarse structural blocks, keeping fenced code
 * blocks and HTML/HR untouched so they are never sent to the LLM for translation.
 */
export function splitMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (line.trim() === '') {
      i++;
      continue;
    }

    // Fenced code block (``` or ~~~)
    const fenceMatch = line.match(/^(\s*)(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const fence = fenceMatch[2];
      const fenceChar = fence[0];
      const fenceLen = fence.length;
      const buf = [line];
      i++;
      while (i < lines.length) {
        buf.push(lines[i]);
        const closeRe = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
        if (closeRe.test(lines[i])) {
          i++;
          break;
        }
        i++;
      }
      blocks.push({ type: 'code', raw: buf.join('\n'), translatable: false });
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ type: 'hr', raw: line, translatable: false });
      i++;
      continue;
    }

    // ATX heading
    const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        raw: line,
        level: headingMatch[1].length,
        text: headingMatch[2],
        translatable: true,
      });
      i++;
      continue;
    }

    // HTML comment or image-only HTML block
    if (/^\s*<!--/.test(line)) {
      const buf = [line];
      while (i < lines.length && !lines[i].includes('-->')) {
        i++;
        if (i < lines.length) {
          buf.push(lines[i]);
        }
      }
      i++;
      blocks.push({ type: 'html', raw: buf.join('\n'), translatable: false });
      continue;
    }

    // Blockquote
    if (/^\s*>/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      const raw = buf.join('\n');
      blocks.push({ type: 'blockquote', raw, translatable: true });
      continue;
    }

    // List item block (collect consecutive list lines)
    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
      const buf: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !lines[i].match(/^\s*(`{3,}|~{3,})/) &&
        !lines[i].match(/^#{1,6}\s+/)
      ) {
        buf.push(lines[i]);
        i++;
      }
      const raw = buf.join('\n');
      blocks.push({ type: 'list', raw, translatable: true });
      continue;
    }

    // Paragraph or table block
    const buf: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].match(/^\s*(`{3,}|~{3,})/) &&
      !lines[i].match(/^#{1,6}\s+/) &&
      !lines[i].match(/^\s*>/) &&
      !lines[i].match(/^\s*([-*+]|\d+\.)\s+/) &&
      !/^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[i])
    ) {
      buf.push(lines[i]);
      i++;
    }
    const raw = buf.join('\n');
    // Skip pure badge/image lines with no prose
    const isPureMedia = /^(\s*!?\[[^\]]*\]\([^)]+\)\s*)+$/.test(raw.trim());
    blocks.push({ type: 'paragraph', raw, translatable: !isPureMedia });
  }

  return blocks;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Lightweight, safe Markdown-to-HTML renderer for Webview previews. */
export function renderSimpleMarkdown(md: string): string {
  let html = escapeHtml(md);

  // Inline code
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  // Images
  html = html.replace(
    /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g,
    '<img alt="$1" src="$2" style="max-width:100%;" />',
  );
  // Links
  html = html.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
  );
  // Bold & italic
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  // Line breaks
  html = html.replace(/\r?\n/g, '<br/>');
  return html;
}
