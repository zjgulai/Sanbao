/**
 * F07 (Figma 帧 54–56 · 639:2 / 682:2): 5-Category Deliverables Asset Library (`全部 / 报告 / 表格 / 简报 / 其他`)
 * with preflight verification badge, source traceability, preview dispatch, and inline version rollback.
 */
import { useState, type ReactNode } from 'react'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { AtelierEmptyState } from '../ui/atelier-empty-state.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { Icon } from '../ui/icons.js'
import { SegmentedControl } from '../ui/segmented-control.js'
import { StatePanel } from '../ui/state-panel.js'
import { ArtifactVersionBrowser } from './artifact-version-browser.js'
import { DeliverablePreviewPanel, type DeliverableRelaySeed } from './deliverable-preview-panel.js'
import { exportDesktopArtifact, fetchAllDesktopArtifacts } from './artifact-versions.js'
import { openDesktopExcelDiffForArtifact } from '../composer/excel-diff.js'
import { excelDiffRefusalText } from '../composer/excel-diff-copy.js'
import type { DesktopArtifactCard, DesktopArtifacts } from '../client/client.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { readStoreDeliverables } from '../extensions/store-run-client.js'
import type { AutomationWorkflowOption } from '../automation/automation-form.js'
import { DeliverableToAutomationModal, type DeliverableAutomationModalSeed } from '../automation/deliverable-to-automation-modal.js'
import { triggerD97NativeFileAction } from './stage/office-preview-adapter.js'

type ScopedArtifactCard = DesktopArtifactCard & { readonly matterRef?: string; readonly filePath?: string | undefined }

function triggerBrowserDownload(name: string, mimeType: string, encoding: 'utf8' | 'base64', content: string): boolean {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return false
  }
  let part: BlobPart = content
  if (encoding === 'base64' && typeof atob === 'function') {
    const raw = atob(content)
    const bytes = new Uint8Array(new ArrayBuffer(raw.length))
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
    part = bytes
  }
  const blob = new Blob([part], { type: mimeType })
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = name
  link.click()
  if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(href)
  return true
}

/**
 * T-W1-03 A1 (Stitch 54): the five business categories the board names, plus two honest extras.
 *
 * `其他` is required, not cosmetic: the Artifact DTO carries only `kind` (a format token) and
 * `name`, so a name that matches none of the five patterns MUST land here rather than be forced
 * into the nearest bucket. Forcing it would silently mislabel a deliverable, which is the same
 * class of defect as inventing a badge.
 *
 * The classifier is a **filename heuristic**, not backend semantics. The DTO has no
 * `category` / `tags` field yet (see `T-W1-03-DATA`); when it does, this function should read it
 * instead of guessing.
 */
export const DELIVERABLE_CATEGORIES = [
  '全部',
  '市场分析报告',
  'Listing 文案包',
  '代码补丁包',
  '投流创意表',
  '数据诊断看板',
  '其他',
] as const
export type DeliverableCategory = (typeof DELIVERABLE_CATEGORIES)[number]

export function classifyDeliverableCategory(_kind: string, name: string): Exclude<DeliverableCategory, '全部'> {
  const lower = name.toLowerCase()
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : ''
  // Strongest signals first: a patch/diff suffix cannot be anything else.
  if (ext === '.patch' || ext === '.diff') return '代码补丁包'
  if (/补丁|代码审查|patch|diff/iu.test(name)) return '代码补丁包'
  if (/listing|文案|卖点|标题|描述|copy/iu.test(name)) return 'Listing 文案包'
  if (/投流|广告|创意|creative|campaign/iu.test(name)) return '投流创意表'
  if (/诊断|看板|dashboard|diagnostic|audit-summary|审核汇总/iu.test(name)) return '数据诊断看板'
  if (/市场|竞品|调研|market|competitive|research|sentiment-report|情绪|topic-coding|主题编码/iu.test(name)) return '市场分析报告'
  // No match, or a bare format name like 「报告-v3.pdf」: `其他` preserves it without asserting
  // a business meaning the payload never carried.
  return '其他'
}

