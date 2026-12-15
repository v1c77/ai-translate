import * as vscode from 'vscode';
import { extractCodeContext } from '../core/codeContext.js';
import { getConfig } from '../core/config.js';
import { escapeHtml } from '../core/markdownBlocks.js';
import { normalizeTextForSpeech } from '../core/pronunciation.js';
import type { TranslationService } from '../core/translator.js';
import { listAvailableEngines } from '../providers/factory.js';
import { SUPPORTED_LANGUAGES, type CodeContext } from '../providers/types.js';
import { pronouncer } from './pronounce.js';

interface SelectionSnapshot {
  uri?: vscode.Uri;
  range?: vscode.Range;
  text: string;
  label?: string;
  context?: 'general' | 'gitCommit' | 'symbol' | 'hover';
  codeContext?: CodeContext;
}

class SelectionStreamPanelManager implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private speakerReg?: vscode.Disposable;
  private abort?: AbortController;
  private snapshot?: SelectionSnapshot;
  private latestTranslation = '';
  private currentEngine = '';
  private currentLang = '';

  async showForActiveSelection(translator: TranslationService): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) {
      vscode.window.showInformationMessage(
        'AI Translate: Select text first to open live stream translation.',
      );
      return;
    }

    const text = editor.document.getText(editor.selection).trim();
    if (!text) {
      return;
    }

    this.snapshot = {
      uri: editor.document.uri,
      range: new vscode.Range(editor.selection.start, editor.selection.end),
      text,
      context: 'hover',
      codeContext: extractCodeContext(editor.document, editor.selection, {
        linesBefore: 6,
        linesAfter: 8,
        maxChars: 1200,
      }),
    };

    const cfg = getConfig();
    this.currentEngine = cfg.defaultEngine;
    this.currentLang = cfg.parentLanguage;

    this.ensurePanel(translator);
    await this.runStream(translator);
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
    this.snapshot = {
      text: text.trim(),
      label,
      context,
    };
    const cfg = getConfig();
    this.currentEngine = cfg.defaultEngine;
    this.currentLang = cfg.parentLanguage;

    this.ensurePanel(translator);
    await this.runStream(translator);
  }

  private ensurePanel(translator: TranslationService): void {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Beside, true);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      'aiTranslate.selectionStream',
      'AI Translate · Live',
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, retainContextWhenHidden: true },
    );

    panel.webview.onDidReceiveMessage(
      async (msg: { type: string; value?: string }) => {
        if (msg.type === 'copy' && this.latestTranslation) {
          await vscode.env.clipboard.writeText(this.latestTranslation);
          vscode.window.showInformationMessage('Copied translation to clipboard.');
        } else if (msg.type === 'replace' && this.snapshot && this.latestTranslation) {
          await this.replaceInEditor();
        } else if (msg.type === 'setEngine' && msg.value) {
          this.currentEngine = msg.value;
          await this.runStream(translator);
        } else if (msg.type === 'setLang' && msg.value) {
          this.currentLang = msg.value;
          await this.runStream(translator);
        } else if (msg.type === 'retry') {
          await this.runStream(translator);
        }
      },
    );

    panel.onDidDispose(() => {
      this.abort?.abort();
      this.speakerReg?.dispose();
      this.speakerReg = undefined;
      this.panel = undefined;
    });

    this.panel = panel;
    this.speakerReg = pronouncer.registerWebviewSpeaker((text, lang, rate) => {
      if (!this.panel) {
        return false;
      }
      void this.panel.webview.postMessage({ type: 'speak', text, lang, rate });
      return true;
    });
  }

  private async replaceInEditor(): Promise<void> {
    if (!this.snapshot?.uri || !this.snapshot.range || !this.latestTranslation) {
      return;
    }
    const targetUri = this.snapshot.uri.toString();
    const editor =
      vscode.window.visibleTextEditors.find(
        (e) => e.document.uri.toString() === targetUri,
      ) ?? vscode.window.activeTextEditor;

    if (!editor || editor.document.uri.toString() !== targetUri) {
      vscode.window.showWarningMessage(
        'AI Translate: Source editor is no longer visible.',
      );
      return;
    }

    const range = this.snapshot.range;
    await editor.edit((eb) => {
      eb.replace(range, this.latestTranslation);
    });
  }

  private renderShell(): void {
    if (!this.panel || !this.snapshot) {
      return;
    }
    const engines = listAvailableEngines(getConfig()).map((e) => e.name);
    if (!engines.includes(this.currentEngine)) {
      engines.unshift(this.currentEngine);
    }

    const engineOptions = engines
      .map(
        (e) =>
          `<option value="${escapeHtml(e)}"${e === this.currentEngine ? ' selected' : ''}>${escapeHtml(e)}</option>`,
      )
      .join('');
    const langOptions = SUPPORTED_LANGUAGES.map(
      (l) =>
        `<option value="${escapeHtml(l)}"${l === this.currentLang ? ' selected' : ''}>${escapeHtml(l)}</option>`,
    ).join('');

    const canReplace = Boolean(this.snapshot.uri && this.snapshot.range);
    const labelText = this.snapshot.label || 'Original';
    const speakableSource = normalizeTextForSpeech(this.snapshot.text);
    const pronCfg = getConfig().pronunciation;
    this.panel.webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body {
    font-family: var(--vscode-font-family);
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
    margin: 0;
    padding: 14px 16px;
    line-height: 1.65;
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.25));
    margin-bottom: 14px;
    font-size: 12px;
  }
  select, button {
    background: var(--vscode-dropdown-background);
    color: var(--vscode-dropdown-foreground);
    border: 1px solid var(--vscode-dropdown-border, rgba(128,128,128,0.35));
    border-radius: 4px;
    padding: 3px 8px;
    font-size: 12px;
    cursor: pointer;
  }
  button.primary {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border: none;
  }
  button.primary:hover { background: var(--vscode-button-hoverBackground); }
  button.secondary {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    border: none;
  }
  .metrics {
    margin-left: auto;
    color: var(--vscode-descriptionForeground);
    font-size: 11px;
  }
  .section-label {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--vscode-descriptionForeground);
    margin-bottom: 6px;
  }
  .box {
    background: var(--vscode-editorWidget-background);
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.22));
    border-radius: 6px;
    padding: 12px 14px;
    white-space: pre-wrap;
    word-break: break-word;
    margin-bottom: 16px;
  }
  .source-box {
    font-family: var(--vscode-editor-font-family);
    font-size: 12.5px;
    color: var(--vscode-descriptionForeground);
    max-height: 200px;
    overflow-y: auto;
  }
  .output-box {
    font-size: 14px;
    min-height: 60px;
  }
  .cursor {
    display: inline-block;
    width: 7px;
    height: 1em;
    background: var(--vscode-textLink-foreground);
    vertical-align: text-bottom;
    margin-left: 2px;
    animation: blink 0.9s steps(2, start) infinite;
  }
  @keyframes blink { to { visibility: hidden; } }
  .error { color: var(--vscode-errorForeground); }
