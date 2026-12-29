/**
 * ADR-0709 (SANBAO-46): extracted knowledge list body (was inline in `observed-pages.tsx`).
 *
 * In desktop single-player mode the org and company layers start collapsed; the personal layer
 * stays visible and the collapsed layers can be expanded from their layer headers. Callers in an
 * enterprise/multi-user context can pass `singlePlayer={false}` to keep every layer expanded.
 */
import type { ReactNode } from 'react'

import type { DesktopReadoutKnowledge } from '../client/client.js'
import type { KnowledgeOwnershipScope } from '../../../../domain/evo-contracts.js'
import type { DesktopCopyCatalog } from '../ui/copy-catalog-en.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { StatePanel } from '../ui/state-panel.js'
import { ExtensionCard } from '../extensions/extension-items.js'
import { KB_SCOPE_LABEL, type D97KbImportProgressView, type KnowledgeBaseSessionPick } from './knowledge-base-detail.js'
import { renderD97KbProgressLine } from './knowledge-document-detail.js'
import { KnowledgeBaseActions } from './knowledge-base-actions.js'
import { KnowledgeOwnershipGroups, accessTierText, ownershipOf, readableOnly } from './knowledge-ownership-view.js'
import { RepoWikiSection } from './repo-wiki-section.js'
import { knowledgeBaseCardFacts } from './observed-pages-sections.js'

export type KnowledgeCategoryFilter = 'all' | 'personal' | 'workspace' | 'mcp' | 'sage_pack'

export interface KnowledgeWorkspaceOption {
  readonly workspaceId: string
  readonly title: string
}

const SINGLE_PLAYER_COLLAPSED_LAYERS: readonly KnowledgeOwnershipScope[] = ['org', 'company']

export interface KnowledgeBasesViewProps {
  readonly readoutKnowledge: DesktopReadoutKnowledge | undefined
  readonly query: string
  readonly filter: string
  readonly categoryFilter?: KnowledgeCategoryFilter
  readonly citationFacet: 'all' | 'enabled' | 'disabled'
  readonly workspaces: readonly KnowledgeWorkspaceOption[]
  readonly singlePlayer?: boolean
  readonly onOpenBase: (baseId: string) => void
  readonly onUseKnowledgeBase?: ((base: KnowledgeBaseSessionPick) => void) | undefined
  readonly onAppendDiskCard?: (baseId: string, baseName: string) => void
  readonly onCreate?: () => void
  readonly onToggleBaseCitation?: (baseId: string, nextEnabled: boolean) => void
  readonly onKnowledgeChanged?: () => void
  readonly onTopNote?: (text: string) => void
  readonly copy?: DesktopCopyCatalog
  readonly importingProgress?: D97KbImportProgressView | null
}

