import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { DesktopAttachmentStatus, DesktopAttachmentStage } from '../composer/attachments.js'
import { fetchDesktopAttachmentThumbnail } from '../composer/attachments.js'
import type { DesktopJobs, DesktopSideChats, DesktopTerminal } from './session.js'
import type {
  DesktopAnchorLocateOutcome,
  DesktopAnchorOutcome,
  DesktopRunDetail,
  DesktopRunOutcome,
  DesktopSelectedRef,
  DesktopSelectionOutcome,
} from './session-family.js'
import { exportScrubbedTrajectoryJsonl } from '../../../models/trajectory-export.js'
import type { DesktopJobRead } from './jobs.js'
import type { DesktopTerminalRead } from './terminal.js'
import {
  createDesktopSideChat,
  readDesktopSideChat,
  returnDesktopSideChat,
  sendDesktopSideChat,
} from './side-chats.js'
import { describeReasonFamily, explainRefusal, recordRefusal } from '../ui/reason-copy.js'
import { useSideChatLocalState, type SideChatLocalController } from './side-chat-local-state.js'

/** ADR-0314 (M03): the read-only terminal roster and bounded output pages (the Ticket 043 route).
 *  Opening/closing the output never touches the run, and nothing here writes. */
export function TerminalSection({ terminal, onRead }: {
  readonly terminal: DesktopTerminal
  readonly onRead?: (terminalId: string, range?: { readonly offset?: number; readonly lines?: number }) => Promise<DesktopTerminalRead>
}): ReactNode {
  const [openedId, setOpenedId] = useState<string | null>(null)
  // Review fix: the page carries the terminal it belongs to — a late response for terminal A can
  // never render under terminal B's open state.
  const [page, setPage] = useState<{ readonly terminalId: string, readonly read: DesktopTerminalRead } | null>(null)
  // P1-T22: every hook runs on every render. Moving this ref below the early return changed the
  // hook count when the terminal projection switched between read and no-session/unavailable.
  // Request-sequence token (review fix): a late response for a previous terminal is dropped —
  // it neither renders under another row nor overwrites the current row's page.
  const requestSeq = useRef(0)
  if (terminal.state !== 'read') {
    return <section className="terminal-section" aria-label="集成终端">
      <div className="session-drawer-body">
        <p className="control-note" role="status" data-reason={terminal.reason ?? 'terminal-unavailable'}>{terminal.state === 'no-session'
          ? '还没有会话：没有终端可读。'
          : '终端暂时读不出来，这不代表当前没有终端。'}</p>
      </div>
    </section>
  }
  const toggle = (terminalId: string) => {
    if (openedId === terminalId) { requestSeq.current += 1; setOpenedId(null); setPage(null); return }
    if (onRead === undefined) return
    const seq = ++requestSeq.current
    setOpenedId(terminalId)
    setPage(null)
    void onRead(terminalId).then((result) => { if (requestSeq.current === seq) setPage({ terminalId, read: result }) })
  }
  const showPage = page !== null && openedId !== null && page.terminalId === openedId
  return <section className="terminal-section" aria-label="集成终端">
    <div className="session-drawer-body">
      <p className="control-note">只读运行观察：打开/关闭不影响执行；输出不进对话历史、不作产物。</p>
      {terminal.terminals.length === 0
        ? <p className="control-note" role="status">当前没有被观察到的终端。</p>
        : <ul>{terminal.terminals.map((session) => <li key={session.terminalId}>
          <span className="control-item-text">{session.name ?? session.terminalId} · {session.type}</span>
          <span className="control-item-badge">{session.status.kind === 'exited'
            ? `已退出${session.status.exitCode === null ? '' : `（exitCode ${session.status.exitCode}）`}${session.status.signal === null ? '' : `（${session.status.signal}）`}`
            : '运行中'}</span>
          {onRead !== undefined
            ? <button type="button" className="text-button" aria-label={`${openedId === session.terminalId ? '关闭输出' : '打开输出'} ${session.name ?? session.terminalId}`}
              onClick={() => toggle(session.terminalId)}>{openedId === session.terminalId ? '关闭输出' : '打开输出（只读）'}</button>
            : null}
        </li>)}</ul>}
      {showPage && page !== null
        ? page.read.state === 'read'
          ? <>
            <pre className="terminal-output">{page.read.text}</pre>
            <p className="control-note" role="status">只读运行观察（第 {page.read.lineBegin}–{page.read.lineEnd} 行 / 共 {page.read.totalLines} 行）{page.read.truncated ? '——本页有截断标注' : ''}</p>
            {page.read.truncated && onRead !== undefined
              ? <button type="button" className="text-button" aria-label="读取下一段终端输出"
                onClick={() => {
                  const seq = ++requestSeq.current
                  const tid = page.terminalId
                  const nextOffset = page.read.state === 'read' ? page.read.lineEnd : 0
                  void onRead(tid, { offset: nextOffset, lines: 200 }).then((result) => {
                    if (requestSeq.current === seq) setPage({ terminalId: tid, read: result })
                  })
                }}>读取下一段输出</button>
              : null}
          </>
          : <p className="control-note" role="status" data-reason={page.read.code}>输出未受理。</p>
        : null}
    </div>
  </section>
}

