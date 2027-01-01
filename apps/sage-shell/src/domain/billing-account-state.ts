/**
 * Wave M3 (ADR-0694): Shared pure contracts & parsers for multi-billing accounts,
 * enterprise quote block reasons, and cloud Store resilience states (17 DS1-* screens).
 * Zero Node-only imports so main process and renderer share one single source of truth.
 */
import { isRecord } from '../base/record.js'

export type BillingAccountKind = 'personal' | 'enterprise'
export type BillingAccountRole = 'owner' | 'admin' | 'member'
export type BillingAccountStatus = 'active' | 'disabled' | 'expired' | 'frozen'

export type QuoteBlockReason =
  | 'personal_balance_insufficient'
  | 'member_shared_cap_reached'
  | 'member_enterprise_balance_insufficient'
  | 'admin_enterprise_balance_insufficient'
  | 'enterprise_no_shared_seat'

export interface BillingAccountEntry {
  readonly accountId: string
  readonly kind: BillingAccountKind
  readonly displayName: string
  readonly planLabel: string
  readonly role: BillingAccountRole
  readonly availableCredits: number | null
  readonly cycleQuotaCredits?: number | null
  readonly status: BillingAccountStatus
  readonly disabledReason?: string | null
}

export type BillingAccountStateKind =
  | 'ready'
  | 'needs_initial_selection'
  | 'fallback_personal'
  | 'unavailable'
  | 'unselected'
  | 'none_available'

export interface BillingFallbackNotice {
  readonly previousAccountName: string
  readonly fallbackAccountName: string
  readonly reason: string
}

export interface BillingQuoteBlockContext {
  readonly reason: QuoteBlockReason
  readonly workflowTitle: string
  readonly requiredCredits: number
  readonly availableCredits: number | null
  readonly sharedCapUsed?: number | null
  readonly sharedCapTotal?: number | null
  readonly leadExpertAlias?: string
  readonly billingAccountName?: string
  readonly roleLabel?: string
  readonly billingSource?: string
}

export interface BillingAccountProjection {
  readonly accounts: readonly BillingAccountEntry[]
  readonly activeBillingAccountId: string | null
  readonly initialAccountConfirmed: boolean
  readonly accountState: BillingAccountStateKind
  readonly needsInitialSelection: boolean
  readonly fallbackNotice: BillingFallbackNotice | null
  readonly syncState?: 'ok' | 'failed' | 'auth_error'
  readonly syncErrorKind?: 'signed_out' | 'token_expired' | 'desktop-token-revoked' | 'website_unlinked' | 'network_failed' | 'upgrade_required'
  readonly activationUrl?: string
  readonly lastSyncedAt?: string | null
  readonly activeQuoteBlock?: BillingQuoteBlockContext | null
  readonly initialModal?: 'none' | 'switcher' | 'first-select' | 'switch-confirm'
  readonly pendingSwitchAccountId?: string | null
}

export type StoreResilienceMode =
  | 'none'
  | 'market_unreachable'
  | 'market_offline_readonly'
  | 'workflows_refresh_failed'
  | 'workflows_read_failed'
  | 'workflows_access_denied'
  | 'workflows_slow_loading'

export interface StoreResilienceState {
  readonly mode: StoreResilienceMode
  readonly subVariant?: 'no_beta' | 'org_policy' | 'unconfigured' | 'initial_skeleton' | 'slow_timeout'
  readonly waitedSeconds?: number
  readonly lastSyncedAt?: string | null
}

const KNOWN_QUOTE_BLOCKS: Readonly<Record<string, QuoteBlockReason>> = {
  INSUFFICIENT_CREDITS: 'personal_balance_insufficient',
  personal_balance_insufficient: 'personal_balance_insufficient',
  MEMBER_SHARED_CAP_REACHED: 'member_shared_cap_reached',
  member_shared_cap_reached: 'member_shared_cap_reached',
  MEMBER_ENTERPRISE_BALANCE_INSUFFICIENT: 'member_enterprise_balance_insufficient',
  member_enterprise_balance_insufficient: 'member_enterprise_balance_insufficient',
  ADMIN_ENTERPRISE_BALANCE_INSUFFICIENT: 'admin_enterprise_balance_insufficient',
  admin_enterprise_balance_insufficient: 'admin_enterprise_balance_insufficient',
  ENTERPRISE_NO_SHARED_SEAT: 'enterprise_no_shared_seat',
  enterprise_no_shared_seat: 'enterprise_no_shared_seat',
}

export const STORE_APPEAL_MAX_REASON_LENGTH = 1000
export const STORE_APPEAL_MAX_ITEM_LENGTH = 20

