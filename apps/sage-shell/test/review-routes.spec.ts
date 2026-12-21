/** Figma review domain (S023): `/.sage/reviews` — device-local review reports + findings
 * behind local-system admission. Drives the REAL runner through the REAL route with the
 * REAL wiring so the store round-trip is proven end to end. */
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { createBusinessMatter, enterEvidence, projectBusinessMatter } from '../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import { createMatterLifecycleEvents, type MatterLifecycleEvents } from '../src/main/matter/matter-lifecycle-events.js'
import { readReviewStore } from '../src/main/matter/review-store.js'
import { openBusinessMatterEventStore } from '../src/persistence/business-matter-event-store.js'
import { resolveSagePaths, type SagePaths } from '../src/profile/paths.js'

const caller = { correlation: 'review:one' } as const

const cleanups = useCleanupStack()

async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-review-route-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  return root
}

function assemble(root: string, lifecycle?: MatterLifecycleEvents): ReturnType<typeof createUnavailableFirstService> {
  const wiring = createKnowledgeAndCollaborationWiring({ root } as SagePaths, lifecycle ? { lifecycle } : undefined)
  return createSageAppServiceProviders({
    viewState: { status: 'ready', message: 'private-runtime-message', retryable: false },
    vault: {
      status: () => 'signed-out',
      snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
      identitySession: () => null,
      signOut: () => undefined,
    } as never,
    adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
    callerBinding: caller,
    framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 7 }) as never,
    ...wiring.reviewWiring,
  })
}

function call(
  providers: ReturnType<typeof createUnavailableFirstService>,
  path: string,
  method: string,
  body?: unknown,
  callerBinding: typeof caller | null = caller,
) {
  return handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    }),
    { callerBinding, providers },
  )
}

const reportBody = {
  action: 'report-create',
  matterId: 'matter-001',
  verdict: '需修改 2 处',
  expertIds: ['AGT-044', 'AGT-029'],
  findings: [{
    category: '平台政策',
    severity: 'high',
    quote: '主图宣称「全网最低价」',
    suggestion: '改为「限时优惠」',
    basis: 'Amazon 主图合规政策',
  }],
}

