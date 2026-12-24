import { useEffect, useRef, useState } from 'react'
import type { DesktopSideChatMessage } from './side-chats.js'

interface SideChatLocalState {
  readonly note: string
  readonly noteReason?: string | null
  readonly busyKey: string | null
  readonly drafts: Readonly<Record<string, string>>
  readonly edits: Readonly<Record<string, number>>
  readonly readSeq: number
  readonly viewed: {
    readonly sideChatId: string
    readonly execution: 'idle' | 'executing' | 'not-read'
    readonly messages: readonly DesktopSideChatMessage[]
  } | null
}

export interface SideChatLocalController {
  readonly read: () => SideChatLocalState
  readonly update: (change: (state: SideChatLocalState) => SideChatLocalState) => void
  readonly isCurrent: () => boolean
}

const emptyState = (): SideChatLocalState => ({ note: '', noteReason: null, busyKey: null, drafts: {}, edits: {}, readSeq: 0, viewed: null })

export function useSideChatLocalState(matterRef: string | undefined): SideChatLocalController {
  // shortcut: drafts live only for this view lifetime; persistent drafts require a separate data contract.
  const buckets = useRef(new Map<string | undefined, SideChatLocalState>())
  const currentMatter = useRef(matterRef)
  currentMatter.current = matterRef
  const alive = useRef(true)
  const [, refresh] = useState(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const read = () => buckets.current.get(matterRef) ?? emptyState()
  const isCurrent = () => alive.current && currentMatter.current === matterRef
  return {
    read,
    isCurrent,
    update: (change) => {
      if (!alive.current) return
      buckets.current.set(matterRef, change(read()))
      if (isCurrent()) refresh(value => value + 1)
    },
  }
}
