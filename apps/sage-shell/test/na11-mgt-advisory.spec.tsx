/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { planAutomationTick } from '../src/main/domain/automation-scheduler.js'
import { createDomainTicketStore } from '../src/main/domain/ticket-store.js'
import { createDomainAutomationWiring } from '../src/main/main-domain-wiring.js'
import { createPlaybookWiring } from '../src/main/main-playbook-wiring.js'
import { EXPERT_PRESET_BUNDLES } from '../src/product/experts/expert-skill-bundles.js'
import {
  isMgtAdvisoryRef,
  MGT_ADVISORY_FORBIDDEN_CODE,
  MGT_ADVISORY_PRESET_IDS,
  normalizeAdvisoryExpertRef,
} from '../src/product/experts/mgt-advisory.js'
import { ComposerExpertChip } from '../src/product/app/desktop/composer/composer-context-extras.js'
import { ExpertsPage } from '../src/product/app/desktop/experts/experts.js'
import { SessionHeaderState } from '../src/product/app/desktop/session/session-header-actions.js'
import { DESKTOP_COPY } from '../src/product/app/desktop/ui/copy-catalog.js'
import { describeReasonFamily } from '../src/product/app/desktop/ui/reason-copy.js'
import type { AutomationDefinition, PlaybookOutcome } from '../src/appservice/contracts.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import type { SagePaths } from '../src/profile/paths.js'

const originalAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []
const roots: string[] = []

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalAct
})

function tempRoot(prefix = 'sage-na11-'): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  chmodSync(root, 0o700)
  roots.push(root)
  return root
}

