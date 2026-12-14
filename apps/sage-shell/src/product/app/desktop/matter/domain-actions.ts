/** T9 domain Ticket client half, extracted from `lifecycle-actions.ts` for the
 *  desktop 800-line contract (Wave 144). Same wire calls, same parsers — the
 *  module boundary only relocates the family. `lifecycle-actions.ts` re-exports
 *  this file so existing `client.ts` star-export consumers keep working. */
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'

/** T9: one domain Ticket as the Panel reads it — the sealed ledger row's own shape. */
export interface DesktopDomainTicket {
  readonly ticketId: string
  readonly threadKey: string
  readonly state: 'pending' | 'confirmed' | 'running' | 'ended'
  readonly mandate: {
    readonly policyVersion: string
    readonly scope: Record<string, unknown>
    readonly matchedRules: readonly string[]
    readonly grantedAt: string
  }
  readonly triggerKeys: readonly string[]
  readonly summary: string
  readonly instruction: string
  readonly createdAt: string
  readonly decidedAt: string | null
  readonly endedAt: string | null
  readonly endReason: 'succeeded' | 'failed' | 'rejected' | 'executor-unbound' | null
  readonly lastDispatch: { readonly at: string; readonly code: string | null } | null
}

export type DesktopDomainSource =
  | {
    readonly kind: 'fs-watch'
    readonly watchId: string
    readonly directory: string
    readonly armed: boolean
    readonly reason: string | null
  }
  | {
    readonly kind: 'schedule'
    readonly scheduleId: string
    readonly armed: boolean
    readonly reason: string | null
  }
  | {
    readonly kind: 'webhook'
    readonly sourceId: string
    readonly armed: boolean
    readonly reason: string | null
    readonly endpointUrl?: string
  }

/** T9: the `domain` state slot — tickets and the armed Source roster in one read. */
export type DesktopDomain =
  | { readonly state: 'read'; readonly tickets: readonly DesktopDomainTicket[]; readonly sources: readonly DesktopDomainSource[] }
  | { readonly state: 'unavailable'; readonly reason: string }

function parseDomainTicket(input: unknown): DesktopDomainTicket | null {
  if (!isRecord(input)
    || typeof input.ticketId !== 'string' || input.ticketId === ''
    || typeof input.threadKey !== 'string'
    || (input.state !== 'pending' && input.state !== 'confirmed' && input.state !== 'running' && input.state !== 'ended')
    || !isRecord(input.mandate)
    || typeof input.mandate.policyVersion !== 'string'
    || !isRecord(input.mandate.scope)
    || !Array.isArray(input.mandate.matchedRules) || !input.mandate.matchedRules.every((rule) => typeof rule === 'string')
    || typeof input.mandate.grantedAt !== 'string'
    || !Array.isArray(input.triggerKeys) || !input.triggerKeys.every((key) => typeof key === 'string')
    || typeof input.summary !== 'string'
    || typeof input.instruction !== 'string'
    || typeof input.createdAt !== 'string'
    || (input.decidedAt !== null && typeof input.decidedAt !== 'string')
    || (input.endedAt !== null && typeof input.endedAt !== 'string')
    || (input.endReason !== null && input.endReason !== 'succeeded' && input.endReason !== 'failed' && input.endReason !== 'rejected' && input.endReason !== 'executor-unbound')) return null
  if (input.lastDispatch !== null) {
    if (!isRecord(input.lastDispatch) || typeof input.lastDispatch.at !== 'string'
      || (input.lastDispatch.code !== null && typeof input.lastDispatch.code !== 'string')) return null
  }
  return input as unknown as DesktopDomainTicket
}

function parseDomainSource(input: unknown): DesktopDomainSource | null {
  if (!isRecord(input) || typeof input.armed !== 'boolean'
    || (input.reason !== null && typeof input.reason !== 'string')) return null
  if (input.kind === 'fs-watch') {
    if (typeof input.watchId !== 'string' || input.watchId === ''
      || typeof input.directory !== 'string') return null
    return input as unknown as DesktopDomainSource
  }
  if (input.kind === 'schedule') {
    if (typeof input.scheduleId !== 'string' || input.scheduleId === '') return null
    return input as unknown as DesktopDomainSource
  }
  if (input.kind === 'webhook') {
    if (typeof input.sourceId !== 'string' || input.sourceId === '') return null
    if (input.endpointUrl !== undefined && typeof input.endpointUrl !== 'string') return null
    return input as unknown as DesktopDomainSource
  }
  return null
}

