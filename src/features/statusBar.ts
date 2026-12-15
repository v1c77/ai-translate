import * as vscode from 'vscode';
import { getConfig, updateConfig } from '../core/config.js';
import { listAvailableEngines } from '../providers/factory.js';
import { SUPPORTED_LANGUAGES } from '../providers/types.js';

export class StatusBarController implements vscode.Disposable {
  private readonly engineItem: vscode.StatusBarItem;
  private readonly languageItem: vscode.StatusBarItem;
  private readonly terminalItem: vscode.StatusBarItem;

  constructor() {
    this.engineItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      102,
    );
    this.engineItem.command = 'aiTranslate.setDefaultEngine';

    this.languageItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      101,
    );
    this.languageItem.command = 'aiTranslate.setTargetLanguage';

    this.terminalItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      100,
    );
    this.terminalItem.command = 'aiTranslate.translateTerminalText';
    this.terminalItem.text = '$(terminal) Translate';
    this.terminalItem.tooltip = 'AI Translate: Translate selected terminal text (Cmd/Ctrl+Alt+`)';

    this.refresh();
  }

  refresh(): void {
    const cfg = getConfig();
    const hoverTag = cfg.hover.enable ? '' : ' (Hover Off)';

    this.engineItem.text = `$(sparkle) ${cfg.defaultEngine}${hoverTag}`;
    this.engineItem.tooltip = `AI Translate Engine: ${cfg.defaultEngine}\nHover: ${cfg.hover.enable ? 'Enabled' : 'Disabled'}\nClick to switch AI engine`;
    this.engineItem.show();

    this.languageItem.text = `$(globe) ${cfg.targetLanguage}`;
    this.languageItem.tooltip = `Target Language: ${cfg.targetLanguage}\nNative/Hover: ${cfg.parentLanguage}\nClick to change target language`;
    this.languageItem.show();

    if (cfg.showTerminalSelectTranslateBar) {
      this.terminalItem.show();
    } else {
      this.terminalItem.hide();
    }
  }

  dispose(): void {
    this.engineItem.dispose();
    this.languageItem.dispose();
    this.terminalItem.dispose();
  }
}

export async function pickDefaultEngine(): Promise<void> {
  const cfg = getConfig();
  const engines = listAvailableEngines(cfg);

  interface EnginePickItem extends vscode.QuickPickItem {
    engineId?: string;
    openSettings?: boolean;
  }

  const items: EnginePickItem[] = engines.map((e) => ({
    label: `${e.id === cfg.defaultEngine ? '$(check) ' : ''}${e.name}`,
    description: e.configured ? e.detail : `${e.detail} (API key not set)`,
    engineId: e.id,
  }));

  items.push({
    label: '$(gear) Configure AI Providers / Custom Engines...',
    description: 'Open AI Translate settings',
    openSettings: true,
  });

  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: `Select default AI translation engine (current: ${cfg.defaultEngine})`,
  });
  if (!picked) {
    return;
  }
  if (picked.openSettings) {
    await vscode.commands.executeCommand(
      'workbench.action.openSettings',
      'aiTranslate',
    );
    return;
  }
  if (picked.engineId) {
    await updateConfig('defaultEngine', picked.engineId);
    vscode.window.showInformationMessage(
      `AI Translate engine switched to "${picked.engineId}".`,
    );
  }
}

export async function pickLanguage(
  settingKey: 'targetLanguage' | 'parentLanguage',
  title: string,
): Promise<void> {
  const cfg = getConfig();
  const current = cfg[settingKey];
  const items: vscode.QuickPickItem[] = SUPPORTED_LANGUAGES.map((lang) => ({
    label: lang,
    description: lang === current ? '(current)' : '',
  }));
  items.push({
    label: '$(edit) Custom language...',
    description: 'Enter any language name supported by your AI model',
  });

  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: `${title} (current: ${current})`,
  });
  if (!picked) {
    return;
  }

  let selected = picked.label;
  if (selected.startsWith('$(edit)')) {
    const custom = await vscode.window.showInputBox({
      prompt: 'Enter language name (e.g. Chinese, English, Japanese, French)',
      value: current,
    });
    if (!custom?.trim()) {
      return;
    }
    selected = custom.trim();
  }

  await updateConfig(settingKey, selected);
  vscode.window.showInformationMessage(`AI Translate ${settingKey} set to "${selected}".`);
}
