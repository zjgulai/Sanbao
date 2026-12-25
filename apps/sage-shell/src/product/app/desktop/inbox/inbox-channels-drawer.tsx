import { useEffect, useRef, useState, type ReactNode } from 'react'

import type { Page } from '../desktop-home-content.js'
import { IconButton } from '../ui/button.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import type { InboxChannelEntry } from './inbox-directory.js'
import { InboxChannelsSection } from './inbox-channels-section.js'
import { InboxMessagesSection, type InboxMatterOption } from './inbox-messages-section.js'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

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
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return undefined
    const box = drawerRef.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusables = (): HTMLElement[] => box === null ? [] : Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE))
    ;(focusables()[0] ?? box)?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (event.defaultPrevented || isImeComposing(event)) return
        event.preventDefault()
        event.stopPropagation()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab' || box === null) return
      const items = focusables()
      if (items.length === 0) { event.preventDefault(); box.focus(); return }
      const first = items[0]!
      const last = items[items.length - 1]!
      const active = document.activeElement
      if (!box.contains(active)) { event.preventDefault(); first.focus(); return }
      if (event.shiftKey && (active === first || active === box)) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener?.isConnected === true) opener.focus()
    }
  }, [open])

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
