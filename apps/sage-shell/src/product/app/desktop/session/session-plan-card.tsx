import { useState, type ReactNode } from 'react'

import type { DesktopUsage } from '../client/client.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { Icon } from '../ui/icons.js'
import { SessionQuoteCard, copyAdminReminderText, resolveQuoteClosureContexts } from './session-quote-card.js'
import type { StoreQuoteFormInput, StoreQuoteView, StoreRunView } from '../extensions/store-run-contract.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { saveDesktopPlaybook } from '../experts/playbook-actions.js'
import {
  PLAN_STEP_MAX_COUNT,
  PLAN_STEP_TITLE_MAX_LENGTH,
  acceptDesktopPlan,
  executeDesktopPlanStep,
  prepareDesktopPlanStep,
  updateDesktopPlan,
  type DesktopPlanStepCard,
} from './plans.js'
import type { DesktopPlan, DesktopPlans } from './session.js'
import {
  SessionEstimatePanel,
  type EstimatePanelData,
  type EstimatePanelState,
} from './session-estimate-panel.js'

const PLAN_STEP_SEALS: readonly { readonly expertId: string; readonly alias: string }[] = [
  { expertId: 'AGT-001', alias: '衡远' },
  { expertId: 'AGT-008', alias: '观潮' },
  { expertId: 'AGT-022', alias: '觅位' },
  { expertId: 'AGT-015', alias: '明察' },
]

function stepSealFor(stepNo: number): { readonly expertId: string; readonly alias: string } {
  return PLAN_STEP_SEALS[Math.abs(stepNo - 1) % PLAN_STEP_SEALS.length]!
}

const STEP_READINESS_LABEL: Readonly<Record<'ready' | 'not-ready' | 'unknown', { readonly text: string; readonly tone: 'success' | 'warning' | 'brand' }>> = {
  ready: { text: '已就绪', tone: 'success' },
  'not-ready': { text: '暂未就绪', tone: 'warning' },
  unknown: { text: '待核验', tone: 'brand' },
}

interface EditablePlanStep {
  readonly key: string
  readonly sourceStepNo: number | null
  readonly title: string
  readonly readiness: 'ready' | 'not-ready' | 'unknown'
  readonly readinessNote: string
  readonly tuned: boolean
  readonly added: boolean
}

function initialEditableSteps(plan: DesktopPlan): readonly EditablePlanStep[] {
  return plan.steps.map((step) => ({
    key: `${plan.planId}:orig:${String(step.stepNo)}`,
    sourceStepNo: step.stepNo,
    title: step.title,
    readiness: step.readiness,
    readinessNote: step.readinessNote,
    tuned: false,
    added: false,
  }))
}

function isPlanDraftModified(plan: DesktopPlan, steps: readonly EditablePlanStep[]): boolean {
  if (steps.length !== plan.steps.length) return true
  return steps.some((step, idx) => step.sourceStepNo !== plan.steps[idx]?.stepNo || step.title !== plan.steps[idx]?.title)
}

