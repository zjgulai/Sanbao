import { useEffect, useState, type ReactNode } from 'react'

import { StatusDot } from '../ui/atelier-primitives.js'
import { Icon } from '../ui/icons.js'
import type { PlatformTag } from '../../../../domain/business-scenarios-catalog.js'

export interface WorkflowSignupReceipt {
  readonly registered: boolean
  readonly syncState: 'synced' | 'queued_local'
  readonly receiptText: string
  readonly createdAt?: string
}

export interface WorkflowCatalogItem {
  readonly slug: string
  readonly backendSlug?: string
  readonly title: string
  readonly scenario: string
  readonly subScenarioId?: string
  readonly platform?: PlatformTag
  readonly leadExpertId?: string
  readonly status: 'live' | 'coming-soon'
  readonly badgeLabel: string
  readonly summary: string
  readonly description: string
  readonly priceLabel: string
  readonly priceBadge: string
  readonly policyNote: string
  readonly ruleVersion: string
  readonly supportedInputs: string
  readonly deliverables: string
  readonly unitPrice?: number | null
  readonly trialAvailable?: boolean
  readonly runnable?: boolean
  readonly signupEligible?: boolean
  readonly signup?: WorkflowSignupReceipt | null
  readonly used?: boolean
  readonly scheduled?: boolean
  readonly connectUri?: string
  readonly docsUrl?: string
}

