/**
 * Passkey navigation guard and seller write-freeze guard (`SAGE-W4-02`, `ADR-0669`).
 *
 * Two decisions live here because they protect one boundary: the seller's authenticated session
 * inside its own isolated partition.
 *
 * 1. `evaluateSellerPartitionNavigation` — a Passkey / WebAuthn ceremony must stay in the SAME
 *    partition and the SAME top-level frame, otherwise the credential is minted against a context
 *    the store never gets to reuse, and the ceremony leaks a linkage signal between stores. A
 *    user gesture (`isTrusted === true`) navigating the main frame to the store's own origin is
 *    therefore ALLOWED and must not be downgraded to a synthetic JS navigation. Any `window.open`
 *    escape, popup, or cross-origin top-level jump is DENIED.
 *
 * 2. `CommerceWriteFreezeGuard` — in `STRICT_READONLY` (the default) any action that could mutate
 *    the seller's account is refused before it reaches the platform: scripted (`isTrusted === false`)
 *    events of any risk class, and trusted clicks whose target is a known write control. The guard
 *    also covers the main-side HTTP path, so a scripted `fetch('POST')` cannot route around the DOM
 *    check. Every refusal is recorded to `ledger-v1.sqlite3` with status `ERR_SELLER_WRITE_FROZEN`.
 *
 * The evaluators are pure functions of their input; only `recordInterception` touches the ledger.
 * That split is what lets the acceptance test assert 100% block coverage without a real browser.
 */

