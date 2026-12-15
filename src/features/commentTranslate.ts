import * as vscode from 'vscode';
import {
  formatTranslatedComment,
  parseComments,
  type CommentSpan,
} from '../core/commentParser.js';
import { getConfig } from '../core/config.js';
import type { TranslationService } from '../core/translator.js';
import type { ReplaceHoverCommentArgs } from './hoverProvider.js';

function getEolString(doc: vscode.TextDocument): string {
  return doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
}

async function translateAndReplaceSpans(
  editor: vscode.TextEditor,
  spans: CommentSpan[],
  translator: TranslationService,
): Promise<void> {
  if (spans.length === 0) {
    vscode.window.showInformationMessage('AI Translate: No comments found to translate.');
    return;
  }

  const cfg = getConfig();
  const toLang = cfg.parentLanguage;
  const eol = getEolString(editor.document);

  try {
    const translatedList = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `AI Translate: Translating ${spans.length} comment(s) via ${cfg.defaultEngine}`,
        cancellable: true,
      },
      async (progress, token) => {
        const abort = new AbortController();
        token.onCancellationRequested(() => abort.abort());
        const contents = spans.map((s) => s.content);
        return translator.translateMany(
          contents,
          {
            to: toLang,
            context: 'comment',
            signal: abort.signal,
          },
          (done, total) => {
            progress.report({
              message: `${done}/${total}`,
            });
          },
        );
      },
    );

    await editor.edit((editBuilder) => {
      for (let i = 0; i < spans.length; i++) {
        const span = spans[i];
        const translated = translatedList[i];
        if (!translated || translated.trim() === span.content.trim()) {
          continue;
        }
        const replacement = formatTranslatedComment(span, translated, eol);
        const range = new vscode.Range(
          editor.document.positionAt(span.startOffset),
          editor.document.positionAt(span.endOffset),
        );
        editBuilder.replace(range, replacement);
      }
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    vscode.window.showErrorMessage(`AI Translate comment replacement failed: ${msg}`);
  }
}

export async function translateAllComments(
  translator: TranslationService,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return;
  }
  const cfg = getConfig();
  const spans = parseComments(
    editor.document.getText(),
    editor.document.languageId,
    cfg.multiLineMerge,
  );
  await translateAndReplaceSpans(editor, spans, translator);
}

export async function translateSelectedComments(
  translator: TranslationService,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return;
  }
  const selections = editor.selections.filter((s) => !s.isEmpty);
  if (selections.length === 0) {
    vscode.window.showInformationMessage(
      'AI Translate: Please select a code range containing comments.',
    );
    return;
  }

  const cfg = getConfig();
  const allSpans = parseComments(
    editor.document.getText(),
    editor.document.languageId,
    cfg.multiLineMerge,
  );

  const selRanges = selections.map((s) => ({
    start: editor.document.offsetAt(s.start),
    end: editor.document.offsetAt(s.end),
  }));

  const selectedSpans = allSpans.filter((span) =>
    selRanges.some((r) => span.endOffset > r.start && span.startOffset < r.end),
  );

  await translateAndReplaceSpans(editor, selectedSpans, translator);
}

export async function replaceHoverComment(
  args?: ReplaceHoverCommentArgs,
): Promise<void> {
  if (!args || !args.uri || !args.span) {
    return;
  }
  const targetUri = vscode.Uri.parse(args.uri);
  const editor =
    vscode.window.visibleTextEditors.find(
      (e) => e.document.uri.toString() === targetUri.toString(),
    ) ?? vscode.window.activeTextEditor;

  if (!editor || editor.document.uri.toString() !== targetUri.toString()) {
    return;
  }

  const eol = getEolString(editor.document);
  const replacement = formatTranslatedComment(args.span, args.translated, eol);
  const range = new vscode.Range(
    editor.document.positionAt(args.startOffset),
    editor.document.positionAt(args.endOffset),
  );
  await editor.edit((editBuilder) => {
    editBuilder.replace(range, replacement);
  });
}
