import { useEffect, useRef, useState, type ReactNode } from 'react'
import { COMMAND_CANDIDATES, rankCommands, type CommandCandidate } from '../composer/command-score.js'
import { searchDesktop, SEARCH_MATCHED_FIELD_LABELS, type DesktopSearchOutcome, type DesktopSearchSessions } from './search.js'
import { Modal } from '../ui/dialog.js'
import { PageHeader } from '../ui/page-header.js'
import { handleTablistKeyDown } from '../ui/tablist.js'

/** BR-05: global search is an overlay over the current page, not a page replacement. */
export function SearchOverlay({ onClose, ...search }: { readonly onClose: () => void } & Parameters<typeof SearchPage>[0]): ReactNode {
  return <Modal role="dialog" label="搜索" className="search-dialog" initialFocus="textarea[aria-label='搜索查询']" restoreFocus={false} onClose={onClose}>
    <SearchPage {...search} onClose={onClose} />
  </Modal>
}
import { activateFederatedHit, SEARCH_FILTERS, SearchFederatedAllView, computeFederatedHits, computeWorkspaceHits, FederatedSectionView, mergeFederatedBackendHits, renderHighlightedText, type FederatedSearchInputs, type SearchFilter } from './search-federated.js'
import { readCommandRecents, recordCommandPick } from '../composer/command-recents.js'

/** T03-D: an opaque base session id shown as a short, bounds-safe摘录 — never a substitute for the
 *  real snippet beside it. */
function shortSessionId(value: string): string {
  return value.length > 16 ? `${value.slice(0, 16)}…` : value
}

// T03-D: the sessions section keeps the base's own three states distinct. An unmounted query
// engine (`unavailable`) or a failed call (`failed`) is never rendered as "no hits"; only an
// `available` engine that returned zero items may say so.
function SearchSessions({ sessions, activeIndex, offset, onSelect, onOpenSession, onRetry, highlightQuery = '' }: {
  readonly sessions: DesktopSearchSessions
  readonly activeIndex: number
  readonly offset: number
  readonly onSelect: (index: number) => void
  readonly onOpenSession?: (sessionId: string) => void
  readonly onRetry?: (() => void) | undefined
  readonly highlightQuery?: string | undefined
}): ReactNode {
  // F-022: machine codes stay in data-reason for diagnostics; the visible copy stays user-facing.
  if (sessions.state === 'unavailable') return <p className="search-note" role="status" data-reason={sessions.code}>会话搜索暂不可用，请稍后重试。{onRetry === undefined ? null : <> <button type="button" className="text-button" aria-label="重试 会话搜索" onClick={onRetry}>重试</button></>}</p>
  if (sessions.state === 'failed') return <p className="search-note" role="status" data-reason={sessions.code}>会话搜索失败，请稍后重试。{onRetry === undefined ? null : <> <button type="button" className="text-button" aria-label="重试 会话搜索" onClick={onRetry}>重试</button></>}</p>
  if (sessions.items.length === 0) return <p className="search-note" role="status">没有会话命中。</p>
  return <>
    <ul className="search-sessions" role="listbox" aria-label="会话命中列表">
      {sessions.items.map((item, index) => {
        const optionIndex = offset + index
        const selected = optionIndex === activeIndex
        return <li key={`${item.sessionId}:${index}`} id={`search-option-${String(optionIndex)}`}
          role="option" aria-selected={selected} data-option-index={optionIndex}
          tabIndex={selected ? 0 : -1}
          className={selected ? 'search-session search-result-active' : 'search-session'}
          onMouseEnter={() => onSelect(optionIndex)}
          onClick={() => onOpenSession?.(item.sessionId)}>
          <code>{shortSessionId(item.sessionId)}</code><span>{renderHighlightedText(item.snippet, highlightQuery)}</span>
        </li>
      })}
    </ul>
    {sessions.hasMore && <p className="search-note" role="status">还有更多会话命中；当前只显示本次返回的部分。</p>}
  </>
}

