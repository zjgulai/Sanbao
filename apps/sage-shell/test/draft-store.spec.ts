import { randomBytes } from 'node:crypto'
import { readdirSync, statSync, writeFileSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import { createDraftStore, type DraftStore } from '../src/main/matter/draft-store.js'
import { createUnavailableFirstService, PRODUCTION_FAIL_CLOSED_PORTS } from '../src/appservice/composition.js'
import { draftCustodyTestPorts } from './support/draft-custody-ports.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { withProjectionReadTestAdmission } from './support/projection-read-test-runner.js'

/**
 * Ticket 002, the draft half (US-004/007/009/010/011).
 *
 * The acceptance lines that live here: a fresh draft never has its fields auto-filled from the
 * organized input, an incomplete draft cannot be converted, a converted draft never reaches the
 * custody side twice, only selected history fragments travel, and while signed out nothing is
 * read or written at all.
 */

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function freshStore(): Promise<{ store: DraftStore, dir: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'sage-draft-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  let counter = 0
  const store = createDraftStore({
    draftsDir: dir,
    now: () => new Date(1_700_000_000_000 + counter * 1000).toISOString(),
    nextId: () => `id-${String(++counter)}`,
    randomKey: () => randomBytes(32),
  })
  return { store, dir }
}

describe('a fresh draft carries the input as history and fills nothing', () => {
  it('creates an editing draft whose fields are empty even though the input was organized text', async () => {
    const { store } = await freshStore()
    const gate = store.create('帮我把季度复盘整理成对外的交付说明', true)
    expect(gate?.state).toBe('ready')
    const draft = gate?.state === 'ready' ? gate.drafts[0] : undefined
    expect(draft?.status).toBe('editing')
    expect(draft?.matterRef).toBeNull()
    // US-010: the organized result never auto-writes the delivery or responsibility fields.
    expect(draft?.fields).toEqual({ goal: '', deliverable: '', responsibility: '', projectRef: '' })
    expect(draft?.history).toHaveLength(1)
    expect(draft?.history[0]?.text).toContain('季度复盘')
    expect(draft?.history[0]?.selected).toBe(false)
  })

  it('keeps every send as its own history entry, all initially unselected', async () => {
    const { store } = await freshStore()
    const first = store.create('第一段前史', true)
    const draftId = first?.state === 'ready' ? first.drafts[0]!.draftId : ''
    store.create('第二段前史', true)
    const gate = store.list(true)
    expect(gate.state).toBe('ready')
    const draft = gate.state === 'ready' ? gate.drafts.find((entry) => entry.draftId === draftId) : undefined
    expect(draft?.history.map((entry) => entry.text)).toEqual(['第一段前史'])
  })
})

describe('conversion is gated, single-shot and receipt-bound', () => {
  const fill = (store: DraftStore, draftId: string) => store.update(draftId, {
    fields: { goal: '季度复盘', deliverable: '对外交付说明', responsibility: 'role:owner', projectRef: '' },
  }, true)

  it('rejects a claim whose prepared content is stale, including an edit back to the same fields', async () => {
    const { store } = await freshStore()
    const created = store.create('输入', true)
    const draftId = created?.state === 'ready' ? created.drafts[0]!.draftId : ''
    await fill(store, draftId)
    const prepared = store.prepareConversion(draftId, true)
    expect(prepared.state).toBe('ready')
    if (prepared.state !== 'ready') return
    store.update(draftId, { fields: { goal: '改变目标' } }, true)
    store.update(draftId, { fields: { goal: '季度复盘' } }, true)
    expect(store.beginAttempt(draftId, 'c-stale', prepared.request)).toBeUndefined()
    expect(store.list(true)).toMatchObject({ state: 'ready', drafts: [{ status: 'editing', matterRef: null }] })
  })

  it('settles only a dispatched correlation with the prepared content still bound', async () => {
    const { store } = await freshStore()
    const created = store.create('输入', true)
    const draftId = created?.state === 'ready' ? created.drafts[0]!.draftId : ''
    await fill(store, draftId)
    const prepared = store.prepareConversion(draftId, true)
    expect(prepared.state).toBe('ready')
    if (prepared.state !== 'ready') return
    expect(store.beginAttempt(draftId, 'c-fresh', prepared.request)?.attempt?.state).toBe('pending')
    expect(store.settleAttempt(draftId, 'c-fresh', 'matter:too-early')).toBeUndefined()
    expect(store.markDispatched(draftId, 'c-fresh')?.attempt?.state).toBe('dispatching')
    expect(store.settleAttempt(draftId, 'c-other', 'matter:wrong')).toBeUndefined()
    expect(store.settleAttempt(draftId, 'c-fresh', 'matter:fresh')?.matterRef).toBe('matter:fresh')
  })

  it('refuses while any required field is missing, and never builds a request', async () => {
    const { store } = await freshStore()
    const created = store.create('输入', true)
    const draftId = created?.state === 'ready' ? created.drafts[0]!.draftId : ''
    expect(store.prepareConversion(draftId, true)).toEqual({ state: 'incomplete' })
    await store.update(draftId, { fields: { goal: '目标' } }, true)
    expect(store.prepareConversion(draftId, true)).toEqual({ state: 'incomplete' })
    await store.update(draftId, { fields: { deliverable: '交付' } }, true)
    expect(store.prepareConversion(draftId, true)).toEqual({ state: 'incomplete' })
    await fill(store, draftId)
    expect(store.prepareConversion(draftId, true)).toMatchObject({ state: 'ready' })
  })

  /**
   * A draft file that exists and cannot be decrypted is not a missing draft. Answering `missing`
   * invites the user to write the same work again — the exact double-entry this store exists to
   * prevent — and it was what the code did before ADR-0392's three-state read.
   */
  it('answers unreadable rather than missing when the draft file cannot be decrypted', async () => {
    const { store, dir } = await freshStore()
    const { writeFileSync, readFileSync } = await import('node:fs')
    const created = store.create('输入', true)
    const draftId = created?.state === 'ready' ? created.drafts[0]!.draftId : ''
    await fill(store, draftId)
    const path = join(dir, `${draftId}.draft`)
    const envelope = JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>
    envelope.data = Buffer.from('tampered').toString('base64')
    writeFileSync(path, JSON.stringify(envelope))

    expect(store.prepareConversion(draftId, true)).toEqual({ state: 'unreadable', code: 'draft-unreadable' })
    // A genuinely absent draft still answers `missing` — the two must not collapse.
    expect(store.prepareConversion('draft-00000000-0000-4000-8000-000000000000', true)).toEqual({ state: 'missing' })
  })

  it('carries the confirmed fields and only the selected fragments', async () => {
    const { store } = await freshStore()
    const created = store.create('未选前史：只留本地', true)
    const draftId = created?.state === 'ready' ? created.drafts[0]!.draftId : ''
    const firstEntry = created?.state === 'ready' ? created.drafts[0]!.history[0]!.entryId : ''
    store.update(draftId, { fields: { goal: '季度复盘', deliverable: '对外说明', responsibility: 'role:owner' } }, true)
    store.update(draftId, { selectedEntryIds: [firstEntry] }, true)
    const prepared = store.prepareConversion(draftId, true)
    expect(prepared.state).toBe('ready')
    if (prepared.state !== 'ready') return
    expect(prepared.request.matterId).toBe(`draft:${draftId}`)
    expect(prepared.request.payload).toEqual({
      goal: '季度复盘',
      deliverable: '对外说明',
      responsibleParty: 'role:owner',
      attachedFragments: JSON.stringify(['未选前史：只留本地']),
    })

    // An unselected entry never travels; with nothing selected the key is absent entirely.
    const second = store.create('第二条前史', true)
    const otherId = second?.state === 'ready' ? second.drafts.find((draft) => draft.draftId !== draftId)!.draftId : ''
    store.update(otherId, { fields: { goal: 'g', deliverable: 'd', responsibility: 'r' } }, true)
    const plain = store.prepareConversion(otherId, true)
    expect(plain.state === 'ready' ? plain.request.payload : {}).toEqual({ goal: 'g', deliverable: 'd', responsibleParty: 'r' })
    expect(JSON.stringify(plain)).not.toContain('未选前史')
  })

  it('records the receipt once, and a converted draft never converts again', async () => {
    const { store } = await freshStore()
    const created = store.create('输入', true)
    const draftId = created?.state === 'ready' ? created.drafts[0]!.draftId : ''
    await fill(store, draftId)
    const converted = store.commitConversion(draftId, 'receipt:42')
    expect(converted).toMatchObject({ status: 'converted', matterRef: 'receipt:42' })
    // "重开不重复创建": the second attempt is refused locally, before any custody call could happen.
    expect(store.prepareConversion(draftId, true)).toEqual({ state: 'already-converted' })
    // And the fields stay frozen: an update cannot rewrite a converted draft.
    const after = store.update(draftId, { fields: { goal: '改一下' } }, true)
    expect(after?.state === 'ready' ? after.drafts[0]?.fields.goal : undefined).toBe('季度复盘')
  })
})

describe('the device lock (US-011)', () => {
  it('writes ciphertext under a 0600 key and reads nothing while signed out', async () => {
    const { store, dir } = await freshStore()
    const created = store.create('本地草案正文：季度复盘细节', true)
    const draftId = created?.state === 'ready' ? created.drafts[0]!.draftId : ''
    expect(draftId).not.toBe('')

    const files = readdirSync(dir)
    expect(files).toContain('.device-key')
    expect(files.some((name) => name.endsWith('.draft'))).toBe(true)
    const keyMode = statSync(join(dir, '.device-key')).mode & 0o777
    expect(keyMode).toBe(0o600)

    // The draft text is not on disk in the clear — a plain read shows an envelope, not the input.
    const sealed = await readFile(join(dir, `${draftId}.draft`), 'utf8')
    expect(sealed).not.toContain('季度复盘细节')
    expect(JSON.parse(sealed)).toMatchObject({ v: 1 })

    // Locked: nothing is listed, created, updated or converted.
    expect(store.list(false)).toEqual({ state: 'locked' })
    expect(store.create('签到前不许写', false)).toEqual({ state: 'locked' })
    expect(store.update(draftId, { fields: { goal: 'x' } }, false)).toEqual({ state: 'locked' })
    expect(store.prepareConversion(draftId, false)).toEqual({ state: 'locked' })

    // Unlocked again (the same device): the draft comes back exactly as it was.
    const reopened = store.list(true)
    expect(reopened.state).toBe('ready')
    const draft = reopened.state === 'ready' ? reopened.drafts.find((entry) => entry.draftId === draftId) : undefined
    expect(draft?.history[0]?.text).toBe('本地草案正文：季度复盘细节')
  })

  it('reads a record written by an earlier process, and reports a tampered one as unreadable', async () => {
    const { store, dir } = await freshStore()
    const created = store.create('跨进程草案', true)
    const draftId = created?.state === 'ready' ? created.drafts[0]!.draftId : ''
    let counter = 100
    const reopened = createDraftStore({
      draftsDir: dir,
      now: () => new Date(1_700_000_100_000).toISOString(),
      nextId: () => `id-${String(++counter)}`,
      randomKey: () => randomBytes(32),
    })
    const gate = reopened.list(true)
    expect(gate.state === 'ready' ? gate.drafts.map((draft) => draft.draftId) : []).toEqual([draftId])

    // Tampering the ciphertext makes the record unreadable — NOT absent. This assertion used to
    // expect the draft to vanish from the list, which wrote the defect into the contract: the user
    // saw "no drafts", concluded nothing had been saved, and wrote the same draft again.
    const path = join(dir, `${draftId}.draft`)
    const envelope = JSON.parse(await readFile(path, 'utf8')) as Record<string, string>
    envelope.data = Buffer.from('tampered').toString('base64')
    writeFileSync(path, JSON.stringify(envelope))
    const after = reopened.list(true)
    expect(after.state).toBe('unreadable')
    expect(after.state === 'unreadable' ? after.code : null).toBe('draft-unreadable')
    // The unreadable file is still not partially adopted: no record is fabricated from it.
    expect(after.state === 'unreadable' ? after.drafts : ['x']).toEqual([])
  })

  it('has no network dependency: nothing in the module can sync a draft', async () => {
    const source = await readFile(new URL('../src/main/matter/draft-store.ts', import.meta.url), 'utf8')
    for (const banned of ['fetch(', 'node:http', 'node:https', 'node:net', 'node:dgram', 'WebSocket']) {
      expect(source.includes(banned), banned).toBe(false)
    }
  })
})

describe('the draft routes and the confirm path through the pipeline (ticket 002)', () => {
  it('parses each draft body exactly, refuses everything else, and answers unavailable-first when unwired', async () => {
    const post = (path: string, body: string, providers: ReturnType<typeof createUnavailableFirstService>) => handleSageServiceRequest(
      new Request(`dsh-app://app${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body }),
      { callerBinding: { correlation: 'c-002' }, providers } as never,
    )
    const seen: string[] = []
    const providers = createUnavailableFirstService(null, {
      // L1-C (ADR-0323): create/update ride the draft-custody admission.
      draftCustodyPorts: draftCustodyTestPorts({
        create: (request) => {
          seen.push(`create:${request.rawInput}`)
          return { state: 'unlocked', drafts: [] }
        },
        update: (request) => {
          seen.push(`update:${request.draftId}`)
          return { state: 'unlocked', drafts: [] }
        },
      }),
      draftPrepareConversion: () => ({ state: 'incomplete' }),
    })
    expect((await post('/.sage/draft/create', JSON.stringify({ rawInput: '需求' }), providers)).status).toBe(200)
    expect((await post('/.sage/draft/update', JSON.stringify({ draftId: 'draft-1', fields: { goal: 'g' } }), providers)).status).toBe(200)
    expect((await post('/.sage/draft/convert', JSON.stringify({ draftId: 'draft-1' }), providers)).status).toBe(200)
    expect(seen).toEqual(['create:需求', 'update:draft-1'])

    const refused: Array<[string, string]> = [
      ['/.sage/draft/create', 'not json'],
      ['/.sage/draft/create', JSON.stringify({ rawInput: '   ' })],
      ['/.sage/draft/create', JSON.stringify({ rawInput: 'x', extra: 1 })],
      ['/.sage/draft/update', JSON.stringify({ draftId: '' })],
      ['/.sage/draft/update', JSON.stringify({ draftId: 'draft-1', fields: { nope: 'x' } })],
      ['/.sage/draft/update', JSON.stringify({ draftId: 'draft-1', clarification: 7 })],
      ['/.sage/draft/update', JSON.stringify({ draftId: 'draft-1', selectedEntryIds: [7] })],
      ['/.sage/draft/convert', JSON.stringify({ draftId: 'draft-1', force: true })],
    ]
    for (const [path, body] of refused) {
      const response = await post(path, body, providers)
      expect(response.status, body).toBe(400)
      expect(await response.json(), body).toMatchObject({ code: 'invalid-draft-request' })
    }

    const unwired = createUnavailableFirstService(null, {})
    expect(await (await post('/.sage/draft/create', JSON.stringify({ rawInput: 'x' }), unwired)).json())
      .toEqual({ state: 'unavailable', drafts: [] })
    // B2 (ADR-0350): the prepare/convert routes now run the main-owned precheck first, so an
    // entirely unwired deployment answers the honest unavailable-first denial (at the caller
    // stage) rather than reaching the prepare provider. That is the intended order.
    expect(await (await post('/.sage/draft/convert', JSON.stringify({ draftId: 'draft-missing' }), unwired)).json())
      .toMatchObject({ state: 'denied', code: 'protected-effect-unavailable', stage: 'caller', retryable: true })
  })

  it('runs the confirm through the same pipeline: an incomplete gate never reaches it, and a receipt makes the draft converted', async () => {
    const calls: string[] = []
    const providers = createUnavailableFirstService(null, {
      // B2 (ADR-0350): the precheck rides the same family admission ports.
      draftCustodyPorts: draftCustodyTestPorts({ bindingRef: 'c-002' }),
      draftPrepareConversion: (request) => {
        calls.push(`prepare:${request.draftId}`)
        return { state: 'ready', request: { draftId: request.draftId, matterId: `draft:${request.draftId}`, revisionId: 'draft-revision:1', payload: { goal: 'g', deliverable: 'd', responsibleParty: 'r' } } }
      },
      draftBeginAttempt: () => true,
      draftMarkDispatched: () => true,
      draftSettleAttempt: (request) => { calls.push(`commit:${request.draftId}:${request.matterRef}`); return true },
      actionConfirmations: { store: createActionConfirmationStore({ now: () => '2026-10-14T00:00:00.000Z', nextId: () => 'cf-002' }), facts: () => ({ environmentRef: null }) },
      // A custodian that answers with a receipt: the only shape that settles a creation.
      commandPorts: {
        ...PRODUCTION_FAIL_CLOSED_PORTS,
        resolveIdentityPolicy: () => ({ kind: 'authorized' as const, actor: {}, authoritySnapshot: {} }),
        createMatter: () => ({ receiptRef: 'receipt:42' }),
      },
    })
    const card = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/draft/prepare-confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draftId: 'draft-1' }) }),
      { callerBinding: { correlation: 'c-002' }, providers } as never,
    )
    expect(await card.json()).toMatchObject({ state: 'prepared' })
    const response = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/draft/convert', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draftId: 'draft-1', confirmationId: 'cf-002' }) }),
      { callerBinding: { correlation: 'c-002' }, providers } as never,
    )
    expect(await response.json()).toEqual({ state: 'converted', draftId: 'draft-1', matterRef: 'receipt:42' })
    expect(calls).toEqual(['prepare:draft-1', 'prepare:draft-1', 'commit:draft-1:receipt:42'])

    // Without a custodian the very same path answers not-ready — and nothing is committed.
    const noCustodian: string[] = []
    const unwired = createUnavailableFirstService(null, {
      draftCustodyPorts: draftCustodyTestPorts({ bindingRef: 'c-002' }),
      draftPrepareConversion: (request) => ({ state: 'ready', request: { draftId: request.draftId, matterId: `draft:${request.draftId}`, revisionId: 'draft-revision:1', payload: { goal: 'g', deliverable: 'd', responsibleParty: 'r' } } }),
      draftBeginAttempt: () => true,
      draftMarkDispatched: () => true,
      draftSettleAttempt: () => { noCustodian.push('commit'); return true },
      actionConfirmations: { store: createActionConfirmationStore({ now: () => '2026-10-14T00:00:00.000Z', nextId: () => 'cf-absent' }), facts: () => ({ environmentRef: null }) },
      commandPorts: {
        ...PRODUCTION_FAIL_CLOSED_PORTS,
        resolveIdentityPolicy: () => ({ kind: 'authorized' as const, actor: {}, authoritySnapshot: {} }),
      },
    })
    const absentCard = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/draft/prepare-confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draftId: 'draft-1' }) }),
      { callerBinding: { correlation: 'c-002' }, providers: unwired } as never,
    )
    expect(await absentCard.json()).toMatchObject({ state: 'prepared' })
    const denied = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/draft/convert', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draftId: 'draft-1', confirmationId: 'cf-absent' }) }),
      { callerBinding: { correlation: 'c-002' }, providers: unwired } as never,
    )
    expect(await denied.json()).toMatchObject({ state: 'denied', code: 'persistence-unavailable', stage: 'create', retryable: true })
    expect(noCustodian).toEqual([])

    // A refused gate never builds an intent or reaches the pipeline.
    const gated = createUnavailableFirstService(null, {
      draftCustodyPorts: draftCustodyTestPorts({ bindingRef: 'c-002' }),
      draftPrepareConversion: () => ({ state: 'already-converted' }),
    })
    const refused = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/draft/convert', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draftId: 'draft-1' }) }),
      { callerBinding: { correlation: 'c-002' }, providers: gated } as never,
    )
    expect(await refused.json()).toEqual({ state: 'refused', draftId: 'draft-1', code: 'draft-already-converted' })
  })

  it('keeps a real draft editing when custody is absent, without touching local execution rehydrate', async () => {
    const { store } = await freshStore()
    const created = store.create('输入', true)
    const draftId = created?.state === 'ready' ? created.drafts[0]!.draftId : ''
    store.update(draftId, { fields: { goal: 'g', deliverable: 'd', responsibility: 'r' } }, true)
    const commit = vi.fn()
    const strictRehydrate = vi.fn(() => undefined)
    const providers = createUnavailableFirstService(null, {
      draftCustodyPorts: draftCustodyTestPorts({ bindingRef: 'c-002' }),
      draftPrepareConversion: (request) => store.prepareConversion(request.draftId, true),
      draftBeginAttempt: (request) => store.beginAttempt(request.draftId, request.correlation) !== undefined,
      draftMarkDispatched: (request) => store.markDispatched(request.draftId, request.correlation) !== undefined,
      draftNoteAttempt: (request) => { store.noteAttempt(request.draftId, request.correlation, request.state) },
      draftSettleAttempt: () => { commit(); return true },
      actionConfirmations: { store: createActionConfirmationStore({ now: () => '2026-10-14T00:00:00.000Z', nextId: () => 'cf-real' }), facts: () => ({ environmentRef: null }) },
      commandPorts: {
        ...PRODUCTION_FAIL_CLOSED_PORTS,
        resolveIdentityPolicy: () => ({ kind: 'authorized' as const, actor: {}, authoritySnapshot: {} }),
        // This is the execution-side read port. A create request must not reach it (ADR-0201 D3).
        strictRehydrate,
      },
    })

    const realCard = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/draft/prepare-confirm', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draftId }),
      }),
      { callerBinding: { correlation: 'c-002-real-draft' }, providers } as never,
    )
    expect(await realCard.json()).toMatchObject({ state: 'prepared' })
    const response = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/draft/convert', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ draftId, confirmationId: 'cf-real' }),
      }),
      { callerBinding: { correlation: 'c-002-real-draft' }, providers } as never,
    )

    expect(await response.json()).toMatchObject({
      state: 'denied',
      draftId,
      code: 'persistence-unavailable',
      stage: 'create',
      retryable: true,
    })
    expect(commit).not.toHaveBeenCalled()
    expect(strictRehydrate).not.toHaveBeenCalled()

    const reread = store.list(true)
    const draft = reread.state === 'ready' ? reread.drafts.find((entry) => entry.draftId === draftId) : undefined
    expect(draft).toMatchObject({ status: 'editing', matterRef: null, attempt: { state: 'failed' } })
  })
})

describe('the creation attempt: unknown, reconcile, cancel (ticket 003)', () => {
  const fillAndPrepare = async (store: DraftStore) => {
    const created = store.create('输入', true)
    const draftId = created?.state === 'ready' ? created.drafts[0]!.draftId : ''
    store.update(draftId, { fields: { goal: 'g', deliverable: 'd', responsibility: 'r' } }, true)
    return draftId
  }

  it('opens an attempt with its correlation, keeps it open across reads, and closes it on settle', async () => {
    const { store } = await freshStore()
    const draftId = await fillAndPrepare(store)
    const opened = store.beginAttempt(draftId, 'c-1')
    expect(opened?.attempt).toEqual({ correlation: 'c-1', at: expect.any(String), state: 'pending' })
    // The attempt is on disk with the draft: a restart re-reads the same open request.
    const reread = store.list(true)
    const draft = reread.state === 'ready' ? reread.drafts.find((entry) => entry.draftId === draftId) : undefined
    expect(draft?.attempt?.correlation).toBe('c-1')

    const settled = store.commitConversion(draftId, 'receipt:7')
    expect(settled?.status).toBe('converted')
    expect(settled?.attempt).toBeUndefined()
  })

  it('records unknown and failed for the open request only, and never rewrites a newer attempt', async () => {
    const { store } = await freshStore()
    const draftId = await fillAndPrepare(store)
    store.beginAttempt(draftId, 'c-1')
    expect(store.noteAttempt(draftId, 'c-2', 'unknown')?.attempt?.state).toBe('pending')
    expect(store.noteAttempt(draftId, 'c-1', 'unknown')?.attempt?.state).toBe('unknown')
    expect(store.noteAttempt(draftId, 'c-1', 'failed')?.attempt?.state).toBe('failed')
  })

  it('does not replace a pending or unknown attempt when confirmation begins again', async () => {
    const { store } = await freshStore()
    const draftId = await fillAndPrepare(store)

    const first = store.beginAttempt(draftId, 'c-1')
    expect(first?.attempt).toMatchObject({ correlation: 'c-1', state: 'pending' })
    expect(store.beginAttempt(draftId, 'c-2')).toBeUndefined()
    const pending = store.list(true)
    expect(pending.state === 'ready' ? pending.drafts[0]?.attempt : undefined)
      .toMatchObject({ correlation: 'c-1', state: 'pending' })

    store.noteAttempt(draftId, 'c-1', 'unknown')
    expect(store.beginAttempt(draftId, 'c-3')).toBeUndefined()
    const unknown = store.list(true)
    expect(unknown.state === 'ready' ? unknown.drafts[0]?.attempt : undefined)
      .toMatchObject({ correlation: 'c-1', state: 'unknown' })
  })

  it('settles only the matching attempt after a newer confirmation begins', async () => {
    const { store } = await freshStore()
    const draftId = await fillAndPrepare(store)
    store.beginAttempt(draftId, 'c-A')
    store.noteAttempt(draftId, 'c-A', 'failed')
    store.beginAttempt(draftId, 'c-B')

    expect(store.settleAttempt(draftId, 'c-A', 'matter:A')).toBeUndefined()
    expect(store.noteAttempt(draftId, 'c-A', 'failed')?.attempt)
      .toMatchObject({ correlation: 'c-B', state: 'pending' })
    const current = store.list(true)
    expect(current.state === 'ready' ? current.drafts[0] : undefined).toMatchObject({
      status: 'editing', matterRef: null, attempt: { correlation: 'c-B', state: 'pending' },
    })
  })

  it('freezes the draft before custody dispatch and allows cancellation only before that boundary', async () => {
    const { store } = await freshStore()
    const draftId = await fillAndPrepare(store)
    store.beginAttempt(draftId, 'c-dispatch')
    expect(store.markDispatched(draftId, 'c-dispatch')?.attempt?.state).toBe('dispatching')
    expect(store.prepareConversion(draftId, true)).toEqual({ state: 'attempt-dispatching' })
    expect(store.update(draftId, { fields: { goal: 'late change' } }, true)).toBeUndefined()
    expect(store.list(true)).toMatchObject({ state: 'ready', drafts: [{ draftId, attempt: { correlation: 'c-dispatch', state: 'dispatching' } }] })
    expect(store.beginAttempt(draftId, 'c-second')).toBeUndefined()
    const afterRestart = store.list(true)
    expect(afterRestart).toMatchObject({ state: 'ready', drafts: [{ draftId, attempt: { state: 'dispatching' } }] })
    expect(store.settleAttempt(draftId, 'c-dispatch', 'matter:original')?.matterRef).toBe('matter:original')
  })

  // B1-T3: the legacy settle branch handles attempt records written before the draftVersion /
  // intentDigest fields were introduced. Such records exist on users' data roots upgraded from
  // earlier builds; removing this branch would leave those attempts permanently un-settleable.
  it('settles a legacy attempt that has neither draftVersion nor intentDigest (migration-state compatibility)', async () => {
    const { store, path: storePath } = await freshStore()
    const draftId = await fillAndPrepare(store)
    // Begin a new attempt without the request (no draftVersion/intentDigest).
    expect(store.beginAttempt(draftId, 'c-legacy')?.attempt).toMatchObject({ correlation: 'c-legacy', state: 'pending' })
    // Confirm the attempt record has neither field.
    const pendingGate = store.list(true)
    const pending = pendingGate.state === 'ready' ? pendingGate.drafts.find((d) => d.draftId === draftId) : undefined
    expect(pending?.attempt?.draftVersion).toBeUndefined()
    expect(pending?.attempt?.intentDigest).toBeUndefined()
    // settle in pending state is allowed for legacy records.
    expect(store.settleAttempt(draftId, 'c-legacy', 'matter:legacy')?.matterRef).toBe('matter:legacy')
    const settled = store.list(true)
    const after = settled.state === 'ready' ? settled.drafts.find((d) => d.draftId === draftId) : undefined
    expect(after?.status).toBe('converted')
    expect(after?.matterRef).toBe('matter:legacy')
  })

  it('rejects unsafe ids at the storage boundary before creating paths', async () => {
    const { store } = await freshStore()
    const id = await fillAndPrepare(store)
    for (const unsafeId of ['draft-../outside', 'draft-./outside', 'draft-/absolute', 'draft-\\u0000', 'draft-' + 'x'.repeat(201)]) {
      expect(store.update(unsafeId, { fields: { goal: 'unsafe' } }, true)).toBeUndefined()
      expect(store.prepareConversion(unsafeId, true)).toEqual({ state: 'missing' })
      expect(store.beginAttempt(unsafeId, 'probe')).toBeUndefined()
      expect(store.commitConversion(unsafeId, 'matter:unsafe')).toBeUndefined()
    }
    const gate = store.list(true)
    expect(gate).toMatchObject({ state: 'ready', drafts: [{ draftId: id, status: 'editing' }] })
  })
})

describe('the unknown path end to end (US-005/119): inject unknown → reconcile → settled', () => {
  const draftPayload = (overrides: Record<string, unknown> = {}) => ({
    draftId: 'draft-1',
    fields: { goal: 'g', deliverable: 'd', responsibility: 'r', projectRef: '' },
    clarification: '', history: [], status: 'editing', matterRef: null, attempt: null, complete: true,
    createdAt: 'x', updatedAt: 'x', ...overrides,
  })
  let conversionConfirmationId: string | undefined
  const route = (path: string, providers: ReturnType<typeof createUnavailableFirstService>) => handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(path === '/.sage/draft/convert' ? { draftId: 'draft-1', confirmationId: conversionConfirmationId } : { draftId: 'draft-1' }) }),
    { callerBinding: { correlation: 'c-003' }, providers } as never,
  )

  it('records the attempt, answers unknown without a receipt, then reconciles to settled — one matter only', async () => {
    const events: string[] = []
    let draft = draftPayload()
    let custodianAnswer: 'unknown' | 'receipt' = 'unknown'
    const providers = createUnavailableFirstService(null, {
      draftList: () => ({ state: 'unlocked', drafts: [draft] as never }),
      draftPrepareConversion: () => ({ state: 'ready', request: { draftId: 'draft-1', matterId: 'draft:draft-1', revisionId: 'draft-revision:1', payload: { goal: 'g', deliverable: 'd', responsibleParty: 'r' } } }),
      draftBeginAttempt: ({ correlation }) => { draft = { ...draft, attempt: { correlation, at: 't', state: 'pending' } }; events.push('begin'); return true },
      draftMarkDispatched: () => true,
      draftNoteAttempt: ({ state }) => { draft = { ...draft, attempt: { ...(draft.attempt as object), state } }; events.push(`note:${state}`) },
      draftSettleAttempt: ({ matterRef }) => { draft = { ...draft, status: 'converted', matterRef, attempt: null }; events.push('commit'); return true },
      actionConfirmations: { store: createActionConfirmationStore({ now: () => '2026-10-14T00:00:00.000Z', nextId: () => 'cf-unknown' }), facts: () => ({ environmentRef: null }) },
      commandPorts: {
        ...PRODUCTION_FAIL_CLOSED_PORTS,
        resolveIdentityPolicy: () => ({ kind: 'authorized' as const, actor: {}, authoritySnapshot: {} }),
        createMatter: () => (custodianAnswer === 'unknown' ? { unknown: true } : { receiptRef: 'receipt:9' }),
      },
      reconcileDraftCreation: ({ correlation }) => {
        events.push(`reconcile:${correlation}`)
        return custodianAnswer === 'receipt'
          ? { state: 'settled' as const, matterRef: 'receipt:9' }
          : { state: 'unknown' as const, code: 'custodian-query-unavailable' }
      },
      draftCustodyPorts: draftCustodyTestPorts({
        draftList: () => ({ state: 'unlocked', drafts: [draft] as never }),
        reconcileCreation: ({ correlation }) => {
          events.push(`reconcile:${correlation}`)
          return custodianAnswer === 'receipt'
            ? { state: 'settled' as const, matterRef: 'receipt:9' }
            : { state: 'unknown' as const, code: 'custodian-query-unavailable' }
        },
        commitConversion: ({ matterRef }) => { draft = { ...draft, status: 'converted', matterRef, attempt: null }; events.push('commit') },
        noteAttempt: ({ state }) => { draft = { ...draft, attempt: { ...(draft.attempt as object), state } }; events.push(`note:${state}`) },
      }),
    })

    expect(await (await route('/.sage/draft/prepare-confirm', providers)).json()).toMatchObject({ state: 'prepared' })
    conversionConfirmationId = 'cf-unknown'
    const converted = await (await route('/.sage/draft/convert', providers)).json() as Record<string, unknown>
    expect(converted).toMatchObject({ state: 'unknown', draftId: 'draft-1' })
    const correlation = (draft.attempt as { correlation: string }).correlation
    expect(converted.correlation).toBe(correlation)
    expect(converted.matterRef).toBeUndefined()
    expect(draft.status).toBe('editing')

    // The reconcile asks about the same request; before the truth exists it stays unknown.
    expect(await (await route('/.sage/draft/reconcile', providers)).json()).toMatchObject({ state: 'unknown' })
    // The custody side then admits the creation took effect.
    custodianAnswer = 'receipt'
    expect(await (await route('/.sage/draft/reconcile', providers)).json()).toEqual({ state: 'settled', draftId: 'draft-1', matterRef: 'receipt:9' })
    expect(draft).toMatchObject({ status: 'converted', matterRef: 'receipt:9' })
    // Exactly one attempt, two reconciles, one commit — and never a second creation.
    expect(events).toEqual(['begin', 'note:unknown', `reconcile:${correlation}`, `reconcile:${correlation}`, 'commit'])
  })

  it('keeps unknown as its own answer when nothing can be asked', async () => {
    const providers = createUnavailableFirstService(null, {
      draftCustodyPorts: draftCustodyTestPorts({
        draftList: () => ({ state: 'unlocked', drafts: [draftPayload({ attempt: { correlation: 'c-1', at: 't', state: 'pending' } })] as never }),
      }),
    })
    expect(await (await route('/.sage/draft/reconcile', providers)).json()).toMatchObject({ state: 'unknown', code: 'reconcile-unavailable' })
  })
})

describe('the pipeline keeps an unconfirmed creation unretryable (US-119)', () => {
  it('answers outcome-unknown with retryable=false when the custodian cannot confirm', async () => {
    const { runCommand } = await import('../src/appservice/command-pipeline.js')
    const result = runCommand({
      correlation: 'c-unknown',
      intent: {
        matterId: 'draft:draft-1', revisionId: 'draft-revision:1', actionType: 'create-matter',
        actionScope: 'revision', payload: { goal: 'g', deliverable: 'd', responsibleParty: 'r' }, origin: 'renderer-action',
      },
      ports: {
        ...PRODUCTION_FAIL_CLOSED_PORTS,
        resolveIdentityPolicy: () => ({ kind: 'authorized' as const, actor: {}, authoritySnapshot: {} }),
        createMatter: () => ({ unknown: true }),
      },
    } as never)
    expect(result).toMatchObject({ code: 'outcome-unknown', stage: 'create', retryable: false })
    // And the classifier turns that into the shell's own unknown state, where 核对 is the only entry.
    const outcome = withProjectionReadTestAdmission(createUnavailableFirstService(null, { commandPorts: {
      ...PRODUCTION_FAIL_CLOSED_PORTS,
      resolveIdentityPolicy: () => ({ kind: 'authorized' as const, actor: {}, authoritySnapshot: {} }),
      createMatter: () => ({ unknown: true }),
    } }))
    await outcome.dispatch({
      matterId: 'draft:draft-1', revisionId: 'draft-revision:1', actionType: 'create-matter',
      actionScope: 'revision', payload: { goal: 'g', deliverable: 'd', responsibleParty: 'r' }, origin: 'renderer-action',
    })
    const state = await (await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/state', { method: 'GET' }),
      { callerBinding: { correlation: 'c-003' }, providers: outcome } as never,
    )).json() as { service: { command: { outcome: string, retryable: boolean } } }
    expect(state.service.command).toMatchObject({ outcome: 'unknown', retryable: false })
  })

  it('keeps createDeviceSealer.open() read-only when .device-key is absent and writes drafts with non-predictable wx temp files (ADR-0426 D5)', async () => {
    const { dir, store } = await freshStore()
    const { createDeviceSealer } = await import('../src/main/matter/draft-store.js')
    const { existsSync, readFileSync, symlinkSync } = await import('node:fs')
    const keyFile = join(dir, '.device-key')
    const sealer = createDeviceSealer({
      keyFile,
      directory: dir,
      randomKey: () => Buffer.alloc(32, 9),
    })

    const fakeEnvelope = Buffer.from(JSON.stringify({ v: 1, iv: 'a'.repeat(16), tag: 'b'.repeat(24), data: 'c'.repeat(16) }), 'utf8')
    expect(sealer.open(fakeEnvelope)).toBeUndefined()
    expect(existsSync(keyFile)).toBe(false)

    const outsideTarget = join(dir, '..', `outside-${Date.now()}.txt`)
    writeFileSync(outsideTarget, 'untouched', 'utf8')
    cleanups.push(() => rm(outsideTarget, { force: true }))
    symlinkSync(outsideTarget, join(dir, 'draft-id-1.draft.tmp'))

    const created = store.create('测试草稿', true)
    expect(created?.state).toBe('ready')
    expect(readFileSync(outsideTarget, 'utf8')).toBe('untouched')
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp') && name !== 'draft-id-1.draft.tmp')).toEqual([])
  })
})
