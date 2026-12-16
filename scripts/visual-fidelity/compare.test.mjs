/**
 * `compare.mjs` v2 的反向自测。
 *
 * ## 为什么需要这么多反例
 *
 * v1 的仓内证据显示「16 格深灰 = 1.000」，而它的阴性对照也一样满分——一台没有区分力的
 * 仪器，它的绿不能证明任何东西。所以本自测不只测「相同→绿、不同→红」，还要测：
 *
 * - **仪器自己能不能说「不」**：阳性对照必须比本次差，否则本次结果无效；
 * - **平坦区不会冒充一致**：整屏纯色必须被标 flat，而不是拿满分；
 * - **alpha 参与**：同色但一张全透明必须被区分；
 * - **位移在粗采样下仍看得见**：步长 4 后水平位移仍必须红；
 * - **退出码即契约**：输入坏→invalid(2)、不同→fail(1)、相同→pass(0)。
 *
 * 纯函数测试**直接造 RGBA 像素 Buffer**（不经 PNG 编解码），避免把「测试夹具的编码器 bug」
 * 误当成「判据缺陷」。`decodePngStrict` 另用仓内真实 PNG 验证。
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  compareRegions,
  decodePngStrict,
  dominantColor,
  edgeDensity,
  sampleRegions,
} from './compare-core.mjs'
import { runComparison } from './compare.mjs'
import { nodeCommand } from '../lib/real-node.mjs'

/** 直接造 RGBA 图像对象（不经 PNG）。 */
function makeImage(width, height, pixelAt) {
  const pixels = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = pixelAt(x, y)
      const i = (y * width + x) * 4
      pixels[i] = r
      pixels[i + 1] = g
      pixels[i + 2] = b
      pixels[i + 3] = a
    }
  }
  return { width, height, pixels }
}

const solidImage = (w, h, color) => makeImage(w, h, () => color)
// 分界线落在像素级，且每格都同时含两种颜色：让分界斜着走，避免恰好压在网格线上。
const splitImage = (w, h, left, right, shift = 0) => makeImage(w, h, (x, y) => (
  x < w / 2 + shift + (y / h - 0.5) * 8 ? left : right
))
// 渐变图：每个格子内部都有变化，不会被判 flat；用于「相同→绿」的稳健样本。
const gradientImage = (w, h, base = [30, 40, 50]) => makeImage(w, h, (x, y) => [
  (base[0] + x) % 256,
  (base[1] + y) % 256,
  base[2],
  255,
])

function loaderFor(images) {
  return (path) => {
    const image = images.get(path)
    if (image === undefined) return { ok: false, reason: `missing ${path}` }
    return { ok: true, image }
  }
}

function compareImages(images, baseline, candidate, control, grid = 12) {
  return runComparison({
    baseline,
    candidate,
    control,
    grid,
    threshold: 0.9,
    load: loaderFor(images),
  })
}

// ——— 阴性：应当绿 / 应当有读数 ———

test('同字节自比 → pass，ratio=1', () => {
  const images = new Map([
    ['a', gradientImage(96, 96)],
    ['b', gradientImage(96, 96)],
    ['control', solidImage(96, 96, [250, 0, 0, 255])],
  ])
  const result = compareImages(images, 'a', 'b', 'control')
  assert.equal(result.status, 'pass', result.reason)
  assert.equal(result.evidence.alignmentRatio, 1)
})

test('非承重区差 1 LSB → 仍绿（容差内）', () => {
  const images = new Map([
    ['a', gradientImage(96, 96, [100, 100, 100])],
    ['b', makeImage(96, 96, (x, y) => [(100 + x + (x === 1 ? 1 : 0)) % 256, (100 + y) % 256, 100, 255])],
    ['control', solidImage(96, 96, [0, 250, 0, 255])],
  ])
  const result = compareImages(images, 'a', 'b', 'control')
  assert.equal(result.status, 'pass', result.reason)
})

test('整屏纯色自比 → 必须被标 flat，而不是拿满分冒充一致', () => {
  const image = solidImage(96, 96, [30, 30, 30, 255])
  const summary = compareRegions(sampleRegions(image, 12), sampleRegions(image, 12))
  assert.equal(summary.ratio, null, '全平坦时分母必须为 0，不能是 1.000')
  assert.ok(summary.flatRegions > 0)
})

// ——— 阳性：应当红 / 应当 invalid ———

test('一格换完全不同主导色 → fail，且点名区域', () => {
  const images = new Map([
    ['a', splitImage(96, 96, [20, 20, 20, 255], [200, 200, 200, 255])],
    ['b', splitImage(96, 96, [20, 20, 20, 255], [20, 220, 20, 255])],
    ['control', solidImage(96, 96, [250, 0, 0, 255])],
  ])
  const result = compareImages(images, 'a', 'b', 'control')
  assert.equal(result.status, 'fail', result.reason)
  assert.ok(result.evidence.perRegion.some((r) => !r.match && !r.flatRegion))
})

test('M7：整段水平位移，粗采样（grid=4）仍必须红', () => {
  const images = new Map([
    ['a', splitImage(96, 96, [30, 40, 50, 255], [220, 220, 220, 255])],
    ['b', splitImage(96, 96, [30, 40, 50, 255], [220, 220, 220, 255], 48)],
    ['control', solidImage(96, 96, [255, 0, 0, 255])],
  ])
  const result = compareImages(images, 'a', 'b', 'control', 4)
  assert.notEqual(result.status, 'pass')
})

