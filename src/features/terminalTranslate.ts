import * as vscode from 'vscode';
import { getConfig } from '../core/config.js';
import { escapeHtml } from '../core/markdownBlocks.js';
import type { TranslationService } from '../core/translator.js';
import { pronouncer } from './pronounce.js';

export interface TerminalLogEntry {
  id: number;
  timestamp: string;
  engine: string;
  targetLanguage: string;
  source: string;
  translated: string;
  streaming?: boolean;
}

export class TerminalTranslateViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'aiTranslate.terminalLogView';

  private view?: vscode.WebviewView;
  private speakerReg?: vscode.Disposable;
  private entries: TerminalLogEntry[] = [];
  private sortAsc = false;
  private nextId = 1;

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    this.speakerReg?.dispose();
    this.speakerReg = pronouncer.registerWebviewSpeaker((text, lang, rate) => {
      if (!this.view) {
        return false;
      }
      void this.view.webview.postMessage({ type: 'speak', text, lang, rate });
      return true;
    });
    webviewView.onDidDispose(() => {
      this.speakerReg?.dispose();
      this.speakerReg = undefined;
      this.view = undefined;
    });
    webviewView.webview.onDidReceiveMessage(async (msg: { type: string; id?: number }) => {
      if (msg.type === 'copy' && typeof msg.id === 'number') {
        const hit = this.entries.find((e) => e.id === msg.id);
        if (hit?.translated) {
          await vscode.env.clipboard.writeText(hit.translated);
          vscode.window.showInformationMessage('Copied translation to clipboard.');
        }
      } else if (msg.type === 'clear') {
        this.clear();
      }
    });
    this.render();
  }

  startStreamingEntry(entry: Omit<TerminalLogEntry, 'id' | 'timestamp' | 'translated' | 'streaming'>): number {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const timestamp = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const id = this.nextId++;
    this.entries.push({
      id,
      timestamp,
      ...entry,
      translated: '',
      streaming: true,
    });
    if (this.entries.length > 200) {
      this.entries.shift();
    }
    this.render();
    this.view?.show?.(true);
    return id;
  }

  updateStreamingEntry(id: number, translated: string, done: boolean): void {
    const hit = this.entries.find((e) => e.id === id);
    if (!hit) {
      return;
    }
    hit.translated = translated;
    hit.streaming = !done;
    // Live DOM patch without flickering the entire Webview
    if (this.view) {
      void this.view.webview.postMessage({
        type: 'streamUpdate',
        id,
        translated,
        done,
      });
    }
  }

  setSortOrder(asc: boolean): void {
    this.sortAsc = asc;
    this.render();
  }

  clear(): void {
    this.entries = [];
    this.render();
  }

  private render(): void {
    if (!this.view) {
      return;
    }

    const ordered = this.sortAsc ? [...this.entries] : [...this.entries].reverse();
    const cardsHtml =
      ordered.length === 0
        ? `<div class="empty">
             <p>No terminal translations yet.</p>
             <p class="hint">Select text in the integrated terminal and press <code>Cmd/Ctrl+Alt+\`</code> or click <strong>Terminal Translate</strong> in the status bar.</p>
           </div>`
        : ordered
            .map(
              (item) => `
          <div class="card" data-entry-id="${item.id}">
            <div class="meta">
              <span class="badge">${escapeHtml(item.engine)}</span>
              <span class="lang">→ ${escapeHtml(item.targetLanguage)}</span>
              <span class="time">${escapeHtml(item.timestamp)}</span>
              <button class="copy-btn" data-id="${item.id}">Copy</button>
            </div>
            <div class="source">${escapeHtml(item.source)}</div>
            <div class="translated"><span class="tr-text">${escapeHtml(item.translated)}</span>${item.streaming ? '<span class="cursor"></span>' : ''}</div>
          </div>`,
            )
            .join('');

    this.view.webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body {
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
    color: var(--vscode-foreground);
    padding: 8px;
    margin: 0;
  }
  .empty {
    color: var(--vscode-descriptionForeground);
    padding: 16px 8px;
    text-align: center;
  }
  .hint { font-size: 12px; opacity: 0.85; }
  .card {
    background: var(--vscode-editorWidget-background);
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.25));
    border-radius: 6px;
    padding: 8px 10px;
    margin-bottom: 10px;
  }
  .meta {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--vscode-descriptionForeground);
    margin-bottom: 6px;
  }
  .badge {
    background: var(--vscode-badge-background);
    color: var(--vscode-badge-foreground);
    padding: 1px 6px;
    border-radius: 10px;
    font-weight: 600;
  }
  .time { margin-left: auto; }
  .copy-btn {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    border: none;
    border-radius: 3px;
    padding: 2px 6px;
    cursor: pointer;
    font-size: 11px;
  }
  .copy-btn:hover { background: var(--vscode-button-secondaryHoverBackground); }
  .source {
    font-family: var(--vscode-editor-font-family);
    font-size: 12px;
    color: var(--vscode-descriptionForeground);
    white-space: pre-wrap;
    word-break: break-word;
    padding-bottom: 6px;
    margin-bottom: 6px;
    border-bottom: 1px dashed var(--vscode-widget-border, rgba(128,128,128,0.25));
  }
  .translated {
    white-space: pre-wrap;
    word-break: break-word;
    line-height: 1.5;
  }
  .cursor {
    display: inline-block;
    width: 6px;
    height: 1em;
    background: var(--vscode-textLink-foreground);
    vertical-align: text-bottom;
    margin-left: 2px;
    animation: blink 0.9s steps(2, start) infinite;
  }
  @keyframes blink { to { visibility: hidden; } }
  code {
    background: var(--vscode-textCodeBlock-background);
    padding: 1px 4px;
    border-radius: 3px;
  }
