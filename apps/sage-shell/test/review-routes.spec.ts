/** Figma review domain (S023): `/.sage/reviews` — device-local review reports + findings
 * behind local-system admission. Drives the REAL runner through the REAL route with the
 * REAL wiring so the store round-trip is proven end to end. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { readReviewStore } from '../src/main/matter/review-store.js'
import type { SagePaths } from '../src/profile/paths.js'

const caller = { correlation: 'review:one' } as const

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-review-route-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  return root
}

function assemble(root: string): ReturnType<typeof createUnavailableFirstService> {
  const wiring = createKnowledgeAndCollaborationWiring({ root } as SagePaths)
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
    expect(String(receipt.id)).toMatch(/^RPT-[A-Z0-9]{8}$/u)

    const read = await call(providers, '/.sage/reviews', 'GET')
    const body = await read.json() as { reports: { reportId: string }[], findings: { findingId: string, status: string }[] }
    expect(body.reports).toHaveLength(1)
    expect(body.findings).toHaveLength(1)
    expect(body.findings[0]?.status).toBe('pending')
    const store = readReviewStore(root)
    expect(store.state).toBe('read')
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
