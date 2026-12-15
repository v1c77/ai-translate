import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { getConfig } from '../core/config.js';
import {
  escapeHtml,
  renderSimpleMarkdown,
  splitMarkdownBlocks,
  type MarkdownBlock,
} from '../core/markdownBlocks.js';
import type { TranslationService } from '../core/translator.js';
import { listAvailableEngines } from '../providers/factory.js';
import { SUPPORTED_LANGUAGES } from '../providers/types.js';

interface RenderedBlock {
  block: MarkdownBlock;
  translated?: string;
}

function renderSingleBlockInner(
  idx: number,
  block: MarkdownBlock,
  translated: string | undefined,
  mode: 'bilingual' | 'translated',
): string {
  if (block.type === 'code') {
    const lines = block.raw.split(/\r?\n/);
    const inner = lines.slice(1, lines.length > 1 ? -1 : undefined).join('\n');
    return `<pre><code>${escapeHtml(inner || block.raw)}</code></pre>`;
  }
  if (block.type === 'hr') {
    return '<hr/>';
  }
  if (block.type === 'html') {
    return '';
  }

  if (block.type === 'heading') {
    const lvl = Math.min(6, Math.max(1, block.level ?? 2));
    const origHtml = renderSimpleMarkdown(block.text ?? block.raw);
    const transClean = translated ? translated.replace(/^#{1,6}\s+/, '') : '';
    const transHtml = transClean ? renderSimpleMarkdown(transClean) : '';
    if (mode === 'translated' && transHtml) {
      return `<h${lvl} data-block="${idx}">${transHtml}</h${lvl}>`;
    }
    return `<h${lvl} data-block="${idx}">${origHtml}<div class="tr-heading" data-tr="${idx}">${transHtml}</div></h${lvl}>`;
  }

  const origHtml = renderSimpleMarkdown(block.raw);
  const wrapClass = block.type === 'blockquote' ? 'block quote' : 'block';

  if (!block.translatable) {
    return `<div class="${wrapClass}" data-block="${idx}">${origHtml}</div>`;
  }

  const transHtml = translated ? renderSimpleMarkdown(translated) : '';
  if (mode === 'translated') {
    return `<div class="${wrapClass} tr-only" data-block="${idx}"><div data-tr="${idx}">${transHtml || origHtml}</div></div>`;
  }
  return `<div class="${wrapClass}" data-block="${idx}">
    <div class="orig">${origHtml}</div>
    <div class="tr" data-tr="${idx}" style="${transHtml ? '' : 'display:none'}">${transHtml}</div>
  </div>`;
}

function buildWebviewHtml(
  title: string,
  items: RenderedBlock[],
  opts: {
    mode: 'bilingual' | 'translated';
    engine: string;
    targetLanguage: string;
    statusText: string;
    engines: string[];
  },
): string {
  const engineOptions = opts.engines
    .map(
      (e) =>
        `<option value="${escapeHtml(e)}"${e === opts.engine ? ' selected' : ''}>${escapeHtml(e)}</option>`,
    )
    .join('');

  const langOptions = SUPPORTED_LANGUAGES.map(
    (l) =>
      `<option value="${escapeHtml(l)}"${l === opts.targetLanguage ? ' selected' : ''}>${escapeHtml(l)}</option>`,
  ).join('');

  const contentHtml = items
    .map((item, idx) => renderSingleBlockInner(idx, item.block, item.translated, opts.mode))
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body {
    font-family: var(--vscode-font-family);
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
    margin: 0;
    padding: 0;
    line-height: 1.65;
  }
  .toolbar {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    background: var(--vscode-editorWidget-background);
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.25));
    font-size: 12px;
  }
  .toolbar select, .toolbar button {
    background: var(--vscode-dropdown-background);
    color: var(--vscode-dropdown-foreground);
    border: 1px solid var(--vscode-dropdown-border, rgba(128,128,128,0.35));
    border-radius: 4px;
    padding: 3px 8px;
    font-size: 12px;
    cursor: pointer;
  }
  .toolbar button {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    border: none;
  }
  .toolbar button.active {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
  }
  .status {
    margin-left: auto;
    color: var(--vscode-descriptionForeground);
  }
  main {
    max-width: 900px;
    margin: 0 auto;
    padding: 20px 24px 48px;
  }
  h1, h2, h3, h4, h5, h6 {
    margin-top: 1.4em;
    margin-bottom: 0.6em;
    border-bottom: 1px solid rgba(128,128,128,0.18);
    padding-bottom: 4px;
  }
  .tr-heading {
    font-size: 0.86em;
    font-weight: 500;
    color: var(--vscode-textLink-foreground);
    margin-top: 3px;
  }
  .block { margin: 12px 0; }
  .quote {
    border-left: 3px solid var(--vscode-textLink-foreground);
    padding-left: 12px;
  }
  .orig { margin-bottom: 4px; }
  .tr {
    color: var(--vscode-textLink-foreground);
    background: rgba(59, 130, 246, 0.07);
    border-left: 3px solid var(--vscode-textLink-foreground);
    padding: 6px 10px;
    border-radius: 0 4px 4px 0;
  }
  pre {
    background: var(--vscode-textCodeBlock-background);
    padding: 12px;
    border-radius: 6px;
    overflow-x: auto;
    font-family: var(--vscode-editor-font-family);
    font-size: 13px;
  }
  code {
    background: var(--vscode-textCodeBlock-background);
    padding: 1px 4px;
    border-radius: 3px;
    font-family: var(--vscode-editor-font-family);
  }
  pre code { background: transparent; padding: 0; }
  a { color: var(--vscode-textLink-foreground); }
  hr { border: none; border-top: 1px solid rgba(128,128,128,0.3); margin: 20px 0; }
