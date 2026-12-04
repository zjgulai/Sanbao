/**
 * A06 (ADR-0493 D17): split one imported document into knowledge-sized chunks.
 *
 * The ticket asks for 256–1024 tokens with 10–20% overlap. There is no tokenizer in this process,
 * so the bound is expressed in characters — the conservative Chinese reading of a token. A chunk
 * targets ~600 characters, never exceeds 1200, and carries the previous chunk's tail (~100 chars,
 * ~17%) so a sentence cut at a boundary is still findable from either side.
 *
 * Blocks are markdown paragraphs (`\n\n`). A block longer than the cap is cut at the last sentence
 * or line break, never mid-way when a boundary exists in the second half of the window.
 */

const DEFAULT_TARGET_CHARS = 600
const DEFAULT_MAX_CHARS = 1200
const DEFAULT_OVERLAP_CHARS = 100

const BOUNDARY = ['。', '！', '？', '；', '\n', '. ', '! ', '? ']

function hardSplit(block: string, max: number): string[] {
  if (block.length <= max) return [block]
  const pieces: string[] = []
  let rest = block
  while (rest.length > max) {
    const window = rest.slice(0, max)
    let cut = -1
    for (const mark of BOUNDARY) {
      const at = window.lastIndexOf(mark)
      if (at > cut) cut = at + mark.length
    }
    const at = cut >= max / 2 ? cut : max
    pieces.push(rest.slice(0, at).trim())
    rest = rest.slice(at)
  }
  if (rest.trim() !== '') pieces.push(rest.trim())
  return pieces.filter((piece) => piece !== '')
}

export function chunkKnowledgeText(
  text: string,
  options: { readonly target?: number; readonly max?: number; readonly overlap?: number; readonly contextHeader?: string } = {},
): string[] {
  const target = options.target ?? DEFAULT_TARGET_CHARS
  const max = options.max ?? DEFAULT_MAX_CHARS
  const overlap = options.overlap ?? DEFAULT_OVERLAP_CHARS
  const normalized = text.replace(/\r\n?/gu, '\n').trim()
  if (normalized === '') return []
  const prefix = options.contextHeader !== undefined && options.contextHeader.trim() !== ''
    ? `${options.contextHeader.trim()}\n`
    : ''
  const blocks = normalized
    .split(/\n{2,}/u)
    .map((block) => block.trim())
    .filter((block) => block !== '')
    .flatMap((block) => hardSplit(block, max))

  const chunks: string[] = []
  let current = ''
  for (const block of blocks) {
    const candidate = current === '' ? block : `${current}\n\n${block}`
    if (current === '' || candidate.length <= target) {
      current = candidate
      continue
    }
    chunks.push(`${prefix}${current}`)
    const carry = current.slice(-overlap).trim()
    const carried = carry === '' ? block : `${carry}\n\n${block}`
    current = carried.length <= max ? carried : block
  }
  if (current.trim() !== '') chunks.push(`${prefix}${current}`)
  return chunks
}

/** A20: CSV-aware chunker — preserves the header row on every bounded row group so tabular values stay paired with column names. */
export function chunkCsvKnowledgeText(csvText: string, fileName: string, maxChars = DEFAULT_MAX_CHARS): string[] {
  const lines = csvText.replace(/\r\n?/gu, '\n').split('\n').map((l) => l.trim()).filter((l) => l !== '')
  if (lines.length === 0) return []
  const header = lines[0]!
  const prefix = `【表格：${fileName}｜表头：${header}】`
  if (lines.length === 1) return [prefix]
  const chunks: string[] = []
  let rows: string[] = []
  let currentLen = prefix.length
  for (const row of lines.slice(1)) {
    const clipped = row.length > maxChars - prefix.length - 4 ? row.slice(0, Math.max(80, maxChars - prefix.length - 4)) : row
    if (rows.length > 0 && currentLen + clipped.length + 1 > maxChars) {
      chunks.push(`${prefix}\n${rows.join('\n')}`)
      rows = []
      currentLen = prefix.length
    }
    rows.push(clipped)
    currentLen += clipped.length + 1
  }
  if (rows.length > 0) chunks.push(`${prefix}\n${rows.join('\n')}`)
  return chunks
}