</style>
</head>
<body>
  ${cardsHtml}
  <script>
    const vscode = acquireVsCodeApi();
    document.querySelectorAll('.copy-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        vscode.postMessage({ type: 'copy', id: Number(btn.getAttribute('data-id')) });
      });
    });
    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg.type === 'streamUpdate') {
        const card = document.querySelector('[data-entry-id="' + msg.id + '"]');
        if (!card) return;
        const textEl = card.querySelector('.tr-text');
        if (textEl) textEl.textContent = msg.translated || '';
        if (msg.done) {
          const cur = card.querySelector('.cursor');
          if (cur) cur.remove();
        }
      } else if (msg.type === 'speak' && msg.text && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(msg.text);
        u.lang = msg.lang || 'en-US';
        u.rate = msg.rate || 1.0;
        window.speechSynthesis.speak(u);
      }
    });
  </script>
</body>
</html>`;
  }
}

export async function translateTerminalSelectedText(
  translator: TranslationService,
  viewProvider: TerminalTranslateViewProvider,
): Promise<void> {
  const prevClipboard = await vscode.env.clipboard.readText();
  const sentinel = `__AI_TRANSLATE_EMPTY_${Date.now()}__`;
  await vscode.env.clipboard.writeText(sentinel);

  let entryId: number | undefined;
  try {
    await vscode.commands.executeCommand('workbench.action.terminal.copySelection');
    await new Promise((r) => setTimeout(r, 80));
    const copied = await vscode.env.clipboard.readText();

    if (!copied || copied === sentinel || !copied.trim()) {
      vscode.window.showInformationMessage(
        'AI Translate: No text selected in the active terminal.',
      );
      return;
    }

    const cfg = getConfig();
    await vscode.commands.executeCommand('aiTranslate.terminalLogView.focus');

    entryId = viewProvider.startStreamingEntry({
      engine: cfg.defaultEngine,
      targetLanguage: cfg.parentLanguage,
      source: copied.trim(),
    });

    const translated = await translator.translate(copied.trim(), {
      to: cfg.parentLanguage,
      context: 'terminal',
      onChunk: (_delta, accumulated) => {
        if (entryId !== undefined) {
          viewProvider.updateStreamingEntry(entryId, accumulated, false);
        }
      },
    });

    viewProvider.updateStreamingEntry(entryId, translated, true);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (entryId !== undefined) {
      viewProvider.updateStreamingEntry(entryId, `[Error] ${msg}`, true);
    }
    vscode.window.showErrorMessage(`AI Translate terminal failed: ${msg}`);
  } finally {
    await vscode.env.clipboard.writeText(prevClipboard);
  }
}
