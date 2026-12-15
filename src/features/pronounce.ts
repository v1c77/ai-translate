import { spawn, type ChildProcess } from 'node:child_process';
import * as vscode from 'vscode';
import { getConfig } from '../core/config.js';
import { escapeHtml } from '../core/markdownBlocks.js';
import { normalizeTextForSpeech } from '../core/pronunciation.js';

export class Pronouncer implements vscode.Disposable {
  private activeProcess?: ChildProcess;
  private remotePanel?: vscode.WebviewPanel;
  private readonly webviewSpeakers = new Set<
    (text: string, lang: string, rate: number) => boolean
  >();

  registerWebviewSpeaker(
    fn: (text: string, lang: string, rate: number) => boolean,
  ): vscode.Disposable {
    this.webviewSpeakers.add(fn);
    return new vscode.Disposable(() => this.webviewSpeakers.delete(fn));
  }

  async speak(rawText: string): Promise<void> {
    const text = normalizeTextForSpeech(rawText);
    if (!text) {
      vscode.window.showInformationMessage('AI Translate: Nothing to pronounce.');
      return;
    }

    const cfg = getConfig();
    const accent = cfg.pronunciation.accent;
    const rate = Math.min(2.0, Math.max(0.5, cfg.pronunciation.rate));

    // 1. Prefer any already-open client Webview (works cross-platform & over Remote-SSH silently!)
    for (const speaker of this.webviewSpeakers) {
      if (speaker(text, accent, rate)) {
        return;
      }
    }

    // 2. Over Remote-SSH with no open Webview yet, use a compact client Webview (Web Speech API)
    if (vscode.env.remoteName) {
      this.speakViaWebview(text, rawText.trim(), accent, rate);
      return;
    }

    if (process.platform === 'darwin') {
      await this.speakMacOS(text, accent, rate);
      return;
    }

    if (process.platform === 'win32') {
      await this.speakWindows(text, rate);
      return;
    }

    // Local Linux desktop: try espeak-ng / espeak / spd-say, else Webview fallback
    const ok = await this.speakLinux(text, accent, rate);
    if (!ok) {
      this.speakViaWebview(text, rawText.trim(), accent, rate);
    }
  }

  private stopActiveProcess(): void {
    if (this.activeProcess && !this.activeProcess.killed) {
      this.activeProcess.kill();
    }
    this.activeProcess = undefined;
  }

  private speakMacOS(text: string, accent: 'en-US' | 'en-GB', rate: number): Promise<void> {
    this.stopActiveProcess();
    // macOS `say` default is ~175 wpm
    const wpm = Math.round(175 * rate);
    const voice = accent === 'en-GB' ? 'Daniel' : 'Samantha';

    return new Promise((resolve) => {
      const proc = spawn('/usr/bin/say', ['-v', voice, '-r', String(wpm), text], {
        stdio: 'ignore',
      });
      this.activeProcess = proc;
      proc.on('error', () => {
        // Fallback without -v flag if selected voice is not installed
        const fallback = spawn('/usr/bin/say', ['-r', String(wpm), text], {
          stdio: 'ignore',
        });
        this.activeProcess = fallback;
        fallback.on('exit', () => resolve());
        fallback.on('error', () => resolve());
      });
      proc.on('exit', (code) => {
        if (code && code !== 0 && this.activeProcess === proc) {
          const fallback = spawn('/usr/bin/say', ['-r', String(wpm), text], {
            stdio: 'ignore',
          });
          this.activeProcess = fallback;
          fallback.on('exit', () => resolve());
          fallback.on('error', () => resolve());
        } else {
          resolve();
        }
      });
    });
  }

  private speakWindows(text: string, rate: number): Promise<void> {
    this.stopActiveProcess();
    // SpeechSynthesizer.Rate is -10..10 (0 = normal)
    const winRate = Math.round((rate - 1) * 5);
    const script =
      'Add-Type -AssemblyName System.Speech; ' +
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ' +
      `$s.Rate = ${winRate}; ` +
      '$s.Speak($env:AI_TRANSLATE_TTS_TEXT)';

    return new Promise((resolve) => {
      const proc = spawn('powershell', ['-NoProfile', '-Command', script], {
        stdio: 'ignore',
        env: { ...process.env, AI_TRANSLATE_TTS_TEXT: text },
      });
      this.activeProcess = proc;
      proc.on('exit', () => resolve());
      proc.on('error', () => resolve());
    });
  }

