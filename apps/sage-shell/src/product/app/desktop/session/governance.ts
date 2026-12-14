import type {
  AppUpdaterActionOutcome,
  AppUpdaterActionRequest,
  AppUpdaterStatus,
  CompanionBrowserOutcome,
  CompanionBrowserRequest,
} from '../../../../appservice/contracts.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import { identityRefusal } from '../client/client-request.js'
import { nonEmpty } from '../../../../base/non-empty.js'

/**
 * Ticket 033: the governance family's desktop client — the one controlled external-link entry
 * and the feedback submit/verify pair.
 *
 * ADR-0474 deleted the action-items / projects / corrections family with its state slots and
 * write routes; this module keeps only the two surfaces that survive.
 *
 * Shape discipline follows desktop/knowledge/search.ts and desktop/session/session-family.ts:
 *   - invalid input never leaves the process; determinate refusals keep the service's code
 *   - the identity gate's `{code, stage:'identity'}` body proves the handler did not run
 *   - on protected-effect routes an unrecognised 200 body or any 5xx is `unknown`: main may
 *     already have executed the effect; transport failures are `unknown` too
 *   - external-link scheme safety is main's (`main/shell/external-links.ts` `readExternalUrl`); this
 *     client mirrors only the `{url}` length grammar and shows refusal codes verbatim
 */

const PATHS = {
  externalLink: '/.sage/external-link',
  feedback: '/.sage/feedback',
} as const

const FEEDBACK_TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: 'invalid-feedback-request', 403: 'caller-denied', 405: 'method-not-allowed',
  413: 'request-too-large', 415: 'content-type-rejected',
}

const EXTERNAL_LINK_TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: 'invalid-external-link-request', 403: 'caller-denied', 405: 'method-not-allowed',
  413: 'request-too-large', 415: 'content-type-rejected',
}

/** Local bounds mirrored from route-skeleton.ts and its external-link parser (1480). */
const MAX_URL_LENGTH = 2048

export type DesktopFeedbackOutcome =
  | { readonly kind: 'accepted'; readonly requestId: string; readonly at: string | null }
  | { readonly kind: 'unavailable'; readonly code: string }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown'; readonly requestId: string | null; readonly code: string | null }

export type DesktopExternalLinkOutcome =
  | { readonly kind: 'opened'; readonly target: { readonly scheme: 'http' | 'https'; readonly host: string } }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

/**
 * The identity freshness gate answers before the route handler runs, with a body that has no
 * `state` field (`main/index.ts` 1616–1624). The handler provably did not run, so this is a
 * determinate refusal — mapping it to `unknown` would claim a write may have happened.
 */
/** Validate one `/.sage/external-link` 200 body (contracts.ts:1767). The projection echoes
 *  scheme + host only; the full URL never comes back. */
export function classifyExternalLinkOutcome(input: unknown): DesktopExternalLinkOutcome {
  if (!isRecord(input)) return { kind: 'unknown' }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') return nonEmpty(input.code) ? { kind: 'refused', code: input.code } : { kind: 'unknown' }
  if (input.state !== 'opened' || !isRecord(input.target)) return { kind: 'unknown' }
  const scheme = input.target.scheme
  if (scheme !== 'http' && scheme !== 'https') return { kind: 'unknown' }
  const host = input.target.host
  if (!nonEmpty(host)) return { kind: 'unknown' }
  return { kind: 'opened', target: { scheme, host } }
}

type GovernanceResponse = { readonly kind: 'body'; readonly body: unknown }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

/**
 * POST one governance write. The transport table names only bodies rejected before dispatch
 * (400/403/405/413/415). Everything else non-2xx is `unknown` — on a protected-effect route we
 * cannot prove the provider did not run.
 */
