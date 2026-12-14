import { useState, type ReactNode } from 'react'

import type { DesktopArtifactCard, DesktopArtifacts } from '../client/client.js'
import { decideDesktopAcceptance, type DesktopAcceptance, type DesktopAcceptanceDecideOutcome } from '../lifecycle-actions.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { SessionAppealModal } from './session-appeal-modal.js'

/** 交付验收（帧 08）。
 *
 *  验收是显式用户动作：卡片只在「验收通过 / 确认退回」被点击时调用
 *  `POST /.sage/acceptance/decide`。没有任何 effect——流式结束或回合结束都不会自行写入
 *  accepted。路由未就绪（unavailable / refused）时显示具名原因，绝不显示成功。
 *
 *  独立成文件是因为 `session-view.tsx` 已贴 800 行上限（ADR-0429 D68/D69）。 */

type DecisionNote =
  | { readonly kind: 'accepted'; readonly locked: boolean; readonly version: string }
  | { readonly kind: 'returned' }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'unbound' }

const REFUSAL_COPY: Record<string, string> = {
  'acceptance-locked': '该事项的版本已锁定，不能再做验收决定。',
  'acceptance-reason-required': '退回必须填写原因；未写入任何决定。',
  'acceptance-invalid': '验收请求不成立（缺少版本或原因）；未写入任何决定。',
}

function noteText(note: DecisionNote): string {
  switch (note.kind) {
    case 'accepted':
      return note.locked
        ? `已验收，版本已锁定（版本 ${note.version}）。`
        : `已验收，版本未锁定（版本 ${note.version}）；后续仍可做验收决定。`
    case 'returned': return '已退回修改，原因已记录；版本未锁定。'
    case 'refused': return REFUSAL_COPY[note.code] ?? explainRefusal('验收未受理', note.code, '；未写入任何决定。')
    case 'unavailable': return '验收服务暂时不可用，未写入任何决定。'
    case 'unbound': return '当前会话未绑定事项，无法记录验收；未写入任何决定。'
  }
}

export interface DeliverableContractItem {
  readonly label: string
  readonly satisfied: boolean
  readonly required: boolean
}

export interface DeliverableContractCheck {
  readonly items: readonly DeliverableContractItem[]
}

function hasMissingRequiredDeliverable(contract?: DeliverableContractCheck): boolean {
  return contract !== undefined && contract.items.some((item) => item.required && !item.satisfied)
}