import type { LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'

export const WRITE_FREEZE_MODES = Object.freeze(['STRICT_READONLY', 'GUARDED_WRITE'] as const)
export type WriteFreezeMode = (typeof WRITE_FREEZE_MODES)[number]

export const SELLER_SESSION_STATES = Object.freeze(['SESSION_ACTIVE', 'REAUTH_REQUIRED', 'UNKNOWN'] as const)
export type SellerSessionState = (typeof SELLER_SESSION_STATES)[number]

export const SELLER_WRITE_FREEZE_CODE = 'ERR_SELLER_WRITE_FROZEN' as const

/**
 * Button-label fingerprints of seller-console write actions, matched case-insensitively after
 * whitespace collapse against the clicked element's accessible label and its nearest
 * `<button>` / `<a>` ancestor. Seeded with the highest-value destructive controls (budget, price,
 * delete, refund) rather than an exhaustive catalogue: in `STRICT_READONLY` an unrecognised label is
 * still refused whenever the event is not user-trusted.
 */
export const SELLER_WRITE_BUTTON_LABELS: readonly string[] = Object.freeze([
  'update budget', 'set budget', 'edit budget', 'daily budget submit',
  'publish price', 'update price', 'change price',
  'delete listing', 'remove listing', 'archive listing',
  'issue refund', 'refund buyer', 'cancel order',
  'create campaign', 'pause campaign', 'submit return', 'save changes',
  '确认退款', '发布改价', '日预算提交', '修改预算', '新建广告', '暂停广告',
  '删除 listing', '删除商品', '下架', '退款给买家', '保存更改', '提交修改',
])

/** HTTP methods that change seller-side state. `HEAD`/`GET`/`OPTIONS` are read-only. */
export const MUTATION_HTTP_METHODS: readonly string[] = Object.freeze([
  'POST', 'PUT', 'PATCH', 'DELETE', 'TRACE', 'CONNECT',
])

export interface SellerDomActionEvent {
  /** Chromium's flag: `true` only for an event caused by a real user gesture. */
  readonly isTrusted: boolean
  readonly actionKind?: 'WRITE' | 'READ' | 'UNKNOWN' | undefined
  readonly buttonLabel?: string | undefined
  readonly targetUrl?: string | undefined
  readonly httpMethod?: string | undefined
  readonly formPurpose?: string | undefined
}

export interface SellerDomActionVerdict {
  readonly allowed: boolean
  readonly code: typeof SELLER_WRITE_FREEZE_CODE | null
  readonly reason: string
  readonly matchedLabel: string | null
}

export interface SellerNavigationEvent {
  readonly url: string
  readonly isMainFrame: boolean
  readonly disposition: string
  readonly initiatedBy?: string | undefined
  readonly isTrustedGesture?: boolean | undefined
}

export interface SellerNavigationVerdict {
  readonly allowed: boolean
  readonly sessionState: SellerSessionState
  readonly code: 'ALLOW_SAME_PARTITION_GESTURE'
    | 'ALLOW_SAME_PARTITION_SUBFRAME'
    | 'DENY_POPUP_ESCAPE'
    | 'DENY_CROSS_PARTITION_ESCAPE'
    | 'DENY_INVALID_URL'
    | 'DENY_SESSION_REAUTH_REQUIRED'
  readonly reason: string
}

const WRITE_METHOD_SET = new Set(MUTATION_HTTP_METHODS.map((m) => m.toUpperCase()))
const POPUP_DISPOSITIONS = new Set(['new-window', 'new-popup', 'foreground-popup', 'off-the-record'])
const SCRIPT_INITIATORS = new Set(['script', 'auto_subframe', 'manual_subframe', 'link', 'typed'])

function normalizeLabel(raw: string | undefined): string {
  return String(raw ?? '').trim().toLowerCase().replace(/\s+/gu, ' ')
}

/** Substring fingerprint match, so `「Update Budget」` and `「日预算提交」` both hit. */
export function classifySellerWriteLabel(label: string | undefined): string | null {
  const normalized = normalizeLabel(label)
  if (normalized === '') return null
  for (const fingerprint of SELLER_WRITE_BUTTON_LABELS) {
    const needle = normalizeLabel(fingerprint)
    if (needle !== '' && normalized.includes(needle)) return needle
  }
  return null
}

export function isMutationHttpMethod(method: string | undefined): boolean {
  return method !== undefined && WRITE_METHOD_SET.has(String(method).toUpperCase())
}

/**
 * Pure DOM-action evaluator. In `STRICT_READONLY` a non-user-trusted event is refused outright
 * (a scripted click is exactly how an injected seller-console automation would fire), and a trusted
 * event is refused when it targets a write control, is labelled `WRITE`, posts a mutation method, or
 * carries a destructive form purpose. In `GUARDED_WRITE` only scripted WRITE events are refused.
 */
export function evaluateSellerDomAction(
  event: SellerDomActionEvent,
  mode: WriteFreezeMode = 'STRICT_READONLY',
): SellerDomActionVerdict {
  const matchedLabel = classifySellerWriteLabel(event.buttonLabel ?? event.formPurpose)
  const mutatesHttp = isMutationHttpMethod(event.httpMethod)
  const declaredWrite = event.actionKind === 'WRITE'

  if (mode === 'STRICT_READONLY') {
    if (!event.isTrusted) {
      return {
        allowed: false,
        code: SELLER_WRITE_FREEZE_CODE,
        reason: matchedLabel === null
          ? '只读模式已拦截脚本发起的卖家后台操作。'
          : `只读模式已拦截脚本发起的「${matchedLabel}」操作。`,
        matchedLabel,
      }
    }
    if (matchedLabel !== null || declaredWrite || mutatesHttp) {
      return {
        allowed: false,
        code: SELLER_WRITE_FREEZE_CODE,
        reason: matchedLabel === null
          ? '只读模式已拦截会改变卖家后台状态的操作。'
          : `只读模式已拦截「${matchedLabel}」写操作。`,
        matchedLabel,
      }
    }
    return { allowed: true, code: null, reason: 'read-only action allowed', matchedLabel: null }
  }

  if (!event.isTrusted && (declaredWrite || mutatesHttp || matchedLabel !== null)) {
    return {
      allowed: false,
      code: SELLER_WRITE_FREEZE_CODE,
      reason: '脚本发起的卖家后台写操作需要人工确认。',
      matchedLabel,
    }
  }
  return { allowed: true, code: null, reason: 'guarded write allowed', matchedLabel: null }
}

/**
 * Pure main-side HTTP guard. A store session may only issue read methods; a mutation is refused
 * unless the freeze was explicitly lifted AND the session is active.
 */
export function evaluateSellerHttpMutation(
  input: { readonly method: string; readonly sessionState: SellerSessionState },
  mode: WriteFreezeMode = 'STRICT_READONLY',
): { readonly allowed: boolean; readonly code: typeof SELLER_WRITE_FREEZE_CODE | null; readonly reason: string } {
  if (!isMutationHttpMethod(input.method)) {
    return { allowed: true, code: null, reason: 'read method permitted' }
  }
  if (mode === 'STRICT_READONLY') {
    return { allowed: false, code: SELLER_WRITE_FREEZE_CODE, reason: '只读模式已拦截后台状态变更请求。' }
  }
  if (input.sessionState !== 'SESSION_ACTIVE') {
    return { allowed: false, code: SELLER_WRITE_FREEZE_CODE, reason: '会话未激活，写请求已拦截。' }
  }
  return { allowed: true, code: null, reason: 'guarded write permitted' }
}

/**
 * Pure Passkey / WebAuthn same-partition navigation evaluator.

 * Rules, in order:
 * - An unparseable URL is denied; the guard never guesses an origin.
 * - A popup / new-window disposition is denied even for a user gesture: it escapes the partition's
 *   top-level context and would create a second credential-bearing surface.
 * - A sub-frame navigation inside the store origin is allowed (the WebAuthn iframe is legitimate).
 * - A top-level navigation is allowed only when it stays on the store origin AND is a real user
 *   gesture; a scripted top-level jump is denied so it cannot carry the session elsewhere.
 * - `REAUTH_REQUIRED` denies every navigation that is not on the store's own origin, so a re-auth
 *   prompt cannot be completed somewhere else.
 */
export function evaluateSellerPartitionNavigation(
  event: SellerNavigationEvent,
  context: { readonly storeOrigin: string; readonly sessionState: SellerSessionState },
): SellerNavigationVerdict {
  const deny = (code: SellerNavigationVerdict['code'], reason: string): SellerNavigationVerdict => ({
    allowed: false, code, reason, sessionState: context.sessionState,
  })
  let target: URL
  let storeOriginUrl: URL
  try {
    target = new URL(event.url)
    storeOriginUrl = new URL(context.storeOrigin)
  } catch {
    return deny('DENY_INVALID_URL', '无法解析目标地址，导航已拒绝。')
  }
  if (POPUP_DISPOSITIONS.has(String(event.disposition).toLowerCase())) {
    return deny('DENY_POPUP_ESCAPE', '弹窗或新窗口会脱离本店铺隔离分区，导航已拒绝。')
  }
  const sameOrigin = target.origin === storeOriginUrl.origin
  if (!sameOrigin) {
    if (context.sessionState === 'REAUTH_REQUIRED') {
      return deny('DENY_SESSION_REAUTH_REQUIRED', '需要重新登录，跨站导航已拒绝。')
    }
    return deny('DENY_CROSS_PARTITION_ESCAPE', '目标站点不属于本店铺，导航已拒绝。')
  }
  if (!event.isMainFrame) return { allowed: true, code: 'ALLOW_SAME_PARTITION_SUBFRAME', reason: 'same-origin subframe', sessionState: context.sessionState }
  if (event.isTrustedGesture === false || SCRIPT_INITIATORS.has(String(event.initiatedBy ?? '').toLowerCase())) {
    return deny('DENY_CROSS_PARTITION_ESCAPE', '脚本发起的顶层跳转已拒绝，需真实用户手势。')
  }
  return { allowed: true, code: 'ALLOW_SAME_PARTITION_GESTURE', reason: 'same-partition user gesture', sessionState: context.sessionState }
}

export interface CommerceWriteFreezeGuard {
  readonly storeId: string
  readonly writeFreezeMode: WriteFreezeMode
  setWriteFreezeMode(mode: WriteFreezeMode): void
  setSessionState(state: SellerSessionState): void
  getSessionState(): SellerSessionState
  evaluateDomAction(event: SellerDomActionEvent): SellerDomActionVerdict
  evaluateHttp(input: { readonly method: string }): { readonly allowed: boolean; readonly code: string | null; readonly reason: string }
  evaluateNavigation(event: SellerNavigationEvent): SellerNavigationVerdict
  /** Records one interception into `ledger-v1.sqlite3`; returns false when the ledger is absent. */
  recordInterception(input: {
    readonly matterId: string
    readonly actionSummary: string
    readonly verdict: { readonly code: string | null; readonly reason: string }
    readonly baseline?: Readonly<Record<string, number | string | boolean | null>>
  }): boolean
}

/**
 * Main-side composition of the pure evaluators. Default is `STRICT_READONLY`: a commercial GA
 * assistant reads the seller console and never writes to it unless the operator lifts the freeze.
 */
export function createCommerceWriteFreezeGuard(options: {
  readonly storeId: string
  readonly storeOrigin: string
  readonly writeFreezeMode?: WriteFreezeMode | undefined
  readonly sessionState?: SellerSessionState | undefined
  readonly ledger?: LedgerSqliteStore | null
  readonly matterId?: string | undefined
  readonly now?: (() => string) | undefined
}): CommerceWriteFreezeGuard {
  let mode: WriteFreezeMode = options.writeFreezeMode ?? 'STRICT_READONLY'
  let sessionState: SellerSessionState = options.sessionState ?? 'UNKNOWN'
  const now = options.now ?? (() => new Date().toISOString())

  const recordInterception: CommerceWriteFreezeGuard['recordInterception'] = (input) => {
    const ledger = options.ledger
    const matterId = input.matterId || options.matterId
    if (ledger === undefined || ledger === null || matterId === undefined || matterId === '') return false
    try {
      ledger.recordAuditCheckpoint({
        eventId: `freeze_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
        matterId,
        checkpoint: 'TERMINAL',
        actor: `store:${options.storeId}`,
        toolOrAction: SELLER_WRITE_FREEZE_CODE,
        eventData: {
          status: SELLER_WRITE_FREEZE_CODE,
          mode,
          sessionState,
          reason: input.verdict.reason,
          code: input.verdict.code ?? SELLER_WRITE_FREEZE_CODE,
          action: input.actionSummary,
          baseline: input.baseline ?? {},
          at: now(),
        },
      })
      return true
    } catch {
      return false
    }
  }

  const guardDom = (event: SellerDomActionEvent): SellerDomActionVerdict => {
    const verdict = evaluateSellerDomAction(event, mode)
    if (!verdict.allowed) {
      recordInterception({
        matterId: options.matterId ?? '',
        actionSummary: event.buttonLabel ?? event.httpMethod ?? 'seller-dom-action',
        verdict,
      })
    }
    return verdict
  }

  return {
    storeId: options.storeId,
    writeFreezeMode: mode,
    setWriteFreezeMode(next) { mode = WRITE_FREEZE_MODES.includes(next) ? next : 'STRICT_READONLY' },
    setSessionState(next) { sessionState = SELLER_SESSION_STATES.includes(next) ? next : 'UNKNOWN' },
    getSessionState: () => sessionState,
    evaluateDomAction: guardDom,
    evaluateHttp: (input) => {
      const verdict = evaluateSellerHttpMutation({ method: input.method, sessionState }, mode)
      if (!verdict.allowed) {
        recordInterception({ matterId: options.matterId ?? '', actionSummary: `HTTP ${input.method}`, verdict })
      }
      return verdict
    },
    evaluateNavigation: (event) => evaluateSellerPartitionNavigation(event, {
      storeOrigin: options.storeOrigin,
      sessionState,
    }),
    recordInterception,
  }
}
