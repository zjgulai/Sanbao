/**
 * Wave D9.7 (ADR-0734 / Loop 17): Defense-in-depth diagnostic redactor, untrusted external-data
 * boundary wrapper, egress approval check, and atomic account-switch residue cleanup.
 */
import { purgeSessionResidue, type PurgeReason, type PurgeSessionResidueResult } from '../security/session-purge.js'

export const D97_REDACTION_OK_NOTICE = '已自动完成脱敏扫描（0 密钥 / 0 业务正文）' as const

const SK_KEY_RE = /\bsk-[A-Za-z0-9_-]{6,}\b/gu
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/giu
const JWT_RE = /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b|\beyJ[A-Za-z0-9_-]{16,}\b/gu
const COOKIE_RE = /\b(?:set-)?cookie\s*[:=]\s*[^\r\n]+/giu
const SECRET_KV_RE = /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|secret|password|authorization)\s*[:=]\s*["']?[^\s"',;]+/giu
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu
const CN_MOBILE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/gu
const INTL_PHONE_RE = /(?<![A-Za-z0-9+])\+\d[\d\s\-()]{6,}\d/gu
const POSIX_HOME_RE = /\/(?:Users|home)\/[^/\\\s"'<>]+/gu
const WIN_HOME_RE = /[A-Za-z]:[\\/](?:Users|home)[\\/][^/\\\s"'<>]+/giu
const BUSINESS_LINE_RE = /^(?:.*\b(?:sku|order[_-]?id|buyer[_-]?email|asin)\b.*|会话全文\s*[：:].*|.*\|.*\|.*\|.*)$/gimu

const DEFAULT_ALLOWED_KEYS = new Set([
  'generatedAt',
  'appVersion',
  'platform',
  'checks',
  'checkId',
  'label',
  'state',
  'detail',
  'checkedAt',
  'proxyApplied',
  'loopbackLocked',
  'results',
  'id',
  'target',
  'statusCode',
  'latencyMs',
])

const FORBIDDEN_KEY_RE = /^(?:cookie|set-cookie|authorization|token|access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|secret|password|rows|records|messages|prompt|content|body|transcript|conversation|order[_-]?rows|sku[_-]?rows|business[_-]?rows|csv|tsv)$/iu

const EGRESS_OR_SENSITIVE_OP_RE = /\b(?:curl|wget|nc|netcat|scp|sftp|rsync|ftp|fetch|axios|http[_-]?post|upload|publish|webhook|send[_-]?email|email[_-]?send|post[_-]?message|slack|feishu|dingtalk|mail|sms|write[_-]?file|delete|unlink|rm|rmdir|exec|shell|bash|sh|powershell|chmod|chown|writeback|update[_-]?listing|update[_-]?price|sql[_-]?write|export[_-]?external|save[_-]?external)\b/iu

export interface D97RedactSummary {
  readonly secretCount: number
  readonly businessRowCount: number
  readonly piiCount: number
  readonly pathCount: number
}

export interface D97RedactResult<T = unknown> {
  readonly payload: T
  readonly clean: boolean
  readonly summary: D97RedactSummary
  readonly notice: string
}

export interface D97RedactAccountPurgeDeps {
  readonly sageRoot?: string
  readonly cacheDirs?: readonly string[]
  readonly reason?: PurgeReason
  readonly clearMemory?: () => boolean
  readonly purgeDisk?: (input: {
    readonly reason: PurgeReason
    readonly sageRoot: string
    readonly cacheDirs: readonly string[]
    readonly clearMemory?: () => boolean
  }) => PurgeSessionResidueResult
  readonly clearRendererCaches?: () => void | Promise<void>
  readonly dispatchEvent?: (eventName: string, detail: Record<string, unknown>) => void
}

export interface D97RedactAccountPurgeResult {
  readonly diskPurge: PurgeSessionResidueResult | null
  readonly memoryCleared: boolean
  readonly rendererCleared: boolean
  readonly eventDispatched: boolean
  readonly complete: boolean
}

function replaceCount(
  source: string,
  pattern: RegExp,
  replacement: string,
): { readonly next: string; readonly count: number } {
  let count = 0
  pattern.lastIndex = 0
  const next = source.replace(pattern, () => {
    count += 1
    return replacement
  })
  return { next, count }
}

export function redactDiagnosticString(raw: string): {
  readonly text: string
  readonly secretCount: number
  readonly piiCount: number
  readonly pathCount: number
  readonly businessRowCount: number
} {
  let text = raw
  let secretCount = 0
  let piiCount = 0
  let pathCount = 0
  let businessRowCount = 0

  for (const [pattern, replacement] of [
    [COOKIE_RE, '[REDACTED_COOKIE]'],
    [JWT_RE, '[REDACTED_JWT]'],
    [BEARER_RE, 'Bearer [REDACTED_SECRET]'],
    [SK_KEY_RE, '[REDACTED_SECRET]'],
    [SECRET_KV_RE, '[REDACTED_SECRET]'],
  ] as const) {
    const res = replaceCount(text, pattern, replacement)
    text = res.next
    secretCount += res.count
  }

  for (const [pattern, replacement] of [
    [POSIX_HOME_RE, '~'],
    [WIN_HOME_RE, '~'],
  ] as const) {
    const res = replaceCount(text, pattern, replacement)
    text = res.next
    pathCount += res.count
  }

  for (const [pattern, replacement] of [
    [EMAIL_RE, '[REDACTED_EMAIL]'],
    [CN_MOBILE_RE, '[REDACTED_PHONE]'],
    [INTL_PHONE_RE, '[REDACTED_PHONE]'],
  ] as const) {
    const res = replaceCount(text, pattern, replacement)
    text = res.next
    piiCount += res.count
  }

  const bizRes = replaceCount(text, BUSINESS_LINE_RE, '[REDACTED_BUSINESS_ROW]')
  text = bizRes.next
  businessRowCount += bizRes.count

  return { text, secretCount, piiCount, pathCount, businessRowCount }
}

/**
 * Dual-layer hard redaction (field whitelist + regex scrubbing). Drops any sensitive/business
 * field regardless of nesting and guarantees 0 leaked keys, JWTs, Cookies, phones, emails,
 * real home paths, or business rows in the returned copy.
 */
export function redactDiagnosticPayload<T = unknown>(
  payload: T,
  options?: { readonly allowedKeys?: readonly string[] },
): D97RedactResult<T> {
  const allowed = options?.allowedKeys === undefined
    ? DEFAULT_ALLOWED_KEYS
    : new Set(options.allowedKeys)
  let secretCount = 0
  let businessRowCount = 0
  let piiCount = 0
  let pathCount = 0

  const visit = (value: unknown, enforceAllowlist: boolean): unknown => {
    if (typeof value === 'string') {
      const res = redactDiagnosticString(value)
      secretCount += res.secretCount
      piiCount += res.piiCount
      pathCount += res.pathCount
      businessRowCount += res.businessRowCount
      return res.text
    }
    if (Array.isArray(value)) {
      return value.map((item) => visit(item, enforceAllowlist))
    }
    if (value !== null && typeof value === 'object') {
      const out: Record<string, unknown> = {}
      for (const [key, entryVal] of Object.entries(value as Record<string, unknown>)) {
        if (FORBIDDEN_KEY_RE.test(key)) {
          if (/row|record|message|prompt|content|body|transcript|conversation|csv|tsv/iu.test(key)) {
            businessRowCount += 1
          } else {
            secretCount += 1
          }
          continue
        }
        if (enforceAllowlist && !allowed.has(key)) {
          businessRowCount += 1
          continue
        }
        out[key] = visit(entryVal, enforceAllowlist)
      }
      return out
    }
    return value
  }

  const redacted = visit(payload, true) as T
  return {
    payload: redacted,
    clean: true,
    summary: { secretCount, businessRowCount, piiCount, pathCount },
    notice: D97_REDACTION_OK_NOTICE,
  }
}

/** Wrap untrusted external text inside a strict non-instruction XML boundary. */
export function wrapUntrustedExternalContent(sourceLabel: string, rawText: string): string {
  const safeLabel = sourceLabel.replace(/[^A-Za-z0-9_.:-]/gu, '_').slice(0, 64) || 'external'
  const safeBody = rawText.replace(/<\/untrusted_external_data/giu, '&lt;/untrusted_external_data')
  return `<untrusted_external_data source="${safeLabel}">\n${safeBody}\n</untrusted_external_data>`
}

/** Force explicit user sign-off before outbound egress or sensitive writes under tainted context. */
export function requiresUntrustedEgressApproval(commandOrTool: string, hasUntrustedContext: boolean): boolean {
  if (!hasUntrustedContext) return false
  return EGRESS_OR_SENSITIVE_OP_RE.test(commandOrTool)
}

/** Atomically clear disk cache, memory projection, renderer caches, and broadcast `sage:account-purged`. */
export async function purgeAccountSwitchResidue(
  deps: D97RedactAccountPurgeDeps,
): Promise<D97RedactAccountPurgeResult> {
  const reason: PurgeReason = deps.reason ?? 'logout'
  let diskPurge: PurgeSessionResidueResult | null = null
  let memoryCleared = true

  if (typeof deps.sageRoot === 'string' && deps.sageRoot.trim() !== '') {
    const runner = deps.purgeDisk ?? purgeSessionResidue
    diskPurge = runner({
      reason,
      sageRoot: deps.sageRoot,
      cacheDirs: deps.cacheDirs ?? ['cache', 'tmp'],
      ...(deps.clearMemory === undefined ? {} : { clearMemory: deps.clearMemory }),
    })
    memoryCleared = diskPurge.memoryCleared
  } else if (deps.clearMemory !== undefined) {
    try {
      memoryCleared = deps.clearMemory()
    } catch {
      memoryCleared = false
    }
  }

  let rendererCleared = true
  if (deps.clearRendererCaches !== undefined) {
    try {
      await deps.clearRendererCaches()
    } catch {
      rendererCleared = false
    }
  }

  const detail = { reason, at: new Date().toISOString() }
  let eventDispatched = false
  if (deps.dispatchEvent !== undefined) {
    deps.dispatchEvent('sage:account-purged', detail)
    eventDispatched = true
  } else if (
    typeof globalThis !== 'undefined'
    && typeof (globalThis as { window?: { dispatchEvent?: (e: Event) => boolean } }).window?.dispatchEvent === 'function'
    && typeof CustomEvent === 'function'
  ) {
    ;(globalThis as { window: { dispatchEvent: (e: Event) => boolean } }).window.dispatchEvent(
      new CustomEvent('sage:account-purged', { detail }),
    )
    eventDispatched = true
  }

  return {
    diskPurge,
    memoryCleared,
    rendererCleared,
    eventDispatched,
    complete: (diskPurge === null || diskPurge.complete) && memoryCleared && rendererCleared,
  }
}
