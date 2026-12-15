# AI Translate

[简体中文](./README.md) | English

> **"Translate" here is not just English-to-Chinese — it means translating unfamiliar code, dense identifiers, and commits with full structural context so you can warm up fast and stay in control of the codebase.**

## Why This Exists

This project was born from the real friction of taking over and reading **AI-authored commits and codebases**:

1. **Smaller vocabulary than AI** — AI casually coins dense, domain-packed compound identifiers (like `BM_DoubleBufferQueueBatchWriteRead`) and terse English commit messages that literal dictionary lookup fails to clarify.
2. **Narrower breadth of trivia than AI** — AI drops in unfamiliar concurrency primitives, memory orderings, macro patterns, and library idioms without stopping to build your context.
3. **Your coworker is now an AI** — You can't tap the original author on the shoulder and ask *"what were you thinking here?"* **Vibe coding trades legibility for speed**, and quietly becomes the root of confusion when it's time to truly understand, debug, and reorganize the code.

Rebuilding a mental model of code shouldn't rely on out-of-context word translation. **AI Translate** pairs your editor's surrounding code, LSP symbol definitions, and Git blame commits with your own AI models — giving you **name unpacking, technical role, and commit intent on hover**, so warming up in an unfamiliar codebase feels effortless and the software stays **understandable and controllable**.

Built to stay clean and self-reliant: **100% open-source, BYOK (Bring Your Own Key), zero login, zero subscription, zero telemetry**, working seamlessly both locally and on air-gapped Remote-SSH dev machines.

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

- **Context-Aware Code Comprehension**: Automatically attaches language ID, filename, surrounding lines, and LSP definition snippets so translations reflect real code semantics rather than literal word meanings.
- **Built-in AI Providers (BYOK)**: OpenAI, Anthropic, Google Gemini, DeepSeek.
- **Custom HTTP / OpenAI-Compatible Engines**: Connect local **Magpie**, **Zhipu GLM**, **Qwen**, **Ollama**, **OpenRouter**, or any custom endpoint via `aiTranslate.customEngines` with `{{systemPrompt}}` and `{{prompt}}` templates.
- **Progressive Streaming (SSE / NDJSON)**: Token-by-token streaming across all providers in the live selection panel (`Alt+T`), in-place editor replacement (`Alt+Shift+T`), terminal translate cards, and immersive Markdown/README preview.
- **Full Developer Translation Workflow**:
  - Hover translation (active selection, comments with one-click replace, diagnostics, LSP docs & symbol overviews, GitLens commits, strings, variables)
  - Batch comment translation (`Cmd/Ctrl+Alt+Shift+C` whole file, `Alt+Shift+C` selection) with multi-line merging and atomic undo
  - Smart identifier naming (`Cmd/Ctrl+Alt+Shift+T`) with semantic kind detection and per-language conventions
  - Terminal selection translation (`Cmd/Ctrl+Alt+\``) + Activity Bar log view
  - Immersive bilingual Markdown & Extension README preview
- **Performance**: Context-fingerprinted TTL/LRU cache, concurrency & rate-gap scheduling, in-flight deduplication, smart batching with safe fallback, and zero-dependency language auto-detection.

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
