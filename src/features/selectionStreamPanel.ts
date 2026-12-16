import * as path from 'node:path';
import * as vscode from 'vscode';
import { extractCodeContext } from '../core/codeContext.js';
import { getConfig } from '../core/config.js';
import {
  formatHeaderComment,
  isCodeLanguage,
  stripStreamingCodeFences,
} from '../core/streamFormat.js';
import type { TranslationService } from '../core/translator.js';
import type { CodeContext, TranslateContext } from '../providers/types.js';

export const STREAM_VIEW_SCHEME = 'ai-translate';

/**
 * Native VS Code virtual document provider for Stream View.
 * Uses VS Code's built-in syntax highlighting, color theme, font, folding, and
 * Vim bindings — streaming annotated code with inline comments directly into a
 * single read-only side editor (no redundant Original pane, no Replace button).
 */
class NativeStreamViewProvider
  implements vscode.TextDocumentContentProvider, vscode.Disposable
{
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;

  private readonly contents = new Map<string, string>();
  private activeAbort?: AbortController;

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.contents.get(uri.toString()) ?? '';
  }

  async showForActiveSelection(translator: TranslationService): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) {
      vscode.window.showInformationMessage(
        'AI Translate: Select code or text first to open Stream View.',
      );
      return;
    }

    const text = editor.document.getText(editor.selection);
    if (!text.trim()) {
      return;
    }

    const languageId = editor.document.languageId || 'plaintext';
    const baseName = path.basename(editor.document.fileName || 'snippet.txt');
    const codeMode = isCodeLanguage(languageId);
    const context: TranslateContext = codeMode ? 'codeAnnotate' : 'general';
    const codeContext = codeMode
      ? extractCodeContext(editor.document, editor.selection, {
          linesBefore: 10,
          linesAfter: 10,
          maxChars: 1600,
        })
      : undefined;

    await this.streamToNativeEditor({
      virtualPath: `/[AI] ${baseName}`,
      languageId,
      text,
      context,
      codeContext,
      translator,
    });
  }

  async showForText(
    text: string,
    label: string,
    context: 'general' | 'gitCommit' | 'symbol' | 'hover',
    translator: TranslationService,
  ): Promise<void> {
    if (!text.trim()) {
      return;
    }
    const safeName =
      label
        .replace(/[^A-Za-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'translation';
    await this.streamToNativeEditor({
      virtualPath: `/[AI] ${safeName}.md`,
      languageId: 'markdown',
      text: text.trim(),
      context,
      translator,
    });
  }

  private async streamToNativeEditor(params: {
    virtualPath: string;
    languageId: string;
    text: string;
    context: TranslateContext;
    codeContext?: CodeContext;
    translator: TranslationService;
  }): Promise<void> {
    this.activeAbort?.abort();
    const abort = new AbortController();
    this.activeAbort = abort;

    const cfg = getConfig();
    const engine = cfg.defaultEngine;
    const toLang = cfg.parentLanguage;
    const uri = vscode.Uri.from({
      scheme: STREAM_VIEW_SCHEME,
      path: params.virtualPath,
    });
    const key = uri.toString();

    const makeBody = (status: string, content: string): string => {
      const header = formatHeaderComment(
        params.languageId,
        `AI Translate · ${engine} · ${status}`,
      );
      return content ? `${header}\n\n${content}` : `${header}\n`;
    };

    this.contents.set(key, makeBody('Streaming...', ''));
    this.emitter.fire(uri);

    const doc = await vscode.workspace.openTextDocument(uri);
    if (doc.languageId !== params.languageId) {
      try {
        await vscode.languages.setTextDocumentLanguage(doc, params.languageId);
      } catch {
        // Fallback to filename-inferred language if unknown languageId
      }
    }

    await vscode.window.showTextDocument(doc, {
      viewColumn: vscode.ViewColumn.Beside,
      preserveFocus: true,
      preview: true,
    });

    const started = Date.now();
    let ttftMs: number | undefined;
    let lastEmit = 0;

    try {
      const finalResult = await params.translator.translate(params.text, {
        to: toLang,
        engine,
        context: params.context,
        codeContext: params.codeContext,
        skipLanguageDetect: true,
        signal: abort.signal,
        onChunk: (_delta, accumulated) => {
          if (abort.signal.aborted) {
            return;
          }
          if (ttftMs === undefined) {
            ttftMs = Date.now() - started;
          }
          const now = Date.now();
          if (now - lastEmit < 50) {
            return;
          }
          lastEmit = now;
          const cleaned =
            params.context === 'codeAnnotate'
              ? stripStreamingCodeFences(accumulated, false)
              : accumulated;
          this.contents.set(key, makeBody(`Streaming · TTFT ${ttftMs}ms`, cleaned));
          this.emitter.fire(uri);
        },
      });

      if (abort.signal.aborted) {
        return;
      }

      const totalMs = Date.now() - started;
      const status =
        ttftMs !== undefined
          ? `Done · TTFT ${ttftMs}ms · ${totalMs}ms`
          : `Done · ${totalMs}ms`;
      const cleanedFinal =
        params.context === 'codeAnnotate'
          ? stripStreamingCodeFences(finalResult, true)
          : finalResult;
      this.contents.set(key, makeBody(status, cleanedFinal));
      this.emitter.fire(uri);
    } catch (err) {
      if (!abort.signal.aborted) {
        const msg = err instanceof Error ? err.message : String(err);
        this.contents.set(key, makeBody(`Error: ${msg}`, ''));
        this.emitter.fire(uri);
      }
    }
  }

  dispose(): void {
    this.activeAbort?.abort();
    this.emitter.dispose();
    this.contents.clear();
  }
}

export const selectionStreamPanel = new NativeStreamViewProvider();
