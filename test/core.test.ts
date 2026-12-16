import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BATCH_SENTINEL, translateGroupedWithFallback } from '../src/core/batcher.ts';
import { TranslationCache } from '../src/core/cache.ts';
import { formatTranslatedComment, parseComments } from '../src/core/commentParser.ts';
import { cleanCommitMessage, parseBlamePorcelain } from '../src/core/gitCommit.ts';
import { extractHoverParts, isLspMetadataOnly } from '../src/core/hoverExtract.ts';
import { detectLanguage, shouldSkipSameLanguage } from '../src/core/languageDetect.ts';
import { splitMarkdownBlocks } from '../src/core/markdownBlocks.ts';
import {
  detectSemanticKind,
  generateNamingCandidates,
  isAsciiIdentifierOrPhrase,
} from '../src/core/naming.ts';
import {
  extractSpeakableSymbol,
  isShortWordOrIdentifier,
  normalizeTextForSpeech,
} from '../src/core/pronunciation.ts';
import {
  findPrimarySymbolInSelection,
  formatCommentSection,
  formatHeaderComment,
  isCodeLanguage,
  stripStreamingCodeFences,
} from '../src/core/streamFormat.ts';
import { RequestScheduler } from '../src/core/scheduler.ts';

describe('Comment Parser', () => {
  it('parses C-style comments and ignores URLs inside strings', () => {
    const code = [
      'const url = "https://example.com//not-a-comment";',
      '// First line of comment',
      '// Second line of comment',
      '/* Single block */',
      '/**\n * JSDoc summary\n * @param x value\n */',
    ].join('\n');

    const merged = parseComments(code, 'typescript', true);
    assert.equal(merged.length, 3);
    assert.equal(merged[0].content, 'First line of comment\nSecond line of comment');
    assert.equal(merged[1].content, 'Single block');
    assert.equal(merged[2].content, 'JSDoc summary\n@param x value');

    const formatted = formatTranslatedComment(merged[0], '第一行注释\n第二行注释');
    assert.equal(formatted, '// 第一行注释\n// 第二行注释');
  });

  it('parses Python # comments and docstrings while skipping shebang', () => {
    const py = [
      '#!/usr/bin/env python3',
      '# Module comment',
      'def foo():',
      '    """Compute user score."""',
      '    s = "# not a comment"',
      '    return s',
    ].join('\n');

    const spans = parseComments(py, 'python', true);
    assert.equal(spans.length, 2);
    assert.equal(spans[0].content, 'Module comment');
    assert.equal(spans[1].style, 'docstring');
    assert.equal(spans[1].content, 'Compute user score.');
  });
});

describe('Naming Conventions', () => {
  it('detects semantic kinds and orders candidates by language', () => {
    assert.equal(detectSemanticKind('class ', ' {', 'typescript'), 'class');
    assert.equal(detectSemanticKind('def ', '():', 'python'), 'function');
    assert.equal(detectSemanticKind('const ', ' = 1;', 'rust'), 'constant');
    assert.equal(detectSemanticKind('.', ' {', 'css'), 'cssClass');

    const pyCandidates = generateNamingCandidates('get user info', 'python', 'function');
    assert.equal(pyCandidates[0].identifier, 'get_user_info');

    const tsCandidates = generateNamingCandidates('get user info', 'typescript', 'class');
    assert.equal(tsCandidates[0].identifier, 'GetUserInfo');

    assert.equal(isAsciiIdentifierOrPhrase('getUserInfo'), true);
    assert.equal(isAsciiIdentifierOrPhrase('获取用户信息'), false);
  });
});

describe('Language Detection', () => {
  it('detects Chinese, English, Japanese, Korean and skips matching target', () => {
    assert.equal(detectLanguage('这是一段中文测试'), 'chinese');
    assert.equal(detectLanguage('Hello world from TypeScript'), 'english');
    assert.equal(detectLanguage('これは日本語のテストです'), 'japanese');
    assert.equal(detectLanguage('안녕하세요 세계'), 'korean');

    assert.equal(shouldSkipSameLanguage('这是一段中文注释', 'Chinese'), true);
    assert.equal(shouldSkipSameLanguage('This is English', 'Chinese'), false);
  });
});