// T03-D: every rendered line comes from one real response. Unknown and refused show no rows at
// all; the two sections are rendered from the same validated read and never borrow each other's
// wording.
function SearchResult({ outcome, activeIndex, onSelect, onOpenMatter, onOpenSession, onRetrySessions, showMatters = true, showSessions = true, highlightQuery = '' }: {
  readonly outcome: DesktopSearchOutcome
  readonly activeIndex: number
  readonly onSelect: (index: number) => void
  readonly onOpenMatter?: (matterRef: string) => void
  readonly onOpenSession?: (sessionId: string) => void
  readonly onRetrySessions?: () => void
  readonly showMatters?: boolean
  readonly showSessions?: boolean
  readonly highlightQuery?: string | undefined
}): ReactNode {
  if (outcome.kind === 'unknown') {
    return <p className="search-note" role="status">搜索超时了，没有拿到结果，点「重试」再搜一次。</p>
  }
  if (outcome.kind === 'refused') {
    return <p className="search-note" role="status" data-reason={outcome.code}>搜索暂时没成功，请重试。</p>
  }
  // Frame 26 category pills hide one section at a time; the offset follows the visible rows so
  // the roving option indices stay contiguous.
  const offset = showMatters ? outcome.matters.length : 0
  return <>
    {showMatters
      ? <section className="search-section" aria-label="相关任务">
        <h2>相关任务</h2>
        {outcome.matters.length === 0
          ? <p className="search-note" role="status">没有找到匹配的任务。</p>
          : <ul className="search-hits" role="listbox" aria-label="事项命中列表">
            {outcome.matters.map((hit, index) => {
              const selected = index === activeIndex
              return <li key={`${hit.matterRef}:${index}`} id={`search-option-${String(index)}`}
                role="option" aria-selected={selected} data-option-index={index} data-matter-ref={hit.matterRef}
                aria-label={`${hit.title}，命中字段：${SEARCH_MATCHED_FIELD_LABELS[hit.matchedField]}`}
                tabIndex={selected ? 0 : -1}
                className={selected ? 'search-hit search-result-active' : 'search-hit'}
                onMouseEnter={() => onSelect(index)}
                onClick={() => onOpenMatter?.(hit.matterRef)}>
                <strong>{renderHighlightedText(hit.title, highlightQuery)}</strong>
                <small>{`命中字段：${SEARCH_MATCHED_FIELD_LABELS[hit.matchedField]}`}</small>
              </li>
            })}
          </ul>}
      </section>
      : null}
    {showSessions
      ? <section className="search-section" aria-label="会话">
        <h2>会话</h2>
        <SearchSessions sessions={outcome.sessions} activeIndex={activeIndex} offset={offset} onSelect={onSelect} onRetry={onRetrySessions} highlightQuery={highlightQuery} onOpenSession={(sessionId) => { onSelect(activeIndex); onOpenSession?.(sessionId) }} />
      </section>
      : null}
  </>
}

// T03-D: the search page consumes the real `POST /.sage/search` route. A blank query is answered
// locally without a request; every submit replaces the previous result so no stale rows survive
// under a new query.
/** ADR-0304: the task monitor page — the steps axis, the honest unknown axes, and the review
 *  card (updated time from the log's own stamp; outputs/sources stay honest when empty). */
/** Loop-Q R11 line A: the installed-extension tabs (QDR.P04.installed.*). Counts stay "—" and
 *  the data area names the not-wired extension store — "no provider" is never rendered as an
 *  empty list ("暂无已安装…"), because those words claim a working store that does not exist. */
/**
 * T-W2-01 refactor: `ExtensionsPage` and its constants moved to
 * `extensions/extensions-page.tsx` (this file was 793 lines, 7 short of the 800 budget).
 * The re-export keeps both existing consumers — `page.tsx`'s barrel and
 * `page-secondary-views.tsx` — unchanged, so this is a pure move.
 */
export { ExtensionsPage } from '../extensions/extensions-page.js'
export type { ExtensionKind, ExtensionTab } from '../extensions/extensions-page.js'

