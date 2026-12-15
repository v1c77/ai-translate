import { execFile } from 'node:child_process';
import * as path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface GitCommitInfo {
  sha: string;
  shortSha: string;
  author: string;
  subject: string;
  message: string;
}

const ZERO_SHA = '0000000000000000000000000000000000000000';

/** Strip trailing git trailers (Change-Id, Signed-off-by, Reviewed-by, etc.) */
export function cleanCommitMessage(rawMessage: string): string {
  const lines = rawMessage.replace(/\r\n/g, '\n').split('\n');
  const trailerRe =
    /^(Change-Id|Signed-off-by|Reviewed-by|Acked-by|Tested-by|Co-authored-by|Reported-by|Fixes|Cc):\s/i;

  // Trim trailing blank lines and trailer lines from the bottom
  while (lines.length > 0) {
    const last = lines[lines.length - 1].trim();
    if (last === '' || trailerRe.test(last)) {
      lines.pop();
    } else {
      break;
    }
  }
  return lines.join('\n').trim();
}

export function parseBlamePorcelain(output: string): {
  sha: string;
  author: string;
  summary: string;
} | null {
  const lines = output.replace(/\r\n/g, '\n').split('\n');
  if (lines.length === 0) {
    return null;
  }
  const firstParts = lines[0].trim().split(/\s+/);
  const sha = firstParts[0];
  if (!sha || !/^[0-9a-f]{7,40}$/i.test(sha) || sha === ZERO_SHA) {
    return null;
  }
  let author = '';
  let summary = '';
  for (const line of lines.slice(1)) {
    if (line.startsWith('author ')) {
      author = line.slice(7).trim();
    } else if (line.startsWith('summary ')) {
      summary = line.slice(8).trim();
    }
  }
  return { sha, author, summary };
}

class GitCommitCache {
  private readonly commitBySha = new Map<string, GitCommitInfo>();
  private readonly lineShaCache = new Map<string, { sha: string | null; expiresAt: number }>();
  private readonly nonGitDirs = new Map<string, number>();

  async getCommitForLine(
    fsPath: string,
    lineNumber1Based: number,
    docVersion: number,
  ): Promise<GitCommitInfo | null> {
    const dir = path.dirname(fsPath);
    const nonGitUntil = this.nonGitDirs.get(dir);
    if (nonGitUntil && Date.now() < nonGitUntil) {
      return null;
    }

    const lineKey = `${fsPath}:${docVersion}:${lineNumber1Based}`;
    const cachedLine = this.lineShaCache.get(lineKey);
    let sha: string | null | undefined;
    let author = '';
    let summary = '';

    if (cachedLine && Date.now() < cachedLine.expiresAt) {
      sha = cachedLine.sha;
    } else {
      try {
        const { stdout } = await execFileAsync(
          'git',
          [
            'blame',
            '-L',
            `${lineNumber1Based},${lineNumber1Based}`,
            '--porcelain',
            '--',
            path.basename(fsPath),
          ],
          { cwd: dir, timeout: 3000, maxBuffer: 256 * 1024 },
        );
        const parsed = parseBlamePorcelain(stdout);
        sha = parsed?.sha ?? null;
        author = parsed?.author ?? '';
        summary = parsed?.summary ?? '';
        this.cacheLine(lineKey, sha);
      } catch (err) {
        const stderr =
          err && typeof err === 'object' && 'stderr' in err
            ? String((err as { stderr?: unknown }).stderr ?? '')
            : '';
        if (stderr.includes('not a git repository')) {
          this.nonGitDirs.set(dir, Date.now() + 60_000);
        }
        this.cacheLine(lineKey, null);
        return null;
      }
    }

    if (!sha) {
      return null;
    }

    const shaKey = `${dir}:${sha}`;
    const cachedCommit = this.commitBySha.get(shaKey);
    if (cachedCommit) {
      return cachedCommit;
    }

    try {
      const { stdout } = await execFileAsync(
        'git',
        ['show', '-s', '--format=%an%n%s%n%n%b', sha],
        { cwd: dir, timeout: 3000, maxBuffer: 256 * 1024 },
      );
      const nlIdx = stdout.indexOf('\n');
      const resolvedAuthor = nlIdx !== -1 ? stdout.slice(0, nlIdx).trim() : author;
      const rawBody = nlIdx !== -1 ? stdout.slice(nlIdx + 1) : summary;
      const cleaned = cleanCommitMessage(rawBody) || summary;
      if (!cleaned) {
        return null;
      }
      const subject = cleaned.split('\n')[0] || summary;
      const info: GitCommitInfo = {
        sha,
        shortSha: sha.slice(0, 8),
        author: resolvedAuthor || author,
        subject,
        message: cleaned,
      };
      if (this.commitBySha.size > 500) {
        const oldest = this.commitBySha.keys().next().value;
        if (oldest !== undefined) {
          this.commitBySha.delete(oldest);
        }
      }
      this.commitBySha.set(shaKey, info);
      return info;
    } catch {
      return null;
    }
  }

  private cacheLine(key: string, sha: string | null): void {
    if (this.lineShaCache.size > 1000) {
      const oldest = this.lineShaCache.keys().next().value;
      if (oldest !== undefined) {
        this.lineShaCache.delete(oldest);
      }
    }
    this.lineShaCache.set(key, { sha, expiresAt: Date.now() + 60_000 });
  }
}

export const gitCommitCache = new GitCommitCache();