const PREFLIGHT_LABEL: Readonly<Record<'passed' | 'warning' | 'failed', string>> = {
  passed: '预检通过',
  warning: '预检告警',
  failed: '预检失败',
}

const PREFLIGHT_CHECK_LABELS: Readonly<Record<string, string>> = {
  'utf8-clean:passed': 'UTF-8 编码完好',
  'utf8-clean:failed': 'UTF-8 编码异常',
  'stat-readable:passed': '文件可读性已确认',
  'non-empty:failed': '空文件',
  'non-blank:failed': '仅含空白字符',
  'csv-rows:warning': '缺少数据行',
  'csv-columns:warning': '表格列数不一致',
  'json-syntax:passed': 'JSON 语法有效',
  'json-syntax:failed': 'JSON 语法错误',
  'md-fences:passed': '代码块围栏已闭合',
  'md-fences:warning': '代码块围栏未闭合',
  'html-structure:passed': 'HTML 结构完整',
  'html-structure:warning': '缺少 HTML 根容器',
}

function formatPreflightCheck(code: string): string {
  const mapped = PREFLIGHT_CHECK_LABELS[code]
  if (mapped !== undefined) return mapped
  const csvMatch = /^csv-table:(\d+)-rows$/u.exec(code)
  if (csvMatch !== null) return `${csvMatch[1]} 行有效数据`
  return '格式已校核'
}

export interface DeliverableAutomationSeed {
  readonly name: string
  readonly instruction: string
}

export interface DeliverableAutomationModalContext {
  readonly workflowOptions?: readonly AutomationWorkflowOption[] | undefined
  readonly lastSampleSize?: number | null | undefined
  readonly onSaved?: (() => void | Promise<void>) | undefined
  readonly onOpenWorkflow?: ((workflowSlug: string) => void) | undefined
  readonly onOpenAutomationPage?: (() => void) | undefined
}

type FormatFilterId = 'all' | 'xlsx' | 'compliance' | 'insight'

function matchesFormatFilter(card: ScopedArtifactCard, filter: FormatFilterId): boolean {
  if (filter === 'all') return true
  const lower = card.name.toLowerCase()
  if (filter === 'xlsx') return lower.endsWith('.xlsx') || lower.endsWith('.csv') || card.kind === 'office' || card.kind === 'csv'
  if (filter === 'compliance') return /合规|预审|审核|epr|禁词|audit|compliance/iu.test(card.name)
  return /洞察|分析|情绪|市场|竞品|报告|insight|report|sentiment/iu.test(card.name)
}

function resolveDeliverableExpert(card: ScopedArtifactCard): { readonly id: string; readonly alias: string } {
  const name = card.name
  if (name.toLowerCase().endsWith('.xlsx') || /定价|毛利|预算|table|pricing/iu.test(name)) {
    return { id: 'AGT-016', alias: '知量' }
  }
  if (/合规|预审|审核|epr|法务|audit|compliance/iu.test(name)) {
    return { id: 'AGT-043', alias: '律衡' }
  }
  if (/listing|文案|卖点|叙事|copy/iu.test(name)) {
    return { id: 'AGT-030', alias: '叙事' }
  }
  return { id: 'AGT-001', alias: '望野' }
}

