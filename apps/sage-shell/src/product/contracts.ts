/** Public, product-owned contract between the Sage renderer and its host adapter. */

/** The only state endpoint exposed to the Sage renderer in P0-2. */
export const SAGE_STATE_PATH = '/.sage/state' as const
export const SAGE_BOOTSTRAP_PATH = '/.sage/bootstrap' as const
export const SAGE_DEVICE_PREFERENCES_PATH = '/.sage/device-preferences' as const
export const SAGE_PREFERENCES_PATH = '/.sage/preferences' as const
/** The local settings families — GET reads, POST saves one closed family patch. */
export const SAGE_SETTINGS_PATH = '/.sage/settings' as const
/** P04: the local extensions store — GET reads the user-layer plugin declarations. */
export const SAGE_EXTENSIONS_PATH = '/.sage/extensions' as const
/** T16 (ADR-0477): the community plugin catalog proxy — GET with q/limit returns a
 *  trimmed, peer-annotated slice of the public dsh-plugin-catalog index. */
export const SAGE_EXTENSIONS_CATALOG_PATH = '/.sage/extensions/catalog' as const
/** T17 (ADR-0486): the generational plugin install — GET reads the current job plus the
 *  install ledger fold; POST submits one install (name + spec + mountId + peerRange).
 *  A succeeded install is a NEW GENERATION: it cannot be live before relaunch. */
export const SAGE_EXTENSIONS_INSTALL_PATH = '/.sage/extensions/install' as const

/** The wire shape of one catalog row behind SAGE_EXTENSIONS_CATALOG_PATH. */
export interface PluginCatalogItemView {
  readonly name: string
  readonly title: string
  readonly description: string | null
  readonly version: string | null
  readonly category: string | null
  readonly enginesDsh: string | null
  readonly peerStatus: 'ok' | 'incompatible' | 'unknown'
  readonly publishedAt: string | null
  readonly homepage: string | null
  readonly repository: string | null
}

export interface PluginCatalogReadView {
  readonly state: 'read'
  readonly capturedAt: string
  readonly query: string
  readonly total: number
  readonly items: readonly PluginCatalogItemView[]
}
/** ADR-0334: the instance credential surface (`describe` / `set`); values are write-only. */
export const SAGE_CREDENTIALS_PATH = '/.sage/credentials' as const
/** ADR-0339: the saved-model-routes surface. */
export const SAGE_MODEL_CONFIG_PATH = '/.sage/model-config' as const
export const SAGE_LOGIN_PATH = '/.sage/login' as const
export const SAGE_LOGOUT_PATH = '/.sage/logout' as const

/** The only action endpoint exposed to the Sage renderer in P0-2. */
export const SAGE_ACTIONS_PATH = '/.sage/actions' as const

/** The sole custom-scheme authority accepted by the Sage product surface. */
export const SAGE_APP_ORIGIN = 'dsh-app://app' as const

/** A stalled host request must resolve to the renderer's recoverable state rather than hang the page. */
/** ADR-0300: the side preview's fixed width — one home for the main-owned WebContentsView
 *  placement and the renderer's layout avoidance of the same panel. */
export const SAGE_PREVIEW_PANEL_WIDTH = 512

export const SAGE_REQUEST_TIMEOUT_MS = 5_000
/** Longer bound for interactive session operations (send, resume, stop, side-chat mutations, promote). */
export const SAGE_SESSION_OPERATION_TIMEOUT_MS = 30_000

/**
 * Refusals whose answer is a pure function of the loaded publication and the observed runtime:
 * re-asking with the same facts yields the same answer, so `retryable: true` would sell an
 * ineffective retry (e.g. the published runtime half disagreeing with the running one — every
 * attempt fails identically until a re-publish). The caller's next step is a re-publish or an
 * update, never a retry.
 *
 * ONE home by contract: main grades retryability from this set on the admission failure, and the
 * renderer grades the same codes in `retryableForRefusal`. Two consumers, one fact — a second
 * literal list would drift silently, and the drift would show up as a user reading two different
 * next steps for the same refusal.
 */
export const SAGE_STATIC_REFUSAL_CODES: ReadonlySet<string> = new Set([
  'matrix-pair-not-found',
  'matrix-not-found',
  'matrix-ambiguous',
  'matrix-request-invalid',
])

/**
 * Strict CSP for the privileged Sage document (ADR-0178): no frames, no objects, no
 * embeddable ancestors; inline script/style from the self-owned document and same-origin
 * fetch only. This is a defense-in-depth layer on top of the main-owned frame policy,
 * never a substitute for it.
 */
export const SAGE_DOCUMENT_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; font-src 'self'; frame-src 'none'; child-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'" as const

/**
 * Keep the custom-scheme contract exact: no alternate port, credentials, query, or arbitrary
 * fragment. The only accepted fragments are the isolated Excel review document T-W3-04 opens in
 * its own privileged window (the review id is a UUID v4 minted by main) and the exact
 * SAGE-W4-03 matter-clipper document fragment.
 */
export const SAGE_EXCEL_DIFF_HASH_PREFIX = '#excel-diff=' as const
export const SAGE_MATTER_CLIPPER_HASH = '#matter-clipper' as const
const EXCEL_DIFF_HASH = /^#excel-diff=[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

export function excelDiffPanelHash(reviewId: string): string {
  return `${SAGE_EXCEL_DIFF_HASH_PREFIX}${reviewId}`
}

export function excelDiffReviewIdFromHash(hash: string): string | null {
  if (!EXCEL_DIFF_HASH.test(hash)) return null
  return hash.slice(SAGE_EXCEL_DIFF_HASH_PREFIX.length)
}

export function isExactSageAppUrl(url: URL): boolean {
  return url.protocol === 'dsh-app:'
    && url.hostname === 'app'
    && url.port === ''
    && url.username === ''
    && url.password === ''
    && url.search === ''
    && (url.hash === '' || excelDiffReviewIdFromHash(url.hash) !== null || url.hash === SAGE_MATTER_CLIPPER_HASH)
}

/** Runtime availability states that are intentionally narrower than business workflow state. */
export const SAGE_RUNTIME_STATUSES = ['ready', 'unavailable', 'recovering'] as const

export type SageRuntimeStatus = (typeof SAGE_RUNTIME_STATUSES)[number]

/** Safe, renderer-facing projection of adapter availability. */
export interface SageViewState {
  readonly status: SageRuntimeStatus
  readonly message: string
  readonly retryable: boolean
}

/** P0-2 deliberately exposes one fail-closed action only. */
export interface SageRetryIntent {
  readonly type: 'retry'
}

export type SageActionIntent = SageRetryIntent