/** Ticket T3 (jobs 可视面): the read-only background-job roster and bounded output pages.
 *  Opening/closing the output never touches the run, and nothing here writes — no start,
 *  no kill, no remove. */
const JOB_STATUS_LABEL: Readonly<Record<string, string>> = {
  running: '运行中',
  stopping: '停止中',
  completed: '已完成',
  killed: '已终止',
  failed: '失败',
}

export function JobsSection({ jobs, onRead }: {
  readonly jobs: DesktopJobs
  readonly onRead?: (jobId: string, range?: { readonly offset?: number }) => Promise<DesktopJobRead>
}): ReactNode {
  const [openedId, setOpenedId] = useState<string | null>(null)
  // Same late-response discipline as the terminal page: the page carries the job it belongs to.
  const [page, setPage] = useState<{ readonly jobId: string, readonly read: DesktopJobRead } | null>(null)
  const requestSeq = useRef(0)
  if (jobs.state !== 'read') {
    return <section className="terminal-section" aria-label="后台任务">
      <div className="session-drawer-body">
        <p className="control-note" role="status" data-reason={jobs.reason ?? 'jobs-unavailable'}>{jobs.state === 'no-session'
          ? '还没有会话：没有后台任务可读。'
          : '后台任务暂时读不出来，这不代表当前没有任务。'}</p>
      </div>
    </section>
  }
  const toggle = (jobId: string) => {
    if (openedId === jobId) { requestSeq.current += 1; setOpenedId(null); setPage(null); return }
    if (onRead === undefined) return
    const seq = ++requestSeq.current
    setOpenedId(jobId)
    setPage(null)
    void onRead(jobId).then((result) => { if (requestSeq.current === seq) setPage({ jobId, read: result }) })
  }
  const showPage = page !== null && openedId !== null && page.jobId === openedId
  return <section className="terminal-section" aria-label="后台任务">
    <div className="session-drawer-body">
      <p className="control-note">只读运行观察：打开/关闭不影响执行；输出不进对话历史、不作产物。</p>
      {jobs.jobs.length === 0
        ? <p className="control-note" role="status">当前没有后台任务。</p>
        : <ul>{jobs.jobs.map((job) => <li key={job.id}>
          <span className="control-item-text">{job.label} · {job.kind}</span>
          <span className="control-item-badge">{JOB_STATUS_LABEL[job.status] ?? job.status}</span>
          {job.progress !== null ? <span className="tool-result-note">{job.progress}</span> : null}
          {job.detail !== null ? <span className="tool-result-note">{job.detail}</span> : null}
          {job.outputTotal > 0 && onRead !== undefined
            ? <button type="button" className="text-button" aria-label={`${openedId === job.id ? '关闭输出' : '打开输出'} ${job.label}`}
              onClick={() => toggle(job.id)}>{openedId === job.id ? '关闭输出' : '打开输出（只读）'}</button>
            : null}
        </li>)}</ul>}
      {showPage && page !== null
        ? page.read.state === 'read'
          ? <>
            <pre className="terminal-output">{page.read.text}</pre>
            <p className="control-note" role="status">只读运行观察（输出环偏移至 {page.read.next}）{page.read.lossy ? '——环已丢弃更早输出' : ''}</p>
            {onRead !== undefined
              ? <button type="button" className="text-button" aria-label="读取下一段任务输出"
                onClick={() => {
                  const seq = ++requestSeq.current
                  const jid = page.jobId
                  const nextOffset = page.read.state === 'read' ? page.read.next : 0
                  void onRead(jid, { offset: nextOffset }).then((result) => {
                    if (requestSeq.current === seq) setPage({ jobId: jid, read: result })
                  })
                }}>读取下一段输出</button>
              : null}
          </>
          : <p className="control-note" role="status" data-reason={page.read.code}>输出未受理。</p>
        : null}
    </div>
  </section>
}

/** ADR-0316 / ADR-0428 (R16/P15): the side-chat roster and its four admitted actions (create,
 *  send, read, return). Every action posts to `/.sage/side-chats` through `admitSessionCorePrecheck`
 *  and renders the service receipt verbatim. */
