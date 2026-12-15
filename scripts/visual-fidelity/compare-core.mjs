/**
 * Stitch 视觉对比器 v2 的**纯函数核心**。
 *
 * ## 为什么是 v2
 *
 * v1（`scripts/visual-fidelity/compare.mjs`）有六个致命缺陷，每一个都能让「看起来一致」与
 * 「真的一致」长得一样：
 *
 * 1. **无条件 `process.exit(0)`** —— 它是读数器，不是判据。ratio 为 0 也退 0。
 * 2. **无阈值判定** —— `alignmentRatio` 算出来没有任何 pass/fail 概念。
 * 3. **尺寸不符照比** —— 1440×900 与 1280×800 按比例切格，位移被「归一化」掉。
 * 4. **丢 alpha** —— 半透明遮罩与禁用态不可见，而 `craft-27` 正守禁用态 opacity。
 * 5. **平坦区当分母** —— 16 格全是深灰也拿 1.000（仓内已存证据
 *    `assets/sage-reference/screenshots/2026-10-21-p06-appearance/…json` 就是这个形态）。
 * 6. **无阳性对照** —— 仪器无法自证有区分力；`docs/notes/implemented/surface/2026-10-21-
 *    p06-appearance-visual-signoff.md` 已记录它的阴性对照同样得 1.000。
 *
 * ## v2 的硬要求
 *
 * - **退出码即契约**：pass→0 / fail→1 / 输入不可读或尺寸不符→2。
 * - **输入门 fail-closed**：尺寸必须严格相等、bitDepth=8、colorType∈{2,6}、interlace=0、
 *   compression=0、未知 filter 报错。
 * - **三个正交读数**：`regionPalette`（色）、`edgeDensity`（结构，分水平/垂直）、`structural`
 *   （结构由外部判据给，不由像素推）。各自分母与阈值。
 * - **平坦格不计入分母**：`dominantShare > 0.98` 的格标记为 `flatRegion`，不参与 ratio。
 * - **alpha 参与比对**。
 * - **阳性对照自检**：每次运行必须同时比一张「同尺寸、已知不同」的对照图；若对照的 ratio
 *   **不低于**本次 ratio，本次结果记 `invalid` 并退出 2 —— 这是从仪器侧挡住
 *   「分辨率不够却看起来满分」的唯一办法。
 *
 * 本文件只放纯函数（无 IO、无进程退出），便于单测；CLI 壳在 `compare.mjs`。
 */
import { inflateSync } from 'node:zlib'

/** PNG 签名与 chunk 类型。 */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** 允许的 colorType：2 = RGB，6 = RGBA。 */
const ALLOWED_COLOR_TYPES = new Set([2, 6])

