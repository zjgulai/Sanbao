/** L1-C (ADR-0323): the draft-custody dispatch step — per-op payload guards, the live
 *  re-verification subset, and the store-result mapping over the family detail. */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import { createDraftCustodyDispatchPort } from '../src/main/matter/draft-custody-dispatch.js'
import type { DraftCustodyIntent } from '../src/appservice/draft-custody-admission.js'
import { buildProductionLibrary } from './support/build-production-library.js'

const STATUS = { state: 'unlocked' as const, drafts: [] }
const CONTEXT = {
  scope: 'request' as const,
  callerBindingRef: 'caller:1',
  sessionRef: 'session:1',
  matterRef: 'matter:1',
  revisionRef: 'revision:1',
  generation: '1',
}

function harness(options: { readonly readContext?: () => unknown } = {}) {
  const create = vi.fn(() => STATUS)
  const update = vi.fn(() => STATUS)
  const reconcile = vi.fn(async () => ({ state: 'settled' as const, matterRef: 'receipt:9' }))
  const commitConversion = vi.fn()
  const noteAttempt = vi.fn()
  const port = createDraftCustodyDispatchPort({
    create: create as never,
    update: update as never,
    reconcile: reconcile as never,
    commitConversion: ({ draftId, correlation, matterRef }) => { commitConversion({ draftId, correlation, matterRef }); return true },
    noteAttempt: ({ draftId, correlation, state }) => { noteAttempt({ draftId, correlation, state }); return true },
    readAttemptCorrelation: () => 'attempt:one',
    recheckIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' } }),
    readContext: (options.readContext ?? (() => ({
      sessionRef: 'session:1',
      matterRef: 'matter:1',
      revisionRef: 'revision:1',
      contextGeneration: 1,
      frameGeneration: 7,
    }))) as never,
    readIdentitySession: (() => ({ sessionRef: 'session:1' })) as never,
    readFrame: (() => ({ generation: 7, ready: true, contaminated: false })) as never,
  })
  const request = (intent: DraftCustodyIntent) => ({
    intent,
    correlation: 'caller:1',
    caller: { bindingRef: 'caller:1' },
    context: CONTEXT,
    candidate: { candidateRef: 'matter:1' },
    identityPolicy: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' },
  })
  return { port, request, create, update, reconcile, commitConversion, noteAttempt }
}

const intent = (operation: string, payload: Readonly<Record<string, unknown>>): DraftCustodyIntent =>
  ({ family: 'draft-custody', requestId: 'fixture-1', operation, candidate: { kind: 'active-session' }, payload }) as DraftCustodyIntent

/** RD-2: `lib/` is gitignored build output. A top-level static import binds whatever bytes were
 *  on disk when the worker started — the assertions could then run against a stale build. Build
 *  first, then import under a per-run cache identity so this module instance is the one just
 *  compiled from `src/main/matter/draft-custody-dispatch.ts`. `@vite-ignore` keeps the specifier a
 *  runtime value; without it Vite rejects the template literal as an unknown variable import. */
async function importCompiledDispatch(): Promise<typeof import('../src/main/matter/draft-custody-dispatch.js')> {
  buildProductionLibrary()
  const cacheIdentity = `${Date.now()}-${process.pid}`
  return await import(/* @vite-ignore */ `../lib/main/matter/draft-custody-dispatch.js?build=${cacheIdentity}`) as typeof import('../src/main/matter/draft-custody-dispatch.js')
}

