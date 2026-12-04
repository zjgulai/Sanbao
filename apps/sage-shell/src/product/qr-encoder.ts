/**
 * ISO/IEC 18004 zero-dependency QR code encoder (Byte mode, EC Level M, Versions 1–10)
 * and SVG renderer for local/LAN mobile pairing URLs.
 */

export interface QrMatrix {
  readonly version: number
  readonly size: number
  readonly modules: readonly (readonly boolean[])[]
}

interface VersionSpec {
  readonly version: number
  readonly totalCodewords: number
  readonly ecPerBlock: number
  readonly g1Blocks: number
  readonly g1DataCodewords: number
  readonly g2Blocks: number
  readonly g2DataCodewords: number
  readonly remainderBits: number
  readonly alignmentCenters: readonly number[]
}

// ISO/IEC 18004 Tables 9 & E.1 for EC Level M, Versions 1..10 (up to 213 UTF-8 bytes)
const VERSION_SPECS: readonly VersionSpec[] = [
  { version: 1, totalCodewords: 26, ecPerBlock: 10, g1Blocks: 1, g1DataCodewords: 16, g2Blocks: 0, g2DataCodewords: 0, remainderBits: 0, alignmentCenters: [] },
  { version: 2, totalCodewords: 44, ecPerBlock: 16, g1Blocks: 1, g1DataCodewords: 28, g2Blocks: 0, g2DataCodewords: 0, remainderBits: 7, alignmentCenters: [6, 18] },
  { version: 3, totalCodewords: 70, ecPerBlock: 26, g1Blocks: 1, g1DataCodewords: 44, g2Blocks: 0, g2DataCodewords: 0, remainderBits: 7, alignmentCenters: [6, 22] },
  { version: 4, totalCodewords: 100, ecPerBlock: 18, g1Blocks: 2, g1DataCodewords: 32, g2Blocks: 0, g2DataCodewords: 0, remainderBits: 7, alignmentCenters: [6, 26] },
  { version: 5, totalCodewords: 134, ecPerBlock: 24, g1Blocks: 2, g1DataCodewords: 43, g2Blocks: 0, g2DataCodewords: 0, remainderBits: 7, alignmentCenters: [6, 30] },
  { version: 6, totalCodewords: 172, ecPerBlock: 16, g1Blocks: 4, g1DataCodewords: 27, g2Blocks: 0, g2DataCodewords: 0, remainderBits: 7, alignmentCenters: [6, 34] },
  { version: 7, totalCodewords: 196, ecPerBlock: 18, g1Blocks: 4, g1DataCodewords: 31, g2Blocks: 0, g2DataCodewords: 0, remainderBits: 0, alignmentCenters: [6, 22, 38] },
  { version: 8, totalCodewords: 242, ecPerBlock: 22, g1Blocks: 2, g1DataCodewords: 38, g2Blocks: 2, g2DataCodewords: 39, remainderBits: 0, alignmentCenters: [6, 24, 42] },
  { version: 9, totalCodewords: 292, ecPerBlock: 22, g1Blocks: 3, g1DataCodewords: 36, g2Blocks: 2, g2DataCodewords: 37, remainderBits: 0, alignmentCenters: [6, 26, 46] },
  { version: 10, totalCodewords: 346, ecPerBlock: 26, g1Blocks: 4, g1DataCodewords: 43, g2Blocks: 1, g2DataCodewords: 44, remainderBits: 0, alignmentCenters: [6, 28, 50] },
]

const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
  let val = 1
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = val
    GF_LOG[val] = i
    val <<= 1
    if ((val & 0x100) !== 0) val ^= 0x11d
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255]!
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!
}

function rsGeneratorPoly(ecLen: number): Uint8Array {
  let poly: number[] = [1]
  for (let i = 0; i < ecLen; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0)
    const root = GF_EXP[i]!
    for (let j = 0; j < poly.length; j += 1) {
      next[j]! ^= poly[j]!
      next[j + 1]! ^= gfMul(poly[j]!, root)
    }
    poly = next
  }
  return Uint8Array.from(poly)
}

function rsComputeEcc(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen)
  const buffer = new Uint8Array(data.length + ecLen)
  buffer.set(data, 0)
  for (let i = 0; i < data.length; i += 1) {
    const factor = buffer[i]!
    if (factor === 0) continue
    for (let j = 0; j < gen.length; j += 1) {
      buffer[i + j]! ^= gfMul(gen[j]!, factor)
    }
  }
  return buffer.slice(data.length)
}