function paeth(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

/**
 * 严格解码 PNG 为 RGBA 像素。
 *
 * 任何不被支持的形状都**返回 null**（而不是猜着解）——调用方据此 fail-closed。
 *
 * @param {Buffer} bytes PNG 字节
 * @returns {{width: number, height: number, pixels: Buffer} | null}
 */
export function decodePngStrict(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 33) return null
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return null
  if (bytes.subarray(12, 16).toString('ascii') !== 'IHDR') return null
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  const bitDepth = bytes[24]
  const colorType = bytes[25]
  const compression = bytes[26]
  const filterMethod = bytes[27]
  const interlace = bytes[28]
  if (width === 0 || height === 0 || width > 8192 || height > 8192) return null
  if (bitDepth !== 8) return null
  if (!ALLOWED_COLOR_TYPES.has(colorType)) return null
  if (compression !== 0) return null
  if (filterMethod !== 0) return null
  if (interlace !== 0) return null

  const channels = colorType === 6 ? 4 : 3
  const idat = []
  let offset = 8
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset)
    if (offset + 12 + length > bytes.length) return null
    const type = bytes.subarray(offset + 4, offset + 8).toString('ascii')
    if (type === 'IDAT') idat.push(bytes.subarray(offset + 8, offset + 8 + length))
    if (type === 'IEND') break
    offset += 12 + length
  }
  if (idat.length === 0) return null

  const stride = width * channels
  const expected = (stride + 1) * height
  let raw
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected })
  } catch {
    return null
  }
  if (raw.length !== expected) return null

  const rows = []
  let cursor = 0
  for (let y = 0; y < height; y += 1) {
    const rowFilter = raw[cursor]
    cursor += 1
    const encoded = raw.subarray(cursor, cursor + stride)
    cursor += stride
    const row = Buffer.alloc(stride)
    const previous = rows[y - 1] ?? Buffer.alloc(stride)
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? row[x - channels] : 0
      const up = previous[x]
      const upperLeft = x >= channels ? previous[x - channels] : 0
      let predictor = null
      if (rowFilter === 0) predictor = 0
      else if (rowFilter === 1) predictor = left
      else if (rowFilter === 2) predictor = up
      else if (rowFilter === 3) predictor = Math.floor((left + up) / 2)
      else if (rowFilter === 4) predictor = paeth(left, up, upperLeft)
      if (predictor === null) return null
      row[x] = (encoded[x] + predictor) & 0xff
    }
    rows.push(row)
  }

  // 统一成 RGBA。
  const pixels = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const src = y * stride + x * channels
      const dst = (y * width + x) * 4
      pixels[dst] = rows[y][src]
      pixels[dst + 1] = rows[y][src + 1]
      pixels[dst + 2] = rows[y][src + 2]
      pixels[dst + 3] = channels === 4 ? rows[y][src + 3] : 255
    }
  }
  return { width, height, pixels }
}

/**
 * 把 RGBA 像素量化成主色（带 alpha）与占比。
 *
 * 量化到 16 级/通道（与 v1 同口径，便于与既有证据对比）；alpha 参与量化键，
 * 半透明与不透明不再被混为一谈。
 *
 * @param {{width: number, height: number, pixels: Buffer}} image
 * @returns {{key: string, share: number}}
 */