export function SessionPlanCard({ plans, matterRef, usage, knowledgeBasisSummary, memoryHints, onOpenBilling, onNotifyAdmin, onPlansChanged, onReplan, activeQuote, activeQuoteInput, activeQuoteAccountId, activeBillingAccountId, activeBillingAccountLabel, availableCredits, cachedInputFilenames, onQuoteUpdated, onRunStarted, onRefreshBilling, onSwitchAccount }: {
  readonly plans?: DesktopPlans | null
  readonly matterRef?: string
  readonly usage?: DesktopUsage
  readonly knowledgeBasisSummary?: string
  readonly memoryHints?: readonly string[]
  readonly onOpenBilling?: () => void
  readonly onNotifyAdmin?: () => void
  readonly onPlansChanged?: () => void
  readonly onReplan?: (prompt: string) => void
  readonly activeQuote?: StoreQuoteView | null
  readonly activeQuoteInput?: StoreQuoteFormInput | null
  readonly activeQuoteAccountId?: string | null
  readonly activeBillingAccountId?: string | null
  readonly activeBillingAccountLabel?: string
  readonly availableCredits?: number | null
  readonly cachedInputFilenames?: readonly string[]
  readonly onQuoteUpdated?: (quote: StoreQuoteView) => void
  readonly onRunStarted?: (run: StoreRunView) => void
  readonly onRefreshBilling?: () => void | Promise<void>
  readonly onSwitchAccount?: () => void
}): ReactNode {
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [memoryDisabledForTask, setMemoryDisabledForTask] = useState(false)
  const [dismissedQuoteIds, setDismissedQuoteIds] = useState<ReadonlySet<string>>(() => new Set())
  const [prepared, setPrepared] = useState<{
    readonly planId: string
    readonly planTitle: string
    readonly stepNo: number
    readonly card: DesktopPlanStepCard
  } | null>(null)
  const [estimateStateOverride, setEstimateStateOverride] = useState<EstimatePanelState | null>(null)
  const [wasRejected, setWasRejected] = useState(false)
  const [scopeOverride, setScopeOverride] = useState<string | null>(null)
  const [editingStepKey, setEditingStepKey] = useState<string | null>(null)
  const [editingStepDraft, setEditingStepDraft] = useState('')
  const [draftStepsByPlan, setDraftStepsByPlan] = useState<Readonly<Record<string, readonly EditablePlanStep[]>>>({})
  const [addingPlanId, setAddingPlanId] = useState<string | null>(null)
  const [newStepDraft, setNewStepDraft] = useState('')
  const [nextAddedId, setNextAddedId] = useState(1)

  if (plans === undefined || plans === null) return null
  if (plans.state === 'unavailable') {
    return <section className="sage-chat-card-l1 sage-plan-card plan-card-atelier" aria-label="行动方案">
      <div className="sage-chat-card-head">
        <strong><Icon name="clock" size={14} /> 行动方案</strong>
        <span className="sage-tone-badge" data-tone="warning">暂不可用</span>
      </div>
      <p className="control-note" role="status">方案记录暂时读不出来——不据此断言没有方案。</p>
    </section>
  }
  if (plans.plans.length === 0) return null

  const stepsFor = (plan: DesktopPlan): readonly EditablePlanStep[] => (
    draftStepsByPlan[plan.planId] ?? initialEditableSteps(plan)
  )

  const updatePlanSteps = (planId: string, nextSteps: readonly EditablePlanStep[]): void => {
    setDraftStepsByPlan((prev) => ({ ...prev, [planId]: nextSteps }))
  }

  const resetPlanDraft = (planId: string): void => {
    setDraftStepsByPlan((prev) => {
      const next = { ...prev }
      delete next[planId]
      return next
    })
    setEditingStepKey(null)
    if (addingPlanId === planId) {
      setAddingPlanId(null)
      setNewStepDraft('')
    }
    setNote('已还原方案原始步骤。')
  }

  const acceptPlan = async (planId: string): Promise<void> => {
    if (busyKey !== null) return
    setBusyKey(`accept:${planId}`)
    setNote('')
    try {
      const outcome = await acceptDesktopPlan(planId)
      if (outcome.kind === 'ok') {
        setNote('已签收方案（仅确认方案范围，不会自动执行）。')
        onPlansChanged?.()
      } else if (outcome.kind === 'refused') {
        setNote(explainRefusal('签收方案未受理', outcome.code))
      } else {
        setNote('签收超时，请刷新核对当前方案状态。')
      }
    } finally {
      setBusyKey(null)
    }
  }

  const saveRevisedPlan = async (
    plan: DesktopPlan,
    steps: readonly EditablePlanStep[],
    _targetMatterRef: string,
  ): Promise<void> => {
    if (busyKey !== null || steps.length === 0) return
    setBusyKey(`revise:${plan.planId}`)
    setNote('')
    try {
      const outcome = await updateDesktopPlan({
        planId: plan.planId,
        title: plan.title,
        steps: steps.map((step) => step.title),
      })
      if (outcome.kind === 'ok') {
        setDraftStepsByPlan((prev) => {
          const next = { ...prev }
          delete next[plan.planId]
          return next
        })
        setNote('已原地更新修订方案。')
        onPlansChanged?.()
      } else if (outcome.kind === 'refused') {
        setNote(explainRefusal('保存修订方案未受理', outcome.code))
      } else {
        setNote('保存修订方案超时，请刷新核对当前方案列表。')
      }
    } finally {
      setBusyKey(null)
    }
  }

  const savePlanAsTemplate = async (plan: DesktopPlan, steps: readonly EditablePlanStep[]): Promise<void> => {
    if (busyKey !== null || steps.length === 0) return
    setBusyKey(`template:${plan.planId}`)
    setNote('')
    try {
      const err = await saveDesktopPlaybook({
        name: plan.title.slice(0, 100),
        steps: steps.map((step) => ({ instruction: step.title, expertRef: null })),
      }, () => {
        setNote('已保存为可复用流程模板。')
      })
      if (err !== null) {
        setNote(explainRefusal('保存流程模板未受理', err))
      }
    } finally {
      setBusyKey(null)
    }
  }

  const prepareStep = async (planId: string, planTitle: string, stepNo: number, displayTitle?: string): Promise<void> => {
    if (busyKey !== null) return
    setBusyKey(`prepare:${planId}:${String(stepNo)}`)
    setNote('')
    try {
      const outcome = await prepareDesktopPlanStep(planId, stepNo)
      if (outcome.kind === 'prepared') {
        const sameStep = prepared !== null && prepared.planId === planId && prepared.stepNo === stepNo
        if (!sameStep) {
          setWasRejected(false)
          setScopeOverride(displayTitle !== undefined ? `${planTitle} · 第 ${String(stepNo)} 步：${displayTitle}` : null)
        }
        setEstimateStateOverride(null)
        setPrepared({ planId, planTitle, stepNo, card: outcome.card })
        setNote(`第 ${String(stepNo)} 步确认卡已就绪，请核对前置条件。`)
      } else if (outcome.kind === 'refused') {
        setEstimateStateOverride(null)
        setNote(explainRefusal('准备确认卡未受理', outcome.code))
      } else {
        setEstimateStateOverride(null)
        setNote('准备确认卡超时，请刷新后重试。')
      }
    } finally {
      setBusyKey(null)
    }
  }

  const executePrepared = async (): Promise<void> => {
    if (prepared === null || busyKey !== null) return
    setBusyKey(`exec:${prepared.planId}:${String(prepared.stepNo)}`)
    setNote('')
    try {
      const outcome = await executeDesktopPlanStep(prepared.planId, prepared.stepNo, prepared.card.confirmationId)
      if (outcome.kind === 'settled') {
        setNote(`第 ${String(prepared.stepNo)} 步已完成执行回执。`)
        onPlansChanged?.()
      } else if (outcome.kind === 'not-ready') {
        setNote(explainRefusal('当前环境尚不支持直接运行此步骤', outcome.code))
      } else if (outcome.kind === 'refused') {
        setNote(explainRefusal('步骤执行未受理', outcome.code))
      } else {
        setNote('步骤执行状态待确认，请刷新方案列表。')
      }
    } finally {
      setBusyKey(null)
    }
  }

  const baseEstimateState: EstimatePanelState = prepared === null
    ? 'unavailable'
    : prepared.card.costEstimate.state === 'estimated'
      ? (wasRejected ? 'rejected-estimated' : 'estimated')
      : 'unavailable'
  const effectiveEstimateState: EstimatePanelState = estimateStateOverride ?? baseEstimateState
  const preparedEstimate: EstimatePanelData | null = prepared === null
    ? null
    : {
        state: effectiveEstimateState,
        scopeSummary: scopeOverride ?? `${prepared.planTitle} · 第 ${String(prepared.stepNo)} 步`,
        estimatedUsageLabel: prepared.card.costEstimate.state === 'estimated' ? prepared.card.costEstimate.label : null,
        code: prepared.card.costEstimate.note,
      }

  const refreshPreparedEstimate = async (): Promise<void> => {
    if (prepared === null) return
    setEstimateStateOverride('checking')
    await prepareStep(prepared.planId, prepared.planTitle, prepared.stepNo)
  }

  return <section className="sage-chat-card-l2 sage-plan-card plan-card-atelier" data-tone="brand" aria-label="行动方案">
    <div className="sage-chat-card-head">
      <h3><Icon name="check" size={14} /> 行动方案（{String(plans.plans.length)}）</h3>
      {plans.lastStepRun !== undefined && plans.lastStepRun !== null
        ? <span className="sage-tone-badge" data-tone="brand" data-step-state={plans.lastStepRun.state}>最近步骤：{{
          succeeded: '已完成',
          completed: '已完成',
          failed: '未完成',
          running: '执行中',
          skipped: '已跳过',
          cancelled: '已取消',
          blocked: '已拦截',
          accepted: '已受理',
          queued: '排队中',
        }[plans.lastStepRun.state] ?? '已更新'}</span>
        : null}
    </div>
    {memoryHints !== undefined && memoryHints.length > 0 ? (
      <div className={`m4-memory-bar${memoryDisabledForTask ? ' is-retracted' : ''}`} role="status" data-memory-plan-bar={memoryDisabledForTask ? 'disabled' : 'active'}>
        <span>
          {memoryDisabledForTask
            ? '本次任务已停用长期记忆'
            : `已沿用 ${String(memoryHints.length)} 条长期记忆（${memoryHints.slice(0, 2).join('、')}）`}
        </span>
        <button
          type="button"
          className="text-button"
          aria-label={memoryDisabledForTask ? '恢复沿用长期记忆' : '本次不用长期记忆'}
          onClick={() => setMemoryDisabledForTask((prev) => !prev)}
        >
          {memoryDisabledForTask ? '恢复沿用' : '本次不用'}
        </button>
      </div>
    ) : null}
    {plans.plans.map((plan) => {
      const steps = stepsFor(plan)
      const modified = isPlanDraftModified(plan, steps)
      const effectiveMatterRef = matterRef
      return <div key={plan.planId} className="sage-plan-item">
        <div className="sage-chat-card-head">
          <strong>{plan.title}</strong>
          <div className="sage-plan-actions">
            <span className="sage-tone-badge" data-tone={plan.state === 'accepted' ? 'success' : 'brand'}>
              {plan.state === 'accepted' ? '已签收' : '待签收'}
            </span>
            <button
              type="button"
              className="text-button plan-add-step-tonal"
              aria-label={`添加步骤 ${plan.title}`}
              disabled={busyKey !== null || steps.length >= PLAN_STEP_MAX_COUNT}
              onClick={() => { setAddingPlanId(plan.planId); setNewStepDraft('') }}>
              + 添加步骤
            </button>
          </div>
        </div>
        {usage !== undefined && plan.state === 'draft' && !dismissedQuoteIds.has(plan.planId)
          ? (() => {
            const closure = resolveQuoteClosureContexts({
              quote: activeQuote ?? null,
              quoteInput: activeQuoteInput ?? null,
              quoteAccountId: activeQuoteAccountId ?? null,
              activeBillingAccountId: activeBillingAccountId ?? null,
              ...(activeBillingAccountLabel !== undefined ? { activeBillingAccountLabel } : {}),
              availableCredits: availableCredits ?? null,
              usage,
              cachedFiles: cachedInputFilenames ?? [],
              ...(onQuoteUpdated !== undefined ? { onQuoteUpdated } : {}),
              ...(onRunStarted !== undefined ? { onRunStarted } : {}),
              ...(onRefreshBilling !== undefined ? { onRefreshBilling } : {}),
              ...(onSwitchAccount !== undefined ? { onSwitchAccount } : {}),
              onDefer: () => setDismissedQuoteIds((prev) => new Set([...prev, plan.planId])),
            })
            return <SessionQuoteCard
              title={plan.title}
              deliverableSummary={`共 ${String(steps.length)} 个执行步骤，按方案逐项产出可验收成果`}
              basisSummary={knowledgeBasisSummary ?? '按当前会话已挂载资料与通用规则执行'}
              steps={steps.map((step) => step.title)}
              usage={usage}
              busy={busyKey !== null}
              expiredContext={closure.expiredContext}
              topupResumeContext={closure.topupResumeContext}
              onAccept={() => { void acceptPlan(plan.planId) }}
              onReject={() => setDismissedQuoteIds((prev) => new Set([...prev, plan.planId]))}
              onNotifyAdmin={() => {
                if (onNotifyAdmin !== undefined) {
                  onNotifyAdmin()
                  return
                }
                const summary = `加购提醒：方案「${plan.title}」需要管理员补充额度后继续执行。`
                void copyAdminReminderText(summary).then(setNote)
              }}
              {...(onOpenBilling === undefined ? {} : { onOpenBilling })}
            />
          })()
          : null}
        <ol className="sage-plan-steps">
          {steps.map((step, idx) => {
            const displayStepNo = idx + 1
            const badge = STEP_READINESS_LABEL[step.readiness]
            const seal = stepSealFor(displayStepNo)
            const isEditingStep = editingStepKey === step.key
            return <li key={step.key} className="sage-plan-step plan-step-atelier-row">
              {isEditingStep
                ? <>
                  <input
                    type="text"
                    className="sg-field"
                    aria-label={`微调步骤输入 ${plan.title} 第 ${String(displayStepNo)} 步`}
                    maxLength={PLAN_STEP_TITLE_MAX_LENGTH}
                    value={editingStepDraft}
                    onChange={(event) => setEditingStepDraft(event.currentTarget.value)}
                  />
                  <button type="button" className="text-button" onClick={() => {
                    const trimmed = editingStepDraft.trim()
                    if (trimmed !== '') {
                      updatePlanSteps(plan.planId, steps.map((entry, entryIdx) => (
                        entryIdx === idx ? { ...entry, title: trimmed, tuned: true } : entry
                      )))
                      if (prepared !== null && prepared.planId === plan.planId && prepared.stepNo === step.sourceStepNo) {
                        setScopeOverride(`${plan.title} · 第 ${String(step.sourceStepNo)} 步：${trimmed}`)
                      }
                      setNote(`已微调第 ${String(displayStepNo)} 步说明（保存修订方案或提交执行时生效）。`)
                    }
                    setEditingStepKey(null)
                  }}>应用微调</button>
                  <button type="button" className="text-button" onClick={() => setEditingStepKey(null)}>取消</button>
                </>
                : <>
                  <span className="sage-plan-step-no">{`${String(displayStepNo).padStart(2, '0')} ·`}</span>
                  <span className="sage-plan-step-title">{step.title}</span>
                  {step.added ? <span className="sage-tone-badge" data-tone="brand">新增草稿</span> : null}
                  {step.tuned ? <span className="sage-tone-badge" data-tone="brand">已微调</span> : null}
                  <span className="sage-tone-badge" data-tone={badge.tone}>{badge.text}</span>
                  {step.readinessNote !== '' ? <span className="control-note">{step.readinessNote}</span> : null}
                  <div className="sage-plan-step-actions">
                    {([
                      ['微调', false, () => { setEditingStepKey(step.key); setEditingStepDraft(step.title) }],
                      ['上移', idx === 0, () => { const a = [...steps]; [a[idx - 1], a[idx]] = [a[idx]!, a[idx - 1]!]; updatePlanSteps(plan.planId, a) }],
                      ['下移', idx === steps.length - 1, () => { const a = [...steps]; [a[idx], a[idx + 1]] = [a[idx + 1]!, a[idx]!]; updatePlanSteps(plan.planId, a) }],
                      ['删除', steps.length <= 1, () => updatePlanSteps(plan.planId, steps.filter((_, j) => j !== idx))],
                    ] as const).map(([lbl, dis, fn]) => (
                      <button key={lbl} type="button" className="text-button" disabled={busyKey !== null || dis} aria-label={`${lbl}步骤 ${plan.title} 第 ${displayStepNo} 步`} onClick={fn}>{lbl}</button>
                    ))}
                    {step.sourceStepNo === null ? null
                      : <button
                        type="button"
                        className="text-button"
                        disabled={busyKey !== null}
                        aria-label={`准备确认卡 ${plan.title} 第 ${String(step.sourceStepNo)} 步`}
                        onClick={() => {
                          void prepareStep(plan.planId, plan.title, step.sourceStepNo!, step.tuned ? step.title : undefined)
                        }}>
                        准备确认卡
                      </button>}
                    <ExpertPortrait expertId={seal.expertId} alias={seal.alias} size={24} />
                  </div>
                </>}
            </li>
          })}
        </ol>
        {addingPlanId === plan.planId
          ? <div className="sage-plan-add-row">
            <input
              type="text"
              className="sg-field"
              aria-label={`新增步骤输入 ${plan.title}`}
              placeholder="输入新增步骤内容…"
              maxLength={PLAN_STEP_TITLE_MAX_LENGTH}
              value={newStepDraft}
              onChange={(event) => setNewStepDraft(event.currentTarget.value)}
            />
            <button type="button" className="sg-button" onClick={() => {
              const trimmed = newStepDraft.trim()
              if (trimmed === '' || steps.length >= PLAN_STEP_MAX_COUNT) return
              updatePlanSteps(plan.planId, [
                ...steps,
                {
                  key: `${plan.planId}:added:${String(nextAddedId)}`,
                  sourceStepNo: null,
                  title: trimmed,
                  readiness: 'unknown',
                  readinessNote: '',
                  tuned: false,
                  added: true,
                },
              ])
              setNextAddedId((seq) => seq + 1)
              setAddingPlanId(null)
              setNewStepDraft('')
            }}>添加</button>
            <button type="button" className="text-button" onClick={() => { setAddingPlanId(null); setNewStepDraft('') }}>取消</button>
          </div>
          : null}
        <div className="sage-plan-footer">
          <div className="sage-plan-footer-group">
            {onReplan === undefined ? null
              : <button
                type="button"
                className="text-button"
                disabled={busyKey !== null}
                aria-label={`重新拆解 ${plan.title}`}
                onClick={() => onReplan(`请基于当前调整重新拆解「${plan.title}」执行计划：\n${steps.map((s, idx) => `${String(idx + 1)}. ${s.title}`).join('\n')}`)}>
                重新拆解
              </button>}
            {modified
              ? <button type="button" className="text-button" disabled={busyKey !== null} onClick={() => resetPlanDraft(plan.planId)}>
                还原步骤
              </button>
              : null}
          </div>
          <div className="sage-plan-footer-group">
            {modified && effectiveMatterRef !== undefined
              ? <button
                type="button"
                className="primary-button"
                disabled={busyKey !== null}
                aria-label={`保存修订方案 ${plan.title}`}
                onClick={() => { void saveRevisedPlan(plan, steps, effectiveMatterRef) }}>
                保存修订方案
              </button>
              : null}
            <button
              type="button"
              className="text-button"
              disabled={busyKey !== null || steps.length === 0}
              aria-label={`存为流程模板 ${plan.title}`}
              onClick={() => { void savePlanAsTemplate(plan, steps) }}>
              存为流程模板
            </button>
            {plan.state === 'draft'
              ? <>
                <button
                  type="button"
                  className="primary-button plan-approve-primary"
                  disabled={busyKey !== null}
                  aria-label={`签收方案 ${plan.title}`}
                  onClick={() => { void acceptPlan(plan.planId) }}>
                  批准计划并开始执行
                </button>
                <span className="control-note">签收仅确认方案范围，不会自动执行。</span>
              </>
              : null}
          </div>
        </div>
      </div>
    })}
    {prepared !== null && preparedEstimate !== null
      ? <div className="sage-plan-confirm">
        <SessionEstimatePanel
          estimate={preparedEstimate}
          busy={busyKey !== null}
          onRequestEstimate={() => { void refreshPreparedEstimate() }}
          onRetryEstimate={() => { void refreshPreparedEstimate() }}
          onApproveEstimate={() => {
            setEstimateStateOverride('approved')
            void executePrepared()
          }}
          onRejectEstimate={() => {
            setWasRejected(true)
            setEstimateStateOverride('rejected-pending-estimate')
          }}
          onEditScope={(nextScope) => {
            if (effectiveEstimateState === 'unavailable') {
              setEstimateStateOverride('unavailable-editing-scope')
              return
            }
            setScopeOverride(nextScope)
            void refreshPreparedEstimate()
          }}
        />
        <div className="sage-plan-actions">
          <button
            type="button"
            className="text-button"
            disabled={busyKey !== null}
            aria-label={`提交执行 第 ${String(prepared.stepNo)} 步`}
            onClick={() => { void executePrepared() }}>
            提交执行
          </button>
          <button type="button" className="text-button" onClick={() => setPrepared(null)}>收起确认卡</button>
        </div>
      </div>
      : null}
    {note !== '' ? <p className="control-note" role="status">{note}</p> : null}
  </section>
}