const WORKFLOW_TO_CANONICAL_SLUG: Readonly<Record<string, string>> = {
  'industrial-content-review': 'content-review',
  'industrial-content-audit': 'content-review',
  'product-storyboard': 'storyboard',
  'external-data-collection': 'data-collect',
  'viral-video-replication': 'viral-remake',
}

const CANONICAL_TO_UI_WORKFLOW_SLUG: Readonly<Record<string, string>> = {
  'content-review': 'industrial-content-audit',
  storyboard: 'product-storyboard',
  'data-collect': 'external-data-collection',
  'viral-remake': 'viral-video-replication',
}

export function canonicalizeStoreWorkflowSlug(slug: string): string {
  const trimmed = slug.trim()
  return Object.hasOwn(WORKFLOW_TO_CANONICAL_SLUG, trimmed) ? WORKFLOW_TO_CANONICAL_SLUG[trimmed]! : trimmed
}

export function toDesktopCatalogWorkflowSlug(slug: string): string {
  const canonical = canonicalizeStoreWorkflowSlug(slug)
  return Object.hasOwn(CANONICAL_TO_UI_WORKFLOW_SLUG, canonical) ? CANONICAL_TO_UI_WORKFLOW_SLUG[canonical]! : canonical
}

export function sanitizeActivationUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed.length > 512) return undefined
  if (/[\u0000-\u001f\u007f\s\\]/u.test(trimmed) || trimmed.startsWith('//')) return undefined
  if (trimmed.startsWith('/pages/')) {
    try {
      const parsed = new URL(trimmed, 'https://sagegogo.com')
      if (parsed.origin === 'https://sagegogo.com' && parsed.pathname.startsWith('/pages/')) {
        return trimmed
      }
    } catch {
      return undefined
    }
    return undefined
  }
  try {
    const parsed = new URL(trimmed)
    if (
      parsed.protocol === 'https:'
      && parsed.hostname === 'sagegogo.com'
      && parsed.port === ''
      && parsed.username === ''
      && parsed.password === ''
      && parsed.pathname.startsWith('/')
    ) {
      return trimmed
    }
  } catch {
    return undefined
  }
  return undefined
}

export function normalizeBillingAccountKind(raw: unknown): BillingAccountKind | null {
  if (raw === 'personal') return 'personal'
  if (raw === 'enterprise' || raw === 'business') return 'enterprise'
  return null
}

export function normalizeBillingAccountRole(raw: unknown): BillingAccountRole | null {
  if (raw === 'owner') return 'owner'
  if (raw === 'admin' || raw === 'billing_admin') return 'admin'
  if (raw === 'member') return 'member'
  return null
}

export function normalizeQuoteBlockReason(raw: unknown): QuoteBlockReason | null {
  if (typeof raw !== 'string') return null
  return Object.hasOwn(KNOWN_QUOTE_BLOCKS, raw) ? KNOWN_QUOTE_BLOCKS[raw]! : null
}