describe('Cache & Scheduler & Batcher', () => {
  it('evicts expired and LRU entries in TranslationCache', async () => {
    const cache = new TranslationCache(2);
    cache.set('a', '1', 5000);
    cache.set('b', '2', 5000);
    assert.equal(cache.get('a'), '1'); // touches 'a'
    cache.set('c', '3', 5000); // evicts 'b'
    assert.equal(cache.get('b'), undefined);
    assert.equal(cache.get('a'), '1');
    assert.equal(cache.get('c'), '3');

    cache.set('short', 'x', 10);
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(cache.get('short'), undefined);
  });

  it('deduplicates concurrent in-flight scheduler requests', async () => {
    const scheduler = new RequestScheduler(2, 0);
    let calls = 0;
    const fn = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 20));
      return 'done';
    };
    const [r1, r2] = await Promise.all([
      scheduler.schedule('same-key', fn),
      scheduler.schedule('same-key', fn),
    ]);
    assert.equal(r1, 'done');
    assert.equal(r2, 'done');
    assert.equal(calls, 1);
  });

  it('batches text and safely falls back when delimiter count mismatches', async () => {
    const res1 = await translateGroupedWithFallback(
      ['hello', 'world'],
      500,
      async (joined) =>
        joined
          .split(BATCH_SENTINEL)
          .map((s) => `TR(${s.trim()})`)
          .join(`\n${BATCH_SENTINEL}\n`),
    );
    assert.deepEqual(res1, ['TR(hello)', 'TR(world)']);

    // Simulate LLM dropping delimiter -> should fall back to individual calls
    const res2 = await translateGroupedWithFallback(['one', 'two'], 500, async (s) =>
      s.includes(BATCH_SENTINEL) ? 'BROKEN_NO_DELIMITER' : `SINGLE(${s})`,
    );
    assert.deepEqual(res2, ['SINGLE(one)', 'SINGLE(two)']);
  });
});

describe('Markdown Block Splitter', () => {
  it('keeps fenced code blocks untouched and marks prose translatable', () => {
    const md = [
      '# Title',
      '',
      'Hello paragraph.',
      '',
      '```ts',
      'const x = 1;',
      '```',
      '',
      '- item one',
      '- item two',
    ].join('\n');

    const blocks = splitMarkdownBlocks(md);
    assert.equal(blocks.length, 4);
    assert.equal(blocks[0].type, 'heading');
    assert.equal(blocks[0].translatable, true);
    assert.equal(blocks[1].type, 'paragraph');
    assert.equal(blocks[2].type, 'code');
    assert.equal(blocks[2].translatable, false);
    assert.equal(blocks[3].type, 'list');
    assert.equal(blocks[3].translatable, true);
  });
});

describe('Git Commit Parser', () => {
  it('parses git blame porcelain and strips trailing git trailers', () => {
    const porcelain = [
      '0c25557ccb122e6f9329cab7ec1cfbb85b4ccc44 49 49 1',
      'author Alice Chen',
      'summary PROJ-1042 gateway: supports proxy http requests',
    ].join('\n');
    const parsed = parseBlamePorcelain(porcelain);
    assert.ok(parsed);
    assert.equal(parsed.sha, '0c25557ccb122e6f9329cab7ec1cfbb85b4ccc44');
    assert.equal(parsed.author, 'Alice Chen');

    const rawMsg = [
      'PROJ-1042 gateway: supports proxy http requests',
      '',
      '1. Exposed hostinfo RPC',
      '',
      'Change-Id: I00570d0c3dab85798d9627b22d25d423317d571a',
      'Signed-off-by: Alice Chen <alice@example.com>',
    ].join('\n');
    assert.equal(
      cleanCommitMessage(rawMsg),
      'PROJ-1042 gateway: supports proxy http requests\n\n1. Exposed hostinfo RPC',
    );

    // Uncommitted zero SHA should return null
    assert.equal(
      parseBlamePorcelain('0000000000000000000000000000000000000000 1 1 1\nauthor Not Committed Yet'),
      null,
    );
  });
});

