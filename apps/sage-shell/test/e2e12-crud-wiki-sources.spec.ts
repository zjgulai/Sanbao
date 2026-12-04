import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { readKnowledgeBases, readKnowledgeEntries } from '../src/main/knowledge/knowledge-store.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { createAutomationPlaybookExecutor, createDomainAutomationWiring } from '../src/main/main-domain-wiring.js'
import { createPlaybookWiring } from '../src/main/main-playbook-wiring.js'
import { createSchedule } from '../src/main/session/schedule.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { resolveSagePaths, type SagePaths } from '../src/profile/paths.js'

const tempRoots: string[] = []
const stopHooks: Array<() => void> = []

function makeEnv(): { readonly tmpDir: string; readonly paths: SagePaths; readonly repoDir: string } {
  const baseTmp = realpathSync(tmpdir())
  const tmpDir = mkdtempSync(join(baseTmp, 'sage-e2e12-'))
  tempRoots.push(tmpDir)
  const home = join(tmpDir, 'home')
  const root = join(tmpDir, 'sage-root')
  const repoDir = join(tmpDir, 'workspace-eu')
  mkdirSync(home, { recursive: true })
  mkdirSync(root, { recursive: true })
  mkdirSync(join(repoDir, 'src'), { recursive: true })
  mkdirSync(join(repoDir, 'node_modules', 'pkg'), { recursive: true })
  writeFileSync(join(repoDir, 'README.md'), '# EU Store\nRepo wiki fixture\n')
  writeFileSync(join(repoDir, 'src', 'catalog.ts'), 'export const region = "EU"\n')
  writeFileSync(join(repoDir, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1\n')
  return { tmpDir, paths: resolveSagePaths({ home, root }), repoDir }
}

function makeProviders(
  paths: SagePaths,
  overrides: Partial<Parameters<typeof createSageAppServiceProviders>[0]>,
) {
  return createSageAppServiceProviders({
    viewState: { status: 'ready', message: 'ready', retryable: false },
    vault: {
      status: () => 'signed-out',
      snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
      identitySession: () => null,
      signOut: () => undefined,
    } as never,
    adapter: { startLogin: async () => ({ ok: false as const, code: 'stub' }) } as never,
    callerBinding: { correlation: 'e2e12:caller' },
    framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 11 }) as never,
    activeMatterContext: () => ({
      state: 'active' as const,
      contextGeneration: 1,
      matterId: 'matter-e2e12',
      revisionId: 'rev-1',
      workspaceRef: 'ws-eu',
      frameGeneration: 11,
    }),
    protectedEffectPorts: {
      resolveIdentityPolicy: async () => ({ state: 'allowed' as const, value: { decisionRef: 'dec:1', actorScopeRef: 'act:1' } }),
    },
    ...overrides,
  })
}

async function postJson(
  providers: ReturnType<typeof createSageAppServiceProviders> | ReturnType<typeof createUnavailableFirstService>,
  path: string,
  body: unknown,
) {
  return handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { callerBinding: { correlation: 'e2e12:caller' }, providers } as never,
  )
}

afterEach(() => {
  while (stopHooks.length > 0) stopHooks.pop()?.()
  while (tempRoots.length > 0) rmSync(tempRoots.pop()!, { recursive: true, force: true })
})

