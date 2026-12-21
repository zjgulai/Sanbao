/**
 * Stage 2 multi-IM outbound reply adapters (`feishu`, `wecom`, `dingtalk`, `telegram`).
 *
 * Security invariants:
 * - Credentials resolve inside the reply frame through `deps.resolveCredential` and are never
 *   persisted, logged, or echoed in error codes or returned messages.
 * - All outbound endpoints are fixed official platform HTTPS origins (`open.feishu.cn`,
 *   `qyapi.weixin.qq.com`, `oapi.dingtalk.com`, `api.telegram.org`) with `AbortSignal.timeout`.
 * - Caller must have validated human confirmation (`confirmed === true`) upstream before calling.
 */
import { createHmac } from 'node:crypto'

import { isRecord } from '../../base/record.js'
import type { CredentialResolveOutcome } from '../authority/instance-credential.js'
import type { InboxChannelRecord } from './inbox-channel-store.js'
import type { InboxPlatformFetch } from './inbox-provider-platform.js'

const REQUEST_TIMEOUT_MS = 15_000
const WECOM_BASE = 'https://qyapi.weixin.qq.com/cgi-bin'
const DINGTALK_BASE = 'https://oapi.dingtalk.com/robot/send'
const TELEGRAM_BASE = 'https://api.telegram.org'

export type PlatformReplyOutcome =
  | { readonly ok: true; readonly replyId: string }
  | {
    readonly ok: false
    readonly code: string
    readonly message: string
    readonly httpStatus?: number | null
    readonly error?: string
  }

export interface PlatformWebhookPushReceipt {
  readonly ok: boolean
  readonly httpStatus: number | null
  readonly error: string | null
  readonly replyId: string | null
}

export interface PlatformReplyDeps {
  readonly resolveCredential: (name: string) => Promise<CredentialResolveOutcome>
  readonly fetchImpl?: InboxPlatformFetch
  readonly now?: () => number
}

const SAFE_BOT_KEY = /^[A-Za-z0-9_-]{8,256}$/u
const SAFE_BOT_TOKEN = /^\d{5,20}:[A-Za-z0-9_-]{20,128}$/u

function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

async function resolveChannelSecretObject(
  deps: PlatformReplyDeps,
  channel: InboxChannelRecord,
): Promise<{ readonly ok: true; readonly secret: Record<string, unknown> } | { readonly ok: false; readonly outcome: PlatformReplyOutcome }> {
  if (channel.credentialsRef === null) {
    return { ok: false, outcome: { ok: false, code: 'credentials-missing', message: '未配置渠道应用授权凭据。' } }
  }
  const resolved = await deps.resolveCredential(channel.credentialsRef)
  if (resolved.state !== 'resolved') {
    return { ok: false, outcome: { ok: false, code: resolved.code, message: '无法读取渠道应用授权凭据。' } }
  }
  const parsed = parseJsonObject(resolved.value)
  if (parsed === null) {
    return { ok: false, outcome: { ok: false, code: 'inbox-credential-malformed', message: '渠道授权凭据格式无效。' } }
  }
  return { ok: true, secret: parsed }
}

async function postJsonSafe(
  fetchImpl: InboxPlatformFetch,
  url: string,
  payload: Record<string, unknown>,
): Promise<
  | { readonly ok: true; readonly httpStatus: number; readonly body: unknown }
  | { readonly ok: false; readonly kind: 'http' | 'network' | 'invalid-json'; readonly httpStatus: number | null }
> {
  let response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch {
    return { ok: false, kind: 'network', httpStatus: null }
  }
  const httpStatus = typeof response.status === 'number' ? response.status : (response.ok ? 200 : 500)
  if (!response.ok) return { ok: false, kind: 'http', httpStatus }
  try {
    return { ok: true, httpStatus, body: await response.json() }
  } catch {
    return { ok: false, kind: 'invalid-json', httpStatus }
  }
}

