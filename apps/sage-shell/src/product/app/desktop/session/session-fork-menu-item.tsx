import { type ReactNode } from 'react'

import { forkDesktopDraft } from '../lifecycle-actions.js'
import { explainRefusal } from '../ui/reason-copy.js'

/** R7: 「从这条消息新建任务」——the reply menu's fork entry.
 *
 *  The fork source rides the draft creation itself (`POST /.sage/draft/create` with
 *  `forkSource{sessionId,turn}`), so the created matter names its origin. A matter ref is never
 *  substituted for the session id: the custody layer writes that value into the new matter's
 *  scope text, and a wrong id there is a false provenance claim.
 *
 *  Extracted because `session-view.tsx` sits at the 800-line ceiling (ADR-0429 D68/D69), the same
 *  reason `delivery-acceptance-card.tsx` is its own file. */

export function SessionForkMenuItem({ sessionId, turn, text, onNote, onClose }: {
  readonly sessionId: string | null | undefined
  readonly turn: number
  readonly text: string
  readonly onNote: (note: string) => void
  readonly onClose: () => void
}): ReactNode {
  return <button type="button" role="menuitem" aria-label="从这条消息新建任务" onClick={() => {
    onClose()
    if (sessionId === undefined || sessionId === null || sessionId === '') {
      onNote('新建任务需要会话标识；当前会话还没有。')
      return
    }
    void forkDesktopDraft(text, { sessionId, turn }).then((outcome) => {
      onNote(outcome.ok
        ? `已新建任务草稿 ${outcome.draftId ?? ''}（来源：会话 ${sessionId} 第 ${turn} 轮）。`
        : explainRefusal('新建任务未完成', outcome.code ?? 'draft-unavailable'))
    })
  }}>从这条消息新建任务 <kbd className="search-page-kbd">⌘⇧F</kbd></button>
}
