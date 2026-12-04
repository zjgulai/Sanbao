import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import { identityRefusal } from '../client/client-request.js'

function reference(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 256
}

const SESSION_EDITS_PATH = '/.sage/session/edits'
const UNRECOGNISED = 'session-edits-result-unrecognised'

const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: 'invalid-session-request',
  403: 'caller-denied',
  405: 'method-not-allowed',
  413: 'request-too-large',
  415: 'content-type-rejected',
}

export type DesktopSessionEditSubmission =
  | 'unsent'
  | 'accepted'
  | 'effective'
  | 'not-delivered'
  | 'unknown'

export interface DesktopSessionEditVersion {
  readonly version: number
  readonly text: string
  readonly savedAt: string
  readonly requestId: string
  readonly submission: DesktopSessionEditSubmission
  readonly submittedAt: string | null
  readonly code: string | null
}

export interface DesktopSessionEditRecord {
  readonly editId: string
  readonly messageRef: string
  readonly originalText: string
  readonly activeVersion: number
  readonly versions: readonly DesktopSessionEditVersion[]
}

export type DesktopSessionEditSaveOutcome =
  | { readonly kind: 'saved'; readonly record: DesktopSessionEditRecord }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export type DesktopSessionEditResendOutcome =
  | { readonly kind: 'recorded'; readonly version: DesktopSessionEditVersion }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export type DesktopSessionEditVerifyOutcome =
  | { readonly kind: 'checked'; readonly version: DesktopSessionEditVersion; readonly code: string | null }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

const SUBMISSIONS: readonly string[] = ['unsent', 'accepted', 'effective', 'not-delivered', 'unknown']

function parseVersion(value: unknown): DesktopSessionEditVersion | null {
  if (!isRecord(value)) return null
  if (typeof value.version !== 'number' || !Number.isSafeInteger(value.version) || value.version <= 0) return null
  if (typeof value.text !== 'string' || typeof value.savedAt !== 'string' || !reference(value.requestId)) return null
  if (typeof value.submission !== 'string' || !SUBMISSIONS.includes(value.submission)) return null
  if (value.submittedAt !== null && typeof value.submittedAt !== 'string') return null
  if (value.code !== null && typeof value.code !== 'string') return null
  return {
    version: value.version,
    text: value.text,
    savedAt: value.savedAt,
    requestId: value.requestId,
    submission: value.submission as DesktopSessionEditSubmission,
    submittedAt: value.submittedAt,
    code: value.code,
  }
}

export function parseSessionEditRecord(value: unknown): DesktopSessionEditRecord | null {
  if (!isRecord(value) || !reference(value.editId) || !reference(value.messageRef)) return null
  if (typeof value.originalText !== 'string' || typeof value.activeVersion !== 'number' || !Array.isArray(value.versions)) return null
  const versions: DesktopSessionEditVersion[] = []
  for (const candidate of value.versions) {
    const parsed = parseVersion(candidate)
    if (parsed === null) return null
    versions.push(parsed)
  }
  return {
    editId: value.editId,
    messageRef: value.messageRef,
    originalText: value.originalText,
    activeVersion: value.activeVersion,
    versions,
  }
}

async function post(body: Record<string, unknown>): Promise<unknown> {
  const response = await fetch(SESSION_EDITS_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
  })
  const transportRefusal = TRANSPORT_REFUSALS[response.status]
  if (transportRefusal !== undefined) return { state: 'refused', code: transportRefusal }
  if (!response.ok) return { state: 'refused', code: UNRECOGNISED }
  return await response.json()
}

export function classifySessionEditSave(input: unknown): DesktopSessionEditSaveOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') {
    return { kind: 'refused', code: typeof input.code === 'string' && input.code !== '' ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'saved') return { kind: 'refused', code: UNRECOGNISED }
  const record = parseSessionEditRecord(input.record)
  if (record === null) return { kind: 'refused', code: UNRECOGNISED }
  return { kind: 'saved', record }
}

export function classifySessionEditResend(input: unknown): DesktopSessionEditResendOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') {
    return { kind: 'refused', code: typeof input.code === 'string' && input.code !== '' ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'recorded') return { kind: 'refused', code: UNRECOGNISED }
  const version = parseVersion(input.version)
  if (version === null) return { kind: 'refused', code: UNRECOGNISED }
  return { kind: 'recorded', version }
}

export function classifySessionEditVerify(input: unknown): DesktopSessionEditVerifyOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') {
    return { kind: 'refused', code: typeof input.code === 'string' && input.code !== '' ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'checked') return { kind: 'refused', code: UNRECOGNISED }
  const version = parseVersion(input.version)
  if (version === null) return { kind: 'refused', code: UNRECOGNISED }
  const code = input.code === null || input.code === undefined ? null : typeof input.code === 'string' ? input.code : undefined
  if (code === undefined) return { kind: 'refused', code: UNRECOGNISED }
  return { kind: 'checked', version, code }
}

export async function saveDesktopSessionEdit(messageRef: string, text: string): Promise<DesktopSessionEditSaveOutcome> {
  const trimmed = text.trim()
  if (!reference(messageRef) || messageRef.length > 160 || trimmed === '' || trimmed.length > 16_384) {
    return { kind: 'refused', code: 'invalid-session-request' }
  }
  try {
    return classifySessionEditSave(await post({ action: 'save', messageRef, text: trimmed }))
  } catch {
    return { kind: 'unknown' }
  }
}

export async function resendDesktopSessionEdit(editId: string, workspaceRoot?: string): Promise<DesktopSessionEditResendOutcome> {
  if (!reference(editId) || editId.length > 160) {
    return { kind: 'refused', code: 'invalid-session-request' }
  }
  try {
    const body = workspaceRoot === undefined
      ? { action: 'resend', editId }
      : { action: 'resend', editId, workspaceRoot }
    return classifySessionEditResend(await post(body))
  } catch {
    return { kind: 'unknown' }
  }
}

export async function verifyDesktopSessionEdit(editId: string): Promise<DesktopSessionEditVerifyOutcome> {
  if (!reference(editId) || editId.length > 160) {
    return { kind: 'refused', code: 'invalid-session-request' }
  }
  try {
    return classifySessionEditVerify(await post({ action: 'verify', editId }))
  } catch {
    return { kind: 'unknown' }
  }
}