export function DeliveryAcceptanceCard({ artifacts, matterRef, acceptance, deliverableContract, enableAppeal = false, verifiedSourceCount, onNextStep, onDecided }: {
  readonly artifacts?: DesktopArtifacts
  readonly matterRef?: string
  readonly acceptance?: DesktopAcceptance
  readonly deliverableContract?: DeliverableContractCheck
  readonly enableAppeal?: boolean
  readonly verifiedSourceCount?: number
  readonly onNextStep?: (prompt: string) => void
  readonly onDecided?: () => void
}): ReactNode {
  const [returningFor, setReturningFor] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<DecisionNote | null>(null)
  const [playbookOpen, setPlaybookOpen] = useState(false)
  const [playbookName, setPlaybookName] = useState('')
  const [playbookNote, setPlaybookNote] = useState('')
  const [appealModalOpen, setAppealModalOpen] = useState(false)
  const [submittedAppeal, setSubmittedAppeal] = useState<string | null>(null)
  const [supplementOpen, setSupplementOpen] = useState(false)
  const [supplementDraft, setSupplementDraft] = useState('')
  if (artifacts === undefined || artifacts.state !== 'read' || artifacts.cards.length === 0) return null
  const boundMatter = matterRef?.trim() ?? ''
  const unbound = boundMatter === ''
  const storedLock = !unbound && acceptance?.state === 'read'
    ? acceptance.locks.find((lock) => lock.matterRef === boundMatter) ?? null
    : null
  const storedDecision = !unbound && acceptance?.state === 'read'
    ? acceptance.decisions.filter((decision) => decision.matterRef === boundMatter).at(-1) ?? null
    : null
  const matterDecisions = !unbound && acceptance?.state === 'read'
    ? acceptance.decisions.filter((decision) => decision.matterRef === boundMatter)
    : []
  const effectiveNote: DecisionNote | null = note !== null
    ? note
    : storedLock !== null
      ? { kind: 'accepted', locked: true, version: storedLock.artifactVersion }
      : storedDecision !== null
        ? (storedDecision.outcome === 'accepted'
          ? { kind: 'accepted', locked: false, version: storedDecision.artifactVersion ?? '当前版本' }
          : { kind: 'returned' })
        : null
  const accepted = (effectiveNote?.kind === 'accepted' && effectiveNote.locked) || storedLock !== null
  const disabled = busy || accepted || unbound
  const storedAppealReason = storedDecision?.outcome === 'returned' && storedDecision.reason.startsWith('【申诉')
    ? storedDecision.reason
    : null
  const appealSummary = submittedAppeal ?? storedAppealReason
  const isAppealing = !accepted && appealSummary !== null

  const submitAppealDecision = async (artifactId: string, appealReason: string): Promise<boolean> => {
    if (disabled) return false
    setBusy(true)
    const result: DesktopAcceptanceDecideOutcome = await decideDesktopAcceptance({
      matterRef: boundMatter,
      outcome: 'returned',
      reason: appealReason,
      artifactVersion: artifactId,
    })
    setBusy(false)
    if (result.kind === 'saved') {
      setSubmittedAppeal(appealReason)
      setNote({ kind: 'returned' })
      onDecided?.()
      return true
    }
    setNote(result.kind === 'refused' ? { kind: 'refused', code: result.code } : { kind: 'unavailable' })
    return false
  }

  const decide = async (card: DesktopArtifactCard, outcome: 'accepted' | 'returned', written: string): Promise<void> => {
    if (disabled) return
    setBusy(true)
    const result: DesktopAcceptanceDecideOutcome = await decideDesktopAcceptance({
      matterRef: boundMatter, outcome, reason: written, artifactVersion: card.artifactId,
      ...(outcome === 'accepted' ? { lock: true } : {}),
    })
    setNote(result.kind === 'saved'
      ? result.outcome === 'accepted'
        ? { kind: 'accepted', locked: result.locked, version: card.artifactId }
        : { kind: 'returned' }
      : result.kind === 'refused' ? { kind: 'refused', code: result.code } : { kind: 'unavailable' })
    if (result.kind === 'saved') onDecided?.()
    setReturningFor(null)
    setReason('')
    setBusy(false)
  }

  return <section className="control-card delivery-card sage-chat-card-l2 sage-delivery-card"
    data-tone={hasMissingRequiredDeliverable(deliverableContract) ? 'warning' : 'brand'}
    aria-label="交付验收">
    <div className="sage-chat-card-head">
      <h3><Icon name="check" size={14} /> 交付验收</h3>
      <span className="sage-tone-badge" data-tone={hasMissingRequiredDeliverable(deliverableContract) ? 'warning' : 'brand'}>
        {hasMissingRequiredDeliverable(deliverableContract) ? '不完整' : '待您验收的成果'}
      </span>
    </div>
    <p className="control-note">{`本轮共生成 ${String(artifacts.cards.length)} 份成果 · 仅在点击验收后记录结论。`}</p>
    {deliverableContract !== undefined && deliverableContract.items.length > 0
      ? <div className="delivery-contract-check"
        data-deliverable-incomplete={hasMissingRequiredDeliverable(deliverableContract) ? 'true' : 'false'}>
        {hasMissingRequiredDeliverable(deliverableContract)
          ? <p className="control-note" role="status">交付清单不完整：请先补齐必填项后再验收通过，或退回修改。</p>
          : null}
        <ul className="workspace-list" aria-label="交付完整度核对">
          {deliverableContract.items.map((item) => <li key={item.label} className="matter-row">
            <span>{item.label}</span>
            <span className="sage-tone-badge" data-tone={item.satisfied ? 'success' : item.required ? 'warning' : 'brand'}>
              {item.satisfied ? '已齐备' : item.required ? '必填缺失' : '选填待补'}
            </span>
          </li>)}
        </ul>
      </div>
      : null}
    <ul className="workspace-list" aria-label="待验收成果">
      {artifacts.cards.map(card => <li key={card.artifactId} className="matter-row delivery-candidate">
        <span className="delivery-candidate-name">{card.name}</span>
        <span className="control-item-badge">{card.state === 'ready' ? '可预览' : card.state === 'absent' ? '已不在原位置' : '正在确认'}</span>
        <span className="delivery-card-actions">
          <button type="button" className="primary-button" aria-label={`验收通过 ${card.name}`}
            disabled={disabled || hasMissingRequiredDeliverable(deliverableContract)}
            onClick={() => { void decide(card, 'accepted', '') }}>验收通过</button>
          <button type="button" className="text-button" aria-label={`退回修改 ${card.name}`}
            disabled={disabled} aria-expanded={returningFor === card.artifactId}
            onClick={() => {
              setReturningFor(returningFor === card.artifactId ? null : card.artifactId)
              setReason('')
            }}>退回修改</button>
        </span>
        {returningFor === card.artifactId
          ? <div className="delivery-card-reason">
            <label className="control-note" htmlFor={`delivery-reason-${card.artifactId}`}>退回原因</label>
            <textarea id={`delivery-reason-${card.artifactId}`} rows={2} value={reason}
              aria-label={`退回原因 ${card.name}`}
              onChange={(event) => { setReason(event.target.value) }} />
            <small className="control-note" role="status">退回必须填写原因；原因为空时不能提交。</small>
            <button type="button" className="text-button" aria-label={`确认退回 ${card.name}`}
              disabled={disabled || reason.trim() === ''}
              onClick={() => { void decide(card, 'returned', reason.trim()) }}>确认退回</button>
          </div>
          : null}
      </li>)}
    </ul>
    {effectiveNote !== null
      ? <p className="control-note" role="status" data-acceptance-result={effectiveNote.kind}>{noteText(effectiveNote)}</p>
      : null}
    {enableAppeal
      ? <p className="delivery-source-verify control-note">
        {verifiedSourceCount !== undefined && verifiedSourceCount > 0
          ? `来源引用核验：已核验知识库来源 ${String(verifiedSourceCount)} 条；外部参考链接请人工复核。`
          : '来源引用核验：未挂载企业知识来源，结论按通用规范生成；外部参考链接请人工复核。'}
      </p>
      : null}
    {enableAppeal && !accepted && !isAppealing
      ? <div className="delivery-card-actions">
        <button type="button" className="text-button" aria-label="申诉这次交付" disabled={disabled}
          onClick={() => setAppealModalOpen(true)}>申诉</button>
      </div>
      : null}
    {enableAppeal && isAppealing
      ? <div className="delivery-appeal-status" data-appeal-status="pending">
        <div className="sage-chat-card-head">
          <strong>交付与申诉</strong>
          <span className="sage-tone-badge" data-tone="warning">申诉中</span>
        </div>
        <div className="delivery-appeal-timeline" aria-label="申诉处理进度">
          <span className="delivery-appeal-step is-done">提交申诉</span>
          <span className="delivery-appeal-step is-active">运营受理</span>
          <span className="delivery-appeal-step">等待判定</span>
        </div>
        <p className="control-note">{appealSummary}</p>
        {!supplementOpen
          ? <button type="button" className="text-button" aria-label="补充申诉材料" disabled={disabled}
            onClick={() => setSupplementOpen(true)}>补充材料</button>
          : <div className="delivery-card-reason">
            <textarea className="sg-field" rows={2} aria-label="补充申诉说明"
              placeholder="输入补充证据或说明…" value={supplementDraft}
              onChange={(event) => setSupplementDraft(event.currentTarget.value)} />
            <div className="delivery-card-actions">
              <button type="button" className="primary-button" aria-label="提交补充材料"
                disabled={disabled || supplementDraft.trim() === ''}
                onClick={() => {
                  const firstCard = artifacts.cards[0]
                  if (firstCard === undefined) return
                  void submitAppealDecision(firstCard.artifactId, `【申诉补充】${supplementDraft.trim()}`).then((ok) => {
                    if (ok) {
                      setSupplementDraft('')
                      setSupplementOpen(false)
                    }
                  })
                }}>提交补充</button>
              <button type="button" className="text-button" onClick={() => setSupplementOpen(false)}>取消</button>
            </div>
          </div>}
      </div>
      : null}
    {onNextStep !== undefined
      ? <div className="delivery-next-steps" aria-label="下一轮建议动作">
        <span className="composer-advanced-label">基于本次结果 · 下一轮动作</span>
        <div className="appeal-modal-chips">
          <button type="button" className="text-button" onClick={() => onNextStep(`请基于已交付成果（${artifacts.cards.map((c) => c.name).join('、')}）进行合规与细节复核。`)}>基于成果发起复核</button>
          <button type="button" className="text-button" onClick={() => onNextStep(`请整理「${artifacts.cards.map((c) => c.name).join('、')}」的执行摘要与行动建议。`)}>整理交付摘要</button>
          <button type="button" className="text-button" onClick={() => onNextStep(`请针对「${artifacts.cards[0]?.name ?? '当前交付成果'}」进一步优化表达并标出修改点。`)}>继续优化当前成果</button>
        </div>
      </div>
      : null}
    <SessionAppealModal
      open={enableAppeal && appealModalOpen}
      cards={artifacts.cards}
      busy={busy}
      onClose={() => setAppealModalOpen(false)}
      onSubmit={async (payload) => {
        const ok = await submitAppealDecision(payload.artifactId, payload.reason)
        if (ok) setAppealModalOpen(false)
      }}
    />
    {accepted
      ? <div className="delivery-playbook-save" aria-label="存为可复用流程">
          {!playbookOpen
            ? <button type="button" className="text-button" aria-label="存为协作流程"
                onClick={() => { setPlaybookName(`${artifacts.cards[0]!.name} 标准流程`); setPlaybookNote(''); setPlaybookOpen(true) }}>
                存为可复用流程
              </button>
            : <div className="settings-observed-row">
                <input aria-label="流程模板名称" value={playbookName} placeholder="输入模板名称"
                  onChange={(e) => setPlaybookName(e.currentTarget.value)} />
                <button type="button" className="primary-button" aria-label="确认保存流程模板"
                  disabled={busy || playbookName.trim() === ''}
                  onClick={() => {
                    setBusy(true); setPlaybookNote('')
                    const steps = artifacts.cards.map((c, idx) => ({
                      ordinal: idx + 1,
                      instruction: `按已验收成果「${c.name}」的口径与结构产出对应交付物并进行质量自检`,
                      expertRef: null,
                    }))
                    void fetch('/.sage/playbook', {
                      method: 'POST',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({ action: 'save', name: playbookName.trim(), steps, savedFrom: 'delivery' }),
                    }).then(async (res) => {
                      const out = await res.json().catch(() => null) as { state?: string; code?: string } | null
                      setBusy(false)
                      if (out?.state === 'saved') {
                        setPlaybookOpen(false)
                        setPlaybookNote(`已保存流程「${playbookName.trim()}」，可在协作流程或自动化里重复使用。`)
                        onDecided?.()
                      } else {
                        setPlaybookNote(explainRefusal('保存流程没成功', out?.code ?? 'playbook-not-saved'))
                      }
                    }).catch(() => { setBusy(false); setPlaybookNote('保存流程失败，请稍后重试。') })
                  }}>确认保存</button>
                <button type="button" className="text-button" aria-label="取消保存流程模板" onClick={() => setPlaybookOpen(false)}>取消</button>
              </div>}
          {playbookNote !== '' ? <p className="control-note" role="status">{playbookNote}</p> : null}
        </div>
      : null}
    {matterDecisions.length > 0
      ? <details className="delivery-history-fold">
        <summary>{`验收记录（${String(matterDecisions.length)}）`}</summary>
        <ul className="workspace-list" aria-label="验收历史记录">
          {matterDecisions.map((item) => <li key={item.decisionId} className="matter-row">
            <span>{item.outcome === 'accepted' ? '验收通过' : '退回修改'}{item.reason !== '' ? ` · ${item.reason}` : ''}</span>
            <span className="control-note">{`${item.artifactVersion ?? '当前版本'} · ${item.decidedAt}`}</span>
          </li>)}
        </ul>
      </details>
      : null}
    {unbound
      ? <p className="control-note" role="status">先选定或创建一个任务，才能做验收决定。</p>
      : null}
  </section>
}
