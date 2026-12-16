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

export interface CallSiteSnippet {
  relativePath: string;
  line: number;
  snippet: string;
  isTest: boolean;
}

/**
 * Queries LSP references for the symbol at `symbolPosition` and returns up to
 * `maxSites` call-site snippets (excluding the declaration inside `excludeRange`),
 * prioritizing non-test source files over test files.
 */
export async function findSymbolCallSites(
  document: vscode.TextDocument,
  symbolPosition: vscode.Position,
  excludeRange: vscode.Range,
  maxSites = 6,
): Promise<CallSiteSnippet[]> {
  try {
    const refs = await vscode.commands.executeCommand<vscode.Location[]>(
      'vscode.executeReferenceProvider',
      document.uri,
      symbolPosition,
    );
    if (!refs || refs.length === 0) {
      return [];
    }

    const docUriStr = document.uri.toString();
    const seen = new Set<string>();
    const filtered: Array<{ loc: vscode.Location; relPath: string; isTest: boolean }> = [];

    for (const loc of refs) {
      // Skip the declaration / selection itself
      if (
        loc.uri.toString() === docUriStr &&
        excludeRange.contains(loc.range.start)
      ) {
        continue;
      }
      const dedupKey = `${loc.uri.toString()}:${loc.range.start.line}`;
      if (seen.has(dedupKey)) {
        continue;
      }
      seen.add(dedupKey);

      const relPath = vscode.workspace.asRelativePath(loc.uri, false) || path.basename(loc.uri.fsPath);
      const lower = relPath.toLowerCase();
      const isTest =
        lower.includes('test') ||
        lower.includes('spec') ||
        lower.includes('mock');
      filtered.push({ loc, relPath, isTest });
    }

    // Prioritize production call sites first, then tests
    filtered.sort((a, b) => Number(a.isTest) - Number(b.isTest));
    const picked = filtered.slice(0, maxSites);

    const results: CallSiteSnippet[] = [];
    for (const item of picked) {
      try {
        const targetDoc =
          item.loc.uri.toString() === docUriStr
            ? document
            : await vscode.workspace.openTextDocument(item.loc.uri);
        const lineIdx = item.loc.range.start.line;
        const from = Math.max(0, lineIdx - 2);
        const to = Math.min(targetDoc.lineCount - 1, lineIdx + 2);
        const lines: string[] = [];
        for (let l = from; l <= to; l++) {
          const marker = l === lineIdx ? '>' : ' ';
          lines.push(`${marker} ${l + 1}: ${targetDoc.lineAt(l).text}`);
        }
        results.push({
          relativePath: item.relPath,
          line: lineIdx + 1,
          snippet: lines.join('\n'),
          isTest: item.isTest,
        });
      } catch {
        // Ignore unreadable reference files
      }
    }

    return results;
  } catch {
    return [];
  }
}

