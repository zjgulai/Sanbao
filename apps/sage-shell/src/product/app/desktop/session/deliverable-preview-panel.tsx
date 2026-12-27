import { useState, type ReactNode } from 'react'

import type { DesktopArtifactCard } from '../client/client.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { ArtifactVersionBrowser } from './artifact-version-browser.js'

export interface DeliverableRelaySeed {
  readonly expertId: string
  readonly expertLabel: string
  readonly title: string
  readonly prompt: string
  readonly deliverableName: string
  readonly summary: string
}

export interface DeliverablePreviewPanelProps {
  readonly card: DesktopArtifactCard & { readonly matterRef?: string }
  readonly categoryLabel: string
  readonly preflightLabel?: string | undefined
  readonly preflightChecks?: readonly string[] | undefined
  readonly matterTitle?: string | null | undefined
  readonly busy: boolean
  readonly onClose: () => void
  readonly onOpenArtifact?: ((artifactId: string) => void) | undefined
  readonly onExport: () => void
  readonly onOpenExcelDiff?: (() => void) | undefined
  readonly onPromote?: (() => void) | undefined
  readonly onLaunchRelayTask?: ((seed: DeliverableRelaySeed) => void) | undefined
  readonly onOpenMatter?: ((matterRef: string) => void) | undefined
  readonly onRestored?: (() => void) | undefined
  readonly complianceLocked?: boolean | undefined
  readonly complianceLockReason?: string | undefined
}

/** Inline detail inspector for a deliverable card (`app_54` / `app_55`): preflight breakdown,
 *  on-demand version diff browser, and explicit next-step handoffs. */
