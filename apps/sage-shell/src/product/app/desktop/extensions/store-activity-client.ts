/** Renderer side of `/.sage/store` for the 进行中 runs panel (D5.5) and the 账号与设置
 *  credits card (D5.6): the runs list and the funding/usage reads. Main holds the token and
 *  forwards to the Store; this module parses each answer field by field and keeps the last
 *  answer per billing account, so the panel and the card re-read only when the account
 *  changes or the user asks for a refresh. */
import { useSyncExternalStore } from 'react'

import { recordRefusal } from '../ui/reason-copy.js'
import { isStoreSignInCode } from './store-catalog-client.js'

export interface StoreRunRow {
  readonly runId: string
  readonly workflow: string
  readonly nameZh: string
  readonly nameEn: string
  readonly state: string
  readonly waiting: boolean
  readonly cancelRequested: boolean
  readonly done: number
  readonly total: number
  readonly charged: number
  readonly appealDeadline: string
  readonly acceptedAt: string
  readonly appealState: string
  readonly appealNumber: string
  readonly failureCode: string
}

export type StoreRunsState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'read', readonly account: string, readonly items: readonly StoreRunRow[] }
  | { readonly kind: 'signed-out', readonly code: string }
  | { readonly kind: 'unavailable', readonly code: string }

export interface StoreUsageItem {
  readonly id: string
  readonly nameZh: string
  readonly nameEn: string
  readonly runs: number
  readonly charged: number
  readonly monthCharged: number
  readonly reserved: number
}

export interface StoreCreditsRead {
  readonly available: number
  readonly scope: string
  readonly monthCharged: number
  readonly reserved: number
  readonly items: readonly StoreUsageItem[]
}

export type StoreCreditsState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'read', readonly account: string, readonly value: StoreCreditsRead }
  | { readonly kind: 'signed-out', readonly code: string }
  | { readonly kind: 'unavailable', readonly code: string }

/** The funding grammar names a workflow (`appservice/store-contracts.ts`); the credits
 *  answer itself is account-scoped, so the first-party default workflow is only the probe. */
const FUNDING_PROBE_WORKFLOW = 'content-review'

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const str = (value: unknown): string => typeof value === 'string' ? value : ''

/** The Store sends credit amounts as decimal strings; counts arrive as numbers. */
const num = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  return Number.isFinite(parsed) ? parsed : 0
}

/** A run stays in 进行中 while it is live, while its appeal window is open, or while an
 *  appeal is undecided; accepted runs and runs past the window leave the list (PRD 6.2). */
export function isActiveStoreRun(row: StoreRunRow, now: number): boolean {
  if (row.state === 'queued' || row.state === 'running') return true
  if (row.appealState === 'open') return true
  const deadline = Date.parse(row.appealDeadline)
  return row.acceptedAt === '' && Number.isFinite(deadline) && deadline > now
}

function runRowOf(value: unknown): StoreRunRow | undefined {
  if (!isObject(value) || typeof value.run_id !== 'string') return undefined
  const progress = isObject(value.progress) ? value.progress : {}
  const appeal = isObject(value.appeal) ? value.appeal : null
  const appealNumber = appeal === null ? '' : typeof appeal.number === 'string' || typeof appeal.number === 'number' ? String(appeal.number) : ''
  return {
    runId: value.run_id,
    workflow: str(value.workflow),
    nameZh: str(value.workflow_name_zh),
    nameEn: str(value.workflow_name_en),
    state: str(value.state),
    waiting: value.waiting === true,
    cancelRequested: value.cancel_requested === true,
    done: num(progress.done),
    total: num(progress.total),
    charged: num(value.charged),
    appealDeadline: str(value.appeal_deadline),
    acceptedAt: str(value.accepted_at),
    appealState: appeal === null ? '' : str(appeal.state),
    appealNumber,
    failureCode: str(value.failure_code),
  }
}

function usageItemOf(value: unknown): StoreUsageItem | undefined {
  if (!isObject(value)) return undefined
  return {
    id: str(value.id),
    nameZh: str(value.name_zh),
    nameEn: str(value.name_en),
    runs: num(value.runs),
    charged: num(value.charged),
    monthCharged: num(value.month_charged),
    reserved: num(value.reserved),
  }
}

/** Any answer that is not a read is a refusal; a body without a code is the route itself failing. */
const refusalCode = (body: unknown): string =>
  isObject(body) && typeof body.code === 'string' && body.code !== '' ? body.code : 'store-unavailable'

async function readStore(what: string, query: URLSearchParams): Promise<{ readonly ok: true, readonly value: Record<string, unknown> } | { readonly ok: false, readonly code: string }> {
  try {
    const response = await fetch(`/.sage/store?${query.toString()}`)
    const body = await response.json() as unknown
    if (isObject(body) && body.state === 'read' && isObject(body.value)) return { ok: true, value: body.value }
    return { ok: false, code: recordRefusal(what, refusalCode(body)) }
  } catch {
    return { ok: false, code: recordRefusal(what, 'store-unavailable') }
  }
}

