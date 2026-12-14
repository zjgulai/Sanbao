/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ComposerAdvancedPopover } from '../../src/product/app/desktop/composer/composer-advanced-popover.js'
import { buildComposerSlashSuggestions, ComposerSlashMenu } from '../../src/product/app/desktop/composer/composer-slash-and-preview.js'
import { createModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import { KnowledgeCoverageSection } from '../../src/product/app/desktop/session/KnowledgeCoverageSection.js'
import { SessionActionDock } from '../../src/product/app/desktop/session/session-action-dock.js'
import { SessionBatchProgressCard } from '../../src/product/app/desktop/session/session-batch-progress-card.js'
import { SessionWorkflowIntakeCard } from '../../src/product/app/desktop/session/session-workflow-intake-card.js'
import { deriveWorkflowProgressSteps, SessionWorkflowProgressRail } from '../../src/product/app/desktop/session/session-workflow-progress-rail.js'

const mounted: Array<() => void> = []
afterEach(() => {
  while (mounted.length > 0) mounted.pop()!()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mount(element: ReturnType<typeof createElement>): HTMLElement {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  mounted.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

describe('Wave S3A Stitch 2.7 Composer, Workflow Intake, Progress & ActionDock', () => {
  it('app_a04b_composer: builds skill + connector warning slash items and renders 3-control high-level params popover', () => {
    const items = buildComposerSlashSuggestions({
      slashPrefix: '/',
      sessionCommands: [{ name: 'compact', description: '压缩会话上下文' }],
      registry: [{ command: '/margin', syntax: '/margin 29.99', summary: '核算毛利' }],
      inputSelections: {
        state: 'read',
        selected: [{ kind: 'skill', ref: 'eu-compliance' }],
        skills: [
          { name: 'eu-compliance', description: '欧盟合规扫描', source: 'user', provider: 'local', userInvocable: true, modelInvocable: true },
          { name: 'feishu-brief', description: '生成 feishu 摘要', source: 'user', provider: 'local', userInvocable: true, modelInvocable: true },
        ],
        plugins: [],
        skillsNote: null,
        pluginsNote: null,
      },
      readoutKnowledge: {
        state: 'read',
        repoWiki: { projects: [] },
        bases: [{
          baseId: 'kb-fs',
          name: '飞书协作库',
          kind: 'mcp',
          scope: 'user',
          workspaceRefs: [],
          documentCount: 4,
          updatedAt: '2026-12-13T00:00:00Z',
          path: '',
          mcpBinding: {
            mcpServerName: 'feishu',
            usageProtocol: '',
            unavailableFallbackText: '',
            connectorRemoved: true,
          },
        }],
      },
    })

    const onPick = vi.fn()
    const slashDom = mount(createElement(ComposerSlashMenu, { items, activeIndex: 0, onPick }))
    expect(slashDom.querySelector('[role="group"][aria-label="技能与工作流"]')).not.toBeNull()
    expect(slashDom.querySelector('[aria-label="选用斜杠指令 /eu-compliance"]')?.textContent).toContain('已选择')
    expect(slashDom.querySelector('[aria-label="选用斜杠指令 /feishu-brief"]')?.textContent).toContain('设为已选择')
    expect(slashDom.querySelector('[aria-label="选用斜杠指令 /feishu-brief"]')?.textContent).toContain('飞书协作库 · 需重新授权')

    const controller = createModelRoutesController({ refresh: () => {}, navigateToSettings: () => {} })
    const onDepth = vi.fn()
    const onBrowser = vi.fn()
    const popDom = mount(createElement(ComposerAdvancedPopover, {
      contextUsage: null,
      modelRoutesController: controller,
      reasoningDepth: 'deep',
      onChangeReasoningDepth: onDepth,
      companionBrowserOpen: true,
      onToggleCompanionBrowser: onBrowser,
      knowledgeBoundarySummary: '明确选库 (1)',
    }))
    const trigger = popDom.querySelector<HTMLButtonElement>('button[aria-label="高级设置：模型与上下文读数"]')!
    expect(trigger.textContent).toContain('高阶参数 · 3')
    act(() => { trigger.click() })
    const dialog = popDom.querySelector('.composer-advanced-popover')!
    expect(dialog.textContent).toContain('模型与推理深度')
    expect(dialog.textContent).toContain('明确选库 (1) · 不静默回退全工作区')
    const fastBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent === '极速响应') as HTMLButtonElement
    act(() => { fastBtn.click() })
    expect(onDepth).toHaveBeenCalledWith('fast')
    const browserBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent === '已开启') as HTMLButtonElement
    act(() => { browserBtn.click() })
    expect(onBrowser).toHaveBeenCalledWith(false)
  })

  it('app_a06b + app_98_s5_1024: renders structured workflow intake card with real attachments and derives 4-step progress rail', () => {
    const onPick = vi.fn()
    const onSubmit = vi.fn()
    const emptyDom = mount(createElement(SessionWorkflowIntakeCard, {
      workflowTitle: '工业级内容审核',
      onPickAttachments: onPick,
      onSubmitIntake: onSubmit,
    }))
    expect(emptyDom.querySelector('[data-node-kind="workflow-intake"]')?.textContent).toContain('已选 0 份资料')
    expect(emptyDom.textContent).toContain('尚未选择待处理图片')

    const loadedDom = mount(createElement(SessionWorkflowIntakeCard, {
      workflowTitle: '工业级内容审核',
      attachments: {
        state: 'read',
        items: [{ itemId: 'att-1', name: '吸奶器_白底主图_01.jpg', bytes: 1_800_000, stage: 'stored', sentBytes: null, code: null }],
        reason: null,
      },
      onPickAttachments: onPick,
      onSubmitIntake: onSubmit,
    }))
    const smallBtn = [...loadedDom.querySelectorAll('[role="group"] button')].find((b) => b.textContent === '小家电') as HTMLButtonElement
    act(() => { smallBtn.click() })
    const noteInput = loadedDom.querySelector<HTMLInputElement>('input[aria-label="补充说明（选填）"]')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(noteInput, '检查 CE 标识')
      noteInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const submitBtn = [...loadedDom.querySelectorAll('button')].find((b) => b.textContent === '提交资料并生成报价') as HTMLButtonElement
    act(() => { submitBtn.click() })
    expect(onSubmit).toHaveBeenCalledWith({
      category: '小家电',
      note: '检查 CE 标识',
      fileNames: ['吸奶器_白底主图_01.jpg'],
    })

    const steps = deriveWorkflowProgressSteps({
      attachmentCount: 1,
      hasAcceptedPlan: true,
      executing: false,
      artifactCount: 2,
      acceptanceDecided: false,
    })
    const railDom = mount(createElement(SessionWorkflowProgressRail, { steps }))
    expect(railDom.querySelector('[data-workflow-progress="true"]')?.textContent).toContain('3 / 4')
  })

  it('app_a07 + app_a07b: renders permission intersection notice, running batch chips with cancel, and aborted partial delivery', () => {
    const covDom = mount(createElement(KnowledgeCoverageSection, {
      coverage: { queries: [], sources: [], skills: [], redactedCount: 2 },
    }))
    const priv = covDom.querySelector('[data-permission-intersection="true"]')
    expect(priv?.textContent).toContain('有 2 条你无权查看的依据（仅报计数，不展示原文与来源）')
    expect(priv?.textContent).toContain('六层归属权限不向上冒')

    const onStop = vi.fn()
    const runDom = mount(createElement(SessionBatchProgressCard, {
      executing: true,
      lastTurnEnd: null,
      plans: {
        state: 'read',
        lastStepRun: null,
        plans: [{
          planId: 'p1',
          title: '主图审核',
          state: 'accepted',
          steps: [
            { stepNo: 1, title: '主图-01', readiness: 'ready', readinessNote: '' },
            { stepNo: 2, title: '场景-02', readiness: 'ready', readinessNote: '' },
          ],
        }],
      },
      artifacts: {
        state: 'read',
        preview: { state: 'closed' },
        cards: [{ artifactId: 'a-1', name: '主图-01_报告.md', kind: 'markdown', state: 'ready', bytes: 512, version: 1 }],
      },
      onStopExecution: onStop,
    }))
    expect(runDom.querySelector('[data-node-kind="batch-progress"]')?.textContent).toContain('已产出 1 / 2')
    const cancelBtn = [...runDom.querySelectorAll('button')].find((b) => b.textContent === '取消运行') as HTMLButtonElement
    act(() => { cancelBtn.click() })
    expect(onStop).toHaveBeenCalledTimes(1)

    const onOpen = vi.fn()
    const abortDom = mount(createElement(SessionBatchProgressCard, {
      executing: false,
      lastTurnEnd: 'aborted',
      plans: {
        state: 'read',
        lastStepRun: null,
        plans: [{
          planId: 'p1',
          title: '主图审核',
          state: 'accepted',
          steps: [
            { stepNo: 1, title: '主图-01', readiness: 'ready', readinessNote: '' },
            { stepNo: 2, title: '场景-02', readiness: 'ready', readinessNote: '' },
          ],
        }],
      },
      artifacts: {
        state: 'read',
        preview: { state: 'closed' },
        cards: [{ artifactId: 'a-1', name: '主图-01_报告.md', kind: 'markdown', state: 'ready', bytes: 512, version: 1 }],
      },
      onOpenFirstArtifact: onOpen,
    }))
    const abortCard = abortDom.querySelector('[data-node-kind="partial-delivery"]')!
    expect(abortCard.textContent).toContain('运行中取消 · 已交付 1 项')
    expect(abortCard.textContent).toContain('未完成 1 项不计费')
    const viewBtn = [...abortCard.querySelectorAll('button')].find((b) => b.textContent === '查看 1 份产物') as HTMLButtonElement
    act(() => { viewBtn.click() })
    expect(onOpen).toHaveBeenCalledWith('a-1')
  })

  it('app_a07c_actiondock: switches multi-approval queue tabs, shows Seatbelt shell command preview and write diff disclosure', () => {
    const dockDom = mount(createElement(SessionActionDock, {
      workspaceRoot: '/work/europe-q1',
      approvals: {
        state: 'read',
        lapsed: [],
        receipts: [],
        code: null,
        pending: [
          {
            requestId: 'req-write',
            toolName: 'mcp__amazon-seller__update_listings',
            callId: 'call-1',
            reason: '- € 38.90\n+ € 41.50',
            withdrawable: true,
          },
          {
            requestId: 'req-cmd',
            toolName: 'run_command',
            callId: 'call-2',
            reason: 'npx sage-sync push --market DE',
            withdrawable: true,
          },
        ],
      },
      onAnswerApproval: vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' })),
    }))

    expect(dockDom.querySelector('[data-approval-queue-tabs="true"]')).not.toBeNull()
    expect(dockDom.querySelector('[data-approval-diff-preview="true"]')?.textContent).toContain('查看差异预览（2 条变更）')
    expect(dockDom.querySelector('[data-snapshot-option="true"] input[type="checkbox"]')).not.toBeNull()

    const tabs = dockDom.querySelectorAll<HTMLButtonElement>('[data-approval-queue-tabs="true"] [role="tab"]')
    expect(tabs).toHaveLength(2)
    act(() => { tabs[1]!.click() })
    expect(dockDom.textContent).toContain('第 2 / 2 项')
    const cmdPreview = dockDom.querySelector('[data-command-preview="true"]')!
    expect(cmdPreview.textContent).toContain('受 Seatbelt 沙箱保护')
    expect(cmdPreview.textContent).toContain('$ npx sage-sync push --market DE')
  })
})