describe('the draft-custody dispatch step (ADR-0323)', () => {
  it('maps each custody command to its family detail', async () => {
    const h = harness()
    expect(await h.port(h.request(intent('draft.create', { rawInput: '需求' })) as never)).toEqual({
      state: 'receipt',
      receiptRef: 'receipt:draft-create',
      detail: { kind: 'draft-created', status: STATUS },
    })
    expect(h.create).toHaveBeenCalledWith({ rawInput: '需求' })

    expect(await h.port(h.request(intent('draft.update', { draftId: 'draft-1', fields: { goal: 'g' } })) as never))
      .toMatchObject({ state: 'receipt', detail: { kind: 'draft-updated', draftId: 'draft-1' } })
    expect(h.update).toHaveBeenCalledWith({ draftId: 'draft-1', fields: { goal: 'g' } })

    // Reconcile settles through the custodian and writes the receipt back to the draft.
    expect(await h.port(h.request(intent('draft.reconcile', { draftId: 'draft-1' })) as never)).toEqual({
      state: 'receipt',
      receiptRef: 'receipt:draft-reconcile:draft-1',
      detail: { kind: 'draft-reconciled', draftId: 'draft-1', outcome: { state: 'settled', matterRef: 'receipt:9', draftId: 'draft-1' } },
    })
    expect(h.commitConversion).toHaveBeenCalledWith({ draftId: 'draft-1', correlation: 'attempt:one', matterRef: 'receipt:9' })

    // A failed verdict notes the attempt; an unknown verdict notes nothing.
    const failed = harness()
    failed.reconcile.mockResolvedValueOnce({ state: 'failed' as never, code: 'custodian-failed' } as never)
    expect(await failed.port(failed.request(intent('draft.reconcile', { draftId: 'draft-1' })) as never))
      .toMatchObject({ detail: { outcome: { state: 'failed', code: 'custodian-failed' } } })
    expect(failed.noteAttempt).toHaveBeenCalledWith({ draftId: 'draft-1', correlation: 'attempt:one', state: 'failed' })
    expect(failed.commitConversion).not.toHaveBeenCalled()
  })

  it('answers not-dispatched for every malformed payload and an unregistered operation', async () => {
    const h = harness()
    const bad: readonly [string, Readonly<Record<string, unknown>>][] = [
      ['draft.create', { rawInput: '   ' }],
      ['draft.create', { rawInput: 'x'.repeat(16_385) }],
      ['draft.update', { draftId: '' }],
      ['draft.update', { draftId: 'draft-1', fields: { nope: 'x' } }],
      ['draft.update', { draftId: 'draft-1', clarification: 7 }],
      ['draft.update', { draftId: 'draft-1', selectedEntryIds: [7] }],
      ['draft.reconcile', {}],
      ['draft.unknown', {}],
    ]
    for (const [operation, payload] of bad) {
      expect(await h.port(h.request(intent(operation, payload)) as never), operation).toEqual({ state: 'not-dispatched' })
    }
    expect(h.create).not.toHaveBeenCalled()
    expect(h.update).not.toHaveBeenCalled()
  })

  it('re-verifies the live facts and answers not-dispatched before the store on drift', async () => {
    const h = harness({ readContext: () => ({ sessionRef: 'session:1', matterRef: 'matter:other', revisionRef: 'revision:1', contextGeneration: 1, frameGeneration: 7 }) })
    expect(await h.port(h.request(intent('draft.reconcile', { draftId: 'draft-1' })) as never)).toEqual({ state: 'not-dispatched' })
    expect(h.reconcile).not.toHaveBeenCalled()
  })

  it('normalizes a thrown store call to the conservative unknown', async () => {
    const h = harness()
    h.create.mockImplementationOnce(() => { throw new Error('probe') })
    expect(await h.port(h.request(intent('draft.create', { rawInput: 'x' })) as never)).toEqual({ state: 'outcome-unknown' })
  })

  it('does not settle a reconcile after the identity changes during the awaited policy recheck', async () => {
    let resumePolicy!: () => void
    const policyPending = new Promise<void>((resolve) => { resumePolicy = resolve })
    let checkingPolicy!: () => void
    const policyEntered = new Promise<void>((resolve) => { checkingPolicy = resolve })
    let sessionRef = 'session:1'
    const commitConversion = vi.fn()
    const noteAttempt = vi.fn()
    const port = createDraftCustodyDispatchPort({
      create: vi.fn(() => STATUS), update: vi.fn(() => STATUS),       reconcile: vi.fn(async () => ({ state: 'settled' as const, matterRef: 'matter:A' })),
      commitConversion: ({ draftId, correlation, matterRef }) => { commitConversion({ draftId, correlation, matterRef }); return true },
      noteAttempt: ({ draftId, correlation, state }) => { noteAttempt({ draftId, correlation, state }); return true },
      readAttemptCorrelation: () => 'attempt:one',
    recheckIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' } }),
      readContext: () => ({ sessionRef, matterRef: 'matter:1', revisionRef: 'revision:1', contextGeneration: 1, frameGeneration: 7 }),
      readIdentitySession: () => ({ sessionRef }),
      readFrame: () => ({ generation: 7, ready: true, contaminated: false }),
      recheckIdentityPolicy: async () => {
        checkingPolicy()
        await policyPending
        return { state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' } }
      },
    })
    const request = harness().request(intent('draft.reconcile', { draftId: 'draft-1' }))
    const result = port(request as never)
    await policyEntered
    sessionRef = 'session:rotated'
    resumePolicy()
    expect(await result).toEqual({ state: 'not-dispatched' })
    expect(commitConversion).not.toHaveBeenCalled()
    expect(noteAttempt).not.toHaveBeenCalled()
  })

  // B1-T4: this existing probe imports src; the separate lib probe below verifies the
  // compiled artifact. A matching digest alone does not establish which module ran.
  // src:  08176b470cc296b5887998a3fb186a15e8b2f7fb06778637abd5a7600aa4a046
  // lib:  cd28125610143b02badf3a80d32825e623f2fb603d14e92e01a713441a7841de
  // d.ts: f65f369a55bb421ba22975da90e6d90bec1e1b0a6b61a3c4de5cab5eeb98acf1
  it('does not commit or note when the attempt correlation rotates during the reconcile await (no-stale-mutation)', async () => {
    let resumeReconcile!: () => void
    const reconcilePending = new Promise<void>((resolve) => { resumeReconcile = resolve })
    // The correlation starts as 'attempt:original'; mid-flight it rotates to 'attempt:rotated'
    // (simulating a new attempt being opened on the same draft while reconcile is awaited).
    let currentCorrelation = 'attempt:original'
    const commitConversion = vi.fn()
    const noteAttempt = vi.fn()
    const port = createDraftCustodyDispatchPort({
      create: vi.fn(() => STATUS), update: vi.fn(() => STATUS),       reconcile: vi.fn(async () => {
        await reconcilePending
        return { state: 'settled' as const, matterRef: 'matter:race' }
      }),
      commitConversion: ({ draftId, correlation, matterRef }) => { commitConversion({ draftId, correlation, matterRef }); return true },
      noteAttempt: ({ draftId, correlation, state }) => { noteAttempt({ draftId, correlation, state }); return true },
      readAttemptCorrelation: () => currentCorrelation,
      recheckIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' } }),
      readContext: () => ({ sessionRef: 'session:1', matterRef: 'matter:1', revisionRef: 'revision:1', contextGeneration: 1, frameGeneration: 7 }),
      readIdentitySession: () => ({ sessionRef: 'session:1' }),
      readFrame: () => ({ generation: 7, ready: true, contaminated: false }),
    })
    const request = harness().request(intent('draft.reconcile', { draftId: 'draft-race' }))
    const result = port(request as never)
    // Rotate the correlation while reconcile is still awaited.
    currentCorrelation = 'attempt:rotated'
    resumeReconcile()
    expect(await result).toEqual({ state: 'not-dispatched' })
    // The stale answer must not touch the store.
    expect(commitConversion).not.toHaveBeenCalled()
    expect(noteAttempt).not.toHaveBeenCalled()
  })

  it('runs no-stale-mutation against the compiled lib for settled and failed custodian answers', async () => {
    const compiled = await importCompiledDispatch()
    const libFile = new URL('../lib/main/matter/draft-custody-dispatch.js', import.meta.url)
    const libHash = () => createHash('sha256').update(readFileSync(libFile)).digest('hex')
    const before = libHash()
    // RD-2 (2026-10-20): the lib hash alone does not say WHICH source produced those bytes.
    // Record the three facts a reader needs to reproduce this run: the commit the working tree
    // sat on, the source hash, and the compiled hash. `before`/`after` still prove the run did
    // not mutate the artifact; these three prove what the artifact was.
    const srcFile = new URL('../src/main/matter/draft-custody-dispatch.ts', import.meta.url)
    const srcHash = createHash('sha256').update(readFileSync(srcFile)).digest('hex')
    const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      encoding: 'utf8',
    }).trim()
    // `console.info` is captured by the test reporter and never reaches a default run's
    // stdout (verified: the line vanished under the default reporter, appeared only with
    // --reporter=verbose). RD-2's evidence must be readable from the plain command, so this
    // goes to stderr, which the runner passes through.
    process.stderr.write(`RD-2 triple HEAD=${head} src=${srcHash} lib=${before}\n`)

    for (const answer of [
      { state: 'settled' as const, matterRef: 'matter:race' },
      { state: 'failed' as const, code: 'custodian-failed' },
    ]) {
      let resumeReconcile!: () => void
      const reconcilePending = new Promise<void>((resolve) => { resumeReconcile = resolve })
      let enteredReconcile!: () => void
      const reconcileEntered = new Promise<void>((resolve) => { enteredReconcile = resolve })
      let currentCorrelation = 'attempt:original'
      const commitConversion = vi.fn()
      const noteAttempt = vi.fn()
      const port = compiled.createDraftCustodyDispatchPort({
        create: vi.fn(() => STATUS), update: vi.fn(() => STATUS),         reconcile: vi.fn(async () => {
          enteredReconcile()
          await reconcilePending
          return answer
        }),
        commitConversion: ({ draftId, correlation, matterRef }) => { commitConversion({ draftId, correlation, matterRef }); return true },
        noteAttempt: ({ draftId, correlation, state }) => { noteAttempt({ draftId, correlation, state }); return true },
        readAttemptCorrelation: () => currentCorrelation,
        recheckIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' } }),
        readContext: () => ({ sessionRef: 'session:1', matterRef: 'matter:1', revisionRef: 'revision:1', contextGeneration: 1, frameGeneration: 7 }),
        readIdentitySession: () => ({ sessionRef: 'session:1' }),
        readFrame: () => ({ generation: 7, ready: true, contaminated: false }),
      })
      const request = harness().request(intent('draft.reconcile', { draftId: 'draft-race' }))
      const result = port(request)
      await reconcileEntered
      currentCorrelation = 'attempt:rotated'
      resumeReconcile()
      expect(await result).toEqual({ state: 'not-dispatched' })
      expect(commitConversion).not.toHaveBeenCalled()
      expect(noteAttempt).not.toHaveBeenCalled()

      currentCorrelation = 'attempt:original'
      expect(await port(request)).toMatchObject({ state: 'receipt', detail: { outcome: answer } })
      if (answer.state === 'settled') {
        expect(commitConversion).toHaveBeenCalledOnce()
        expect(noteAttempt).not.toHaveBeenCalled()
      } else {
        expect(noteAttempt).toHaveBeenCalledOnce()
        expect(commitConversion).not.toHaveBeenCalled()
      }
    }

    expect(libHash()).toBe(before)
    console.info(`B1-T4 lib/main/matter/draft-custody-dispatch.js SHA-256: ${before}`)
    // The forced build this case needs costs ~4.5 s and may queue behind another worker's
    // build lock; vitest's 5 s default is below that, and a timeout here would read as a
    // product regression instead of a queued build.
  }, 120_000)
})
