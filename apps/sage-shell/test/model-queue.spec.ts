import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { createModelQueue } from '../src/main/session/model-queue.js'

/**
 * Ticket 042 (US-200~202) at the module seam.
 *
 * The acceptance lines: the three states fold from the base's own durable retry records
 * (`llm/retry` / `llm/retry-started`), never from a UI timer; readiness flips only when the log
 * shows recovery; a closed turn without recovery is 结果未知 (verify-only) — not a failure and
 * never a retry affordance; and the store is a pure read, so 排队与重试不重复提交 is structural.
 */

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function harness(options: { readonly sessions?: Record<string, string>, readonly corruptBindings?: boolean } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sage-model-queue-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  const bindingsFile = join(dir, 'sessions', 'bindings.json')
  const sessions = options.sessions ?? { 'matter:1': 'session-1' }
  if (Object.keys(sessions).length > 0) {
    await mkdir(join(dir, 'sessions'), { recursive: true })
    await writeFile(bindingsFile, JSON.stringify(sessions), { mode: 0o600 })
  }
  // A table that exists but cannot be trusted: still JSON, wrong shape. The old nine-way reader
  // skipped the bad entry and answered "no session".
  if (options.corruptBindings === true) {
    await mkdir(join(dir, 'sessions'), { recursive: true })
    await writeFile(bindingsFile, '{"matter:1": 42}', { mode: 0o600 })
  }
  const calls: Array<{ endpoint: string, payload: unknown }> = []
  const pageResponses: unknown[] = []
  const store = createModelQueue({
    callBridge: async (endpoint, payload = []) => {
      calls.push({ endpoint, payload })
      if (endpoint === 'session/page') return pageResponses.shift() ?? page()
      throw new Error(`unexpected endpoint ${endpoint}`)
    },
    bindingsFile,
    now: () => '2026-10-03T12:00:00.000Z',
  })
  return { store, calls, pageResponses, dir }
}

const REF = 'E'.repeat(43)
const event = (seq: number, type: string, data: unknown = {}) => ({ type: 'event', event: { seq, type, data } })
const retry = (overrides: Record<string, unknown> = {}) => ({
  retryId: 'r-1', turn: 2, step: 1, provider: 'deepseek', mode: 'normal', policyKey: 'p',
  retry: 1, maxRetries: 3, delayMs: 2000, failure: { code: 'rate_limited', message: '429' },
  ...overrides,
})
const page = (...records: readonly unknown[]) => {
  const seqs = records.map((record) => (record as { event?: { seq?: number } }).event?.seq ?? -1)
  return { ok: true, result: { records, hasMore: false, resolvedThroughSeq: Math.max(-1, ...seqs), sourceRef: REF } }
}