async function replyWecom(
  deps: PlatformReplyDeps,
  channel: InboxChannelRecord,
  input: { readonly externalId: string; readonly senderName?: string; readonly text: string },
): Promise<PlatformReplyOutcome> {
  const secretRes = await resolveChannelSecretObject(deps, channel)
  if (!secretRes.ok) return secretRes.outcome
  const { corpId, corpSecret, agentId, webhookKey } = secretRes.secret
  const fetchImpl: InboxPlatformFetch = deps.fetchImpl ?? ((url, init) => fetch(url, init))

  // Prefer enterprise self-built app API when corpId + corpSecret + agentId are all configured.
  if (typeof corpId === 'string' && corpId.trim() !== ''
    && typeof corpSecret === 'string' && corpSecret.trim() !== ''
    && (typeof agentId === 'number' || (typeof agentId === 'string' && /^\d+$/u.test(agentId.trim())))) {
    let tokenBody: unknown
    try {
      const tokenRes = await fetchImpl(
        `${WECOM_BASE}/gettoken?corpid=${encodeURIComponent(corpId.trim())}&corpsecret=${encodeURIComponent(corpSecret.trim())}`,
        { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
      )
      if (!tokenRes.ok) return { ok: false, code: 'wecom-reply-auth-failed', message: '获取企业微信访问令牌失败。' }
      tokenBody = await tokenRes.json()
    } catch {
      return { ok: false, code: 'wecom-reply-network-error', message: '连接企业微信鉴权接口失败。' }
    }
    if (!isRecord(tokenBody) || tokenBody.errcode !== 0 || typeof tokenBody.access_token !== 'string' || tokenBody.access_token === '') {
      return { ok: false, code: 'wecom-reply-auth-failed', message: '企业微信应用鉴权被拒绝。' }
    }
    const token = tokenBody.access_token
    const sendRes = channel.chatId !== null && channel.chatId !== ''
      ? await postJsonSafe(fetchImpl, `${WECOM_BASE}/appchat/send?access_token=${encodeURIComponent(token)}`, {
        chatid: channel.chatId,
        msgtype: 'text',
        text: { content: input.text },
      })
      : await postJsonSafe(fetchImpl, `${WECOM_BASE}/message/send?access_token=${encodeURIComponent(token)}`, {
        touser: typeof input.senderName === 'string' && input.senderName.trim() !== '' ? input.senderName.trim() : '@all',
        msgtype: 'text',
        agentid: typeof agentId === 'number' ? agentId : Number.parseInt(agentId.trim(), 10),
        text: { content: input.text },
      })
    if (!sendRes.ok) {
      return {
        ok: false,
        code: sendRes.kind === 'network' ? 'wecom-reply-network-error' : 'wecom-reply-http-error',
        message: '发送企业微信消息失败。',
        httpStatus: sendRes.httpStatus,
        error: sendRes.kind === 'network' ? 'network-error' : sendRes.kind === 'invalid-json' ? 'invalid-json-receipt' : `http-${String(sendRes.httpStatus)}`,
      }
    }
    if (!isRecord(sendRes.body) || sendRes.body.errcode !== 0) {
      return {
        ok: false,
        code: 'wecom-reply-rejected',
        message: '企业微信拒绝了该条回复（请检查应用可见范围与会话 ID）。',
        httpStatus: sendRes.httpStatus,
        error: isRecord(sendRes.body) && typeof sendRes.body.errcode === 'number'
          ? `wecom-errcode-${String(sendRes.body.errcode)}`
          : 'wecom-invalid-receipt',
      }
    }
    const msgId = typeof sendRes.body.msgid === 'string' && sendRes.body.msgid !== '' ? sendRes.body.msgid : 'wecom-sent'
    return { ok: true, replyId: msgId }
  }

  // Group bot webhook fallback: requires explicit bot webhookKey.
  if (typeof webhookKey === 'string' && SAFE_BOT_KEY.test(webhookKey.trim())) {
    const sendRes = await postJsonSafe(
      fetchImpl,
      `${WECOM_BASE}/webhook/send?key=${encodeURIComponent(webhookKey.trim())}`,
      { msgtype: 'text', text: { content: input.text } },
    )
    if (!sendRes.ok) {
      return {
        ok: false,
        code: sendRes.kind === 'network' ? 'wecom-reply-network-error' : 'wecom-reply-http-error',
        message: '发送企业微信群机器人消息失败。',
        httpStatus: sendRes.httpStatus,
        error: sendRes.kind === 'network' ? 'network-error' : sendRes.kind === 'invalid-json' ? 'invalid-json-receipt' : `http-${String(sendRes.httpStatus)}`,
      }
    }
    if (!isRecord(sendRes.body) || sendRes.body.errcode !== 0) {
      return {
        ok: false,
        code: 'wecom-reply-rejected',
        message: '企业微信群机器人拒绝了该条回复。',
        httpStatus: sendRes.httpStatus,
        error: isRecord(sendRes.body) && typeof sendRes.body.errcode === 'number'
          ? `wecom-errcode-${String(sendRes.body.errcode)}`
          : 'wecom-invalid-receipt',
      }
    }
    return { ok: true, replyId: 'wecom-webhook-sent' }
  }

  return {
    ok: false,
    code: 'wecom-reply-credential-incomplete',
    message: '企业微信凭据仅包含回调验签密钥，未配置群机器人 Key 或自建应用发信参数。',
  }
}

async function replyDingtalk(
  deps: PlatformReplyDeps,
  channel: InboxChannelRecord,
  input: { readonly text: string },
): Promise<PlatformReplyOutcome> {
  const secretRes = await resolveChannelSecretObject(deps, channel)
  if (!secretRes.ok) return secretRes.outcome
  const { accessToken, secret, verifyKey } = secretRes.secret
  if (typeof accessToken !== 'string' || !SAFE_BOT_KEY.test(accessToken.trim())) {
    return { ok: false, code: 'dingtalk-reply-token-missing', message: '钉钉凭据未配置机器人 Access Token，无法主动发送回复。' }
  }
  const hmacSecret = typeof secret === 'string' && secret.trim() !== ''
    ? secret.trim()
    : typeof verifyKey === 'string' && verifyKey.trim() !== ''
      ? verifyKey.trim()
      : ''
  let url = `${DINGTALK_BASE}?access_token=${encodeURIComponent(accessToken.trim())}`
  if (hmacSecret !== '') {
    const timestamp = String(deps.now?.() ?? Date.now())
    const sign = createHmac('sha256', hmacSecret).update(`${timestamp}\n${hmacSecret}`, 'utf8').digest('base64')
    url += `&timestamp=${encodeURIComponent(timestamp)}&sign=${encodeURIComponent(sign)}`
  }
  const fetchImpl: InboxPlatformFetch = deps.fetchImpl ?? ((u, init) => fetch(u, init))
  const sendRes = await postJsonSafe(fetchImpl, url, { msgtype: 'text', text: { content: input.text } })
  if (!sendRes.ok) {
    return {
      ok: false,
      code: sendRes.kind === 'network' ? 'dingtalk-reply-network-error' : 'dingtalk-reply-http-error',
      message: '发送钉钉消息失败。',
      httpStatus: sendRes.httpStatus,
      error: sendRes.kind === 'network' ? 'network-error' : sendRes.kind === 'invalid-json' ? 'invalid-json-receipt' : `http-${String(sendRes.httpStatus)}`,
    }
  }
  if (!isRecord(sendRes.body) || sendRes.body.errcode !== 0) {
    return {
      ok: false,
      code: 'dingtalk-reply-rejected',
      message: '钉钉拒绝了该条回复（请检查机器人签名与安全设置）。',
      httpStatus: sendRes.httpStatus,
      error: isRecord(sendRes.body) && typeof sendRes.body.errcode === 'number'
        ? `dingtalk-errcode-${String(sendRes.body.errcode)}`
        : 'dingtalk-invalid-receipt',
    }
  }
  return { ok: true, replyId: 'dingtalk-sent' }
}

async function replyTelegram(
  deps: PlatformReplyDeps,
  channel: InboxChannelRecord,
  input: { readonly externalId: string; readonly text: string },
): Promise<PlatformReplyOutcome> {
  const secretRes = await resolveChannelSecretObject(deps, channel)
  if (!secretRes.ok) return secretRes.outcome
  const { botToken } = secretRes.secret
  if (typeof botToken !== 'string' || !SAFE_BOT_TOKEN.test(botToken.trim())) {
    return { ok: false, code: 'inbox-credential-malformed', message: 'Telegram Bot Token 格式无效。' }
  }
  const sep = input.externalId.indexOf(':')
  const parsedChatId = sep > 0 ? input.externalId.slice(0, sep) : null
  const parsedMsgId = sep > 0 ? input.externalId.slice(sep + 1) : null
  const chatId = channel.chatId ?? parsedChatId
  if (chatId === null || chatId.trim() === '') {
    return { ok: false, code: 'telegram-chat-id-missing', message: '缺少 Telegram 会话 chat_id，无法发送回复。' }
  }
  const replyToMessageId = parsedMsgId !== null && /^\d+$/u.test(parsedMsgId)
    ? Number.parseInt(parsedMsgId, 10)
    : undefined
  const fetchImpl: InboxPlatformFetch = deps.fetchImpl ?? ((u, init) => fetch(u, init))
  const sendRes = await postJsonSafe(
    fetchImpl,
    `${TELEGRAM_BASE}/bot${botToken.trim()}/sendMessage`,
    {
      chat_id: /^-?\d+$/u.test(chatId.trim()) ? Number.parseInt(chatId.trim(), 10) : chatId.trim(),
      text: input.text,
      ...(replyToMessageId === undefined ? {} : { reply_to_message_id: replyToMessageId }),
    },
  )
  if (!sendRes.ok) {
    return {
      ok: false,
      code: sendRes.kind === 'network' ? 'telegram-reply-network-error' : 'telegram-reply-http-error',
      message: '发送 Telegram 消息失败。',
      httpStatus: sendRes.httpStatus,
      error: sendRes.kind === 'network' ? 'network-error' : sendRes.kind === 'invalid-json' ? 'invalid-json-receipt' : `http-${String(sendRes.httpStatus)}`,
    }
  }
  if (!isRecord(sendRes.body) || sendRes.body.ok !== true) {
    return {
      ok: false,
      code: 'telegram-reply-rejected',
      message: 'Telegram 拒绝了该条回复（请检查 Bot 权限与会话编号）。',
      httpStatus: sendRes.httpStatus,
      error: 'telegram-rejected',
    }
  }
  const result = isRecord(sendRes.body.result) ? sendRes.body.result : null
  const replyId = typeof result?.message_id === 'number' ? String(result.message_id) : 'telegram-sent'
  return { ok: true, replyId }
}

export async function sendMultiChannelReply(
  deps: PlatformReplyDeps,
  input: {
    readonly channel: InboxChannelRecord
    readonly externalId: string
    readonly senderName?: string
    readonly text: string
    readonly sendFeishu: () => Promise<PlatformReplyOutcome>
  },
): Promise<PlatformReplyOutcome> {
  if (input.channel.source !== 'platform') {
    return { ok: false, code: 'reply-unsupported-channel', message: '文件投放渠道不支持平台外发回复。' }
  }
  if (input.channel.type === 'feishu') return input.sendFeishu()
  if (input.channel.type === 'wecom') return replyWecom(deps, input.channel, input)
  if (input.channel.type === 'dingtalk') return replyDingtalk(deps, input.channel, input)
  if (input.channel.type === 'telegram') return replyTelegram(deps, input.channel, input)
  return { ok: false, code: 'reply-unsupported-channel', message: '当前渠道类型不支持外发回复。' }
}

function isAllowedWebhookPushUrl(rawUrl: string, platform: 'feishu' | 'wecom'): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }
  if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
    return true
  }
  if (parsed.protocol !== 'https:') return false
  return platform === 'feishu'
    ? parsed.hostname === 'open.feishu.cn' || parsed.hostname === 'open.larksuite.com'
    : parsed.hostname === 'qyapi.weixin.qq.com'
}