export function parseDomain(input: unknown): DesktopDomain | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (input.state === 'unavailable') {
    return typeof input.reason === 'string' && input.reason !== ''
      ? { state: 'unavailable', reason: input.reason }
      : null
  }
  if (!Array.isArray(input.tickets) || !Array.isArray(input.sources)) return null
  const tickets: DesktopDomainTicket[] = []
  for (const entry of input.tickets) {
    const ticket = parseDomainTicket(entry)
    if (ticket === null) return null
    tickets.push(ticket)
  }
  const sources: DesktopDomainSource[] = []
  for (const entry of input.sources) {
    const source = parseDomainSource(entry)
    if (source === null) return null
    sources.push(source)
  }
  return { state: 'read', tickets, sources }
}

/** T9: the one domain write — the Panel card's 确认/驳回 ride it together. The
 *  receipt carries the Ticket row itself so the card can re-render in place. */
export type DesktopDomainTicketWriteOutcome =
  | { readonly kind: 'saved'; readonly ticket: DesktopDomainTicket }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unavailable' }

export async function writeDesktopDomainTicket(ticketId: string, action: 'confirm' | 'reject'): Promise<DesktopDomainTicketWriteOutcome> {
  try {
    const response = await fetch('/.sage/domain', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation: 'decide', ticketId, action }),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json().catch(() => undefined)
    if (!isRecord(result)) return { kind: 'unavailable' }
    if (result.state === 'saved') {
      const ticket = parseDomainTicket(result.ticket)
      return ticket === null ? { kind: 'unavailable' } : { kind: 'saved', ticket }
    }
    if (result.state === 'refused' && typeof result.code === 'string' && result.code !== '') {
      return { kind: 'refused', code: result.code }
    }
    return { kind: 'unavailable' }
  } catch {
    return { kind: 'unavailable' }
  }
}

export type DesktopDomainSourceType = 'fs-watch' | 'schedule' | 'webhook'

export type DesktopDomainSourceSavePayload =
  | {
    readonly sourceType: 'fs-watch'
    readonly id: string
    readonly name?: string | null
    readonly directory: string
    readonly instruction: string
    readonly workspaceId?: string | null
    readonly expertRef?: string | null
    readonly matterRef?: string | null
    readonly enabled?: boolean
    readonly autoDispatch?: boolean
  }
  | {
    readonly sourceType: 'schedule'
    readonly id: string
    readonly workspaceId?: string | null
    readonly expertRef?: string | null
    readonly matterRef?: string | null
    readonly enabled?: boolean
    readonly autoDispatch?: boolean
  }
  | {
    readonly sourceType: 'webhook'
    readonly id: string
    readonly kind?: 'github'
    readonly secret: string
    readonly prompt?: string | null
    readonly workspaceId?: string | null
    readonly expertRef?: string | null
    readonly matterRef?: string | null
    readonly enabled?: boolean
    readonly autoDispatch?: boolean
  }

export type DesktopDomainSourceWriteRequest =
  | ({ readonly operation: 'source-save' } & DesktopDomainSourceSavePayload)
  | { readonly operation: 'source-toggle'; readonly sourceType: DesktopDomainSourceType; readonly id: string; readonly enabled: boolean }
  | { readonly operation: 'source-remove'; readonly sourceType: DesktopDomainSourceType; readonly id: string }

export type DesktopDomainSourceWriteOutcome =
  | { readonly kind: 'sources-saved'; readonly sources: readonly DesktopDomainSource[] }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unavailable' }

/** E2E-12 (A03): persists and toggles domain trigger sources using server-resolved workspaceId. */
export async function writeDesktopDomainSource(request: DesktopDomainSourceWriteRequest): Promise<DesktopDomainSourceWriteOutcome> {
  try {
    const response = await fetch('/.sage/domain', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json().catch(() => undefined)
    if (!isRecord(result)) return { kind: 'unavailable' }
    if (result.state === 'sources-saved' && Array.isArray(result.sources)) {
      const sources: DesktopDomainSource[] = []
      for (const entry of result.sources) {
        const parsed = parseDomainSource(entry)
        if (parsed !== null) sources.push(parsed)
      }
      return { kind: 'sources-saved', sources }
    }
    if (result.state === 'refused' && typeof result.code === 'string' && result.code !== '') {
      return { kind: 'refused', code: result.code }
    }
    return { kind: 'unavailable' }
  } catch {
    return { kind: 'unavailable' }
  }
}
