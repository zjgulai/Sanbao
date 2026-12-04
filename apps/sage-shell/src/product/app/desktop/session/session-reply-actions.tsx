import type { ReactNode } from 'react'
import { Icon } from '../ui/icons.js'
import { SessionForkMenuItem } from './session-fork-menu-item.js'
import { MessageFlagMenuItem } from './session-message-flag.js'
import { submitDesktopFeedback, verifyDesktopFeedback } from './governance.js'
import { createDesktopSideChat } from './side-chats.js'
import { explainRefusal, recordRefusal } from '../ui/reason-copy.js'

/** W8-B: the settled reply's action row — copy / feedback / side-chat / more-menu — extracted
 *  so the flat transcript path and the turn-stream path render ONE implementation. Menu-open,
 *  note and feedback-request state stay with the view (the flag toggle writes the same note). */
export function SessionReplyActions({
  text, matterRef, sessionId, forkTurn,
  flagControls, assistantTurn, assistantFlagged, onToggleAssistantFlag,
  onSideChatChanged, onOpenSideChat, onSuggest,
  menuOpen, onMenuOpenChange, note, onNote, feedbackRequestId, onFeedbackRequestId,
}: {
  readonly text: string
  readonly matterRef?: string
  readonly sessionId?: string | null
  /** The fork provenance's turn number — the durable turn when the stream knows it. */
  readonly forkTurn: number
  readonly flagControls: boolean
  readonly assistantTurn: number | null
  readonly assistantFlagged: boolean
  readonly onToggleAssistantFlag: () => void
  readonly onSideChatChanged?: () => void
  readonly onOpenSideChat?: () => void
  readonly onSuggest?: (text: string, forceAppend?: boolean) => void
  readonly menuOpen: boolean
  readonly onMenuOpenChange: (open: boolean) => void
  readonly note: string
  readonly onNote: (note: string) => void
  readonly feedbackRequestId: string | null
  readonly onFeedbackRequestId: (requestId: string | null) => void
}): ReactNode {
  return <>
    <div className="reply-actions" role="group" aria-label="回复操作">
      <button type="button" className="icon-button" aria-label="复制回复"
        onClick={() => {
          const writeText = typeof navigator !== 'undefined' ? navigator.clipboard?.writeText : undefined
          if (typeof writeText === 'function') {
            void writeText.call(navigator.clipboard, text).then(
              () => onNote('已复制回复内容到剪贴板。'),
              () => onNote('回复复制入口已记录；剪贴板写入未授权。'),
            )
          } else {
            onNote('回复复制入口已记录；本环境未提供系统剪贴板写入接口。')
          }
        }}><Icon name="copy" size={16} /><span className="icon-button-text">复制</span></button>
      <button type="button" className="icon-button" aria-label="评价回复"
        onClick={() => {
          void submitDesktopFeedback({ text: `评价回复：${text.slice(0, 120) || '空回复'}` }).then((outcome) => {
            if (outcome.kind === 'accepted') {
              onFeedbackRequestId(outcome.requestId)
              onNote('已记录你的评价，保存在本机。')
            } else {
              onNote('暂不能保存评价，请稍后重试。')
            }
          })
        }}><Icon name="chat" size={16} /><span className="icon-button-text">评价</span></button>
      <button type="button" className="icon-button" aria-label="从回复新建侧聊"
        onClick={() => {
          if (matterRef === undefined || matterRef.trim() === '') {
            onNote('请先选定一个任务，再新建侧聊。')
            return
          }
          void createDesktopSideChat(matterRef).then((outcome) => {
            if (outcome.kind === 'created') {
              onNote('已从当前回复新建侧聊。')
              onSideChatChanged?.()
              onOpenSideChat?.()
            } else if (outcome.kind === 'unknown') {
              onNote('新建侧聊超时了，请刷新核对。')
            } else {
              onNote(explainRefusal('新建侧聊没成功', outcome.code))
            }
          })
        }}><Icon name="fork" size={16} /></button>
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
              const quoteText = `> 引用回复：${text.slice(0, 120)}\n\n请基于上述结论补充确定性核算与可执行交付物：`
              if (onSuggest !== undefined) onSuggest(quoteText, true)
              onNote('已将该条回复作为引用上下文填入输入框。')
            }}>引用此回复追问</button>
            <button type="button" role="menuitem" aria-label="存为知识卡" onClick={() => {
              onMenuOpenChange(false)
              const dreamCmd = `/dream ${text.slice(0, 120)}`
              if (onSuggest !== undefined) onSuggest(dreamCmd, true)
              onNote('已把这条回复带入知识卡整理草稿。')
            }}>存为知识卡</button>
            {onOpenSideChat !== undefined
              ? <button type="button" role="menuitem" aria-label="打开侧聊" onClick={() => {
                onMenuOpenChange(false)
                onOpenSideChat()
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
