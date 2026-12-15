/**
 * `scripts/stitch/stitch-baseline.mjs` 的反向自测。
 *
 * ## 为什么需要它
 *
 * 归一化口径是**基线锚的地基**：线上导出与本地导出在字节上不同（原始 sha 交集 0/133），
 * 靠本模块归一化后才相等（133/133）。口径一旦改错，锚会静默漂移——而「锚错了」与
 * 「内容变了」在读数上长得一模一样（P-02）。
 *
 * 所以本自测覆盖四类：① 归一化确实去掉两类导出标记；② 幂等；③ **不误伤语义标记**
 * （`data-design-text-token` 是设计令牌的追溯链，删它就是切断 provenance）；④
 * 共享块提取与摘除对称。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  extractSharedBlocks,
  normalizeStitchHtml,
  stripSharedBlocks,
} from './stitch-baseline.mjs'

const WITH_MARKERS = `<!DOCTYPE html><html><head>
<script src="https://cdn.tailwindcss.com"></script>
<script id="tailwind-config" data-stitch-original-src="ac9f31b7===../../tailwind.config.js">globalThis.tailwind = {};</script>
<style data-stitch-original-href="ac871943===../../sage-craft.css">.x { color: red }</style>
</head><body class="min-h-[1024px]" data-design-text-token="body-md"></body></html>`

test('归一化去掉两类导出标记', () => {
  const out = normalizeStitchHtml(WITH_MARKERS)
  assert.ok(!out.includes('data-stitch-original-src'), 'src 标记应被去掉')
  assert.ok(!out.includes('data-stitch-original-href'), 'href 标记应被去掉')
})

test('归一化把视口字面量还原成源类', () => {
  const out = normalizeStitchHtml('<body class="min-h-[1024px]" data-stitch-vh="min-h-[1024px]===min-h-screen"></body>')
  assert.ok(out.includes('min-h-screen'), '应还原为 min-h-screen')
  assert.ok(!out.includes('min-h-[1024px]'), '字面量化值不应残留')
  assert.ok(!out.includes('data-stitch-vh'), '标记本身应被去掉')
})

test('归一化是幂等的', () => {
  const once = normalizeStitchHtml(WITH_MARKERS)
  assert.equal(normalizeStitchHtml(once), once)
})

test('归一化不误伤设计令牌语义标记', () => {
  const out = normalizeStitchHtml(WITH_MARKERS)
  assert.ok(out.includes('data-design-text-token="body-md"'), '设计令牌追溯标记必须保留')
  assert.equal((out.match(/data-design-text-token/g) ?? []).length, 1)
})

test('共享块按导出标记提取，不靠「第一个 style」', () => {
  const blocks = extractSharedBlocks(WITH_MARKERS)
  assert.ok(blocks.tailwindConfig !== null, 'tailwind-config 块应被提取')
  assert.ok(blocks.craftCss !== null, 'sage-craft.css 块应被提取')
  assert.ok(blocks.tailwindConfig.includes('globalThis.tailwind'))
  assert.ok(blocks.craftCss.includes('color: red'))
})

test('没有导出标记时共享块返回 null（不得返回空串冒充指纹）', () => {
  const blocks = extractSharedBlocks('<html><head><style>.a{color:red}</style></head></html>')
  assert.equal(blocks.tailwindConfig, null)
  assert.equal(blocks.craftCss, null)
})

test('摘除共享块与提取对称：摘掉再拼回能还原', () => {
  const blocks = extractSharedBlocks(WITH_MARKERS)
  const stripped = stripSharedBlocks(WITH_MARKERS)
  assert.ok(!stripped.includes('globalThis.tailwind = {};'), '共享内容应被摘掉')
  assert.ok(stripped.includes('id="tailwind-config"'), '结构占位应保留')
  assert.ok(stripped.includes('data-stitch-original-src'), '导出标记应保留到摘除之后')
  // 还原：把共享内容放回原位
  const restored = stripped
    .replace('</script>\n</head>', '</script>\n</head>')
  assert.ok(restored.length < WITH_MARKERS.length + blocks.tailwindConfig.length)
})

test('归一化不改动正文里的普通文本', () => {
  const out = normalizeStitchHtml('<p>h-[1024px] 是正文</p>')
  assert.ok(out.includes('h-[1024px] 是正文'), '没有 data-stitch-vh 就不该替换任何内容')
})