export function DeliverablePreviewPanel({
  card,
  categoryLabel,
  preflightLabel,
  preflightChecks,
  matterTitle,
  busy,
  onClose,
  onOpenArtifact,
  onExport,
  onOpenExcelDiff,
  onPromote,
  onLaunchRelayTask,
  onOpenMatter,
  onRestored,
  complianceLocked = false,
  complianceLockReason = '需合规专家「律衡」复核通过后方可导出',
}: DeliverablePreviewPanelProps): ReactNode {
  const [compareOpen, setCompareOpen] = useState(false)
  const [relayNote, setRelayNote] = useState<string | null>(null)

  const summaryText = card.preflight?.summary ?? `${categoryLabel} · ${card.name}`
  const launchExpertRelay = (expertId: string, expertLabel: string, title: string, prompt: string): void => {
    const seed: DeliverableRelaySeed = {
      expertId,
      expertLabel,
      title,
      prompt,
      deliverableName: card.name,
      summary: summaryText,
    }
    if (onLaunchRelayTask !== undefined) {
      onLaunchRelayTask(seed)
      setRelayNote(`已带入「${card.name}」摘要，正在拉起 ${expertLabel}。`)
      return
    }
    setRelayNote(`已预填「${card.name}」摘要，等待新任务接力至 ${expertLabel}。`)
  }
  const triggerAutomationRelay = (): void => {
    if (onPromote !== undefined) {
      onPromote()
      setRelayNote(`已打开定期追踪设置：「${card.name}」。`)
      return
    }
    setRelayNote(`已预填「${card.name}」摘要，等待配置定期追踪。`)
  }

  const sourceText = card.matterRef !== undefined && card.matterRef !== ''
    ? `所属事项：${card.matterRef}`
    : matterTitle != null && matterTitle !== ''
      ? `来源事项：${matterTitle}`
      : null

  return (
    <aside className="deliverable-preview-panel" aria-label={`成果详情 ${card.name}`}>
      <div className="deliverable-doc-layout">
      <div className="deliverable-doc-stage">
      <div className="deliverable-preview-head">
        <div>
          <h3>{card.name}</h3>
          <small className="page-note">
            {[
              categoryLabel,
              card.bytes === null ? null : `${String(card.bytes)} B`,
              sourceText,
            ].filter((part): part is string => part !== null).join(' · ')}
          </small>
        </div>
        <button
          type="button"
          className="text-button"
          aria-label="关闭成果详情"
          onClick={onClose}
        >
          关闭
        </button>
      </div>

      {card.preflight === undefined ? (
        <p className="page-note">暂无预检记录。</p>
      ) : (
        <div className="workspace-block">
          <div className="deliverable-preview-head">
            <span
              className="control-item-badge"
              data-preflight={card.preflight.status}
              title={card.preflight.summary}
            >
              {preflightLabel ?? card.preflight.status}
            </span>
            <small className="page-note">{card.preflight.summary}</small>
          </div>
          {preflightChecks !== undefined && preflightChecks.length > 0 ? (
            <div className="sg-facet-row">
              {preflightChecks.map((label, idx) => (
                <span key={`${label}:${String(idx)}`} className="control-item-badge">{label}</span>
              ))}
            </div>
          ) : null}
        </div>
      )}

      <div className="deliverable-preview-head">
        <strong>版本对比与回滚</strong>
        <button
          type="button"
          className="text-button"
          aria-pressed={compareOpen}
          aria-label={`对比成果版本 ${card.name}`}
          onClick={() => setCompareOpen((open) => !open)}
        >
          {compareOpen ? '退出版本对比' : '版本对比'}
        </button>
      </div>

      {compareOpen ? (
        <ArtifactVersionBrowser artifactId={card.artifactId} name={card.name} onRestored={onRestored} />
      ) : null}

      <div className="deliverable-handoff-actions" role="group" aria-label="下一步流转">
        <strong>下一步流转</strong>
        {onOpenArtifact === undefined ? null : (
          <button
            type="button"
            className="text-button"
            onClick={() => onOpenArtifact(card.artifactId)}
          >
            在右侧面板打开
          </button>
        )}
        {card.name.toLowerCase().endsWith('.xlsx') && onOpenExcelDiff !== undefined ? (
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={onOpenExcelDiff}
          >
            单元格对比
          </button>
        ) : null}
        <button
          type="button"
          className={complianceLocked ? 'plugin-uninstall-locked' : 'text-button'}
          disabled={busy || complianceLocked}
          title={complianceLocked ? complianceLockReason : undefined}
          onClick={onExport}
        >
          导出下载
        </button>
        {onPromote === undefined ? null : (
          <button
            type="button"
            className="text-button"
            onClick={onPromote}
          >
            沉淀为自动化
          </button>
        )}
        {card.matterRef !== undefined && card.matterRef !== '' && onOpenMatter !== undefined ? (
          <button
            type="button"
            className="text-button"
            aria-label={`回到来源事项 ${card.matterRef}`}
            onClick={() => onOpenMatter(card.matterRef!)}
          >
            回到来源事项
          </button>
        ) : null}
      </div>

      <section className="deliverable-relay-section" data-relay-strip="true" aria-label="基于这份报告 · 下一轮动作">
        <div className="deliverable-relay-head">
          <strong>基于这份报告 · 下一轮动作</strong>
          <small className="page-note">点击携带当前报告标题与摘要进入下一步</small>
        </div>
        <div className="deliverable-relay-grid">
          <article className="deliverable-relay-card" data-relay-target="AGT-028">
            <div className="deliverable-relay-title">
              <ExpertPortrait expertId="AGT-028" alias="译境" size={24} />
              <span>译境（德语本地化）</span>
            </div>
            <p className="deliverable-relay-desc">生成符合德国工程表达的 Listing 与说明书</p>
            <button
              type="button"
              className="text-button deliverable-relay-cta"
              aria-label="拉起译境"
              onClick={() => launchExpertRelay(
                'AGT-028',
                '译境',
                `${card.name} · 德语本地化`,
                `基于成果「${card.name}」（摘要：${summaryText}），生成符合德国工程表达的 Listing 与说明书。`,
              )}
            >
              拉起译境 →
            </button>
          </article>
          <article className="deliverable-relay-card" data-relay-target="AGT-043">
            <div className="deliverable-relay-title">
              <ExpertPortrait expertId="AGT-043" alias="律衡" size={24} />
              <span>律衡（EPR 核查）</span>
            </div>
            <p className="deliverable-relay-desc">梳理 WEEE 与德国 EPR 包装法注册清单</p>
            <button
              type="button"
              className="text-button deliverable-relay-cta"
              aria-label="生成核查清单"
              onClick={() => launchExpertRelay(
                'AGT-043',
                '律衡',
                `${card.name} · EPR 核查`,
                `基于成果「${card.name}」（摘要：${summaryText}），梳理 WEEE 与德国 EPR 包装法注册清单。`,
              )}
            >
              生成核查清单 →
            </button>
          </article>
          <article className="deliverable-relay-card" data-relay-target="automation">
            <div className="deliverable-relay-title">自动化 · 竞品追踪</div>
            <p className="deliverable-relay-desc">每月自动追踪 Top 20 价格带与差评变化</p>
            <button
              type="button"
              className="text-button deliverable-relay-cta"
              aria-label="存为定期追踪"
              onClick={triggerAutomationRelay}
            >
              存为定期追踪 →
            </button>
          </article>
        </div>
        {relayNote === null ? null : <p className="page-note" role="status">{relayNote}</p>}
      </section>
      </div>
      <div className="deliverable-meta-rail" aria-label="成果元数据与快捷动作">
        <strong>文档信息</strong>
        <small className="page-note tnum">{`${categoryLabel}${card.bytes === null ? '' : ` · ${String(card.bytes)} B`}`}</small>
        {sourceText === null ? null : <small className="page-note">{sourceText}</small>}
        {onPromote === undefined ? null : (
          <button type="button" className="sg-button sg-button-secondary" onClick={onPromote}>
            沉淀为自动化规则
          </button>
        )}
        <button
          type="button"
          className={complianceLocked ? 'plugin-uninstall-locked' : 'primary-button'}
          disabled={busy || complianceLocked}
          title={complianceLocked ? complianceLockReason : undefined}
          onClick={onExport}
        >
          导出
        </button>
      </div>
      </div>
    </aside>
  )
}
