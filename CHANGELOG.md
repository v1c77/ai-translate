# Changelog

## 0.1.2 - 2026-12-16

- Replaced Stream View (`Alt+T`) webview with a native VS Code virtual editor (`ai-translate://`) inheriting full native syntax highlighting, theme, font, folding, and Vim bindings with zero LSP squigglies.
- Removed the redundant Original block and Replace in Editor button in Stream View; displays a single inline-annotated code buffer (`codeAnnotate` prompt) with automatic streaming code-fence stripping.
- Prefixed Stream View tab titles with `[AI] ` (e.g. `[AI] file.cc`) for instant visual distinction alongside the source file.

## 0.1.1 - 2026-12-15

- Unpack long compound/abbreviated identifiers and explain their technical role on metadata-only LSP hovers (e.g. `clangd`, `gopls`), automatically attaching symbol definition context via LSP.
- Source-language-agnostic prompts and language detection defaults so same-language code/jargon explanation (e.g. `English → English`) works out of the box.
- Added IPA phonetic transcription for words & identifiers plus cross-platform / Remote-SSH pronunciation (`Alt+P`, Hover speaker icon, and Live Stream panel).
- Replaced Selection Hover's `Replace` button with one-click `Copy` across Hover popups.
- Switched license to WTFPL v2 and updated README with project philosophy and real screenshots.

## 0.1.0 - 2026-12-15

- Initial open-source release of **AI Translate** (zero login, zero subscription, BYOK).
- Built-in AI providers: OpenAI, Anthropic, Google Gemini, DeepSeek.
- Flexible Custom HTTP / OpenAI-compatible engine support (Magpie, GLM, Qwen, Ollama, etc.) with `{{systemPrompt}}` and `{{prompt}}` placeholders.
- Progressive SSE / NDJSON streaming across all providers and live UI surfaces.
- Core features:
  - Hover translation (active selection, comments with one-click replace, diagnostics, LSP docs & code-context-aware function/symbol overviews, GitLens inline commit messages, strings, variables)
  - Live streaming selection panel (`Alt+T`) and live streaming in-place replacement (`Alt+Shift+T`)
  - Batch comment translation (whole file & selected range, multi-line merge)
  - Smart identifier naming from selected text with per-language conventions
  - Terminal selected text translation & Activity Bar streaming log panel
  - Markdown & Extension README immersive bilingual preview with live block streaming
  - TTL/LRU caching, concurrency/rate-limit scheduler, batching with safe fallback, and language auto-detection
