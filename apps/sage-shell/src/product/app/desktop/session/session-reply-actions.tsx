import { useEffect, useRef, useState, type ReactNode } from 'react'
import { isRecord } from '../../../../base/record.js'
import { createDesktopKnowledgeBase } from '../client/client.js'
import { postMemory } from '../settings/memory-directory.js'
import { Icon } from '../ui/icons.js'
import { SessionForkMenuItem } from './session-fork-menu-item.js'
import { MessageFlagMenuItem } from './session-message-flag.js'
import { submitDesktopFeedback, verifyDesktopFeedback } from './governance.js'
import type { SideChatLocalController } from './side-chat-local-state.js'
import { createDesktopSideChat } from './side-chats.js'
import { explainRefusal, recordRefusal } from '../ui/reason-copy.js'

async function resolveDefaultKnowledgeBaseId(): Promise<string | null> {
  try {
    const res = await fetch('/.sage/state', { cache: 'no-store' })
    if (res.ok) {
      const state: unknown = await res.json().catch(() => null)
      if (isRecord(state) && isRecord(state.knowledgeBases) && Array.isArray(state.knowledgeBases.bases)) {
        const first = state.knowledgeBases.bases.find(
          (item): item is { readonly baseId: string } => isRecord(item) && typeof item.baseId === 'string' && item.baseId !== '',
        )
        if (first !== undefined) return first.baseId
      }
    }
  } catch {
    // Fallback to creating a dedicated user knowledge base below.
  }
  const created = await createDesktopKnowledgeBase({ kind: 'base-create', name: '会话知识库', scope: 'user', workspaceRefs: [] })
  return created.ok ? created.baseId : null
}

