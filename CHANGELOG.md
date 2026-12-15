# Changelog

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
