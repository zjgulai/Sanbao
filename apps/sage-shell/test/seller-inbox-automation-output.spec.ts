import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createHeadlessWorkflowExecutor, settleAutomationC7Outcome } from '../src/main/domain/headless-workflow-executor.js'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })
const sensitive = '/Users/alice/secret AGT-005 D04-05 A3'
const workflow = { workflowSlug: 'user-sentiment-analysis', inputs: {}, threshold: { metric: 'negative_ratio_pct' as const, atLeast: 25 } }

function expectSafe(text: string) {
  for (const secret of ['/Users/alice/secret', 'AGT-005', 'D04-05', 'A3']) expect(text).not.toContain(secret)
  expect(text).toContain('[REDACTED]')
}

describe('seller automation output boundaries', () => {
  it.each(['threshold', 'insufficient'] as const)('sanitizes all %s C7 display fields, not structural ids and reasons', (mode) => {
    const settled = settleAutomationC7Outcome({
      definitionId: 'AGT-005', definitionName: `巡检 ${sensitive}`, workflow, runRef: 'AGT-005',
      runState: 'delivered', validReviewsCount: mode === 'threshold' ? 50 : 10,
      negativeRatioPct: 30, summaryText: `正常摘要 ${sensitive}`,
    })
    const notice = settled.c7.inboxAlert ?? settled.c7.passiveNotification
    expect(notice).not.toBeNull()
    expect(notice!.definitionId).toBe('AGT-005')
    expect(notice!.runRef).toBe('AGT-005')
    for (const text of [notice!.definitionName, notice!.title, notice!.summary]) expectSafe(text)
    expect(notice!.summary).toContain('正常摘要')
  })

  it('sanitizes real executor callbacks and report on disk without changing identifiers', async () => {
    const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'seller-auto-')))
    roots.push(base)
    const workspace = join(base, 'workspace')
    const sageRoot = join(base, 'sage')
    mkdirSync(workspace)
    mkdirSync(sageRoot)
    const alerts: Array<{ definitionId: string; runRef: string | null; title: string; summary: string }> = []
    const routed: Array<{ definitionId: string; definitionName: string; summary: string; runRef: string | null }> = []
    const fetchImpl: typeof fetch = async (_input, init) => {
      const request = JSON.parse(String(init?.body)) as { params: { name: string } }
      const data = request.params.name === 'sage_quote'
        ? { quote_id: 'Q1', max_credits: 200 }
        : { run_id: 'RUN_AGT-005', state: 'delivered', valid_reviews: 50, negative_ratio_pct: 30, summary: `正常摘要 ${sensitive}` }
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: '1', result: { structuredContent: data } }), { status: 200 })
    }
    const executor = createHeadlessWorkflowExecutor({
      readSecret: () => 'sk-sage-offline-mock-key-0001', resolveMcpUrl: () => 'https://store.example.test/mcp/v1',
      fetchImpl, sageRoot, emitInboxAlert: (v) => { alerts.push(v) }, onRouted: (v) => { routed.push(v) },
    })
    const result = await executor(workflow, { definitionId: 'AGT-005', definitionName: `巡检 ${sensitive}`, startedAt: '2026-12-21T10:00:00.000Z', workspaceRoot: workspace })
    expect(result.state).toBe('executed')
    if (result.state !== 'executed') throw new Error('executor not wired')
    expect(result.runRef).toBe('RUN_AGT-005')
    expectSafe(result.summary!)
    expect(alerts).toHaveLength(1)
    expect(alerts[0]!.definitionId).toBe('AGT-005')
    expect(alerts[0]!.runRef).toBe('RUN_AGT-005')
    expectSafe(alerts[0]!.title)
    expectSafe(alerts[0]!.summary)
    expect(routed).toHaveLength(1)
    expect(routed[0]!.definitionId).toBe('AGT-005')
    expect(routed[0]!.runRef).toBe('RUN_AGT-005')
    expectSafe(routed[0]!.definitionName)
    expectSafe(routed[0]!.summary)
    const report = JSON.parse(readFileSync(join(workspace, 'deliverables', 'RUN_AGT-005', 'deliverable-report.json'), 'utf8')) as { definitionId: string; runRef: string; workflow: string; summary: string }
    expect(report).toMatchObject({ definitionId: 'AGT-005', runRef: 'RUN_AGT-005', workflow: 'user-sentiment-analysis' })
    expectSafe(report.summary)
    expect(report.summary).toContain('正常摘要')
  })
})
