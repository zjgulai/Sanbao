/**
 * `16.6ms` `rAF` Stream Frame Coalescer, GFM Table Skeleton Stabilizer & `24px` Magnetic Scroll (`SAGE-W3-02`, `ADR-0668`).
 *
 * Batches high-frequency token chunks onto `requestAnimationFrame`, pads in-flight trailing GFM
 * Markdown table rows/separators so columns never jitter horizontally during streaming, and
 * unlocks auto-bottom-scroll immediately when user scrolls up `> 24px` from bottom.
 */

export const STREAM_FRAME_BUDGET_MS = 16.6
export const DEFAULT_SCROLL_UNLOCK_THRESHOLD_PX = 24

export interface StreamCoalescedBatch {
  readonly deltaText: string
  readonly accumulatedText: string
  readonly stabilizedText: string
  readonly chunkCount: number
  readonly frameTimestampMs: number
}

export interface StreamFrameCoalescerOptions {
  readonly onFlush: (batch: StreamCoalescedBatch) => void
  readonly requestFrame?: (callback: (timestamp: number) => void) => number
  readonly cancelFrame?: (handle: number) => void
}

export interface StreamFrameCoalescer {
  pushChunk(chunk: string): void
  flushNow(timestampMs?: number): void
  reset(): void
  dispose(): void
  getAccumulatedText(): string
  getStabilizedText(): string
  hasPendingFrame(): boolean
}

interface ParsedPipeRow {
  readonly cells: readonly string[]
  readonly hasTrailingPipe: boolean
}

function parsePipeRow(line: string): ParsedPipeRow | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('|')) return null
  const hasTrailingPipe = trimmed.length > 1 && /(?<!\\)\|$/u.test(trimmed)
  const inner = trimmed.slice(1, hasTrailingPipe ? -1 : undefined)
  return { cells: inner.split(/(?<!\\)\|/u), hasTrailingPipe }
}

function normalizeSepCell(raw: string): string {
  const t = raw.trim()
  const left = t.startsWith(':')
  const right = t.endsWith(':') && t.length > 1
  if (left && right) return ' :---: '
  if (left) return ' :--- '
  if (right) return ' ---: '
  return ' --- '
}

function isValidCompletedSepCell(raw: string): boolean {
  return /^\s*:?-{3,}:?\s*$/u.test(raw)
}

/**
 * Pads an in-progress trailing GFM pipe table at the end of a Markdown stream to match the header
 * column count. Leaves completed tables, non-table blocks, and fenced code blocks untouched.
 */