function countBitsMod(value: number): number {
  let bits = 0
  let v = value
  while (v > 0) {
    bits += 1
    v >>>= 1
  }
  return bits
}

function bchEncode(data: number, dataShift: number, generator: number): number {
  let rem = data << dataShift
  const genLen = countBitsMod(generator)
  while (countBitsMod(rem) >= genLen) {
    rem ^= generator << (countBitsMod(rem) - genLen)
  }
  return (data << dataShift) | rem
}

function byteCapacityFor(spec: VersionSpec): number {
  const totalDataCodewords = spec.g1Blocks * spec.g1DataCodewords + spec.g2Blocks * spec.g2DataCodewords
  const ccBits = spec.version >= 10 ? 16 : 8
  return Math.floor((totalDataCodewords * 8 - 4 - ccBits) / 8)
}

function pickVersion(byteLength: number): VersionSpec {
  for (const spec of VERSION_SPECS) {
    if (byteLength <= byteCapacityFor(spec)) return spec
  }
  throw new RangeError(`QR payload exceeds Version 10-M byte capacity (${String(byteLength)} bytes)`)
}

function buildDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const totalDataCodewords = spec.g1Blocks * spec.g1DataCodewords + spec.g2Blocks * spec.g2DataCodewords
  const capacityBits = totalDataCodewords * 8
  const bits: number[] = []
  const pushBits = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1)
    }
  }

  // Byte mode indicator (0b0100) + character count
  pushBits(0b0100, 4)
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8)
  for (const byte of bytes) {
    pushBits(byte, 8)
  }

  // Terminator (up to 4 zero bits) + byte alignment
  const terminatorLen = Math.min(4, capacityBits - bits.length)
  for (let i = 0; i < terminatorLen; i += 1) bits.push(0)
  while (bits.length % 8 !== 0) bits.push(0)

  const out = new Uint8Array(totalDataCodewords)
  let byteIdx = 0
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0
    for (let j = 0; j < 8; j += 1) {
      b = (b << 1) | bits[i + j]!
    }
    out[byteIdx] = b
    byteIdx += 1
  }
  const padBytes = [0xec, 0x11]
  let padIdx = 0
  while (byteIdx < totalDataCodewords) {
    out[byteIdx] = padBytes[padIdx % 2]!
    byteIdx += 1
    padIdx += 1
  }
  return out
}

function interleaveCodewords(data: Uint8Array, spec: VersionSpec): number[] {
  const blocks: { data: Uint8Array; ec: Uint8Array }[] = []
  let offset = 0
  for (let i = 0; i < spec.g1Blocks; i += 1) {
    const slice = data.subarray(offset, offset + spec.g1DataCodewords)
    offset += spec.g1DataCodewords
    blocks.push({ data: slice, ec: rsComputeEcc(slice, spec.ecPerBlock) })
  }
  for (let i = 0; i < spec.g2Blocks; i += 1) {
    const slice = data.subarray(offset, offset + spec.g2DataCodewords)
    offset += spec.g2DataCodewords
    blocks.push({ data: slice, ec: rsComputeEcc(slice, spec.ecPerBlock) })
  }

  const maxData = Math.max(spec.g1DataCodewords, spec.g2DataCodewords)
  const codewords: number[] = []
  for (let col = 0; col < maxData; col += 1) {
    for (const block of blocks) {
      if (col < block.data.length) codewords.push(block.data[col]!)
    }
  }
  for (let col = 0; col < spec.ecPerBlock; col += 1) {
    for (const block of blocks) {
      codewords.push(block.ec[col]!)
    }
  }

  const stream: number[] = []
  for (const cw of codewords) {
    for (let bit = 7; bit >= 0; bit -= 1) {
      stream.push((cw >>> bit) & 1)
    }
  }
  for (let r = 0; r < spec.remainderBits; r += 1) stream.push(0)
  return stream
}

function makeGrid(size: number): boolean[][] {
  return Array.from({ length: size }, () => Array<boolean>(size).fill(false))
}