export function SideChatsSection({
  sideChats,
  matterRef,
  onAdoptToMain,
  onChanged,
  localState,
}: {
  readonly sideChats: DesktopSideChats
  readonly matterRef?: string
  readonly onAdoptToMain?: (text: string) => void
  readonly onChanged?: () => void
  readonly localState?: SideChatLocalController
}): ReactNode {
  const fallback = useSideChatLocalState(matterRef)
  const local = localState ?? fallback
  const { note, noteReason = null, busyKey, drafts, viewed } = local.read()
  const setNote = (value: string, reason: string | null = null) => local.update(state => ({ ...state, note: value, noteReason: reason }))
  const setBusyKey = (value: string | null) => local.update(state => ({ ...state, busyKey: value }))
  const clearSubmittedDraft = (sideChatId: string, edit: number) => local.update(state =>
    (state.edits[sideChatId] ?? 0) === edit ? { ...state, drafts: { ...state.drafts, [sideChatId]: '' } } : state)
  const refreshViewed = async (sideChatId: string) => {
    local.update(state => ({ ...state, readSeq: state.readSeq + 1 }))
    const seq = local.read().readSeq
    const result = await readDesktopSideChat(sideChatId)
    if (result.kind === 'read') local.update(state => state.readSeq === seq && state.viewed?.sideChatId === sideChatId
      ? { ...state, viewed: { sideChatId, execution: result.execution, messages: result.messages } } : state)
  }

  if (sideChats.state !== 'read') {
    return <section className="side-chats-section" aria-label="侧聊">
      <div className="session-drawer-body">
        <p className="control-note" role="status" data-reason={sideChats.code ?? 'side-chats-unavailable'}>侧聊列表暂时没加载出来。</p>
      </div>
    </section>
  }

  const runCreate = async () => {
    if (local.read().busyKey !== null) return
    if (matterRef === undefined || matterRef.trim() === '') {
      setNote('先选定或创建任务，再开侧聊。')
      return
    }
    setBusyKey('create')
    try {
      const outcome = await createDesktopSideChat(matterRef)
      if (outcome.kind === 'created') {
        setNote(`已开侧聊 ${outcome.item.sideChatId}。`)
        if (local.isCurrent()) onChanged?.()
      } else if (outcome.kind === 'unknown') {
        setNote('开侧聊超时了，请刷新核对。')
      } else {
        setNote(explainRefusal('开侧聊没成功', outcome.code))
      }
    } finally {
      setBusyKey(null)
    }
  }

  const runSend = async (sideChatId: string) => {
    if (local.read().busyKey !== null) return
    const text = (drafts[sideChatId] ?? '').trim()
    if (text === '') {
      setNote(`请先输入要发到侧聊 ${sideChatId} 的内容。`)
      return
    }
    const edit = local.read().edits[sideChatId] ?? 0
    setBusyKey(`send:${sideChatId}`)
    try {
      const outcome = await sendDesktopSideChat(sideChatId, text)
      if (outcome.kind === 'accepted') {
        clearSubmittedDraft(sideChatId, edit)
        setNote(`已发到侧聊 ${sideChatId}。`, outcome.requestId)
        if (local.isCurrent() && local.read().viewed?.sideChatId === sideChatId) void refreshViewed(sideChatId)
        if (local.isCurrent()) onChanged?.()
      } else if (outcome.kind === 'unknown') {
        setNote(`发往侧聊 ${sideChatId} 超时了，先点「单独回看」确认，别重复发。`)
      } else {
        setNote(explainRefusal(`发往侧聊 ${sideChatId} 没成功`, outcome.code))
      }
    } finally {
      setBusyKey(null)
    }
  }

  const runRead = async (sideChatId: string) => {
    if (local.read().busyKey !== null) return
    local.update(state => ({ ...state, busyKey: `read:${sideChatId}`, readSeq: state.readSeq + 1 }))
    const seq = local.read().readSeq
    try {
      const outcome = await readDesktopSideChat(sideChatId)
      if (outcome.kind === 'read') {
        local.update(state => state.readSeq === seq ? { ...state, viewed: { sideChatId, execution: outcome.execution, messages: outcome.messages } } : state)
        setNote(`已打开侧聊 ${sideChatId}（共 ${String(outcome.messages.length)} 条消息）。`)
      } else if (outcome.kind === 'unknown') {
        setNote(`读取侧聊 ${sideChatId} 超时了。`)
      } else {
        setNote(explainRefusal(`读取侧聊 ${sideChatId} 没成功`, outcome.code))
      }
    } finally {
      setBusyKey(null)
    }
  }

  const adoptAssistantReply = async (sideChatId: string, text: string): Promise<void> => {
    if (local.read().busyKey !== null || text.trim() === '') return
    setBusyKey(`adopt:${sideChatId}`)
    try {
      const outcome = await returnDesktopSideChat(sideChatId, text)
      if (outcome.kind === 'accepted') {
        setNote(`已采纳到主对话（记录 ${outcome.mainRequestId}）。`)
        if (local.isCurrent()) {
          onAdoptToMain?.(text)
          onChanged?.()
        }
      } else if (outcome.kind === 'unknown') {
        recordRefusal('带回主对话未确认', outcome.code)
        setNote('采纳到主对话超时了，请先核对主对话。')
      } else {
        setNote(explainRefusal('采纳到主对话没成功', outcome.code))
      }
    } finally {
      setBusyKey(null)
    }
  }

  const copySideChatReply = (text: string): void => {
    const clipboard = navigator.clipboard
    if (clipboard === undefined) {
      setNote('当前环境不支持自动复制，请手动复制文本。')
      return
    }
    void clipboard.writeText(text).then(
      () => setNote('已复制改写文案。'),
      () => setNote('复制改写文案失败。'),
    )
  }

  const runReturn = async (sideChatId: string) => {
    if (local.read().busyKey !== null) return
    const lastViewedAssistant = viewed?.sideChatId === sideChatId
      ? [...viewed.messages].reverse().find((m) => m.role === 'assistant')?.text ?? ''
      : ''
    const text = ((drafts[sideChatId] ?? '').trim() || lastViewedAssistant.trim())
    if (text === '') {
      setNote(`请先在侧聊 ${sideChatId} 输入框填好要带回主对话的结论，或先点「单独回看」。`)
      return
    }
    const edit = local.read().edits[sideChatId] ?? 0
    setBusyKey(`return:${sideChatId}`)
    try {
      const outcome = await returnDesktopSideChat(sideChatId, text)
      if (outcome.kind === 'accepted') {
        clearSubmittedDraft(sideChatId, edit)
        setNote(`已从侧聊 ${sideChatId} 带回主对话（记录 ${outcome.mainRequestId}）。`)
        if (local.isCurrent()) onChanged?.()
      } else if (outcome.kind === 'unknown') {
        recordRefusal('带回主对话未确认', outcome.code)
        setNote('带回主对话超时了，先检查主对话消息，别重复发。')
      } else {
        setNote(explainRefusal('带回主对话没成功', outcome.code))
      }
    } finally {
      setBusyKey(null)
    }
  }

  return <section className="side-chats-section" aria-label="侧聊">
    <div className="session-drawer-body">
      <strong>侧聊（{sideChats.items.length}）</strong>
      {sideChats.items.length === 0
        ? <p className="control-note" role="status">当前没有侧聊。</p>
        : <ul>{sideChats.items.map((chat) => <li key={chat.sideChatId}>
          <span className="control-item-text">{chat.sideChatId}</span>
          <span className="control-item-badge">{chat.execution === 'executing' ? '执行中' : chat.execution === 'idle' ? '空闲' : '状态未读'}</span>
          <span className="tool-result-note">{chat.atSeq === null ? '派生自整段对话' : `派生自第 ${String(chat.atSeq)} 轮消息`}</span>
          <input
            type="text"
            aria-label={`侧聊输入 ${chat.sideChatId}`}
            placeholder="输入发送到侧聊或带回主对话的内容…"
            value={drafts[chat.sideChatId] ?? ''}
            onChange={(event) => {
              const value = event.target.value
              local.update(state => ({ ...state, drafts: { ...state.drafts, [chat.sideChatId]: value }, edits: { ...state.edits, [chat.sideChatId]: (state.edits[chat.sideChatId] ?? 0) + 1 } }))
            }}
          />
          <button type="button" className="text-button" aria-label={`发送到侧聊 ${chat.sideChatId}`} disabled={busyKey !== null} onClick={() => { void runSend(chat.sideChatId) }}>发送到侧聊</button>
          <button type="button" className="text-button" aria-label={`带回主对话 ${chat.sideChatId}`} disabled={busyKey !== null} onClick={() => { void runReturn(chat.sideChatId) }}>带回主对话</button>
          <button type="button" className="text-button" aria-label={`单独回看 ${chat.sideChatId}`} disabled={busyKey !== null} onClick={() => { void runRead(chat.sideChatId) }}>单独回看</button>
        </li>)}</ul>}
      {viewed !== null
        ? <div className="side-chat-transcript" aria-label={`侧聊回看 ${viewed.sideChatId}`}>
          <strong>侧聊 {viewed.sideChatId} 消息记录（{viewed.messages.length}）</strong>
          {viewed.messages.length === 0
            ? <p className="control-note">该侧聊尚无消息。</p>
            : <ul>{viewed.messages.map((msg, idx) => <li key={idx} className="side-chat-bubble" data-role={msg.role}>
              <div><strong>{msg.role === 'user' ? '你' : 'Sage'}：</strong>{msg.text}</div>
              {msg.role === 'assistant'
                ? <div className="side-chat-bubble-actions">
                  <button type="button" className="text-button" aria-label={`采纳回复到主会话 ${String(idx)}`}
                    disabled={busyKey !== null}
                    onClick={() => { void adoptAssistantReply(viewed.sideChatId, msg.text) }}>
                    采纳到主会话
                  </button>
                  <button type="button" className="text-button" aria-label={`复制侧聊回复 ${String(idx)}`}
                    disabled={busyKey !== null}
                    onClick={() => copySideChatReply(msg.text)}>
                    复制改写文案
                  </button>
                </div>
                : null}
            </li>)}</ul>}
        </div>
        : null}
      <button type="button" className="text-button" aria-label="新建侧聊" disabled={busyKey !== null} onClick={() => { void runCreate() }}>新建侧聊（派生主对话）</button>
      {note !== '' ? <p className="control-note" role="status" data-reason={noteReason ?? undefined}>{note}</p> : null}
    </div>
  </section>
}