  private speakLinux(text: string, accent: 'en-US' | 'en-GB', rate: number): Promise<boolean> {
    this.stopActiveProcess();
    const wpm = Math.round(165 * rate);
    const voice = accent === 'en-GB' ? 'en-gb' : 'en-us';
    const candidates: Array<[string, string[]]> = [
      ['espeak-ng', ['-v', voice, '-s', String(wpm), text]],
      ['espeak', ['-v', voice, '-s', String(wpm), text]],
      ['spd-say', [text]],
    ];

    const tryNext = (idx: number): Promise<boolean> => {
      if (idx >= candidates.length) {
        return Promise.resolve(false);
      }
      const [cmd, args] = candidates[idx];
      return new Promise((resolve) => {
        const proc = spawn(cmd, args, { stdio: 'ignore' });
        this.activeProcess = proc;
        let failed = false;
        proc.on('error', () => {
          failed = true;
          void tryNext(idx + 1).then(resolve);
        });
        proc.on('exit', (code) => {
          if (!failed) {
            resolve(code === 0);
          }
        });
      });
    };

    return tryNext(0);
  }

  private speakViaWebview(
    speakText: string,
    displayRaw: string,
    accent: 'en-US' | 'en-GB',
    rate: number,
  ): void {
    if (!this.remotePanel) {
      this.remotePanel = vscode.window.createWebviewPanel(
        'aiTranslate.pronounce',
        'AI Translate · Pronounce',
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        { enableScripts: true, retainContextWhenHidden: true },
      );
      this.remotePanel.onDidDispose(() => {
        this.remotePanel = undefined;
      });
    } else {
      this.remotePanel.reveal(vscode.ViewColumn.Beside, true);
    }

    const nonce = String(Date.now());
    this.remotePanel.webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body {
    font-family: var(--vscode-font-family);
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
    padding: 16px;
    margin: 0;
  }
  .card {
    background: var(--vscode-editorWidget-background);
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.25));
    border-radius: 8px;
    padding: 14px 16px;
  }
  .raw {
    font-family: var(--vscode-editor-font-family);
    font-size: 16px;
    font-weight: 600;
    margin-bottom: 6px;
    word-break: break-word;
  }
  .spoken {
    color: var(--vscode-descriptionForeground);
    font-size: 13px;
    margin-bottom: 12px;
  }
  .actions { display: flex; gap: 8px; align-items: center; }
  button {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border: none;
    border-radius: 4px;
    padding: 5px 12px;
    cursor: pointer;
    font-size: 12px;
  }
  button.secondary {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
  }
  .status { margin-left: auto; font-size: 12px; color: var(--vscode-descriptionForeground); }
</style>
</head>
<body>
  <div class="card" data-nonce="${nonce}">
    <div class="raw">${escapeHtml(displayRaw)}</div>
    <div class="spoken">${escapeHtml(speakText)}</div>
    <div class="actions">
      <button id="us">🔊 US (en-US)</button>
      <button id="uk" class="secondary">🔊 UK (en-GB)</button>
      <span id="status" class="status">Speaking...</span>
    </div>
  </div>
  <script>
    const text = ${JSON.stringify(speakText)};
    const rate = ${Number(rate)};
    const defaultLang = ${JSON.stringify(accent)};
    const statusEl = document.getElementById('status');

    function play(lang) {
      if (!('speechSynthesis' in window)) {
        statusEl.textContent = 'Web Speech API unavailable';
        return;
      }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      u.rate = rate;
      u.onstart = () => { statusEl.textContent = 'Speaking (' + lang + ')...'; };
      u.onend = () => { statusEl.textContent = 'Done (' + lang + ')'; };
      u.onerror = (e) => { statusEl.textContent = 'Speech error: ' + (e.error || 'unknown'); };
      window.speechSynthesis.speak(u);
    }

    document.getElementById('us').addEventListener('click', () => play('en-US'));
    document.getElementById('uk').addEventListener('click', () => play('en-GB'));
    play(defaultLang);
  </script>
</body>
</html>`;
  }

  dispose(): void {
    this.stopActiveProcess();
    this.remotePanel?.dispose();
  }
}

export const pronouncer = new Pronouncer();