export function dominantColor(image) {
  const counts = new Map()
  let total = 0
  for (let i = 0; i < image.pixels.length; i += 4) {
    const r = image.pixels[i] >> 4
    const g = image.pixels[i + 1] >> 4
    const b = image.pixels[i + 2] >> 4
    const a = image.pixels[i + 3] >> 4
    const key = `${r}.${g}.${b}.${a}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
    total += 1
  }
  let best = ''
  let bestCount = 0
  for (const [key, count] of counts) {
    if (count > bestCount) {
      best = key
      bestCount = count
    }
  }
  return { key: best, share: total === 0 ? 0 : bestCount / total }
}

/**
 * 计算水平与垂直方向的边缘密度。
 *
 * 分开算的方向性是必要的：布局位移只改变边缘的**方向分布**，不改变总量；
 * 只比总量的仪器看不见位移。
 *
 * @param {{width: number, height: number, pixels: Buffer}} image
 * @returns {{horizontal: number, vertical: number}}
 */
export function edgeDensity(image) {
  const { width, height, pixels } = image
  let horizontal = 0
  let vertical = 0
  const at = (x, y) => (y * width + x) * 4
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width - 1; x += 1) {
      const i = at(x, y)
      const j = at(x + 1, y)
      const d = Math.abs(pixels[i] - pixels[j]) + Math.abs(pixels[i + 1] - pixels[j + 1]) + Math.abs(pixels[i + 2] - pixels[j + 2])
      if (d > 24) horizontal += 1
    }
  }
  for (let y = 0; y < height - 1; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = at(x, y)
      const j = at(x, y + 1)
      const d = Math.abs(pixels[i] - pixels[j]) + Math.abs(pixels[i + 1] - pixels[j + 1]) + Math.abs(pixels[i + 2] - pixels[j + 2])
      if (d > 24) vertical += 1
    }
  }
  const denominator = width * height
  return {
    horizontal: denominator === 0 ? 0 : horizontal / denominator,
    vertical: denominator === 0 ? 0 : vertical / denominator,
  }
}

/**
 * 把一张图切成 grid × grid 的区域，逐区取主色与边缘密度。
 *
 * @param {{width: number, height: number, pixels: Buffer}} image
 * @param {number} grid 网格边长（默认 12；v1 的 4 会被平坦区吞掉）
 * @returns {Array<{gx: number, gy: number, dominant: {key: string, share: number}, edges: {horizontal: number, vertical: number}}>}
 */
export function sampleRegions(image, grid = 12) {
  const regions = []
  for (let gy = 0; gy < grid; gy += 1) {
    for (let gx = 0; gx < grid; gx += 1) {
      const x0 = Math.floor((image.width * gx) / grid)
      const x1 = Math.floor((image.width * (gx + 1)) / grid)
      const y0 = Math.floor((image.height * gy) / grid)
      const y1 = Math.floor((image.height * (gy + 1)) / grid)
      const w = x1 - x0
      const h = y1 - y0
      if (w <= 0 || h <= 0) continue
      const pixels = Buffer.alloc(w * h * 4)
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const src = ((y0 + y) * image.width + (x0 + x)) * 4
          const dst = (y * w + x) * 4
          pixels[dst] = image.pixels[src]
          pixels[dst + 1] = image.pixels[src + 1]
          pixels[dst + 2] = image.pixels[src + 2]
          pixels[dst + 3] = image.pixels[src + 3]
        }
      }
      regions.push({
        gx,
        gy,
        dominant: dominantColor({ width: w, height: h, pixels }),
        edges: edgeDensity({ width: w, height: h, pixels }),
      })
    }
  }
  return regions
}

/** 量化键之间的通道距离（0–15 级，含 alpha）。 */
export function channelDistance(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  let sum = 0
  for (let i = 0; i < pa.length; i += 1) sum += Math.abs(pa[i] - pb[i])
  return sum
}

/** 平坦区的判定阈值：主色占比高于此值即视为「这一格没有信息量」。 */
export const FLAT_REGION_SHARE = 0.98

/**
 * 比较两张图的区域读数。
 *
 * 分母**排除平坦区**——整屏同色时若把平坦区算进分母，就会得到「16 格深灰 = 1.000」，
 * 这正是 v1 的假绿形态。
 *
 * @param {ReturnType<typeof sampleRegions>} leftRegions
 * @param {ReturnType<typeof sampleRegions>} rightRegions
 * @param {{colorTolerance?: number, edgeTolerance?: number}} [options]
 */
export function compareRegions(leftRegions, rightRegions, options = {}) {
  const colorTolerance = options.colorTolerance ?? 3
  const edgeTolerance = options.edgeTolerance ?? 0.15
  const perRegion = []
  let scored = 0
  let matched = 0
  let flatRegions = 0
  for (const left of leftRegions) {
    const right = rightRegions.find((candidate) => candidate.gx === left.gx && candidate.gy === left.gy)
    if (right === undefined) continue
    const isFlat = left.dominant.share > FLAT_REGION_SHARE || right.dominant.share > FLAT_REGION_SHARE
    const distance = channelDistance(left.dominant.key, right.dominant.key)
    const edgeDeltaH = Math.abs(left.edges.horizontal - right.edges.horizontal)
    const edgeDeltaV = Math.abs(left.edges.vertical - right.edges.vertical)
    const match = distance <= colorTolerance && edgeDeltaH <= edgeTolerance && edgeDeltaV <= edgeTolerance
    perRegion.push({
      region: `${left.gx},${left.gy}`,
      dominant: left.dominant.key,
      dominantShare: Number(left.dominant.share.toFixed(3)),
      referenceDominant: right.dominant.key,
      referenceDominantShare: Number(right.dominant.share.toFixed(3)),
      channelDistance: distance,
      edgeDeltaHorizontal: Number(edgeDeltaH.toFixed(4)),
      edgeDeltaVertical: Number(edgeDeltaV.toFixed(4)),
      flatRegion: isFlat,
      match,
    })
    if (isFlat) {
      flatRegions += 1
      continue
    }
    scored += 1
    if (match) matched += 1
  }
  return {
    perRegion,
    scored,
    matched,
    flatRegions,
    // 分母是「有信息量的格数」；全平坦时分母为 0 —— 那不是「一致」，是「没有可比对象」。
    ratio: scored === 0 ? null : Number((matched / scored).toFixed(3)),
  }
}
