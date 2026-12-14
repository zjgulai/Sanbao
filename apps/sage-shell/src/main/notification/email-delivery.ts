/**
 * Opt-in outbound email notification adapter for NotificationDelivery (`deps.email`).
 *
 * Reads `EMAIL_NOTIFICATION_CREDENTIAL` from the main sealed credential store or process env:
 *   1. HTTPS email relay / webhook JSON: `{ "mode": "webhook", "url": "https://...", "apiKey": "...", "from": "...", "to": ["..."] }`
 *   2. SMTPS direct relay over TLS: `{ "mode": "smtps", "host": "smtp.example.com", "port": 465, "user": "...", "pass": "...", "from": "...", "to": "..." }`
 *
 * Security invariants:
 * - Unconfigured or malformed credentials are silent no-ops (never throws or breaks `deliver()`).
 * - Remote webhook URLs require HTTPS (`http://` is permitted only for loopback in local tests).
 * - Blocks link-local / private IPv4 literals on remote webhooks.
 */
import { connect as tlsConnect } from 'node:tls'

import { isRecord } from '../../base/record.js'

export interface WebhookEmailTarget {
  readonly mode: 'webhook'
  readonly url: string
  readonly apiKey?: string
  readonly from: string
  readonly to: readonly string[]
}

export interface SmtpsEmailTarget {
  readonly mode: 'smtps'
  readonly host: string
  readonly port: number
  readonly user: string
  readonly pass: string
  readonly from: string
  readonly to: readonly string[]
}

export type EmailDeliveryTarget = WebhookEmailTarget | SmtpsEmailTarget

const EMAIL_ADDR_RE = /^[^\s@<>]{1,64}@[^\s@<>]{1,253}$/u
const CONTROL_RE = /[\r\n\u0000]/u

function isPrivateOrLinkLocalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  if (lower === '169.254.169.254' || lower === 'metadata.google.internal') return true
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(lower)
  if (m === null) return false
  const a = Number(m[1])
  const b = Number(m[2])
  return a === 10 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  return lower === '127.0.0.1' || lower === 'localhost' || lower === '::1' || lower === '[::1]'
}

function parseRecipientList(raw: unknown): readonly string[] {
  const items = typeof raw === 'string' ? raw.split(',') : Array.isArray(raw) ? raw : []
  const out: string[] = []
  for (const item of items) {
    if (typeof item !== 'string') continue
    const clean = item.trim()
    if (clean !== '' && !CONTROL_RE.test(clean) && EMAIL_ADDR_RE.test(clean)) {
      out.push(clean)
    }
  }
  return out
}

export function isAllowedEmailWebhookUrl(rawUrl: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return false
  }
  if (parsed.protocol === 'http:') return isLoopbackHost(parsed.hostname)
  if (parsed.protocol !== 'https:') return false
  return !isPrivateOrLinkLocalHost(parsed.hostname)
}

export function parseEmailDeliveryCredential(raw: string | null | undefined): EmailDeliveryTarget | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '') return null
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const from = typeof parsed.from === 'string' ? parsed.from.trim() : ''
  const to = parseRecipientList(parsed.to)
  if (!EMAIL_ADDR_RE.test(from) || CONTROL_RE.test(from) || to.length === 0) return null

  if (parsed.mode === 'smtps' || (parsed.mode === undefined && typeof parsed.host === 'string')) {
    const host = typeof parsed.host === 'string' ? parsed.host.trim() : ''
    const user = typeof parsed.user === 'string' ? parsed.user.trim() : ''
    const pass = typeof parsed.pass === 'string' ? parsed.pass : ''
    const port = typeof parsed.port === 'number' && Number.isInteger(parsed.port) && parsed.port > 0 && parsed.port <= 65535
      ? parsed.port
      : 465
    if (host === '' || CONTROL_RE.test(host) || user === '' || pass === '') return null
    return { mode: 'smtps', host, port, user, pass, from, to }
  }

  const url = typeof parsed.url === 'string' ? parsed.url.trim()
    : typeof parsed.webhookUrl === 'string' ? parsed.webhookUrl.trim() : ''
  if (url === '' || !isAllowedEmailWebhookUrl(url)) return null
  const apiKey = typeof parsed.apiKey === 'string' && parsed.apiKey.trim() !== '' ? parsed.apiKey.trim() : undefined
  return {
    mode: 'webhook',
    url,
    ...(apiKey === undefined ? {} : { apiKey }),
    from,
    to,
  }
}

