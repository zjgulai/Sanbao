/**
 * Remote IM command dispatcher for authorized `platform` inbox channels (`/status`, `/stop`).
 *
 * Security invariants:
 * - Only processes messages arriving on `channel.source === 'platform' && channel.status === 'active'`.
 * - Commands execute local runtime status inspection or active-turn cancellation without bypassing
 *   human confirmations for any external write action.
 */
import type { InboxChannelRecord } from './inbox-channel-store.js'
import type { InboxInboundMessage } from './inbox-poller.js'

const REMOTE_COMMAND_RE = /^\/(status|stop)(?:\s+([A-Za-z0-9:_-]{1,128}))?\s*$/iu

export interface InboxRemoteCommandMatch {
  readonly command: 'status' | 'stop'
  readonly target?: string
}

export interface InboxRemoteCommandHandlers {
  readonly readStatusSummary?: () => Promise<string> | string
  readonly stopActiveSession?: (target?: string) => Promise<{ readonly stopped: boolean; readonly summary: string }>
}

export interface InboxRemoteCommandOutcome {
  readonly handled: boolean
  readonly command?: 'status' | 'stop'
  readonly replyText?: string
}

let activeRemoteHandlers: InboxRemoteCommandHandlers = {}

export function registerInboxRemoteCommandHandlers(handlers: InboxRemoteCommandHandlers): void {
  activeRemoteHandlers = handlers
}

export function clearInboxRemoteCommandHandlers(): void {
  activeRemoteHandlers = {}
}

export function parseInboxRemoteCommand(text: string): InboxRemoteCommandMatch | null {
  const match = REMOTE_COMMAND_RE.exec(text.trim())
  if (match === null) return null
  const command = match[1]!.toLowerCase() as 'status' | 'stop'
  const target = match[2]?.trim()
  return {
    command,
    ...(target === undefined || target === '' ? {} : { target }),
  }
}

export async function handleInboxRemoteCommand(input: {
  readonly channel: InboxChannelRecord
  readonly message: InboxInboundMessage
  readonly handlers?: InboxRemoteCommandHandlers
}): Promise<InboxRemoteCommandOutcome> {
  if (input.channel.source !== 'platform' || input.channel.status !== 'active') {
    return { handled: false }
  }
  const parsed = parseInboxRemoteCommand(input.message.text)
  if (parsed === null) return { handled: false }

  const handlers = input.handlers ?? activeRemoteHandlers
  if (parsed.command === 'status') {
    if (handlers.readStatusSummary !== undefined) {
      try {
        const summary = (await handlers.readStatusSummary()).trim()
        return {
          handled: true,
          command: 'status',
          replyText: summary === '' ? 'Sage 当前处于空闲就绪状态，暂无运行中任务。' : summary,
        }
      } catch {
        return { handled: true, command: 'status', replyText: '读取当前任务状态失败，请稍后重试。' }
      }
    }
    return {
      handled: true,
      command: 'status',
      replyText: 'Sage 桌面端在线，当前未检测到正在运行的会话任务。',
    }
  }

  if (handlers.stopActiveSession !== undefined) {
    try {
      const outcome = await handlers.stopActiveSession(parsed.target)
      return {
        handled: true,
        command: 'stop',
        replyText: outcome.summary,
      }
    } catch {
      return { handled: true, command: 'stop', replyText: '发送停止指令失败，请在桌面端确认任务状态。' }
    }
  }
  return {
    handled: true,
    command: 'stop',
    replyText: '当前没有正在运行的活跃会话可停止。',
  }
}
