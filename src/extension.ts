import * as vscode from 'vscode';
import { CONFIG_SECTION, getConfig, updateConfig } from './core/config.js';
import { gitCommitCache } from './core/gitCommit.js';
import { Logger } from './core/logger.js';
import { TranslationService } from './core/translator.js';
import {
  replaceHoverComment,
  translateAllComments,
  translateSelectedComments,
} from './features/commentTranslate.js';
import {
  AiTranslateHoverProvider,
  replaceHoverSelection,
  type ReplaceHoverCommentArgs,
  type ReplaceHoverSelectionArgs,
} from './features/hoverProvider.js';
import {
  selectionStreamPanel,
  STREAM_VIEW_SCHEME,
} from './features/selectionStreamPanel.js';
import {
  mdPreviewTranslate,
  translateExtensionDetails,
} from './features/immersivePreview.js';
import {
  disposeNamingDecoration,
  namingFromSelectedText,
} from './features/namingFromSelection.js';
import { pronouncer } from './features/pronounce.js';
import {
  disposeReplaceSelection,
  replaceTranslateSelectedText,
} from './features/replaceSelection.js';
import {
  pickDefaultEngine,
  pickLanguage,
  StatusBarController,
} from './features/statusBar.js';
import {
  TerminalTranslateViewProvider,
  translateTerminalSelectedText,
} from './features/terminalTranslate.js';