</style>
</head>
<body>
  <div class="toolbar">
    <strong>${escapeHtml(title)}</strong>
    <select id="engine">${engineOptions}</select>
    <select id="lang">${langOptions}</select>
    <button id="btnBilingual" class="${opts.mode === 'bilingual' ? 'active' : ''}">Bilingual</button>
    <button id="btnTranslated" class="${opts.mode === 'translated' ? 'active' : ''}">Translation Only</button>
    <button id="btnRefresh">Refresh</button>
    <span id="status" class="status">${escapeHtml(opts.statusText)}</span>
  </div>
  <main>${contentHtml}</main>
  <script>
    const vscode = acquireVsCodeApi();
    document.getElementById('engine').addEventListener('change', (e) => {
      vscode.postMessage({ type: 'setEngine', value: e.target.value });
    });
    document.getElementById('lang').addEventListener('change', (e) => {
      vscode.postMessage({ type: 'setLang', value: e.target.value });
    });
    document.getElementById('btnBilingual').addEventListener('click', () => {
      vscode.postMessage({ type: 'setMode', value: 'bilingual' });
    });
    document.getElementById('btnTranslated').addEventListener('click', () => {
      vscode.postMessage({ type: 'setMode', value: 'translated' });
    });
    document.getElementById('btnRefresh').addEventListener('click', () => {
      vscode.postMessage({ type: 'refresh' });
    });

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg.type === 'blockUpdate') {
        const el = document.querySelector('[data-tr="' + msg.index + '"]');
        if (el) {
          el.style.display = '';
          el.innerHTML = msg.html;
        }
      } else if (msg.type === 'status') {
        const s = document.getElementById('status');
        if (s) s.textContent = msg.text;
      }
    });
  </script>
