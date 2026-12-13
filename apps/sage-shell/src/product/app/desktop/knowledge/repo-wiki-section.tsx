import { useState, type ReactNode } from 'react'
import { MarkdownText } from '../../markdown.js'
import { generateDesktopRepoWiki, type DesktopRepoWikiProject } from '../client/client-knowledge-parser.js'
import { describeReasonFamily, explainRefusal } from '../ui/reason-copy.js'
import { handleTablistKeyDown } from '../ui/tablist.js'

const WIKI_STATUS_LABEL: Record<string, string> = {
  ungenerated: '未生成',
  generated: '已生成',
  failed: '生成失败',
}

/** A07 / E2E-12: on-demand bounded Repo Wiki list + inline documentation drawer. */
export function RepoWikiSection({ projects, onGenerated }: {
  readonly projects: readonly DesktopRepoWikiProject[]
  readonly onGenerated?: (() => void) | undefined
}): ReactNode {
  const [busyWorkspaceId, setBusyWorkspaceId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [openWorkspaceId, setOpenWorkspaceId] = useState<string | null>(null)
  const [activePageKind, setActivePageKind] = useState<string>('overview')
  const [overrideByWorkspace, setOverrideByWorkspace] = useState<Record<string, DesktopRepoWikiProject>>({})

  if (projects.length === 0) return null

  const resolvedProjects = projects.map((p) => overrideByWorkspace[p.workspaceId] ?? p)
  const openProject = openWorkspaceId === null
    ? null
    : resolvedProjects.find((p) => p.workspaceId === openWorkspaceId) ?? null

  const triggerGenerate = async (project: DesktopRepoWikiProject): Promise<void> => {
    if (busyWorkspaceId !== null) return
    setBusyWorkspaceId(project.workspaceId)
    setNotice('')
    const outcome = await generateDesktopRepoWiki(project.workspaceId)
    setBusyWorkspaceId(null)
    if (outcome.ok) {
      setOverrideByWorkspace((prev) => ({ ...prev, [project.workspaceId]: outcome.project }))
      if (outcome.state === 'generated') {
        setNotice(`已为「${project.title}」生成 Repo Wiki（${String(outcome.project.pageCount)} 页 · ${String(outcome.project.cardCount)} 张卡）。`)
        setOpenWorkspaceId(project.workspaceId)
        setActivePageKind('overview')
      } else {
        setNotice(explainRefusal('生成失败', outcome.code ?? 'repo-wiki-root-invalid'))
      }
      onGenerated?.()
      return
    }
    setNotice(explainRefusal('仓库 Wiki 生成未完成', outcome.code))
  }

  return <section className="usage-card knowledge-wiki" aria-label="仓库 Wiki">
    <header className="automation-runs-head">
      <h2 className="knowledge-wiki-title">仓库 Wiki</h2>
      <span className="sage-tone-badge" data-tone="neutral">结构感知分块 · 按需只读扫描</span>
    </header>
    <p className="page-note">按工作区按需只读扫描生成；严禁读路径自动扫盘，跳过依赖目录与符号链接。</p>
    {notice !== '' ? <p className="page-note" role="status">{notice}</p> : null}
    <ul className="knowledge-wiki-list">
      {resolvedProjects.map((project) => {
        const busy = busyWorkspaceId === project.workspaceId
        const hasPages = project.pages !== undefined && project.pages.length > 0
        return <li key={project.workspaceId} className="knowledge-wiki-row" data-wiki-workspace-id={project.workspaceId}
          {...(project.failureCode === undefined ? {} : { 'data-reason': project.failureCode })}>
          <div className="partition-row-main">
            <strong className="knowledge-wiki-name">{project.title}</strong>
            <span className="sage-tone-badge" data-tone={project.status === 'generated' ? 'success' : project.status === 'failed' ? 'danger' : 'neutral'}>
              {WIKI_STATUS_LABEL[project.status] ?? project.status}
            </span>
            <small className="page-note">
              {project.status === 'failed' && project.failureCode !== undefined
                ? `${describeReasonFamily(project.failureCode)} · `
                : ''}
              {project.pageCount} 页 · {project.cardCount} 张卡
              {project.scannedFiles !== undefined ? ` · 已扫描 ${String(project.scannedFiles)} 个文件` : ''}
              {project.truncated === true ? '（达单仓扫描上限）' : ''}
            </small>
          </div>
          <div className="page-tools">
            <button type="button" className="text-button"
              aria-label={`${project.status === 'ungenerated' ? '生成 Wiki' : '重新生成 Wiki'} ${project.title}`}
              disabled={busyWorkspaceId !== null}
              onClick={() => void triggerGenerate(project)}>
              {busy ? '正在生成…' : project.status === 'ungenerated' ? '生成 Wiki' : '重新生成'}
            </button>
            {hasPages
              ? <button type="button" className="text-button"
                aria-label={`查看 Wiki 文档 ${project.title}`}
                onClick={() => {
                  if (openWorkspaceId === project.workspaceId) setOpenWorkspaceId(null)
                  else { setOpenWorkspaceId(project.workspaceId); setActivePageKind(project.pages![0]!.kind) }
                }}>
                {openWorkspaceId === project.workspaceId ? '收起文档' : '查看文档'}
              </button>
              : null}
          </div>
        </li>
      })}
    </ul>
    {openProject !== null && openProject.pages !== undefined && openProject.pages.length > 0
      ? <div className="usage-card knowledge-wiki-drawer" role="region" aria-label={`Repo Wiki 阅读 ${openProject.title}`}>
        <header className="automation-runs-head">
          <h3>{`${openProject.title} · Repo Wiki`}</h3>
          <button type="button" className="text-button" aria-label={`关闭 Wiki 文档 ${openProject.title}`}
            onClick={() => setOpenWorkspaceId(null)}>关闭</button>
        </header>
        <div className="page-tabs" role="tablist" aria-label="Wiki 页面" onKeyDown={handleTablistKeyDown}>
          {openProject.pages.map((page) => <button key={page.kind} type="button" role="tab"
            id={`repo-wiki-tab-${page.kind}`}
            aria-controls="repo-wiki-page-panel"
            aria-selected={activePageKind === page.kind}
            tabIndex={activePageKind === page.kind ? 0 : -1}
            className={activePageKind === page.kind ? 'active' : ''}
            onClick={() => setActivePageKind(page.kind)}>{page.title}</button>)}
        </div>
        {(() => {
          const currentPage = openProject.pages.find((p) => p.kind === activePageKind) ?? openProject.pages[0]!
          return <article className="knowledge-wiki-page" role="tabpanel"
            id="repo-wiki-page-panel" aria-labelledby={`repo-wiki-tab-${currentPage.kind}`}>
            <p className="page-note">{currentPage.summary}</p>
            <div className="knowledge-wiki-markdown"><MarkdownText text={currentPage.body} /></div>
          </article>
        })()}
        {openProject.cards !== undefined && openProject.cards.length > 0
          ? <section aria-label="模块摘要卡">
            <h4>模块结构卡</h4>
            <ul className="workspace-list">
              {openProject.cards.map((card) => <li key={card.modulePath} className="matter-row">
                <strong>{card.modulePath}</strong>
                <small>{`${String(card.fileCount)} 个文件 · ${card.summary}`}</small>
                {card.sampleFiles.length > 0 ? <small>{`示例：${card.sampleFiles.join('、')}`}</small> : null}
              </li>)}
            </ul>
          </section>
          : null}
      </div>
      : null}
  </section>
}