async function mountJsx(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

describe('NA-11: MGT-001..003 advisory session alignment & unattended exclusion', () => {
  it('recognizes MGT refs and aliases (both cases, 地利, expert: prefix, mgt-*) without touching AGT/USR', () => {
    expect(MGT_ADVISORY_PRESET_IDS).toEqual(['mgt-001', 'mgt-002', 'mgt-003'])
    for (const ref of ['mgt-001', 'MGT-001', 'expert:mgt-002', 'MGT-003', '天時', '地利', '人和', 'mgt-004']) {
      expect(isMgtAdvisoryRef(ref), ref).toBe(true)
    }
    expect(normalizeAdvisoryExpertRef('expert:MGT-001')).toBe('MGT-001')
    for (const allowed of ['agt-001', 'AGT-008', 'usr-123', 'standard', '', null, undefined]) {
      expect(isMgtAdvisoryRef(allowed), String(allowed)).toBe(false)
    }
  })

  it('keeps MGT-001..003 skill bundles empty and maps reason code copy cleanly', () => {
    for (const id of ['MGT-001', 'MGT-002', 'MGT-003']) {
      expect(EXPERT_PRESET_BUNDLES[id]?.coreSkills).toEqual([])
    }
    expect(describeReasonFamily(MGT_ADVISORY_FORBIDDEN_CODE)).toBe('管理层专家仅用于顾问会话，不能用于自动执行或后台流程')
  })

  it('rejects MGT refs in Playbook validateExpertRef and executeStep on playbookRun', async () => {
    const root = tempRoot()
    const sends: unknown[] = []
    const wiring = createPlaybookWiring({ root } as SagePaths, {
      resolveWorkspaceRoot: () => root,
      send: (async (req: unknown) => {
        sends.push(req)
        return { state: 'accepted', sessionId: 's', requestId: 'r', mode: 'queue' }
      }) as never,
      readStatus: async () => ({ state: 'unavailable' } as never),
    })

    for (const expertRef of ['mgt-001', 'MGT-002', 'expert:MGT-003', '天時']) {
      const saved = wiring.playbookSave({
        name: `pb-${expertRef}`,
        steps: [{ instruction: '执行自动化任务', expertRef }],
      }) as PlaybookOutcome
      expect(saved.state).toBe('saved')
      if (saved.state !== 'saved') continue
      const runOutcome = await wiring.playbookRun({ playbookRef: saved.playbook.playbookRef }) as PlaybookOutcome
      expect(runOutcome.state).toBe('started')
      if (runOutcome.state !== 'started') continue
      expect(runOutcome.run.steps?.[0]).toMatchObject({
        status: 'failed',
        reason: MGT_ADVISORY_FORBIDDEN_CODE,
      })
    }

    // Also test a pre-existing MGT Playbook on disk loaded by a fresh createPlaybookWiring instance:
    const root2 = tempRoot()
    mkdirSync(join(root2, 'playbooks'), { recursive: true })
    writeFileSync(join(root2, DATA_FILES.playbooksPlaybooks), JSON.stringify([{
      playbookRef: 'pb-preexisting-mgt',
      name: 'preexisting',
      savedFrom: 'delivery',
      createdAt: '2026-12-01T00:00:00.000Z',
      steps: [{ ordinal: 1, instruction: 'run', expertRef: 'mgt-001' }],
    }]))
    const wiring2 = createPlaybookWiring({ root: root2 } as SagePaths, {
      resolveWorkspaceRoot: () => root2,
      send: (async (req: unknown) => {
        sends.push(req)
        return { state: 'accepted', sessionId: 's', requestId: 'r', mode: 'queue' }
      }) as never,
      readStatus: async () => ({ state: 'unavailable' } as never),
    })
    const directRun = await wiring2.playbookRun({ playbookRef: 'pb-preexisting-mgt' }) as PlaybookOutcome
    expect(directRun.state).toBe('started')
    if (directRun.state === 'started') {
      expect(directRun.run.steps?.[0]).toMatchObject({ status: 'failed', reason: MGT_ADVISORY_FORBIDDEN_CODE })
    }
    expect(sends).toHaveLength(0)
  })

  it('rejects MGT executors in Automation save, enable, runNow, and planAutomationTick', () => {
    const root = tempRoot()
    let seq = 0
    const store = createAutomationStore({
      definitionsFile: join(root, 'automation', 'definitions.v1'),
      runsFile: join(root, 'automation', 'runs.v1'),
      now: () => '2026-12-01T10:00:00.000Z',
      nextId: () => String(++seq),
      randomKey: () => Buffer.alloc(32, 3),
    })

    const refusedSave = store.writeRequest({
      operation: 'save',
      definition: {
        name: 'ceo-auto',
        schedule: { kind: 'manual' },
        playbookRef: 'pb-1',
        enabled: true,
        executor: { workspaceRoot: root, expertRef: 'mgt-001', matterRef: null },
      },
    })
    expect(refusedSave).toEqual({ state: 'refused', code: MGT_ADVISORY_FORBIDDEN_CODE })

    const legacyDef: AutomationDefinition = {
      definitionId: 'auto-legacy-mgt',
      name: 'legacy-mgt',
      schedule: { kind: 'minutes', everyMinutes: 30 },
      playbookRef: 'pb-1',
      enabled: true,
      nextRunAt: '2026-12-01T09:50:00.000Z',
      createdAt: '2026-11-30T00:00:00.000Z',
      updatedAt: '2026-11-30T00:00:00.000Z',
      executor: { workspaceRoot: root, expertRef: 'MGT-002', matterRef: null },
    }
    expect(store.commit({ definitions: [legacyDef], runs: [] })).toBe(true)

    expect(store.writeRequest({ operation: 'run-now', definitionId: 'auto-legacy-mgt' })).toEqual({
      state: 'refused',
      code: MGT_ADVISORY_FORBIDDEN_CODE,
    })
    expect(store.writeRequest({ operation: 'enable', definitionId: 'auto-legacy-mgt' })).toEqual({
      state: 'refused',
      code: MGT_ADVISORY_FORBIDDEN_CODE,
    })

    const tick = planAutomationTick('2026-12-01T10:00:00.000Z', [legacyDef], () => String(++seq), { execute: true })
    expect(tick.due).toEqual([])
    expect(tick.runs).toHaveLength(1)
    expect(tick.runs[0]).toMatchObject({
      definitionId: 'auto-legacy-mgt',
      outcome: 'failed',
      reason: MGT_ADVISORY_FORBIDDEN_CODE,
    })
  })

  it('rejects MGT preset inside main-domain-wiring domainEngine.dispatch before session.send', async () => {
    const root = tempRoot()
    const seedStore = createDomainTicketStore({
      file: join(root, DATA_FILES.domainTickets),
      now: () => '2026-12-01T10:00:00.000Z',
      nextId: () => 't-1',
      randomKey: () => Buffer.alloc(32, 5),
    })
    const seeded = seedStore.commit({
      processedKeys: ['seed-key-1'],
      tickets: [{
        ticketId: 'ticket-mgt-seed',
        threadKey: 'auto-mgt',
        state: 'pending',
        mandate: {
          policyVersion: 'sage.domain.policy.v1',
          matchedRules: ['executor-boundary-firing'],
          grantedAt: '2026-12-01T10:00:00.000Z',
          scope: {
            kind: 'automation',
            definitionId: 'auto-1',
            playbookRef: 'pb-1',
            workspaceRoot: root,
            expertRef: 'mgt-001',
            matterRef: null,
          },
        },
        triggerKeys: ['seed-key-1'],
        summary: 'MGT mandate test',
        instruction: 'test dispatch block',
        createdAt: '2026-12-01T10:00:00.000Z',
        decidedAt: null,
        endedAt: null,
        endReason: null,
        lastDispatch: null,
      }],
    })
    expect(seeded).toBe(true)

    const sends: unknown[] = []
    const wiring = createDomainAutomationWiring({
      paths: { root } as SagePaths,
      notify: () => undefined,
      send: (async (req: unknown) => {
        sends.push(req)
        return { state: 'accepted', sessionId: 's-dom', requestId: 'r-dom', mode: 'queue' }
      }) as never,
      callBridge: async () => ({ ok: true, result: { jobs: [] } }) as never,
    })
    try {
      const outcome = await wiring.providers.domainDecide({ ticketId: 'ticket-mgt-seed', action: 'confirm' })
      expect(outcome.state).toBe('saved')
      if (outcome.state !== 'saved') return
      expect(outcome.ticket.state).toBe('ended')
      expect(outcome.ticket.endReason).toBe('failed')
      expect(outcome.ticket.lastDispatch?.code).toBe(MGT_ADVISORY_FORBIDDEN_CODE)
      expect(sends).toHaveLength(0)
    } finally {
      wiring.stop()
    }
  })

  it('renders MGT advisory badge in SessionHeaderState, ComposerExpertChip, and ExpertsPage profile', async () => {
    const headerMgt = await mountJsx(createElement(SessionHeaderState, {
      state: 'idle',
      label: '进行中',
      agentPreset: 'mgt-001',
    }))
    expect(headerMgt.querySelector('[data-mgt-advisory="true"]')?.textContent).toBe(DESKTOP_COPY.experts.mgtAdvisoryBadge)

    const headerAgt = await mountJsx(createElement(SessionHeaderState, {
      state: 'idle',
      label: '进行中',
      agentPreset: 'agt-001',
    }))
    expect(headerAgt.querySelector('[data-mgt-advisory="true"]')).toBeNull()

    const chipMgt = await mountJsx(createElement(ComposerExpertChip, {
      expert: { id: 'MGT-002', alias: '地利', title: '首席增长官 CGO' },
      presetId: 'mgt-002',
      onRemove: () => undefined,
    }))
    expect(chipMgt.querySelector('[data-mgt-advisory="true"]')?.textContent).toBe(DESKTOP_COPY.experts.mgtAdvisoryBadge)

    const chipAgt = await mountJsx(createElement(ComposerExpertChip, {
      expert: { id: 'AGT-001', alias: '衡远', title: '经营目标与资源统筹' },
      presetId: 'agt-001',
      onRemove: () => undefined,
    }))
    expect(chipAgt.querySelector('[data-mgt-advisory="true"]')).toBeNull()

    const expertsContainer = await mountJsx(createElement(ExpertsPage, {}))
    const mgtCard = expertsContainer.querySelector<HTMLElement>('.expert-card')
    expect(mgtCard).not.toBeNull()
    await act(async () => { mgtCard?.click() })
    expect(expertsContainer.querySelector('[data-mgt-advisory="true"]')?.textContent).toBe(DESKTOP_COPY.experts.mgtAdvisoryBadge)
  })
})