export function KnowledgeBasesView({
  readoutKnowledge: slot,
  query,
  filter,
  categoryFilter = 'all',
  citationFacet,
  workspaces,
  singlePlayer = true,
  onOpenBase,
  onUseKnowledgeBase,
  onAppendDiskCard,
  onCreate,
  onToggleBaseCitation,
  onKnowledgeChanged,
  onTopNote,
  copy: copyOverride,
  importingProgress = null,
}: KnowledgeBasesViewProps): ReactNode {
  const options = {
    onOpenBase,
    ...(onUseKnowledgeBase === undefined ? {} : { onUseKnowledgeBase }),
    ...(onAppendDiskCard === undefined ? {} : { onAppendDiskCard }),
    ...(onCreate === undefined ? {} : { onCreate }),
    ...(onToggleBaseCitation === undefined ? {} : { onToggleBaseCitation }),
    ...(onKnowledgeChanged === undefined ? {} : { onKnowledgeChanged }),
    ...(onTopNote === undefined ? {} : { onTopNote }),
  }
  const copy = copyOverride ?? DESKTOP_COPY
  if (slot === undefined) {
    return <div className="empty-card"><p className="page-note" role="status">知识库列表尚未读取。</p></div>
  }
  if (slot.state === 'unavailable') {
    return <div className="empty-card"><p className="page-note" role="status" data-reason={slot.reason}>知识库暂时读不出来，这不代表没有知识库。</p></div>
  }
  const selectedWorkspaceId = filter === '全部工作区'
    ? null
    : workspaces.find((workspace) => workspace.title === filter)?.workspaceId ?? filter
  const workspaceFiltered = selectedWorkspaceId === null
    ? slot.bases
    : slot.bases.filter((base) => base.scope === 'user' || base.workspaceRefs.includes(selectedWorkspaceId))
  const categoryFiltered = categoryFilter === 'all'
    ? workspaceFiltered
    : workspaceFiltered.filter((base) => {
      if (categoryFilter === 'personal') return ownershipOf(base) === 'personal'
      if (categoryFilter === 'workspace') return base.scope === 'workspace'
      if (categoryFilter === 'mcp') return base.kind === 'mcp'
      return ownershipOf(base) === 'sage_pack'
    })
  const citationFiltered = citationFacet === 'all'
    ? categoryFiltered
    : categoryFiltered.filter((base) => citationFacet === 'disabled' ? base.citationEnabled === false : base.citationEnabled !== false)
  const needle = query.trim().toLowerCase()
  const visibleBases = needle === ''
    ? citationFiltered
    : citationFiltered.filter((base) => base.name.toLowerCase().includes(needle) || base.path.toLowerCase().includes(needle))
  const wikiSection = <RepoWikiSection projects={slot.repoWiki.projects}
    {...(options.onKnowledgeChanged === undefined ? {} : { onGenerated: options.onKnowledgeChanged })} />
  if (visibleBases.length === 0) {
    const empty = slot.bases.length === 0
      ? <StatePanel tone="empty" icon="book" title="还没有知识库"
        detail="把产品资料、流程和经验整理成知识库，任务对话可以按需引用其中内容。"
        {...(options.onCreate === undefined ? {} : { primary: { label: '创建知识库', ariaLabel: '创建知识库', onClick: options.onCreate } })} />
      : <div className="empty-card"><p className="page-note" role="status">{needle !== '' && workspaceFiltered.length > 0 ? '没有匹配的知识库——换个关键词试试。' : '当前筛选下没有知识库——换个工作区或清除筛选试试。'}</p></div>
    return <>{empty}{wikiSection}</>
  }
  return <>
    <KnowledgeOwnershipGroups
      bases={visibleBases}
      collapsedByDefault={singlePlayer ? SINGLE_PLAYER_COLLAPSED_LAYERS : []}
      renderBase={(base) => {
        const isMcp = base.kind === 'mcp'
        const disconnected = isMcp && base.mcpBinding?.connectorRemoved === true
        return <li key={base.baseId} data-knowledge-base-id={base.baseId} data-kb-kind={isMcp ? 'mcp' : 'local'} data-citation={base.citationEnabled === false ? 'disabled' : 'enabled'}>
          <ExtensionCard id={base.baseId} title={base.name}
            badges={[
              { label: isMcp ? copy.knowledge.kindMcp : copy.knowledge.kindLocal, badge: 'info' },
              { label: KB_SCOPE_LABEL[base.scope] ?? base.scope, badge: 'origin' },
            ]}
            note={isMcp && base.mcpBinding !== undefined ? `连接器：${base.mcpBinding.mcpServerName}` : base.path}
            metaExtra={(
              <div className="kb-row-status" aria-label="同步与引用状态">
                {importingProgress !== null && (importingProgress.baseId === undefined || importingProgress.baseId === base.baseId)
                  ? renderD97KbProgressLine(importingProgress)
                  : <StatusDot
                    tone={disconnected ? 'danger' : isMcp ? 'neutral' : 'success'}
                    label={disconnected ? copy.knowledge.mcpDisconnected : isMcp ? '按需查询 · 文档数未知' : base.documentCount > 0 ? `已索引 · ${String(base.documentCount)} 章节` : '已落盘 · 可引用'}
                  />}
                <StatusDot
                  tone={base.citationEnabled === false ? 'warning' : 'success'}
                  label={base.citationEnabled === false ? '引用关闭态' : '引用已开启'}
                />
                <span className="kb-row-tier">{accessTierText(base)}</span>
              </div>
            )}
            facts={knowledgeBaseCardFacts(base)}
            onOpen={() => options.onOpenBase(base.baseId)}>
            {options.onToggleBaseCitation !== undefined
              ? <button type="button" className="text-button" aria-label={`${base.citationEnabled === false ? '开启引用' : '暂停引用'} ${base.name}`}
                onClick={() => options.onToggleBaseCitation!(base.baseId, base.citationEnabled === false)}>
                  {base.citationEnabled === false ? '开启引用' : '暂停引用'}
                </button>
              : null}
            {!isMcp && !readableOnly(base) && options.onAppendDiskCard !== undefined
              ? <button type="button" className="text-button" aria-label={`沉淀知识卡片 ${base.name}`}
                onClick={() => options.onAppendDiskCard!(base.baseId, base.name)}>沉淀卡片</button>
              : null}
            {options.onUseKnowledgeBase !== undefined
              ? <button type="button" className="text-button" aria-label={`带入知识库 ${base.name}`}
                onClick={() => options.onUseKnowledgeBase!({
                  baseId: base.baseId, kind: isMcp ? 'mcp' : 'local', name: base.name, path: base.path,
                  notes: isMcp && base.mcpBinding !== undefined ? [`外部连接器：${base.mcpBinding.mcpServerName}`] : [`已落盘条目数：${String(base.documentCount)}`],
                })}>带入会话</button>
              : null}
            <KnowledgeBaseActions baseId={base.baseId} baseName={base.name}
              {...(options.onKnowledgeChanged === undefined ? {} : { onRenamed: options.onKnowledgeChanged, onDeleted: options.onKnowledgeChanged, onRefresh: options.onKnowledgeChanged })}
              {...(options.onTopNote === undefined ? {} : { onStatus: options.onTopNote })} />
          </ExtensionCard>
        </li>
      }}
    />
    {wikiSection}
  </>
}
