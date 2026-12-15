import * as vscode from 'vscode';

export class Logger implements vscode.Disposable {
  private readonly channel: vscode.OutputChannel;

  constructor(name = 'AI Translate') {
    this.channel = vscode.window.createOutputChannel(name);
  }

  private stamp(): string {
    const d = new Date();
    const pad = (n: number, w = 2) => String(n).padStart(w, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
  }

  info(message: string): void {
    this.channel.appendLine(`${this.stamp()} [info] ${message}`);
  }

  warn(message: string): void {
    this.channel.appendLine(`${this.stamp()} [warn] ${message}`);
  }

  error(message: string, err?: unknown): void {
    const extra = err instanceof Error ? ` ${err.message}` : err ? ` ${String(err)}` : '';
    this.channel.appendLine(`${this.stamp()} [error] ${message}${extra}`);
  }

  show(preserveFocus = true): void {
    this.channel.show(preserveFocus);
  }

  clear(): void {
    this.channel.clear();
  }

  dispose(): void {
    this.channel.dispose();
  }
}
