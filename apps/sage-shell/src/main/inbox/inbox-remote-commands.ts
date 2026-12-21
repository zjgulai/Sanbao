/**
 * Remote IM command dispatcher for authorized `platform` inbox channels
 * (`/status`, `/stop`, `/matters`, `/approve`, `/reject`).
 *
 * Security invariants:
 * - Only processes messages arriving on `channel.source === 'platform' && channel.status === 'active'`.
 * - Every command requires a VERIFIED sender: the provider that read the message off an
 *   authenticated official API / WebSocket peer / body-bound signature stamped it
 *   (`im-sender-evidence`). A parsed sender name, a group nickname or a dropped file is never
 *   enough — display text is attacker-chosen.
 * - `/approve` and `/reject` additionally require the verified principal to be an authorized
 *   approver supplied by the caller, and they only ever consume a single-use, expiring,
 *   principal-bound token. Without both, remote approval is impossible (fail closed).
 * - Commands execute local runtime status inspection or active-turn cancellation without bypassing
 *   human confirmations for any external write action.
 */
import type { InboxChannelRecord } from './inbox-channel-store.js'
import type { InboxInboundMessage } from './inbox-poller.js'
import { verifiedImSenderOf, type VerifiedImSender } from './im-sender-evidence.js'
import type { RemoteApprovalOutcomeVerb } from './remote-approval-types.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'

const REMOTE_COMMAND_RE = /^\/(status|stop|matters|approve|reject)(?:\s+([A-Za-z0-9:._-]{1,256}))?\s*$/iu

export type InboxRemoteCommand = 'status' | 'stop' | 'matters' | 'approve' | 'reject'

export interface InboxRemoteCommandMatch {
  readonly command: InboxRemoteCommand
  readonly target?: string
}

export interface InboxRemoteApprovalItem {
  readonly requestId: string
  readonly matterRef: string
  readonly toolName: string
  readonly reason: string | null
  /** Stable digest of what is being approved. The consumer recomputes it, so a card that was
   *  re-raised with a different tool/diff invalidates the token issued against the old one. */
  readonly fingerprint: string
}

export interface InboxRemoteApprovalPorts {
  /** Only principals the user explicitly armed may approve. Absent means nobody. */
  readonly isAuthorizedApprover?: (sender: VerifiedImSender) => boolean
  readonly listPending?: (sender: VerifiedImSender) => Promise<readonly InboxRemoteApprovalItem[]> | readonly InboxRemoteApprovalItem[]
  /** The token binds (channel, principal, matter, request, fingerprint|outcome) and expires. */
  readonly issueToken?: (
    sender: VerifiedImSender,
    item: InboxRemoteApprovalItem,
    outcome: RemoteApprovalOutcomeVerb,
  ) => Promise<string | null> | string | null
  /** Returns the live pending item only for a valid, unexpired, unconsumed token whose embedded
   *  outcome matches the command verb — a `/reject` code can never answer `/approve`. */
  readonly consumeToken?: (
    token: string,
    sender: VerifiedImSender,
    outcome: RemoteApprovalOutcomeVerb,
  ) => Promise<InboxRemoteApprovalItem | null> | InboxRemoteApprovalItem | null
  readonly answer?: (input: {
    readonly matterRef: string
    readonly requestId: string
    readonly outcome: RemoteApprovalOutcomeVerb
    readonly approvedVia: 'remote-im'
    readonly sender: VerifiedImSender
  }) => Promise<{ readonly ok: boolean; readonly code?: string }> | { readonly ok: boolean; readonly code?: string }
}

export interface InboxRemoteCommandHandlers {
  readonly readStatusSummary?: () => Promise<string> | string
  readonly stopActiveSession?: (target?: string) => Promise<{ readonly stopped: boolean; readonly summary: string }>
  readonly approvals?: InboxRemoteApprovalPorts
}

export interface InboxRemoteCommandOutcome {
  readonly handled: boolean
  readonly command?: InboxRemoteCommand
  readonly replyText?: string
}

let activeRemoteHandlers: InboxRemoteCommandHandlers = {}

export function registerInboxRemoteCommandHandlers(handlers: InboxRemoteCommandHandlers): void {
  activeRemoteHandlers = handlers
}

export function clearInboxRemoteCommandHandlers(): void {
  activeRemoteHandlers = {}
}

/** Layers per-connection handlers over the registered production ones without dropping either.
 *  `main-domain-wiring` registers `/status` and `/stop`; the inbox wiring adds remote approval. */
export function withInboxRemoteCommandHandlers(extra: InboxRemoteCommandHandlers): InboxRemoteCommandHandlers {
  return { ...activeRemoteHandlers, ...extra }
}

export function parseInboxRemoteCommand(text: string): InboxRemoteCommandMatch | null {
  const match = REMOTE_COMMAND_RE.exec(text.trim())
  if (match === null) return null
  const command = match[1]!.toLowerCase() as InboxRemoteCommand
  const target = match[2]?.trim()
  return {
    command,
    ...(target === undefined || target === '' ? {} : { target }),
  }
}