describe('LSP Hover Metadata Extractor', () => {
  it('treats clangd metadata-only hovers as symbol overview instead of doc prose', () => {
    const clangdVar = [
      '### variable `BM_DoubleBufferQueueBatchWriteRead`',
      '---',
      'Type: `int`',
      '---',
      '```cpp\npublic: int(BM_DoubleBufferQueueBatchWriteRead)\n```',
    ];
    const p1 = extractHoverParts(clangdVar);
    assert.equal(p1.hasRealProse, false);
    assert.ok(p1.signature.includes('BM_DoubleBufferQueueBatchWriteRead'));

    const clangdMethod = [
      '### instance-method `Run`',
      '→ `void`',
      '```cpp\n// In CounterClosure\npublic: void Run()\n```',
    ];
    const p2 = extractHoverParts(clangdMethod);
    assert.equal(p2.hasRealProse, false);
    assert.equal(isLspMetadataOnly(p2.prose), true);

    const realDoc = [
      '```go\nfunc Clean(path string) string\n```',
      '---',
      'Clean returns the shortest path name equivalent to path by purely lexical processing.',
    ];
    const p3 = extractHoverParts(realDoc);
    assert.equal(p3.hasRealProse, true);
  });
});

describe('Pronunciation Helpers', () => {
  it('splits compound identifiers into natural speakable words', () => {
    assert.equal(
      normalizeTextForSpeech('BM_DoubleBufferQueueBatchWriteRead'),
      'BM Double Buffer Queue Batch Write Read',
    );
    assert.equal(
      normalizeTextForSpeech('std::memory_order_release'),
      'std memory order release',
    );
    assert.equal(
      extractSpeakableSymbol('### variable `ValidateRange`\nType: `int`'),
      'Validate Range',
    );
    assert.equal(
      extractSpeakableSymbol('func (r *hostRoutingRefresher) run(ctx context.Context)'),
      'run',
    );
    assert.equal(isShortWordOrIdentifier('ephemeral'), true);
    assert.equal(isShortWordOrIdentifier('ValidateRange'), true);
    assert.equal(
      isShortWordOrIdentifier('This is a long full sentence with many words in it.'),
      false,
    );
  });
});

describe('Stream View Formatter', () => {
  it('strips streaming and final markdown fences and moves trailing prose to header comments', () => {
    assert.equal(stripStreamingCodeFences('```c', false, 'cpp'), '');
    assert.equal(
      stripStreamingCodeFences('```cpp\n// 注释\nint x = 1;', false, 'cpp'),
      '// 注释\nint x = 1;',
    );
    assert.equal(
      stripStreamingCodeFences('```cpp\n// 注释\nint x = 1;\n```', true, 'cpp'),
      '// 注释\nint x = 1;',
    );
    assert.equal(
      stripStreamingCodeFences(
        '```cpp\nint x = 1;\n```\n**函数作用简述**: 初始化 x',
        true,
        'cpp',
      ),
      '// **函数作用简述**: 初始化 x\n\nint x = 1;',
    );
    assert.equal(formatHeaderComment('cpp', 'Streaming...'), '// Streaming...');
    assert.equal(formatHeaderComment('python', 'Streaming...'), '# Streaming...');
    assert.equal(formatHeaderComment('markdown', 'Streaming...'), '> Streaming...');
    assert.equal(
      formatCommentSection('cpp', '【调用位置】', '- a.cc:10 — 初始化调用'),
      '// 【调用位置】\n// - a.cc:10 — 初始化调用',
    );
    assert.equal(isCodeLanguage('cpp'), true);
    assert.equal(isCodeLanguage('markdown'), false);
  });

  it('detects primary declared symbol names across C++, Go, Python, and TS selections', () => {
    const cpp = 'std::map<int, size_t> adaptive_d_plan_topology_numa_weights(size_t pool_size) {';
    const d1 = findPrimarySymbolInSelection(cpp);
    assert.ok(d1);
    assert.equal(d1.name, 'adaptive_d_plan_topology_numa_weights');
    assert.equal(cpp.slice(d1.offset, d1.offset + d1.name.length), d1.name);

    const goMethod = '// comment\nfunc (r *hostRoutingRefresher) run(ctx context.Context) {';
    const d2 = findPrimarySymbolInSelection(goMethod);
    assert.ok(d2);
    assert.equal(d2.name, 'run');
    assert.equal(goMethod.slice(d2.offset, d2.offset + d2.name.length), 'run');

    const py = 'async def compute_weights(pool_size: int):';
    const d3 = findPrimarySymbolInSelection(py);
    assert.ok(d3);
    assert.equal(d3.name, 'compute_weights');
  });
});
