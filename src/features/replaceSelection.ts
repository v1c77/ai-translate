import * as vscode from 'vscode';
import { extractCodeContext } from '../core/codeContext.js';
import { getConfig } from '../core/config.js';
import type { TranslationService } from '../core/translator.js';

const pendingDecoration = vscode.window.createTextEditorDecorationType({
  backgroundColor: 'rgba(239, 68, 68, 0.18)',
  border: '1px solid rgba(239, 68, 68, 0.55)',
  borderRadius: '2px',
});

async function streamReplaceSingleSelection(
  editor: vscode.TextEditor,
  selection: vscode.Selection,
  translator: TranslationService,
  targetLanguage: string,
  engine: string,
): Promise<void> {
  const original = editor.document.getText(selection);
  const startOffset = editor.document.offsetAt(selection.start);
  let currentLength = original.length;
  let hasWrittenFirst = false;
  let pendingText: string | null = null;
  let editQueue = Promise.resolve();
  let lastFlushAt = 0;

  const applyEdit = (nextText: string, isFinal: boolean) => {
    editQueue = editQueue.then(async () => {
      const startPos = editor.document.positionAt(startOffset);
      const endPos = editor.document.positionAt(startOffset + currentLength);
      const range = new vscode.Range(startPos, endPos);
      const undoStopBefore = !hasWrittenFirst;
      const undoStopAfter = isFinal;
      const ok = await editor.edit(
        (eb) => eb.replace(range, nextText),
        { undoStopBefore, undoStopAfter },
      );
      if (ok) {
        hasWrittenFirst = true;
        currentLength = nextText.length;
        const newEndPos = editor.document.positionAt(startOffset + currentLength);
        if (!isFinal) {
          editor.setDecorations(pendingDecoration, [new vscode.Range(startPos, newEndPos)]);
        } else {
          editor.setDecorations(pendingDecoration, []);
          editor.selection = new vscode.Selection(startPos, newEndPos);
        }
      }
    });
  };

  editor.setDecorations(pendingDecoration, [selection]);

  try {
    const finalResult = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `AI Translate (${engine}) → ${targetLanguage}`,
        cancellable: true,
      },
      async (progress, token) => {
        const abort = new AbortController();
        token.onCancellationRequested(() => abort.abort());
        progress.report({ message: 'Streaming...' });
        const codeContext = extractCodeContext(editor.document, selection, {
          linesBefore: 5,
          linesAfter: 5,
          maxChars: 1000,
        });
        return translator.translate(original, {
          to: targetLanguage,
          context: 'general',
          codeContext,
          skipLanguageDetect: false,
          signal: abort.signal,
          onChunk: (_delta, accumulated) => {
            pendingText = accumulated;
            const now = Date.now();
            if (now - lastFlushAt >= 40) {
              lastFlushAt = now;
              const snap = pendingText;
              pendingText = null;
              if (snap !== null) {
                applyEdit(snap, false);
              }
            }
          },
        });
      },
    );

    applyEdit(finalResult, true);
    await editQueue;
  } catch (err) {
    await editQueue;
    editor.setDecorations(pendingDecoration, []);
    const msg = err instanceof Error ? err.message : String(err);
    vscode.window.showErrorMessage(`AI Translate failed: ${msg}`);
  }
}

export async function replaceTranslateSelectedText(
  translator: TranslationService,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return;
  }

  const nonEmpty = editor.selections.filter((s) => !s.isEmpty);
  if (nonEmpty.length === 0) {
    vscode.window.showInformationMessage('AI Translate: Please select text to translate.');
    return;
  }

  const cfg = getConfig();

  // Single selection + streaming enabled -> stream tokens progressively directly in editor!
  if (nonEmpty.length === 1 && cfg.stream) {
    await streamReplaceSingleSelection(
      editor,
      nonEmpty[0],
      translator,
      cfg.targetLanguage,
      cfg.defaultEngine,
    );
    return;
  }

  const texts = nonEmpty.map((sel) => editor.document.getText(sel));
  editor.setDecorations(pendingDecoration, nonEmpty);

  try {
    const translated = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `AI Translate (${cfg.defaultEngine}) → ${cfg.targetLanguage}`,
        cancellable: true,
      },
      async (progress, token) => {
        const abort = new AbortController();
        token.onCancellationRequested(() => abort.abort());
        return translator.translateMany(
          texts,
          {
            to: cfg.targetLanguage,
            context: 'general',
            skipLanguageDetect: false,
            signal: abort.signal,
          },
          (done, total) => {
            progress.report({
              message: `${done}/${total}`,
              increment: (1 / total) * 100,
            });
          },
        );
      },
    );

    if (translated.length !== nonEmpty.length) {
      return;
    }

    await editor.edit((editBuilder) => {
      for (let i = 0; i < nonEmpty.length; i++) {
        if (translated[i] !== undefined) {
          editBuilder.replace(nonEmpty[i], translated[i]);
        }
      }
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    vscode.window.showErrorMessage(`AI Translate failed: ${msg}`);
  } finally {
    editor.setDecorations(pendingDecoration, []);
  }
}

export function disposeReplaceSelection(): void {
  pendingDecoration.dispose();
}