export function activate(context: vscode.ExtensionContext): void {
  const logger = new Logger('AI Translate');
  const translator = new TranslationService(logger);
  const statusBar = new StatusBarController();
  const terminalViewProvider = new TerminalTranslateViewProvider();
  const hoverProvider = new AiTranslateHoverProvider(translator);

  context.subscriptions.push(
    logger,
    statusBar,
    vscode.workspace.registerTextDocumentContentProvider(
      STREAM_VIEW_SCHEME,
      selectionStreamPanel,
    ),
    vscode.languages.registerHoverProvider({ scheme: 'file' }, hoverProvider),
    vscode.languages.registerHoverProvider({ scheme: 'untitled' }, hoverProvider),
    vscode.window.registerWebviewViewProvider(
      TerminalTranslateViewProvider.viewType,
      terminalViewProvider,
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(CONFIG_SECTION)) {
        translator.syncLimits();
        statusBar.refresh();
      }
    }),
  );

  const register = (
    cmd: string,
    handler: (...args: any[]) => unknown,
  ) => {
    context.subscriptions.push(vscode.commands.registerCommand(cmd, handler));
  };

  // Core translation commands
  register('aiTranslate.copyText', async (textArg?: string) => {
    if (typeof textArg === 'string' && textArg) {
      await vscode.env.clipboard.writeText(textArg);
      vscode.window.setStatusBarMessage('$(check) AI Translate: Copied to clipboard', 2500);
    }
  });
  register('aiTranslate.pronounceText', async (textArg?: string) => {
    let text = typeof textArg === 'string' ? textArg.trim() : '';
    if (!text) {
      const editor = vscode.window.activeTextEditor;
      if (editor) {
        if (!editor.selection.isEmpty) {
          text = editor.document.getText(editor.selection).trim();
        } else {
          const wordRange = editor.document.getWordRangeAtPosition(
            editor.selection.active,
          );
          if (wordRange) {
            text = editor.document.getText(wordRange).trim();
          }
        }
      }
    }
    if (!text) {
      vscode.window.showInformationMessage(
        'AI Translate: Place cursor on a word or select text to pronounce.',
      );
      return;
    }
    await pronouncer.speak(text);
  });
  register('aiTranslate.translateSelectionStream', () =>
    selectionStreamPanel.showForActiveSelection(translator),
  );
  register('aiTranslate.replaceSelectedText', () =>
    replaceTranslateSelectedText(translator),
  );
  register('aiTranslate.replaceHoverSelection', (args?: ReplaceHoverSelectionArgs) =>
    replaceHoverSelection(args),
  );
  register('aiTranslate.namingFromSelectedText', () =>
    namingFromSelectedText(translator),
  );
  register('aiTranslate.translateAllComments', () =>
    translateAllComments(translator),
  );
  register('aiTranslate.translateSelectedComments', () =>
    translateSelectedComments(translator),
  );
  register('aiTranslate.replaceHoverComment', (args?: ReplaceHoverCommentArgs) =>
    replaceHoverComment(args),
  );

  // Settings & toggles
  register('aiTranslate.setDefaultEngine', () => pickDefaultEngine());
  register('aiTranslate.setTargetLanguage', () =>
    pickLanguage('targetLanguage', 'Select target language (for selection replacement)'),
  );
  register('aiTranslate.setParentLanguage', () =>
    pickLanguage('parentLanguage', 'Select native language (for hover/comments/preview)'),
  );
  register('aiTranslate.toggleHover', async () => {
    const next = !getConfig().hover.enable;
    await updateConfig('hover.enable', next);
    statusBar.refresh();
    vscode.window.showInformationMessage(
      `AI Translate Hover ${next ? 'Enabled' : 'Disabled'}.`,
    );
  });
  register('aiTranslate.toggleLanguageDetect', async () => {
    const next = !getConfig().optimize.enableLanguageDetect;
    await updateConfig('optimize.enableLanguageDetect', next);
    vscode.window.showInformationMessage(
      `AI Translate Language Auto-Detection ${next ? 'Enabled' : 'Disabled'}.`,
    );
  });

  // Terminal translation & log view
  register('aiTranslate.translateTerminalText', () =>
    translateTerminalSelectedText(translator, terminalViewProvider),
  );
  register('aiTranslate.openTerminalLogView', () =>
    vscode.commands.executeCommand('aiTranslate.terminalLogView.focus'),
  );
  register('aiTranslate.sortTerminalLogsAsc', () =>
    terminalViewProvider.setSortOrder(true),
  );
  register('aiTranslate.sortTerminalLogsDesc', () =>
    terminalViewProvider.setSortOrder(false),
  );
  register('aiTranslate.clearTerminalLogs', () => terminalViewProvider.clear());

  // Output channel & cache
  register('aiTranslate.openOutputPanel', () => logger.show(false));
  register('aiTranslate.clearOutputPanel', () => logger.clear());
  register('aiTranslate.clearCache', () => {
    translator.clearCache();
    vscode.window.showInformationMessage('AI Translate cache cleared.');
  });

  // Immersive previews & Git commit stream
  register('aiTranslate.mdPreviewTranslate', () => mdPreviewTranslate(translator));
  register('aiTranslate.translateExtensionDetails', (extId?: string) =>
    translateExtensionDetails(translator, extId),
  );
  register('aiTranslate.translateGitCommit', async (line1BasedArg?: number) => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== 'file') {
      vscode.window.showInformationMessage('AI Translate: Open a Git-tracked file first.');
      return;
    }
    const line1 =
      typeof line1BasedArg === 'number' && line1BasedArg >= 1
        ? line1BasedArg
        : editor.selection.active.line + 1;
    const commit = await gitCommitCache.getCommitForLine(
      editor.document.uri.fsPath,
      line1,
      editor.document.version,
    );
    if (!commit) {
      vscode.window.showInformationMessage(
        'AI Translate: No committed Git history found for this line.',
      );
      return;
    }
    await selectionStreamPanel.showForText(
      commit.message,
      `Git Commit ${commit.shortSha} (${commit.author})`,
      'gitCommit',
      translator,
    );
  });

  logger.info(`AI Translate activated (defaultEngine=${getConfig().defaultEngine}).`);
}

export function deactivate(): void {
  disposeReplaceSelection();
  disposeNamingDecoration();
  selectionStreamPanel.dispose();
  pronouncer.dispose();
}