const runsFailed = (code: string): StoreRunsState =>
  isStoreSignInCode(code) ? { kind: 'signed-out', code } : { kind: 'unavailable', code }
const creditsFailed = (code: string): StoreCreditsState =>
  isStoreSignInCode(code) ? { kind: 'signed-out', code } : { kind: 'unavailable', code }

// ---- Runs list ----

let runsState: StoreRunsState = { kind: 'loading' }
let runsGeneration = 0
let runsRequested: string | null = null
const runsListeners = new Set<() => void>()

function publishRuns(next: StoreRunsState): void {
  runsState = next
  runsListeners.forEach((listener) => listener())
}

export const storeRunsSnapshot = (): StoreRunsState => runsState

export function subscribeStoreRuns(listener: () => void): () => void {
  runsListeners.add(listener)
  return () => { runsListeners.delete(listener) }
}

export function useStoreRuns(): StoreRunsState {
  return useSyncExternalStore(subscribeStoreRuns, storeRunsSnapshot, storeRunsSnapshot)
}

/** Read the account's runs (newest page). A forced refresh keeps the previous list visible
 *  while the new one is in flight; an account switch shows the loading state again. */
export async function refreshStoreRuns(account: string, force = false): Promise<void> {
  if (!force && runsRequested === account) return
  runsRequested = account
  const mine = ++runsGeneration
  if (runsState.kind !== 'read' || runsState.account !== account) publishRuns({ kind: 'loading' })
  const outcome = await readStore('工作流运行未读取', new URLSearchParams({ view: 'runs', account, offset: '0', filter: 'all' }))
  if (mine !== runsGeneration) return
  if (!outcome.ok) {
    publishRuns(runsFailed(outcome.code))
    return
  }
  const items = (Array.isArray(outcome.value.items) ? outcome.value.items : []).map(runRowOf).filter((row): row is StoreRunRow => row !== undefined)
  publishRuns({ kind: 'read', account, items })
}

// ---- Credits (funding + usage) ----

let creditsState: StoreCreditsState = { kind: 'loading' }
let creditsGeneration = 0
let creditsRequested: string | null = null
const creditsListeners = new Set<() => void>()

function publishCredits(next: StoreCreditsState): void {
  creditsState = next
  creditsListeners.forEach((listener) => listener())
}

export const storeCreditsSnapshot = (): StoreCreditsState => creditsState

export function subscribeStoreCredits(listener: () => void): () => void {
  creditsListeners.add(listener)
  return () => { creditsListeners.delete(listener) }
}

export function useStoreCredits(): StoreCreditsState {
  return useSyncExternalStore(subscribeStoreCredits, storeCreditsSnapshot, storeCreditsSnapshot)
}

/** Read the account's credits balance (funding) and per-workflow usage. Both reads must land;
 *  a half answer is treated as unavailable rather than shown as a plausible-looking number. */
export async function refreshStoreCredits(account: string, force = false): Promise<void> {
  if (!force && creditsRequested === account) return
  creditsRequested = account
  const mine = ++creditsGeneration
  if (creditsState.kind !== 'read' || creditsState.account !== account) publishCredits({ kind: 'loading' })
  const funding = await readStore('credits 余额未读取', new URLSearchParams({ view: 'funding', account, workflow: FUNDING_PROBE_WORKFLOW }))
  if (mine !== creditsGeneration) return
  if (!funding.ok) {
    publishCredits(creditsFailed(funding.code))
    return
  }
  const usage = await readStore('credits 用量未读取', new URLSearchParams({ view: 'usage', account, group: 'workflow' }))
  if (mine !== creditsGeneration) return
  if (!usage.ok) {
    publishCredits(creditsFailed(usage.code))
    return
  }
  const fund = isObject(funding.value.funding) ? funding.value.funding : {}
  const items = (Array.isArray(usage.value.items) ? usage.value.items : []).map(usageItemOf).filter((row): row is StoreUsageItem => row !== undefined)
  publishCredits({
    kind: 'read',
    account,
    value: {
      available: num(fund.available),
      scope: str(fund.scope),
      monthCharged: items.reduce((sum, row) => sum + row.monthCharged, 0),
      reserved: items.reduce((sum, row) => sum + row.reserved, 0),
      items,
    },
  })
}

export function resetStoreActivityForTests(): void {
  runsGeneration += 1
  runsRequested = null
  runsState = { kind: 'loading' }
  runsListeners.clear()
  creditsGeneration += 1
  creditsRequested = null
  creditsState = { kind: 'loading' }
  creditsListeners.clear()
}