export function resolveBillingAccountState(input: {
  readonly accounts: readonly BillingAccountEntry[]
  readonly activeBillingAccountId?: string | null
  readonly initialAccountConfirmed?: boolean
  readonly previousActiveAccount?: {
    readonly accountId: string
    readonly kind: BillingAccountKind
    readonly displayName: string
    readonly disabledReason?: string | null
  } | null
}): {
  readonly accounts: readonly BillingAccountEntry[]
  readonly activeAccount: BillingAccountEntry | null
  readonly activeBillingAccountId: string | null
  readonly accountState: BillingAccountStateKind
  readonly needsInitialSelection: boolean
  readonly fallbackNotice: BillingFallbackNotice | null
} {
  const { accounts } = input
  const initialConfirmed = input.initialAccountConfirmed === true
  const activeList = accounts.filter((a) => a.status === 'active')
  if (activeList.length === 0) {
    return {
      accounts,
      activeAccount: null,
      activeBillingAccountId: null,
      accountState: 'none_available',
      needsInitialSelection: false,
      fallbackNotice: null,
    }
  }
  const requestedId = input.activeBillingAccountId ?? null
  const requested = requestedId === null ? undefined : accounts.find((a) => a.accountId === requestedId)
  const personalFallback = activeList.find((a) => a.kind === 'personal') ?? null
  const prev = input.previousActiveAccount ?? null

  if (
    requested === undefined
    && requestedId !== null
    && prev !== null
    && prev.accountId === requestedId
    && prev.kind === 'enterprise'
    && personalFallback !== null
  ) {
    return {
      accounts,
      activeAccount: personalFallback,
      activeBillingAccountId: personalFallback.accountId,
      accountState: 'fallback_personal',
      needsInitialSelection: false,
      fallbackNotice: {
        previousAccountName: prev.displayName,
        fallbackAccountName: `${personalFallback.displayName}（${personalFallback.planLabel.split(' ')[0] ?? '个人'}）`,
        reason: prev.disabledReason ?? '授权已失效',
      },
    }
  }

  if (!initialConfirmed && activeList.length >= 2) {
    const pick = (requested?.status === 'active' ? requested : activeList[0]) ?? null
    return {
      accounts,
      activeAccount: pick,
      activeBillingAccountId: pick?.accountId ?? null,
      accountState: 'needs_initial_selection',
      needsInitialSelection: true,
      fallbackNotice: null,
    }
  }
  if (requested === undefined) {
    if (activeList.length === 1) {
      return {
        accounts,
        activeAccount: activeList[0]!,
        activeBillingAccountId: activeList[0]!.accountId,
        accountState: 'ready',
        needsInitialSelection: false,
        fallbackNotice: null,
      }
    }
    return {
      accounts,
      activeAccount: null,
      activeBillingAccountId: null,
      accountState: 'unselected',
      needsInitialSelection: false,
      fallbackNotice: null,
    }
  }
  if (requested.status === 'active') {
    return {
      accounts,
      activeAccount: requested,
      activeBillingAccountId: requested.accountId,
      accountState: 'ready',
      needsInitialSelection: false,
      fallbackNotice: null,
    }
  }
  if (requested.kind === 'enterprise' && (requested.status === 'disabled' || requested.status === 'expired') && personalFallback !== null) {
    return {
      accounts,
      activeAccount: personalFallback,
      activeBillingAccountId: personalFallback.accountId,
      accountState: 'fallback_personal',
      needsInitialSelection: false,
      fallbackNotice: {
        previousAccountName: requested.displayName,
        fallbackAccountName: `${personalFallback.displayName}（${personalFallback.planLabel.split(' ')[0] ?? '个人'}）`,
        reason: requested.disabledReason ?? (requested.status === 'expired' ? '授权已到期' : '授权已失效'),
      },
    }
  }
  return {
    accounts,
    activeAccount: requested,
    activeBillingAccountId: requested.accountId,
    accountState: 'unavailable',
    needsInitialSelection: false,
    fallbackNotice: null,
  }
}

const KINDS = new Set<string>(['personal', 'enterprise'])
const ROLES = new Set<string>(['owner', 'admin', 'member'])
const STATUSES = new Set<string>(['active', 'disabled', 'expired', 'frozen'])
const STATES = new Set<string>(['ready', 'needs_initial_selection', 'fallback_personal', 'unavailable', 'unselected', 'none_available'])
const STORE_MODES = new Set<string>([
  'none', 'market_unreachable', 'market_offline_readonly',
  'workflows_refresh_failed', 'workflows_read_failed',
  'workflows_access_denied', 'workflows_slow_loading',
])

function parseEntry(raw: unknown): BillingAccountEntry | null {
  if (!isRecord(raw)) return null
  if (typeof raw.accountId !== 'string' || raw.accountId === '') return null
  const kind = normalizeBillingAccountKind(raw.kind)
  if (kind === null || !KINDS.has(kind)) return null
  if (typeof raw.displayName !== 'string' || typeof raw.planLabel !== 'string') return null
  const role = normalizeBillingAccountRole(raw.role)
  if (role === null || !ROLES.has(role)) return null
  if (typeof raw.status !== 'string' || !STATUSES.has(raw.status)) return null
  if (raw.availableCredits !== null && typeof raw.availableCredits !== 'number') return null
  return {
    accountId: raw.accountId,
    kind,
    displayName: raw.displayName,
    planLabel: raw.planLabel,
    role,
    availableCredits: raw.availableCredits,
    ...(typeof raw.cycleQuotaCredits === 'number' || raw.cycleQuotaCredits === null ? { cycleQuotaCredits: raw.cycleQuotaCredits } : {}),
    status: raw.status as BillingAccountStatus,
    ...(typeof raw.disabledReason === 'string' || raw.disabledReason === null ? { disabledReason: raw.disabledReason } : {}),
  }
}

