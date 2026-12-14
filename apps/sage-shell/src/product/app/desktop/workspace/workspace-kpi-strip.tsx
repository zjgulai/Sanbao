import type { ReactNode } from 'react'

import type {
  DesktopMatterLinks,
  DesktopMatterList,
  DesktopReadoutKnowledge,
  DesktopWorkspaceEntry,
} from '../client/client.js'

export interface WorkspaceKpiSummary {
  readonly activeMatters: number | null
  readonly knowledgeBaseCount: number | null
  readonly knowledgeDocCount: number
  readonly ruleCount: number | null
  readonly pathStatusLabel: '本地目录有效' | '目录路径缺失' | '未核验'
}

export function computeWorkspaceKpiSummary(input: {
  readonly entry: DesktopWorkspaceEntry
  readonly matterList: DesktopMatterList | undefined
  readonly matterLinks?: DesktopMatterLinks | undefined
  readonly readoutKnowledge?: DesktopReadoutKnowledge | undefined
  readonly ruleCount?: number | null | undefined
}): WorkspaceKpiSummary {
  const links = input.matterLinks?.state === 'read' ? input.matterLinks.links : []
  const linkedRefs = new Set(
    links.filter((link) => link.workspaceRef === input.entry.workspaceId).map((link) => link.matterRef),
  )

  let activeMatters: number | null = null
  if (input.matterList?.state === 'read') {
    activeMatters = input.matterList.items.filter((item) => (
      item.lifecycle === 'active'
      && (item.workspaceRef === input.entry.workspaceId || (item.matterRef !== null && linkedRefs.has(item.matterRef)))
    )).length
  }

  let knowledgeBaseCount: number | null = null
  let knowledgeDocCount = 0
  if (input.readoutKnowledge?.state === 'read') {
    const scopedBases = input.readoutKnowledge.bases.filter(
      (base) => base.scope === 'user' || base.workspaceRefs.includes(input.entry.workspaceId),
    )
    knowledgeBaseCount = scopedBases.length
    knowledgeDocCount = scopedBases.reduce((sum, base) => sum + base.documentCount, 0)
  }

  const ruleCount = typeof input.ruleCount === 'number' ? input.ruleCount : null
  const pathStatusLabel = input.entry.pathVerification === 'verified'
    ? '本地目录有效'
    : input.entry.pathVerification === 'missing'
      ? '目录路径缺失'
      : '未核验'

  return {
    activeMatters,
    knowledgeBaseCount,
    knowledgeDocCount,
    ruleCount,
    pathStatusLabel,
  }
}

export function WorkspaceKpiStrip({
  entry,
  matterList,
  matterLinks,
  readoutKnowledge,
  ruleCount,
  onJumpTab,
}: {
  readonly entry: DesktopWorkspaceEntry
  readonly matterList: DesktopMatterList | undefined
  readonly matterLinks?: DesktopMatterLinks | undefined
  readonly readoutKnowledge?: DesktopReadoutKnowledge | undefined
  readonly ruleCount?: number | null | undefined
  readonly onJumpTab?: ((tab: 'tasks' | 'rules' | 'files') => void) | undefined
}): ReactNode {
  const summary = computeWorkspaceKpiSummary({
    entry,
    matterList,
    matterLinks,
    readoutKnowledge,
    ruleCount,
  })

  return (
    <div className="ws-kpi-strip" role="region" aria-label="工作区运行概览">
      <div className="ws-kpi-tile">
        <span className="ws-kpi-label">活跃事项</span>
        {onJumpTab === undefined ? (
          <strong className="ws-kpi-value">
            {summary.activeMatters === null ? '未读取' : `${String(summary.activeMatters)} 项`}
          </strong>
        ) : (
          <button
            type="button"
            className="text-button ws-kpi-value"
            aria-label="跳转到工作区事项"
            onClick={() => onJumpTab('tasks')}
          >
            {summary.activeMatters === null ? '未读取' : `${String(summary.activeMatters)} 项`}
          </button>
        )}
      </div>

      <div className="ws-kpi-tile">
        <span className="ws-kpi-label">关联知识库</span>
        <strong className="ws-kpi-value">
          {summary.knowledgeBaseCount === null ? '未读取' : `${String(summary.knowledgeBaseCount)} 个`}
        </strong>
        {summary.knowledgeBaseCount !== null && summary.knowledgeBaseCount > 0 ? (
          <small className="page-note">{`${String(summary.knowledgeDocCount)} 篇资料`}</small>
        ) : null}
      </div>

      <div className="ws-kpi-tile">
        <span className="ws-kpi-label">生效规则</span>
        {onJumpTab === undefined ? (
          <strong className="ws-kpi-value">
            {summary.ruleCount === null ? '未读取' : `${String(summary.ruleCount)} 条`}
          </strong>
        ) : (
          <button
            type="button"
            className="text-button ws-kpi-value"
            aria-label="跳转到工作区规则"
            onClick={() => onJumpTab('rules')}
          >
            {summary.ruleCount === null ? '点击查看' : `${String(summary.ruleCount)} 条`}
          </button>
        )}
      </div>

      <div className="ws-kpi-tile">
        <span className="ws-kpi-label">本地目录状态</span>
        <strong className="ws-kpi-value">{summary.pathStatusLabel}</strong>
      </div>
    </div>
  )
}