describe('review routes', () => {
  it('injects the canonical lifecycle port in the production main assembly', async () => {
    const source = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')
    expect(source).toMatch(/createKnowledgeAndCollaborationWiring\(paths,\s*\{\s*lifecycle:\s*matterRehydrate\.lifecycle/u)
  })

  it('GET /.sage/reviews answers an honest empty read on a fresh root', async () => {
    const response = await call(assemble(await freshRoot()), '/.sage/reviews', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body.state).toBe('read')
    expect(body.reports).toEqual([])
    expect(body.findings).toEqual([])
    expect(typeof body.capturedAt).toBe('string')
  })

  it('POST report-create → GET read round-trips RPT- report + FND- finding', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const created = await call(providers, '/.sage/reviews', 'POST', reportBody)
    expect(created.status).toBe(200)
    const receipt = await created.json() as Record<string, unknown>
    expect(receipt.state).toBe('saved')
    expect(receipt.entity).toBe('report')
    expect(receipt).not.toHaveProperty('lifecycle')
    expect(String(receipt.id)).toMatch(/^RPT-[A-Z0-9]{8}$/u)

    const read = await call(providers, '/.sage/reviews', 'GET')
    const body = await read.json() as { reports: { reportId: string }[], findings: { findingId: string, status: string }[] }
    expect(body.reports).toHaveLength(1)
    expect(body.findings).toHaveLength(1)
    expect(body.findings[0]?.status).toBe('pending')
    const store = readReviewStore(root)
    expect(store.state).toBe('read')
  })

  it('records only admitted review writes in SQLite and reopens the original revision without inventing an attempt', async () => {
    const dir = await realpath(await freshRoot())
    const home = join(dir, 'home')
    const root = join(dir, 'Sage')
    await mkdir(home, { mode: 0o700 })
    await mkdir(join(root, 'data', 'business-matter'), { mode: 0o700, recursive: true })
    const open = () => openBusinessMatterEventStore({
      sagePaths: resolveSagePaths({ home, root, platform: process.platform }),
      maxStreamEvents: 32, maxPayloadBytes: 64 * 1024, busyTimeoutMs: 75,
      clock: () => '2026-12-22T00:00:00Z',
    })
    const matterId = reportBody.matterId
    const matter = enterEvidence(createBusinessMatter({
      matterId, eventId: 'create', occurredAt: '2026-01-01T00:00:00Z',
      goal: 'Review a draft', responsibleParty: { kind: 'human', roleRef: 'owner' },
    }), {
      eventId: 'revision-event', revisionId: 'revision:1', occurredAt: '2026-01-01T00:01:00Z',
      changeReason: 'Initial', scope: 'Review', permissionBoundary: 'No publication', dataDestination: 'Local',
      evidence: [{ evidenceId: 'evidence:1', source: 'fixture', observedAt: '2026-01-01T00:00:30Z', status: 'supported' }],
      unknowns: [], options: [], dependencies: [], experienceRefs: [], actionPolicies: [],
    })
    let db = open()
    let closed = false
    try {
      const events = encodeBusinessMatterEvents(matter).map(({ streamVersion: _, ...event }) => event)
      expect(db.append({ matterId, appendId: 'seed', expectedVersion: { kind: 'not-exists' }, events }).kind).toBe('appended')
      const canonical = createMatterLifecycleEvents(() => db)
      const attempts: Parameters<MatterLifecycleEvents['record']>[] = []
      let ready = false
      const providers = assemble(root, { ...canonical, record: (...args) => {
        attempts.push(args)
        return ready ? canonical.record(...args) : { kind: 'pending' }
      } })
      expect((await call(providers, '/.sage/reviews', 'POST', reportBody, null)).status).toBe(403)
      const receipt = await (await call(providers, '/.sage/reviews', 'POST', reportBody)).json() as { savedAt: string }
      expect(receipt).toMatchObject({ state: 'saved', lifecycle: 'pending' })
      const beforeRetry = db.load(matterId)
      expect(beforeRetry.kind === 'loaded' && beforeRetry.version).toBe(2)
      ready = true
      expect((await call(providers, '/.sage/reviews', 'GET')).status).toBe(200)
      expect(attempts).toHaveLength(2)
      expect(attempts[1]).toEqual(attempts[0])
      expect((await call(providers, '/.sage/reviews', 'GET')).status).toBe(200)
      expect(attempts).toHaveLength(2)
      const read = readReviewStore(root)
      const first = read.state === 'read' ? read.findings[0] : undefined
      if (first === undefined) throw new Error('missing persisted finding')
      const findingId = first.findingId
      const apply = () => call(providers, '/.sage/reviews', 'POST', { action: 'finding-apply', findingId })
      const applied = await (await apply()).json() as { savedAt: string }
      expect(applied).toMatchObject({ state: 'saved', lifecycle: 'appended' })
      expect(await (await apply()).json()).toMatchObject({ state: 'rejected', code: 'finding-closed' })
      const unbound = await call(providers, '/.sage/reviews', 'POST', { ...reportBody, matterId: 'unknown-matter' })
      expect(await unbound.json()).toMatchObject({ state: 'saved', lifecycle: 'unavailable' })
      db.close()
      closed = true
      db = open()
      closed = false
      expect(db.load('unknown-matter').kind).toBe('not-found')
      const loaded = db.load(matterId)
      if (loaded.kind !== 'loaded') throw new Error('missing SQLite matter')
      expect(loaded.version).toBe(4)
      const state = projectBusinessMatter(loaded.matter)
      expect(state.sessionOps).toMatchObject([
        { op: 'review.report-create', revisionId: 'revision:1', recordedAt: receipt.savedAt, actor: undefined, parentAttemptId: undefined },
        { op: 'review.finding-apply', revisionId: 'revision:1', recordedAt: applied.savedAt, actor: undefined, parentAttemptId: undefined },
      ])
      expect(state).toMatchObject({ attempts: [], artifacts: [], receipts: [], outcomeReviews: [] })
    } finally {
      if (!closed) db.close()
    }
  })

  it('rejects malformed bodies with invalid-review-request and writes nothing', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    for (const body of [
      '{not json',
      { action: 'report-create', matterId: 'm' },
      { action: 'finding-apply', findingId: 'BAD' },
      { action: 'unknown' },
    ]) {
      const response = await call(providers, '/.sage/reviews', 'POST', body)
      expect(response.status).toBe(400)
      const parsed = await response.json() as Record<string, unknown>
      expect(parsed.code).toBe('invalid-review-request')
    }
    const store = readReviewStore(root)
    expect(store.state === 'read' && store.reports.length === 0).toBe(true)
  })

  it('finding-apply then finding-dismiss keeps the store verdict (finding-closed)', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    await call(providers, '/.sage/reviews', 'POST', reportBody)
    const read = await call(providers, '/.sage/reviews', 'GET')
    const { findings } = await read.json() as { findings: { findingId: string }[] }
    const findingId = findings[0]?.findingId as string

    const applied = await call(providers, '/.sage/reviews', 'POST', { action: 'finding-apply', findingId })
    expect((await applied.json() as Record<string, unknown>).state).toBe('saved')
    const dismissed = await call(providers, '/.sage/reviews', 'POST', { action: 'finding-dismiss', findingId })
    const verdict = await dismissed.json() as Record<string, unknown>
    expect(verdict.state).toBe('rejected')
    expect(verdict.code).toBe('finding-closed')

    const after = await call(providers, '/.sage/reviews', 'GET')
    const body = await after.json() as { findings: { status: string, appliedAt: string | null }[] }
    expect(body.findings[0]?.status).toBe('applied')
    expect(body.findings[0]?.appliedAt).not.toBeNull()
  })

  it('denies non-JSON POST with 415 and non-GET/POST with 405', async () => {
    const providers = assemble(await freshRoot())
    const wrongType = await call(providers, '/.sage/reviews', 'POST', undefined)
    expect(wrongType.status).toBe(415)
    const wrongMethod = await call(providers, '/.sage/reviews', 'DELETE')
    expect(wrongMethod.status).toBe(405)
  })

  it('denies an unverified caller before the store is touched', async () => {
    const root = await freshRoot()
    const response = await call(assemble(root), '/.sage/reviews', 'POST', reportBody, null)
    expect(response.status).toBe(403)
    const store = readReviewStore(root)
    expect(store.state === 'read' && store.reports.length === 0).toBe(true)
  })

  it('answers its own named denial while the provider is absent', async () => {
    const response = await call(createUnavailableFirstService(null), '/.sage/reviews', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ code: 'review-store-unavailable' })
  })
})
