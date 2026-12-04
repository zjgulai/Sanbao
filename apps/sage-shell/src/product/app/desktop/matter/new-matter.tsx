/** P1-T2: the first-matter creation flow.
 *
 * The draft chain already exists in main (`/.sage/draft/create → update → prepare-confirm →
 * convert`); the default desktop never consumed it. W3 (ADR-0508) walks the same chain behind a
 * four-step wizard — 目标 → 证据 → 判据 → 责任角色 — so each answer gets its own screen instead of
 * one dense form. The steps are local UI state only: the wire sequence is unchanged (one create,
 * one update carrying every field plus the optional clarification, one prepare, one convert), and
 * every refusal is still named with its next step. Nothing is optimistically shown as created.
 */
import { useRef, useState, type ReactNode } from 'react'
import type { ActionConfirmationCard } from '../../../../appservice/action-confirmations.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { describeReasonFamily, explainRefusal, recordRefusal } from '../ui/reason-copy.js'
import { FormField } from '../ui/form-field.js'
import { isRecord } from '../../../../base/record.js'

const PATHS = {
  create: '/.sage/draft/create',
  update: '/.sage/draft/update',
  prepare: '/.sage/draft/prepare-confirm',
  convert: '/.sage/draft/convert',
  reconcile: '/.sage/draft/reconcile',
} as const

interface Fields {
  readonly goal: string
  readonly deliverable: string
  readonly responsibility: string
  /** W3: the 证据 step — stored on the draft as `clarification` and declared into scope on convert. */
  readonly clarification: string
}

const EMPTY_FIELDS: Fields = { goal: '', deliverable: '', responsibility: '', clarification: '' }

async function post(path: string, body: Record<string, unknown>): Promise<unknown> {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const parsed: unknown = await response.json().catch(() => undefined)
    return parsed
  } catch {
    return undefined
  }
}

/** The closed draft-status shape: a malformed body never becomes a draft id. */
function draftIdOf(value: unknown): string | null {
  if (!isRecord(value) || value.state !== 'unlocked' || !Array.isArray(value.drafts)) return null
  const latest = value.drafts.at(-1)
  return isRecord(latest) && typeof latest.draftId === 'string' && latest.draftId !== '' ? latest.draftId : null
}

function failureOf(value: unknown, fallback: string): { readonly code: string, readonly stage: string | null, readonly retryable: boolean | null } {
  if (!isRecord(value)) return { code: fallback, stage: null, retryable: null }
  const code = typeof value.code === 'string' && value.code !== '' ? value.code : fallback
  return {
    code,
    stage: typeof value.stage === 'string' ? value.stage : null,
    retryable: typeof value.retryable === 'boolean' ? value.retryable : null,
  }
}

/** The named next step for the refusals this flow can actually produce. */
function nextStepOf(code: string): string {
  switch (code) {
    case 'locked': return '当前未登录；请先在账号菜单登录后重试。'
    case 'protected-effect-unavailable': return '创建暂不可用；可稍后重试。'
    case 'protected-effect-denied': return '当前身份没有创建事项的授权。'
    case 'confirmation-required':
    case 'confirmation-stale': return '确认卡已失效；请重新生成确认卡。'
    case 'confirmation-consumed': return '这张确认卡已使用过；请重新生成确认卡。'
    case 'outcome-unknown':
    case 'unknown': return '结果未知：只能核对同一操作，不要重复提交。'
    case 'matter-store-non-canonical-root': return '修复数据根路径：当前路径未使用规范物理路径，修复后再创建。'
    case 'matter-store-unsafe-mode': return '修复数据根权限：当前权限不符合安全要求，修复后再创建。'
    case 'matter-store-wrong-owner': return '修复数据根属主：当前属主不符合安全要求，修复后再创建。'
    case 'matter-store-capability-unavailable': return '当前运行环境不支持受控存储；请检查或更新应用运行环境。'
    case 'matter-store-invalid-config': return '受控存储配置无效；请修复配置后再创建。'
    case 'matter-store-io-unavailable': return '受控存储读写暂不可用；恢复后再创建。'
    case 'matter-store-schema-mismatch': return '受控存储结构与当前版本不匹配；请检查数据或更新应用。'
    case 'matter-store-storage-busy': return '受控存储正忙；请稍后重试。'
    default: return `本次未创建：${describeReasonFamily(code)}。`
  }
}

