/** Figma billing domain (S064/S066, DB-3, Q-L1): `/.sage/billing` — device-local
 * estimate records + price book behind local-system admission. Drives the REAL
 * runner through the REAL route with the REAL wiring so aggregation is proven
 * end to end against the real usage ledgers. */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { readBillingStore } from '../src/main/commerce/billing-store.js'
import type { SagePaths } from '../src/profile/paths.js'

const caller = { correlation: 'billing:one' } as const

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-billing-route-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  return root
}

async function seedUsage(root: string): Promise<void> {
  await mkdir(join(root, 'matters'), { recursive: true })
  await mkdir(join(root, 'playbooks'), { recursive: true })
  const at = new Date().toISOString()
  await writeFile(join(root, 'matters', 'flow-runs.json'), JSON.stringify([
    { runId: 'flr-1', flowId: 'wf-1', ownerExpertIds: ['AGT-015'], handoffContract: '', failurePolicy: 'completed-with-failures', recordedAt: at },
  ]), 'utf8')
  await writeFile(join(root, 'matters', 'review-reports.json'), JSON.stringify([
    { reportId: 'RPT-1', matterId: 'm', artifactId: null, verdict: 'pass', expertIds: [], createdAt: at, updatedAt: at },
  ]), 'utf8')
  await writeFile(join(root, 'matters', 'outcomes.json'), JSON.stringify([
    { outcomeId: 'out-1', verdict: 'ok', maxIterations: 1, evaluatedAt: at },
  ]), 'utf8')
  await writeFile(join(root, 'playbooks', 'runs.json'), JSON.stringify([
    { runRef: 'run-1', playbookRef: 'pb-1', playbookName: '巡检', stepCount: 3, startedAt: at },
  ]), 'utf8')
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
    ...wiring.billingWiring,
  })
}

function call(
  providers: ReturnType<typeof createUnavailableFirstService>,
  path: string,
  method: string,
  body?: unknown,
) {
  return handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    }),
    { callerBinding: caller, providers },
  )
}

describe('billing routes', () => {
  it('GET /.sage/billing answers empty records plus the default price book on a fresh root', async () => {
    const response = await call(assemble(await freshRoot()), '/.sage/billing', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body.records).toEqual([])
    expect((body.priceBook as { units: unknown[] }).units).toHaveLength(4)
    expect(typeof body.capturedAt).toBe('string')
  })

  it('price-book-update → billing-generate → GET round-trips a real estimate', async () => {
    const root = await freshRoot()
    await seedUsage(root)
    const providers = assemble(root)
    const period = new Date().toISOString().slice(0, 7)

    const price = await call(providers, '/.sage/billing', 'POST', {
      action: 'price-book-update',
      units: [
        { unit: 'flow-run', unitPrice: 2 },
        { unit: 'review-report', unitPrice: 1.5 },
        { unit: 'outcome-evaluation', unitPrice: 0.5 },
        { unit: 'playbook-run', unitPrice: 3 },
      ],
    })
    expect((await price.json() as Record<string, unknown>).state).toBe('saved')

    const gen = await call(providers, '/.sage/billing', 'POST', { action: 'billing-generate', period })
    const receipt = await gen.json() as Record<string, unknown>
    expect(receipt.state).toBe('saved')
    expect(String(receipt.id)).toMatch(/^BILL-[A-Z0-9]{8}$/u)

    const read = await call(providers, '/.sage/billing', 'GET')
    const body = await read.json() as { records: { period: string, amount: number, sourceBreakdown: { unit: string, count: number }[] }[] }
    expect(body.records).toHaveLength(1)
    expect(body.records[0]?.period).toBe(period)
    expect(body.records[0]?.amount).toBe(7)
    const counts = new Map(body.records[0]!.sourceBreakdown.map((line) => [line.unit, line.count]))
    expect(counts.get('flow-run')).toBe(1)
    expect(counts.get('review-report')).toBe(1)
    expect(counts.get('outcome-evaluation')).toBe(1)
    expect(counts.get('playbook-run')).toBe(1)

    const store = readBillingStore(root)
    expect(store.state === 'read' && store.records.length === 1).toBe(true)
  })

  it('rejects malformed bodies with invalid-billing-request and writes nothing', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    for (const body of [
      '{not json',
      { action: 'billing-generate', period: '2026-13' },
      { action: 'billing-generate', period: 202611 },
      { action: 'price-book-update' },
      { action: 'price-book-update', units: [] },
      { action: 'price-book-update', units: [{ unit: 'token', unitPrice: 1 }] },
      { action: 'price-book-update', units: [{ unit: 'flow-run', unitPrice: -5 }] },
      { action: 'price-book-update', units: [{ unit: 'flow-run', unitPrice: 1 }, { unit: 'flow-run', unitPrice: 2 }] },
      { action: 'unknown' },
    ]) {
      const response = await call(providers, '/.sage/billing', 'POST', body)
      expect(response.status).toBe(400)
      const parsed = await response.json() as Record<string, unknown>
      expect(parsed.code).toBe('invalid-billing-request')
    }
    const store = readBillingStore(root)
    expect(store.state === 'read' && store.records.length === 0).toBe(true)
  })

  it('answers the named unavailable code while the provider is absent', async () => {
    const response = await call(createUnavailableFirstService(null), '/.sage/billing', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ code: 'billing-unavailable' })
  })
})
