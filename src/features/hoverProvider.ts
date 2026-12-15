import * as vscode from 'vscode';
import {
  extractCodeContext,
  extractDefinitionSnippet,
} from '../core/codeContext.js';
import {
  parseComments,
  type CommentSpan,
} from '../core/commentParser.js';
import {
  getConfig,
  isHoverEnabledForDocument,
} from '../core/config.js';
import { gitCommitCache } from '../core/gitCommit.js';
import { extractHoverParts } from '../core/hoverExtract.js';
import { extractSpeakableSymbol } from '../core/pronunciation.js';
import type { TranslationService } from '../core/translator.js';

function makePronounceLink(textToSpeak: string): string {
  const speakable = extractSpeakableSymbol(textToSpeak);
  if (!speakable) {
    return '';
  }
  const uri = vscode.Uri.parse(
    `command:aiTranslate.pronounceText?${encodeURIComponent(JSON.stringify([speakable]))}`,
  );
  return ` · [$(unmute)](${uri.toString()} "Pronounce: ${speakable.replace(/"/g, "'")}")`;
}

function makeCopyLink(translatedText: string, withLabel = false): string {
  if (!translatedText.trim()) {
    return '';
  }
  const uri = vscode.Uri.parse(
    `command:aiTranslate.copyText?${encodeURIComponent(JSON.stringify([translatedText]))}`,
  );
  return withLabel
    ? ` · [$(copy) Copy](${uri.toString()} "Copy translation")`
    : ` · [$(copy)](${uri.toString()} "Copy translation")`;
}

export interface ReplaceHoverCommentArgs {
  uri: string;
  startOffset: number;
  endOffset: number;
  translated: string;
  span: CommentSpan;
}

export interface ReplaceHoverSelectionArgs {
  uri: string;
  startOffset: number;
  endOffset: number;
  translated: string;
}

function findStringLiteralAtPosition(
  lineText: string,
  character: number,
): { start: number; end: number; content: string } | null {
  const quotes = ['"', "'", '`'];
  for (let i = 0; i < lineText.length; i++) {
    const ch = lineText[i];
    if (!quotes.includes(ch)) {
      continue;
    }
    let j = i + 1;
    while (j < lineText.length) {
      if (lineText[j] === '\\') {
        j += 2;
        continue;
      }
      if (lineText[j] === ch) {
        if (character >= i && character <= j) {
          const content = lineText.slice(i + 1, j).trim();
          if (content.length >= 2) {
            return { start: i, end: j + 1, content };
          }
        }
        i = j;
        break;
      }
      j++;
    }
  }
  return null;
}

function collectHoverChunks(hovers: vscode.Hover[]): string[] {
  const chunks: string[] = [];
  for (const h of hovers) {
    for (const part of h.contents) {
      if (typeof part === 'string') {
        chunks.push(part);
      } else if ('value' in part && typeof part.value === 'string') {
        chunks.push(part.value);
      }
    }
  }
  return chunks;
}

