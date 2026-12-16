import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  extractCodeContext,
  findSymbolCallSites,
  type CallSiteSnippet,
} from '../core/codeContext.js';
import { getConfig } from '../core/config.js';
import {
  findPrimarySymbolInSelection,
  formatCommentSection,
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
 * Vim bindings — streaming:
 *   1. Function/block overview right at the function header + inline-annotated code
 *   2. Async parallel LSP call-site lookup & usage explanations right above the function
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

    const selection = editor.selection;
    const text = editor.document.getText(selection);
    if (!text.trim()) {
      return;
    }

    const languageId = editor.document.languageId || 'plaintext';
    const baseName = path.basename(editor.document.fileName || 'snippet.txt');
    const codeMode = isCodeLanguage(languageId);
    const context: TranslateContext = codeMode ? 'codeAnnotate' : 'general';
    const codeContext = codeMode
      ? extractCodeContext(editor.document, selection, {
          linesBefore: 10,
          linesAfter: 10,
          maxChars: 1600,
        })
      : undefined;

    let symbolLookup:
      | {
          document: vscode.TextDocument;
          symbolName: string;
          symbolPos: vscode.Position;
          excludeRange: vscode.Range;
        }
      | undefined;

    if (codeMode && editor.document.uri.scheme === 'file') {
      const detected = findPrimarySymbolInSelection(text);
      if (detected) {
        const selStartOffset = editor.document.offsetAt(selection.start);
        const symbolPos = editor.document.positionAt(
          selStartOffset + detected.offset,
        );
        symbolLookup = {
          document: editor.document,
          symbolName: detected.name,
          symbolPos,
          excludeRange: new vscode.Range(selection.start, selection.end),
        };
      }
    }

    await this.streamToNativeEditor({
      virtualPath: `/[AI] ${baseName}`,
      languageId,
      text,
      context,
      codeContext,
      symbolLookup,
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
    symbolLookup?: {
      document: vscode.TextDocument;
      symbolName: string;
      symbolPos: vscode.Position;
      excludeRange: vscode.Range;
    };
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

    let statusText = 'Streaming...';
    let usagesBlock = '';
    let mainContent = '';
    let lastFire = 0;

    const compose = (): string => {
      const header = formatHeaderComment(
        params.languageId,
        `AI Translate · ${engine} · ${statusText}`,
      );
      const parts = [header];
      if (usagesBlock) {
        parts.push(usagesBlock);
      }
      if (mainContent) {
        parts.push(mainContent);
      }
      return `${parts.join('\n\n')}\n`;
    };

    const flush = (force = false) => {
      if (abort.signal.aborted) {
        return;
      }
      const now = Date.now();
      if (!force && now - lastFire < 50) {
        return;
      }
      lastFire = now;
      this.contents.set(key, compose());
      this.emitter.fire(uri);
    };

    flush(true);

    const doc = await vscode.workspace.openTextDocument(uri);
    if (doc.languageId !== params.languageId) {
      try {
        await vscode.languages.setTextDocumentLanguage(doc, params.languageId);
      } catch {
        // Fallback to filename-inferred language
      }
    }

    await vscode.window.showTextDocument(doc, {
      viewColumn: vscode.ViewColumn.Beside,
      preserveFocus: true,
      preview: true,
    });

    const started = Date.now();
    let ttftMs: number | undefined;

    // Task A: Main stream (header function overview + inline-annotated code)
    const mainTask = (async () => {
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
            statusText = `Streaming · TTFT ${ttftMs}ms`;
            mainContent =
              params.context === 'codeAnnotate'
                ? stripStreamingCodeFences(accumulated, false, params.languageId)
                : accumulated;
            flush(false);
          },
        });

        if (abort.signal.aborted) {
          return;
        }
        const totalMs = Date.now() - started;
        statusText =
          ttftMs !== undefined
            ? `Done · TTFT ${ttftMs}ms · ${totalMs}ms`
            : `Done · ${totalMs}ms`;
        mainContent =
          params.context === 'codeAnnotate'
            ? stripStreamingCodeFences(finalResult, true, params.languageId)
            : finalResult;
        flush(true);
      } catch (err) {
        if (!abort.signal.aborted) {
          const msg = err instanceof Error ? err.message : String(err);
          statusText = `Error: ${msg}`;
          flush(true);
        }
      }
    })();

    // Task B (async & non-blocking): Discover LSP call sites & stream usage explanations
    const usagesTask = params.symbolLookup
      ? this.streamCallSiteUsages({
          lookup: params.symbolLookup,
          languageId: params.languageId,
          targetCode: params.text,
          engine,
          toLang,
          translator: params.translator,
          signal: abort.signal,
          onUpdate: (block, force) => {
            usagesBlock = block;
            flush(force);
          },
        })
      : Promise.resolve();

    await Promise.allSettled([mainTask, usagesTask]);
  }

  private async streamCallSiteUsages(opts: {
    lookup: {
      document: vscode.TextDocument;
      symbolName: string;
      symbolPos: vscode.Position;
      excludeRange: vscode.Range;
    };
    languageId: string;
    targetCode: string;
    engine: string;
    toLang: string;
    translator: TranslationService;
    signal: AbortSignal;
    onUpdate: (block: string, force: boolean) => void;
  }): Promise<void> {
    const { lookup, languageId, engine, toLang, translator, signal, onUpdate } = opts;

    const sites: CallSiteSnippet[] = await findSymbolCallSites(
      lookup.document,
      lookup.symbolPos,
      lookup.excludeRange,
      6,
    );
    if (signal.aborted || sites.length === 0) {
      return;
    }

    const titlePending = `【调用位置与用处】\`${lookup.symbolName}\` (${sites.length} 处引用，分析中...)`;
    const initialList = sites
      .map((s) => `- ${s.relativePath}:${s.line}`)
      .join('\n');
    onUpdate(formatCommentSection(languageId, titlePending, initialList), true);

    const callSitePayload = [
      `Target symbol: ${lookup.symbolName}`,
      `Target code (abbreviated):\n${opts.targetCode.slice(0, 600)}`,
      '',
      'Call sites:',
      ...sites.map(
        (s, i) =>
          `[${i + 1}] ${s.relativePath}:${s.line}\n${s.snippet}`,
      ),
    ].join('\n');

    const titleReady = `【调用位置与用处】\`${lookup.symbolName}\` (${sites.length} 处引用)`;
    try {
      const finalUsages = await translator.translate(callSitePayload, {
        to: toLang,
        engine,
        context: 'codeUsages',
        skipLanguageDetect: true,
        signal,
        onChunk: (_delta, accumulated) => {
          if (signal.aborted) {
            return;
          }
          onUpdate(
            formatCommentSection(languageId, titlePending, accumulated),
            false,
          );
        },
      });
      if (!signal.aborted && finalUsages.trim()) {
        onUpdate(
          formatCommentSection(languageId, titleReady, finalUsages),
          true,
        );
      }
    } catch {
      // Keep the discovered file:line list cleanly if the secondary AI call fails
      if (!signal.aborted) {
        onUpdate(
          formatCommentSection(languageId, titleReady, initialList),
          true,
        );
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