/**
 * The cold-archive rail: cold runs and the per-request input selections.
 *
 * Everything here is a read the user explicitly asks for. Nothing is fetched on mount, because
 * a background read would make an unasked question look answered. Each action keeps its own
 * busy key so one slow read cannot disable another, and every non-`read` answer keeps the
 * service's code on screen — `runs: []` is only "no runs" under `kind: 'read'`.
 */
export function SessionArchiveSection({
  runs, selected, onReadRuns, onMoreRuns, onReadDetail, onSelect, onClear,
  anchors = null, onReadAnchors, onLocateAnchor, sessionId = null, agentPreset = null, messages,
}: {
  readonly runs: DesktopRunOutcome | null
  readonly selected: readonly DesktopSelectedRef[]
  readonly onReadRuns?: () => Promise<DesktopRunOutcome>
  readonly onMoreRuns?: (beforeSeq: number) => Promise<DesktopRunOutcome>
  readonly onReadDetail?: (runSeq: number) => Promise<DesktopRunDetail>
  readonly onSelect?: (kind: 'skill' | 'plugin', ref: string) => Promise<DesktopSelectionOutcome>
  readonly onClear?: (kind: 'skill' | 'plugin', ref?: string) => Promise<DesktopSelectionOutcome>
  readonly anchors?: DesktopAnchorOutcome | null
  readonly onReadAnchors?: () => Promise<DesktopAnchorOutcome>
  readonly onLocateAnchor?: (runSeq: number) => Promise<DesktopAnchorLocateOutcome>
  readonly sessionId?: string | null
  readonly agentPreset?: string | null
  readonly messages?: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[]
}): ReactNode {
  const [busy, setBusy] = useState<string | null>(null)
  const [detail, setDetail] = useState<DesktopRunDetail | null>(null)
  const [note, setNote] = useState('')
  const [anchorState, setAnchorState] = useState<DesktopAnchorOutcome | null>(anchors)
  const [locatedAnchor, setLocatedAnchor] = useState<DesktopAnchorLocateOutcome | null>(null)
  const [exportedCount, setExportedCount] = useState<number | null>(null)
  // The reads live here rather than in the page: a history answer is this section's own fact,
  // and hoisting it would make the page re-render every other pane on each keystroke of a
  // pagination cursor.
  const [runState, setRunState] = useState<DesktopRunOutcome | null>(runs)
  useEffect(() => {
    setRunState(runs)
  }, [runs])
  useEffect(() => {
    setAnchorState(anchors)
  }, [anchors])

  const guarded = async (key: string, run: () => Promise<void>) => {
    if (busy !== null) return
    setBusy(key)
    setNote('')
    try {
      await run()
    } finally {
      setBusy(null)
    }
  }

  const readRuns = () => guarded('runs', async () => {
    if (onReadRuns === undefined) return
    const outcome = await onReadRuns()
    setRunState(outcome)
    if (outcome.kind === 'unknown') setNote('历史运行读取未完成（网络或超时）——这不表示没有历史。')
  })

  const moreRuns = (beforeSeq: number) => guarded('more', async () => {
    if (onMoreRuns === undefined) return
    const outcome = await onMoreRuns(beforeSeq)
    // A stale cursor is a determinate answer about the page, not a permanent failure: the
    // recovery is to re-read from the top, which the button below offers.
    if (outcome.kind === 'refused' && outcome.code === 'history-cursor-stale') {
      setNote('这个游标已过期（会话在翻页期间前进过）——请重新从头读取。')
      return
    }
    if (outcome.kind === 'unknown') setNote('继续读取未完成（网络或超时）。')
    // Append the older page; the cursor and hasMore come from the newest answer.
    if (outcome.kind === 'read' && runState !== null && runState.kind === 'read') {
      setRunState({ ...outcome, runs: [...runState.runs, ...outcome.runs] })
    } else {
      setRunState(outcome)
    }
  })

  const readDetail = (runSeq: number) => guarded(`detail:${String(runSeq)}`, async () => {
    if (onReadDetail === undefined) return
    setDetail(await onReadDetail(runSeq))
  })

  const toggleSelection = (kind: 'skill' | 'plugin', ref: string) => guarded(`sel:${ref}`, async () => {
    const already = selected.some((entry) => entry.kind === kind && entry.ref === ref)
    const outcome = already
      ? await onClear?.(kind, ref)
      : await onSelect?.(kind, ref)
    if (outcome === undefined) return
    if (outcome.kind === 'unknown') setNote('选择超时了，请刷新核对。')
    else if (outcome.kind === 'refused') setNote(explainRefusal('选择没成功', outcome.code))
  })

  const readAnchors = () => guarded('anchors', async () => {
    if (onReadAnchors === undefined) return
    const outcome = await onReadAnchors()
    setAnchorState(outcome)
    if (outcome.kind === 'unknown') setNote('轮次列表读取超时，请重试。')
  })

  const locateAnchor = (runSeq: number) => guarded(`locate:${String(runSeq)}`, async () => {
    if (onLocateAnchor === undefined) return
    setLocatedAnchor(await onLocateAnchor(runSeq))
  })

  const exportArchiveTrajectory = () => {
    if (messages === undefined || messages.length < 2) return
    const exported = exportScrubbedTrajectoryJsonl([{
      sessionId: sessionId ?? 'current',
      preset: agentPreset ?? null,
      status: 'completed',
      messages: messages.map((m) => ({ role: m.role, content: m.text })),
    }])
    const blob = new Blob([exported.jsonl], { type: 'application/x-ndjson;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `sage-trajectory-${sessionId ?? 'current'}.jsonl`
    link.click()
    URL.revokeObjectURL(url)
    setExportedCount(exported.exportedCount)
    setNote(`已导出 ${String(exported.exportedCount)} 条脱敏对话轨迹。`)
  }

  return <section className="session-archive-section" aria-label="会话档案">
    <div className="session-drawer-body">
      <div className="archive-group">
        <div className="archive-head">
          <span>历史运行</span>
          <button type="button" className="text-button" aria-label="读取历史运行"
            disabled={busy !== null || onReadRuns === undefined} onClick={() => { void readRuns() }}>
            {busy === 'runs' ? '读取中…' : '读取历史运行'}
          </button>
        </div>
        {runState === null
          ? <p className="control-note">尚未读取——历史需要显式读取，不在此处断言有没有。</p>
          : runState.kind === 'read'
            ? (runState.runs.length === 0
              ? <p className="control-note" role="status">没有历史运行。</p>
              : <>
                <ul className="archive-runs">{runState.runs.map((run) => <li key={run.runSeq}>
                  <span className="control-item-text">运行 @{String(run.runSeq)}</span>
                  <span className="control-item-badge">{run.provider !== null && run.model !== null ? `${run.provider}/${run.model}` : '未记录请求头模型'}</span>
                  <span className="tool-result-note">{run.endReason ?? (run.endSeq === null ? '进行中' : '已结束')} · {String(run.messages)} 条</span>
                  <button type="button" className="text-button" aria-label={`展开详情 运行 @${String(run.runSeq)}`}
                    disabled={busy !== null || onReadDetail === undefined}
                    onClick={() => { void readDetail(run.runSeq) }}>展开详情</button>
                </li>)}</ul>
                {runState.hasMore
                  ? <button type="button" className="text-button" aria-label="加载更早运行"
                    disabled={busy !== null || runState.nextBeforeSeq === null || onMoreRuns === undefined}
                    onClick={() => { if (runState.nextBeforeSeq !== null) void moreRuns(runState.nextBeforeSeq) }}>加载更早运行</button>
                  : null}
              </>)
            : runState.kind === 'no-session'
              ? <p className="control-note" role="status">当前事项还没有会话。</p>
              : runState.kind === 'unknown'
                ? <p className="control-note" role="status">读取超时了，请重试。</p>
                : <p className="control-note" role="status" data-reason={runState.code}>历史运行没加载出来，请重试。</p>}
      </div>

      {detail !== null
        ? <div className="archive-group">
          <div className="archive-head"><span>运行详情</span></div>
          <RunDetailBody detail={detail} />
        </div>
        : null}

      <div className="archive-group">
        <div className="archive-head"><span>本次请求的技能与插件</span></div>
        <p className="control-note">选择只是随下一次发送携带的引用，不是启用，也不代表能力可用。</p>
        {selected.length === 0
          ? <p className="control-note" role="status">当前没有已选引用。</p>
          : <ul className="archive-selected">{selected.map((entry) => <li key={`${entry.kind}:${entry.ref}`}>
            <span className="control-item-text">{entry.kind === 'skill' ? '技能' : '插件'} · {entry.ref}</span>
            <button type="button" className="text-button" aria-label={`清除引用 ${entry.ref}`}
              disabled={busy !== null || onClear === undefined}
              onClick={() => { void toggleSelection(entry.kind, entry.ref) }}>清除</button>
          </li>)}</ul>}
      </div>

      {onReadAnchors !== undefined
        ? <div className="archive-group archive-anchors">
          <div className="archive-head">
            <span>轮次定位</span>
            <button type="button" className="text-button" aria-label="读取轮次列表"
              disabled={busy !== null} onClick={() => { void readAnchors() }}>
              {busy === 'anchors' ? '读取中…' : '读取轮次列表'}
            </button>
          </div>
          {anchorState === null
            ? <p className="control-note">按需读取可定位的轮次摘要。</p>
            : anchorState.kind === 'read'
              ? anchorState.anchors.length === 0
                ? <p className="control-note" role="status">当前尚无可定位轮次。</p>
                : <ul className="archive-runs">{anchorState.anchors.map((a) => <li key={a.runSeq}>
                  <span className="control-item-text">{a.turn === null ? `运行 @${String(a.runSeq)}` : `第 ${String(a.turn)} 轮`}</span>
                  {a.promptPreview !== null ? <span className="tool-result-note">{a.promptPreview}</span> : null}
                  {onLocateAnchor !== undefined
                    ? <button type="button" className="text-button" aria-label={`定位运行 ${String(a.runSeq)}`}
                      disabled={busy !== null} onClick={() => { void locateAnchor(a.runSeq) }}>定位</button>
                    : null}
                </li>)}</ul>
              : <p className="control-note" role="status">轮次列表暂时读不出来。</p>}
          {locatedAnchor !== null && locatedAnchor.kind === 'located'
            ? <p className="control-note" role="status">{`已定位到${locatedAnchor.turn === null ? `运行 @${String(locatedAnchor.runSeq)}` : `第 ${String(locatedAnchor.turn)} 轮`}${locatedAnchor.promptPreview === null ? '' : `：${locatedAnchor.promptPreview}`}`}</p>
            : null}
        </div>
        : null}

      {messages !== undefined && messages.length >= 2
        ? <div className="archive-group session-trajectory-export">
          <div className="archive-head">
            <span>脱敏轨迹导出</span>
            <button type="button" className="text-button" aria-label="导出脱敏轨迹"
              onClick={exportArchiveTrajectory}>导出脱敏轨迹</button>
          </div>
          {exportedCount !== null ? <p className="control-note" role="status">{`已下载 ${String(exportedCount)} 条脱敏消息轨迹。`}</p> : null}
        </div>
        : null}

      {note !== '' ? <p className="control-note" role="status">{note}</p> : null}
    </div>
  </section>
}

/** A12: 工具审计行的固定措辞。结论词只翻译，不推断「谁拒的」——策略自动拒与用户点拒在
 *  durable 事件上完全同形。 */
const AUDIT_STATE_LABEL: Readonly<Record<'ok' | 'failed' | 'pending', string>> = {
  ok: '成功',
  failed: '失败',
  pending: '未返回',
}

const AUDIT_APPROVAL_LABEL: Readonly<Record<'allowed-once' | 'rejected' | 'cancelled' | 'unavailable' | 'pending', string>> = {
  'allowed-once': '已允许一次',
  rejected: '已拒绝',
  cancelled: '已取消',
  unavailable: '无审批通道',
  pending: '待决定',
}

function RunDetailBody({ detail }: { readonly detail: DesktopRunDetail }): ReactNode {
  if (detail.kind === 'read') {
    return <>
      <p className="tool-result-note">运行 @{String(detail.runSeq)} · {detail.provider !== null && detail.model !== null ? `${detail.provider}/${detail.model}` : '未记录请求头模型'}
        {detail.retries === null ? '' : ` · 重试 ${String(detail.retries)} 次`}</p>
      {detail.errorCode !== null
        ? <p className="control-note" role="status">本轮失败（{detail.errorCode}）{detail.errorMessage === null ? '' : `：${detail.errorMessage}`}</p>
        : null}
      {detail.userTexts.length === 0
        ? <p className="control-note" role="status">该运行没有记录用户输入。</p>
        : <ol className="archive-user-texts">{detail.userTexts.map((text, index) => <li key={index}>{text}</li>)}</ol>}
      {detail.outputPreview !== null
        ? <pre className="archive-output">{detail.outputPreview}{detail.outputTruncated ? '\n…（已截断）' : ''}</pre>
        : null}
      {detail.clarifications.length === 0 ? null : <ul className="archive-clarifications">
        {detail.clarifications.map((item, index) => <li key={index}>
          <span className="control-item-text">{item.question}</span>
          <span className="tool-result-note">{item.answered ? `已回答：${item.selected.join('、') || item.custom || '（空）'}` : '未回答'}</span>
        </li>)}
      </ul>}
      <div className="archive-tool-audit" aria-label="工具调用审计">
        <p className="tool-result-note">工具调用审计{detail.toolAuditDropped > 0 ? ` · 较早 ${String(detail.toolAuditDropped)} 条未列出` : ''}</p>
        {detail.toolAudit.length === 0
          ? <p className="control-note">本轮没有记录工具调用。</p>
          : <ul className="archive-clarifications">
            {detail.toolAudit.map((entry) => <li key={entry.callId}>
              <span className="control-item-badge">{AUDIT_STATE_LABEL[entry.state]}</span>
              <span className="control-item-text">{entry.name}</span>
              <span className="tool-result-note">
                {entry.at === null ? '时间未记录' : new Date(entry.at).toTimeString().slice(0, 8)}
                {entry.approvalOutcome === null ? '' : ` · 审批：${AUDIT_APPROVAL_LABEL[entry.approvalOutcome]}`}
                {entry.approvalAmbiguous ? ' · 审批归因不唯一（同一调用有多条询问）' : ''}
                {entry.approvalAskedReason === null ? '' : ` · 询问原因：${entry.approvalAskedReason}`}
              </span>
              {entry.failureText === null ? null : <span className="tool-result-note">{entry.failureText}</span>}
            </li>)}
          </ul>}
      </div>
    </>
  }
  if (detail.kind === 'missing') return <p className="control-note" role="status" data-reason={detail.code}>该运行读不到。</p>
  if (detail.kind === 'no-session') return <p className="control-note" role="status">当前事项还没有会话。</p>
  if (detail.kind === 'unknown') return <p className="control-note" role="status">读取超时了，请重试。</p>
  return <p className="control-note" role="status" data-reason={detail.code}>详情没加载出来。</p>
}


const ATTACHMENT_STAGE_LABEL: Readonly<Record<DesktopAttachmentStage, string>> = {
  candidate: '候选',
  uploading: '上传中',
  stored: '已存储',
  sent: '已发送',
  failed: '失败',
  'source-changed': '源已变更',
  cancelled: '已取消',
}

function attachmentBytesLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** T7: one row's lazy thumbnail read. Main sniffs the image type from the sealed bytes, so a
 *  non-image item renders nothing extra and keeps its metadata row; an unreadable or unverifiable
 *  read keeps its named refusal visible instead of collapsing into an empty image. */
function MaterialThumb({ itemId, name }: {
  readonly itemId: string
  readonly name: string
}): ReactNode {
  const [outcome, setOutcome] = useState<Awaited<ReturnType<typeof fetchDesktopAttachmentThumbnail>> | null>(null)
  useEffect(() => {
    let alive = true
    void fetchDesktopAttachmentThumbnail(itemId).then((result) => {
      if (alive) setOutcome(result)
    })
    return () => { alive = false }
  }, [itemId])
  if (outcome === null) return null
  if (outcome.kind === 'read') {
    return <img className="attachment-thumb" src={`data:${outcome.item.mime};base64,${outcome.item.data}`} alt={name} />
  }
  // The store's own 'attachment-not-image' verdict is the image check itself — not a failure.
  if (outcome.kind === 'refused' && outcome.code === 'attachment-not-image') return null
  return <span className="attachment-thumb-note" role="status">{outcome.kind === 'refused' ? explainRefusal('预览不可用', outcome.code) : '预览不可用'}</span>
}

/** ADR-0459 (frame 05/13 资料 tab): the session's attachment roster, read-only. Picking,
 *  uploading and cancelling stay in the composer — this panel never grows a dead control. */
export function MaterialsSection({ attachments }: {
  readonly attachments?: DesktopAttachmentStatus
}): ReactNode {
  return <section className="materials-section" aria-label="资料">
    <div className="session-drawer-body">
      {attachments === undefined
        ? <p className="control-note" role="status">附件列表尚未读取。</p>
        : attachments.state !== 'read'
          ? <p className="control-note" role="status">附件列表不可用。</p>
          : attachments.items.length === 0
            ? <p className="control-note" role="status">本会话暂无附件。</p>
            : <ul className="archive-runs">{attachments.items.map((item) => <li key={item.itemId}>
              <MaterialThumb itemId={item.itemId} name={item.name} />
              <span className="control-item-text">{item.name}</span>
              <span className="control-item-badge">{attachmentBytesLabel(item.bytes)}</span>
              <span className="tool-result-note" {...(item.code === null ? {} : { 'data-reason': item.code })}>{ATTACHMENT_STAGE_LABEL[item.stage]}{item.stage === 'failed' && item.code !== null ? `：${describeReasonFamily(item.code)}` : ''}</span>
            </li>)}</ul>}
    </div>
  </section>
}

/** ADR-0459 (frame 13 编排 tab): the orchestration surface is a whole page (frame 21), so the
 *  rail tab is an honest entry card — it names the destination and offers the one real jump. */
export function OrchestrationSection({ onOpen }: {
  readonly onOpen?: () => void
}): ReactNode {
  return <section className="orchestration-section" aria-label="协作流程">
    <div className="session-drawer-body">
      <p className="control-note">在独立页面查看和编辑多专家协作步骤、运行记录和权限确认。</p>
      {onOpen !== undefined
        ? <button type="button" className="text-button" onClick={onOpen}>打开协作流程</button>
        : null}
    </div>
  </section>
}
