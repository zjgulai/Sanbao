import { useEffect, useRef, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { SideChatsSection } from './session-rail-sections.js'
import type { SideChatLocalController } from './side-chat-local-state.js'
import type { DesktopSideChats } from './session.js'

/**
 * CUX-07 (ADR-0585 §6 #14 / Figma 653:2 ?panel=side-chat): overlay drawer inside ArtifactRail
 * so side-chats remain reachable without consuming one of the 6 right-rail tabs.
 */

export interface SessionSideChatDrawerProps {
  readonly open: boolean
  readonly sideChats: DesktopSideChats
  readonly matterRef?: string
  readonly quotedExcerpt?: string | null
  readonly onAdoptToMain?: (text: string) => void
  readonly onPromoteToTask?: (summary: string) => void | Promise<void>
  readonly onClose?: () => void
  readonly onChanged?: () => void
  readonly localState?: SideChatLocalController
  readonly openTick?: number
}

export function SessionSideChatDrawer({
  open,
  sideChats,
  matterRef,
  quotedExcerpt,
  onAdoptToMain,
  onPromoteToTask,
  onClose,
  onChanged,
  localState,
  openTick = 0,
}: SessionSideChatDrawerProps): ReactNode {
  const drawer = useRef<HTMLElement>(null)
  useEffect(() => {
    if (open) drawer.current?.querySelector<HTMLElement>('input, button')?.focus()
  }, [open, openTick])
  useEffect(() => {
    if (!open || onClose === undefined || typeof document === 'undefined') return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isImeComposing(event) && event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])
  if (!open) return null

  const handlePromote = (): void => {
    const viewed = localState?.read().viewed
    const latestMessage = viewed?.messages.at(-1)?.text?.trim()
    const excerpt = quotedExcerpt?.trim()
    const carriedSummary = (latestMessage !== undefined && latestMessage !== ''
      ? latestMessage
      : excerpt !== undefined && excerpt !== ''
        ? excerpt
        : '由侧边追问转入的独立任务').slice(0, 600)
    void onPromoteToTask?.(carriedSummary)
  }

  return <section className="sage-side-chat-drawer side-chat-atelier-drawer"
      ref={drawer}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape' && !event.defaultPrevented && onClose !== undefined) {
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label="侧聊抽屉"
      data-panel="side-chat">
      <header className="sage-chat-card-head">
        <strong><Icon name="chat" size={14} /> 侧边追问</strong>
        <span className="side-chat-head-actions">
          <button
            type="button"
            className="text-button side-chat-promote-btn"
            data-action="promote-side-chat"
            aria-label="转为独立任务"
            title="将当前侧边追问转为独立任务"
            onClick={handlePromote}
          >
            转为独立任务 ↗
          </button>
          {onClose === undefined
            ? null
            : <button type="button" className="icon-button" aria-label="关闭侧聊抽屉" title="关闭侧聊抽屉" onClick={onClose}>
              <Icon name="close" size={14} />
            </button>}
        </span>
      </header>
      <p className="control-note">独立支线上下文 · 不污染主任务记录</p>
      {quotedExcerpt !== undefined && quotedExcerpt !== null && quotedExcerpt.trim() !== ''
        ? <blockquote className="side-chat-quote side-chat-quote-s3" data-sidechat-quote="true">
          <strong>引用上下文</strong>
          <span>{quotedExcerpt}</span>
        </blockquote>
        : null}
      <SideChatsSection
        sideChats={sideChats}
        {...(localState === undefined ? {} : { localState })}
        {...(matterRef === undefined ? {} : { matterRef })}
        {...(onAdoptToMain === undefined ? {} : { onAdoptToMain })}
        {...(onChanged === undefined ? {} : { onChanged })} />
    </section>
}