export function stabilizeInFlightMarkdownTable(markdown: string): string {
  if (markdown === '' || !markdown.includes('|')) return markdown
  const hasTrailingNewline = markdown.endsWith('\n')
  const rawLines = markdown.split('\n')
  const effectiveLines = hasTrailingNewline ? rawLines.slice(0, -1) : rawLines
  if (effectiveLines.length < 2) return markdown

  let inFence = false
  let fenceMarker = ''
  let lastBlankOutsideFence = -1
  for (let i = 0; i < effectiveLines.length; i += 1) {
    const line = effectiveLines[i]!
    const fenceM = /^\s*(`{3,}|~{3,})/u.exec(line)
    if (fenceM !== null) {
      const marker = fenceM[1]![0]!
      if (!inFence) { inFence = true; fenceMarker = marker }
      else if (marker === fenceMarker) { inFence = false; fenceMarker = '' }
      continue
    }
    if (!inFence && line.trim() === '') lastBlankOutsideFence = i
  }
  if (inFence) return markdown
  if (hasTrailingNewline && lastBlankOutsideFence === effectiveLines.length - 1) return markdown

  const blockStart = lastBlankOutsideFence + 1
  const block = effectiveLines.slice(blockStart)
  if (block.length < 2) return markdown

  let tableStartOffset = -1
  for (let i = 0; i < block.length - 1; i += 1) {
    const h = parsePipeRow(block[i]!)
    const nextTrimmed = block[i + 1]!.trim()
    const isCandidateSep = nextTrimmed.startsWith('|') && /^\|[\s|:-]*$/u.test(nextTrimmed)
      && (nextTrimmed.includes('-') || (i + 1 === block.length - 1 && nextTrimmed === '|'))
    if (h !== null && h.cells.length >= 2 && h.cells.some((c) => c.trim() !== '') && isCandidateSep) {
      tableStartOffset = i
      break
    }
  }
  if (tableStartOffset === -1) return markdown

  const tableLines = block.slice(tableStartOffset)
  const header = parsePipeRow(tableLines[0]!)
  if (header === null || header.cells.length < 2) return markdown
  const headerCols = header.cells.length

  const parsedRows: ParsedPipeRow[] = [header]
  for (let i = 1; i < tableLines.length; i += 1) {
    const parsed = parsePipeRow(tableLines[i]!)
    if (parsed === null) return markdown
    parsedRows.push(parsed)
  }

  let changed = false
  const nextTableLines = [...tableLines]

  const sepRow = parsedRows[1]!
  const sepComplete = sepRow.hasTrailingPipe
    && sepRow.cells.length === headerCols
    && sepRow.cells.every(isValidCompletedSepCell)
  if (!sepComplete) {
    const sepCells: string[] = []
    for (let c = 0; c < headerCols; c += 1) {
      sepCells.push(c < sepRow.cells.length ? normalizeSepCell(sepRow.cells[c]!) : ' --- ')
    }
    nextTableLines[1] = `|${sepCells.join('|')}|`
    changed = true
  }

  for (let r = 2; r < tableLines.length; r += 1) {
    const row = parsedRows[r]!
    if (row.cells.length < headerCols) {
      const cells = row.cells.map((c, idx) => {
        if (idx === 0 && c === '') return '  '
        if (!row.hasTrailingPipe && idx === row.cells.length - 1 && c !== '' && !c.endsWith(' ')) return `${c} `
        return c
      })
      while (cells.length < headerCols) cells.push('  ')
      nextTableLines[r] = `|${cells.join('|')}|`
      changed = true
    } else if (row.cells.length === headerCols && header.hasTrailingPipe && !row.hasTrailingPipe) {
      nextTableLines[r] = `${tableLines[r]!.trimEnd()} |`
      changed = true
    }
  }

  if (!changed) return markdown
  const rebuilt = [
    ...effectiveLines.slice(0, blockStart + tableStartOffset),
    ...nextTableLines,
  ].join('\n')
  return hasTrailingNewline ? `${rebuilt}\n` : rebuilt
}

/**
 * Stabilizes an in-flight Markdown stream for both trailing GFM pipe tables and unclosed fenced
 * code blocks (appends a temporary matching closing fence so layout does not jump mid-stream).
 */
export function stabilizeInFlightMarkdownStream(markdown: string): string {
  const tableStabilized = stabilizeInFlightMarkdownTable(markdown)
  if (tableStabilized === '' || (!tableStabilized.includes('```') && !tableStabilized.includes('~~~'))) {
    return tableStabilized
  }
  const lines = tableStabilized.split('\n')
  let openChar = ''
  let openLen = 0
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!
    const m = /^\s*(`{3,}|~{3,})(.*)$/u.exec(line)
    if (m === null) continue
    const token = m[1]!
    const rest = m[2]!
    if (openChar === '') {
      openChar = token[0]!
      openLen = token.length
    } else if (token[0] === openChar && token.length >= openLen && rest.trim() === '') {
      openChar = ''
      openLen = 0
    }
  }
  if (openChar === '') return tableStabilized
  const closingFence = openChar.repeat(openLen)
  return tableStabilized.endsWith('\n')
    ? `${tableStabilized}${closingFence}`
    : `${tableStabilized}\n${closingFence}`
}

export function createStreamFrameCoalescer(options: StreamFrameCoalescerOptions): StreamFrameCoalescer {
  const useDoubleRaf = options.requestFrame === undefined
    && typeof globalThis.requestAnimationFrame === 'function'
  const reqFrame = options.requestFrame
    ?? (typeof globalThis.requestAnimationFrame === 'function'
      ? (cb: (ts: number) => void) => globalThis.requestAnimationFrame(cb)
      : (cb: (ts: number) => void) => Number(setTimeout(() => cb(Date.now()), Math.round(STREAM_FRAME_BUDGET_MS))))
  const cancelFrame = options.cancelFrame
    ?? (typeof globalThis.cancelAnimationFrame === 'function'
      ? (id: number) => globalThis.cancelAnimationFrame(id)
      : (id: number) => clearTimeout(id))

  let accumulated = ''
  let pendingChunks: string[] = []
  let frameHandle: number | null = null
  let disposed = false

  const flushInternal = (ts: number): void => {
    frameHandle = null
    if (disposed || pendingChunks.length === 0) return
    const deltaText = pendingChunks.join('')
    const chunkCount = pendingChunks.length
    pendingChunks = []
    options.onFlush({
      deltaText,
      accumulatedText: accumulated,
      stabilizedText: stabilizeInFlightMarkdownStream(accumulated),
      chunkCount,
      frameTimestampMs: ts,
    })
  }

  return {
    pushChunk(chunk: string): void {
      if (disposed || chunk === '') return
      accumulated += chunk
      pendingChunks.push(chunk)
      if (frameHandle === null) {
        if (useDoubleRaf) {
          // ~32ms double-rAF coalescing when using native requestAnimationFrame.
          frameHandle = reqFrame(() => {
            if (disposed) { frameHandle = null; return }
            frameHandle = reqFrame((ts) => flushInternal(ts))
          })
        } else {
          frameHandle = reqFrame((ts) => flushInternal(ts))
        }
      }
    },
    flushNow(timestampMs = Date.now()): void {
      if (frameHandle !== null) { cancelFrame(frameHandle); frameHandle = null }
      flushInternal(timestampMs)
    },
    reset(): void {
      if (frameHandle !== null) { cancelFrame(frameHandle); frameHandle = null }
      accumulated = ''
      pendingChunks = []
    },
    dispose(): void {
      if (frameHandle !== null) { cancelFrame(frameHandle); frameHandle = null }
      pendingChunks = []
      disposed = true
    },
    getAccumulatedText: () => accumulated,
    getStabilizedText: () => stabilizeInFlightMarkdownStream(accumulated),
    hasPendingFrame: () => frameHandle !== null,
  }
}

export interface ScrollViewportMetrics {
  readonly scrollTop: number
  readonly scrollHeight: number
  readonly clientHeight: number
}

export interface MagneticScrollController {
  onUserScroll(metrics: ScrollViewportMetrics): boolean
  isLocked(): boolean
  distanceFromBottom(metrics: ScrollViewportMetrics): number
  scrollToBottomIfLocked(viewport: { scrollTop: number; readonly scrollHeight: number; readonly clientHeight: number }): boolean
  lock(): void
  unlock(): void
}

export function createMagneticScrollController(options?: {
  readonly unlockThresholdPx?: number
}): MagneticScrollController {
  const threshold = Math.max(0, options?.unlockThresholdPx ?? DEFAULT_SCROLL_UNLOCK_THRESHOLD_PX)
  let locked = true

  const distance = (m: ScrollViewportMetrics): number =>
    Math.max(0, m.scrollHeight - m.scrollTop - m.clientHeight)

  return {
    onUserScroll(metrics: ScrollViewportMetrics): boolean {
      locked = distance(metrics) <= threshold
      return locked
    },
    isLocked: () => locked,
    distanceFromBottom: distance,
    scrollToBottomIfLocked(viewport): boolean {
      if (!locked) return false
      viewport.scrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
      return true
    },
    lock(): void { locked = true },
    unlock(): void { locked = false },
  }
}