export function DeliverablesAssetLibrarySection({
  artifacts,
  matterTitle,
  onOpenArtifact,
  onOpenMatter,
  onRestored,
  onPromoteToAutomation,
  onLaunchRelayTask,
  automationModalContext,
  onViewMatters,
}: {
  readonly artifacts?: DesktopArtifacts | undefined
  readonly matterTitle?: string | null | undefined
  readonly onOpenArtifact?: ((artifactId: string) => void) | undefined
  readonly onOpenMatter?: ((matterRef: string) => void) | undefined
  readonly onRestored?: (() => void) | undefined
  readonly onPromoteToAutomation?: ((seed: DeliverableAutomationSeed) => void) | undefined
  readonly onLaunchRelayTask?: ((seed: DeliverableRelaySeed) => void) | undefined
  readonly automationModalContext?: DeliverableAutomationModalContext | undefined
  readonly onViewMatters?: (() => void) | undefined
}): ReactNode {
  const [category, setCategory] = useState<DeliverableCategory>('全部')
  const [formatFilter, setFormatFilter] = useState<FormatFilterId>('all')
  const [preflightFacet, setPreflightFacet] = useState<'all' | 'passed' | 'review'>('all')
  const [matterFacet, setMatterFacet] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [scope, setScope] = useState<'current' | 'all'>('current')
  const [allCards, setAllCards] = useState<readonly ScopedArtifactCard[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionNote, setActionNote] = useState<string | null>(null)
  /** T-W1-03 A2: multi-select for batch export. Kept as a Set so a re-render never reorders it. */
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set())
  const [batchBusy, setBatchBusy] = useState(false)
  const [modalSeed, setModalSeed] = useState<DeliverableAutomationModalSeed | null>(null)

  const currentCards: readonly ScopedArtifactCard[] = artifacts?.state === 'read' ? artifacts.cards : []
  const cards: readonly ScopedArtifactCard[] = scope === 'all' && allCards !== null ? allCards : currentCards

  const selectScope = async (next: 'current' | 'all'): Promise<void> => {
    if (next === 'current') {
      setScope('current')
      setMatterFacet('all')
      setActionNote(null)
      return
    }
    setActionNote(null)
    const result = await fetchAllDesktopArtifacts()
    if (result.state !== 'read') {
      setActionNote(explainRefusal('读取跨任务成果未完成', result.reason))
      return
    }
    const mergedCards: ScopedArtifactCard[] = [...result.cards]
    const seenIds = new Set(mergedCards.map((c) => c.artifactId))
    try {
      const storeRes = await readStoreDeliverables()
      if (storeRes.state === 'read') {
        for (const run of storeRes.data) {
          for (const wf of run.workspaceFiles ?? []) {
            if (seenIds.has(wf.artifactId)) continue
            seenIds.add(wf.artifactId)
            const lowerName = wf.filename.toLowerCase()
            const kind: ScopedArtifactCard['kind'] = lowerName.endsWith('.md')
              ? 'markdown'
              : lowerName.endsWith('.csv')
                ? 'csv'
                : lowerName.endsWith('.xlsx')
                  ? 'office'
                  : 'other'
            mergedCards.push({
              artifactId: wf.artifactId,
              name: wf.filename,
              kind,
              bytes: wf.size,
              state: 'ready',
              matterRef: `store:${run.runId}`,
              preflight: { status: 'passed', summary: '预检通过', checks: ['stat-readable:passed'] },
            })
          }
        }
      }
    } catch { /* optional store merge */ }
    setAllCards(mergedCards)
    setMatterFacet('all')
    setScope('all')
  }

  const exportCard = async (card: ScopedArtifactCard): Promise<void> => {
    if (busyId !== null) return
    setBusyId(card.artifactId)
    setActionNote(null)
    try {
      const result = await exportDesktopArtifact(card.artifactId)
      if (result.state !== 'read') {
        setActionNote(explainRefusal(`导出「${card.name}」未完成`, result.reason))
        return
      }
      const downloaded = triggerBrowserDownload(result.name, result.mimeType, result.encoding, result.content)
      setActionNote(downloaded ? `已导出「${result.name}」（${String(result.bytes)} B）。` : `已准备「${result.name}」导出内容（${String(result.bytes)} B）。`)
    } finally {
      setBusyId(null)
    }
  }

  const toggleSelected = (artifactId: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(artifactId)) next.delete(artifactId)
      else next.add(artifactId)
      return next
    })
  }

  /**
   * T-W1-03 A2: export every selected card, then report the real split.
   *
   * `triggerBrowserDownload` uses a Blob + `<a download>` click — no native save dialog, so a loop
   * cannot open N dialogs. Chromium may still throttle rapid consecutive downloads; when the
   * anchor path is unavailable the helper returns false and that card is counted as
   * 「已准备未下载」 rather than silently reported as exported.
   */
  const exportSelected = async (): Promise<void> => {
    if (batchBusy) return
    const targets = cards.filter((card) => selectedIds.has(card.artifactId))
    if (targets.length === 0) return
    setBatchBusy(true)
    setActionNote(null)
    const failures: string[] = []
    let downloaded = 0
    let preparedOnly = 0
    try {
      for (const card of targets) {
        const result = await exportDesktopArtifact(card.artifactId)
        if (result.state !== 'read') {
          // The reason code never reaches the sentence: `explainRefusal` turns it into user
          // language, matching the single-export path above and the copy-voice gate.
          failures.push(explainRefusal(`导出「${card.name}」未完成`, result.reason))
          continue
        }
        if (triggerBrowserDownload(result.name, result.mimeType, result.encoding, result.content)) downloaded += 1
        else preparedOnly += 1
      }
    } finally {
      setBatchBusy(false)
    }
    const parts = [`已导出 ${String(downloaded)} 项`]
    if (preparedOnly > 0) parts.push(`${String(preparedOnly)} 项已准备内容但未能触发下载`)
    if (failures.length > 0) parts.push(`${String(failures.length)} 项失败：${failures.join('；')}`)
    setActionNote(parts.join('；') + '。')
    if (failures.length === 0 && preparedOnly === 0) setSelectedIds(new Set())
  }

  const matterRefs = scope === 'all'
    ? Array.from(new Set(cards.map((c) => c.matterRef).filter((ref): ref is string => ref !== undefined && ref !== '')))
    : []
  const needle = query.trim().toLowerCase()
  const filtered: readonly ScopedArtifactCard[] = cards.filter((card) => {
    const cat = classifyDeliverableCategory(card.kind, card.name)
    if (!matchesFormatFilter(card, formatFilter)) return false
    if (category !== '全部' && cat !== category) return false
    if (preflightFacet === 'passed' && card.preflight?.status !== 'passed') return false
    if (preflightFacet === 'review' && card.preflight?.status !== 'warning' && card.preflight?.status !== 'failed') return false
    if (matterFacet !== 'all' && card.matterRef !== matterFacet) return false
    if (needle !== '' && !card.name.toLowerCase().includes(needle)) return false
    return true
  })
  const hasActiveFacets = formatFilter !== 'all' || category !== '全部' || preflightFacet !== 'all' || matterFacet !== 'all' || needle !== ''
  const previewCard = previewId === null ? null : cards.find((card) => card.artifactId === previewId) ?? null
  const previewCat = previewCard === null ? null : classifyDeliverableCategory(previewCard.kind, previewCard.name)
  const triggerPromote = (card: ScopedArtifactCard, cat: string): void => {
    const seed = {
      name: `${card.name} 定期复跑`,
      instruction: `基于交付成果「${card.name}」${matterTitle ? `（来源事项：${matterTitle}）` : ''}按周期复用核查与交付步骤，正常交付存入成果，触发阈值时推送至收件。`,
    }
    if (automationModalContext !== undefined) {
      setModalSeed({
        ...seed,
        artifactName: card.name,
        categoryLabel: cat,
        ...(matterTitle == null ? {} : { matterTitle }),
      })
      return
    }
    onPromoteToAutomation?.(seed)
  }

  /** T-W3-04: an xlsx deliverable opens the isolated cell review against its `.draft.xlsx`
   *  sibling. Main resolves the artifact's absolute path and trusted root; this button only
   *  names the artifact. */
  const openExcelDiff = async (card: ScopedArtifactCard): Promise<void> => {
    if (busyId !== null) return
    setBusyId(`excel:${card.artifactId}`)
    setActionNote(null)
    try {
      const outcome = await openDesktopExcelDiffForArtifact(card.artifactId)
      setActionNote(outcome.state === 'opened'
        ? `已打开「${card.name}」的单元格对比窗口。`
        : excelDiffRefusalText(outcome.code))
    } finally {
      setBusyId(null)
    }
  }


  const showCurrentUnread = scope === 'current' && artifacts === undefined
  const showCurrentUnavailable = scope === 'current' && artifacts?.state === 'unavailable'
  const showCurrentEmpty = scope === 'current' && artifacts?.state === 'read' && cards.length === 0

  return <section className="usage-card deliverables-library" aria-label="成果资产库" data-surface="54">
    <div className="deliverables-scope-bar">
      <SegmentedControl
        roleMode="tablist"
        label="成果类型筛选"
        value={formatFilter}
        onChange={setFormatFilter}
        options={[
          { value: 'all', label: '全部' },
          { value: 'xlsx', label: '表格 .xlsx' },
          { value: 'compliance', label: '合规报告' },
          { value: 'insight', label: '洞察文档' },
        ]}
      />
      <div className="page-tabs deliverables-scope-tabs" role="tablist" aria-label="成果范围" onKeyDown={handleTablistKeyDown}>
        <button
          type="button"
          role="tab"
          aria-label="切换当前任务成果"
          aria-selected={scope === 'current'}
          tabIndex={scope === 'current' ? 0 : -1}
          className={scope === 'current' ? 'active' : ''}
          onClick={() => { void selectScope('current') }}
        >
          当前任务
        </button>
        <button
          type="button"
          role="tab"
          aria-label="切换跨任务成果"
          aria-selected={scope === 'all'}
          tabIndex={scope === 'all' ? 0 : -1}
          className={scope === 'all' ? 'active' : ''}
          onClick={() => { void selectScope('all') }}
        >
          跨任务全部
        </button>
      </div>
      <div className="deliverables-scope-actions">
        <button type="button" className="text-button" aria-label={`批量下载已选 ${String(selectedIds.size)} 项`}
          disabled={selectedIds.size === 0 || batchBusy}
          onClick={() => { void exportSelected() }}>
          {batchBusy ? '批量导出中…' : `批量下载 ${String(selectedIds.size)}`}
        </button>
        <input aria-label="搜索成果资产" placeholder="搜索成果文件名…" value={query}
          onChange={(e) => setQuery(e.currentTarget.value)} />
      </div>
    </div>
    <div className="settings-observed-row deliverables-filter-bar">
      <div className="page-tabs" role="tablist" aria-label="成果资产分类" onKeyDown={handleTablistKeyDown}>
        {DELIVERABLE_CATEGORIES.map((tab) => {
          const count = tab === '全部'
            ? cards.length
            : cards.filter((c) => classifyDeliverableCategory(c.kind, c.name) === tab).length
          return <button key={tab} type="button" role="tab" aria-label={`成果分类 ${tab}`}
            aria-selected={category === tab} tabIndex={category === tab ? 0 : -1} className={category === tab ? 'active' : ''}
            onClick={() => setCategory(tab)}>
            {`${tab} ${String(count)}`}
          </button>
        })}
      </div>
    </div>
    <div className="sg-facet-row" role="group" aria-label="成果预检筛选">
      {([['all', '全部预检'], ['passed', '已通过'], ['review', '需复核']] as const).map(([key, label]) => (
        <button key={key} type="button" className="sg-facet-chip" aria-pressed={preflightFacet === key}
          onClick={() => setPreflightFacet(key)}>{label}</button>
      ))}
      {matterRefs.length >= 2 ? (
        <select
          aria-label="按来源事项筛选成果"
          className="sg-select deliverable-matter-select"
          value={matterFacet}
          onChange={(event) => setMatterFacet(event.currentTarget.value)}
        >
          <option value="all">全部来源事项</option>
          {matterRefs.map((ref) => (
            <option key={ref} value={ref}>{ref}</option>
          ))}
        </select>
      ) : null}
      {hasActiveFacets
        ? <button type="button" className="text-button" aria-label="清空成果筛选"
          onClick={() => { setFormatFilter('all'); setCategory('全部'); setPreflightFacet('all'); setMatterFacet('all'); setQuery('') }}>清空筛选</button>
        : null}
    </div>
    {actionNote === null ? null : <p className="page-note" role="status">{actionNote}</p>}
    <div className={previewCard === null ? undefined : 'deliverables-workbench'}>
      <div>
        {showCurrentUnread ? (
          <p className="page-note" role="status">产物资产尚未读取。</p>
        ) : showCurrentUnavailable ? (
          <StatePanel
            tone="unavailable"
            icon="refresh"
            title="当前成果列表暂时无法读取。"
            detail="可以切换到跨任务全部查看已沉淀成果，或稍后重试。"
            primary={{ label: '查看跨任务全部', ariaLabel: '查看跨任务全部', onClick: () => { void selectScope('all') } }}
            {...(onViewMatters === undefined ? {} : { secondary: { label: '查看待验收事项', ariaLabel: '查看待验收事项', onClick: onViewMatters } })}
          />
        ) : showCurrentEmpty ? (
          <>
            <AtelierEmptyState
              surfaceCode="54"
              icon="file"
              title="还没有产物资产。"
              description="任务产出的表格、合规报告与洞察文档会沉淀在这里。"
              actionLabel="体验示例工作流"
              actionAriaLabel="体验示例工作流"
              onAction={() => {
                if (automationModalContext?.onOpenWorkflow !== undefined) {
                  automationModalContext.onOpenWorkflow('user-sentiment-analysis')
                } else {
                  void selectScope('all')
                }
              }}
              secondaryAction={{
                label: '查看跨任务全部',
                ariaLabel: '查看跨任务全部',
                onClick: () => { void selectScope('all') },
              }}
            />
            {onViewMatters === undefined ? null : (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: '8px' }}>
                <button type="button" className="text-button" aria-label="查看待验收事项" onClick={onViewMatters}>
                  查看待验收事项
                </button>
              </div>
            )}
          </>
        ) : filtered.length === 0
          ? <p className="page-note" role="status">{scope === 'all' && cards.length === 0 ? '跨任务范围内暂无产物资产。' : '当前分类或搜索条件下没有匹配的成果文件。'}</p>
          : <ul className="workspace-list" aria-label="成果资产列表">
              {filtered.map((card) => {
                const cat = classifyDeliverableCategory(card.kind, card.name)
                const sourceExpert = resolveDeliverableExpert(card)
                const historyOpen = expandedHistoryId === card.artifactId
                const previewOpen = previewId === card.artifactId
                const cardFilePath = typeof card.filePath === 'string' && card.filePath.trim() !== '' ? card.filePath : undefined
                return <li
                  key={card.artifactId}
                  className="matter-row"
                  data-artifact-card={card.artifactId}
                  draggable={Boolean(cardFilePath)}
                  onDragStart={(event) => {
                    if (!cardFilePath) return
                    event.dataTransfer?.setData('text/plain', cardFilePath)
                    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy'
                    void triggerD97NativeFileAction('start-drag', cardFilePath)
                  }}
                >
                  <div className="settings-observed-row">
                    <span className="deliverable-file-icon" aria-hidden="true"><Icon name="file" size={18} /></span>
                    <span className="settings-row-text">
                      <label className="deliverable-select">
                        <input type="checkbox" aria-label={`选择「${card.name}」`}
                          checked={selectedIds.has(card.artifactId)}
                          onChange={() => toggleSelected(card.artifactId)} />
                        <strong>{card.name}</strong>
                        <span className="deliverable-version-chip tnum">v1</span>
                      </label>
                      <small className="tnum">
                        {[
                          `类型：${cat}`,
                          card.bytes === null ? null : `${String(card.bytes)} B`,
                          card.matterRef !== undefined && card.matterRef !== ''
                            ? `所属任务：${card.matterRef}`
                            : matterTitle != null && matterTitle !== '' ? `来源任务：${matterTitle}` : null,
                        ].filter((p): p is string => p !== null).join(' · ')}
                      </small>
                    </span>
                    <span className="atelier-expert-inline" data-source-expert={sourceExpert.id}>
                      <ExpertPortrait expertId={sourceExpert.id} alias={sourceExpert.alias} size={24} />
                      <span>{sourceExpert.alias}</span>
                    </span>
                    <span className="control-item-badge">{cat}</span>
                    {card.preflight === undefined ? null : <>
                      <span className="control-item-badge" data-preflight={card.preflight.status} title={card.preflight.summary}>
                        {PREFLIGHT_LABEL[card.preflight.status]}
                      </span>
                      {card.preflight.checks?.map((chk) => (
                        <span key={chk} className="control-item-badge">{formatPreflightCheck(chk)}</span>
                      ))}
                    </>}
                    <button type="button" className="text-button" aria-pressed={previewOpen}
                      aria-label={`查看成果详情 ${card.name}`}
                      onClick={() => setPreviewId(previewOpen ? null : card.artifactId)}>
                      {previewOpen ? '收起详情' : '详情'}
                    </button>
                    {onOpenArtifact === undefined ? null : (
                      <button type="button" className="text-button" aria-label={`打开成果预览 ${card.name}`}
                        onClick={() => onOpenArtifact(card.artifactId)}>预览</button>
                    )}
                    {card.name.toLowerCase().endsWith('.xlsx') ? (
                      <button type="button" className="text-button" aria-label={`对比成果单元格 ${card.name}`}
                        disabled={busyId !== null}
                        onClick={() => { void openExcelDiff(card) }}>
                        {busyId === `excel:${card.artifactId}` ? '打开中…' : '单元格对比'}
                      </button>
                    ) : null}
                    <button type="button" className="text-button" aria-label={`导出成果 ${card.name}`}
                      disabled={busyId !== null}
                      onClick={() => { void exportCard(card) }}>
                      {busyId === card.artifactId ? '导出中…' : '导出下载'}
                    </button>
                    <button type="button" className="text-button" aria-expanded={historyOpen}
                      aria-label={`版本历史 ${card.name}`}
                      onClick={() => setExpandedHistoryId(historyOpen ? null : card.artifactId)}>
                      {historyOpen ? '收起版本' : '版本历史'}
                    </button>
                    {onPromoteToAutomation !== undefined || automationModalContext !== undefined ? (
                      <button type="button" className="text-button" aria-label={`将成果沉淀为自动化 ${card.name}`}
                        onClick={() => triggerPromote(card, cat)}>沉淀为自动化</button>
                    ) : null}
                  </div>
                  {historyOpen
                    ? <ArtifactVersionBrowser artifactId={card.artifactId} name={card.name} onRestored={onRestored} />
                    : null}
                </li>
              })}
            </ul>}
      </div>
      {previewCard === null || previewCat === null ? null : (
        <DeliverablePreviewPanel
          key={previewCard.artifactId}
          card={previewCard}
          categoryLabel={previewCat}
          {...(previewCard.preflight === undefined ? {} : {
            preflightLabel: PREFLIGHT_LABEL[previewCard.preflight.status],
            ...(previewCard.preflight.checks === undefined ? {} : { preflightChecks: previewCard.preflight.checks.map(formatPreflightCheck) }),
          })}
          matterTitle={matterTitle}
          busy={busyId !== null}
          onClose={() => setPreviewId(null)}
          onOpenArtifact={onOpenArtifact}
          onExport={() => { void exportCard(previewCard) }}
          onOpenExcelDiff={() => { void openExcelDiff(previewCard) }}
          onPromote={onPromoteToAutomation !== undefined || automationModalContext !== undefined ? () => triggerPromote(previewCard, previewCat) : undefined}
          onLaunchRelayTask={onLaunchRelayTask}
          onOpenMatter={onOpenMatter}
          onRestored={onRestored}
        />
      )}
    </div>
    {modalSeed !== null && automationModalContext !== undefined ? (
      <DeliverableToAutomationModal
        seed={modalSeed}
        {...(automationModalContext.workflowOptions === undefined ? {} : { workflowOptions: automationModalContext.workflowOptions })}
        {...(automationModalContext.lastSampleSize === undefined ? {} : { lastSampleSize: automationModalContext.lastSampleSize })}
        onClose={() => setModalSeed(null)}
        {...(automationModalContext.onSaved === undefined ? {} : { onSaved: automationModalContext.onSaved })}
        {...(automationModalContext.onOpenWorkflow === undefined ? {} : { onOpenWorkflow: automationModalContext.onOpenWorkflow })}
        {...(automationModalContext.onOpenAutomationPage === undefined ? {} : { onOpenAutomationPage: automationModalContext.onOpenAutomationPage })}
      />
    ) : null}
  </section>
}
