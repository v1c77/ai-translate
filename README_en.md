# AI Translate

[简体中文](./README.md) | English

> **"Translate" here is not just English-to-Chinese — it means translating unfamiliar code, dense identifiers, and commits with full structural context so you can warm up fast and stay in control of the codebase.**

## Why This Exists

This project was born from the real friction of taking over and reading **AI-authored commits and codebases**:

1. **Smaller vocabulary than AI** — AI casually coins dense, domain-packed compound identifiers and terse English commit messages that literal dictionary lookup fails to clarify.
2. **Narrower breadth of trivia than AI** — AI drops in unfamiliar concurrency primitives, memory orderings, macro patterns, and library idioms without stopping to build your context.
3. **Your coworker is now an AI** — You can't tap the original author on the shoulder and ask *"what were you thinking here?"* **Vibe coding trades legibility for speed**, and quietly becomes the root of confusion when it's time to truly understand, debug, and reorganize the code.

Rebuilding a mental model of code shouldn't rely on out-of-context word translation or caring what the "source language" is. You only choose the language you want to think in — **even `English → English` makes complete sense**, turning dense abbreviations, compound names, symbol definitions, surrounding code, and terse commits into clear human explanations on hover so warming up feels effortless and the codebase stays **understandable and controllable**.

---

## Screenshots

### 1. Context-Aware Function & Symbol Overview
Hover over functions or symbols (even without doc comments) to get a concise translated overview informed by surrounding code context:

![Hover Function Overview](./assets/screenshots/hover-function-overview.png)

### 2. Incremental GitLens Commit Message Translation
Hover over trailing inline Git blame annotations to understand commit intent right below GitLens, with a one-click **Stream View** link:

![Hover Git Commit](./assets/screenshots/hover-git-commit.jpg)

### 3. Long Identifier Unpacking & Technical Explanation (C++ / clangd + Definition Context)
When an LSP hover only exposes type metadata (e.g. `clangd`), AI Translate unpacks compound/abbreviated names and pulls surrounding & definition context to explain its technical role:

![Hover Symbol Unpack](./assets/screenshots/hover-symbol-unpack.jpg)

---

## Features

- **Context-Aware Code Comprehension**: Automatically attaches language ID, filename, surrounding lines, and LSP definition snippets so hover translations reflect real code semantics — unpacking long identifiers, explaining function/symbol roles, and translating Git commit intent right beside native LSP / GitLens popups.
- **Progressive Streaming (SSE / NDJSON)**: Token-by-token streaming in the live selection panel (`Alt+T`), in-place editor replacement (`Alt+Shift+T`), terminal translate cards, and immersive Markdown / Extension README preview.
- **Reading & Refactoring Toolkit**:
  - Hover translation (active selection, comments with one-click replace, diagnostics, LSP docs & symbol overviews, GitLens commits, strings, variables)
  - Batch comment translation (`Cmd/Ctrl+Alt+Shift+C` whole file, `Alt+Shift+C` selection) with multi-line merging and atomic undo
  - Smart identifier naming (`Cmd/Ctrl+Alt+Shift+T`) with semantic kind detection and per-language conventions
  - Terminal selection translation (`Cmd/Ctrl+Alt+\``) + Activity Bar log view
  - Immersive bilingual Markdown & Extension README preview
- **Flexible Model Setup & Caching**: Works with OpenAI, Anthropic, Gemini, DeepSeek, or any custom HTTP / OpenAI-compatible gateway (Magpie, GLM, Qwen, Ollama, etc.) locally or over Remote-SSH, backed by context-fingerprinted TTL/LRU caching and concurrency control.

See [docs/custom-engine.md](./docs/custom-engine.md) for Magpie, Remote-SSH LAN, GLM, Qwen, and Ollama examples.

## Build & Package

```bash
npm install
npm run typecheck
npm test
npm run build
npm run package
```

Or download a prebuilt `.vsix` from [GitHub Releases](https://github.com/v1c77/ai-translate/releases).

## License

[WTFPL](./LICENSE)
