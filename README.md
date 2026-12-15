# AI Translate

简体中文 | [English](./README_en.md)

> **这里的 “Translate” 不只是英译中，而是把陌生代码与上下文翻译成你能立刻建立心智模型的语言——帮你快速 Warm Up，重新掌控代码。**

## 🧭 为什么做这个项目

这个项目的起点，来自接手和阅读大量 **由 AI 主导提交的代码与 Commit** 时遇到的真实困境：

1. **词汇量不如 AI**：AI 随手写出的长复合命名（如 `BM_DoubleBufferQueueBatchWriteRead`）与地道密集的英文 Commit，光靠词典逐词翻译根本抓不住重点。
2. **知识面不如 AI**：AI 会毫不犹豫地引入跨领域术语、并发原语、内存序、宏展开和框架惯用法，却不会停下来给你铺垫背景。
3. **同事变成了 AI**：你没法拍拍代码作者的肩膀问一句“当时为什么这么写”。**Vibe coding 带来速度的同时，也成了理解断层与失控感的源头。**

当我们重新坐下来阅读代码、理解设计、组织架构时，我们需要的不是一个冷冰冰的“划词查词典”工具，而是一个**懂代码上下文的阅读伴侣**：把符号定义、周边代码与 Git Commit 一起喂给模型，悬停即见**名称拆解 + 技术角色 + 变更意图**——让快速 Warm Up 成为常态，让代码世界尽可能重新变得**可读、可控**。

同时，它坚持极简与克制：**纯 AI 驱动（BYOK）、完全开源、零登录、零订阅、零遥测**，直接对接你的 OpenAI / Anthropic / Gemini / DeepSeek Key 或本地网关（如 **Magpie**、**GLM**、**Qwen**、**Ollama**），天然适用于离线与内网 Remote-SSH 开发节点。

---

## 📸 效果展示

### 1. 无注释函数 / 符号上下文概览
悬停在 Go / C++ / TypeScript 等函数或符号上时，自动结合周边代码上下文生成精准概览，增量显示在原 LSP 签名旁：

![Hover Function Overview](./assets/screenshots/hover-function-overview.png)

### 2. GitLens 行尾 Commit 增量翻译
接手陌生模块看 blame 时，悬停在行尾 GitLens 注解上即可在原 Commit 下方直接读懂变更意图，并支持点击 **Stream View** 流式查看：

![Hover Git Commit](./assets/screenshots/hover-git-commit.jpg)

### 3. 长标识符名称拆解与技术角色解读（含定义上下文）
遇到 `clangd` 仅返回类型元信息的长命名符号时，自动拉取定义与周边代码上下文，同时给出**名称拆解**与**技术作用**：

![Hover Symbol Unpack](./assets/screenshots/hover-symbol-unpack.jpg)

---

## ✨ 核心特性

- **上下文感知理解（不止英译中）**：
  - 自动提取当前语言、文件名、周边代码与 LSP 符号定义处片段，避免把 `run` 翻成「跑」这类脱离语境的字面翻译。
  - **Hover 增量增强**：保留原 LSP / GitLens 悬浮窗，增量叠加选中文本翻译、代码注释翻译（带一键替换）、诊断报错翻译、无注释函数/符号概览、长标识符拆解与 Git Commit 意图解读。
- **全供应商 BYOK + 零登录 / 零订阅 / 零遥测**：
  - 内置 **OpenAI**、**Anthropic**、**Google Gemini**、**DeepSeek**；
  - 内置高自由度 **Custom 自定义引擎**，支持 `{{systemPrompt}}` / `{{prompt}}` / `{{text}}` / `{{from}}` / `{{to}}` 模板，轻松接入 **Magpie**、**智谱 GLM**、**通义千问 Qwen**、**Ollama**、**OpenRouter** 等任意 HTTP / OpenAI 兼容接口。
- **渐进式流式响应（SSE / NDJSON）**：
  - 全供应商支持流式首字输出，在**选中文本流式视图（`Alt+T`）**、**原地流式替换（`Alt+Shift+T`）**、**终端翻译卡片**与 **Markdown / 插件详情沉浸式预览** 中均逐字实时渲染。
- **完整日常开发翻译工具箱**：
  - **一键批量注释翻译**：全文件注释翻译（`Cmd/Ctrl+Alt+Shift+C`）或选区注释翻译（`Alt+Shift+C`），支持连续单行注释合并，保留缩进与注释符，支持单步撤销。
  - **选中文本智能生成标识符命名**（`Cmd/Ctrl+Alt+Shift+T`）：结合上下文语义（变量/常量/函数/类/接口/类型/CSS 类）与当前语言规范生成并实时预览切换 `camelCase` / `PascalCase` / `snake_case` / `UPPER_SNAKE_CASE` / `kebab-case`。
  - **终端选中文本翻译 & 独立日志视图**（`Cmd/Ctrl+Alt+\``）：在左侧 Activity Bar 卡片面板中流式查看、复制、排序和清空终端报错译文。
  - **Markdown & 插件详情沉浸式双语预览**：自动跳过代码块，支持双语 / 纯译文切换与随时切引擎。