describe('E2E-12 backend closure: repoWiki generate, CRUD, domain sources & 6-cadence schedule', () => {
  it('scans repoWiki strictly on demand, persists pages/cards, and refuses unknown workspaceId', async () => {
    const { paths, repoDir } = makeEnv()
    const kbWiring = createKnowledgeAndCollaborationWiring(paths)
    expect(kbWiring.readRepoWikiProjects()).toEqual([])

    const providers = makeProviders(paths, {
      repoWikiGenerate: kbWiring.createRepoWikiGenerate(() => ({
        state: 'read',
        entries: [{
          workspaceId: 'ws-eu',
          title: '欧洲仓项目',
          path: repoDir,
          kind: 'git',
          status: 'ready',
          reason: null,
        }] as never,
      })),
    })

    const okRes = await postJson(providers, '/.sage/knowledge/wiki/generate', { workspaceId: 'ws-eu' })
    expect(okRes.status).toBe(200)
    const generated = await okRes.json() as {
      state: string
      project?: { workspaceId: string; status: string; scannedFiles: number; pages: unknown[]; cards: unknown[] }
    }
    expect(generated.state).toBe('generated')
    expect(generated.project?.workspaceId).toBe('ws-eu')
    expect(generated.project?.status).toBe('generated')
    expect(generated.project?.scannedFiles).toBe(2)
    expect(generated.project?.pages.length).toBeGreaterThan(0)
    expect(generated.project?.cards.length).toBeGreaterThan(0)
    expect(kbWiring.readRepoWikiProjects()).toHaveLength(1)

    const badRes = await postJson(providers, '/.sage/knowledge/wiki/generate', { workspaceId: 'ws-missing' })
    expect(badRes.status).toBe(200)
    expect(await badRes.json()).toEqual({ state: 'refused', code: 'workspace-not-found' })
  })

  it('persists knowledge base rename/delete and notebook entry update/remove over /.sage/knowledge/bases', async () => {
    const { paths } = makeEnv()
    const kbWiring = createKnowledgeAndCollaborationWiring(paths)
    const providers = makeProviders(paths, {
      knowledgeCreate: kbWiring.knowledgeWiring.knowledgeCreate,
    })

    const created = await (await postJson(providers, '/.sage/knowledge/bases', {
      name: '初始手册',
      scope: 'user',
      workspaceRefs: [],
    })).json() as { state: string; baseId: string }
    expect(created.state).toBe('saved')
    const baseId = created.baseId

    const appended = await (await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'note-append',
      baseId,
      title: '旧条目',
      content: '旧正文内容',
    })).json() as { state: string }
    expect(appended.state).toBe('saved')
    const entryId = readKnowledgeEntries(paths.root, baseId)?.[0]?.entryId
    expect(entryId).toBeTruthy()

    const renamed = await (await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'base-rename',
      baseId,
      name: '新名称手册',
    })).json() as { state: string }
    expect(renamed.state).toBe('saved')
    const afterRename = readKnowledgeBases(paths.root)
    expect(afterRename.state).toBe('read')
    if (afterRename.state === 'read') expect(afterRename.bases[0]?.name).toBe('新名称手册')

    const updated = await (await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'entry-update',
      baseId,
      entryId,
      title: '新条目',
      content: '已修订正文',
    })).json() as { state: string }
    expect(updated.state).toBe('saved')
    expect(readKnowledgeEntries(paths.root, baseId)?.[0]).toMatchObject({ title: '新条目', content: '已修订正文' })

    const removed = await (await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'entry-remove',
      baseId,
      entryId,
    })).json() as { state: string }
    expect(removed.state).toBe('saved')
    expect(readKnowledgeEntries(paths.root, baseId)).toEqual([])

    const deleted = await (await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'base-delete',
      baseId,
    })).json() as { state: string }
    expect(deleted.state).toBe('saved')
    const afterDelete = readKnowledgeBases(paths.root)
    expect(afterDelete).toEqual({ state: 'read', bases: [] })
    expect(existsSync(join(paths.root, 'knowledge', 'bases', baseId))).toBe(false)
  })

  it('supports playbook update/delete and automation delete while keeping historical runs annotated', async () => {
    const { paths, repoDir } = makeEnv()
    const playbookWiring = createPlaybookWiring(paths)
    const domainWiring = createDomainAutomationWiring({
      paths,
      notify: () => undefined,
      send: async () => ({ state: 'refused', code: 'stub' }) as never,
      callBridge: async () => ({ kind: 'unavailable', code: 'stub' }) as never,
      execute: createAutomationPlaybookExecutor(async ({ playbookRef }) => ({
        state: 'started',
        run: {
          runRef: 'run-e2e12-1',
          playbookRef,
          startedAt: '2026-12-02T10:00:00.000Z',
          endedAt: '2026-12-02T10:00:01.000Z',
          status: 'succeeded',
          steps: [{ ordinal: 1, instruction: '检查库存', expertRef: 'AGT-001', status: 'succeeded', outputRef: null, reason: null }],
        },
      })),
      listWorkspaces: () => ({
        state: 'read',
        entries: [{ workspaceId: 'ws-eu', title: '欧洲仓', path: repoDir, kind: 'git', status: 'ready', reason: null }],
      } as never),
    })
    stopHooks.push(() => domainWiring.stop())

    const providers = makeProviders(paths, {
      playbookSave: playbookWiring.playbookSave,
      playbookUpdate: playbookWiring.playbookUpdate,
      playbookDelete: playbookWiring.playbookDelete,
      automationWrite: domainWiring.providers.automationWrite,
    })

    const savedPb = await (await postJson(providers, '/.sage/playbook', {
      action: 'save',
      name: '巡检流程 V1',
      steps: [{ ordinal: 1, instruction: '步骤一', expertRef: 'AGT-001' }],
    })).json() as { state: string; playbook: { playbookRef: string } }
    expect(savedPb.state).toBe('saved')
    const playbookRef = savedPb.playbook.playbookRef

    const updatedPb = await (await postJson(providers, '/.sage/playbook', {
      action: 'update',
      playbookRef,
      name: '巡检流程 V2',
      steps: [
        { ordinal: 1, instruction: '核对成本', expertRef: 'AGT-001' },
        { ordinal: 2, instruction: '输出复核', expertRef: 'AGT-002', dependsOn: [1] },
      ],
    })).json() as { state: string; playbook?: { name: string; steps: unknown[] } }
    expect(updatedPb.state).toBe('saved')
    expect(updatedPb.playbook?.name).toBe('巡检流程 V2')
    expect(updatedPb.playbook?.steps).toHaveLength(2)

    const savedAuto = await (await postJson(providers, '/.sage/automation', {
      operation: 'save',
      definition: { name: '晚间巡检', schedule: { kind: 'manual' }, playbookRef, enabled: true },
    })).json() as { state: string; definition: { definitionId: string } }
    expect(savedAuto.state).toBe('saved')
    const definitionId = savedAuto.definition.definitionId

    await postJson(providers, '/.sage/automation', { operation: 'run-now', definitionId })
    await new Promise((resolve) => setTimeout(resolve, 40))

    const deletedAuto = await (await postJson(providers, '/.sage/automation', {
      operation: 'delete',
      definitionId,
    })).json() as { state: string; definitionId?: string }
    expect(deletedAuto).toEqual({ state: 'deleted', definitionId })

    const snap = domainWiring.providers.automation()
    expect(snap.state).toBe('read')
    if (snap.state === 'read') {
      expect(snap.definitions).toEqual([])
      expect(snap.runs.length).toBeGreaterThanOrEqual(1)
      expect(snap.runs[0]?.definitionDeleted).toBe(true)
    }

    const deletedPb = await (await postJson(providers, '/.sage/playbook', {
      action: 'delete',
      playbookRef,
    })).json() as { state: string; playbookRef?: string }
    expect(deletedPb).toEqual({ state: 'deleted', playbookRef })
    const list = playbookWiring.playbooks()
    expect(list.state).toBe('read')
    if (list.state === 'read') expect(list.playbooks).toEqual([])
  })

  it('persists domain sources via workspaceId resolution (never renderer workspaceRoot) and reloads live handles', async () => {
    const { paths, repoDir } = makeEnv()
    const watchTarget = join(repoDir, 'src')
    mkdirSync(join(paths.root, 'domain'), { recursive: true })
    writeFileSync(join(paths.root, DATA_FILES.domainWebhookSources), JSON.stringify({
      version: 'sage.domain.webhook.v1',
      port: 0,
      sources: [],
    }), { mode: 0o600 })

    const domainWiring = createDomainAutomationWiring({
      paths,
      notify: () => undefined,
      send: async () => ({ state: 'refused', code: 'stub' }) as never,
      callBridge: async () => ({ kind: 'unavailable', code: 'stub' }) as never,
      listWorkspaces: () => ({
        state: 'read',
        entries: [{ workspaceId: 'ws-eu', title: '欧洲仓', path: repoDir, kind: 'git', status: 'ready', reason: null }],
      } as never),
    })
    stopHooks.push(() => domainWiring.stop())

    const providers = makeProviders(paths, {
      domainDecide: domainWiring.providers.domainDecide,
    })

    // P1-T31: raw workspaceRoot must be rejected 400 at parser boundary.
    const rejectedRawRoot = await postJson(providers, '/.sage/domain', {
      operation: 'source-save',
      sourceType: 'schedule',
      id: 'sched-raw',
      workspaceRoot: repoDir,
    })
    expect(rejectedRawRoot.status).toBe(400)

    const savedWatch = await (await postJson(providers, '/.sage/domain', {
      operation: 'source-save',
      sourceType: 'fs-watch',
      id: 'watch-inbox',
      directory: watchTarget,
      instruction: '检查新文档并总结',
      workspaceId: 'ws-eu',
    })).json() as { state: string; sources: Array<{ kind: string; watchId?: string; armed: boolean }> }
    expect(savedWatch.state).toBe('sources-saved')
    expect(savedWatch.sources.some((s) => s.kind === 'fs-watch' && s.watchId === 'watch-inbox' && s.armed)).toBe(true)
    const persistedWatch = JSON.parse(readFileSync(join(paths.root, DATA_FILES.domainWatchSources), 'utf8')) as {
      rules: Array<{ watchId: string; workspaceRoot: string | null }>
    }
    expect(persistedWatch.rules[0]?.workspaceRoot).toBe(repoDir)

    const toggledOff = await (await postJson(providers, '/.sage/domain', {
      operation: 'source-toggle',
      sourceType: 'fs-watch',
      id: 'watch-inbox',
      enabled: false,
    })).json() as { state: string; sources: Array<{ kind: string; watchId?: string; armed: boolean }> }
    expect(toggledOff.state).toBe('sources-saved')
    expect(toggledOff.sources.find((s) => s.kind === 'fs-watch' && s.watchId === 'watch-inbox')?.armed).toBe(false)

    const savedSchedule = await (await postJson(providers, '/.sage/domain', {
      operation: 'source-save',
      sourceType: 'schedule',
      id: 'sched-1',
      workspaceId: 'ws-eu',
    })).json() as { state: string; sources: Array<{ kind: string; scheduleId?: string }> }
    expect(savedSchedule.state).toBe('sources-saved')
    expect(savedSchedule.sources.some((s) => s.kind === 'schedule' && s.scheduleId === 'sched-1')).toBe(true)

    const savedWebhook = await (await postJson(providers, '/.sage/domain', {
      operation: 'source-save',
      sourceType: 'webhook',
      id: 'gh-hook',
      kind: 'github',
      secret: 'whsec-e2e12',
      workspaceId: 'ws-eu',
    })).json() as { state: string; sources: Array<{ kind: string; sourceId?: string; armed: boolean }> }
    expect(savedWebhook.state).toBe('sources-saved')
    expect(savedWebhook.sources.some((s) => s.kind === 'webhook' && s.sourceId === 'gh-hook')).toBe(true)

    const badWs = await (await postJson(providers, '/.sage/domain', {
      operation: 'source-save',
      sourceType: 'schedule',
      id: 'sched-bad',
      workspaceId: 'ws-unknown',
    })).json() as { state: string; code: string }
    expect(badWs).toEqual({ state: 'refused', code: 'source-invalid' })

    const removedWatch = await (await postJson(providers, '/.sage/domain', {
      operation: 'source-remove',
      sourceType: 'fs-watch',
      id: 'watch-inbox',
    })).json() as { state: string; sources: Array<{ kind: string; watchId?: string }> }
    expect(removedWatch.state).toBe('sources-saved')
    expect(removedWatch.sources.some((s) => s.kind === 'fs-watch' && s.watchId === 'watch-inbox')).toBe(false)
  })

  it('dispatches all 6 schedule cadences through POST /.sage/session/schedule to createSchedule', async () => {
    const { paths } = makeEnv()
    const bindingsFile = join(paths.root, 'schedule-session-bindings.json')
    writeFileSync(bindingsFile, JSON.stringify({ 'matter-e2e12': 'sess-1' }))
    const bridgeCalls: Array<{ endpoint: string; payload: readonly unknown[] }> = []
    const schedule = createSchedule({
      bindingsFile,
      callBridge: vi.fn(async (endpoint: string, payload: readonly unknown[]) => {
        bridgeCalls.push({ endpoint, payload })
        return {
          ok: true,
          result: { record: { id: `sched-${String(bridgeCalls.length)}`, kind: 'cron', title: 't', scheduledAt: '2026-12-03T09:00:00.000Z' } },
        }
      }),
    })

    const providers = createUnavailableFirstService(null, {
      protectedEffectPorts: {
        verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: 'caller:1' } }),
        resolveActiveContext: async () => ({
          state: 'allowed',
          value: {
            scope: 'request',
            callerBindingRef: 'caller:1',
            sessionRef: 'sess-1',
            matterRef: 'matter-e2e12',
            revisionRef: 'rev-1',
            generation: '1',
          },
        }),
        matchCandidate: async () => ({ state: 'allowed', value: { candidateRef: 'matter-e2e12' } }),
        resolveIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'dec:1', actorScopeRef: 'act:1' } }),
        resolveTarget: async () => ({ state: 'allowed', value: { targetRef: 'target:1' } }),
        resolveCompatibility: async () => ({ state: 'allowed', value: { evaluationRef: 'eval:1', outcome: 'equivalent' } }),
        resolveRegistry: async () => ({ state: 'allowed', value: { mappingRef: 'map:1' } }),
        preflight: async () => ({ state: 'allowed', value: { preflightRef: 'pf:1' } }),
        persist: async () => ({ state: 'allowed', value: { operationRef: 'op:1', dispatchRef: 'disp:1' } }),
        dispatch: async (req) => {
          const { matterRef: _ref, action: _action, title, prompt, executorRef, ...selector } = req.intent.payload
          const created = await schedule.create({
            matterRef: 'matter-e2e12',
            title: String(title ?? ''),
            prompt: String(prompt ?? ''),
            selector: selector as never,
            ...(typeof executorRef === 'string' ? { executorRef } : {}),
          })
          if (created.state !== 'created') return { state: 'refused', code: created.code }
          return {
            state: 'receipt',
            receiptRef: `receipt:schedule-create:${created.record.id}`,
            detail: { kind: 'schedule-created', record: created.record },
          }
        },
      },
    })

    const cadences: Array<Record<string, unknown>> = [
      { after_seconds: 600 },
      { at: { date: '2026-12-03', time: '09:00', time_zone: 'Asia/Shanghai' } },
      { every_seconds: 1800 },
      { daily: { time: '09:30', time_zone: 'Asia/Shanghai' } },
      { weekly: { time: '10:00', time_zone: 'Asia/Shanghai', weekdays: [1, 3, 5] } },
      { cron: { expression: '0 9 * * 1-5', time_zone: 'Asia/Shanghai' } },
    ]

    for (const [idx, selector] of cadences.entries()) {
      const res = await postJson(providers, '/.sage/session/schedule', {
        action: 'create',
        matterRef: 'matter-e2e12',
        title: `周期提醒-${String(idx + 1)}`,
        prompt: '提醒执行检查',
        ...selector,
      })
      expect(res.status).toBe(200)
      const body = await res.json() as { state: string; record?: { id: string } }
      expect(body.state).toBe('created')
    }
    expect(bridgeCalls).toHaveLength(6)
    expect(bridgeCalls.map((c) => c.payload[0])).toEqual([
      expect.objectContaining({ after_seconds: 600 }),
      expect.objectContaining({ at: { date: '2026-12-03', time: '09:00', time_zone: 'Asia/Shanghai' } }),
      expect.objectContaining({ every_seconds: 1800 }),
      expect.objectContaining({ daily: { time: '09:30', time_zone: 'Asia/Shanghai' } }),
      expect.objectContaining({ weekly: { time: '10:00', time_zone: 'Asia/Shanghai', weekdays: [1, 3, 5] } }),
      expect.objectContaining({ cron: { expression: '0 9 * * 1-5', time_zone: 'Asia/Shanghai' } }),
    ])
  })
})
