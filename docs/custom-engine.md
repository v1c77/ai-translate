# 自定义 AI 翻译引擎配置指南 (`aiTranslate.customEngines`)

`aiTranslate.customEngines` 允许你接入任意 OpenAI 兼容接口或自定义 HTTP 翻译服务，并在 `aiTranslate.defaultEngine` 中填写对应的 `name` 即可启用。

## 字段说明

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `name` | 是 | 唯一引擎名称（用于 `aiTranslate.defaultEngine` 与状态栏切换） |
| `apiUrl` | 是 | HTTP 接口地址 |
| `enabled` | 否 | 是否启用，默认 `true` |
| `method` | 否 | `POST`（默认）或 `GET` |
| `headers` | 否 | 请求头对象，支持 `{{from}}`、`{{to}}`、`{{text}}` 占位符 |
| `query` | 否 | URL 查询参数，支持占位符 |
| `body` | 否 | 请求体（JSON 对象或字符串），支持 `{{from}}`、`{{to}}`、`{{text}}`、`{{systemPrompt}}`、`{{prompt}}` 递归替换 |
| `responsePath` | 否 | JSON 响应提取路径，支持 `choices.0.message.content` 或 `choices[0].message.content`，默认 `choices.0.message.content` |
| `stream` | 否 | 是否启用 SSE/NDJSON 流式响应（不填则继承 `aiTranslate.stream`） |
| `streamResponsePath` | 否 | 流式分片 JSON 提取路径，默认 `choices.0.delta.content`（Ollama 自动兼容 `response`） |
| `batchStrategy` | 否 | 批量模式：`none`（默认）、`join`、`array` |
| `joinDelimiter` | 否 | `batchStrategy: "join"` 时使用的拼接分隔符 |
| `fromLanguages` | 否 | 可选，源语言名到接口 code 的映射 |
| `toLanguages` | 否 | 可选，目标语言名到接口 code 的映射 |
| `timeout` | 否 | 请求超时时间（毫秒），默认 `30000` |

---

## 示例 1：本地 Magpie Gateway

```json
{
  "aiTranslate.defaultEngine": "magpie",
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

### Remote-SSH 开发节点访问本机 Magpie

当扩展安装在 Remote-SSH 远端节点时，可以在远端的 **Machine Settings**（例如 `/root/.cursor-server/data/Machine/settings.json` 或 `/root/.antigravity-ide-server/data/Machine/settings.json`）中配置本机局域网 IP + Magpie LAN Key：

```json
{
  "aiTranslate.defaultEngine": "magpie",
  "aiTranslate.customEngines": [
    {
      "name": "magpie",
      "enabled": true,
      "apiUrl": "http://<MAC_LAN_IP>:3425/v1/chat/completions",
      "method": "POST",
      "headers": {
        "Content-Type": "application/json",
        "Authorization": "Bearer <YOUR_MAGPIE_LAN_KEY>"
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

---

## 示例 2：智谱 GLM

```json
{
  "name": "glm",
  "enabled": true,
  "apiUrl": "https://open.bigmodel.cn/api/paas/v4/chat/completions",
  "method": "POST",
  "headers": {
    "Content-Type": "application/json",
    "Authorization": "Bearer YOUR_ZHIPU_API_KEY"
  },
  "body": {
    "model": "glm-4-flash",
    "messages": [
      {
        "role": "system",
        "content": "You are a helpful and precise assistant for translation. Only return the translated result without any extra explanation or commentary."
      },
      {
        "role": "user",
        "content": "Translate the following text from {{from}} to {{to}}:\n{{text}}"
      }
    ],
    "thinking": {
      "type": "disabled"
    },
    "stream": false
  },
  "responsePath": "choices.0.message.content",
  "timeout": 30000
}
```

---

## 示例 3：阿里云百炼 Qwen

```json
{
  "name": "qwen-plus",
  "enabled": true,
  "apiUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
  "method": "POST",
  "headers": {
    "Content-Type": "application/json",
    "Authorization": "Bearer YOUR_DASHSCOPE_API_KEY"
  },
  "body": {
    "model": "qwen-plus",
    "messages": [
      {
        "role": "system",
        "content": "You are a helpful and precise assistant for translation. Only return the translated result without any extra explanation or commentary."
      },
      {
        "role": "user",
        "content": "Translate the following text from {{from}} to {{to}}:\n{{text}}"
      }
    ],
    "stream": false
  },
  "responsePath": "choices.0.message.content",
  "timeout": 30000
}
```

---

## 示例 4：本地 Ollama

```json
{
  "name": "ollama",
  "enabled": true,
  "apiUrl": "http://127.0.0.1:11434/api/generate",
  "method": "POST",
  "headers": {
    "Content-Type": "application/json"
  },
  "body": {
    "model": "translategemma:4b",
    "prompt": "Translate the following text from {{from}} to {{to}}:\n{{text}}",
    "stream": false
  },
  "responsePath": "response",
  "timeout": 30000
}
```
