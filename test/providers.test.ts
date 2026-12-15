import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { AnthropicProvider } from '../src/providers/anthropic.ts';
import { CustomHttpProvider } from '../src/providers/custom.ts';
import { DeepSeekProvider } from '../src/providers/deepseek.ts';
import { createProvider, listAvailableEngines } from '../src/providers/factory.ts';
import { GeminiProvider } from '../src/providers/gemini.ts';
import { interpolateTemplate, resolveJsonPath } from '../src/providers/http.ts';
import { OpenAIProvider } from '../src/providers/openai.ts';
import type { ProviderSettingsSnapshot } from '../src/providers/types.ts';

let server: http.Server;
let baseUrl = '';

before(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const parsed = rawBody ? JSON.parse(rawBody) : {};
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');

      if (url.pathname === '/openai/v1/chat/completions') {
        assert.equal(req.headers.authorization, 'Bearer test-openai-key');
        if (parsed.stream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { role: 'assistant' } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '你' } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '好！' } }] })}\n\n`);
          res.end('data: [DONE]\n\n');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: `openai:${parsed.model}:你好` } }],
          }),
        );
        return;
      }

      if (url.pathname === '/anthropic/v1/messages') {
        assert.equal(req.headers['x-api-key'], 'test-anthropic-key');
        assert.equal(req.headers['anthropic-version'], '2023-06-01');
        if (parsed.stream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: '安' } })}\n\n`);
          res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: '好' } })}\n\n`);
          res.end('event: message_stop\ndata: {"type":"message_stop"}\n\n');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            content: [{ type: 'text', text: `anthropic:${parsed.model}:你好` }],
          }),
        );
        return;
      }

      if (url.pathname.startsWith('/gemini/v1beta/models/')) {
        assert.equal(url.searchParams.get('key'), 'test-gemini-key');
        if (url.pathname.includes(':streamGenerateContent')) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.write(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: '双' }] } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: '子' }] } }] })}\n\n`);
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'gemini:你好' }] } }],
          }),
        );
        return;
      }

      if (url.pathname === '/deepseek/chat/completions') {
        assert.equal(req.headers.authorization, 'Bearer test-ds-key');
        assert.deepEqual(parsed.thinking, { type: 'disabled' });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: 'deepseek:你好' } }],
          }),
        );
        return;
      }

      if (url.pathname === '/magpie/v1/chat/completions') {
        if (parsed.stream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          // Should ignore reasoning_content and emit only delta.content
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: 'thinking...' } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '喜鹊' } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '流式' } }] })}\n\n`);
          res.end('data: [DONE]\n\n');
          return;
        }
        const userMsg = parsed.messages?.[1]?.content ?? '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: `magpie:${parsed.model}:${userMsg.includes('Hello') ? '你好' : userMsg}`,
                },
              },
            ],
          }),
        );
        return;
      }

      if (url.pathname === '/ollama/api/generate') {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.write(`${JSON.stringify({ response: '本地' })}\n`);
        res.write(`${JSON.stringify({ response: '模型' })}\n`);
        res.end();
        return;
      }

      if (url.pathname === '/context-check') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: `sys:${String(parsed.messages?.[0]?.content).includes('code reading assistant')}|ctx:${String(parsed.messages?.[1]?.content).includes('bootstrap.go')}`,
                },
              },
            ],
          }),
        );
        return;
      }

      if (url.pathname === '/custom-batch') {
        const arr = parsed.texts as string[];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: { items: arr.map((s) => `tr:${s}`) } }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('HTTP helpers', () => {
  it('resolves dot and bracket JSON paths', () => {
    const obj = { choices: [{ message: { content: 'ok' } }], data: { 'a-b': [1, 'two'] } };
    assert.equal(resolveJsonPath(obj, 'choices.0.message.content'), 'ok');
    assert.equal(resolveJsonPath(obj, 'choices[0].message.content'), 'ok');
    assert.equal(resolveJsonPath(obj, 'data["a-b"][1]'), 'two');
  });

  it('recursively interpolates template placeholders', () => {
    const tpl = {
      model: 'group/fast-cheap',
      messages: [{ role: 'user', content: 'From {{from}} to {{to}}: {{text}}' }],
    };
    const out = interpolateTemplate(tpl, { from: 'auto', to: 'Chinese', text: 'Hello' }) as {
      messages: Array<{ content: string }>;
    };
    assert.equal(out.messages[0].content, 'From auto to Chinese: Hello');
  });
});

describe('AI Providers', () => {
  it('translates via OpenAIProvider', async () => {
    const p = new OpenAIProvider({
      apiKey: 'test-openai-key',
      baseUrl: `${baseUrl}/openai/v1`,
      model: 'gpt-4.1-mini',
      timeout: 5000,
    });
    const res = await p.translate({ text: 'Hello', from: 'auto', to: 'Chinese' });
    assert.equal(res, 'openai:gpt-4.1-mini:你好');
  });

  it('translates via AnthropicProvider', async () => {
    const p = new AnthropicProvider({
      apiKey: 'test-anthropic-key',
      baseUrl: `${baseUrl}/anthropic`,
      model: 'claude-haiku-4-5',
      maxTokens: 1024,
      timeout: 5000,
    });
    const res = await p.translate({ text: 'Hello', from: 'English', to: 'Chinese' });
    assert.equal(res, 'anthropic:claude-haiku-4-5:你好');
  });

  it('translates via GeminiProvider', async () => {
    const p = new GeminiProvider({
      apiKey: 'test-gemini-key',
      baseUrl: `${baseUrl}/gemini`,
      model: 'gemini-2.5-flash-lite',
      timeout: 5000,
    });
    const res = await p.translate({ text: 'Hello', from: 'auto', to: 'Chinese' });
    assert.equal(res, 'gemini:你好');
  });

  it('translates via DeepSeekProvider with disableThinking', async () => {
    const p = new DeepSeekProvider({
      apiKey: 'test-ds-key',
      baseUrl: `${baseUrl}/deepseek`,
      model: 'deepseek-chat',
      disableThinking: true,
      timeout: 5000,
    });
    const res = await p.translate({ text: 'Hello', from: 'auto', to: 'Chinese' });
    assert.equal(res, 'deepseek:你好');
  });

  it('translates via CustomHttpProvider (Magpie scenario)', async () => {
    const p = new CustomHttpProvider({
      name: 'magpie',
      enabled: true,
      apiUrl: `${baseUrl}/magpie/v1/chat/completions`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: {
        model: 'group/fast-cheap',
        messages: [
          { role: 'system', content: 'Translate only.' },
          { role: 'user', content: 'Translate {{text}} from {{from}} to {{to}}' },
        ],
      },
      responsePath: 'choices[0].message.content',
      timeout: 5000,
    });
    const res = await p.translate({ text: 'Hello', from: 'auto', to: 'Chinese' });
    assert.equal(res, 'magpie:group/fast-cheap:你好');
  });

  it('supports CustomHttpProvider array batchStrategy', async () => {
    const p = new CustomHttpProvider({
      name: 'batch-engine',
      enabled: true,
      apiUrl: `${baseUrl}/custom-batch`,
      method: 'POST',
      body: { texts: '{{text}}' },
      responsePath: 'data.items',
      batchStrategy: 'array',
      timeout: 5000,
    });
    const res = await p.translateBatch(['a', 'b'], 'auto', 'Chinese');
    assert.deepEqual(res, ['tr:a', 'tr:b']);
  });

  it('lists and resolves engines through factory', () => {
    const snap: ProviderSettingsSnapshot = {
      defaultEngine: 'magpie',
      stream: true,
      customPrompt: '',
      openai: { apiKey: '', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', timeout: 5000 },
      anthropic: { apiKey: 'k', baseUrl: 'https://api.anthropic.com', model: 'claude-haiku-4-5', maxTokens: 1024, timeout: 5000 },
      gemini: { apiKey: '', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash-lite', timeout: 5000 },
      deepseek: { apiKey: '', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', disableThinking: true, timeout: 5000 },
      customEngines: [
        { name: 'magpie', enabled: true, apiUrl: `${baseUrl}/magpie/v1/chat/completions` },
        { name: 'disabled-one', enabled: false, apiUrl: `${baseUrl}/nope` },
      ],
    };
    const engines = listAvailableEngines(snap);
    assert.ok(engines.some((e) => e.id === 'magpie' && e.configured));
    assert.ok(!engines.some((e) => e.id === 'disabled-one'));
    const p = createProvider('magpie', snap);
    assert.equal(p.kind, 'custom');
    assert.equal(p.id, 'magpie');
  });

  it('streams chunks progressively across OpenAI, Anthropic, Gemini, Magpie SSE, and Ollama NDJSON', async () => {
    const openaiChunks: string[] = [];
    const openai = new OpenAIProvider({
      apiKey: 'test-openai-key',
      baseUrl: `${baseUrl}/openai/v1`,
      model: 'gpt-4.1-mini',
      timeout: 5000,
    });
    const r1 = await openai.translate({
      text: 'Hi',
      from: 'auto',
      to: 'Chinese',
      onChunk: (d) => openaiChunks.push(d),
    });
    assert.equal(r1, '你好！');
    assert.deepEqual(openaiChunks, ['你', '好！']);

    const anthChunks: string[] = [];
    const anth = new AnthropicProvider({
      apiKey: 'test-anthropic-key',
      baseUrl: `${baseUrl}/anthropic`,
      model: 'claude-haiku-4-5',
      maxTokens: 1024,
      timeout: 5000,
    });
    const r2 = await anth.translate({
      text: 'Hi',
      from: 'auto',
      to: 'Chinese',
      onChunk: (d) => anthChunks.push(d),
    });
    assert.equal(r2, '安好');
    assert.deepEqual(anthChunks, ['安', '好']);

    const gemChunks: string[] = [];
    const gem = new GeminiProvider({
      apiKey: 'test-gemini-key',
      baseUrl: `${baseUrl}/gemini`,
      model: 'gemini-2.5-flash-lite',
      timeout: 5000,
    });
    const r3 = await gem.translate({
      text: 'Hi',
      from: 'auto',
      to: 'Chinese',
      onChunk: (d) => gemChunks.push(d),
    });
    assert.equal(r3, '双子');
    assert.deepEqual(gemChunks, ['双', '子']);

    const magpieChunks: string[] = [];
    const magpie = new CustomHttpProvider({
      name: 'magpie',
      enabled: true,
      apiUrl: `${baseUrl}/magpie/v1/chat/completions`,
      method: 'POST',
      stream: true,
      body: { model: 'group/fast-cheap', messages: [{ role: 'user', content: '{{text}}' }] },
      timeout: 5000,
    });
    const r4 = await magpie.translate({
      text: 'Hi',
      from: 'auto',
      to: 'Chinese',
      onChunk: (d) => magpieChunks.push(d),
    });
    assert.equal(r4, '喜鹊流式');
    assert.deepEqual(magpieChunks, ['喜鹊', '流式']);

    const ollamaChunks: string[] = [];
    const ollama = new CustomHttpProvider({
      name: 'ollama',
      enabled: true,
      apiUrl: `${baseUrl}/ollama/api/generate`,
      method: 'POST',
      stream: true,
      body: { model: 'translategemma:4b', prompt: '{{text}}', stream: true },
      timeout: 5000,
    });
    const r5 = await ollama.translate({
      text: 'Hi',
      from: 'auto',
      to: 'Chinese',
      onChunk: (d) => ollamaChunks.push(d),
    });
    assert.equal(r5, '本地模型');
    assert.deepEqual(ollamaChunks, ['本地', '模型']);
  });

  it('passes {{systemPrompt}} and {{prompt}} with codeContext in CustomHttpProvider', async () => {
    const p = new CustomHttpProvider({
      name: 'magpie-ctx',
      enabled: true,
      apiUrl: `${baseUrl}/context-check`,
      method: 'POST',
      body: {
        model: 'group/fast-cheap',
        messages: [
          { role: 'system', content: '{{systemPrompt}}' },
          { role: 'user', content: '{{prompt}}' },
        ],
      },
      timeout: 5000,
    });
    const res = await p.translate({
      text: 'func (r *hostRoutingRefresher) run(ctx context.Context)',
      from: 'auto',
      to: 'Chinese',
      context: 'symbol',
      codeContext: {
        languageId: 'go',
        fileName: 'bootstrap.go',
        surroundingCode: 'func (r *hostRoutingRefresher) run(ctx context.Context) {\n\tfor {}\n}',
      },
    });
    assert.equal(res, 'sys:true|ctx:true');
  });
});