export function parseBillingAccountProjection(raw: unknown): BillingAccountProjection | null {
  if (!isRecord(raw) || !Array.isArray(raw.accounts)) return null
  const accounts: BillingAccountEntry[] = []
  for (const item of raw.accounts) {
    const parsed = parseEntry(item)
    if (parsed === null) return null
    accounts.push(parsed)
  }
  const activeBillingAccountId = typeof raw.activeBillingAccountId === 'string' ? raw.activeBillingAccountId : null
  const initialAccountConfirmed = raw.initialAccountConfirmed === true
  const derived = resolveBillingAccountState({ accounts, activeBillingAccountId, initialAccountConfirmed })
  const overrideState = typeof raw.accountState === 'string' && STATES.has(raw.accountState)
    ? raw.accountState as BillingAccountStateKind
    : derived.accountState
  const fallbackNotice = isRecord(raw.fallbackNotice)
    && typeof raw.fallbackNotice.previousAccountName === 'string'
    && typeof raw.fallbackNotice.fallbackAccountName === 'string'
    && typeof raw.fallbackNotice.reason === 'string'
    ? {
        previousAccountName: raw.fallbackNotice.previousAccountName,
        fallbackAccountName: raw.fallbackNotice.fallbackAccountName,
        reason: raw.fallbackNotice.reason,
      }
    : derived.fallbackNotice
  let activeQuoteBlock: BillingQuoteBlockContext | null = null
  if (isRecord(raw.activeQuoteBlock)) {
    const reason = normalizeQuoteBlockReason(raw.activeQuoteBlock.reason)
    if (reason !== null && typeof raw.activeQuoteBlock.workflowTitle === 'string' && typeof raw.activeQuoteBlock.requiredCredits === 'number') {
      activeQuoteBlock = {
        reason,
        workflowTitle: raw.activeQuoteBlock.workflowTitle,
        requiredCredits: raw.activeQuoteBlock.requiredCredits,
        availableCredits: typeof raw.activeQuoteBlock.availableCredits === 'number' ? raw.activeQuoteBlock.availableCredits : null,
        ...(typeof raw.activeQuoteBlock.sharedCapUsed === 'number' ? { sharedCapUsed: raw.activeQuoteBlock.sharedCapUsed } : {}),
        ...(typeof raw.activeQuoteBlock.sharedCapTotal === 'number' ? { sharedCapTotal: raw.activeQuoteBlock.sharedCapTotal } : {}),
        ...(typeof raw.activeQuoteBlock.leadExpertAlias === 'string' ? { leadExpertAlias: raw.activeQuoteBlock.leadExpertAlias } : {}),
        ...(typeof raw.activeQuoteBlock.billingAccountName === 'string' ? { billingAccountName: raw.activeQuoteBlock.billingAccountName } : {}),
        ...(typeof raw.activeQuoteBlock.roleLabel === 'string' ? { roleLabel: raw.activeQuoteBlock.roleLabel } : {}),
        ...(typeof raw.activeQuoteBlock.billingSource === 'string' ? { billingSource: raw.activeQuoteBlock.billingSource } : {}),
      }
    }
  }
  const initialModal = raw.initialModal === 'switcher' || raw.initialModal === 'first-select' || raw.initialModal === 'switch-confirm'
    ? raw.initialModal
    : 'none'
  const syncState = raw.syncState === 'failed' || raw.syncState === 'auth_error' ? raw.syncState : 'ok'
  const syncErrorKind = raw.syncErrorKind === 'signed_out' || raw.syncErrorKind === 'token_expired'
    || raw.syncErrorKind === 'desktop-token-revoked'
    || raw.syncErrorKind === 'website_unlinked' || raw.syncErrorKind === 'network_failed'
    || raw.syncErrorKind === 'upgrade_required'
    ? raw.syncErrorKind
    : undefined
  const activationUrl = sanitizeActivationUrl(raw.activationUrl)
  return {
    accounts,
    activeBillingAccountId: overrideState === derived.accountState ? derived.activeBillingAccountId : activeBillingAccountId,
    initialAccountConfirmed,
    accountState: overrideState,
    needsInitialSelection: raw.needsInitialSelection === true || overrideState === 'needs_initial_selection',
    fallbackNotice,
    syncState,
    ...(syncErrorKind === undefined ? {} : { syncErrorKind }),
    ...(activationUrl === undefined ? {} : { activationUrl }),
    ...(typeof raw.lastSyncedAt === 'string' || raw.lastSyncedAt === null ? { lastSyncedAt: raw.lastSyncedAt } : {}),
    activeQuoteBlock,
    initialModal,
    ...(typeof raw.pendingSwitchAccountId === 'string' ? { pendingSwitchAccountId: raw.pendingSwitchAccountId } : {}),
  }
}

export function parseStoreResilience(raw: unknown): StoreResilienceState | null {
  if (!isRecord(raw) || typeof raw.mode !== 'string' || !STORE_MODES.has(raw.mode)) return null
  const subVariant = raw.subVariant === 'no_beta' || raw.subVariant === 'org_policy'
    || raw.subVariant === 'unconfigured' || raw.subVariant === 'initial_skeleton' || raw.subVariant === 'slow_timeout'
    ? raw.subVariant
    : undefined
  return {
    mode: raw.mode as StoreResilienceMode,
    ...(subVariant === undefined ? {} : { subVariant }),
    ...(typeof raw.waitedSeconds === 'number' ? { waitedSeconds: raw.waitedSeconds } : {}),
    ...(typeof raw.lastSyncedAt === 'string' || raw.lastSyncedAt === null ? { lastSyncedAt: raw.lastSyncedAt } : {}),
  }
}