- **性能与成本控制**：
  - TTL + LRU 内存缓存（带上下文指纹）、并发限流与同请求去重、批量合并与安全回退、零依赖语言自动检测。

---

## 🚀 快速配置

### 方式一：内置 AI 供应商（填写 API Key）

打开 `settings.json`，选择内置引擎并填入对应 API Key：

```json
{
  "aiTranslate.defaultEngine": "deepseek",
  "aiTranslate.parentLanguage": "Chinese",
  "aiTranslate.targetLanguage": "English",
  "aiTranslate.deepseek.apiKey": "sk-xxxxxxxx",
  "aiTranslate.deepseek.model": "deepseek-chat"
}
```

其他内置引擎配置项：
- **OpenAI**：`aiTranslate.openai.apiKey` / `baseUrl` / `model`
- **Anthropic**：`aiTranslate.anthropic.apiKey` / `baseUrl` / `model` / `maxTokens`
- **Gemini**：`aiTranslate.gemini.apiKey` / `baseUrl` / `model`
- **DeepSeek**：`aiTranslate.deepseek.apiKey` / `baseUrl` / `model` / `disableThinking`

### 方式二：Custom 自定义引擎（以本地 Magpie 为例）

使用 `{{systemPrompt}}` 和 `{{prompt}}` 可直接复用内置的上下文感知、符号拆解与 Commit 解读 prompt：

```json
{
  "aiTranslate.defaultEngine": "magpie",
  "aiTranslate.parentLanguage": "Chinese",
  "aiTranslate.targetLanguage": "English",
  "aiTranslate.customEngines": [
    {
      "name": "magpie",
      "enabled": true,
      "apiUrl": "http://127.0.0.1:3425/v1/chat/completions",
      "method": "POST",
      "headers": {
        "Content-Type": "application/json"
      },
      "body": {
        "model": "group/fast-cheap",
        "thinking": {
          "type": "disabled"
        },
        "messages": [
          {
            "role": "system",
            "content": "{{systemPrompt}}"
          },
          {
            "role": "user",
            "content": "{{prompt}}"
          }
        ],
        "stream": true
      },
      "responsePath": "choices.0.message.content",
      "stream": true,
      "streamResponsePath": "choices.0.delta.content",
      "timeout": 30000
    }
  ]
}
```

更多配置示例（**Remote-SSH + Magpie LAN**、**智谱 GLM**、**通义千问 Qwen**、**Ollama**）见 [docs/custom-engine.md](./docs/custom-engine.md)。

---

## ⌨️ 默认快捷键

| 功能 | Windows / Linux | macOS |
| --- | --- | --- |
| 流式弹窗翻译选中文本 | `Alt + T` | `Alt + T` |
| 替换翻译选中文本（流式） | `Alt + Shift + T` | `Alt + Shift + T` |
| 选中文本转标识符命名 | `Ctrl + Alt + Shift + T` | `Cmd + Alt + Shift + T` |
| 一键翻译当前文件所有注释 | `Ctrl + Alt + Shift + C` | `Cmd + Alt + Shift + C` |
| 翻译选中区域所有注释 | `Alt + Shift + C` | `Alt + Shift + C` |
| 切换默认 AI 引擎 | `Alt + Shift + E` | `Alt + Shift + E` |
| 切换目标语言 | `Ctrl + Alt + Shift + L` | `Cmd + Alt + Shift + L` |
| 启用 / 禁用 Hover 翻译 | `Ctrl + Alt + E` | `Cmd + Alt + E` |
| 启用 / 禁用语言自动检测 | `Ctrl + Alt + T` | `Cmd + Alt + T` |
| 翻译终端选中文本 | `Ctrl + Alt + `` ` | `Cmd + Alt + `` ` |
| 打开终端翻译日志面板 | `Alt + Shift + O` | `Alt + Shift + O` |
| 清空终端翻译日志 | `Alt + C` | `Alt + C` |
| 打开输出日志面板 | `Ctrl + Alt + Shift + O` | `Cmd + Alt + Shift + O` |
| 清除输出日志面板 | `Ctrl + Alt + C` | `Ctrl + Alt + C` |

---

## 🛠️ 本地开发与打包

```bash
npm install
npm run typecheck
npm test
npm run build
npm run package   # 生成 ai-translate-*.vsix
```

也可直接从 [GitHub Releases](https://github.com/v1c77/ai-translate/releases) 下载 `.vsix` 安装：

```bash
code --install-extension ai-translate-0.1.0.vsix
```

## 📄 License

[WTFPL](./LICENSE)
