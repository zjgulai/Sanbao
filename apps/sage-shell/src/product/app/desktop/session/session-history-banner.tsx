/**
 * F02c (Long-session upward pagination): Inline earlier-runs history loader at the top of
 * `.message-scroll`. Consumes `POST /.sage/session/history` (`readDesktopRuns` + `readDesktopRunDetail`)
 * when a session reaches the 12-turn active window (`MAX_STREAM_TURNS`), preserving the user's
 * scroll position (`scrollTop += newScrollHeight - prevScrollHeight`) on prepend.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { MarkdownText } from '../../markdown.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { readDesktopRunDetail, readDesktopRuns } from './session-family.js'
import { AUTO_LOAD_TOP_THRESHOLD_PX, shouldAutoLoadEarlierHistory } from './session-scroll.js'

interface PrependedHistoricalRun {
  readonly runSeq: number
  readonly userTexts: readonly string[]
  readonly outputPreview: string | null
}

export function SessionHistoryBanner({
  turnsCount,
  scrollerRef,
  forceShow = false,
}: {
  readonly turnsCount: number
  readonly scrollerRef?: RefObject<HTMLDivElement | null> | undefined
  readonly forceShow?: boolean | undefined
}): ReactNode {
  const [prepended, setPrepended] = useState<readonly PrependedHistoricalRun[]>([])
  const [cursor, setCursor] = useState<number | undefined>(undefined)
  const [exhausted, setExhausted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [note, setNote] = useState('')
  const prevHeightRef = useRef<number | null>(null)
  const loadingRef = useRef(false)
  const cursorRef = useRef<number | undefined>(cursor)
  cursorRef.current = cursor
  const exhaustedRef = useRef(exhausted)
  exhaustedRef.current = exhausted
  const prependedRef = useRef(prepended)
  prependedRef.current = prepended

  useLayoutEffect(() => {
    const prevHeight = prevHeightRef.current
    const el = scrollerRef?.current
    if (prevHeight !== null && el !== null && el !== undefined) {
      const delta = el.scrollHeight - prevHeight
      if (delta > 0) el.scrollTop += delta
    }
    prevHeightRef.current = null
  }, [prepended, scrollerRef])

  const loadEarlier = useCallback(async () => {
    if (loadingRef.current || exhaustedRef.current) return
    loadingRef.current = true
    setLoading(true)
    setNote('')
    try {
      const activeCursor = cursorRef.current
      let runsOut = await readDesktopRuns(activeCursor)
      if (activeCursor !== undefined && runsOut.kind === 'refused' && /cursor|stale|invalid/iu.test(runsOut.code)) {
        setCursor(undefined)
        cursorRef.current = undefined
        runsOut = await readDesktopRuns(undefined)
      }
      if (runsOut.kind !== 'read') {
        setNote(runsOut.kind === 'refused'
          ? explainRefusal('加载更早对话未完成', runsOut.code)
          : '暂时无法读取更早的对话记录。')
        return
      }
      const existingSeqs = new Set(prependedRef.current.map((p) => p.runSeq))
      const candidateRuns = runsOut.runs.filter((r) => !existingSeqs.has(r.runSeq)).slice(0, 4)
      if (candidateRuns.length === 0) {
        setExhausted(true)
        exhaustedRef.current = true
        setNote('已到达最早对话起点。')
        return
      }
      const details: PrependedHistoricalRun[] = []
      for (const r of candidateRuns) {
        const detail = await readDesktopRunDetail(r.runSeq)
        if (detail.kind === 'read') {
          details.push({
            runSeq: detail.runSeq,
            userTexts: detail.userTexts,
            outputPreview: detail.outputPreview,
          })
        }
      }
      prevHeightRef.current = scrollerRef?.current?.scrollHeight ?? null
      const combined = [...details, ...prependedRef.current].sort((a, b) => a.runSeq - b.runSeq)
      setPrepended(combined)
      const nextCursor = runsOut.nextBeforeSeq ?? undefined
      setCursor(nextCursor)
      cursorRef.current = nextCursor
      if (!runsOut.hasMore) {
        setExhausted(true)
        exhaustedRef.current = true
      }
    } finally {
      loadingRef.current = false
      setLoading(false)
    }
  }, [scrollerRef])

  useEffect(() => {
    const el = scrollerRef?.current
    if (el === null || el === undefined) return undefined
    const onScroll = (): void => {
      if (shouldAutoLoadEarlierHistory({
        scrollTop: el.scrollTop,
        thresholdPx: AUTO_LOAD_TOP_THRESHOLD_PX,
        hasMore: !exhaustedRef.current,
        loading: loadingRef.current,
        turnsCount,
      })) {
        void loadEarlier()
      }
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [scrollerRef, turnsCount, loadEarlier])

  if (!forceShow && turnsCount < 12 && prepended.length === 0) return null

  return (
    <div className="session-history-banner" aria-label="更早对话历史">
      {!exhausted ? (
        <button
          type="button"
          className="text-button"
          disabled={loading}
          aria-label="加载更早对话记录"
          onClick={() => { void loadEarlier() }}>
          <Icon name="chevron-up" size={14} />
          {loading ? '正在加载更早对话…' : '加载更早对话记录'}
        </button>
      ) : null}
      {note !== '' ? <p className="control-note" role="status">{note}</p> : null}
      {prepended.map((run) => (
        <div key={`hist:${String(run.runSeq)}`} className="turn-stream historical-turn" data-historical-run={run.runSeq}>
          {run.userTexts.map((txt, idx) => (
            <div key={`hu:${String(run.runSeq)}:${String(idx)}`} className="user-message">
              <span>{txt}</span>
            </div>
          ))}
          {run.outputPreview !== null && run.outputPreview !== '' ? (
            <div className="assistant-message">
              <div className="assistant-heading">
                <strong>Sage</strong>
                <small className="page-note">{` · 历史第 ${String(run.runSeq)} 轮`}</small>
              </div>
              <div className="reply-body">
                <MarkdownText text={run.outputPreview} />
              </div>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  )
}