</style>
</head>
<body>
  <div class="toolbar">
    <select id="engine">${engineOptions}</select>
    <select id="lang">${langOptions}</select>
    <button id="btnSpeak" class="secondary" title="Pronounce source">🔊 Pronounce</button>
    ${canReplace ? '<button id="btnReplace" class="primary">Replace in Editor</button>' : ''}
    <button id="btnCopy" class="secondary">Copy</button>
    <button id="btnRetry" class="secondary">Retry</button>
    <span id="metrics" class="metrics">Streaming...</span>
  </div>

  <div class="section-label">${escapeHtml(labelText)}</div>
  <div class="box source-box" id="source">${escapeHtml(this.snapshot.text)}</div>

  <div class="section-label">Translation</div>
  <div class="box output-box" id="output"><span id="outText"></span><span id="cursor" class="cursor"></span></div>

  <script>
    const vscode = acquireVsCodeApi();
    const outText = document.getElementById('outText');
    const cursor = document.getElementById('cursor');
    const metrics = document.getElementById('metrics');

    document.getElementById('engine').addEventListener('change', (e) => {
      vscode.postMessage({ type: 'setEngine', value: e.target.value });
    });
    document.getElementById('lang').addEventListener('change', (e) => {
      vscode.postMessage({ type: 'setLang', value: e.target.value });
    });
    const btnReplace = document.getElementById('btnReplace');
    if (btnReplace) {
      btnReplace.addEventListener('click', () => {
        vscode.postMessage({ type: 'replace' });
      });
    }
    const speakText = ${JSON.stringify(speakableSource)};
    const defaultAccent = ${JSON.stringify(pronCfg.accent)};
    const defaultRate = ${Number(pronCfg.rate)};
    function speakNow(txt, lang, rate) {
      if (!txt || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(txt);
      u.lang = lang || defaultAccent;
      u.rate = rate || defaultRate;
      window.speechSynthesis.speak(u);
    }
    document.getElementById('btnSpeak').addEventListener('click', () => {
      speakNow(speakText, defaultAccent, defaultRate);
    });
    document.getElementById('btnCopy').addEventListener('click', () => {
      vscode.postMessage({ type: 'copy' });
    });
    document.getElementById('btnRetry').addEventListener('click', () => {
      vscode.postMessage({ type: 'retry' });
    });

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg.type === 'chunk') {
        outText.classList.remove('error');
        outText.textContent = msg.text;
        metrics.textContent = msg.status || 'Streaming...';
      } else if (msg.type === 'done') {
        outText.classList.remove('error');
        outText.textContent = msg.text;
        cursor.style.display = 'none';
        metrics.textContent = msg.status || 'Done';
      } else if (msg.type === 'error') {
        outText.classList.add('error');
        outText.textContent = msg.message;
        cursor.style.display = 'none';
        metrics.textContent = 'Failed';
      } else if (msg.type === 'speak') {
        speakNow(msg.text, msg.lang, msg.rate);
      }
    });
  </script>
