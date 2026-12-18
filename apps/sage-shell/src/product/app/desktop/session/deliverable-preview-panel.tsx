import { useState, type ReactNode } from 'react'

import type { DesktopArtifactCard } from '../client/client.js'
import { ArtifactVersionBrowser } from './artifact-version-browser.js'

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
  onOpenMatter,
  onRestored,
  complianceLocked = false,
  complianceLockReason = '需合规专家「律衡」复核通过后方可导出',
}: DeliverablePreviewPanelProps): ReactNode {
  const [compareOpen, setCompareOpen] = useState(false)

  const sourceText = card.matterRef !== undefined && card.matterRef !== ''
    ? `所属事项：${card.matterRef}`
    : matterTitle != null && matterTitle !== ''
      ? `来源事项：${matterTitle}`
      : null

  return (
    <aside className="deliverable-preview-panel" aria-label={`成果详情 ${card.name}`}>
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
    </aside>
  )
}
