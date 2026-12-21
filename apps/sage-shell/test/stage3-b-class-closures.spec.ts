/**
 * Comprehensive verification suite for Stage 3 B-class local GA closures (ADR-0664):
 * - B1.1 Opt-in headless workflow_ref executor (`STORE_MCP_API_KEY` + Store `/mcp/v1`) preserving CB1
 * - B1.2 `open_workspace_writeback` contained draft materialization
 * - B1.3 / B1.4 Inbox default `'platform'` + remote IM `/status` & `/stop` command handling
 * - B1.5 Configurable email notification relay (`EMAIL_NOTIFICATION_CREDENTIAL`)
 * - B3.1 Chat `< 1/2 >` multi-branch turn projection
 * - B3.2 `.zip` (`bundle.zip`) multi-file skill archive scanning, source token re-verification & `0o700` script perms
 * - B3.3 53-seat ExpertToolPolicy runtime enforcement, `workspace_memory_read`/`write` MCP tools, & orphan cleanup
 */
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { resolveBuiltinSeatPolicy, resolveSeatRuntimeToolCategories, toolCategoryOf } from '../src/base/expert-tool-policy-core.js'
import { classifyMcpToolClass } from '../src/base/mcp-tool-classifier.js'
import { installProgressiveToolDisclosure } from '../src/host/progressive-tool-disclosure.js'
import { handleCommerceMcpMessage } from '../src/main/commerce-mcp-server.js'
import { createBusinessActionExecutor } from '../src/main/main-session-satellites.js'
import { createHeadlessWorkflowExecutor, parseStoreMcpCredential } from '../src/main/domain/headless-workflow-executor.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { scanSkillBundleZip } from '../src/main/extensions/skill-bundle-scan.js'
import { installSkillZipArchive } from '../src/main/extensions/skill-install.js'
import { handleInboxRemoteCommand, parseInboxRemoteCommand } from '../src/main/inbox/inbox-remote-commands.js'
import { authenticateImSenderMessage, rememberImSenderCandidate } from '../src/main/inbox/im-sender-evidence.js'
import { cleanupOrphanSideSessions, readWorkspaceMemoryMd } from '../src/main/memory/workspace-memory-md.js'
import { createConfigurableEmailRelay, dispatchEmailNotification, parseEmailDeliveryCredential } from '../src/main/notification/email-delivery.js'
import { pickSkillSource } from '../src/main/source/source-pick.js'
import { verifySourceToken } from '../src/main/source/source-token-store.js'
import { EXPERT_REGISTRY } from '../src/product/expert-registry.generated.js'
import { resolveExpertToolPolicy } from '../src/product/experts/expert-tool-policy.js'
import type { ConversationNode } from '../src/product/app/desktop/session/session-assembly.js'
import { projectNodesForSelectedBranches } from '../src/product/app/desktop/session/session-branch-projection.js'

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('Stage 3 B-class local GA closures (ADR-0664)', () => {
  it('B1.1: preserves workflow-executor-not-wired when unconfigured and executes Store /mcp/v1 when STORE_MCP_API_KEY is configured', async () => {
    const dir = makeTempDir('sage-b11-')
    let seq = 0
    const nextId = () => `id-${String(++seq)}`
    const now = () => '2026-12-14T10:00:00.000Z'
    const randomKey = () => Buffer.alloc(32, 7)

    let configuredSecret: string | null = null
    const routedEvents: string[] = []
    const fetchCalls: string[] = []
    const mockFetch: typeof fetch = async (_url, init) => {
      const rpc = JSON.parse(String(init?.body ?? '{}')) as { params?: { name?: string } }
      const toolName = rpc.params?.name ?? ''
      fetchCalls.push(toolName)
      if (toolName === 'sage_quote') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0', id: 'q',
          result: { structuredContent: { quote_id: 'Q-9001', needs_confirm: false, blocked: false } },
        }), { status: 200 })
      }
      if (toolName === 'sage_run') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0', id: 'r',
          result: { structuredContent: { run_id: 'R-9001', state: 'running' } },
        }), { status: 200 })
      }
      return new Response(JSON.stringify({
        jsonrpc: '2.0', id: 'g',
        result: {
          structuredContent: {
            run_id: 'R-9001',
            state: 'delivered',
            negative_ratio_pct: 24.5,
            summary: 'B099887766 负评占比 24.5%',
            deliverables: [{ kind: 'markdown', name: 'report.md' }],
          },
        },
      }), { status: 200 })
    }

    const executor = createHeadlessWorkflowExecutor({
      readSecret: () => configuredSecret,
      resolveMcpUrl: () => 'https://store.example.test/mcp/v1',
      fetchImpl: mockFetch,
      pollIntervalMs: 0,
      sleep: async () => {},
      onRouted: (ev) => { routedEvents.push(`${ev.routing.deliverable}:${String(ev.routing.inbox)}:${ev.runRef ?? ''}`) },
    })

    const store = createAutomationStore({
      definitionsFile: join(dir, 'defs.v1'),
      runsFile: join(dir, 'runs.v1'),
      now,
      nextId,
      randomKey,
      canExecuteWorkflow: () => parseStoreMcpCredential(configuredSecret) !== null,
      executeWorkflow: executor,
    })

    const saved = store.writeRequest({
      operation: 'save',
      definition: {
        name: 'VOC 差评巡检',
        schedule: { kind: 'manual' },
        playbookRef: null,
        contentKind: 'workflow_ref',
        workflow: {
          workflowSlug: 'user-sentiment-analysis',
          inputs: { product_ref: 'B099887766', review_window_days: 90 },
          threshold: { metric: 'negative_ratio_pct', atLeast: 15 },
        },
        enabled: true,
      },
    })
    expect(saved.state).toBe('saved')
    if (saved.state !== 'saved') throw new Error('expected saved')

    // Unconfigured: must remain honest skipped / workflow-executor-not-wired
    const unconfiguredRun = store.writeRequest({ operation: 'run-now', definitionId: saved.definition.definitionId })
    expect(unconfiguredRun).toMatchObject({ state: 'ran', run: { outcome: 'skipped', reason: 'workflow-executor-not-wired' } })
    expect(fetchCalls).toEqual([])

    // Configured with STORE_MCP_API_KEY: quotes, runs, polls, and triggers E12 routing
    configuredSecret = 'sk-sage-test-api-key-123456'
    const configuredRun = store.writeRequest({ operation: 'run-now', definitionId: saved.definition.definitionId })
    expect(configuredRun).toMatchObject({ state: 'ran', run: { outcome: 'running' } })

    await vi.waitFor(() => {
      const ledger = store.read()
      const last = ledger?.runs.at(-1)
      expect(last?.outcome).toBe('succeeded')
      expect(last?.playbookRunRef).toBe('R-9001')
    })
    expect(fetchCalls).toEqual(['sage_quote', 'sage_run', 'sage_get_run'])
    expect(routedEvents).toEqual(['成果:true:R-9001'])
  })

  it('B1.2: open_workspace_writeback materializes contained drafts without clobbering existing files', async () => {
    const root = makeTempDir('sage-b12-')
    const ws = join(root, 'ws')
    mkdirSync(ws, { recursive: true })
    writeFileSync(join(ws, 'listing.md'), 'original-content', 'utf8')

    const openedPaths: string[] = []
    const executor = createBusinessActionExecutor({
      trustedDefaultWorkspaceRoot: () => ws,
      readLiveMcpTools: async () => ({ state: 'unavailable' }),
      sendWithSelections: async () => ({ state: 'refused', code: 'unused' }),
      createDraft: () => undefined,
      signedIn: () => false,
      openWorkspacePath: async (p) => { openedPaths.push(p); return '' },
      nextReceiptSuffix: () => 'r1',
    })

    const res = await executor({
      id: 'act-1',
      intent: 'open_workspace_writeback',
      label: '写回草稿',
      payload: { path: 'listing.md', content: 'Updated bullet points for DE market' },
    }, 'matter-1')

    expect(res).toEqual({ ok: true, receiptId: 'ba-exec:r1' })
    expect(readFileSync(join(ws, 'listing.md'), 'utf8')).toBe('original-content')
    expect(readFileSync(join(ws, 'listing.draft.md'), 'utf8')).toBe('Updated bullet points for DE market')
    expect(openedPaths[0]).toContain('listing.draft.md')

    // Reject path traversal
    const escaped = await executor({
      id: 'act-2',
      intent: 'open_workspace_writeback',
      label: '越权测试',
      payload: { path: '../outside.md', content: 'bad' },
    }, 'matter-1')
    expect(escaped).toEqual({ ok: false, code: 'workspace-path-outside-root' })
  })

  it('B1.4: parses and executes /status and /stop commands only on verified senders of active platform channels', async () => {
    expect(parseInboxRemoteCommand('/status')).toEqual({ command: 'status' })
    expect(parseInboxRemoteCommand('/stop matter:abc')).toEqual({ command: 'stop', target: 'matter:abc' })
    expect(parseInboxRemoteCommand('hello world')).toBeNull()
    expect(parseInboxRemoteCommand('/matters')).toEqual({ command: 'matters' })
    // The dot is the nonce/signature separator of an approval code, so it must parse; anything
    // malformed beyond the grammar is refused before the store ever sees it.
    expect(parseInboxRemoteCommand('/approve abc.def')).toEqual({ command: 'approve', target: 'abc.def' })
    expect(parseInboxRemoteCommand('/approve bad token!')).toBeNull()
    expect(parseInboxRemoteCommand('/reject abc_def-1.2')).toEqual({ command: 'reject', target: 'abc_def-1.2' })
    expect(parseInboxRemoteCommand('/approve AAAA')).toEqual({ command: 'approve', target: 'AAAA' })

    const platformChannel = {
      channelId: 'INB-11112222',
      type: 'feishu' as const,
      source: 'platform' as const,
      name: 'Ops',
      chatId: 'oc_1',
      credentialsRef: 'FEISHU_APP_CREDENTIAL',
      wakePolicy: { mode: 'poll' as const, intervalSec: 60 },
      deliveryMode: 'realtime' as const,
      status: 'active' as const,
      lastPollAt: null,
      lastError: null,
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
    }
    // A message only carries an authorized sender once a provider has stamped it over its own
    // authenticated transport. The test reproduces that exact two-step, not a hand-written claim.
    const verified = (externalId: string, text: string) => {
      const message = { externalId, senderName: 'Boss', text }
      rememberImSenderCandidate(message, 'ou_boss_001')
      expect(authenticateImSenderMessage(message, platformChannel.channelId, 'feishu')).toBe(true)
      return message
    }

    // Negative control: an unstamped message must never reach the handler.
    const stopSpy = vi.fn(async (target?: string) => ({ stopped: true, summary: `stopped:${target ?? 'all'}` }))
    const unverified = await handleInboxRemoteCommand({
      channel: platformChannel,
      message: { externalId: 'm0', senderName: 'Boss', text: '/stop m-9' },
      handlers: { stopActiveSession: stopSpy },
    })
    expect(unverified.replyText).toContain('未认证')
    expect(stopSpy).not.toHaveBeenCalled()

    const stopRes = await handleInboxRemoteCommand({
      channel: platformChannel,
      message: verified('m1', '/stop m-9'),
      handlers: { stopActiveSession: stopSpy },
    })
    expect(stopRes).toEqual({ handled: true, command: 'stop', replyText: 'stopped:m-9' })

    const sensitive = '/Users/alice/secret AGT-005 D04-05 A3'
    const statusRes = await handleInboxRemoteCommand({
      channel: platformChannel,
      message: verified('m3', '/status'),
      handlers: { readStatusSummary: () => `状态 ${sensitive} https://store.example.test/AGT-005?code=D04-05#A3` },
    })
    expect(statusRes.replyText).toContain('https://store.example.test/AGT-005?code=D04-05#A3')
    for (const secret of ['/Users/alice/secret', 'AGT-005', 'D04-05', 'A3']) expect(statusRes.replyText!.replace('https://store.example.test/AGT-005?code=D04-05#A3', '')).not.toContain(secret)
    expect(statusRes.replyText).toContain('[REDACTED]')
    const sensitiveStop = await handleInboxRemoteCommand({
      channel: platformChannel,
      message: verified('m4', '/stop'),
      handlers: { stopActiveSession: async () => ({ stopped: true, summary: `已停止 ${sensitive} run-42` }) },
    })
    for (const secret of ['/Users/alice/secret', 'AGT-005', 'D04-05', 'A3']) expect(sensitiveStop.replyText).not.toContain(secret)
    expect(sensitiveStop.replyText).toContain('run-42')
    expect(sensitiveStop.replyText).toContain('[REDACTED]')

    const fileRes = await handleInboxRemoteCommand({
      channel: { ...platformChannel, source: 'file' },
      message: { externalId: 'm2', senderName: 'Boss', text: '/status' },
      handlers: { readStatusSummary: () => 'active' },
    })
    expect(fileRes).toEqual({ handled: false })
  })

  it('B1.5: validates email webhook / smtps targets and fails safely when unconfigured or SSRF', async () => {
    expect(parseEmailDeliveryCredential(null)).toBeNull()
    expect(parseEmailDeliveryCredential(JSON.stringify({
      mode: 'webhook',
      url: 'https://169.254.169.254/latest',
      from: 'sage@example.com',
      to: 'ops@example.com',
    }))).toBeNull()

    const parsed = parseEmailDeliveryCredential(JSON.stringify({
      mode: 'webhook',
      url: 'https://mail-relay.example.com/v1/send',
      apiKey: 'secret-relay-key',
      from: 'noreply@example.com',
      to: ['owner@example.com'],
    }))
    expect(parsed?.mode).toBe('webhook')

    const posted: unknown[] = []
    const ok = await dispatchEmailNotification(parsed!, { title: 'Test Alert', body: 'Hello' }, {
      fetchImpl: async (_url, init) => { posted.push(JSON.parse(String(init?.body))); return new Response('{}', { status: 202 }) },
    })
    expect(ok).toBe(true)
    expect(posted).toEqual([{ from: 'noreply@example.com', to: ['owner@example.com'], subject: 'Test Alert', text: 'Hello' }])

    // Unconfigured relay is silent no-op
    const relay = createConfigurableEmailRelay({ readSecret: () => null })
    expect(() => relay('A', 'B')).not.toThrow()
  })

  it('B3.1: projects selected branch turn replies when switching < 1/2 > across edit versions', () => {
    const nodes: ConversationNode[] = [
      { kind: 'user', key: 'u0', requestId: 'req-0', text: 'Original prompt', attachments: [], version: null, flatIndex: 0 },
      { kind: 'answer', key: 'a0', turn: 0, markdown: 'Answer branch 1', streaming: false, reasoning: null, flatIndex: 1 },
      { kind: 'user', key: 'u1', requestId: 'req-1', text: 'Edited prompt', attachments: [], version: null, flatIndex: 2 },
      { kind: 'answer', key: 'a1', turn: 1, markdown: 'Answer branch 2', streaming: false, reasoning: null, flatIndex: 3 },
    ]
    const edits = [{
      editId: 'edit-1',
      messageRef: 'req-0',
      originalText: 'Original prompt',
      activeVersion: 1,
      versions: [{
        version: 1,
        text: 'Edited prompt',
        savedAt: '2026-12-14T00:00:00.000Z',
        requestId: 'req-1',
        submission: 'effective' as const,
        submittedAt: '2026-12-14T00:01:00.000Z',
        code: null,
      }],
    }]

    const branch0 = projectNodesForSelectedBranches(nodes, edits, { 'req-0': 0 })
    expect(branch0.map((n) => n.key)).toEqual(['u0', 'a0'])

    const branch1 = projectNodesForSelectedBranches(nodes, edits, { 'req-0': 1 })
    expect(branch1.map((n) => n.key)).toEqual(['u0', 'a1'])
  })

  it('B3.2: validates bundle.zip multi-file Python skills, rejects zip-slip, re-verifies source token, and sets 0700 on scripts', () => {
    const goodZip = zipSync({
      'my-calc-skill/SKILL.md': strToU8('---\nname: my-calc-skill\nversion: 1.2.0\n---\nRun calc\n'),
      'my-calc-skill/scripts/calc.py': strToU8('print("ok")\n'),
    }, { mtime: new Date('2026-01-01T00:00:00Z') })
    const scanned = scanSkillBundleZip(goodZip, 'bundle.zip')
    expect(scanned.ok).toBe(true)
    if (scanned.ok) {
      expect(scanned.id).toBe('my-calc-skill')
      expect(scanned.files.map((f) => f.path)).toEqual(['SKILL.md', 'scripts/calc.py'])
    }

    const dir = makeTempDir('sage-b32-')
    const harnessHome = join(dir, 'harness')
    const zipPath = join(dir, 'bundle.zip')
    writeFileSync(zipPath, goodZip)

    const picked = pickSkillSource([join(dir, 'protected')], zipPath)
    expect(picked.state).toBe('picked')
    if (picked.state !== 'picked') throw new Error('expected picked')
    expect(picked.fileCount).toBe(2)

    const verified = verifySourceToken(picked.token, 'skill-bundle', [join(dir, 'protected')])
    expect(verified.state).toBe('verified')
    if (verified.state === 'verified') {
      expect(verified.files.map((f) => f.path)).toEqual(['SKILL.md', 'scripts/calc.py'])
    }

    const installed = installSkillZipArchive(harnessHome, null, goodZip)
    expect(installed.state).toBe('installed')
    const pyMode = statSync(join(harnessHome, 'skills/my-calc-skill/scripts/calc.py')).mode & 0o777
    const mdMode = statSync(join(harnessHome, 'skills/my-calc-skill/SKILL.md')).mode & 0o777
    expect(pyMode & 0o100).toBe(0o100)
    expect(mdMode).toBe(0o600)

    const evilZip = zipSync({
      '../escape.py': strToU8('evil'),
      'SKILL.md': strToU8('---\nname: evil\n---\n'),
    }, { mtime: new Date('2026-01-01T00:00:00Z') })
    const evilScan = scanSkillBundleZip(evilZip, 'evil.zip')
    expect(evilScan).toEqual({ ok: false, code: 'skill-archive-invalid' })
  })

  it('B3.3: aligns all 53 experts between base policy and product registry, enforces runtime tool narrowing, supports workspace memory MCP tools, and prunes orphan sessions', async () => {
    for (const expert of EXPERT_REGISTRY.experts) {
      const basePolicy = resolveBuiltinSeatPolicy(expert.id)
      const productPolicy = resolveExpertToolPolicy({ expertId: expert.id })
      expect(basePolicy.profileId).toBe(productPolicy.profileId)
      expect(basePolicy.allowedCategories).toEqual(productPolicy.allowedCategories)
    }

    const listeners: Array<(exec: Record<string, unknown>, next: () => Promise<{ kind: string }>) => Promise<unknown>> = []
    const registry = installProgressiveToolDisclosure({
      on(_event, listener) { listeners.push(listener as never) },
    })
    const mgtAllowed = resolveSeatRuntimeToolCategories('mgt-001')
    expect(mgtAllowed).toBeDefined()
    registry.bindSessionSeat('sess-mgt', { presetId: 'mgt-001', allowedToolCategories: mgtAllowed })

    const hook = listeners[0]!
    const deniedBash = await hook({ name: 'bash', sessionId: 'sess-mgt' }, async () => ({ kind: 'allow' }))
    expect(deniedBash).toMatchObject({ kind: 'deny' })
    const allowedRead = await hook({ name: 'read_file', sessionId: 'sess-mgt' }, async () => ({ kind: 'allow' }))
    expect(allowedRead).toEqual({ kind: 'allow' })

    // workspace_memory_read / write classification & MCP execution
    expect(classifyMcpToolClass('mcp__sage_commerce_operators__workspace_memory_read')).toBe('readonly')
    expect(classifyMcpToolClass('mcp__sage_commerce_operators__workspace_memory_write')).toBe('write')

    const ws = makeTempDir('sage-b33-ws-')
    const writeResp = handleCommerceMcpMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'workspace_memory_write', arguments: { workspaceRoot: ws, section: 'DE Compliance', rule: '德国站电池品类须具备 BattG 与 WEEE 注册编号' } },
    })
    expect((writeResp?.result as { isError?: boolean }).isError).toBe(false)
    const memRead = readWorkspaceMemoryMd(ws)
    expect(memRead.state).toBe('read')
    if (memRead.state === 'read') expect(memRead.content).toContain('BattG')

    const readResp = handleCommerceMcpMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'workspace_memory_read', arguments: { workspaceRoot: ws } },
    })
    expect((readResp?.result as { content: Array<{ text: string }> }).content[0]!.text).toContain('BattG')

    // Orphan side-* session cleanup
    const dshHome = makeTempDir('sage-b33-dsh-')
    const sessionsDir = join(dshHome, 'sessions')
    mkdirSync(sessionsDir, { recursive: true })
    const staleSide = join(sessionsDir, 'side-old-123.json')
    const freshSide = join(sessionsDir, 'side-fresh-456.json')
    const regularSess = join(sessionsDir, 'sess-keep-789.json')
    writeFileSync(staleSide, '{}')
    writeFileSync(freshSide, '{}')
    writeFileSync(regularSess, '{}')
    const oldTime = new Date(Date.now() - 48 * 60 * 60 * 1000)
    utimesSync(staleSide, oldTime, oldTime)
    utimesSync(regularSess, oldTime, oldTime)

    const cleanup = cleanupOrphanSideSessions(dshHome)
    expect(cleanup).toEqual({ scanned: 3, removed: 1 })
  })
})