const MAX_REMOTE_APPROVAL_ITEMS = 5

function refusal(command: InboxRemoteCommand, replyText: string): InboxRemoteCommandOutcome {
  return { handled: true, command, replyText }
}

/** `/matters` arms the human, `/approve`+`/reject` spend one code. Nothing here decides the
 *  outcome itself — it only trades a bound, single-use code for the existing approval port, which
 *  stays the single writer of the approval record. */
async function handleApprovalCommand(
  parsed: InboxRemoteCommandMatch,
  sender: VerifiedImSender,
  handlers: InboxRemoteCommandHandlers,
): Promise<InboxRemoteCommandOutcome> {
  const ports = handlers.approvals
  // Fail closed twice over: no approval wiring at all, and no principal the user armed.
  if (ports === undefined || ports.isAuthorizedApprover === undefined || ports.isAuthorizedApprover(sender) !== true) {
    return refusal(parsed.command, '该发信人未被授权远程审批，请在桌面端确认。')
  }

  if (parsed.command === 'matters') {
    if (ports.listPending === undefined || ports.issueToken === undefined) {
      return refusal('matters', '远程审批未开启，请在桌面端处理待授权操作。')
    }
    let items: readonly InboxRemoteApprovalItem[]
    try {
      items = await ports.listPending(sender)
    } catch {
      return refusal('matters', '读取待审批请求失败，请稍后重试。')
    }
    if (items.length === 0) return refusal('matters', '当前没有待审批请求。')
    const lines: string[] = []
    for (let index = 0; index < Math.min(items.length, MAX_REMOTE_APPROVAL_ITEMS); index += 1) {
      const item = items[index]!
      const head = `${String(index + 1)}. ${item.toolName}${item.reason === null || item.reason === '' ? '' : ` — ${item.reason}`}`
      const allow = await ports.issueToken!(sender, item, 'allowed-once')
      const deny = await ports.issueToken!(sender, item, 'rejected')
      lines.push(allow === null || deny === null
        ? `${head}\n   审批码已达上限，请在桌面端处理。`
        : `${head}\n   允许本次: /approve ${allow}\n   拒绝: /reject ${deny}`)
    }
    const extra = items.length > MAX_REMOTE_APPROVAL_ITEMS
      ? `\n（另有 ${String(items.length - MAX_REMOTE_APPROVAL_ITEMS)} 项未列出，请在桌面端处理。）`
      : ''
    return {
      handled: true,
      command: 'matters',
      replyText: `待审批（15 分钟内单次有效）：\n${lines.join('\n')}${extra}`,
    }
  }

  const outcome: RemoteApprovalOutcomeVerb = parsed.command === 'approve' ? 'allowed-once' : 'rejected'
  const token = parsed.target ?? ''
  if (token === '' || ports.consumeToken === undefined || ports.answer === undefined) {
    return refusal(parsed.command, '缺少有效的审批码，请先发送 /matters。')
  }
  const item = await ports.consumeToken(token, sender, outcome)
  if (item === null) {
    return refusal(parsed.command, '审批码无效、已过期或已使用，请重新发送 /matters。')
  }
  let answer: { readonly ok: boolean; readonly code?: string }
  try {
    answer = await ports.answer({
      matterRef: item.matterRef,
      requestId: item.requestId,
      outcome,
      approvedVia: 'remote-im',
      sender,
    })
  } catch {
    return refusal(parsed.command, '写入审批结果失败，请在桌面端确认。')
  }
  if (!answer.ok) return refusal(parsed.command, `审批未被接受（${answer.code ?? 'unknown'}），请在桌面端确认。`)
  return {
    handled: true,
    command: parsed.command,
    replyText: outcome === 'allowed-once'
      ? `已允许本次 ${item.toolName}。`
      : `已拒绝 ${item.toolName}。`,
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

  // Nothing on a remote channel is acted on before the provider has stamped an authenticated
  // principal onto this exact message object.
  const sender = verifiedImSenderOf(input.message)
  if (sender === null) {
    return {
      handled: true,
      command: parsed.command,
      replyText: '未认证的消息来源，已忽略该指令。',
    }
  }
  if (sender.channelId !== input.channel.channelId) {
    return { handled: true, command: parsed.command, replyText: '消息来源与渠道不一致，已忽略。' }
  }

  const handlers = input.handlers ?? activeRemoteHandlers

  if (parsed.command === 'matters' || parsed.command === 'approve' || parsed.command === 'reject') {
    return await handleApprovalCommand(parsed, sender, handlers)
  }

  if (parsed.command === 'status') {
    if (handlers.readStatusSummary !== undefined) {
      try {
        const summary = sanitizeSellerOutputText((await handlers.readStatusSummary()).trim())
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
        replyText: sanitizeSellerOutputText(outcome.summary),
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
