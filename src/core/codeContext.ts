import * as path from 'node:path';
import * as vscode from 'vscode';
import type { CodeContext } from '../providers/types.js';

export function extractCodeContext(
  document: vscode.TextDocument,
  anchor: vscode.Position | vscode.Range,
  opts: { linesBefore?: number; linesAfter?: number; maxChars?: number } = {},
): CodeContext {
  const linesBefore = opts.linesBefore ?? 6;
  const linesAfter = opts.linesAfter ?? 14;
  const maxChars = opts.maxChars ?? 1500;

  const startLine = anchor instanceof vscode.Range ? anchor.start.line : anchor.line;
  const endLine = anchor instanceof vscode.Range ? anchor.end.line : anchor.line;

  const fromLine = Math.max(0, startLine - linesBefore);
  const toLine = Math.min(document.lineCount - 1, endLine + linesAfter);

  const lines: string[] = [];
  let total = 0;
  for (let line = fromLine; line <= toLine; line++) {
    const text = document.lineAt(line).text;
    if (total + text.length + 1 > maxChars) {
      break;
    }
    lines.push(text);
    total += text.length + 1;
  }

  return {
    languageId: document.languageId,
    fileName: path.basename(document.fileName || ''),
    surroundingCode: lines.join('\n').trim(),
  };
}