function sendViaSmtps(
  target: SmtpsEmailTarget,
  subject: string,
  textBody: string,
  connectFn: typeof tlsConnect = tlsConnect,
): Promise<boolean> {
  const safeSubject = subject.replace(/[\r\n]/gu, ' ').slice(0, 200)
  const sanitizedBody = textBody.replace(/\r\n/gu, '\n').replace(/\n\./gu, '\n..')
  return new Promise((resolve) => {
    const socket = connectFn({ host: target.host, port: target.port, servername: target.host })
    let buffer = ''
    let step = 0
    let settled = false
    const done = (ok: boolean): void => {
      if (settled) return
      settled = true
      try { socket.destroy() } catch {}
      resolve(ok)
    }
    const timer = setTimeout(() => done(false), 12_000)
    timer.unref?.()
    socket.once('error', () => { clearTimeout(timer); done(false) })
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      const lines = buffer.split('\r\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (line.length < 3 || line[3] === '-') continue
        const code = Number.parseInt(line.slice(0, 3), 10)
        if (!Number.isFinite(code) || code >= 400) {
          clearTimeout(timer)
          done(false)
          return
        }
        if (step === 0) {
          step = 1
          socket.write('EHLO sage.local\r\n')
        } else if (step === 1) {
          step = 2
          socket.write('AUTH LOGIN\r\n')
        } else if (step === 2) {
          step = 3
          socket.write(`${Buffer.from(target.user, 'utf8').toString('base64')}\r\n`)
        } else if (step === 3) {
          step = 4
          socket.write(`${Buffer.from(target.pass, 'utf8').toString('base64')}\r\n`)
        } else if (step === 4) {
          step = 5
          socket.write(`MAIL FROM:<${target.from}>\r\n`)
        } else if (step === 5) {
          step = 6
          socket.write(`RCPT TO:<${target.to[0]!}>\r\n`)
        } else if (step === 6) {
          step = 7
          socket.write('DATA\r\n')
        } else if (step === 7) {
          step = 8
          socket.write(
            `From: <${target.from}>\r\n`
            + `To: ${target.to.map((addr) => `<${addr}>`).join(', ')}\r\n`
            + `Subject: =?UTF-8?B?${Buffer.from(safeSubject, 'utf8').toString('base64')}?=\r\n`
            + 'Content-Type: text/plain; charset=UTF-8\r\n\r\n'
            + `${sanitizedBody}\r\n.\r\n`,
          )
        } else if (step === 8) {
          step = 9
          socket.write('QUIT\r\n')
          clearTimeout(timer)
          done(true)
          return
        }
      }
    })
  })
}

export async function dispatchEmailNotification(
  target: EmailDeliveryTarget,
  input: { readonly title: string; readonly body: string },
  deps?: { readonly fetchImpl?: typeof fetch; readonly tlsConnectImpl?: typeof tlsConnect },
): Promise<boolean> {
  if (target.mode === 'smtps') {
    return sendViaSmtps(target, input.title, input.body, deps?.tlsConnectImpl ?? tlsConnect)
  }
  const fetchImpl = deps?.fetchImpl ?? fetch
  try {
    const response = await fetchImpl(target.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(target.apiKey === undefined ? {} : { authorization: `Bearer ${target.apiKey}` }),
      },
      body: JSON.stringify({
        from: target.from,
        to: target.to,
        subject: input.title,
        text: input.body,
      }),
      signal: AbortSignal.timeout(12_000),
    })
    return response.ok
  } catch {
    return false
  }
}

export function createConfigurableEmailRelay(deps: {
  readonly readSecret: () => string | null | undefined
  readonly fetchImpl?: typeof fetch
  readonly tlsConnectImpl?: typeof tlsConnect
}): (title: string, body: string) => void {
  return (title, body) => {
    const target = parseEmailDeliveryCredential(deps.readSecret())
    if (target === null) return
    void dispatchEmailNotification(target, { title, body }, {
      ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
      ...(deps.tlsConnectImpl === undefined ? {} : { tlsConnectImpl: deps.tlsConnectImpl }),
    }).catch(() => false)
  }
}