test('尺寸不符 → invalid（exit 2，不是红也不是绿）', () => {
  const images = new Map([
    ['a', solidImage(96, 96, [30, 40, 50, 255])],
    ['b', solidImage(64, 64, [30, 40, 50, 255])],
  ])
  const result = compareImages(images, 'a', 'b', null)
  assert.equal(result.status, 'invalid')
  assert.match(result.reason, /尺寸不符/)
})

test('同色但一张全透明 → alpha 参与后必须红（丢 alpha 会误绿）', () => {
  const images = new Map([
    ['a', gradientImage(96, 96, [100, 100, 100])],
    ['b', makeImage(96, 96, (x, y) => [(100 + x) % 256, (100 + y) % 256, 100, 0])],
    ['control', solidImage(96, 96, [0, 0, 0, 255])],
  ])
  const result = compareImages(images, 'a', 'b', 'control')
  assert.equal(result.status, 'fail', result.reason)
})

test('缺少阳性对照 → invalid（不许报绿）', () => {
  const images = new Map([
    ['a', splitImage(96, 96, [30, 40, 50, 255], [220, 220, 220, 255])],
    ['b', splitImage(96, 96, [30, 40, 50, 255], [220, 220, 220, 255])],
  ])
  const result = compareImages(images, 'a', 'b', null)
  assert.equal(result.status, 'invalid')
  assert.match(result.reason, /阳性对照/)
})

test('M5：阳性对照没有区分力时，本次高分必须被判 invalid', () => {
  const image = splitImage(96, 96, [30, 40, 50, 255], [220, 220, 220, 255])
  const images = new Map([['a', image], ['b', image], ['control', image]])
  const result = compareImages(images, 'a', 'b', 'control')
  assert.equal(result.status, 'invalid')
  assert.match(result.reason, /阳性对照/)
})

// ——— PNG 解码门 ———

test('decodePngStrict 能解仓内真实 PNG，并拒绝非 PNG/截断', () => {
  const realPath = 'assets/qoder-reference/screenshots/base-20261013-sh2/composer-drafted-mint-light-1270x919.png'
  let real
  try {
    real = readFileSync(realPath)
  } catch {
    return // 资产缺失时不制造假绿：直接跳过，本条在 CI 全仓 clone 下必跑
  }
  const decoded = decodePngStrict(real)
  assert.ok(decoded !== null, '真实 PNG 必须能解')
  assert.equal(decoded.width, 2540)
  assert.equal(decoded.height, 1838)
  // 像素级断言：decodePngStrict 曾把 y>0 的行按行内 buffer 越界读成了 0（全黑），
  // 而当时测试只校验了宽高，没校验像素 → 仪器假绿。这里必须能看见多色且非平坦。
  const sampled = new Set()
  for (let i = 0; i < decoded.pixels.length; i += 4 * 97) {
    sampled.add(`${decoded.pixels[i]},${decoded.pixels[i + 1]},${decoded.pixels[i + 2]},${decoded.pixels[i + 3]}`)
  }
  assert.ok(sampled.size > 5, `真实 PNG 解码后应有多色（实际只采到 ${sampled.size} 种，疑似像素索引回归）`)
  assert.ok(dominantColor(decoded).share < 0.98, '真实 PNG 解码后不能退化成单色平坦图')
  assert.equal(decodePngStrict(Buffer.from('not a png')), null)
  assert.equal(decodePngStrict(real.subarray(0, 30)), null)
})

test('CLI --json 输出在管道下不被截断（曾因 process.stdout.write + process.exit 丢尾部）', () => {
  const realPath = 'assets/qoder-reference/screenshots/base-20261013-sh2/composer-drafted-mint-light-1270x919.png'
  if (!existsSync(realPath)) return // 资产缺失时跳过，不制造假绿
  const script = fileURLToPath(new URL('./compare.mjs', import.meta.url))
  const { command, env } = nodeCommand()
  const result = spawnSync(command, [script, realPath, realPath, '--control', realPath, '--grid', '40', '--json'], { encoding: 'utf8', env })
  assert.ok(result.stdout.length > 65_536, `预期输出大于 64KB 管道缓冲（实际 ${result.stdout.length} 字节）`)
  const parsed = JSON.parse(result.stdout) // 截断时这里会抛
  assert.equal(parsed.schema, 'sage.visual-fidelity.compare.v2')
})

// ——— 纯函数 ———

test('dominantColor 保留 alpha（不透明=15，全透明=0）', () => {
  const opaque = dominantColor(solidImage(8, 8, [100, 100, 100, 255]))
  const transparent = dominantColor(solidImage(8, 8, [100, 100, 100, 0]))
  assert.equal(opaque.key.split('.')[3], '15')
  assert.equal(transparent.key.split('.')[3], '0')
})

test('edgeDensity 分方向：左右分色的水平边缘不为 0', () => {
  const edges = edgeDensity(splitImage(96, 96, [0, 0, 0, 255], [255, 255, 255, 255]))
  assert.ok(edges.horizontal > 0)
})

test('M4：平坦格不计入分母——纯色图与自身比也不给 1.000', () => {
  const decoded = solidImage(96, 96, [60, 60, 60, 255])
  const summary = compareRegions(sampleRegions(decoded, 12), sampleRegions(decoded, 12))
  assert.equal(summary.ratio, null)
})
