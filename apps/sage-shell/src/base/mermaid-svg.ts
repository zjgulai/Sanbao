/**
 * Zero-dependency, zero-CDN offline Mermaid diagram parser and geometric SVG layout engine.
 *
 * Used both by Electron main artifact preview (`renderSafeMarkdownHtml`) and the React renderer
 * (`MarkdownText`) from one shared layout AST so CSP stays locked down (`default-src 'none'`).
 */

export type FlowchartDirection = 'TD' | 'TB' | 'BT' | 'LR' | 'RL'
export type FlowchartNodeShape = 'rect' | 'round' | 'stadium' | 'circle' | 'diamond'

export interface PositionedFlowNode {
  readonly id: string
  readonly label: string
  readonly shape: FlowchartNodeShape
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface PositionedFlowEdge {
  readonly from: string
  readonly to: string
  readonly label: string
  readonly dashed: boolean
  readonly thick: boolean
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
  readonly labelX: number
  readonly labelY: number
}

export interface FlowchartDiagramLayout {
  readonly kind: 'flowchart'
  readonly direction: FlowchartDirection
  readonly width: number
  readonly height: number
  readonly nodes: readonly PositionedFlowNode[]
  readonly edges: readonly PositionedFlowEdge[]
}

export interface SequenceParticipant {
  readonly id: string
  readonly label: string
  readonly x: number
}

export interface SequenceMessageItem {
  readonly kind: 'message'
  readonly from: string
  readonly to: string
  readonly label: string
  readonly dashed: boolean
  readonly x1: number
  readonly x2: number
  readonly y: number
}

export interface SequenceNoteItem {
  readonly kind: 'note'
  readonly text: string
  readonly x: number
  readonly y: number
  readonly width: number
}

export interface SequenceDiagramLayout {
  readonly kind: 'sequence'
  readonly width: number
  readonly height: number
  readonly lifelineBottomY: number
  readonly participants: readonly SequenceParticipant[]
  readonly items: readonly (SequenceMessageItem | SequenceNoteItem)[]
}

export type MermaidDiagramLayout = FlowchartDiagramLayout | SequenceDiagramLayout

const MAX_DIAGRAM_LINES = 200
const MAX_DIAGRAM_CHARS = 32_768

export function escapeSvgText(text: string): string {
  return text
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;')
}

function approxTextWidth(text: string): number {
  let width = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    width += code > 0xff ? 13.2 : 7.6
  }
  return width
}