function summarizeNoteTitle(text: string, matterRef?: string): string {
  const firstLine = text.split('\n').map((line) => line.replace(/^#+\s*/u, '').trim()).find((line) => line !== '') ?? ''
  if (firstLine !== '') return firstLine.slice(0, 60)
  return matterRef !== undefined && matterRef.trim() !== '' ? `任务结论 · ${matterRef.trim().slice(0, 20)}` : '会话结论'
}

/** W8-B: the settled reply's action row — copy / feedback / side-chat / more-menu — extracted
 *  so the flat transcript path and the turn-stream path render ONE implementation. Menu-open,
 *  note and feedback-request state stay with the view (the flag toggle writes the same note). */
export function SessionReplyActions({
  text, matterRef, sessionId, forkTurn, durationText = null,
  flagControls, assistantTurn, assistantFlagged, onToggleAssistantFlag,
  onSideChatChanged, onOpenSideChat, sideChatLocal, onSuggest, onRegenerate, defaultKnowledgeBaseId,
  menuOpen, onMenuOpenChange, note, onNote, feedbackRequestId, onFeedbackRequestId,
}: {
  readonly text: string
  readonly matterRef?: string
  readonly sessionId?: string | null
  /** The fork provenance's turn number — the durable turn when the stream knows it. */
  readonly forkTurn: number
  readonly durationText?: string | null
  readonly flagControls: boolean
  readonly assistantTurn: number | null
  readonly assistantFlagged: boolean
  readonly onToggleAssistantFlag: () => void
  readonly onSideChatChanged?: () => void
  readonly onOpenSideChat?: (opener?: HTMLElement) => void
  readonly sideChatLocal?: SideChatLocalController
  readonly onSuggest?: (text: string, forceAppend?: boolean) => void
  readonly onRegenerate?: () => void
  readonly defaultKnowledgeBaseId?: string | null
  readonly menuOpen: boolean
  readonly onMenuOpenChange: (open: boolean) => void
  readonly note: string
  readonly onNote: (note: string) => void
  readonly feedbackRequestId: string | null
  readonly onFeedbackRequestId: (requestId: string | null) => void
}): ReactNode {
  const sideChatBusy = sideChatLocal?.read().busyKey != null
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current) }, [])
  const triggerFollowUp = () => {
    const quoteText = `> 引用回复：${text.slice(0, 120)}\n\n请基于上述结论补充确定性核算与可执行交付物：`
    if (onSuggest !== undefined) onSuggest(quoteText, true)
    onNote('已将该条回复作为引用上下文填入输入框。')
  }
  const saveReplyToKnowledgeBase = () => {
    void (async () => {
      const targetBaseId = defaultKnowledgeBaseId !== undefined && defaultKnowledgeBaseId !== null && defaultKnowledgeBaseId.trim() !== ''
        ? defaultKnowledgeBaseId.trim()
        : await resolveDefaultKnowledgeBaseId()
      if (targetBaseId === null) {
        onNote(explainRefusal('写入知识库未完成', 'knowledge-store-unavailable'))
        return
      }
      const out = await createDesktopKnowledgeBase({
        kind: 'note-append',
        baseId: targetBaseId,
        title: summarizeNoteTitle(text, matterRef),
        content: text.trim().slice(0, 8000) || '会话回复记录',
      })
      onNote(out.ok ? '已写入知识库条目。' : explainRefusal('写入知识库未完成', out.code ?? 'knowledge-store-unavailable'))
    })()
  }
  const markCopied = () => {
    setCopied(true)
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => { setCopied(false); copyTimerRef.current = null }, 1800)
  }
  return <>
    <div className="reply-actions" role="group" aria-label="回复操作" data-solid-controls="true">
      <button type="button" className="icon-button" aria-label="复制回复"
        data-copy-state={copied ? 'copied' : undefined}
        onClick={() => {
          const writeText = typeof navigator !== 'undefined' ? navigator.clipboard?.writeText : undefined
          if (typeof writeText === 'function') {
            void writeText.call(navigator.clipboard, text).then(
              () => { markCopied(); onNote('已复制回复内容到剪贴板。') },
              () => onNote('回复复制入口已记录；剪贴板写入未授权。'),
            )
          } else {
            onNote('回复复制入口已记录；本环境未提供系统剪贴板写入接口。')
          }
        }}>
        {copied ? <span className="icon-button-text">✓ 已复制</span> : <><Icon name="copy" size={16} /><span className="icon-button-text">复制</span></>}
      </button>
      {onRegenerate === undefined ? null : (
        <button type="button" className="icon-button" aria-label="重新生成回复" onClick={onRegenerate}>
          <Icon name="refresh" size={16} /><span className="icon-button-text">重新生成</span>
        </button>
      )}
      <button type="button" className="icon-button" aria-label="侧边追问" title="侧边追问"
        onClick={(event) => {
          if (onOpenSideChat !== undefined) onOpenSideChat(event.currentTarget)
          else triggerFollowUp()
        }}>
        <Icon name="chat" size={16} /><span className="icon-button-text">追问</span>
      </button>
      <button type="button" className="icon-button" aria-label="存为成果" onClick={saveReplyToKnowledgeBase}>
        <Icon name="file" size={16} /><span className="icon-button-text">存为成果</span>
      </button>
      <button type="button" className="icon-button" aria-label="评价回复" title="评价回复"
        onClick={() => {
          void submitDesktopFeedback({ text: `评价回复：${text.slice(0, 120) || '空回复'}` }).then((outcome) => {
            if (outcome.kind === 'accepted') {
              onFeedbackRequestId(outcome.requestId)
              onNote('已记录你的评价，保存在本机。')
            } else {
              onNote('暂不能保存评价，请稍后重试。')
            }
          })
        }}><Icon name="chat" size={14} /></button>
      <button type="button" className="icon-button" aria-label="从回复新建侧聊" title="从回复新建侧聊"
        disabled={sideChatBusy}
        aria-disabled={sideChatBusy || undefined}
        onClick={(event) => {
          const opener = event.currentTarget
          if (sideChatLocal?.read().busyKey != null) return
          if (matterRef === undefined || matterRef.trim() === '') {
            onNote('请先选定一个任务，再新建侧聊。')
            return
          }
          sideChatLocal?.update(state => ({ ...state, busyKey: 'create' }))
          void createDesktopSideChat(matterRef).then((outcome) => {
            if (sideChatLocal !== undefined && !sideChatLocal.isCurrent()) {
              sideChatLocal.update(state => ({ ...state, note: outcome.kind === 'created' ? `已开侧聊 ${outcome.item.sideChatId}。` : outcome.kind === 'unknown' ? '开侧聊超时了，请刷新核对。' : explainRefusal('开侧聊没成功', outcome.code) }))
              return
            }
            if (outcome.kind === 'created') {
              onNote('已从当前回复新建侧聊。')
              onSideChatChanged?.()
              onOpenSideChat?.(opener)
            } else if (outcome.kind === 'unknown') {
              onNote('新建侧聊超时了，请刷新核对。')
            } else {
              onNote(explainRefusal('新建侧聊没成功', outcome.code))
            }
          }).finally(() => { sideChatLocal?.update(state => ({ ...state, busyKey: null })) })
        }}><Icon name="fork" size={14} /></button>
      <div className="reply-more-wrap">
        <button type="button" className="icon-button" aria-label="更多回复操作"
          aria-expanded={menuOpen}
          onClick={() => onMenuOpenChange(!menuOpen)}><span className="icon-button-text">更多</span><Icon name="more" size={16} /></button>
        {menuOpen
          ? <div className="small-menu reply-more-menu" role="menu" aria-label="更多回复操作菜单">
            <button type="button" role="menuitem" onClick={() => {
              onMenuOpenChange(false)
              void submitDesktopFeedback({ text: `反馈回复：${text.slice(0, 120) || '空回复'}` }).then((outcome) => {
                if (outcome.kind === 'accepted') {
                  onFeedbackRequestId(outcome.requestId)
                  onNote('已保存你的回复反馈，仅保存在本机。')
                } else if (outcome.kind === 'unavailable') {
                  onNote(explainRefusal('反馈未提交', outcome.code, '未提交任何内容。'))
                } else if (outcome.kind === 'unknown') {
                  onFeedbackRequestId(outcome.requestId)
                  recordRefusal('反馈提交结果未知', outcome.code); onNote('反馈提交结果未知，请核对回执，勿重复提交。')
                } else {
                  onNote(explainRefusal('提交反馈没成功', outcome.code))
                }
              })
            }}>反馈此回复</button>
            <button type="button" role="menuitem" aria-label="引用此回复追问" onClick={() => {
              onMenuOpenChange(false)
              triggerFollowUp()
            }}>引用此回复追问</button>
            <button type="button" role="menuitem" aria-label="存为知识卡" onClick={() => {
              onMenuOpenChange(false)
              const dreamCmd = `/dream ${text.slice(0, 120)}`
              if (onSuggest !== undefined) onSuggest(dreamCmd, true)
              onNote('已把这条回复带入知识卡整理草稿。')
            }}>存为知识卡</button>
            <button type="button" role="menuitem" aria-label="写入知识库条目" onClick={() => {
              onMenuOpenChange(false)
              saveReplyToKnowledgeBase()
            }}>写入知识库条目</button>
            <button type="button" role="menuitem" aria-label="固定到个人记忆" onClick={() => {
              onMenuOpenChange(false)
              const content = text.replace(/\s+/gu, ' ').trim().slice(0, 480)
              if (content === '') {
                onNote('回复内容为空，未写入个人记忆。')
                return
              }
              void postMemory({ action: 'item-create', category: 'lessons', content }).then((out) => {
                onNote(out.state === 'saved' ? '已固定到个人记忆。' : explainRefusal('固定记忆未完成', out.code ?? 'memory-store-unavailable'))
              }).catch(() => {
                onNote('固定记忆请求失败，请稍后重试。')
              })
            }}>固定到个人记忆</button>
            {onOpenSideChat !== undefined
              ? <button type="button" role="menuitem" aria-label="打开侧聊" onClick={(event) => {
                const opener = event.currentTarget.closest('.reply-more-wrap')?.querySelector<HTMLElement>('button[aria-label="更多回复操作"]')
                onMenuOpenChange(false)
                onOpenSideChat(opener ?? undefined)
              }}>侧聊</button>
              : null}
            <MessageFlagMenuItem visible={flagControls && assistantTurn !== null} flagged={assistantFlagged} onSelect={() => {
              onMenuOpenChange(false)
              onToggleAssistantFlag()
            }} />
            <SessionForkMenuItem sessionId={sessionId} turn={forkTurn} text={text} onNote={onNote} onClose={() => onMenuOpenChange(false)} />
          </div>
          : null}
      </div>
      {durationText !== null && durationText.trim() !== ''
        ? <span className="reply-tail-elapsed">{durationText}</span>
        : null}
    </div>
    {note !== '' ? <p className="control-note" role="status">{note}
      {feedbackRequestId !== null
        ? <button type="button" className="text-button" aria-label="核对反馈回执" onClick={() => {
          void verifyDesktopFeedback(feedbackRequestId).then((v) => {
            if (v.kind === 'accepted') onNote('反馈已保存，保存在本机。')
            else if (v.kind === 'refused') onNote(explainRefusal('核对反馈没成功', v.code))
            else onNote(v.kind === 'unavailable' ? explainRefusal('暂时查不到反馈记录', v.code) : '没查到反馈结果，请稍后重试。')
          })
        }}>核对反馈回执</button>
        : null}
    </p> : null}
  </>
}
