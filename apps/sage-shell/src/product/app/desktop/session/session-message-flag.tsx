import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { setDesktopMessageFlag } from './session-message-flags.js'
import { explainRefusal } from '../ui/reason-copy.js'

/**
 * A2-5 标为重要: the matter's flag projection is the only truth. Controls render only when the
 * store read succeeded (`messageFlags` present) and the row carries a real target ref — a missing
 * identity never degrades into a false "unflagged" state.
 */

export function MessageFlagBadge(): ReactNode {
  return <span className="message-flag-badge" aria-label="已标为重要">重要</span>
}

export function MessageFlagMenuItem({
  visible,
  flagged,
  onSelect,
}: {
  readonly visible: boolean
  readonly flagged: boolean
  readonly onSelect: () => void
}): ReactNode {
  if (!visible) return null
  return <button type="button" role="menuitem" onClick={onSelect}>{flagged ? '取消标为重要' : '标为重要'}</button>
}

export interface SessionMessageFlagControls {
  /** True only when the flag store projection was read for this matter. */
  readonly flagControls: boolean
  /** The assistant reply's flag state, keyed by the producing turn. */
  readonly assistantFlagged: boolean
  readonly userFlagProps: (index: number) => { readonly flagged?: boolean, readonly onToggleFlag?: () => Promise<string> }
  /** W8-B: the same props addressed by message ref — the turn stream's user parts carry the
   *  durable requestId, not a transcript index. */
  readonly userFlagPropsForRef: (ref: string | null) => { readonly flagged?: boolean, readonly onToggleFlag?: () => Promise<string> }
  readonly toggleAssistantFlag: () => void
}

export function useSessionMessageFlags({
  messageFlags,
  messageEditableRefs,
  assistantTurn,
  onChanged,
  onNote,
}: {
  readonly messageFlags: readonly string[] | undefined
  readonly messageEditableRefs: readonly (string | null)[] | undefined
  readonly assistantTurn: number | null
  readonly onChanged: (() => void) | undefined
  readonly onNote: (message: string) => void
}): SessionMessageFlagControls {
  const flaggedSet = useMemo(() => new Set(messageFlags ?? []), [messageFlags])
  const flagControls = messageFlags !== undefined

  const toggleUserFlag = (messageRef: string, currentlyFlagged: boolean): Promise<string> => {
    const action = currentlyFlagged ? 'unflag' : 'flag'
    return setDesktopMessageFlag(action, 'user-message', messageRef).then((outcome) => {
      if (outcome.kind === 'settled') {
        onChanged?.()
        return outcome.state === 'flagged' ? '已标为重要。' : '已取消重要标记。'
      }
      if (outcome.kind === 'refused') return explainRefusal('标记未受理', outcome.code)
      return '标记结果未知——请核对后重试，勿重复提交。'
    })
  }

  const assistantFlagKey = assistantTurn === null ? null : `a:${String(assistantTurn)}`
  const assistantFlagged = assistantFlagKey !== null && flaggedSet.has(assistantFlagKey)
  const toggleAssistantFlag = (): void => {
    if (assistantTurn === null) return
    const action = assistantFlagged ? 'unflag' : 'flag'
    void setDesktopMessageFlag(action, 'assistant-reply', String(assistantTurn)).then((outcome) => {
      if (outcome.kind === 'settled') {
        onChanged?.()
        onNote(outcome.state === 'flagged' ? '已标为重要。' : '已取消重要标记。')
      } else if (outcome.kind === 'refused') {
        onNote(explainRefusal('标记未受理', outcome.code))
      } else {
        onNote('标记结果未知——请核对后重试，勿重复提交。')
      }
    })
  }

  const userFlagPropsForRef = (ref: string | null): { readonly flagged?: boolean, readonly onToggleFlag?: () => Promise<string> } => {
    if (!flagControls || ref === null) return {}
    const flagged = flaggedSet.has(`u:${ref}`)
    return { flagged, onToggleFlag: () => toggleUserFlag(ref, flagged) }
  }
  const userFlagProps = (index: number): { readonly flagged?: boolean, readonly onToggleFlag?: () => Promise<string> } =>
    userFlagPropsForRef(messageEditableRefs?.[index] ?? null)

  return { flagControls, assistantFlagged, userFlagProps, userFlagPropsForRef, toggleAssistantFlag }
}