function stripOuterQuotes(raw: string): string {
  const trimmed = raw.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

const NODE_ID_SOURCE = String.raw`[\p{L}\p{N}_.-]+`
const QUOTED_OR = (negated: string): string => String.raw`(?:"[^"]*"|'[^']*'|${negated})+`
const STADIUM_CONTENT = QUOTED_OR(String.raw`[^\[\]"']`)
const CIRCLE_CONTENT = QUOTED_OR(String.raw`[^()"']`)
const ROUND_CONTENT = QUOTED_OR(String.raw`[^()"']`)
const DIAMOND_CONTENT = QUOTED_OR(String.raw`[^\{\}"']`)
const RECT_CONTENT = QUOTED_OR(String.raw`[^\[\]"']`)
const NODE_SHAPE_SOURCE = [
  String.raw`\(\[${STADIUM_CONTENT}\]\)`,
  String.raw`\(\(${CIRCLE_CONTENT}\)\)`,
  String.raw`\[${RECT_CONTENT}\]`,
  String.raw`\{${DIAMOND_CONTENT}\}`,
  String.raw`\(${ROUND_CONTENT}\)`,
].join('|')
const NODE_TOKEN_SOURCE = String.raw`${NODE_ID_SOURCE}(?:${NODE_SHAPE_SOURCE})?`
const EDGE_OP_SOURCE = String.raw`(?:-\.+->|--+>|==+>)(?:\s*\|[^|]*\|)?|--\s+[^|>\n]+?\s+-->`
const CHAIN_STEP_RE = new RegExp(String.raw`^(${NODE_TOKEN_SOURCE})\s*(${EDGE_OP_SOURCE})\s*(.+)$`, 'u')
const BARE_NODE_RE = new RegExp(String.raw`^(${NODE_ID_SOURCE})$`, 'u')
const NODE_TOKEN_PATTERNS: readonly { readonly re: RegExp; readonly shape: FlowchartNodeShape }[] = [
  { re: new RegExp(String.raw`^(${NODE_ID_SOURCE})\(\[(${STADIUM_CONTENT})\]\)$`, 'u'), shape: 'stadium' },
  { re: new RegExp(String.raw`^(${NODE_ID_SOURCE})\(\((${CIRCLE_CONTENT})\)\)$`, 'u'), shape: 'circle' },
  { re: new RegExp(String.raw`^(${NODE_ID_SOURCE})\((${ROUND_CONTENT})\)$`, 'u'), shape: 'round' },
  { re: new RegExp(String.raw`^(${NODE_ID_SOURCE})\{(${DIAMOND_CONTENT})\}$`, 'u'), shape: 'diamond' },
  { re: new RegExp(String.raw`^(${NODE_ID_SOURCE})\[(${RECT_CONTENT})\]$`, 'u'), shape: 'rect' },
]

function parseNodeToken(token: string): { readonly id: string; readonly label?: string; readonly shape?: FlowchartNodeShape } | null {
  const clean = token.trim().replace(/;$/u, '').trim()
  if (clean === '') return null

  for (const p of NODE_TOKEN_PATTERNS) {
    const m = p.re.exec(clean)
    if (m !== null) {
      return { id: m[1]!, label: stripOuterQuotes(m[2]!).slice(0, 64), shape: p.shape }
    }
  }
  const bare = BARE_NODE_RE.exec(clean)
  if (bare !== null) return { id: bare[1]! }
  return null
}

function parseFlowchart(lines: readonly string[]): FlowchartDiagramLayout | null {
  const header = /^(?:flowchart|graph)(?:\s+(TD|TB|BT|LR|RL))?\s*;?\s*$/iu.exec(lines[0]!.trim())
  if (header === null) return null
  const direction = ((header[1] ?? 'TD').toUpperCase()) as FlowchartDirection

  const nodeMap = new Map<string, { id: string; label: string; shape: FlowchartNodeShape; order: number }>()
  const rawEdges: Array<{ readonly from: string; readonly to: string; readonly label: string; readonly dashed: boolean; readonly thick: boolean }> = []

  const upsertNode = (tok: string): string | null => {
    const parsed = parseNodeToken(tok)
    if (parsed === null) return null
    const existing = nodeMap.get(parsed.id)
    if (existing === undefined) {
      nodeMap.set(parsed.id, {
        id: parsed.id,
        label: parsed.label ?? parsed.id,
        shape: parsed.shape ?? 'rect',
        order: nodeMap.size,
      })
    } else {
      if (parsed.label !== undefined) existing.label = parsed.label
      if (parsed.shape !== undefined) existing.shape = parsed.shape
    }
    return parsed.id
  }

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i]!.trim().replace(/;$/u, '').trim()
    if (line === '' || line.startsWith('%%') || /^(?:subgraph|end|classDef|class|style|linkStyle|click)\b/iu.test(line)) {
      continue
    }

    // Split chained edges like `A[One] -->|go| B(Two) -.-> C` left-to-right.
    let remaining = line
    let matchedEdge = false
    while (true) {
      const m = CHAIN_STEP_RE.exec(remaining)
      if (m === null) break
      const leftTok = m[1]!
      const op = m[2]!
      const rightRest = m[3]!
      // Check if rightRest itself starts another chained edge token.
      const nextStep = CHAIN_STEP_RE.exec(rightRest)
      const rightTok = nextStep !== null ? nextStep[1]! : rightRest

      const fromId = upsertNode(leftTok)
      const toId = upsertNode(rightTok)
      if (fromId === null || toId === null) break
      matchedEdge = true

      const pipeLabel = /\|([^|]*)\|\s*$/u.exec(op)?.[1]
      const inlineLabel = /^--\s+([\s\S]+?)\s+-->$/u.exec(op)?.[1]
      const label = stripOuterQuotes(pipeLabel ?? inlineLabel ?? '').slice(0, 40)
      rawEdges.push({
        from: fromId,
        to: toId,
        label,
        dashed: op.includes('.'),
        thick: op.startsWith('=='),
      })

      if (nextStep === null) break
      remaining = rightRest
    }

    if (!matchedEdge) {
      upsertNode(line)
    }
  }

  if (nodeMap.size === 0) return null

  const adj = new Map<string, string[]>()
  const inDegree = new Map<string, number>()
  for (const id of nodeMap.keys()) {
    adj.set(id, [])
    inDegree.set(id, 0)
  }
  for (const edge of rawEdges) {
    adj.get(edge.from)!.push(edge.to)
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1)
  }

  const rank = new Map<string, number>()
  const queue: string[] = []
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) {
      rank.set(id, 0)
      queue.push(id)
    }
  }
  if (queue.length === 0) {
    const first = [...nodeMap.keys()][0]!
    rank.set(first, 0)
    queue.push(first)
  }

  const visited = new Set<string>(queue)
  while (queue.length > 0) {
    const curr = queue.shift()!
    const nextRank = (rank.get(curr) ?? 0) + 1
    for (const nxt of adj.get(curr) ?? []) {
      const prevRank = rank.get(nxt) ?? 0
      if (nextRank > prevRank && nextRank <= nodeMap.size + 2) {
        rank.set(nxt, nextRank)
      }
      if (!visited.has(nxt)) {
        visited.add(nxt)
        queue.push(nxt)
      }
    }
  }
  for (const id of nodeMap.keys()) {
    if (!rank.has(id)) rank.set(id, 0)
  }

  const maxRank = Math.max(0, ...rank.values())
  const layers = new Map<number, typeof nodeMap extends Map<string, infer V> ? V[] : never>()
  for (const node of [...nodeMap.values()].sort((a, b) => a.order - b.order)) {
    const rawR = rank.get(node.id) ?? 0
    const r = direction === 'BT' || direction === 'RL' ? maxRank - rawR : rawR
    const list = layers.get(r) ?? []
    list.push(node)
    layers.set(r, list)
  }

  const horizontal = direction === 'LR' || direction === 'RL'
  const padX = 24
  const padY = 24
  const gapMain = horizontal ? 72 : 56
  const gapCross = 36
  const nodeHeight = 40

  const sized = new Map<string, { w: number; h: number }>()
  for (const node of nodeMap.values()) {
    const textW = approxTextWidth(node.label)
    const w = Math.max(
      96,
      Math.min(640, Math.round(node.shape === 'diamond' ? textW * 1.55 + 52 : textW + 36)),
    )
    const h = node.shape === 'diamond' ? 56 : nodeHeight
    sized.set(node.id, { w, h })
  }

  const sortedRanks = [...layers.keys()].sort((a, b) => a - b)
  const crossExtentByLayer = new Map<number, number>()
  let maxCrossExtent = 0
  for (const r of sortedRanks) {
    const row = layers.get(r)!
    const ext = row.reduce((sum, n, idx) => {
      const dim = sized.get(n.id)!
      return sum + (horizontal ? dim.h : dim.w) + (idx > 0 ? gapCross : 0)
    }, 0)
    crossExtentByLayer.set(r, ext)
    if (ext > maxCrossExtent) maxCrossExtent = ext
  }

  const positionedById = new Map<string, PositionedFlowNode>()
  let mainCursor = horizontal ? padX : padY
  let maxWidth = 0
  let maxHeight = 0

  for (const r of sortedRanks) {
    const row = layers.get(r)!
    const layerMainMax = Math.max(...row.map((n) => (horizontal ? sized.get(n.id)!.w : sized.get(n.id)!.h)))
    const layerCross = crossExtentByLayer.get(r) ?? 0
    let crossCursor = (horizontal ? padY : padX) + Math.max(0, Math.floor((maxCrossExtent - layerCross) / 2))

    for (const node of row) {
      const dim = sized.get(node.id)!
      const x = horizontal ? mainCursor + Math.floor((layerMainMax - dim.w) / 2) : crossCursor
      const y = horizontal ? crossCursor : mainCursor + Math.floor((layerMainMax - dim.h) / 2)
      positionedById.set(node.id, {
        id: node.id,
        label: node.label,
        shape: node.shape,
        x,
        y,
        width: dim.w,
        height: dim.h,
      })
      crossCursor += (horizontal ? dim.h : dim.w) + gapCross
      maxWidth = Math.max(maxWidth, x + dim.w)
      maxHeight = Math.max(maxHeight, y + dim.h)
    }
    mainCursor += layerMainMax + gapMain
  }

  const positionedEdges: PositionedFlowEdge[] = []
  for (const e of rawEdges) {
    const src = positionedById.get(e.from)
    const dst = positionedById.get(e.to)
    if (src === undefined || dst === undefined) continue
    let x1: number
    let y1: number
    let x2: number
    let y2: number
    if (horizontal) {
      const forward = dst.x >= src.x
      x1 = forward ? src.x + src.width : src.x
      y1 = src.y + src.height / 2
      x2 = forward ? dst.x : dst.x + dst.width
      y2 = dst.y + dst.height / 2
    } else {
      const down = dst.y >= src.y
      x1 = src.x + src.width / 2
      y1 = down ? src.y + src.height : src.y
      x2 = dst.x + dst.width / 2
      y2 = down ? dst.y : dst.y + dst.height
    }
    positionedEdges.push({
      from: e.from,
      to: e.to,
      label: e.label,
      dashed: e.dashed,
      thick: e.thick,
      x1,
      y1,
      x2,
      y2,
      labelX: Math.round((x1 + x2) / 2),
      labelY: Math.round((y1 + y2) / 2) - 4,
    })
  }

  return {
    kind: 'flowchart',
    direction,
    width: Math.max(240, maxWidth + padX),
    height: Math.max(120, maxHeight + padY),
    nodes: [...positionedById.values()],
    edges: positionedEdges,
  }
}