describe('the model-queue store (ticket 042)', () => {
  it('folds waiting / retrying / ready from the durable retry records — never from a timer', async () => {
    const h = await harness()
    // Waiting: the retry is scheduled, its turn is still open.
    h.pageResponses.push(page(event(1, 'turn/start', { turn: 2 }), event(2, 'llm/retry', retry())))
    const waiting = await h.store.read({ matterRef: 'matter:1' })
    expect(waiting).toMatchObject({ state: 'read', verdict: 'waiting', verifyOnly: false })
    expect(waiting.retries).toEqual([{
      retryId: 'r-1', turn: 2, attempt: 1, maxAttempts: 3, delayMs: 2000,
      provider: 'deepseek', failureCode: 'rate_limited', started: false,
    }])

    // Retrying: the wait succeeded and the attempt restarted (llm/retry-started), no message yet.
    h.pageResponses.push(page(event(1, 'turn/start', { turn: 2 }), event(2, 'llm/retry', retry()), event(3, 'llm/retry-started', { retryId: 'r-1', turn: 2, step: 1, retry: 1 })))
    const retrying = await h.store.read({ matterRef: 'matter:1' })
    expect(retrying).toMatchObject({ state: 'read', verdict: 'retrying', verifyOnly: false })
    expect(retrying.retries[0]?.started).toBe(true)

    // Ready: the stream recovered after the retry (assistant/message in the same turn).
    h.pageResponses.push(page(event(1, 'turn/start', { turn: 2 }), event(2, 'llm/retry', retry()), event(3, 'llm/retry-started', { retryId: 'r-1', turn: 2, step: 1, retry: 1 }), event(4, 'assistant/message', {})))
    const ready = await h.store.read({ matterRef: 'matter:1' })
    expect(ready).toMatchObject({ state: 'read', verdict: 'ready', verifyOnly: false })
  })

  it('a closed turn without recovery is 结果未知, verify-only — not a failure, no retry entry', async () => {
    const h = await harness()
    // Unmatched retry, then the turn closed: the wait ended without the log showing recovery.
    h.pageResponses.push(page(event(1, 'turn/start', { turn: 2 }), event(2, 'llm/retry', retry()), event(3, 'turn/end', { reason: { kind: 'error' } })))
    const unresolved = await h.store.read({ matterRef: 'matter:1' })
    expect(unresolved).toMatchObject({ state: 'read', verdict: 'unknown', verifyOnly: true, reason: 'model-queue-unresolved' })
    // Same rule when the attempt restarted but the turn closed before any progress.
    h.pageResponses.push(page(event(1, 'turn/start', { turn: 2 }), event(2, 'llm/retry', retry()), event(3, 'llm/retry-started', { retryId: 'r-1', turn: 2, step: 1, retry: 1 }), event(4, 'turn/end', { reason: 'completed' })))
    const closed = await h.store.read({ matterRef: 'matter:1' })
    expect(closed).toMatchObject({ verdict: 'unknown', verifyOnly: true })
  })

  it('reads idle when nothing retried, no-session by binding, and is a pure read (排队不重复提交)', async () => {
    const h = await harness()
    h.pageResponses.push(page(event(1, 'turn/start', { turn: 1 }), event(2, 'assistant/message', {}), event(3, 'turn/end', { reason: 'completed' })))
    expect(await h.store.read({ matterRef: 'matter:1' })).toMatchObject({ state: 'read', verdict: 'idle', retries: [] })
    // The whole lifecycle touched exactly one read endpoint — nothing was submitted, retried or written.
    expect(h.calls.map((call) => call.endpoint)).toEqual(['session/page'])
    expect(h.calls[0]?.payload).toEqual([{ sessionId: 'session-1', maxMessages: 200 }])

    expect(await h.store.read({ matterRef: 'matter:never-sent' })).toMatchObject({ state: 'no-session' })
  })

  it('never lets a later run recover an earlier retry (A1b run-bounded evidence)', async () => {
    const h = await harness()
    h.pageResponses.push(page(
      event(1, 'turn/start', { turn: 1 }),
      event(2, 'llm/retry', retry({ retryId: 'r-early', turn: 1 })),
      event(3, 'llm/retry-started', { retryId: 'r-early', turn: 1, step: 1, retry: 1 }),
      event(4, 'turn/end', { turn: 1, reason: { kind: 'error' } }),
      event(5, 'turn/start', { turn: 2 }),
      event(6, 'assistant/message', { turn: 2, message: { content: [{ type: 'text', text: 'later run' }] } }),
    ))
    const read = await h.store.read({ matterRef: 'matter:1' })
    expect(read.verdict).toBe('unknown')
    expect(read.verifyOnly).toBe(true)
    // The retry row itself is still reported with its own run's attempt facts.
    expect(read.retries[0]).toMatchObject({ retryId: 'r-early', turn: 1, started: true })
  })

  it('does not let a recovered previous turn keep reporting ready into the next turn (ADR-0437 D5)', async () => {
    // Measured gap: `recovered` was computed by scanning the whole run window, so turn 2's
    // recovery message kept the verdict at `ready` for as long as that message stayed in the
    // page — including while turn 3 was already running with no retry of its own.
    const h = await harness()
    h.pageResponses.push(page(
      event(1, 'turn/start', { turn: 2 }),
      event(2, 'llm/retry', retry({ retryId: 'r-2', turn: 2 })),
      event(3, 'llm/retry-started', { retryId: 'r-2', turn: 2, step: 1, retry: 1 }),
      event(4, 'assistant/message', { turn: 2, message: { content: [{ type: 'text', text: 'recovered' }] } }),
      event(5, 'turn/end', { turn: 2, reason: { kind: 'completed' } }),
    ))
    expect(await h.store.read({ matterRef: 'matter:1' })).toMatchObject({ verdict: 'ready' })

    // Turn 3 begins in the same run window: no retry of its own.
    h.pageResponses.push(page(
      event(1, 'turn/start', { turn: 2 }),
      event(2, 'llm/retry', retry({ retryId: 'r-2', turn: 2 })),
      event(3, 'llm/retry-started', { retryId: 'r-2', turn: 2, step: 1, retry: 1 }),
      event(4, 'assistant/message', { turn: 2, message: { content: [{ type: 'text', text: 'recovered' }] } }),
      event(5, 'turn/end', { turn: 2, reason: { kind: 'completed' } }),
      event(6, 'turn/start', { turn: 3 }),
    ))
    const nextTurn = await h.store.read({ matterRef: 'matter:1' })
    expect(nextTurn.verdict).not.toBe('ready')
    expect(nextTurn.verdict).toBe('idle')
    // The earlier turn's retry row is still readable history — it is not discarded.
    expect(nextTurn.retries.map((row) => row.retryId)).toContain('r-2')
  })

  it('skips malformed retry rows and keeps a refusal a named unavailable', async () => {
    const h = await harness()
    h.pageResponses.push(page(
      event(1, 'turn/start', { turn: 2 }),
      event(2, 'llm/retry', retry({ retryId: 'r-bad', delayMs: 'soon' })),
      event(3, 'llm/retry', retry({ retryId: 'r-float', delayMs: 482.319 })),
    ))
    const read = await h.store.read({ matterRef: 'matter:1' })
    expect(read.retries).toHaveLength(1)
    expect(read.retries[0]).toMatchObject({ retryId: 'r-float', delayMs: 482 })

    h.pageResponses.push({ ok: false, code: 'bridge-host-not-ready' })
    expect(await h.store.read({ matterRef: 'matter:1' })).toMatchObject({ state: 'unavailable', reason: 'bridge-host-not-ready' })
    h.pageResponses.push({ ok: true, result: { records: 'nope' } })
    expect(await h.store.read({ matterRef: 'matter:1' })).toMatchObject({ state: 'unavailable', reason: 'model-queue-unrecognised' })
  })

  it('an unreadable bindings table is its own answer, and nothing is archived (read-only store)', async () => {
    // The table exists but cannot be trusted: "no session" would be a claim about the SESSION
    // when the truth is a claim about the FILE. And a reader must not write: no .corrupt-* copy.
    const h = await harness({ corruptBindings: true })
    expect(await h.store.read({ matterRef: 'matter:1' }))
      .toEqual({ state: 'unavailable', verdict: 'idle', retries: [], verifyOnly: false, reason: 'session-bindings-unreadable', at: null })
    const { readdirSync } = await import('node:fs')
    expect(readdirSync(join(h.dir, 'sessions')).filter((name) => name.includes('.corrupt-'))).toEqual([])
  })

  it('the unwired production default is a named unavailable, never a fabricated verdict', async () => {
    const service = createUnavailableFirstService(null, {})
    const body = await (await service.readState()).json() as { modelQueue: { state: string, reason: string | null, verdict: string } }
    expect(body.modelQueue).toMatchObject({ state: 'unavailable', verdict: 'idle', reason: 'model-queue-provider-unavailable' })
  })
})
