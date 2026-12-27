import { useRef, useState, type ReactNode } from 'react'

import type { Page } from '../desktop-home-content.js'
import { useAtelierFocusTrap } from '../ui/atelier-a11y-hooks.js'
import { IconButton } from '../ui/button.js'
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

/** SUI-03 (ADR-0589) + Wave U2: 400px docked right-edge drawer over shared 24% scrim. */
export function InboxChannelsDrawer({
  open,
  onClose,
  onNavigate,
  matters = [],
  messagesSlot,
  channelsSlot,
}: InboxChannelsDrawerProps): ReactNode {
  const [channels, setChannels] = useState<readonly InboxChannelEntry[]>([])
  const drawerRef = useRef<HTMLElement | null>(null)

  useAtelierFocusTrap({
    open,
    containerRef: drawerRef,
    onClose,
  })

  if (!open) return null

  return (
    <>
      <div className="sage-drawer-scrim" aria-hidden="true" onClick={onClose} />
      <section
        ref={drawerRef}
        className="inbox-channels-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="收件渠道接入"
        tabIndex={-1}
      >
        <div className="inbox-channels-drawer-head">
          <div>
            <div className="sg-card-header-text">
              <h2>渠道接入与外部消息</h2>
              <span className="sage-tone-badge" data-tone={channels.length > 0 ? 'success' : 'brand'}>
                {channels.length > 0 ? `已连接 ${String(channels.length)} 个渠道` : '尚未接入外部渠道'}
              </span>
            </div>
            <p className="page-note">支持飞书与企业微信外部消息接入及本地文件夹投递；高危动作统一进入收件待办确认。</p>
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
      </section>
    </>
  )
}