function parseSequence(lines: readonly string[]): SequenceDiagramLayout | null {
  if (!/^sequenceDiagram\b/iu.test(lines[0]!.trim())) return null
  const participants = new Map<string, string>()
  const events: Array<
    | { readonly kind: 'message'; readonly from: string; readonly to: string; readonly label: string; readonly dashed: boolean }
    | { readonly kind: 'note'; readonly anchorId: string; readonly text: string }
  > = []

  const ensureP = (id: string, label?: string): void => {
    const cleanId = id.trim()
    if (cleanId === '') return
    if (!participants.has(cleanId)) {
      participants.set(cleanId, stripOuterQuotes(label ?? cleanId).slice(0, 32))
    } else if (label !== undefined) {
      participants.set(cleanId, stripOuterQuotes(label).slice(0, 32))
    }
  }

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i]!.trim()
    if (line === '' || line.startsWith('%%') || /^(?:autonumber|activate|deactivate|loop|alt|else|opt|end)\b/iu.test(line)) {
      continue
    }
    const pMatch = new RegExp(String.raw`^(?:participant|actor)\s+(${NODE_ID_SOURCE})(?:\s+as\s+(.+))?$`, 'iu').exec(line)
    if (pMatch !== null) {
      ensureP(pMatch[1]!, pMatch[2])
      continue
    }
    const noteMatch = new RegExp(String.raw`^Note\s+(?:right\s+of|left\s+of|over)\s+(${NODE_ID_SOURCE})(?:,${NODE_ID_SOURCE})?\s*:\s*(.+)$`, 'iu').exec(line)
    if (noteMatch !== null) {
      ensureP(noteMatch[1]!)
      events.push({ kind: 'note', anchorId: noteMatch[1]!, text: stripOuterQuotes(noteMatch[2]!).slice(0, 64) })
      continue
    }
    const SEQ_ACTOR_SOURCE = String.raw`[\p{L}\p{N}_.]+(?:-[\p{L}\p{N}_.]+)*`
    const msgMatch = new RegExp(String.raw`^(${SEQ_ACTOR_SOURCE})\s*(-->>|->>|-->|->)\s*(${SEQ_ACTOR_SOURCE})\s*:\s*(.*)$`, 'u').exec(line)
    if (msgMatch !== null) {
      const from = msgMatch[1]!
      const arrow = msgMatch[2]!
      const to = msgMatch[3]!
      const label = stripOuterQuotes(msgMatch[4]!).slice(0, 64)
      ensureP(from)
      ensureP(to)
      events.push({ kind: 'message', from, to, label, dashed: arrow.startsWith('--') })
    }
  }

  if (participants.size === 0) return null

  const colWidth = 150
  const padX = 24
  const topY = 20
  const boxHeight = 32
  const participantList: SequenceParticipant[] = []
  const xById = new Map<string, number>()

  let idx = 0
  for (const [id, label] of participants.entries()) {
    const x = padX + Math.round(colWidth / 2) + idx * colWidth
    participantList.push({ id, label, x })
    xById.set(id, x)
    idx += 1
  }

  let yCursor = topY + boxHeight + 28
  const items: Array<SequenceMessageItem | SequenceNoteItem> = []
  for (const ev of events) {
    if (ev.kind === 'message') {
      const x1 = xById.get(ev.from)
      const x2 = xById.get(ev.to)
      if (x1 === undefined || x2 === undefined) continue
      items.push({ kind: 'message', from: ev.from, to: ev.to, label: ev.label, dashed: ev.dashed, x1, x2, y: yCursor })
      yCursor += 38
    } else {
      const ax = xById.get(ev.anchorId)
      if (ax === undefined) continue
      const width = Math.max(96, Math.min(200, Math.round(approxTextWidth(ev.text) + 20)))
      items.push({ kind: 'note', text: ev.text, x: Math.max(12, ax - Math.round(width / 2)), y: yCursor - 14, width })
      yCursor += 34
    }
  }

  const lifelineBottomY = yCursor + 12
  return {
    kind: 'sequence',
    width: Math.max(260, padX * 2 + participantList.length * colWidth),
    height: lifelineBottomY + 20,
    lifelineBottomY,
    participants: participantList,
    items,
  }
}