function placeFinder(grid: boolean[][], reserved: boolean[][], top: number, left: number): void {
  const size = grid.length
  for (let dr = -1; dr <= 7; dr += 1) {
    for (let dc = -1; dc <= 7; dc += 1) {
      const r = top + dr
      const c = left + dc
      if (r < 0 || r >= size || c < 0 || c >= size) continue
      const inFinder = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
      const dark = inFinder && (
        dr === 0 || dr === 6 || dc === 0 || dc === 6
        || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
      )
      grid[r]![c] = dark
      reserved[r]![c] = true
    }
  }
}

function placeAlignment(grid: boolean[][], reserved: boolean[][], cr: number, cc: number): void {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc))
      grid[cr + dr]![cc + dc] = dist === 0 || dist === 2
      reserved[cr + dr]![cc + dc] = true
    }
  }
}

function reserveFormatAndVersion(grid: boolean[][], reserved: boolean[][], version: number): void {
  const size = grid.length
  // Format information coordinates
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      reserved[8]![i] = true
      reserved[i]![8] = true
    }
  }
  for (let i = size - 8; i < size; i += 1) {
    reserved[8]![i] = true
    reserved[i]![8] = true
  }
  // Dark module
  grid[4 * version + 9]![8] = true
  reserved[4 * version + 9]![8] = true

  // Version information for V >= 7
  if (version >= 7) {
    const bits = bchEncode(version, 12, 0x1f25)
    for (let i = 0; i < 18; i += 1) {
      const dark = ((bits >>> i) & 1) === 1
      const a = Math.floor(i / 3)
      const b = i % 3
      grid[size - 11 + b]![a] = dark
      reserved[size - 11 + b]![a] = true
      grid[a]![size - 11 + b] = dark
      reserved[a]![size - 11 + b] = true
    }
  }
}

function writeFormatBits(grid: boolean[][], maskId: number): void {
  const size = grid.length
  // EC Level M = 0b00, masked with 0x5412
  const bits = bchEncode((0b00 << 3) | maskId, 10, 0x537) ^ 0x5412
  const bitAt = (pos: number): boolean => ((bits >>> pos) & 1) === 1

  // Copy 1 (top-left)
  for (let i = 0; i <= 5; i += 1) grid[8]![i] = bitAt(14 - i)
  grid[8]![7] = bitAt(8)
  grid[8]![8] = bitAt(7)
  grid[7]![8] = bitAt(6)
  for (let i = 0; i <= 5; i += 1) grid[5 - i]![8] = bitAt(5 - i)

  // Copy 2 (bottom-left & top-right)
  for (let i = 0; i < 7; i += 1) grid[size - 1 - i]![8] = bitAt(14 - i)
  for (let i = 0; i < 8; i += 1) grid[8]![size - 8 + i] = bitAt(7 - i)
}

function maskMatches(maskId: number, r: number, c: number): boolean {
  switch (maskId) {
    case 0: return (r + c) % 2 === 0
    case 1: return r % 2 === 0
    case 2: return c % 3 === 0
    case 3: return (r + c) % 3 === 0
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    default: return false
  }
}

function penaltyLineN1N3(line: readonly boolean[]): number {
  let penalty = 0
  let runColor = line[0]!
  let runLen = 1
  for (let i = 1; i < line.length; i += 1) {
    if (line[i] === runColor) {
      runLen += 1
    } else {
      if (runLen >= 5) penalty += 3 + (runLen - 5)
      runColor = line[i]!
      runLen = 1
    }
  }
  if (runLen >= 5) penalty += 3 + (runLen - 5)

  // N3: 1:1:3:1:1 finder-like ratio preceded or followed by 4 light modules
  const pA = [true, false, true, true, true, false, true, false, false, false, false]
  const pB = [false, false, false, false, true, false, true, true, true, false, true]
  for (let i = 0; i <= line.length - 11; i += 1) {
    let matchA = true
    let matchB = true
    for (let j = 0; j < 11; j += 1) {
      if (line[i + j] !== pA[j]) matchA = false
      if (line[i + j] !== pB[j]) matchB = false
    }
    if (matchA) penalty += 40
    if (matchB) penalty += 40
  }
  return penalty
}