type Step =
  | { readonly kind: 'form' }
  | { readonly kind: 'confirm', readonly draftId: string, readonly card: ActionConfirmationCard }
  | { readonly kind: 'unknown', readonly draftId: string, readonly correlation: string }
  | { readonly kind: 'done', readonly matterRef: string }

/** W3: the wizard's four screens inside the `form` phase. Evidence is optional, so it never
 *  blocks advancement; the three required answers gate their own 下一步. */
type FormStep = 0 | 1 | 2 | 3

const FORM_STEPS: readonly { readonly title: string, readonly hint: string }[] = [
  { title: '目标', hint: '这件事要达成什么；会作为创建草稿的原始输入。' },
  { title: '证据', hint: '已有材料、背景或补充说明；可留空，随事项创建带入声明范围。' },
  { title: '判据', hint: '交付什么、怎样算完成。' },
  { title: '责任角色', hint: '谁负责推进这件事。' },
]

/** Land on the first unanswered required step so a prefilled draft never re-asks finished work. */
function initialFormStep(fields: Fields): FormStep {
  if (fields.goal.trim() === '') return 0
  if (fields.deliverable.trim() === '') return 2
  if (fields.responsibility.trim() === '') return 3
  return 3
}

export interface NewMatterInitialDraft {
  readonly draftId: string
  readonly goal: string
  readonly deliverable?: string
  readonly responsibility?: string
}

export interface NewMatterPanelProps {
  readonly initialDraft?: NewMatterInitialDraft
  readonly onCreated: (matterRef: string) => void
  readonly onCancel: () => void
}