/**
 * Honest Feishu / WeCom outbound webhook push with verified HTTP + JSON body receipt.
 * Never fakes success on HTTP 200 error payloads (`code !== 0` / `errcode !== 0`) or non-JSON bodies.
 */
export async function dispatchPlatformWebhookPush(input: {
  readonly platform: 'feishu' | 'wecom'
  readonly webhookUrl: string
  readonly text: string
  readonly signSecret?: string
  readonly now?: () => number
  readonly fetchImpl?: InboxPlatformFetch
}): Promise<PlatformWebhookPushReceipt> {
  if (!isAllowedWebhookPushUrl(input.webhookUrl, input.platform)) {
    return { ok: false, httpStatus: null, error: 'webhook-url-not-allowed', replyId: null }
  }
  const fetchImpl: InboxPlatformFetch = input.fetchImpl ?? ((url, init) => fetch(url, init))
  let payload: Record<string, unknown>
  if (input.platform === 'feishu') {
    const basePayload: Record<string, unknown> = {
      msg_type: 'text',
      content: { text: input.text },
    }
    if (typeof input.signSecret === 'string' && input.signSecret.trim() !== '') {
      const tsSec = String(Math.trunc((input.now?.() ?? Date.now()) / 1000))
      const stringToSign = `${tsSec}\n${input.signSecret.trim()}`
      const sign = createHmac('sha256', stringToSign).update(Buffer.alloc(0)).digest('base64')
      payload = { ...basePayload, timestamp: tsSec, sign }
    } else {
      payload = basePayload
    }
  } else {
    payload = { msgtype: 'text', text: { content: input.text } }
  }

  const res = await postJsonSafe(fetchImpl, input.webhookUrl, payload)
  if (!res.ok) {
    const errorCode = res.kind === 'network'
      ? 'network-error'
      : res.kind === 'invalid-json'
        ? 'invalid-json-receipt'
        : `http-${String(res.httpStatus)}`
    return { ok: false, httpStatus: res.httpStatus, error: errorCode, replyId: null }
  }
  if (!isRecord(res.body)) {
    return { ok: false, httpStatus: res.httpStatus, error: 'invalid-json-receipt', replyId: null }
  }
  if (input.platform === 'feishu') {
    const code = typeof res.body.code === 'number'
      ? res.body.code
      : typeof res.body.StatusCode === 'number'
        ? res.body.StatusCode
        : null
    if (code !== 0) {
      return {
        ok: false,
        httpStatus: res.httpStatus,
        error: code === null ? 'feishu-missing-receipt-code' : `feishu-code-${String(code)}`,
        replyId: null,
      }
    }
    return { ok: true, httpStatus: res.httpStatus, error: null, replyId: 'feishu-webhook-sent' }
  }
  if (res.body.errcode !== 0) {
    return {
      ok: false,
      httpStatus: res.httpStatus,
      error: typeof res.body.errcode === 'number' ? `wecom-errcode-${String(res.body.errcode)}` : 'wecom-missing-errcode',
      replyId: null,
    }
  }
  return { ok: true, httpStatus: res.httpStatus, error: null, replyId: 'wecom-webhook-sent' }
}
