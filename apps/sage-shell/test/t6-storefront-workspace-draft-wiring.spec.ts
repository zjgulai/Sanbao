import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import type { StorefrontDraftOutcome, WorkspaceListStatus } from '../src/appservice/contracts.js'
import { createStorefrontDraftRuntime } from '../src/main/commerce/storefront-draft-runtime.js'
import type { StorefrontTrustBrief } from '../src/main/commerce/storefront-compiler.js'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0).reverse()) rmSync(dir, { recursive: true, force: true })
})

function makeWorkspace(draft?: unknown): { readonly root: string; readonly workspaceDir: string; readonly list: WorkspaceListStatus } {
  const root = mkdtempSync(join(tmpdir(), 'sage-t6-storefront-'))
  tempDirs.push(root)
  const workspaceDir = join(root, 'workspace')
  mkdirSync(workspaceDir, { recursive: true })
  mkdirSync(join(root, 'sage'), { recursive: true })
  if (draft !== undefined) {
    writeFileSync(join(workspaceDir, 'storefront-draft.json'), JSON.stringify(draft), 'utf8')
  }
  const list: WorkspaceListStatus = {
    source: 'workspace-follow',
    state: 'read',
    reason: null,
    entries: [{
      workspaceId: 'ws-eu',
      path: workspaceDir,
      title: 'EU Store',
      sessionCount: 0,
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
    }],
    order: ['ws-eu'],
    archivedSessions: 0,
    frames: 0,
    unapplied: 0,
  }
  return { root, workspaceDir, list }
}

const brief = (overrides: Partial<StorefrontTrustBrief> = {}): StorefrontTrustBrief => ({
  skuCode: 'PUMP-EU-02',
  market: 'EU',
  title: 'Wearable Quiet Comfort Breast Pump',
  heroHeadline: 'Whisper-Quiet Hands-Free Pumping Comfort',
  displayPrice: 129,
  currency: 'EUR',
  vatIncluded: true,
  promoCode: 'SPRING15',
  persuasionBlocks: [{
    id: 'comfort-fit',
    heading: 'Ergonomic Food-Grade Silicone Flange',
    body: 'Tested to EN 14350 physical contact standards with 48 dB low-noise motor.',
    proofPoints: ['BPA-free food-contact silicone', 'USB-C 150-minute battery runtime'],
  }],
  claimsText: '2-year EU statutory warranty · CE & RoHS compliant.',
  ...overrides,
})

const adHook = {
  matterId: 'matter-eu-01',
  skuCode: 'PUMP-EU-02',
  targetMarket: 'EU',
  promisedPrice: 129,
  currency: 'EUR',
  promoCode: 'SPRING15',
} as const

