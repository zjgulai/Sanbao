import { isRecord } from '../../../../base/record.js'

/** W8-A: one ordered part inside a turn's stream, as the renderer sees it. Mirrors the wire
 *  `SessionTurnStreamView` — every field is a fact the durable event carried (seq is the log
 *  position; turn/step the model coordinates; null means the event said nothing). */
export type DesktopStreamPart =
  | {
    readonly kind: 'user'
    readonly requestId: string | null
    readonly text: string
    readonly files: readonly { readonly attachmentId: string, readonly name: string, readonly bytes: number }[]
    readonly seq: number
  }
  | {
    readonly kind: 'reasoning'
    readonly turn: number | null
    readonly step: number | null
    readonly text: string
    readonly interrupted: boolean
    readonly seq: number
  }
  | {
    readonly kind: 'text'
    readonly turn: number | null
    readonly step: number | null
    readonly text: string
    readonly interrupted: boolean
    readonly seq: number
  }
  | {
    readonly kind: 'tool'
    readonly callId: string
    readonly name: string
    readonly file: string | null
    readonly turn: number | null
    readonly step: number | null
    readonly state: 'running' | 'done' | 'failed'
    readonly startedAt: number | null
    readonly endedAt: number | null
    readonly added: number | null
    readonly removed: number | null
    readonly hunks: readonly { readonly old: string | null, readonly new: string | null }[]
    readonly resultType: string | null
    readonly resultText: string | null
    readonly link?: { readonly url: string, readonly statusCode: number }
    readonly seq: number
  }

export interface DesktopTurnStream {
  readonly runSeq: number
  readonly turn: number | null
  readonly startedAt: number | null
  readonly endedAt: number | null
  readonly endKind: string | null
  readonly endError: { readonly code: string, readonly message: string } | null
  /** true when the projection's part bound dropped middle parts — the view must say coverage
   *  is partial rather than imply the stream is complete. */
  readonly partsTruncated: boolean
  readonly parts: readonly DesktopStreamPart[]
}

function intOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function parseFiles(raw: unknown): readonly { readonly attachmentId: string, readonly name: string, readonly bytes: number }[] {
  if (!Array.isArray(raw)) return []
  const files: Array<{ attachmentId: string, name: string, bytes: number }> = []
  for (const entry of raw) {
    if (!isRecord(entry)) continue
    if (typeof entry.attachmentId === 'string' && entry.attachmentId !== ''
      && typeof entry.name === 'string' && typeof entry.bytes === 'number') {
      files.push({ attachmentId: entry.attachmentId, name: entry.name, bytes: entry.bytes })
    }
  }
  return files
}

function parseHunks(raw: unknown): readonly { readonly old: string | null, readonly new: string | null }[] {
  if (!Array.isArray(raw)) return []
  const hunks: Array<{ old: string | null, new: string | null }> = []
  for (const entry of raw) {
    if (!isRecord(entry)) continue
    const oldText = typeof entry.old === 'string' ? entry.old : null
    const newText = typeof entry.new === 'string' ? entry.new : null
    if (oldText === null && newText === null) continue
    hunks.push({ old: oldText, new: newText })
  }
  return hunks
}

function parseStreamPart(raw: unknown): DesktopStreamPart | null {
  if (!isRecord(raw) || typeof raw.kind !== 'string') return null
  const seq = intOrNull(raw.seq)
  if (seq === null) return null
  if (raw.kind === 'user') {
    if (typeof raw.text !== 'string') return null
    return {
      kind: 'user', requestId: strOrNull(raw.requestId), text: raw.text,
      files: parseFiles(raw.files), seq,
    }
  }
  if (raw.kind === 'reasoning' || raw.kind === 'text') {
    if (typeof raw.text !== 'string') return null
    return {
      kind: raw.kind, turn: intOrNull(raw.turn), step: intOrNull(raw.step),
      text: raw.text, interrupted: raw.interrupted === true, seq,
    }
  }
  if (raw.kind === 'tool') {
    if (typeof raw.callId !== 'string' || raw.callId === '' || typeof raw.name !== 'string' || raw.name === '') return null
    if (raw.state !== 'running' && raw.state !== 'done' && raw.state !== 'failed') return null
    const link = isRecord(raw.link) && typeof raw.link.url === 'string' && typeof raw.link.statusCode === 'number'
      ? { url: raw.link.url, statusCode: raw.link.statusCode }
      : undefined
    return {
      kind: 'tool', callId: raw.callId, name: raw.name, file: strOrNull(raw.file),
      turn: intOrNull(raw.turn), step: intOrNull(raw.step),
      state: raw.state, startedAt: intOrNull(raw.startedAt), endedAt: intOrNull(raw.endedAt),
      added: intOrNull(raw.added), removed: intOrNull(raw.removed),
      hunks: parseHunks(raw.hunks),
      resultType: strOrNull(raw.resultType), resultText: strOrNull(raw.resultText),
      ...(link === undefined ? {} : { link }),
      seq,
    }
  }
  return null
}

function parseTurnStream(raw: unknown): DesktopTurnStream | null {
  if (!isRecord(raw)) return null
  const runSeq = intOrNull(raw.runSeq)
  if (runSeq === null) return null
  const parts = Array.isArray(raw.parts)
    ? raw.parts.map(parseStreamPart).filter((part): part is DesktopStreamPart => part !== null)
    : []
  const endError = isRecord(raw.endError) && typeof raw.endError.code === 'string' && typeof raw.endError.message === 'string'
    ? { code: raw.endError.code, message: raw.endError.message }
    : null
  return {
    runSeq,
    turn: intOrNull(raw.turn),
    startedAt: intOrNull(raw.startedAt),
    endedAt: intOrNull(raw.endedAt),
    endKind: strOrNull(raw.endKind),
    endError,
    partsTruncated: raw.partsTruncated === true,
    parts,
  }
}

/** Tolerant by contract: the stream is an auxiliary ordering view. Absent or malformed input
 *  degrades to an empty list — the flat transcript remains the complete record, and an empty
 *  list is the renderer's named "no ordered facts" state, never a guessed ordering. */
export function parseDesktopTurns(raw: unknown): readonly DesktopTurnStream[] {
  if (!Array.isArray(raw)) return []
  return raw.map(parseTurnStream).filter((turn): turn is DesktopTurnStream => turn !== null)
}
