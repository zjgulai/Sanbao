/**
 * UX-W3-2 (ADR-0638): Monotonic `readSeq` + `AbortController` guard for `readDesktopState`.
 *
 * Ensures an older slow `/.sage/state` response can never overwrite a fresher snapshot or
 * wipe a newer ETag cache when aborted/superseded.
 */
import type { DesktopRead } from './client.js'

export interface StateReadTicket {
  readonly seq: number
  readonly signal: AbortSignal
  readonly etag: string | null
  readonly cachedRaw: string | null
  readonly cachedParsed: DesktopRead | null
}

let latestReadSeq = 0
let activeAbort: AbortController | null = null
let lastStateRaw: string | null = null
let lastStateEtag: string | null = null
let lastStateParsed: DesktopRead | null = null

export function beginStateRead(timeoutMs: number): StateReadTicket {
  if (activeAbort !== null) {
    try { activeAbort.abort() } catch { /* ignore */ }
  }
  const seq = ++latestReadSeq
  const controller = new AbortController()
  activeAbort = controller
  const timeout = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : null
  const signal = timeout !== null && typeof AbortSignal.any === 'function'
    ? AbortSignal.any([controller.signal, timeout])
    : controller.signal
  return {
    seq,
    signal,
    etag: lastStateEtag,
    cachedRaw: lastStateRaw,
    cachedParsed: lastStateParsed,
  }
}

export function isCurrentStateRead(seq: number): boolean {
  return seq === latestReadSeq
}

export function finishStateReadNotModified(seq: number, fallback: DesktopRead | null): DesktopRead {
  if (seq === latestReadSeq && lastStateParsed !== null) return lastStateParsed
  if (lastStateParsed !== null) return lastStateParsed
  return fallback ?? { kind: 'unavailable' }
}

export function commitStateRead(
  seq: number,
  next: { readonly raw: string | null; readonly etag: string | null; readonly parsed: DesktopRead },
): DesktopRead {
  if (seq !== latestReadSeq) {
    return lastStateParsed ?? next.parsed
  }
  lastStateRaw = next.raw
  lastStateEtag = next.etag
  lastStateParsed = next.parsed
  return next.parsed
}

export function failStateRead(seq: number): DesktopRead {
  if (seq !== latestReadSeq) {
    // Superseded request aborted or failed after a newer read started: never wipe newer cache.
    return lastStateParsed ?? { kind: 'unavailable' }
  }
  lastStateRaw = null
  lastStateEtag = null
  lastStateParsed = null
  return { kind: 'unavailable' }
}

export function abortActiveStateRead(): void {
  latestReadSeq += 1
  if (activeAbort !== null) {
    try { activeAbort.abort() } catch { /* ignore */ }
    activeAbort = null
  }
}

export function resetStateReadGuard(): void {
  if (activeAbort !== null) {
    try { activeAbort.abort() } catch { /* ignore */ }
    activeAbort = null
  }
  latestReadSeq += 1
  lastStateRaw = null
  lastStateEtag = null
  lastStateParsed = null
}
