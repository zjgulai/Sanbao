import { useEffect, useRef, useState, type ReactNode } from 'react'

import type { DesktopArtifactCard } from '../client/client.js'
import { Icon } from '../ui/icons.js'
import { isImeComposing } from '../ui/keyboard-guards.js'

/**
 * app_a09: Structured delivery appeal modal.
 *
 * Writes through the real acceptance ledger (`outcome: 'returned'`) via parent
 * callback with explicit target artifact ID and structured appeal reason.
 */

export const APPEAL_CATEGORY_OPTIONS = [
  '结论判错',
  '漏掉问题',
  '依据引用错误',
  '报告无法打开',
  '其他',
] as const

export function formatStructuredAppealReason(input: {
  readonly targetNames: readonly string[]
  readonly categories: readonly string[]
  readonly detail: string
}): string {
  const targets = input.targetNames.length > 0 ? input.targetNames.join('、') : '交付成果'
  const cats = input.categories.length > 0 ? input.categories.join('、') : '质量复核'
  const trimmed = input.detail.trim()
  return `【申诉】对象：${targets}｜原因分类：${cats}${trimmed !== '' ? `｜补充说明：${trimmed}` : ''}`
}

export interface SessionAppealModalProps {
  readonly open: boolean
  readonly cards: readonly DesktopArtifactCard[]
  readonly busy?: boolean
  readonly onClose: () => void
  readonly onSubmit: (payload: {
    readonly artifactId: string
    readonly reason: string
    readonly summary: string
  }) => Promise<void> | void
}

export function SessionAppealModal({
  open,
  cards,
  busy = false,
  onClose,
  onSubmit,
}: SessionAppealModalProps): ReactNode {
  const [selectedCardIds, setSelectedCardIds] = useState<readonly string[]>(() => (
    cards[0] === undefined ? [] : [cards[0].artifactId]
  ))
  const [selectedCategories, setSelectedCategories] = useState<readonly string[]>([])
  const [detail, setDetail] = useState('')
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const busyRef = useRef(busy)
  busyRef.current = busy

  useEffect(() => {
    if (!open) return
    setSelectedCardIds((prev) => {
      const valid = prev.filter((id) => cards.some((card) => card.artifactId === id))
      if (valid.length > 0) return valid
      return cards[0] === undefined ? [] : [cards[0].artifactId]
    })
  }, [open, cards])

  useEffect(() => {
    if (!open) return undefined
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event) || busyRef.current) return
      event.preventDefault()
      event.stopPropagation()
      closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener?.isConnected === true) opener.focus()
    }
  }, [open])

  if (!open) return null

  const toggleCard = (artifactId: string) => {
    setSelectedCardIds((prev) => (
      prev.includes(artifactId) ? prev.filter((id) => id !== artifactId) : [...prev, artifactId]
    ))
  }

  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) => (
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    ))
  }

  const targetCards = cards.filter((card) => selectedCardIds.includes(card.artifactId))
  const targetNames = targetCards.map((card) => card.name)
  const needsDetail = selectedCategories.includes('其他') || selectedCategories.length === 0
  const canSubmit = !busy
    && targetCards.length > 0
    && (!needsDetail || detail.trim() !== '')
    && (selectedCategories.length > 0 || detail.trim() !== '')

  const previewSummary = `本次申诉：${targetNames.join('、') || '未选成果'} · ${selectedCategories.join(' / ') || '请补充说明'}`
  const primaryArtifactId = targetCards[0]?.artifactId ?? cards[0]?.artifactId ?? ''

  return (
    <div
      className="sg-dialog-backdrop"
      role="presentation"
    >
      <div className="sg-dialog appeal-dialog" role="dialog" aria-modal="true" aria-label="申诉这次交付">
        <div className="sage-chat-card-head">
          <h3><Icon name="info" size={14} /> 申诉这次交付</h3>
          <button type="button" className="icon-button" aria-label="关闭申诉弹窗" disabled={busy} onClick={onClose}>
            <Icon name="close" size={14} />
          </button>
        </div>
        <p className="sg-dialog-message">同一次交付记录支持补充材料；提交后进入待核定流程。</p>

        <div className="appeal-modal-section">
          <span className="composer-advanced-label">申诉哪些成果</span>
          <div className="appeal-modal-chips">
            {cards.map((card) => {
              const selected = selectedCardIds.includes(card.artifactId)
              return (
                <button
                  key={card.artifactId}
                  type="button"
                  aria-pressed={selected}
                  className={selected ? 'sg-choice-chip is-selected' : 'sg-choice-chip'}
                  disabled={busy}
                  onClick={() => toggleCard(card.artifactId)}
                >
                  {card.name}
                </button>
              )
            })}
          </div>
        </div>

        <div className="appeal-modal-section">
          <span className="composer-advanced-label">没做到的结果定义</span>
          <div className="appeal-modal-chips">
            {APPEAL_CATEGORY_OPTIONS.map((category) => {
              const selected = selectedCategories.includes(category)
              return (
                <button
                  key={category}
                  type="button"
                  aria-pressed={selected}
                  className={selected ? 'sg-choice-chip is-selected' : 'sg-choice-chip'}
                  disabled={busy}
                  onClick={() => toggleCategory(category)}
                >
                  {category}
                </button>
              )
            })}
          </div>
        </div>

        <div className="appeal-modal-section">
          <label className="composer-advanced-label" htmlFor="sage-appeal-reason-input">理由</label>
          <textarea
            id="sage-appeal-reason-input"
            className="sg-field sg-field-multiline"
            rows={3}
            aria-label="申诉补充理由"
            placeholder="填写具体问题所在与期望复核的依据…"
            value={detail}
            disabled={busy}
            onChange={(event) => setDetail(event.currentTarget.value)}
          />
          <small className="control-note">选择「其他」时请填写具体理由。</small>
        </div>

        <p className="control-note" role="status">{previewSummary}</p>

        <div className="sg-dialog-actions">
          <button type="button" className="text-button" disabled={busy} onClick={onClose}>取消</button>
          <button
            type="button"
            className="primary-button"
            aria-label="提交申诉"
            disabled={!canSubmit}
            onClick={() => {
              if (!canSubmit || primaryArtifactId === '') return
              const reason = formatStructuredAppealReason({
                targetNames,
                categories: selectedCategories,
                detail,
              })
              void onSubmit({ artifactId: primaryArtifactId, reason, summary: previewSummary })
            }}
          >
            提交申诉
          </button>
        </div>
      </div>
    </div>
  )
}
