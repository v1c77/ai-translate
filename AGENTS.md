# Agent Guidelines for `ai-translate`

## Project Overview

`ai-translate` is an open-source, AI-native, BYOK (Bring Your Own Key) VS Code / Cursor / Antigravity IDE translation extension.

- **No login, no subscription, no telemetry**: all translation requests go directly to user-configured AI endpoints (OpenAI, Anthropic, Google Gemini, DeepSeek, or Custom HTTP / OpenAI-compatible gateways such as Magpie, GLM, Qwen, Ollama).
- **Architecture**:
  - `src/providers/`: AI provider implementations (`openai.ts`, `anthropic.ts`, `gemini.ts`, `deepseek.ts`, `custom.ts`, `http.ts`, `factory.ts`, `types.ts`). Keep this layer free of `vscode` imports so it stays unit-testable with plain Node.
  - `src/core/`: Caching (`cache.ts`), concurrency/rate-limit scheduler (`scheduler.ts`), batching (`batcher.ts`), language detection (`languageDetect.ts`), comment parser (`commentParser.ts`), identifier naming (`naming.ts`), markdown block splitter (`markdownBlocks.ts`), git commit lookup (`gitCommit.ts`), code context extraction (`codeContext.ts`), config/logger/translator service.
  - `src/features/`: VS Code UI features (hover, live streaming selection panel, in-place streaming replace, comment batch translate, smart naming, terminal translate view, immersive Markdown & extension README preview, status bar).
  - `test/`: Unit tests executed via `npm test` (`esbuild` + `node --test`).

## Build, Test, and Package

Always verify changes before committing:

```bash
npm run typecheck
npm test
npm run build
```

To package a `.vsix`:

```bash
npm run package
```

## Git Commit & AI Attribution Policy

**This repository welcomes and encourages AI attribution in commit messages and pull requests.**

When an AI coding agent creates a git commit in this repository:

1. **Include AI attribution trailers** at the end of the commit message using the matching GitHub-recognized `Co-Authored-By` identity for the agent you are running as:
   - **Antigravity / Gemini**:
     ```text
     Co-Authored-By: gemini-code-assist[bot] <176961590+gemini-code-assist[bot]@users.noreply.github.com>
     ```
   - **Claude Code**:
     ```text
     Co-Authored-By: Claude <noreply@anthropic.com>
     ```
   - **Cursor**:
     ```text
     Co-Authored-By: cursoragent <199161495+cursoragent@users.noreply.github.com>
     ```
2. **Do not strip AI trailers** in this repository. Local git config sets `core.hooksPath = .git/hooks` and `gerrit.createChangeId = false` so global work hooks do not block AI attribution or inject Gerrit `Change-Id` trailers.
3. **Keep commits clean and public-safe**: never commit API keys, LAN tokens, private IPs, or internal company ticket/employee names into code, tests, or docs.
4. Use conventional commit prefixes (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `ci:`).

## Releases

Pushing a version tag matching `v*` (e.g. `git tag -a v0.1.2 -m "v0.1.2" && git push origin v0.1.2`) triggers `.github/workflows/release.yml` to run checks, build the `.vsix` + SHA-256 checksum, publish a GitHub Release, and automatically publish to **Visual Studio Marketplace** (when `VSCE_PAT` secret is set) and **Open VSX Registry** (when `OVSX_PAT` secret is set, covering Cursor / Antigravity IDE / Windsurf / VSCodium). See `docs/publishing.md` for one-time token setup.