export function NewMatterPanel({ initialDraft, onCreated, onCancel }: NewMatterPanelProps): ReactNode {
  const [fields, setFields] = useState<Fields>(() => {
    const base = initialDraft === undefined ? EMPTY_FIELDS : {
      goal: initialDraft.goal,
      deliverable: initialDraft.deliverable ?? '',
      responsibility: initialDraft.responsibility ?? '',
      clarification: '',
    }
    return base
  })
  const [formStep, setFormStep] = useState<FormStep>(() => initialFormStep(fields))
  const [step, setStep] = useState<Step>({ kind: 'form' })
  const [busy, setBusy] = useState(false)
  const mintedDraftIdRef = useRef<string | null>(initialDraft?.draftId ?? null)
  const [note, setNote] = useState('')

  const patch = (key: keyof Fields, value: string): void => {
    setFields((current) => ({ ...current, [key]: value }))
  }
  const incomplete = fields.goal.trim() === '' || fields.deliverable.trim() === '' || fields.responsibility.trim() === ''
  // Q3-28: each disabled primary action names its own blocker in `title` and on one inline line.
  const missingRequired = [
    ...(fields.goal.trim() === '' ? ['目标'] : []),
    ...(fields.deliverable.trim() === '' ? ['交付物'] : []),
    ...(fields.responsibility.trim() === '' ? ['责任角色'] : []),
  ]
  const stepBlocked = busy
    ? '正在提交，请等待本次结果。'
    : formStep === 0 && fields.goal.trim() === ''
      ? '填写目标后可继续。'
      : formStep === 2 && fields.deliverable.trim() === ''
        ? '填写交付物后可继续。'
        : formStep === 3 && missingRequired.length > 0
          ? `填写${missingRequired.join('、')}后可生成确认卡。`
          : null
  const confirmBlocked = busy ? '正在提交，请等待本次结果。' : null

  const fail = (code: string, stage?: string | null): void => {
    // The code and stage go to diagnostics; the note carries only the next step.
    recordRefusal('新建事项未完成', stage === null || stage === undefined ? code : `${code} · ${stage}`)
    setNote(`未完成：${nextStepOf(code)}`)
  }

  const submit = async (): Promise<void> => {
    if (busy || incomplete) return
    setBusy(true)
    setNote('')
    try {
      let draftId = initialDraft?.draftId ?? mintedDraftIdRef.current
      if (draftId === null) {
        const created = await post(PATHS.create, { rawInput: fields.goal })
        if (isRecord(created) && created.state === 'locked') {
          fail('locked')
          return
        }
        draftId = draftIdOf(created)
        if (draftId !== null) mintedDraftIdRef.current = draftId
        if (draftId === null) {
          const failure = failureOf(created, 'draft-create-unavailable')
          fail(failure.code, failure.stage)
          return
        }
      }
      const updated = await post(PATHS.update, {
        draftId,
        fields: {
          goal: fields.goal,
          deliverable: fields.deliverable,
          responsibility: fields.responsibility,
        },
        // W3: the 证据 step's text is the draft's clarification; empty adds no key.
        ...(fields.clarification.trim() === '' ? {} : { clarification: fields.clarification }),
      })
      if (draftIdOf(updated) !== draftId) {
        const failure = failureOf(updated, 'draft-update-unavailable')
        fail(failure.code, failure.stage)
        return
      }
      const prepared = await post(PATHS.prepare, { draftId })
      if (!isRecord(prepared) || prepared.state !== 'prepared' || !isRecord(prepared.card)
        || typeof prepared.card.confirmationId !== 'string' || prepared.card.confirmationId === '') {
        const failure = failureOf(prepared, 'confirmation-unavailable')
        fail(failure.code, failure.stage)
        return
      }
      setStep({ kind: 'confirm', draftId, card: prepared.card as unknown as ActionConfirmationCard })
    } finally {
      setBusy(false)
    }
  }

  const confirm = async (draftId: string, confirmationId: string): Promise<void> => {
    if (busy) return
    setBusy(true)
    setNote('')
    try {
      const outcome = await post(PATHS.convert, { draftId, confirmationId })
      if (isRecord(outcome) && outcome.state === 'converted'
        && typeof outcome.matterRef === 'string' && outcome.matterRef !== '') {
        setStep({ kind: 'done', matterRef: outcome.matterRef })
        onCreated(outcome.matterRef)
        return
      }
      if (isRecord(outcome) && outcome.state === 'unknown' && typeof outcome.correlation === 'string') {
        setStep({ kind: 'unknown', draftId, correlation: outcome.correlation })
        setNote('结果未知：创建可能已生效。只能核对同一操作，严禁重复提交。')
        return
      }
      const failure = failureOf(outcome, 'draft-convert-unavailable')
      fail(failure.code, failure.stage)
    } finally {
      setBusy(false)
    }
  }

  const reconcile = async (draftId: string): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      const outcome = await post(PATHS.reconcile, { draftId })
      if (isRecord(outcome) && outcome.state === 'settled'
        && typeof outcome.matterRef === 'string' && outcome.matterRef !== '') {
        setStep({ kind: 'done', matterRef: outcome.matterRef })
        onCreated(outcome.matterRef)
        return
      }
      if (isRecord(outcome) && outcome.state === 'failed') {
        setNote(explainRefusal('核对结论：未创建', typeof outcome.code === 'string' ? outcome.code : 'failed', '。可返回修改后重新提交。'))
        setStep({ kind: 'form' })
        return
      }
      setNote('核对仍未确认：保持只读，稍后再核对；不要重复提交。')
    } finally {
      setBusy(false)
    }
  }

  return <section className="new-matter" aria-label="新建事项">
    <h2>新建事项</h2>
    {step.kind === 'form' ? <>
      <ol className="new-matter-steps" aria-label="创建步骤">
        {FORM_STEPS.map((entry, index) => (
          <li key={entry.title} aria-current={index === formStep ? 'step' : undefined} data-done={index < formStep || undefined}>
            {entry.title}
          </li>
        ))}
      </ol>
      <p className="new-matter-step-hint">{FORM_STEPS[formStep]?.hint}</p>
      {formStep === 0 ? <FormField label="目标（必填）" variant="matter">
        <textarea rows={3} value={fields.goal} onChange={(event) => patch('goal', event.target.value)} />
      </FormField> : null}
      {formStep === 1 ? <FormField label="已有材料与背景（可选）" variant="matter">
        <textarea rows={4} value={fields.clarification} onChange={(event) => patch('clarification', event.target.value)} />
      </FormField> : null}
      {formStep === 2 ? <FormField label="交付物与成功判据（必填）" variant="matter">
        <textarea rows={2} value={fields.deliverable} onChange={(event) => patch('deliverable', event.target.value)} />
      </FormField> : null}
      {formStep === 3 ? <FormField label="责任角色（必填）" variant="matter">
        <input type="text" value={fields.responsibility} onChange={(event) => patch('responsibility', event.target.value)} />
      </FormField> : null}
      <div className="new-matter-actions">
        {formStep > 0 ? <button type="button" className="text-button" aria-label="上一步事项步骤" disabled={busy}
          onClick={() => { setFormStep((formStep - 1) as FormStep) }}>上一步</button> : null}
        {formStep < 3
          ? <button type="button" className="primary-button" aria-label="下一步事项步骤" disabled={stepBlocked !== null}
              title={stepBlocked ?? undefined} onClick={() => { setFormStep((formStep + 1) as FormStep) }}>下一步</button>
          : <button type="button" className="primary-button" aria-label="生成确认卡" disabled={stepBlocked !== null}
              title={stepBlocked ?? undefined} onClick={() => { void submit() }}>生成确认卡</button>}
        <button type="button" className="text-button" aria-label="取消新建事项" disabled={busy} onClick={onCancel}>取消</button>
      </div>
      {stepBlocked !== null ? <p className="new-matter-note" role="note">{stepBlocked}</p> : null}
    </> : null}
    {step.kind === 'confirm' ? <>
      <div className="new-matter-card" aria-label="创建确认卡">
        <p>对象：{step.card.target.matterRef}</p>
        <p>动作：{step.card.action.type}（{step.card.action.scope === 'matter' ? '整个事项' : '当前修订'}）</p>
        <p>前提：{step.card.prerequisites.map((entry) => `${entry.name}=${entry.state}`).join('；')}</p>
        <p>费用：不可预估</p>
        <p>确认只表示允许本次派发，不代表外部效果已发生。</p>
      </div>
      <div className="new-matter-actions">
        <button type="button" className="primary-button" aria-label="确认创建事项" disabled={confirmBlocked !== null}
          title={confirmBlocked ?? undefined}
          onClick={() => { void confirm(step.draftId, step.card.confirmationId) }}>确认创建</button>
        <button type="button" className="text-button" aria-label="返回修改" disabled={busy} onClick={() => setStep({ kind: 'form' })}>返回修改</button>
      </div>
      {confirmBlocked !== null ? <p className="new-matter-note" role="note">{confirmBlocked}</p> : null}
    </> : null}
    {step.kind === 'unknown' ? <>
      <p className="new-matter-note" role="status">结果未知：创建可能已生效。只能核对同一操作，严禁重复提交。</p>
      <div className="new-matter-actions">
        <button type="button" className="text-button" aria-label="核对创建结果" disabled={busy}
          onClick={() => { void reconcile(step.draftId) }}>核对创建结果</button>
      </div>
    </> : null}
    {step.kind === 'done' ? <>
      <p className="new-matter-note" role="status">事项已创建：{step.matterRef}</p>
      <div className="new-matter-actions">
        <button type="button" className="text-button" aria-label="完成新建事项" onClick={onCancel}>完成</button>
      </div>
    </> : null}
    {note !== '' ? <p className="new-matter-note" role="status">{note}</p> : null}
  </section>
}
