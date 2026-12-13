import { useState, type ReactNode } from 'react'

import type { Page } from '../desktop-home-content.js'
import { IconButton } from '../ui/button.js'
import { Modal } from '../ui/dialog.js'
import type { InboxChannelEntry } from './inbox-directory.js'
import { InboxChannelsSection } from './inbox-channels-section.js'
import { InboxMessagesSection, type InboxMatterOption } from './inbox-messages-section.js'

export interface InboxChannelsDrawerProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly onNavigate?: (page: Page) => void
  readonly matters?: readonly InboxMatterOption[]
  readonly messagesSlot?: ReactNode
  readonly channelsSlot?: ReactNode
}

/** SUI-03 (ADR-0589): hosts channel setup and inbound-message triage inside a focus-trapped drawer. */
export function InboxChannelsDrawer({
  open,
  onClose,
  onNavigate,
  matters = [],
  messagesSlot,
  channelsSlot,
}: InboxChannelsDrawerProps): ReactNode {
  const [channels, setChannels] = useState<readonly InboxChannelEntry[]>([])
  if (!open) return null

  return (
    <Modal
      label="收件渠道接入"
      className="inbox-channels-drawer"
      onClose={onClose}
      closeOnEsc={true}
      closeOnBackdrop={true}
      restoreFocus={true}
    >
      <div className="inbox-channels-drawer-head">
        <div>
          <h2>渠道接入与外部消息</h2>
          <p className="page-note">支持飞书与企业微信外部消息接入；高危动作统一进入收件待办确认。</p>
        </div>
        <IconButton icon="close" label="关闭渠道接入" onClick={onClose} />
      </div>
      <div className="inbox-channels-drawer-body">
        {messagesSlot ?? (
          <InboxMessagesSection
            matters={matters}
            channels={channels}
            {...(onNavigate === undefined ? {} : { onNavigate })}
            onCloseDrawer={onClose}
          />
        )}
        {channelsSlot ?? <InboxChannelsSection onChannelsChange={setChannels} />}
      </div>
    </Modal>
  )
}
