# AI Translate

简体中文 | [English](./README_en.md)

一款**纯 AI 驱动、完全开源、零登录、零订阅**的 VS Code / Cursor / Antigravity IDE 翻译插件。所有翻译均通过你自己的 API Key 或本地/自定义 AI 网关（如 **Magpie**、**GLM**、**Qwen**、**Ollama**）直接发起请求，天然支持离线与内网 Remote-SSH 开发节点。

## 📸 效果展示

### 1. 函数 / 符号上下文概览（无注释代码也能读懂）
悬停在 Go / C++ / TypeScript 等函数或符号上时，自动结合周围代码上下文生成精准中文概览，增量显示在原 LSP 签名旁：

![Hover Function Overview](./assets/screenshots/hover-function-overview.png)

### 2. GitLens 行尾 Commit 增量翻译
悬停在行尾 GitLens Blame 注解上时，自动在原 Commit 信息下方追加中文译文，并支持点击 **Stream View** 流式查看：

![Hover Git Commit](./assets/screenshots/hover-git-commit.jpg)

### 3. 长标识符名称拆解与技术角色解读（C++ / clangd + 定义上下文）
遇到 `clangd` 仅返回类型元信息的长命名符号时，自动拆解驼峰/缩写含义并结合定义与上下文说明其技术作用：

![Hover Symbol Unpack](./assets/screenshots/hover-symbol-unpack.jpg)

## ✨ 核心特性

- **零登录 / 零订阅 / 零遥测**：不依赖任何第三方账号系统，不向外部鉴权服务器上报数据。
- **内置主流 AI 供应商（BYOK）**：
  - **OpenAI**（`gpt-4.1-mini` 等，支持自定义 `baseUrl`）
  - **Anthropic**（`claude-haiku-4-5` / `claude-sonnet-4-5` 等，原生 `/v1/messages`）
  - **Google Gemini**（`gemini-2.5-flash-lite` / `gemini-2.5-flash` 等，原生 `generateContent`）
  - **DeepSeek**（`deepseek-chat` 等，支持默认关闭 thinking 以降低延迟）
  - **Custom 自定义引擎**：自由接入 **Magpie**、**智谱 GLM**、**通义千问 Qwen**、**Ollama**、**OpenRouter** 等任意 OpenAI 兼容或自定义 HTTP 接口。
- **全面 IDE 翻译能力**：
  - **Hover 悬停翻译**：支持选中文本悬停翻译（默认开启，带一键替换与流式视图入口）、代码注释（带一键**替换注释**按钮）、诊断报错（Diagnostics）、LSP 文档提示及**无注释函数/符号签名概览**、**GitLens 行尾 Blame 对应的 Git Commit 增量翻译**、字符串字面量、变量，支持按文件扩展名白名单控制。
  - **渐进式流式响应（SSE / NDJSON）**：全供应商支持流式首字输出（OpenAI / Anthropic / Gemini / DeepSeek / Custom 如 Magpie 与 Ollama），在**流式翻译浮窗（`Alt+T`）**、**选中替换翻译（`Alt+Shift+T`）**、**终端翻译卡片**与**Markdown/插件详情沉浸式预览**中均实时逐字渲染。
  - **一键批量注释翻译**：支持一键翻译当前文件全部注释（`Cmd/Ctrl+Alt+Shift+C`）或仅翻译选中区域注释（`Alt+Shift+C`），支持连续单行注释合并，保持原有缩进与注释风格。
  - **选中文本替换翻译**：支持多光标选区并行替换翻译（`Alt+Shift+T`），支持 `Cmd/Ctrl+Z` 一键撤销。
  - **选中文本智能生成标识符命名**：按当前语言及上下文语义（变量/常量/函数/类/接口/类型/CSS 类）自动生成并排序 `camelCase` / `PascalCase` / `snake_case` / `UPPER_SNAKE_CASE` / `kebab-case`，实时预览切换；选中英文时直接本地转换风格，不消耗 token。
  - **终端选中文本翻译 & 独立日志视图**：一键翻译集成终端选中文本（`Cmd/Ctrl+Alt+\`` 或底部状态栏按钮），在左侧 Activity Bar 卡片面板查看历史记录、一键复制、升序/降序排序与清空。
  - **Markdown 沉浸式预览翻译**：编辑 Markdown 时点击右上角地球图标，并排打开双语/纯译文沉浸式预览（自动跳过代码块），支持随时切换引擎与目标语言。
  - **插件详情沉浸式翻译**：在扩展列表右键任意已安装插件选择 `AI Translate: 沉浸式翻译插件详情`，即可阅读双语版 README。
- **性能与成本优化**：
  - TTL + LRU 内存缓存（默认 10 分钟），重复 Hover 零延迟、零消耗
  - 并发限流 + 请求间隔控制 + 相同请求并发去重（in-flight dedup）
  - 批量合并翻译（自动切块并在分隔符异常时安全回退）
  - 内置轻量级语言自动检测，源语言与目标语言一致时自动跳过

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

其他内置引擎对应配置项：
- **OpenAI**：`aiTranslate.openai.apiKey` / `baseUrl` / `model`
- **Anthropic**：`aiTranslate.anthropic.apiKey` / `baseUrl` / `model` / `maxTokens`
- **Gemini**：`aiTranslate.gemini.apiKey` / `baseUrl` / `model`
- **DeepSeek**：`aiTranslate.deepseek.apiKey` / `baseUrl` / `model` / `disableThinking`

### 方式二：Custom 自定义引擎（以本地 Magpie 为例）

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

更多自定义引擎配置示例（**Remote-SSH + Magpie LAN**、**智谱 GLM**、**通义千问 Qwen**、**Ollama**）请见 [docs/custom-engine.md](./docs/custom-engine.md)。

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

## 🛠️ 本地开发与打包

```bash
npm install
npm run typecheck
npm test
npm run build
npm run package   # 生成 ai-translate-*.vsix
```

安装本地 `.vsix`：

```bash
code --install-extension ai-translate-0.1.0.vsix
```

## 📄 License

[WTFPL](./LICENSE)
