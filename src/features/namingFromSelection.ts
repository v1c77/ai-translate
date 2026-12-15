import * as vscode from 'vscode';
import { getConfig } from '../core/config.js';
import {
  detectSemanticKind,
  generateNamingCandidates,
  isAsciiIdentifierOrPhrase,
} from '../core/naming.js';
import type { TranslationService } from '../core/translator.js';

const namingPendingDecoration = vscode.window.createTextEditorDecorationType({
  backgroundColor: 'rgba(239, 68, 68, 0.20)',
  border: '1px solid rgba(239, 68, 68, 0.65)',
  borderRadius: '2px',
});

export async function namingFromSelectedText(
  translator: TranslationService,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.selection.isEmpty) {
    vscode.window.showInformationMessage(
      'AI Translate: Select text to generate an identifier name.',
    );
    return;
  }

  const selection = editor.selection;
  const originalText = editor.document.getText(selection).trim();
  if (!originalText) {
    return;
  }

  const cfg = getConfig();
  const lineText = editor.document.lineAt(selection.start.line).text;
  const before = lineText.slice(0, selection.start.character);
  const after =
    selection.start.line === selection.end.line
      ? lineText.slice(selection.end.character)
      : '';

  const semanticKind = detectSemanticKind(before, after, editor.document.languageId);

  editor.setDecorations(namingPendingDecoration, [selection]);
  let englishPhrase = originalText;

  try {
    if (!isAsciiIdentifierOrPhrase(originalText)) {
      englishPhrase = await translator.translate(originalText, {
        to: 'English',
        context: 'identifier',
        skipLanguageDetect: true,
      });
    }
  } catch (err) {
    editor.setDecorations(namingPendingDecoration, []);
    const msg = err instanceof Error ? err.message : String(err);
    vscode.window.showErrorMessage(`AI Translate naming failed: ${msg}`);
    return;
  } finally {
    editor.setDecorations(namingPendingDecoration, []);
  }

  const candidates = generateNamingCandidates(
    englishPhrase,
    editor.document.languageId,
    semanticKind,
    cfg.namingConventions,
  );

  if (candidates.length === 0) {
    vscode.window.showWarningMessage(
      `AI Translate: Could not generate identifier from "${englishPhrase}".`,
    );
    return;
  }

  // Write the top candidate immediately, then let the user cycle/confirm via QuickPick
  const startPos = selection.start;
  let currentText = candidates[0].identifier;

  const replaceCurrent = async (nextText: string): Promise<void> => {
    const endPos = editor.document.positionAt(
      editor.document.offsetAt(startPos) + currentText.length,
    );
    const range = new vscode.Range(startPos, endPos);
    await editor.edit(
      (eb) => eb.replace(range, nextText),
      { undoStopBefore: false, undoStopAfter: false },
    );
    currentText = nextText;
  };

  // First replace original selection with top candidate
  await editor.edit((eb) => eb.replace(selection, currentText));

  const qp = vscode.window.createQuickPick<
    vscode.QuickPickItem & { identifier: string }
  >();
  qp.title = `AI Translate Naming (${editor.document.languageId} · ${semanticKind})`;
  qp.placeholder = 'Enter to keep, ↓/↑ to preview styles, Esc to revert';
  qp.items = candidates.map((c, idx) => ({
    label: c.identifier,
    description: `${c.style}${idx === 0 ? ' (recommended)' : ''}`,
    identifier: c.identifier,
  }));

  let accepted = false;

  qp.onDidChangeActive(async (items) => {
    const active = items[0];
    if (active && active.identifier !== currentText) {
      await replaceCurrent(active.identifier);
    }
  });

  qp.onDidAccept(() => {
    accepted = true;
    qp.hide();
  });

  qp.onDidHide(async () => {
    if (!accepted && currentText !== originalText) {
      await replaceCurrent(originalText);
    }
    qp.dispose();
  });

  qp.show();
}

export function disposeNamingDecoration(): void {
  namingPendingDecoration.dispose();
}