</body>
</html>`;
}

export async function openImmersiveMarkdownPreview(
  title: string,
  markdownSource: string,
  translator: TranslationService,
): Promise<void> {
  const cfg = getConfig();
  let currentEngine = cfg.defaultEngine;
  let currentLang = cfg.parentLanguage;
  let mode: 'bilingual' | 'translated' = 'bilingual';

  const panel = vscode.window.createWebviewPanel(
    'aiTranslate.immersivePreview',
    `AI Translate: ${title}`,
    vscode.ViewColumn.Beside,
    { enableScripts: true, retainContextWhenHidden: true },
  );

  const blocks = splitMarkdownBlocks(markdownSource);
  let rendered: RenderedBlock[] = blocks.map((block) => ({ block }));
  let currentAbort: AbortController | undefined;

  const paintFull = (statusText: string) => {
    const engines = listAvailableEngines(getConfig()).map((e) => e.name);
    if (!engines.includes(currentEngine)) {
      engines.unshift(currentEngine);
    }
    panel.webview.html = buildWebviewHtml(title, rendered, {
      mode,
      engine: currentEngine,
      targetLanguage: currentLang,
      statusText,
      engines,
    });
  };

  const runTranslate = async () => {
    currentAbort?.abort();
    const abort = new AbortController();
    currentAbort = abort;

    rendered = blocks.map((block) => ({ block }));
    const targets: Array<{ idx: number; text: string; isHeading: boolean }> = [];

    blocks.forEach((b, idx) => {
      if (b.translatable) {
        const text = b.type === 'heading' ? (b.text ?? b.raw) : b.raw;
        if (text.trim()) {
          targets.push({ idx, text, isHeading: b.type === 'heading' });
        }
      }
    });

    if (targets.length === 0) {
      paintFull('Nothing to translate');
      return;
    }

    paintFull(`Streaming 0/${targets.length}...`);

    let doneCount = 0;
    try {
      await Promise.all(
        targets.map(async ({ idx, text, isHeading }) => {
          let lastPost = 0;
          const result = await translator.translate(text, {
            to: currentLang,
            engine: currentEngine,
            context: 'markdown',
            signal: abort.signal,
            onChunk: (_delta, accumulated) => {
              if (abort.signal.aborted) {
                return;
              }
              const now = Date.now();
              if (now - lastPost < 50) {
                return;
              }
              lastPost = now;
              rendered[idx].translated = accumulated;
              const clean = isHeading ? accumulated.replace(/^#{1,6}\s+/, '') : accumulated;
              void panel.webview.postMessage({
                type: 'blockUpdate',
                index: idx,
                html: renderSimpleMarkdown(clean),
              });
            },
          });

          if (abort.signal.aborted) {
            return;
          }
          rendered[idx].translated = result;
          doneCount++;
          const clean = isHeading ? result.replace(/^#{1,6}\s+/, '') : result;
          void panel.webview.postMessage({
            type: 'blockUpdate',
            index: idx,
            html: renderSimpleMarkdown(clean),
          });
          void panel.webview.postMessage({
            type: 'status',
            text:
              doneCount < targets.length
                ? `Streaming ${doneCount}/${targets.length}...`
                : `Done (${targets.length} blocks · ${currentEngine})`,
          });
        }),
      );
    } catch (err) {
      if (!abort.signal.aborted) {
        const msg = err instanceof Error ? err.message : String(err);
        void panel.webview.postMessage({ type: 'status', text: `Error: ${msg}` });
      }
    }
  };

  panel.webview.onDidReceiveMessage(async (msg: { type: string; value?: string }) => {
    if (msg.type === 'setMode' && (msg.value === 'bilingual' || msg.value === 'translated')) {
      mode = msg.value;
      paintFull(`Mode: ${mode}`);
    } else if (msg.type === 'setEngine' && msg.value) {
      currentEngine = msg.value;
      await runTranslate();
    } else if (msg.type === 'setLang' && msg.value) {
      currentLang = msg.value;
      await runTranslate();
    } else if (msg.type === 'refresh') {
      await runTranslate();
    }
  });

  panel.onDidDispose(() => {
    currentAbort?.abort();
  });

  await runTranslate();
}

export async function mdPreviewTranslate(
  translator: TranslationService,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showInformationMessage('AI Translate: Open a Markdown file first.');
    return;
  }
  const fileName = path.basename(editor.document.fileName || 'Markdown');
  await openImmersiveMarkdownPreview(fileName, editor.document.getText(), translator);
}

export async function translateExtensionDetails(
  translator: TranslationService,
  extensionIdArg?: string,
): Promise<void> {
  let extensionId = typeof extensionIdArg === 'string' ? extensionIdArg : '';

  if (!extensionId) {
    const allExts = vscode.extensions.all.filter((e) => !e.packageJSON?.isBuiltin);
    const picked = await vscode.window.showQuickPick(
      allExts.map((ext) => ({
        label: ext.packageJSON?.displayName || ext.id,
        description: ext.id,
        detail: ext.packageJSON?.description || '',
        id: ext.id,
      })),
      { placeHolder: 'Select an installed extension to translate its README' },
    );
    if (!picked) {
      return;
    }
    extensionId = picked.id;
  }

  const ext = vscode.extensions.getExtension(extensionId);
  if (!ext) {
    vscode.window.showWarningMessage(
      `AI Translate: Extension "${extensionId}" is not installed locally.`,
    );
    return;
  }

  const candidates = ['README.md', 'readme.md', 'README.MD', 'Readme.md'];
  let readmeContent = '';
  for (const name of candidates) {
    try {
      readmeContent = await fs.readFile(path.join(ext.extensionPath, name), 'utf8');
      break;
    } catch {
      // try next
    }
  }

  if (!readmeContent.trim()) {
    vscode.window.showWarningMessage(
      `AI Translate: No README.md found for extension "${extensionId}".`,
    );
    return;
  }

  const title = ext.packageJSON?.displayName || ext.id;
  await openImmersiveMarkdownPreview(title, readmeContent, translator);
}