async function postGovernance(path: string, body: unknown, transportRefusals: Readonly<Record<number, string>>): Promise<GovernanceResponse> {
  try {
    const response = await fetch(path, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const transportRefusal = transportRefusals[response.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!response.ok) return { kind: 'unknown' }
    return { kind: 'body', body: await response.json() }
  } catch {
    return { kind: 'unknown' }
  }
}

/**
 * Ask main to hand one explicit URL to the system browser. Scheme safety is main's decision
 * (`main/shell/external-links.ts`); this client only enforces the route's `{url}` length grammar and
 * passes any refusal code through unchanged.
 */
export async function openDesktopExternalLink(url: string): Promise<DesktopExternalLinkOutcome> {
  if (url === '' || url.length > MAX_URL_LENGTH) return { kind: 'refused', code: 'invalid-external-link-request' }
  const response = await postGovernance(PATHS.externalLink, { url }, EXTERNAL_LINK_TRANSPORT_REFUSALS)
  if (response.kind !== 'body') return response
  return classifyExternalLinkOutcome(response.body)
}

export async function runCompanionBrowserAction(
  request: CompanionBrowserRequest,
): Promise<CompanionBrowserOutcome> {
  const response = await postGovernance(PATHS.externalLink, request, EXTERNAL_LINK_TRANSPORT_REFUSALS)
  if (response.kind !== 'body') {
    return { state: 'refused', code: response.kind === 'refused' ? response.code : 'companion-unavailable' }
  }
  const body = response.body
  if (!isRecord(body)) return { state: 'refused', code: 'companion-unavailable' }
  const identity = identityRefusal(body)
  if (identity !== null) return { state: 'refused', code: identity }
  if (body.state === 'refused') return { state: 'refused', code: nonEmpty(body.code) ? body.code : 'companion-refused' }
  if (body.state === 'closed') return { state: 'closed' }
  if (body.state === 'updated') return { state: 'updated' }
  if (body.state === 'ready' && typeof body.url === 'string' && typeof body.title === 'string') {
    return { state: 'ready', url: body.url, title: body.title }
  }
  if (body.state === 'captured' && typeof body.url === 'string' && typeof body.title === 'string'
    && typeof body.width === 'number' && typeof body.height === 'number'
    && typeof body.byteLength === 'number' && typeof body.capturedAt === 'string' && typeof body.excerpt === 'string') {
    return {
      state: 'captured',
      url: body.url,
      title: body.title,
      width: body.width,
      height: body.height,
      byteLength: body.byteLength,
      capturedAt: body.capturedAt,
      excerpt: body.excerpt,
    }
  }
  if (body.state === 'extracted' && typeof body.url === 'string' && typeof body.title === 'string'
    && typeof body.markdown === 'string' && typeof body.excerpt === 'string') {
    return { state: 'extracted', url: body.url, title: body.title, markdown: body.markdown, excerpt: body.excerpt }
  }
  return { state: 'refused', code: 'companion-unavailable' }
}

export async function runDesktopUpdaterAction(
  request: AppUpdaterActionRequest,
): Promise<AppUpdaterActionOutcome> {
  const response = await postGovernance(PATHS.externalLink, { updater: request }, EXTERNAL_LINK_TRANSPORT_REFUSALS)
  if (response.kind !== 'body') {
    return { state: 'refused', code: response.kind === 'refused' ? response.code : 'updater-unavailable' }
  }
  const body = response.body
  if (!isRecord(body)) return { state: 'refused', code: 'updater-unavailable' }
  const identity = identityRefusal(body)
  if (identity !== null) return { state: 'refused', code: identity }
  const status = isRecord(body.status) && isRecord({ s: body.status.state }) && typeof body.status.currentVersion === 'string'
    ? (body.status as unknown as AppUpdaterStatus)
    : undefined
  if (body.state === 'ok' && status !== undefined) {
    return { state: 'ok', status }
  }
  if (body.state === 'refused') {
    return {
      state: 'refused',
      code: nonEmpty(body.code) ? body.code : 'updater-refused',
      ...(status === undefined ? {} : { status }),
    }
  }
  return { state: 'refused', code: 'updater-unavailable' }
}

function classifyFeedbackReceipt(input: unknown): DesktopFeedbackOutcome {
  if (!isRecord(input)) return { kind: "unknown", requestId: null, code: null }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: "refused", code: identity }
  const reqId = typeof input.requestId === "string" && input.requestId !== "" ? input.requestId : null
  const at = typeof input.at === "string" && input.at !== "" ? input.at : null
  const code = typeof input.code === "string" && input.code !== "" ? input.code : null
  if (input.state === "accepted" && reqId !== null) {
    return { kind: "accepted", requestId: reqId, at }
  }
  if (input.state === "unavailable") {
    return { kind: "unavailable", code: code ?? "feedback-sink-unavailable" }
  }
  if (input.state === "refused" || input.state === "not-found") {
    return { kind: "refused", code: code ?? "feedback-refused" }
  }
  return { kind: "unknown", requestId: reqId, code }
}

export async function submitDesktopFeedback(request: {
  readonly text: string
  readonly code?: string
  readonly stage?: string
  readonly correlation?: string
}): Promise<DesktopFeedbackOutcome> {
  const text = request.text.trim()
  if (text === "" || text.length > 4000) return { kind: "refused", code: "invalid-feedback-request" }
  const response = await postGovernance(PATHS.feedback, {
    action: "submit",
    text,
    ...(request.code === undefined ? {} : { code: request.code }),
    ...(request.stage === undefined ? {} : { stage: request.stage }),
    ...(request.correlation === undefined ? {} : { correlation: request.correlation }),
  }, FEEDBACK_TRANSPORT_REFUSALS)
  if (response.kind === "refused") return response
  if (response.kind === "unknown") return { kind: "unknown", requestId: null, code: null }
  return classifyFeedbackReceipt(response.body)
}

export async function verifyDesktopFeedback(requestId: string): Promise<DesktopFeedbackOutcome> {
  if (requestId.trim() === "" || requestId.length > 128) return { kind: "refused", code: "invalid-feedback-request" }
  const response = await postGovernance(PATHS.feedback, {
    action: "verify",
    requestId: requestId.trim(),
  }, FEEDBACK_TRANSPORT_REFUSALS)
  if (response.kind === "refused") return response
  if (response.kind === "unknown") return { kind: "unknown", requestId, code: null }
  return classifyFeedbackReceipt(response.body)
}