/**
 * ADR-0445 / BUI-II-2: the fourth channel is NAVIGATION, not another data search.
 *
 * `matter` and `session` ask the main process a question; `page` answers from a constant table and
 * jumps. Keeping them in one input is deliberate: ⌘K already opened this page, so a second palette
 * would be a second place to type the same word. What the page channel adds is the thing typing
 * cannot do — reaching a page whose name you cannot remember, by pinyin initials.
 */
export function SearchPage({ navigate, restoreFocus, onOpenMatter, federated, onClose, onReturnToTask }: { readonly navigate: (page: any) => void; readonly restoreFocus?: () => void; readonly onOpenMatter?: (matterRef: string) => void; readonly federated?: FederatedSearchInputs; readonly onClose?: () => void; readonly onReturnToTask?: () => void }): ReactNode {
  const [query, setQuery] = useState('')
  const [outcome, setOutcome] = useState<DesktopSearchOutcome | undefined>(undefined)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [filter, setFilter] = useState<SearchFilter>('all')
  const [workspaceScope, setWorkspaceScope] = useState<string | null>(null)
  const composing = useRef(false)
  const searchSeqRef = useRef(0)
  const lastQueriedRef = useRef('')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const queryRef = useRef<HTMLTextAreaElement>(null)
  const resultsRef = useRef<HTMLDivElement>(null)
  const readOutcome = outcome?.kind === 'read' ? outcome : null
  const allowedWorkspaceMatterRefs = workspaceScope !== null && federated?.matterList?.state === 'read'
    ? new Set(
      federated.matterList.items
        .filter((item) => item.workspaceRef === workspaceScope && item.matterRef !== null)
        .map((item) => item.matterRef as string),
    )
    : null
  const scopedMatters = readOutcome === null
    ? []
    : allowedWorkspaceMatterRefs === null
      ? readOutcome.matters
      : readOutcome.matters.filter((hit) => allowedWorkspaceMatterRefs.has(hit.matterRef))
  const scopedOutcome: DesktopSearchOutcome | undefined = readOutcome === null
    ? outcome
    : {
        ...readOutcome,
        matters: scopedMatters,
        ...(readOutcome.inboxHits === undefined || allowedWorkspaceMatterRefs === null
          ? {}
          : {
              inboxHits: readOutcome.inboxHits.filter((hit) => (
                hit.matterRef != null ? allowedWorkspaceMatterRefs.has(hit.matterRef) : allowedWorkspaceMatterRefs.has(hit.id)
              )),
            }),
      }
  const closeSearch = () => {
    if (onClose !== undefined) onClose(); else navigate('新任务')
    restoreFocus?.()
  }
  const matterCount = readOutcome === null ? null : scopedMatters.length
  const sessionCount = readOutcome !== null && readOutcome.sessions.state === 'available' ? readOutcome.sessions.items.length : null
  const fedHits = mergeFederatedBackendHits(
    computeFederatedHits(query, federated ?? {}, workspaceScope),
    scopedOutcome?.kind === 'read' ? scopedOutcome : undefined,
  )
  const workspaceHits = computeWorkspaceHits(query, federated?.workspaces)
  const [commandRecents] = useState<readonly string[]>(() => readCommandRecents())
  const pageHits = rankCommands(query, COMMAND_CANDIDATES, { recent: commandRecents })
  const countArr = (v: readonly unknown[] | 'unavailable'): number | null => v === 'unavailable' ? null : (query.trim() === '' ? null : v.length)
  const filterCount = (id: SearchFilter): number | null => id === 'page'
    ? pageHits.length
    : id === 'matter' ? matterCount
    : id === 'session' ? sessionCount
    : id === 'knowledge' ? countArr(fedHits.knowledge)
    : id === 'expert' ? countArr(fedHits.experts)
    : id === 'skill' ? countArr(fedHits.skills)
    : id === 'artifact' ? countArr(fedHits.artifacts)
    : id === 'inbox' ? countArr(fedHits.inbox)
    : matterCount !== null && sessionCount !== null ? matterCount + sessionCount : null
  const isBackendTab = filter === 'all' || filter === 'matter' || filter === 'session'
  const activeFederatedList = filter === 'knowledge' ? (Array.isArray(fedHits.knowledge) ? fedHits.knowledge : [])
    : filter === 'expert' ? fedHits.experts
    : filter === 'skill' ? fedHits.skills
    : filter === 'artifact' ? (Array.isArray(fedHits.artifacts) ? fedHits.artifacts : [])
    : filter === 'inbox' ? (Array.isArray(fedHits.inbox) ? fedHits.inbox : []) : []
  const backendCount = readOutcome === null ? 0
    : (filter === 'session' ? 0 : scopedMatters.length)
      + (filter !== 'matter' && readOutcome.sessions.state === 'available' ? readOutcome.sessions.items.length : 0)
  const optionCount = filter === 'page' ? (query.trim() === '' ? 0 : Math.min(pageHits.length, 8))
    : isBackendTab ? backendCount : activeFederatedList.length
  useEffect(() => { queryRef.current?.focus() }, [])
  const runBackendSearch = (rawQuery: string, keepFocus: boolean) => {
    const trimmed = rawQuery.trim()
    if (trimmed === '') return
    if (debounceRef.current !== null) { clearTimeout(debounceRef.current); debounceRef.current = null }
    lastQueriedRef.current = trimmed
    const seq = ++searchSeqRef.current
    setNotice(''); setBusy(true)
    void searchDesktop(rawQuery).then(result => {
      if (seq !== searchSeqRef.current) return
      setOutcome(result); setActiveIndex(0); setBusy(false)
      if (keepFocus) queryRef.current?.focus()
    })
  }
  useEffect(() => {
    if (debounceRef.current !== null) { clearTimeout(debounceRef.current); debounceRef.current = null }
    const trimmed = query.trim()
    if (!isBackendTab || trimmed.length < 2 || trimmed === lastQueriedRef.current || composing.current) return undefined
    debounceRef.current = setTimeout(() => { debounceRef.current = null; runBackendSearch(query, false) }, 320)
    return () => { if (debounceRef.current !== null) { clearTimeout(debounceRef.current); debounceRef.current = null } }
  }, [query, isBackendTab])
  const moveSelection = (key: string, fromIndex = activeIndex) => {
    if (optionCount === 0) return
    const nextIndex = key === 'Home' ? 0 : key === 'End' ? optionCount - 1
      : key === 'ArrowDown' ? (fromIndex + 1) % optionCount : (fromIndex - 1 + optionCount) % optionCount
    setActiveIndex(nextIndex)
    resultsRef.current?.querySelector<HTMLElement>(`[data-option-index="${String(nextIndex)}"]`)?.focus()
  }
  const openPage = (candidate: CommandCandidate) => {
    if (candidate.page === undefined) return
    recordCommandPick(candidate.id); navigate(candidate.page); restoreFocus?.()
  }
  const activateFederated = (hit: { readonly id: string; readonly category: string; readonly matterRef?: string | null }) =>
    activateFederatedHit(hit, { navigate, onOpenMatter, federated })
  const loadMoreSessions = () => {
    if (loadingMore || readOutcome === null || readOutcome.sessions.state !== 'available' || readOutcome.sessions.nextCursor === undefined) return
    const cursor = readOutcome.sessions.nextCursor
    setLoadingMore(true)
    void searchDesktop(readOutcome.query, cursor).then(next => {
      setLoadingMore(false)
      if (next.kind !== 'read' || next.sessions.state !== 'available') { setNotice('加载更多未完成，请重试。'); return }
      const nextSessions = next.sessions
      setOutcome(previous => {
        if (previous === undefined || previous.kind !== 'read' || previous.sessions.state !== 'available') return next
        const previousItems = previous.sessions.items
        const seen = new Set(previousItems.map(item => item.sessionId))
        return { ...next, matters: previous.matters, sessions: { ...nextSessions, items: [...previousItems, ...nextSessions.items.filter(item => !seen.has(item.sessionId))] } }
      })
    })
  }
  const submit = () => {
    if (busy) return
    if (query.trim() === '') { setOutcome(undefined); setNotice('请输入查询内容。'); return }
    if (filter === 'page') {
      const picked = pageHits[activeIndex] ?? pageHits[0]
      if (picked === undefined) { setNotice('没有匹配的页面。'); return }
      openPage(picked.candidate); return
    }
    if (!isBackendTab) {
      const picked = activeFederatedList[activeIndex] ?? activeFederatedList[0]
      if (picked !== undefined) activateFederated(picked)
      return
    }
    setOutcome(undefined)
    runBackendSearch(query, true)
  }
  return <section className="welcome-content search-page" aria-label="搜索" onKeyDown={event => {
    if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault()
      closeSearch()
    }
  }}>
    <PageHeader
      title="搜索"
      subtitle="检索事项、会话、资料、专家与技能，或输入拼音直达页面。"
      secondaryActions={<button type="button" className="text-button" aria-label="关闭搜索" onClick={closeSearch}>返回</button>}
    />
    <div className="search-form">
      <textarea ref={queryRef} aria-label="搜索查询" placeholder="输入查询内容…" rows={2} value={query}
        onChange={event => { setQuery(event.target.value); setActiveIndex(0) }}
        onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return
          if (event.key === 'Tab') {
            event.preventDefault()
            const idx = SEARCH_FILTERS.findIndex((f) => f.id === filter)
            const nextIdx = event.shiftKey ? (idx - 1 + SEARCH_FILTERS.length) % SEARCH_FILTERS.length : (idx + 1) % SEARCH_FILTERS.length
            setFilter(SEARCH_FILTERS[nextIdx]!.id)
            setActiveIndex(0)
            return
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
            if (optionCount === 0) return
            event.preventDefault()
            moveSelection(event.key)
            return
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault(); submit()
          }
        }} />
      <button className="text-button" aria-label="执行搜索" disabled={busy} onClick={submit}>执行搜索</button>
    </div>
    <div className="sg-toolbar">
      <div className="page-tabs" role="tablist" aria-label="搜索分类" onKeyDown={handleTablistKeyDown}>
        {SEARCH_FILTERS.map(entry => {
          const count = filterCount(entry.id)
          return <button key={entry.id} type="button" role="tab" aria-label={entry.label}
            aria-selected={filter === entry.id} tabIndex={filter === entry.id ? 0 : -1} className={filter === entry.id ? 'active' : ''}
            onClick={() => { setFilter(entry.id); setActiveIndex(0) }}>
            {entry.label}{count === null ? null : <span className="partition-row-note">{` ${String(count)}`}</span>}
          </button>
        })}
      </div>
    </div>
    {federated?.workspaces !== undefined && federated.workspaces.length > 0 ? (
      <div className="search-scope-bar" role="group" aria-label="工作区搜索范围">
        <button
          type="button"
          className="sg-facet-chip"
          aria-pressed={workspaceScope === null}
          onClick={() => { setWorkspaceScope(null); setActiveIndex(0) }}
        >
          全部工作区
        </button>
        {federated.workspaces.map((ws) => (
          <button
            key={ws.workspaceId}
            type="button"
            className="sg-facet-chip"
            data-workspace-scope={ws.workspaceId}
            aria-pressed={workspaceScope === ws.workspaceId}
            onClick={() => {
              setWorkspaceScope((current) => current === ws.workspaceId ? null : ws.workspaceId)
              setActiveIndex(0)
            }}
          >
            {ws.title}
          </button>
        ))}
        {workspaceScope === null ? null : (
          <button
            type="button"
            className="text-button"
            aria-label="清除工作区范围"
            onClick={() => { setWorkspaceScope(null); setActiveIndex(0) }}
          >
            清除工作区限定
          </button>
        )}
      </div>
    ) : null}
    <p className="page-note"><kbd>↑↓</kbd> 选择 · <kbd>Esc</kbd> 返回</p>
    {notice !== '' && <p className="search-note" role="status">{notice}</p>}
    <div ref={resultsRef} onKeyDown={event => {
      if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
        if (optionCount === 0) return
        event.preventDefault()
        const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-option-index]') : null
        const raw = target?.getAttribute('data-option-index')
        const current = raw !== null && raw !== undefined && !Number.isNaN(Number(raw)) ? Number(raw) : activeIndex
        moveSelection(event.key, current)
      }
    }}>
    {filter === 'page' && query.trim() !== '' && <div className="search-pages" aria-label="页面命中">
      {pageHits.length === 0
        ? <p className="search-pages-empty" role="status">没有匹配的页面。可以试拼音首字母，例如 <code>zszx</code> 找「知识中心」。</p>
        : <ul role="listbox" aria-label="页面命中列表">
          {pageHits.slice(0, 8).map((hit, index) => <li key={hit.candidate.id}
            id={`search-page-${String(index)}`} role="option" data-option-index={String(index)} aria-selected={index === activeIndex}
            tabIndex={index === activeIndex ? 0 : -1} className={index === activeIndex ? 'search-page-hit search-result-active' : 'search-page-hit'}
            onFocus={() => setActiveIndex(index)} onClick={() => openPage(hit.candidate)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPage(hit.candidate) } }}>
            {renderHighlightedText(hit.candidate.label, query)}<span className="partition-row-note">{` ${hit.reason}`}</span>
            {hit.candidate.hint === undefined ? null : <kbd className="search-page-kbd">{hit.candidate.hint}</kbd>}
          </li>)}
        </ul>}
    </div>}
    {filter === 'knowledge' && <FederatedSectionView label="资料" hits={fedHits.knowledge} highlightQuery={query} activeIndex={activeIndex} onSelect={setActiveIndex} onRetry={federated?.onRetrySource} onActivate={activateFederated} />}
    {filter === 'expert' && <FederatedSectionView label="专家" hits={fedHits.experts} highlightQuery={query} activeIndex={activeIndex} onSelect={setActiveIndex} onActivate={activateFederated} />}
    {filter === 'skill' && <FederatedSectionView label="技能" hits={fedHits.skills} highlightQuery={query} activeIndex={activeIndex} onSelect={setActiveIndex} onActivate={activateFederated} />}
    {filter === 'artifact' && <FederatedSectionView label="成果" hits={fedHits.artifacts} highlightQuery={query} activeIndex={activeIndex} onSelect={setActiveIndex} onRetry={federated?.onRetrySource} onActivate={activateFederated} />}
    {filter === 'inbox' && <FederatedSectionView label="收件" hits={fedHits.inbox} highlightQuery={query} activeIndex={activeIndex} onSelect={setActiveIndex} onRetry={federated?.onRetrySource} onActivate={activateFederated} />}
    {filter === 'all' && query.trim() !== '' && <SearchFederatedAllView pageHits={pageHits} fedHits={fedHits} highlightQuery={query} workspaceHits={workspaceHits} onOpenWorkspace={(wsId) => { if (federated?.onOpenWorkspace !== undefined) federated.onOpenWorkspace(wsId); else { navigate('工作区'); onClose?.() } }} onOpenPage={openPage} onActivate={activateFederated} onRetrySource={federated?.onRetrySource} />}
    {isBackendTab && scopedOutcome !== undefined && <>
      <SearchResult outcome={scopedOutcome} activeIndex={activeIndex} onSelect={setActiveIndex}
        showMatters={filter !== 'session'} showSessions={filter !== 'matter'}
        highlightQuery={query}
        onRetrySessions={submit}
        {...(onOpenMatter === undefined ? {} : { onOpenMatter })}
        onOpenSession={(sid) => {
          if (onOpenMatter !== undefined && scopedOutcome.kind === 'read' && scopedOutcome.matters.length === 1) {
            onOpenMatter(scopedOutcome.matters[0]!.matterRef); return
          }
          setNotice(`已选中会话命中记录（${shortSessionId(sid)}）。`)
        }} />
      {readOutcome?.sessions.state === 'available' && readOutcome.sessions.nextCursor !== undefined
        ? <button type="button" className="text-button" aria-label="加载更多会话结果" disabled={loadingMore} onClick={loadMoreSessions}>{loadingMore ? '加载中…' : '加载更多会话结果'}</button>
        : null}
    </>}
    </div>
    <button className="text-button" onClick={() => { if (onReturnToTask !== undefined) onReturnToTask(); else { navigate('新任务'); restoreFocus?.() } }}>返回任务输入</button>
  </section>
}