</body>
</html>`;
  }

  private async runStream(translator: TranslationService): Promise<void> {
    if (!this.panel || !this.snapshot) {
      return;
    }

    this.abort?.abort();
    const abort = new AbortController();
    this.abort = abort;
    this.latestTranslation = '';
    this.renderShell();

    const started = Date.now();
    let ttftMs: number | undefined;

    try {
      const finalResult = await translator.translate(this.snapshot.text, {
        to: this.currentLang,
        engine: this.currentEngine,
        context: this.snapshot.context ?? 'general',
        codeContext: this.snapshot.codeContext,
        skipLanguageDetect: true,
        signal: abort.signal,
        onChunk: (_delta, accumulated) => {
          if (abort.signal.aborted) {
            return;
          }
          if (ttftMs === undefined) {
            ttftMs = Date.now() - started;
          }
          this.latestTranslation = accumulated;
          this.panel?.webview.postMessage({
            type: 'chunk',
            text: accumulated,
            status: `Streaming · TTFT ${ttftMs}ms`,
          });
        },
      });

      if (abort.signal.aborted) {
        return;
      }

      this.latestTranslation = finalResult;
      const totalMs = Date.now() - started;
      const status =
        ttftMs !== undefined
          ? `Done · TTFT ${ttftMs}ms · Total ${totalMs}ms`
          : `Done · ${totalMs}ms`;
      this.panel?.webview.postMessage({
        type: 'done',
        text: finalResult,
        status,
      });
    } catch (err) {
      if (!abort.signal.aborted) {
        const msg = err instanceof Error ? err.message : String(err);
        this.panel?.webview.postMessage({ type: 'error', message: msg });
      }
    }
  }

  dispose(): void {
    this.abort?.abort();
    this.panel?.dispose();
  }
}

export const selectionStreamPanel = new SelectionStreamPanelManager();
