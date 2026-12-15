# AI Translate

[简体中文](./README.md) | English

A **100% open-source, AI-native, BYOK (Bring Your Own Key)** translation extension for VS Code, Cursor, and Antigravity IDE — **no login, no subscription, no telemetry**, and works seamlessly on air-gapped Remote-SSH dev machines.

## Screenshots

### Context-Aware Function & Symbol Overview
Hover over functions or symbols (even without doc comments) to get a concise translated overview informed by surrounding code context:

![Hover Function Overview](./assets/screenshots/hover-function-overview.png)

### Incremental GitLens Commit Message Translation
Hover over trailing inline Git blame annotations to see translated commit messages appended right below GitLens, with a one-click **Stream View** link:

![Hover Git Commit](./assets/screenshots/hover-git-commit.jpg)

### Long Identifier Unpacking & Technical Explanation (C++ / clangd + Definition Context)
When an LSP hover only exposes type metadata (e.g. `clangd`), AI Translate unpacks compound/abbreviated names and pulls surrounding & definition context to explain its technical role:

![Hover Symbol Unpack](./assets/screenshots/hover-symbol-unpack.jpg)

## Features

- **Built-in AI Providers (BYOK)**: OpenAI, Anthropic, Google Gemini, DeepSeek.
- **Custom HTTP / OpenAI-Compatible Engines**: Connect local **Magpie**, **Zhipu GLM**, **Qwen**, **Ollama**, **OpenRouter**, or any custom endpoint via `aiTranslate.customEngines`.
- **Hover Translation**: Comments (with one-click **Replace Comment** link), Diagnostics, LSP Hover Docs, String literals, and Variables/Selection with file-extension allowlist.
- **Batch Comment Translation**: Translate all comments in file (`Cmd/Ctrl+Alt+Shift+C`) or selected comments (`Alt+Shift+C`) with multi-line comment merging and atomic undo.
- **Selection Replace Translation**: Multi-cursor replacement (`Alt+Shift+T`).
- **Smart Identifier Naming**: Translate concepts to `camelCase`, `PascalCase`, `snake_case`, `UPPER_SNAKE_CASE`, or `kebab-case` with semantic kind detection and per-language conventions (`Cmd/Ctrl+Alt+Shift+T`).
- **Terminal Translation + Log View**: Translate selected terminal output (`Cmd/Ctrl+Alt+\``) into a dedicated Activity Bar webview.
- **Immersive Markdown & Extension README Translation**: Side-by-side bilingual / translation-only preview preserving fenced code blocks.
- **Performance**: TTL/LRU caching, concurrency & rate-gap scheduling, in-flight deduplication, smart batching with safe fallback, and zero-dependency language auto-detection.

See [docs/custom-engine.md](./docs/custom-engine.md) for Magpie, GLM, Qwen, and Ollama examples.

## Build & Package

```bash
npm install
npm run typecheck
npm test
npm run build
npm run package
```

## License

[WTFPL](./LICENSE)
