import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  handleSageServiceRequest,
  parseApprovalAnswerRequest,
  parseApprovalGrantScopes,
} from '../src/appservice/route-skeleton.js'
import {
  createApprovalGrantHooks,
  createApprovalGrantStore,
} from '../src/main/authority/approval-grants.js'
import { createDeviceSealer } from '../src/main/matter/draft-store.js'
import { createToolsCatalogReader } from '../src/main/session/tool-catalog.js'
import { parseApprovals } from '../src/product/app/desktop/session/session-approvals.js'
import { parseToolsCatalog } from '../src/product/app/desktop/settings/tools-catalog-parser.js'
import {
  resolveExpertToolPolicy,
  summarizeApprovalRisk,
} from '../src/product/experts/expert-tool-policy.js'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let fn = cleanups.pop()
  while (fn !== undefined) {
    await fn()
    fn = cleanups.pop()
  }
})

async function makeGrantHarness(options?: {
  readonly allowFeedbackWithReadonly?: (connectorId: string) => boolean
}) {
  const dir = await mkdtemp(join(tmpdir(), 'sage-mkb07-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'approvals', 'grants.v1')
  let tick = 0
  const store = createApprovalGrantStore({
    file,
    now: () => `2026-12-01T10:00:${String(tick++).padStart(2, '0')}.000Z`,
    nextId: () => `id-${tick}`,
    randomKey: () => randomBytes(32),
    ...(options?.allowFeedbackWithReadonly === undefined
      ? {}
      : { allowFeedbackWithReadonly: options.allowFeedbackWithReadonly }),
  })
  return { dir, file, store }
}

describe('MKB-07: tiered approval-grants, tool-catalog & expert-tool-policy', () => {
  it('readonly connector grant covers kb_agent_qa retrieval tools but refuses kb_ingest_propose and unknown tools', async () => {
    const h = await makeGrantHarness()
    const grant = h.store.register({
      scope: 'connector',
      ref: 'kb_agent_qa',
      toolClass: 'readonly',
      allowedOnce: false,
      expiresAt: null,
      sourceRequestId: 'appr-100',
    })
    expect(grant).not.toBeNull()
    expect(grant?.toolClass).toBe('readonly')

    const waitBase = { matterRef: 'matter:ad-1', workspaceRoot: '/ws/ad' }
    for (const tool of [
      'mcp__kb_agent_qa__kb_search',
      'mcp__kb_agent_qa__kb_get_card',
      'mcp__kb_agent_qa__kb_stats',
      'mcp__kb_agent_qa__kb_conflicts',
      'mcp__kb_agent_qa__kb_graph_search',
    ]) {
      expect(h.store.covers({ ...waitBase, toolName: tool })?.grantId).toBe(grant?.grantId)
    }
    expect(h.store.covers({ ...waitBase, toolName: 'mcp__kb_agent_qa__kb_ingest_propose' })).toBeNull()
    expect(h.store.covers({ ...waitBase, toolName: 'mcp__kb_agent_qa__mystery_op' })).toBeNull()

    const answer = vi.fn(async () => ({ state: 'recorded' }))
    const deliver = vi.fn()
    const hooks = createApprovalGrantHooks({
      grants: h.store,
      workspaceRootOf: () => '/ws/ad',
      answer,
      deliver,
    })

    hooks.onApprovalPending({
      matterRef: 'matter:ad-1',
      requestId: 'req-ro',
      toolName: 'mcp__kb_agent_qa__kb_stats',
      reason: null,
    })
    expect(answer).toHaveBeenCalledWith({
      matterRef: 'matter:ad-1',
      requestId: 'req-ro',
      outcome: 'allowed-once',
      via: 'grant',
    })
    expect(deliver).not.toHaveBeenCalled()

    hooks.onApprovalPending({
      matterRef: 'matter:ad-1',
      requestId: 'req-write',
      toolName: 'mcp__kb_agent_qa__kb_ingest_propose',
      reason: 'write staging file',
    })
    expect(answer).toHaveBeenCalledTimes(1)
    expect(deliver).toHaveBeenCalledTimes(1)
  })

  it('unconditionally refuses persistent connector write grants', async () => {
    const h = await makeGrantHarness()
    const denied = h.store.register({
      scope: 'connector',
      ref: 'kb_agent_qa',
      toolClass: 'write',
      allowedOnce: false,
      expiresAt: null,
      sourceRequestId: 'appr-write-1',
    })
    expect(denied).toBeNull()
    expect(h.store.list()).toEqual([])

    const onceOnly = h.store.register({
      scope: 'connector',
      ref: 'kb_agent_qa',
      toolClass: 'write',
      allowedOnce: true,
      expiresAt: null,
      sourceRequestId: 'appr-write-2',
    })
    expect(onceOnly).not.toBeNull()
    expect(h.store.covers({ matterRef: 'm1', workspaceRoot: '/ws', toolName: 'mcp__kb_agent_qa__kb_ingest_propose' })?.grantId).toBe(onceOnly?.grantId)
    expect(h.store.covers({ matterRef: 'm1', workspaceRoot: '/ws', toolName: 'mcp__kb_agent_qa__kb_ingest_propose' })).toBeNull()
  })

  it('governs kb_nativo kb_feedback via explicit feedback tier and allowFeedbackWithReadonly toggle', async () => {
    let allowFeedback = false
    const h = await makeGrantHarness({ allowFeedbackWithReadonly: () => allowFeedback })

    const roGrant = h.store.register({
      scope: 'connector',
      ref: 'kb_nativo',
      toolClass: 'readonly',
      allowedOnce: false,
      expiresAt: null,
      sourceRequestId: 'appr-nat-1',
    })
    expect(roGrant).not.toBeNull()
    expect(h.store.covers({ matterRef: 'm1', workspaceRoot: undefined, toolName: 'mcp__kb_nativo__kb_search' })?.grantId).toBe(roGrant?.grantId)
    expect(h.store.covers({ matterRef: 'm1', workspaceRoot: undefined, toolName: 'mcp__kb_nativo__kb_feedback' })).toBeNull()

    allowFeedback = true
    expect(h.store.covers({ matterRef: 'm1', workspaceRoot: undefined, toolName: 'mcp__kb_nativo__kb_feedback' })?.grantId).toBe(roGrant?.grantId)
    expect(h.store.covers({ matterRef: 'm1', workspaceRoot: undefined, toolName: 'mcp__kb_nativo__kb_mutate_asset' })).toBeNull()

    allowFeedback = false
    const fbGrant = h.store.register({
      scope: 'connector',
      ref: 'kb_nativo',
      toolClass: 'feedback',
      allowedOnce: false,
      expiresAt: null,
      sourceRequestId: 'appr-nat-2',
    })
    expect(fbGrant).not.toBeNull()
    expect(fbGrant?.grantId).not.toBe(roGrant?.grantId)
    expect(h.store.covers({ matterRef: 'm1', workspaceRoot: undefined, toolName: 'mcp__kb_nativo__kb_feedback' })?.grantId).toBe(fbGrant?.grantId)
    expect(h.store.covers({ matterRef: 'm1', workspaceRoot: undefined, toolName: 'mcp__kb_nativo__kb_create_note' })).toBeNull()
  })

  it('keeps legacy sealed grants without toolClass backward compatible as all', async () => {
    const h = await makeGrantHarness()
    const keyFile = join(h.dir, 'approvals', '.device-key')
    await mkdir(join(h.dir, 'approvals'), { recursive: true })
    const sealer = createDeviceSealer({
      keyFile,
      directory: join(h.dir, 'approvals'),
      randomKey: () => randomBytes(32),
    })
    await writeFile(
      h.file,
      sealer.seal({
        schemaVersion: 'sage.approval-grants.v1',
        items: [{
          grantId: 'legacy-1',
          scope: 'connector',
          ref: 'legacy_conn',
          allowedOnce: false,
          expiresAt: null,
          createdAt: '2026-11-14T00:00:00.000Z',
          sourceRequestId: 'appr-old',
          consumedAt: null,
          revokedAt: null,
        }],
      }),
      { mode: 0o600 },
    )
    const listed = h.store.list()
    expect(listed).toHaveLength(1)
    expect(listed?.[0]).not.toHaveProperty('toolClass')
    expect(h.store.covers({ matterRef: 'm1', workspaceRoot: undefined, toolName: 'mcp__legacy_conn__any_tool' })?.grantId).toBe('legacy-1')
  })

  it('plumbs toolClass safely through route-skeleton, approvals parser & tool-catalog', async () => {
    const validBody = JSON.stringify({
      matterRef: 'm-1',
      requestId: 'req-1',
      outcome: 'allowed-once',
      grantScopes: [{ scope: 'connector', ref: 'kb_agent_qa', allowedOnce: false, expiresAt: null, toolClass: 'readonly' }],
    })
    const parsed = parseApprovalAnswerRequest(validBody)
    expect(parsed?.grantScopes).toEqual([
      { scope: 'connector', ref: 'kb_agent_qa', allowedOnce: false, expiresAt: null, toolClass: 'readonly' },
    ])

    // toolClass is rejected on non-connector scopes or unknown classes
    expect(parseApprovalGrantScopes([{ scope: 'workspace', ref: '/ws', allowedOnce: false, expiresAt: null, toolClass: 'readonly' }])).toBeUndefined()
    expect(parseApprovalGrantScopes([{ scope: 'connector', ref: 'kb_agent_qa', allowedOnce: false, expiresAt: null, toolClass: 'admin' }])).toBeUndefined()
    void handleSageServiceRequest

    const parsedApprovals = parseApprovals({
      state: 'read',
      pending: [],
      activeGrants: [{
        grantId: 'g-1',
        scope: 'connector',
        ref: 'kb_agent_qa',
        allowedOnce: false,
        expiresAt: null,
        createdAt: '2026-12-01T00:00:00Z',
        toolClass: 'readonly',
      }],
      code: null,
    })
    expect(parsedApprovals?.activeGrants?.[0]?.toolClass).toBe('readonly')

    const readCatalog = createToolsCatalogReader({
      callBridge: async () => ({
        ok: true,
        result: {
          scope: 'global',
          tools: [
            { name: 'mcp__kb_agent_qa__kb_search', description: 'search', parameterNames: ['query'], requiredParameters: ['query'] },
            { name: 'mcp__kb_agent_qa__kb_ingest_propose', description: 'propose', parameterNames: [], requiredParameters: [] },
            { name: 'mcp__kb_nativo__kb_feedback', description: 'feedback', parameterNames: [], requiredParameters: [] },
            { name: 'read_file', description: 'read', parameterNames: [], requiredParameters: [] },
          ],
        },
      }),
      grants: {
        list: () => [
          { grantId: 'g1', scope: 'connector', ref: 'kb_agent_qa', allowedOnce: false, expiresAt: null, createdAt: '2026-12-01T00:00:00Z', toolClass: 'readonly' },
          { grantId: 'g2', scope: 'connector', ref: 'kb_nativo', allowedOnce: false, expiresAt: null, createdAt: '2026-12-01T00:00:00Z', toolClass: 'feedback' },
        ],
      },
    })
    const status = await readCatalog()
    expect(status.state).toBe('read')
    if (status.state !== 'read') return
    expect(status.entries[0]?.toolClass).toBe('readonly')
    expect(status.entries[0]?.connectorGrantsByClass).toEqual({ readonly: 1, feedback: 0, write: 0, all: 0 })
    expect(status.entries[1]?.toolClass).toBe('write')
    expect(status.entries[2]?.toolClass).toBe('feedback')
    expect(status.entries[2]?.connectorGrantsByClass).toEqual({ readonly: 0, feedback: 1, write: 0, all: 0 })
    expect(status.entries[3]).not.toHaveProperty('toolClass')

    const roundTripped = parseToolsCatalog(status)
    expect(roundTripped?.state).toBe('read')
    if (roundTripped?.state === 'read') {
      expect(roundTripped.entries[0]?.toolClass).toBe('readonly')
      expect(roundTripped.entries[0]?.connectorGrantsByClass?.readonly).toBe(1)
    }
  })

  it('includes mcp in expert policies and maps summarizeApprovalRisk via classifyMcpToolClass', () => {
    expect(resolveExpertToolPolicy('MGT-001 首席风控官').allowedCategories).toContain('mcp')
    expect(resolveExpertToolPolicy('AGT-008 跨境财务精算').allowedCategories).toContain('mcp')
    expect(resolveExpertToolPolicy('AGT-030 叙事策划').allowedCategories).toContain('mcp')
    expect(resolveExpertToolPolicy('AGT-049 工程研发').allowedCategories).toContain('mcp')

    const roRisk = summarizeApprovalRisk('mcp__kb_agent_qa__kb_stats', 'stats query')
    expect(roRisk.riskLevel).toBe('low')
    expect(roRisk.badgeLabel).toContain('低风险 · 外部知识库只读检索')

    const fbRisk = summarizeApprovalRisk('mcp__kb_nativo__kb_feedback', 'up vote')
    expect(fbRisk.riskLevel).toBe('medium')
    expect(fbRisk.badgeLabel).toContain('中风险 · 提交质量回执')

    const proposeRisk = summarizeApprovalRisk('mcp__kb_agent_qa__kb_ingest_propose', 'staging')
    expect(proposeRisk.riskLevel).toBe('high')
    expect(proposeRisk.badgeLabel).toContain('高风险 · 外部连接器写操作')

    const unknownRisk = summarizeApprovalRisk('mcp__custom__mystery_op', null)
    expect(unknownRisk.riskLevel).toBe('high')
    expect(unknownRisk.badgeLabel).toContain('高风险 · 外部连接器写操作')
  })
})