function evaluatePenalty(grid: readonly (readonly boolean[])[]): number {
  const size = grid.length
  let total = 0
  let darkCount = 0

  for (let r = 0; r < size; r += 1) {
    total += penaltyLineN1N3(grid[r]!)
    for (let c = 0; c < size; c += 1) {
      if (grid[r]![c]) darkCount += 1
    }
  }
  for (let c = 0; c < size; c += 1) {
    const col: boolean[] = []
    for (let r = 0; r < size; r += 1) col.push(grid[r]![c]!)
    total += penaltyLineN1N3(col)
  }

  // N2: 2x2 uniform blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = grid[r]![c]
      if (v === grid[r]![c + 1] && v === grid[r + 1]![c] && v === grid[r + 1]![c + 1]) {
        total += 3
      }
    }
  }

  // N4: dark ratio balance
  const pct = (darkCount * 100) / (size * size)
  const prev5 = Math.floor(pct / 5) * 5
  const next5 = prev5 + 5
  total += Math.min(Math.abs(prev5 - 50), Math.abs(next5 - 50)) * 2
  return total
}

export function encodeQrMatrix(payload: string): QrMatrix {
  const bytes = new TextEncoder().encode(payload)
  const spec = pickVersion(bytes.length)
  const size = 17 + 4 * spec.version
  const grid = makeGrid(size)
  const reserved = makeGrid(size)

  // Finder patterns & separators
  placeFinder(grid, reserved, 0, 0)
  placeFinder(grid, reserved, size - 7, 0)
  placeFinder(grid, reserved, 0, size - 7)

  // Timing patterns
  for (let i = 8; i <= size - 9; i += 1) {
    const dark = i % 2 === 0
    grid[6]![i] = dark
    reserved[6]![i] = true
    grid[i]![6] = dark
    reserved[i]![6] = true
  }

  // Alignment patterns (skip corners overlapping finders)
  for (const cr of spec.alignmentCenters) {
    for (const cc of spec.alignmentCenters) {
      const overlapsTopLeft = cr <= 8 && cc <= 8
      const overlapsTopRight = cr <= 8 && cc >= size - 8
      const overlapsBottomLeft = cr >= size - 8 && cc <= 8
      if (!overlapsTopLeft && !overlapsTopRight && !overlapsBottomLeft) {
        placeAlignment(grid, reserved, cr, cc)
      }
    }
  }

  reserveFormatAndVersion(grid, reserved, spec.version)

  const data = buildDataCodewords(bytes, spec)
  const stream = interleaveCodewords(data, spec)

  // Zigzag module placement
  let bitIdx = 0
  let upward = true
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step
      for (const c of [col, col - 1]) {
        if (!reserved[r]![c]) {
          grid[r]![c] = bitIdx < stream.length ? stream[bitIdx] === 1 : false
          bitIdx += 1
        }
      }
    }
    upward = !upward
  }
  if (bitIdx !== stream.length) {
    throw new Error(`QR bit placement mismatch for v${String(spec.version)}: placed=${String(bitIdx)} expected=${String(stream.length)}`)
  }

  // Pick optimal mask across 0..7
  let bestGrid: boolean[][] | null = null
  let bestScore = Number.POSITIVE_INFINITY
  for (let maskId = 0; maskId < 8; maskId += 1) {
    const candidate = grid.map((row, r) => row.map((cell, c) => (
      reserved[r]![c]! ? cell : cell !== maskMatches(maskId, r, c)
    )))
    writeFormatBits(candidate, maskId)
    const score = evaluatePenalty(candidate)
    if (score < bestScore) {
      bestScore = score
      bestGrid = candidate
    }
  }

  return {
    version: spec.version,
    size,
    modules: bestGrid ?? grid,
  }
}

export function encodeQrPathData(matrix: QrMatrix, quiet = 4): { readonly total: number; readonly pathData: string } {
  const parts: string[] = []
  for (let r = 0; r < matrix.size; r += 1) {
    const row = matrix.modules[r]!
    for (let c = 0; c < matrix.size; c += 1) {
      if (row[c]) {
        parts.push(`M${String(c + quiet)},${String(r + quiet)}h1v1h-1z`)
      }
    }
  }
  return { total: matrix.size + quiet * 2, pathData: parts.join('') }
}

export function encodeQrSvg(payload: string): string {
  const matrix = encodeQrMatrix(payload)
  const { total, pathData } = encodeQrPathData(matrix, 4)
  const viewBox = `0 0 ${String(total)} ${String(total)}`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${String(total * 8)}" height="${String(total * 8)}" shape-rendering="crispEdges" role="img" aria-label="QR Code">`
    + `<rect width="${String(total)}" height="${String(total)}" fill="#ffffff"/>`
    + `<path d="${pathData}" fill="#000000"/>`
    + '</svg>'
  )
}
