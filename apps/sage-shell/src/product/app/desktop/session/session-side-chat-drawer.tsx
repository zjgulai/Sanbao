import type { ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { SideChatsSection } from './session-rail-sections.js'
import type { DesktopSideChats } from './session.js'

/**
 * CUX-07 (ADR-0585 §6 #14 / Figma 653:2 ?panel=side-chat): overlay drawer inside ArtifactRail
 * so side-chats remain reachable without consuming one of the 6 right-rail tabs.
 */

export interface SessionSideChatDrawerProps {
  readonly open: boolean
  readonly sideChats: DesktopSideChats
  readonly matterRef?: string
  readonly onClose?: () => void
  readonly onChanged?: () => void
}

export function SessionSideChatDrawer({
  open,
  sideChats,
  matterRef,
  onClose,
  onChanged,
}: SessionSideChatDrawerProps): ReactNode {
  if (!open) return null

  return <div className="sage-side-chat-drawer"
    role="dialog"
    aria-modal="false"
    aria-label="侧聊抽屉"
    data-panel="side-chat">
    <header className="sage-chat-card-head">
      <strong><Icon name="chat" size={14} /> 侧聊</strong>
      {onClose === undefined
        ? null
        : <button type="button" className="icon-button" aria-label="关闭侧聊抽屉" onClick={onClose}>
          <Icon name="close" size={14} />
        </button>}
    </header>
    <SideChatsSection
      sideChats={sideChats}
      {...(matterRef === undefined ? {} : { matterRef })}
      {...(onChanged === undefined ? {} : { onChanged })} />
  </div>
}