export function parseMermaidDiagram(raw: string): MermaidDiagramLayout | null {
  if (typeof raw !== 'string' || raw.length > MAX_DIAGRAM_CHARS) return null
  const lines = raw.replace(/\r\n?/gu, '\n').split('\n').filter((l) => l.trim() !== '')
  if (lines.length === 0 || lines.length > MAX_DIAGRAM_LINES) return null
  return parseFlowchart(lines) ?? parseSequence(lines)
}

function arrowHeadPoints(x1: number, y1: number, x2: number, y2: number): string {
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const size = 7
  const p1x = (x2 - size * Math.cos(angle - Math.PI / 6)).toFixed(1)
  const p1y = (y2 - size * Math.sin(angle - Math.PI / 6)).toFixed(1)
  const p2x = (x2 - size * Math.cos(angle + Math.PI / 6)).toFixed(1)
  const p2y = (y2 - size * Math.sin(angle + Math.PI / 6)).toFixed(1)
  return `${x2.toFixed(1)},${y2.toFixed(1)} ${p1x},${p1y} ${p2x},${p2y}`
}

export function renderMermaidSvgString(raw: string): string | null {
  const layout = parseMermaidDiagram(raw)
  if (layout === null) return null

  const parts: string[] = [
    `<svg class="sage-mermaid-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(layout.width)} ${String(layout.height)}" width="100%" style="max-width:${String(layout.width)}px;height:auto;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:12px;">`,
  ]

  if (layout.kind === 'flowchart') {
    for (const edge of layout.edges) {
      const dash = edge.dashed ? ' stroke-dasharray="4 3"' : ''
      const sw = edge.thick ? '2.2' : '1.4'
      parts.push(`<line x1="${String(edge.x1)}" y1="${String(edge.y1)}" x2="${String(edge.x2)}" y2="${String(edge.y2)}" stroke="currentColor" stroke-opacity="0.72" stroke-width="${sw}"${dash}/>`)
      parts.push(`<polygon points="${arrowHeadPoints(edge.x1, edge.y1, edge.x2, edge.y2)}" fill="currentColor" fill-opacity="0.82"/>`)
      if (edge.label !== '') {
        parts.push(`<text x="${String(edge.labelX)}" y="${String(edge.labelY)}" text-anchor="middle" fill="currentColor" fill-opacity="0.85" font-size="11">${escapeSvgText(edge.label)}</text>`)
      }
    }
    for (const node of layout.nodes) {
      const cx = node.x + node.width / 2
      const cy = node.y + node.height / 2
      if (node.shape === 'diamond') {
        const pts = `${String(cx)},${String(node.y)} ${String(node.x + node.width)},${String(cy)} ${String(cx)},${String(node.y + node.height)} ${String(node.x)},${String(cy)}`
        parts.push(`<polygon points="${pts}" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.65" stroke-width="1.4"/>`)
      } else {
        const rx = node.shape === 'circle' ? node.height / 2 : node.shape === 'stadium' ? node.height / 2 : node.shape === 'round' ? 10 : 5
        parts.push(`<rect x="${String(node.x)}" y="${String(node.y)}" width="${String(node.width)}" height="${String(node.height)}" rx="${String(rx)}" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.65" stroke-width="1.4"/>`)
      }
      parts.push(`<text x="${String(cx)}" y="${String(cy + 4)}" text-anchor="middle" fill="currentColor" font-weight="500">${escapeSvgText(node.label)}</text>`)
    }
  } else {
    for (const p of layout.participants) {
      parts.push(`<rect x="${String(p.x - 56)}" y="20" width="112" height="32" rx="6" fill="currentColor" fill-opacity="0.07" stroke="currentColor" stroke-opacity="0.65" stroke-width="1.4"/>`)
      parts.push(`<text x="${String(p.x)}" y="40" text-anchor="middle" fill="currentColor" font-weight="600">${escapeSvgText(p.label)}</text>`)
      parts.push(`<line x1="${String(p.x)}" y1="52" x2="${String(p.x)}" y2="${String(layout.lifelineBottomY)}" stroke="currentColor" stroke-opacity="0.35" stroke-dasharray="4 3"/>`)
    }
    for (const item of layout.items) {
      if (item.kind === 'message') {
        const dash = item.dashed ? ' stroke-dasharray="4 3"' : ''
        parts.push(`<line x1="${String(item.x1)}" y1="${String(item.y)}" x2="${String(item.x2)}" y2="${String(item.y)}" stroke="currentColor" stroke-opacity="0.8" stroke-width="1.4"${dash}/>`)
        parts.push(`<polygon points="${arrowHeadPoints(item.x1, item.y, item.x2, item.y)}" fill="currentColor"/>`)
        if (item.label !== '') {
          const midX = Math.round((item.x1 + item.x2) / 2)
          parts.push(`<text x="${String(midX)}" y="${String(item.y - 6)}" text-anchor="middle" fill="currentColor" font-size="11">${escapeSvgText(item.label)}</text>`)
        }
      } else {
        parts.push(`<rect x="${String(item.x)}" y="${String(item.y)}" width="${String(item.width)}" height="24" rx="4" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-opacity="0.45"/>`)
        parts.push(`<text x="${String(item.x + item.width / 2)}" y="${String(item.y + 16)}" text-anchor="middle" fill="currentColor" font-size="11">${escapeSvgText(item.text)}</text>`)
      }
    }
  }

  parts.push('</svg>')
  return parts.join('')
}