/** Stitch 2.7 (`A02` / `A02c` / `A03`): 400px right-edge docked workflow detail drawer. */
export function WorkflowDetailDrawer({
  item,
  onClose,
  onUse,
  onSignup,
  signingUp = false,
  signupNotice = null,
  onOpenDocs,
}: {
  readonly item: WorkflowCatalogItem | null
  readonly onClose: () => void
  readonly onUse: (item: WorkflowCatalogItem) => void
  readonly onSignup?: (item: WorkflowCatalogItem) => void
  readonly signingUp?: boolean
  readonly signupNotice?: string | null
  readonly onOpenDocs?: (url: string) => void
}): ReactNode {
  const [copied, setCopied] = useState(false)
  const [copyNotice, setCopyNotice] = useState('')
  const [specExpanded, setSpecExpanded] = useState(true)

  useEffect(() => {
    setCopied(false)
    setCopyNotice('')
    setSpecExpanded(true)
  }, [item?.slug])

  useEffect(() => {
    if (item === null || typeof document === 'undefined') return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [item, onClose])

  if (item === null) return null

  const rawConnectUri = typeof item.connectUri === 'string' ? item.connectUri.trim() : ''
  const connectUri = rawConnectUri !== '' ? rawConnectUri : null

  const copyConnectPrompt = (): void => {
    if (connectUri === null) return
    const prompt = `请接入 Sage 标准工具连接工作流：${connectUri}`
    const writer = typeof navigator !== 'undefined' ? navigator.clipboard?.writeText : undefined
    if (typeof writer === 'function') {
      void writer.call(navigator.clipboard, prompt).then(() => {
        setCopied(true)
        setCopyNotice('已复制接入提示词，可直接粘贴到其他 AI 工具。')
      }).catch(() => {
        setCopied(true)
        setCopyNotice('请手动复制上方连接地址并粘贴到其他 AI 工具。')
      })
      return
    }
    setCopied(true)
    setCopyNotice('请手动复制上方连接地址并粘贴到其他 AI 工具。')
  }

  return <>
    <div className="sage-drawer-scrim" aria-hidden="true" onClick={onClose} />
    <section
    className="wf-detail-drawer"
    role="dialog"
    aria-modal="true"
    aria-label={`工作流详情：${item.title}`}
    data-workflow-slug={item.slug}
    data-workflow-status={item.status}>
    <div className="wf-drawer-head">
      <div className="wf-drawer-head-copy">
        <h2>{item.title}</h2>
        <div className="wf-drawer-pills">
          <span className="wf-pill">工作流</span>
          <StatusDot tone={item.status === 'live' ? 'success' : 'neutral'} label={item.badgeLabel} />
        </div>
      </div>
      <button type="button" className="wf-drawer-close" aria-label="关闭抽屉" title="关闭工作流详情抽屉" onClick={onClose}>
        <Icon name="close" size={16} />
      </button>
    </div>

    <p className="wf-drawer-desc">{item.description}</p>

    <div className="wf-drawer-pricing">
      <div className="wf-drawer-price-row">
        <strong>{item.priceLabel}</strong>
        <span className="wf-pill">{item.priceBadge}</span>
      </div>
      <p className="wf-drawer-policy">{item.policyNote}</p>
    </div>

    {item.status === 'live'
      ? <div className="wf-drawer-actions">
        <button type="button" className="primary-button" onClick={() => onUse(item)}>使用工作流</button>
        <div className="wf-drawer-secondary-row">
          <button
            type="button"
            className={copied ? 'sg-button wf-copy-done' : 'sg-button'}
            title="复制外部 AI 工具接入提示词"
            onClick={copyConnectPrompt}>
            {copied ? '✓ 已复制' : '接入其他 AI 工具'}
          </button>
          {item.docsUrl !== undefined && onOpenDocs !== undefined
            ? <button type="button" className="sg-button" onClick={() => onOpenDocs(item.docsUrl!)}>官网详情</button>
            : null}
        </div>
        {connectUri !== null && copied
          ? <>
            <div className="wf-drawer-connect-box">标准工具连接：{connectUri}</div>
            <p className="wf-drawer-copy-note" role="status">{copyNotice}</p>
          </>
          : null}
        {connectUri === null
          ? <div className="wf-drawer-connect-box" data-connect-uri-missing="true">暂未提供外部直连地址</div>
          : null}
      </div>
      : <div className="wf-drawer-actions">
        <div className="wf-drawer-upcoming">
          <div className="wf-drawer-upcoming-title">
            <span className="wf-upcoming-dot" aria-hidden="true" />
            <span>筹备中 · 暂未开放调用</span>
          </div>
          <p>该工作流正在筹备中，暂不能在会话内调用或接入外部 AI 工具。</p>
        </div>
        {item.signup?.registered === true ? (
          <>
            <button
              type="button"
              className="wf-disabled-cta ds1-solid-disabled"
              disabled
              data-signup-state={item.signup.syncState}
              title={item.signup.receiptText}
            >
              已登记需求
            </button>
            <p className="wf-drawer-copy-note" role="status" data-testid="wf-drawer-signup-receipt">
              {item.signup.receiptText}
            </p>
          </>
        ) : item.signupEligible === true && onSignup !== undefined ? (
          <>
            <button
              type="button"
              className="primary-button wf-signup-cta"
              disabled={signingUp}
              onClick={() => onSignup(item)}
            >
              {signingUp ? '登记中…' : '登记需求'}
            </button>
            {signupNotice !== null ? (
              <p className="wf-drawer-copy-note" role="status">{signupNotice}</p>
            ) : null}
          </>
        ) : (
          <button type="button" className="wf-disabled-cta ds1-solid-disabled" disabled title="该工作流筹备中，开放后即可启用">筹备中 · 暂未开放</button>
        )}
        {item.docsUrl !== undefined && onOpenDocs !== undefined
          ? <button type="button" className="sg-button" onClick={() => onOpenDocs(item.docsUrl!)}>官网详情</button>
          : null}
      </div>}

    <div className="wf-drawer-spec">
      <button
        type="button"
        className="wf-drawer-spec-toggle"
        aria-expanded={specExpanded}
        onClick={() => setSpecExpanded((prev) => !prev)}>
        <span>查看详情</span>
        <Icon name={specExpanded ? 'chevron-up' : 'down'} size={14} />
      </button>
      {specExpanded
        ? <div className="wf-drawer-spec-body">
          <div className="wf-drawer-spec-row">
            <span>规则库版本</span>
            <strong>{item.ruleVersion}</strong>
          </div>
          <div className="wf-drawer-spec-row">
            <span>支持输入</span>
            <strong>{item.supportedInputs}</strong>
          </div>
          <div className="wf-drawer-spec-row">
            <span>交付产物</span>
            <strong>{item.deliverables}</strong>
          </div>
        </div>
        : null}
    </div>
  </section>
  </>
}