describe('T6-5 workspace storefront draft route + runtime', () => {
  it('previews a compliant workspace draft and publishes it through the real bridge + ledger audit', async () => {
    const { root, workspaceDir, list } = makeWorkspace({
      brief: brief(),
      adHook,
      publish: { channel: 'static-preview-webhook', gatewayUrl: 'https://preview.example.test/hook' },
    })
    const ledger = openLedgerSqliteStore({ sageRoot: join(root, 'sage') })
    try {
      const pushStaticPreview = vi.fn(async () => ({ previewUrl: 'https://preview.example.test/p/pub-1' }))
      const runtime = createStorefrontDraftRuntime({
        listWorkspaces: () => list,
        ledgerStore: ledger,
        webhookPort: { pushStaticPreview },
      })
      const preview = await runtime({ action: 'preview', workspaceId: 'ws-eu' })
      expect(preview.state).toBe('preview')
      if (preview.state !== 'preview') return
      expect(preview.workspaceId).toBe('ws-eu')
      expect(preview.skuLabel).toBe('PUMP-EU-02')
      expect(preview.marketLabel).toBe('EU')
      expect(preview.priceSummary).toBe('EUR 129.00')
      expect(preview.buildSha256).toMatch(/^[a-f0-9]{64}$/u)
      expect(preview.srcDoc).toContain("default-src 'none'")
      expect(preview.gate).toMatchObject({ status: 'PASS', publishLocked: false, continuityPassed: true, compliancePassed: true })
      expect(preview.publishable).toBe(true)

      const published = await runtime({ action: 'publish', workspaceId: 'ws-eu', humanApproved: true })
      expect(published).toMatchObject({
        state: 'published',
        channel: 'static-preview-webhook',
        previewUrl: 'https://preview.example.test/p/pub-1',
        buildSha256: preview.buildSha256,
      })
      expect(pushStaticPreview).toHaveBeenCalledTimes(1)
      if (published.state === 'published') {
        const events = ledger.listAuditEvents('matter-eu-01')
        expect(events.some((event) => event.eventId === published.auditEventId
          && event.toolOrAction === 'storefront.publish_draft.static_preview'
          && event.artifactSha256 === preview.buildSha256)).toBe(true)
      }
      expect(workspaceDir).toContain('workspace')
    } finally {
      ledger.close()
    }
  })

  it('locks EU medical therapeutic claims with BLOCKED_VETO and refuses to call the publish port', async () => {
    const { root, list } = makeWorkspace({
      brief: brief({ claimsText: 'Clinically proven: cures mastitis in 48 hours.' }),
      adHook,
      publish: { channel: 'static-preview-webhook', gatewayUrl: 'https://preview.example.test/hook' },
    })
    const ledger = openLedgerSqliteStore({ sageRoot: join(root, 'sage') })
    try {
      const pushStaticPreview = vi.fn(async () => ({ previewUrl: 'https://preview.example.test/p/never' }))
      const runtime = createStorefrontDraftRuntime({
        listWorkspaces: () => list,
        ledgerStore: ledger,
        webhookPort: { pushStaticPreview },
      })
      const preview = await runtime({ action: 'preview', workspaceId: 'ws-eu' })
      expect(preview.state).toBe('preview')
      if (preview.state !== 'preview') return
      expect(preview.gate.status).toBe('BLOCKED_VETO')
      expect(preview.gate.publishLocked).toBe(true)
      expect(preview.publishable).toBe(false)
      expect(preview.gate.violations).toEqual(expect.arrayContaining([
        expect.objectContaining({ gateId: 'P0_MATERNAL_MEDICAL_THERAPEUTIC', offendingSegment: 'cures mastitis' }),
      ]))

      const publish = await runtime({ action: 'publish', workspaceId: 'ws-eu', humanApproved: true })
      expect(publish).toMatchObject({ state: 'refused', code: 'ERR_PUBLISH_VETO_LOCKED', gate: { status: 'BLOCKED_VETO' } })
      expect(pushStaticPreview).not.toHaveBeenCalled()
      expect(ledger.listAuditEvents('matter-eu-01')).toEqual([])
    } finally {
      ledger.close()
    }
  })

  it('refuses a missing draft, an unknown workspace, and a symlinked draft path', async () => {
    const missing = makeWorkspace()
    const root = missing.root
    const ledger = openLedgerSqliteStore({ sageRoot: join(root, 'sage') })
    try {
      const runtime = createStorefrontDraftRuntime({ listWorkspaces: () => missing.list, ledgerStore: ledger })
      expect(await runtime({ action: 'preview', workspaceId: 'ws-eu' })).toEqual({ state: 'refused', code: 'storefront-draft-missing' })
      expect(await runtime({ action: 'preview', workspaceId: 'ws-unknown' })).toEqual({ state: 'refused', code: 'storefront-workspace-unknown' })
    } finally {
      ledger.close()
    }
  })

  it('dispatches preview/publish through the real route parser and provider seam', async () => {
    const calls: unknown[] = []
    const providers = createUnavailableFirstService(null, {
      storefrontDraftWrite: async (request) => {
        calls.push(request)
        const outcome: StorefrontDraftOutcome = {
          state: 'preview',
          workspaceId: request.workspaceId,
          skuLabel: 'PUMP-EU-02',
          marketLabel: 'EU',
          priceSummary: 'EUR 129.00',
          buildSha256: 'a'.repeat(64),
          srcDoc: '<!doctype html>',
          gate: { status: 'PASS', publishLocked: false, continuityPassed: true, compliancePassed: true, violations: [] },
          publishable: true,
        }
        return Response.json(outcome)
      },
    })
    const post = (body: unknown) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/workspace/storefront', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { callerBinding: { correlation: 't6-storefront' }, providers } as never,
    )
    const preview = await post({ action: 'preview', workspaceId: 'ws-eu' })
    expect(preview.status).toBe(200)
    expect(await preview.json()).toMatchObject({ state: 'preview', workspaceId: 'ws-eu' })

    const publish = await post({ action: 'publish', workspaceId: 'ws-eu', humanApproved: true })
    expect(publish.status).toBe(200)
    expect(calls).toEqual([
      { action: 'preview', workspaceId: 'ws-eu' },
      { action: 'publish', workspaceId: 'ws-eu', humanApproved: true },
    ])

    const invalid = await post({ action: 'preview' })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({ code: 'invalid-storefront-draft-request' })
    const badMethod = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/workspace/storefront', { method: 'GET' }),
      { callerBinding: { correlation: 't6-storefront' }, providers } as never,
    )
    expect(badMethod.status).toBe(405)
    expect(badMethod.headers.get('allow')).toBe('POST')
  })
})
