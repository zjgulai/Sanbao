import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AutomationDefinition } from '../src/appservice/contracts.js'
import { BUSINESS_ACTION_INTENTS, type DiagnosticAction } from '../src/domain/evo-contracts.js'
import { planAutomationTick } from '../src/main/domain/automation-scheduler.js'
import { createBusinessActionExecutor } from '../src/main/main-session-satellites.js'
import { createBusinessActions } from '../src/main/session/business-actions.js'
import { runStartupRootGate } from '../src/main/shell/root-startup-gate.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import { ROOT_OWNER_LOCK_SCHEMA } from '../src/main/shell/root-migration.js'
import { createSafeStorageOwnerCipher } from '../src/main/shell/root-boot-controller.js'
import { DATA_FILES } from '../src/persistence/data-files.js'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('Wave S2A main-process backend & gate wiring', () => {
  it('1) keeps workflow_ref enabled, advances nextRunAt, and emits skipped/workflow-executor-not-wired', () => {
    const wfDef: AutomationDefinition = {
      definitionId: 'auto-wf-1',
      name: '新品情感分析定时任务',
      schedule: { kind: 'minutes', everyMinutes: 30 },
      playbookRef: null,
      contentKind: 'workflow_ref',
      workflow: { workflowSlug: 'user-sentiment-analysis', inputs: { market: 'US' } },
      enabled: true,
      nextRunAt: '2026-12-12T10:00:00.000Z',
    }
    let runSeq = 0
    const plan = planAutomationTick('2026-12-12T10:05:00.000Z', [wfDef], () => String(++runSeq), { execute: true })
    expect(plan.definitions[0]?.enabled).toBe(true)
    expect(plan.definitions[0]?.nextRunAt).toBe('2026-12-12T10:35:00.000Z')
    expect(plan.runs).toEqual([
      {
        runId: 'automation-run-1',
        definitionId: 'auto-wf-1',
        startedAt: '2026-12-12T10:05:00.000Z',
        endedAt: '2026-12-12T10:05:00.000Z',
        outcome: 'skipped',
        reason: 'workflow-executor-not-wired',
      },
    ])
    expect(plan.due).toEqual([])
  })

  it('2) scrubs raw error codes from 01b refusal headlines and relaunches clean root on 切换数据目录', async () => {
    const base = makeTempDir('s2a-01b-')
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'formal-root') })
    ensureSageDirectoriesSync(paths)
    writeFileSync(join(paths.root, DATA_FILES.rootOwnerLock), JSON.stringify({
      schemaVersion: ROOT_OWNER_LOCK_SCHEMA,
      revision: 'rev-locked-1',
      lockedAt: '2026-12-08T06:00:00.000Z',
    }))
    const emptyCleanRoot = join(base, 'clean-root')
    mkdirSync(emptyCleanRoot, { recursive: true })

    let capturedOptions: { readonly message: string, readonly detail?: string, readonly buttons: readonly string[] } | null = null
    const releaseLock = vi.fn()
    const relaunch = vi.fn()
    const exit = vi.fn()

    const outcome = await runStartupRootGate({
      paths,
      trialMode: false,
      isPackaged: true,
      activeLockPid: process.pid,
      cipher: createSafeStorageOwnerCipher({
        isEncryptionAvailable: () => true,
        encryptString: (plainText) => Buffer.from(plainText, 'utf8'),
        decryptString: (encrypted) => encrypted.toString('utf8'),
      }),
      whenReady: async () => undefined,
      showMessageBox: async (options) => {
        capturedOptions = options
        return { response: 2 }
      },
      showOpenDialog: async () => ({ canceled: false, filePaths: [emptyCleanRoot] }),
      revealDataRoot: () => undefined,
      releaseLock,
      relaunch,
      exit,
      writeLog: () => undefined,
    })

    expect(capturedOptions).not.toBeNull()
    expect(capturedOptions!.message).not.toContain('root-mixed-state')
    expect(capturedOptions!.message).not.toContain('root-migration-required')
    expect(capturedOptions!.message).not.toContain('owner-seal-unavailable')
    expect(capturedOptions!.buttons).toEqual(['打开数据目录', '退出', '切换数据目录'])
    expect(releaseLock).toHaveBeenCalledTimes(1)
    expect(relaunch).toHaveBeenCalledTimes(1)
    expect(exit).toHaveBeenCalledWith(0)
    expect(outcome).toEqual({ state: 'exited', exitCode: 0, reason: 'clean-root-relaunch' })
    expect(existsSync(join(base, 'clean-root'))).toBe(true)
  })

  it('3) exposes all 5 BUSINESS_ACTION_INTENTS, forwards matterRef, and executes all 5 intents with fail-closed guards', async () => {
    expect(Object.keys(BUSINESS_ACTION_INTENTS).sort()).toEqual([
      'adjust_free_shipping',
      'create_automation_draft',
      'dispatch_expert',
      'open_workspace_writeback',
      'save_deliverable',
    ])

    const sendCalls: Array<{ readonly matterRef: string, readonly text: string, readonly agentPreset?: string }> = []
    const draftSaves: Array<{ readonly name: string, readonly playbookRef: string | null }> = []
    const openedPaths: string[] = []
    const rootDir = makeTempDir('s2a-ws-')
    let hasShippingMcp = false

    const invoke = createBusinessActionExecutor({
      sendWithSelections: async (req) => {
        sendCalls.push({
          matterRef: req.matterRef,
          text: req.text,
          ...(req.agentPreset === undefined ? {} : { agentPreset: req.agentPreset }),
        })
        return { state: 'accepted', requestId: 'req-42' }
      },
      trustedDefaultWorkspaceRoot: (m) => (m === 'matter:9' ? rootDir : undefined),
      readLiveMcpTools: async () => hasShippingMcp
        ? { state: 'read', toolsByServer: { shopify_store: ['update_free_shipping_threshold'] } }
        : { state: 'read', toolsByServer: {} },
      saveAutomationDraft: async (name, playbookRef) => {
        draftSaves.push({ name, playbookRef })
        return { ok: true, receiptId: 'auto-draft-1' }
      },
      observeMatterArtifacts: async () => ['art-report-1'],
      createDraft: () => undefined,
      signedIn: () => true,
      openWorkspacePath: async (p) => {
        openedPaths.push(p)
        return ''
      },
      nextReceiptSuffix: () => 'fixed-uuid',
    })

    const receivedMatterRefs: string[] = []
    const store = createBusinessActions({
      now: () => '2026-12-12T12:00:00.000Z',
      nextId: () => 'req-1',
      invoke: async (act, mRef) => {
        receivedMatterRefs.push(mRef)
        return invoke(act, mRef)
      },
    })

    const dispatchAct: DiagnosticAction = {
      actionId: 'a-dispatch',
      label: '指派资深选品专家复核',
      intent: 'dispatch_expert',
      availability: 'ready',
      payload: { prompt: '请复核德国站新品利润表', expertId: 'agt-product' },
    }
    const prep1 = store.prepare({ matterRef: 'matter:9', action: dispatchAct })
    expect(prep1.state).toBe('prepared')
    if (prep1.state !== 'prepared') throw new Error('expected prepared')
    const ans1 = await store.answer({ matterRef: 'matter:9', requestId: prep1.card.requestId, outcome: 'allowed-once' })
    expect(ans1).toMatchObject({ state: 'recorded', receipt: { state: 'effective', outcome: 'allowed-once', verifyOnly: false } })
    expect(receivedMatterRefs).toEqual(['matter:9'])
    expect(sendCalls[0]).toEqual({ matterRef: 'matter:9', text: '请复核德国站新品利润表', agentPreset: 'agt-product' })

    expect(await invoke({
      actionId: 'a-ship',
      label: '调整包邮门槛',
      intent: 'adjust_free_shipping',
      availability: 'ready',
      payload: { summary: '39 -> 49' },
    }, 'matter:9')).toEqual({ ok: false, code: 'connector-not-connected' })

    hasShippingMcp = true
    expect(await invoke({
      actionId: 'a-ship-2',
      label: '调整包邮门槛',
      intent: 'adjust_free_shipping',
      availability: 'ready',
      payload: { summary: '39 -> 49' },
    }, 'matter:9')).toEqual({ ok: true, receiptId: 'ba-exec:req-42' })

    expect(await invoke({
      actionId: 'a-auto',
      label: '生成自动化草稿',
      intent: 'create_automation_draft',
      availability: 'ready',
      payload: { title: '每周差评巡检草稿', playbookRef: 'playbook-weekly' },
    }, 'matter:9')).toEqual({ ok: true, receiptId: 'auto-draft-1' })
    expect(draftSaves).toEqual([{ name: '每周差评巡检草稿', playbookRef: 'playbook-weekly' }])

    expect(await invoke({
      actionId: 'a-save',
      label: '保存交付物',
      intent: 'save_deliverable',
      availability: 'ready',
      payload: { artifactId: 'art-report-1' },
    }, 'matter:9')).toEqual({ ok: true, receiptId: 'ba-exec:art-report-1' })

    expect(await invoke({
      actionId: 'a-escape',
      label: '越界路径拦截',
      intent: 'open_workspace_writeback',
      availability: 'ready',
      payload: { path: '../../etc/passwd' },
    }, 'matter:9')).toEqual({ ok: false, code: 'workspace-path-outside-root' })

    expect(await invoke({
      actionId: 'a-open',
      label: '打开工作区目录',
      intent: 'open_workspace_writeback',
      availability: 'ready',
      payload: { path: 'outputs/summary.md' },
    }, 'matter:9')).toEqual({ ok: true, receiptId: 'ba-exec:fixed-uuid' })
    expect(openedPaths).toEqual([join(rootDir, 'outputs/summary.md')])
  })
})