export async function replaceHoverSelection(
  args?: ReplaceHoverSelectionArgs,
): Promise<void> {
  if (!args || !args.uri) {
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

  const range = new vscode.Range(
    editor.document.positionAt(args.startOffset),
    editor.document.positionAt(args.endOffset),
  );
  await editor.edit((eb) => {
    eb.replace(range, args.translated);
  });
}

export class AiTranslateHoverProvider implements vscode.HoverProvider {
  private readonly translator: TranslationService;
  private isFetchingLspHover = false;

  constructor(translator: TranslationService) {
    this.translator = translator;
  }

  async provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): Promise<vscode.Hover | null> {
    if (this.isFetchingLspHover) {
      return null;
    }

    const cfg = getConfig();
    if (!cfg.hover.enable) {
      return null;
    }

    const abortController = new AbortController();
    const cancelSub = token.onCancellationRequested(() => abortController.abort());

    try {
      const toLang = cfg.parentLanguage;

      // 0. Active selection hover takes priority (works in any file when hover.selection is enabled)
      if (cfg.hover.selection && !token.isCancellationRequested) {
        const editor = vscode.window.activeTextEditor;
        if (
          editor &&
          editor.document.uri.toString() === document.uri.toString() &&
          !editor.selection.isEmpty &&
          editor.selection.contains(position)
        ) {
          const selectedText = document.getText(editor.selection).trim();
          if (selectedText && selectedText.length <= 4000) {
            const codeContext = extractCodeContext(document, editor.selection, {
              linesBefore: 6,
              linesAfter: 6,
              maxChars: 1200,
            });
            const translated = await this.translator.translate(selectedText, {
              to: toLang,
              context: 'hover',
              codeContext,
              signal: abortController.signal,
            });
            if (translated && translated.trim() !== selectedText.trim() && !token.isCancellationRequested) {
              const streamUri = vscode.Uri.parse(
                'command:aiTranslate.translateSelectionStream',
              );
              const md = new vscode.MarkdownString(undefined, true);
              md.isTrusted = {
                enabledCommands: [
                  'aiTranslate.copyText',
                  'aiTranslate.translateSelectionStream',
                  'aiTranslate.pronounceText',
                ],
              };
              const speakLink = makePronounceLink(selectedText);
              const copyLink = makeCopyLink(translated, true);
              md.appendMarkdown(
                `**$(sparkle) AI Translate** \`${cfg.defaultEngine}\`${speakLink}${copyLink} · [$(pulse) Stream View](${streamUri.toString()})\n\n`,
              );
              md.appendMarkdown(translated);
              return new vscode.Hover([md], editor.selection);
            }
          }
        }
      }

      const lineText = document.lineAt(position.line).text;
      const trimmedEndLen = lineText.trimEnd().length;
      const isTrailingBlameArea = position.character >= trimmedEndLen;

      // 0.5 GitLens inline blame hover (mouse hovering at/past end-of-line annotation)
      if (
        cfg.hover.gitCommit &&
        isTrailingBlameArea &&
        document.uri.scheme === 'file' &&
        !token.isCancellationRequested
      ) {
        const commitMd = await this.buildGitCommitHover(
          document,
          position.line,
          toLang,
          cfg.defaultEngine,
          abortController.signal,
        );
        if (commitMd && !token.isCancellationRequested) {
          return new vscode.Hover([commitMd]);
        }
      }

      if (!isHoverEnabledForDocument(document, cfg.hover.extensions)) {
        return null;
      }

      const sections: vscode.MarkdownString[] = [];
      let hoverRange: vscode.Range | undefined;

      // 1. Diagnostics hover translation
      if (cfg.hover.diagnostics) {
        const diags = vscode.languages
          .getDiagnostics(document.uri)
          .filter((d) => d.range.contains(position));
        if (diags.length > 0) {
          const diagText = diags.map((d) => d.message).join('\n');
          const codeContext = extractCodeContext(document, diags[0].range, {
            linesBefore: 4,
            linesAfter: 4,
            maxChars: 900,
          });
          const translated = await this.translator.translate(diagText, {
            to: toLang,
            context: 'hover',
            codeContext,
            signal: abortController.signal,
          });
          if (translated && translated.trim() !== diagText.trim()) {
            const md = new vscode.MarkdownString(
              `**$(sparkle) AI Translate · Diagnostic** \`${cfg.defaultEngine}\`\n\n${translated}`,
              true,
            );
            sections.push(md);
            hoverRange = diags[0].range;
          }
        }
      }

      // 2. Comment hover translation (with clickable one-click Replace Comment button)
      let matchedComment = false;
      if (cfg.hover.comment && !token.isCancellationRequested) {
        const offset = document.offsetAt(position);
        const spans = parseComments(
          document.getText(),
          document.languageId,
          cfg.multiLineMerge,
        );
        const hit = spans.find(
          (s) => offset >= s.startOffset && offset <= s.endOffset,
        );
        if (hit && hit.content.trim()) {
          matchedComment = true;
          const hitRange = new vscode.Range(
            document.positionAt(hit.startOffset),
            document.positionAt(hit.endOffset),
          );
          const codeContext = extractCodeContext(document, hitRange, {
            linesBefore: 4,
            linesAfter: 8,
            maxChars: 1100,
          });
          const translated = await this.translator.translate(hit.content, {
            to: toLang,
            context: 'comment',
            codeContext,
            signal: abortController.signal,
          });
          if (translated && translated.trim() !== hit.content.trim()) {
            const args: ReplaceHoverCommentArgs = {
              uri: document.uri.toString(),
              startOffset: hit.startOffset,
              endOffset: hit.endOffset,
              translated,
              span: hit,
            };
            const replaceCmdUri = vscode.Uri.parse(
              `command:aiTranslate.replaceHoverComment?${encodeURIComponent(JSON.stringify([args]))}`,
            );
            const switchCmdUri = vscode.Uri.parse('command:aiTranslate.setDefaultEngine');
            const md = new vscode.MarkdownString(undefined, true);
            md.isTrusted = {
              enabledCommands: [
                'aiTranslate.replaceHoverComment',
                'aiTranslate.setDefaultEngine',
              ],
            };
            md.appendMarkdown(
              `**$(sparkle) AI Translate** \`${cfg.defaultEngine}\` · [$(replace) Replace Comment](${replaceCmdUri.toString()}) · [$(gear) Engine](${switchCmdUri.toString()})\n\n`,
            );
            md.appendMarkdown(translated);
            sections.push(md);
            hoverRange = new vscode.Range(
              document.positionAt(hit.startOffset),
              document.positionAt(hit.endOffset),
            );
          }
        }
      }

      // 3. String literal hover translation
      let matchedString = false;
      if (!matchedComment && cfg.hover.string && !token.isCancellationRequested) {
        const hitStr = findStringLiteralAtPosition(lineText, position.character);
        if (hitStr) {
          matchedString = true;
          const codeContext = extractCodeContext(document, position, {
            linesBefore: 5,
            linesAfter: 5,
            maxChars: 1000,
          });
          const translated = await this.translator.translate(hitStr.content, {
            to: toLang,
            context: 'hover',
            codeContext,
            signal: abortController.signal,
          });
          if (translated && translated.trim() !== hitStr.content.trim()) {
            const md = new vscode.MarkdownString(undefined, true);
            md.isTrusted = { enabledCommands: ['aiTranslate.pronounceText', 'aiTranslate.copyText'] };
            md.appendMarkdown(
              `**$(sparkle) AI Translate · String** \`${cfg.defaultEngine}\`${makePronounceLink(hitStr.content)}${makeCopyLink(translated)}\n\n${translated}`,
            );
            sections.push(md);
            hoverRange =
              hoverRange ??
              new vscode.Range(position.line, hitStr.start, position.line, hitStr.end);
          }
        }
      }

      // 4. LSP Hover documentation OR function/symbol signature overview (prioritized over bare variable hover)
      let matchedLsp = false;
      if (!matchedComment && !matchedString && cfg.hover.prompt && !token.isCancellationRequested) {
        this.isFetchingLspHover = true;
        let otherHovers: vscode.Hover[] = [];
        try {
          otherHovers =
            (await vscode.commands.executeCommand<vscode.Hover[]>(
              'vscode.executeHoverProvider',
              document.uri,
              position,
            )) ?? [];
        } finally {
          this.isFetchingLspHover = false;
        }

        const { prose, signature, hasRealProse } = extractHoverParts(
          collectHoverChunks(otherHovers),
        );
        const codeContext = extractCodeContext(document, position, {
          linesBefore: 6,
          linesAfter: 16,
          maxChars: 1600,
        });

        if (hasRealProse && prose.length <= 3000) {
          matchedLsp = true;
          const translated = await this.translator.translate(prose, {
            to: toLang,
            context: 'hover',
            codeContext,
            signal: abortController.signal,
          });
          if (translated && translated.trim() !== prose.trim()) {
            const wordAtPos = document.getWordRangeAtPosition(position);
            const speakTarget = wordAtPos ? document.getText(wordAtPos) : signature || prose;
            const md = new vscode.MarkdownString(undefined, true);
            md.isTrusted = { enabledCommands: ['aiTranslate.pronounceText', 'aiTranslate.copyText'] };
            md.appendMarkdown(
              `**$(sparkle) AI Translate · Doc** \`${cfg.defaultEngine}\`${makePronounceLink(speakTarget)}${makeCopyLink(translated)}\n\n${translated}`,
            );
            sections.push(md);
          }
        } else {
          // Combine metadata-only prose (e.g. clangd `variable BM_... / Type: int`) + signature
          const symbolTarget = [prose, signature].filter(Boolean).join('\n').trim();
          if (symbolTarget && symbolTarget.length >= 4 && symbolTarget.length <= 2000) {
            matchedLsp = true;
            const defSnippet = await extractDefinitionSnippet(document, position);
            if (defSnippet) {
              codeContext.definitionCode = defSnippet;
            }
            const translated = await this.translator.translate(symbolTarget, {
              to: toLang,
              context: 'symbol',
              codeContext,
              skipLanguageDetect: true,
              signal: abortController.signal,
            });
            if (translated && translated.trim() !== symbolTarget.trim()) {
              const wordAtPos = document.getWordRangeAtPosition(position);
              const speakTarget = wordAtPos ? document.getText(wordAtPos) : symbolTarget;
              const md = new vscode.MarkdownString(undefined, true);
              md.isTrusted = { enabledCommands: ['aiTranslate.pronounceText', 'aiTranslate.copyText'] };
              md.appendMarkdown(
                `**$(sparkle) AI Translate · Overview** \`${cfg.defaultEngine}\`${makePronounceLink(speakTarget)}${makeCopyLink(translated)}\n\n${translated}`,
              );
              sections.push(md);
            }
          }
        }
      }

      // 5. Fallback bare variable/identifier hover (only when LSP did not already explain the symbol)
      if (
        !matchedComment &&
        !matchedString &&
        !matchedLsp &&
        cfg.hover.variable &&
        !token.isCancellationRequested
      ) {
        const wordRange = document.getWordRangeAtPosition(position);
        if (wordRange) {
          const textToTranslate = document.getText(wordRange).trim();
          if (textToTranslate && textToTranslate.length <= 2000) {
            const codeContext = extractCodeContext(document, wordRange, {
              linesBefore: 6,
              linesAfter: 12,
              maxChars: 1400,
            });
            const translated = await this.translator.translate(textToTranslate, {
              to: toLang,
              context: 'symbol',
              codeContext,
              skipLanguageDetect: true,
              signal: abortController.signal,
            });
            if (translated && translated.trim() !== textToTranslate.trim()) {
              const md = new vscode.MarkdownString(undefined, true);
              md.isTrusted = { enabledCommands: ['aiTranslate.pronounceText', 'aiTranslate.copyText'] };
              md.appendMarkdown(
                `**$(sparkle) AI Translate · Symbol** \`${cfg.defaultEngine}\`${makePronounceLink(textToTranslate)}${makeCopyLink(translated)}\n\n${translated}`,
              );
              sections.push(md);
              hoverRange = hoverRange ?? wordRange;
            }
          }
        }
      }

      // 6. Fallback for hovering on end-of-line punctuation right next to GitLens blame (e.g. `}`)
      if (
        sections.length === 0 &&
        cfg.hover.gitCommit &&
        !isTrailingBlameArea &&
        document.uri.scheme === 'file' &&
        position.character >= Math.max(0, trimmedEndLen - 1) &&
        !document.getWordRangeAtPosition(position) &&
        !token.isCancellationRequested
      ) {
        const commitMd = await this.buildGitCommitHover(
          document,
          position.line,
          toLang,
          cfg.defaultEngine,
          abortController.signal,
        );
        if (commitMd) {
          sections.push(commitMd);
        }
      }

      if (sections.length === 0 || token.isCancellationRequested) {
        return null;
      }
      return new vscode.Hover(sections, hoverRange);
    } catch {
      return null;
    } finally {
      cancelSub.dispose();
    }
  }

  private async buildGitCommitHover(
    document: vscode.TextDocument,
    line0Based: number,
    toLang: string,
    engineName: string,
    signal: AbortSignal,
  ): Promise<vscode.MarkdownString | null> {
    const commit = await gitCommitCache.getCommitForLine(
      document.uri.fsPath,
      line0Based + 1,
      document.version,
    );
    if (!commit || !commit.message.trim()) {
      return null;
    }
    const translated = await this.translator.translate(commit.message, {
      to: toLang,
      context: 'gitCommit',
      signal,
    });
    if (!translated || translated.trim() === commit.message.trim()) {
      return null;
    }
    const streamCmd = vscode.Uri.parse(
      `command:aiTranslate.translateGitCommit?${encodeURIComponent(JSON.stringify([line0Based + 1]))}`,
    );
    const md = new vscode.MarkdownString(undefined, true);
    md.isTrusted = {
      enabledCommands: ['aiTranslate.translateGitCommit', 'aiTranslate.copyText'],
    };
    md.appendMarkdown(
      `**$(git-commit) AI Translate · Commit \`${commit.shortSha}\`** \`${engineName}\`${makeCopyLink(translated)} · [$(pulse) Stream View](${streamCmd.toString()})\n\n`,
    );
    md.appendMarkdown(translated);
    return md;
  }
}
