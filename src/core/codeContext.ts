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

/**
 * Resolves the definition location of the symbol at `position` via LSP and
 * returns a compact source snippet around its definition when it is outside
 * the immediate cursor window.
 */
export async function extractDefinitionSnippet(
  document: vscode.TextDocument,
  position: vscode.Position,
  opts: { linesBefore?: number; linesAfter?: number; maxChars?: number } = {},
): Promise<string | undefined> {
  try {
    const defs = await vscode.commands.executeCommand<
      Array<vscode.Location | vscode.LocationLink>
    >('vscode.executeDefinitionProvider', document.uri, position);
    if (!defs || defs.length === 0) {
      return undefined;
    }

    const first = defs[0];
    const targetUri = 'targetUri' in first ? first.targetUri : first.uri;
    const targetRange = 'targetRange' in first ? first.targetRange : first.range;

    // Skip if definition is right next to the current cursor (already in surroundingCode)
    if (
      targetUri.toString() === document.uri.toString() &&
      Math.abs(targetRange.start.line - position.line) <= 8
    ) {
      return undefined;
    }

    const targetDoc =
      targetUri.toString() === document.uri.toString()
        ? document
        : await vscode.workspace.openTextDocument(targetUri);

    const linesBefore = opts.linesBefore ?? 3;
    const linesAfter = opts.linesAfter ?? 16;
    const maxChars = opts.maxChars ?? 1200;

    const fromLine = Math.max(0, targetRange.start.line - linesBefore);
    const toLine = Math.min(targetDoc.lineCount - 1, targetRange.start.line + linesAfter);

    const lines: string[] = [];
    let total = 0;
    for (let line = fromLine; line <= toLine; line++) {
      const text = targetDoc.lineAt(line).text;
      if (total + text.length + 1 > maxChars) {
        break;
      }
      lines.push(text);
      total += text.length + 1;
    }

    const snippet = lines.join('\n').trim();
    return snippet || undefined;
  } catch {
    return undefined;
  }
}
