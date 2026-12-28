import { parseCommerceStoresRequest, parseMatterIntakeWriteRequest } from './commerce-intake-parser.js'
import { parseCloudCommerceRequest, parseCloudCommerceAction } from './cloud-commerce-contracts.js'
import { isAutomationWorkflowRef, type AutomationContentKind, type AutomationWorkflowRef } from '../domain/automation-workflow.js'
import { parseDiagnosticAction } from '../domain/evo-contracts.js'
/** Pure route skeleton for the main-owned /.sage/* surface (spec §3.1). */
import type {
  AcceptanceDecisionRequest,
  ApprovalAnswerRequest,
  AttachmentAdoptRequest,
  ApprovalGrantScope,
  AutomationMisfirePolicy,
  AutomationSchedule,
  AutomationDefinition,
  AutomationWriteRequest,
  BusinessActionIntentV1,
  CompanionBrowserBounds,
  DisplayPreferenceValues,
  ExcelDiffConfirmRequest,
  ExcelDiffLocalRequest,
  ExternalLinkRouteRequest,
  InputSelectionKind,
  NotificationWriteRequest,
  ProjectionReadCandidate,
  ProjectionReadValue,
  ServiceDeps,
  SessionSuggestionsRequest,
  SettingsWriteRequest,
  WorkspaceAdoptRequest,
  WorkspaceMeta,
  WorkspaceMutationRequest,
} from './contracts.js'
import { MAX_KNOWLEDGE_IMPORT_BYTES, MAX_KNOWLEDGE_IMPORT_CHARS, MAX_SKILL_INSTALL_FILES, MAX_SKILL_INSTALL_FILE_CHARS, MAX_SKILL_INSTALL_TOTAL_CHARS, REGRESSION_EVIDENCE_REF, SKILL_INSTALL_PATH, parseAccessibilityPatch, parseGeneralSettingsPatch, parseNotificationPatch, parseOnboardingPatch, parseShortcutSettingsPatch, parseTokenLimitPatch, parseUiSessionPatch, parseUsageThresholdPatch } from './contracts.js'
import type { BillingWriteRequest, DomainSourceSavePayload, DomainSourceType, DomainTicketWriteRequest, GraphEntityFactDraft, GraphWriteRequest, InboxChannelWriteRequest, InboxMessageWriteRequest, KnowledgeBaseCreateRequest, CollaborationWriteRequest, ExpertWriteRequest, MarketV2InstallActionRequest, McpRouteWriteRequest, MemoryWriteRequest, PluginInstallRouteRequest, RepoWikiGenerateRequest, ReviewWriteRequest, StorefrontDraftRequest, TeamWriteRequest, WorkspaceRuleWriteRequest } from './contracts.js'
import { parseSageActionIntentV2 } from './command-contracts.js'
import { isDeviceDraftId } from './draft-custody-admission.js'
import type { SageActionIntentV2, SageDispatchIntent } from './command-contracts.js'
import { MAX_SAGE_ACTION_BYTES, MAX_SAGE_SESSION_SEND_BYTES, MAX_SAGE_SESSION_TEXT_CHARS, serviceJson } from './errors.js'
import { normalizeSessionClientRequestId } from './session-send-idempotency.js'
import type { ProjectionReadOperation, ProjectionReadScope } from './projection-read-admission.js'
import { isIso } from '../base/time.js'
import { isValidAutomationSchedule } from '../base/automation-schedule.js'
import type { ExternalSourceRange, KnowledgeOwnershipScope } from '../domain/evo-contracts.js'

const BUSINESS_LIFECYCLE_PATHS: ReadonlySet<string> = new Set([
  '/.sage/state',
  '/.sage/bootstrap',
  '/.sage/device-preferences',
  '/.sage/login',
  '/.sage/logout',
])
const SAGE_STATE_PATH = '/.sage/state'
const SAGE_BOOTSTRAP_PATH = '/.sage/bootstrap'
const SAGE_DEVICE_PREFERENCES_PATH = '/.sage/device-preferences'
/** One route, two method records — GET reads the local settings families, POST saves one family patch. */
const SAGE_SETTINGS_PATH = '/.sage/settings'
/** P04: the local extensions store — GET reads the user-layer plugin declarations. */
const SAGE_EXTENSIONS_PATH = '/.sage/extensions'
const SAGE_EXTENSIONS_CATALOG_PATH = '/.sage/extensions/catalog'
/** T6: the MCP server layer — GET reads the patch rows folded with the live tool registry,
 *  POST saves/deletes one row. Same local-system family as the extensions store it edits. */
const SAGE_EXTENSIONS_MCP_PATH = '/.sage/extensions/mcp'
/** T17 (ADR-0486): the generational plugin-install route — GET reads the job + ledger
 *  fold, POST submits one install. */
const SAGE_EXTENSIONS_INSTALL_PATH = '/.sage/extensions/install'
/** T12: the local knowledge-base write half. The read half rides `/.sage/state`'s readout. */
const SAGE_KNOWLEDGE_BASES_PATH = '/.sage/knowledge/bases'
/** BR-65: main-owned source picks — the only provenance seam for byte-carrying writes. */
const SAGE_IMPORT_SOURCE_PICK_PATH = '/.sage/knowledge/import-source-pick'
const SAGE_SKILL_SOURCE_PICK_PATH = '/.sage/extensions/skill-source-pick'
/** R8: the detail half of the knowledge family — open one named base. The list half rides
 *  `/.sage/state`'s readout, and the write half is `/.sage/knowledge/bases`. */
const SAGE_KNOWLEDGE_DETAIL_PATH = '/.sage/knowledge/detail'
/** A07 / E2E-12: explicit on-demand repoWiki generation over an admitted workspace. */
const SAGE_KNOWLEDGE_WIKI_GENERATE_PATH = '/.sage/knowledge/wiki/generate'
/** R5: the acceptance decision write. The read half rides `/.sage/state`'s acceptance slot. */
const SAGE_ACCEPTANCE_DECIDE_PATH = '/.sage/acceptance/decide'
/** R10: the notification write half. The read half rides `/.sage/state`'s notifications slot. */
const SAGE_NOTIFICATIONS_PATH = '/.sage/notifications'
/** R11: the automation write half. The read half rides `/.sage/state`'s automation slot. */
const SAGE_AUTOMATION_PATH = '/.sage/automation'
/** T9: the domain Ticket decide write. The read half rides `/.sage/state`'s `domain` slot. */
const SAGE_DOMAIN_PATH = '/.sage/domain'
/** QDR.P07: the collaboration write half (project / issue create + status move).
 *  The read half rides `/.sage/state`'s readout, same split as the knowledge family. */
const SAGE_COLLABORATION_PATH = '/.sage/collaboration'
/** CTX-01B: the only product route allowed to select/replace the main-owned active matter. */
const SAGE_CONTEXT_SELECT_PATH = '/.sage/context/select'
const SAGE_ACTIONS_PATH = '/.sage/actions'
/** Ticket 025: mint the single pre-execution confirmation card for one exact intent. */
const SAGE_ACTIONS_PREPARE_PATH = '/.sage/actions/prepare'
const SAGE_LOGIN_PATH = '/.sage/login'
const SAGE_LOGOUT_PATH = '/.sage/logout'
/** WSX-06: read-only directory preview issuing a single-use candidateToken without calling Host. */
const SAGE_WORKSPACE_PICK_PATH = '/.sage/workspace/pick'
/** Ticket 010: adoption is its own POST; it is not a matter action and never walks the pipeline. */
const SAGE_WORKSPACE_ADOPT_PATH = '/.sage/workspace/adopt'
/** Ticket 012 (write half): rename / delete-registration / reorder share one POST and stay out of
 *  the matter pipeline — they are workspace-surface mutations, not business actions. */
const SAGE_WORKSPACE_MUTATE_PATH = '/.sage/workspace/mutate'
/** Ticket 013: the file-reference surface, one route per verb (candidates / reference / use). */
const SAGE_FILES_CANDIDATES_PATH = '/.sage/workspace/files/candidates'
const SAGE_FILES_REFERENCE_PATH = '/.sage/workspace/files/reference'
const SAGE_FILES_USE_PATH = '/.sage/workspace/files/use'
/** Ticket 002: the draft surface — create from an input, edit, and confirm (which runs the pipeline). */
const SAGE_DRAFT_CREATE_PATH = '/.sage/draft/create'
const SAGE_DRAFT_UPDATE_PATH = '/.sage/draft/update'
const SAGE_DRAFT_CONVERT_PATH = '/.sage/draft/convert'
const SAGE_DRAFT_RECONCILE_PATH = '/.sage/draft/reconcile'
/** Ticket 025: the draft flow's single pre-execution confirmation card (main builds the intent). */
const SAGE_DRAFT_PREPARE_CONFIRM_PATH = '/.sage/draft/prepare-confirm'
const SAGE_DRAFT_KICKOFF_PLAN_PATH = '/.sage/draft/kickoff-plan'
/** Ticket 011: one route for the three named link operations. */
const SAGE_MATTER_LINK_PATH = '/.sage/matter/link'
/** Ticket 005: one route admitting a prompt; the answer is the base's own acknowledgement. */
import { parseKnowledgeSelectionIntent } from '../domain/evo-contracts.js'

const SAGE_SESSION_SEND_PATH = '/.sage/session/send'
/** Ticket 006: stop / resume / edit-or-remove a pending item. */
const SAGE_SESSION_STOP_PATH = '/.sage/session/stop'
const SAGE_SESSION_RESUME_PATH = '/.sage/session/resume'
const SAGE_SESSION_PENDING_PATH = '/.sage/session/pending'
/** Ticket 008: edit/remove one still-pending queue occurrence. */
const SAGE_SESSION_QUEUE_PATH = '/.sage/session/queue'
/** Ticket 009: cold history — list the runs / read one run's detail (pure page reads). */
const SAGE_SESSION_HISTORY_PATH = '/.sage/session/history'
/** ADR-0297: the read-only attempt-status entry (reconciliation for an unknown send). */
const SAGE_SESSION_ATTEMPT_STATUS_PATH = '/.sage/session/attempt-status'
/** C14 (ADR-0546 B3): rename one matter's bound session — metadata write over the session's
 *  own durable title fact (the base's `session/title` event; never a second title home). */
const SAGE_SESSION_TITLE_PATH = '/.sage/session/title'
/** ADR-0298: the live session stream (SSE) — assistant chunks while a turn runs. */
const SAGE_SESSION_STREAM_PATH = '/.sage/session/stream'
/** CUX-14 (B4): post-turn model-generated follow-up suggestions. */
const SAGE_SESSION_SUGGESTIONS_PATH = '/.sage/session/suggestions'
/** Ticket 034: the clarification loop's one named write (the read rides the state poll). */
const SAGE_SESSION_CLARIFICATION_ANSWER_PATH = '/.sage/session/clarification-answer'
/** Ticket 035: the message anchors — read the rail / locate one run's message (pure history reads). */
const SAGE_SESSION_ANCHORS_PATH = '/.sage/session/anchors'
/** Ticket 036: the sent-message edit versions — save / resend (same send entry) / verify. */
const SAGE_SESSION_EDITS_PATH = '/.sage/session/edits'
const SAGE_SESSION_MESSAGE_FLAGS_PATH = '/.sage/session/message-flags'
/** Ticket 038: the input-area selectors — select / clear one per-request skill-or-plugin ref. */
const SAGE_SESSION_SELECTIONS_PATH = '/.sage/session/selections'
/** Ticket 039: the plan/goal mode — read the projection / switch it (one named request). */
const SAGE_SESSION_PLAN_MODE_PATH = '/.sage/session/plan-mode'
/** Ticket 041: the approval wait — answer one wait / withdraw one wait (two named writes). */
const SAGE_SESSION_APPROVAL_ANSWER_PATH = '/.sage/session/approval-answer'
const SAGE_SESSION_APPROVAL_WITHDRAW_PATH = '/.sage/session/approval-withdraw'
const SAGE_APPROVAL_GRANTS_REVOKE_PATH = '/.sage/approval-grants/revoke'
/** Ticket 043: one bounded terminal scrollback page (read-only observation). */
const SAGE_SESSION_TERMINAL_READ_PATH = '/.sage/session/terminal-read'
/** Ticket T3: one bounded job output-ring page (read-only observation). */
const SAGE_SESSION_JOB_READ_PATH = '/.sage/session/job-read'
/** Ticket T4: the two dsh-schedule management writes (create binds the admitted matter's session;
 *  delete removes a catalog-listed row). */
const SAGE_SESSION_SCHEDULE_PATH = '/.sage/session/schedule'
/** Ticket 048: the feedback entry — submit (text + structured diagnostics) / verify one receipt. */
const SAGE_FEEDBACK_PATH = '/.sage/feedback'
/** Ticket 020/047: the one write port for the eight display preferences. */
const SAGE_PREFERENCES_PATH = '/.sage/preferences'
/** ADR-0441 / B6: one Playbook write — save (frame 22) or run (frame 59). */
const SAGE_PLAYBOOK_PATH = '/.sage/playbook'
/** ADR-0334: the instance credential surface (`describe` / `set`); values are write-only. */
const SAGE_CREDENTIALS_PATH = '/.sage/credentials'
/** ADR-0339: the saved-model-routes surface (list / save-route / remove-route / test-connection). */
const SAGE_MODEL_CONFIG_PATH = '/.sage/model-config'
/** Ticket 014: the attachment chain — pick (candidate only), upload the sealed version, cancel. */
const SAGE_ATTACHMENT_PICK_PATH = '/.sage/attachments/pick'
const SAGE_ATTACHMENT_UPLOAD_PATH = '/.sage/attachments/upload'
const SAGE_ATTACHMENT_CANCEL_PATH = '/.sage/attachments/cancel'
const SAGE_ATTACHMENT_ADOPT_PATH = '/.sage/attachments/adopt'
const SAGE_ATTACHMENT_THUMBNAIL_PATH = '/.sage/attachments/thumbnail'
/** Adopt chunks carry base64 file bytes — the only /.sage/ route whose body exceeds the 4 KB
 *  action cap. 256 KiB covers a 128 KiB raw chunk (~171 KiB base64) plus JSON overhead. */
const MAX_ATTACHMENT_ADOPT_BODY_BYTES = 256 * 1024
/** Ticket 021: one read-only search query (matters local + base session content). */
const SAGE_SEARCH_PATH = '/.sage/search'
/** Ticket 024: side-chat create / send / read / return-to-main. */
const SAGE_SIDE_CHAT_PATH = '/.sage/side-chats'
/** R12: the one exportable diagnostics bundle — versions, platform and check tri-states only. */
const SAGE_DIAGNOSTICS_EXPORT_PATH = '/.sage/diagnostics/export'
/** CUX-15 (B5): cross-matter attention aggregation across approvals, clarifications and failures. */
const SAGE_ATTENTION_PATH = '/.sage/attention'
/** NA-06: reveal the main-owned crash-dumps directory in the OS file manager. */
const SAGE_DIAGNOSTICS_OPEN_CRASH_DUMPS_PATH = '/.sage/diagnostics/open-crash-dumps'
/** R13: the artifact version history and the two-version diff (read-only observations). */
const SAGE_ARTIFACTS_VERSIONS_PATH = '/.sage/artifacts/versions'
const SAGE_ARTIFACTS_DIFF_PATH = '/.sage/artifacts/diff'
/** Ticket 015: artifact cards (observe) and the one side-preview (open/close/retry). */
const SAGE_ARTIFACTS_OBSERVE_PATH = '/.sage/artifacts/observe'
const SAGE_ARTIFACTS_OPEN_PATH = '/.sage/artifacts/open'
const SAGE_ARTIFACTS_CLOSE_PATH = '/.sage/artifacts/close'
const SAGE_ARTIFACTS_RETRY_PATH = '/.sage/artifacts/retry'
/** Ticket 033: the preview layout switch and the controlled external-link entry. */
const SAGE_ARTIFACTS_FULLSCREEN_PATH = '/.sage/artifacts/fullscreen'
/** Ticket 044: the separate preview window — open / close (explicit actions only). */
const SAGE_ARTIFACTS_WINDOW_PATH = '/.sage/artifacts/window'
const SAGE_EXTERNAL_LINK_PATH = '/.sage/external-link'
/** Ticket 027: the edit-draft family — one route per verb. */
const SAGE_EDIT_DRAFTS_CREATE_PATH = '/.sage/edit-drafts/create'
const SAGE_EDIT_DRAFTS_UPDATE_PATH = '/.sage/edit-drafts/update'
const SAGE_EDIT_DRAFTS_DIFF_PATH = '/.sage/edit-drafts/diff'
const SAGE_EDIT_DRAFTS_PREPARE_WRITEBACK_PATH = '/.sage/edit-drafts/prepare-writeback'
const SAGE_EDIT_DRAFTS_WRITEBACK_PATH = '/.sage/edit-drafts/writeback'
/** Ticket 029: matter administration — archive / restore / batch / rename. */
const SAGE_MATTER_ADMIN_PATH = '/.sage/matter-admin'
/** T-W3-04: the isolated spreadsheet review. Open/read/discard are local-system reads; confirm is
 *  the one protected-effect write and runs the session-core precheck. */
const SAGE_EXCEL_DIFF_PATH = '/.sage/excel-diff'
const SAGE_EXCEL_DIFF_CONFIRM_PATH = '/.sage/excel-diff/confirm'
/** Ticket 031: one bounded read of a workspace run-log page. */
const SAGE_RUN_LOG_PATH = '/.sage/run-log'
/** Ticket 032: the plan deliverable + the two-stage step dispatch. */
const SAGE_PLANS_PATH = '/.sage/plans'
/** Figma expert directory (S027/S030/S032): user-created experts and teams, device-local. */
const SAGE_EXPERTS_PATH = '/.sage/experts'
const SAGE_EXPERT_TEAMS_PATH = '/.sage/teams'
/** Figma memory domain (S070): distilled personal memory items + auto-memory settings. */
const SAGE_MEMORY_PATH = '/.sage/memory'
/** Figma workspace-rules domain (帧 17): workspace-scoped convention rules + versions. */
const SAGE_WORKSPACE_RULES_PATH = '/.sage/workspace-rules'
/** T6-5 (W3): workspace storefront draft preview/publish route. */
const SAGE_WORKSPACE_STOREFRONT_PATH = '/.sage/workspace/storefront'
/** Figma review domain (S023): multi-expert review reports + findings. */
const SAGE_REVIEWS_PATH = '/.sage/reviews'
const SAGE_KNOWLEDGE_GRAPH_PATH = '/.sage/knowledge/graph'
const SAGE_INBOX_CHANNELS_PATH = '/.sage/inbox/channels'
const SAGE_INBOX_MESSAGES_PATH = '/.sage/inbox/messages'
const SAGE_BILLING_PATH = '/.sage/billing'
const SAGE_CLOUD_COMMERCE_PATH = '/.sage/cloud-commerce'
const SAGE_COMMERCE_STORES_PATH = '/.sage/commerce/stores'
const SAGE_MATTER_INTAKE_SCAN_PATH = '/.sage/matter/intake/scan'
const SAGE_MATTER_INTAKE_WRITE_PATH = '/.sage/matter/intake/write'

/** WT-02D.1 routing predicate: every /.sage/* pathname is terminated by the main-owned app service (single owner). */
export function isSageServicePath(pathname: string): boolean {
  return pathname.startsWith('/.sage/')
}

/** Scheme-level twin of {@link isSageServicePath}: service reads are query-driven by the
 *  route grammar (catalog q/limit/v/mode, artifact/item ids), so the document-exact URL
 *  rule must not reject them. Credentials, port and fragment stay refused. */
export function isSageServiceUrl(url: URL): boolean {
  return url.protocol === 'dsh-app:'
    && url.hostname === 'app'
    && url.port === ''
    && url.username === ''
    && url.password === ''
    && url.hash === ''
    && isSageServicePath(url.pathname)
}

/** Transport-layer denials stay uncacheable, matching the P0-2 adapter's json() shape. */
function transportDenial(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { 'cache-control': 'no-store', ...headers } })
}

/** CTX-01C (ADR-0324): the admission's own typed failure is the honest diagnosis fact, so it
 * rides the wire unchanged. The generic blocked() envelope used to rewrite every failure's stage
 * to 'read-policy', which hid the real failing step from the operator. Only an absent runner, a
 * malformed result or a thrown provider still collapses to the route's own envelope. */
const IDENTITY_FAILURE_CODES = new Set([
  'identity-refresh-unavailable', 'identity-refresh-rejected', 'identity-refresh-superseded',
])
const ROOT_ELIGIBILITY_FAILURE_CODES = new Set([
  'root-not-eligible', 'root-generation-stale',
])

function isProjectionReadTypedFailure(value: unknown): value is {
  readonly state: 'unavailable' | 'denied' | 'stale'
  readonly code: string
  readonly stage: string
  readonly retryable: boolean
  readonly correlation: string
} {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  const expectedCode = record.state === 'unavailable'
    ? 'projection-read-unavailable'
    : record.state === 'denied'
      ? 'projection-read-denied'
      : record.state === 'stale'
        ? 'projection-read-stale'
        : null
  // A3: the identity stage carries its own named, non-retryable refusal.
  const identity = record.state === 'unavailable' && record.stage === 'identity'
    && record.retryable === false && typeof record.code === 'string' && IDENTITY_FAILURE_CODES.has(record.code)
  // BR-72 (RG10): root eligibility & generation-stale refusals pass through cleanly.
  const rootRefusal = (record.state === 'unavailable' || record.state === 'stale')
    && (record.stage === 'admission' || record.stage === 'post-read-freshness')
    && record.retryable === false
    && typeof record.code === 'string'
    && ROOT_ELIGIBILITY_FAILURE_CODES.has(record.code)
  // W4 (ADR-0669): the intake scan route reports an explicit no-active-matter refusal.
  const noActiveMatter = record.state === 'unavailable' && record.stage === 'initial-context'
    && record.retryable === false && record.code === 'no-active-matter'
  return (identity || rootRefusal || noActiveMatter || (expectedCode !== null && record.code === expectedCode))
    && typeof record.stage === 'string' && record.stage.length > 0
    && typeof record.retryable === 'boolean'
    && typeof record.correlation === 'string' && record.correlation.length > 0
}

/** READ-01A: exact parsing stays ahead of this helper; raw providers run only inside the
 * main-owned admission callback. Missing/malformed runners fail closed through each route's
 * existing typed unavailable shape. */
async function runProjectionRead(
  deps: ServiceDeps,
  operation: ProjectionReadOperation,
  candidate: ProjectionReadCandidate,
  read: (scope: ProjectionReadScope | null) => Promise<ProjectionReadValue>,
  blocked: () => Response | Promise<Response>,
): Promise<Response> {
  const runner = deps.providers.runProjectionRead
  if (runner === undefined) return blocked()
  try {
    const result = await runner({ operation, candidate }, read)
    if (result.state === 'read' && result.value instanceof Response) return result.value
    if (isProjectionReadTypedFailure(result)) return serviceJson(result, 200)
    return blocked()
  } catch {
    return blocked()
  }
}

export async function handleSageServiceRequest(request: Request, deps: ServiceDeps): Promise<Response> {
  if (deps.callerBinding === null) return transportDenial(403)

  const url = new URL(request.url)
  // BR-78: after sign-out or identity loss the business root is closed. Only the routes that
  // establish or inspect the device-level session stay reachable, or the user could never sign
  // back in.
  const availability = deps.businessAvailability?.()
  if (availability !== undefined && !availability.available && !BUSINESS_LIFECYCLE_PATHS.has(url.pathname)) {
    return serviceJson({ code: availability.code, stage: 'admission', retryable: false, correlation: deps.callerBinding.correlation }, 503)
  }
  if (url.pathname === SAGE_STATE_PATH) {
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    return runProjectionRead(
      deps,
      'state.read',
      { kind: 'collection', collection: 'state' },
      () => deps.providers.readState(),
      () => deps.providers.readBlockedState?.() ?? serviceJson({
        code: 'projection-read-unavailable',
        stage: 'read-policy',
        retryable: true,
        correlation: deps.callerBinding?.correlation ?? 'projection-read-unavailable',
      }, 200),
    )
  }

  if (url.pathname === SAGE_BOOTSTRAP_PATH) {
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    return deps.providers.bootstrapRead()
  }

  if (url.pathname === SAGE_DEVICE_PREFERENCES_PATH) {
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    return deps.providers.devicePreferencesRead()
  }

  if (url.pathname === SAGE_SETTINGS_PATH) {
    if (request.method === 'GET') return deps.providers.settingsRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSettingsWrite(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-settings-write', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.settingsWrite(parsed)
  }

  if (url.pathname === SAGE_KNOWLEDGE_BASES_PATH) {
    // Write-only. The list half rides `/.sage/state`'s readout and the detail half has its own
    // path below; a method on this route would widen one resource's authority without a fact.
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request, MAX_KNOWLEDGE_IMPORT_BYTES)
    if (body === undefined) return transportDenial(413)
    const parsed = parseKnowledgeWrite(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-knowledge-write', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.knowledgeWrite(parsed)
  }

  if (url.pathname === SAGE_IMPORT_SOURCE_PICK_PATH || url.pathname === SAGE_SKILL_SOURCE_PICK_PATH) {
    // BR-65: pick takes `{}` — main owns the dialog, the admission and the token.
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    let pickBody: unknown
    try { pickBody = JSON.parse(body) } catch { pickBody = undefined }
    if (pickBody === null || typeof pickBody !== 'object' || Array.isArray(pickBody)
      || Object.keys(pickBody as Record<string, unknown>).length !== 0) {
      return serviceJson({ code: 'invalid-source-pick', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return url.pathname === SAGE_IMPORT_SOURCE_PICK_PATH
      ? deps.providers.importSourcePick()
      : deps.providers.skillSourcePick()
  }

  if (url.pathname === SAGE_KNOWLEDGE_DETAIL_PATH) {
    // R8: one named base, read-only. Device-local like its write half, so it rides the same
    // local-system admission family rather than the matter-scoped projection read.
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    const baseId = url.searchParams.get('baseId')
    if (baseId === null || baseId.trim() === '' || baseId.length > 64) {
      return serviceJson({ code: 'invalid-knowledge-read', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.knowledgeRead({ baseId })
  }

  if (url.pathname === SAGE_KNOWLEDGE_WIKI_GENERATE_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseRepoWikiGenerate(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-repo-wiki-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.repoWikiGenerate(parsed)
  }

  if (url.pathname === SAGE_ACCEPTANCE_DECIDE_PATH) {
    // R5: write-only. The read half rides `/.sage/state`; a second read route would be a second
    // home for the same decisions.
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseAcceptanceDecision(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-acceptance-decision', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.acceptanceDecide(parsed)
  }

  if (url.pathname === SAGE_NOTIFICATIONS_PATH) {
    // R10: write-only, same split as the acceptance family. The read half (records + the unread
    // count computed from them) rides `/.sage/state`'s notifications slot.
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseNotificationWrite(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-notification-write', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.notificationWrite(parsed)
  }

  if (url.pathname === SAGE_AUTOMATION_PATH) {
    // R11: write-only. The definitions, run ledger and live scheduler state ride `/.sage/state`.
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseAutomationWrite(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-automation-write', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.automationWrite(parsed)
  }

  if (url.pathname === SAGE_DOMAIN_PATH) {
    // T9: write-only, same split as the automation family — tickets ride `/.sage/state`.
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseDomainWrite(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-domain-write', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.domainWrite(parsed)
  }

  if (url.pathname === SAGE_COLLABORATION_PATH) {
    // Write-only, same split as the knowledge family: the read half rides `/.sage/state`.
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseCollaborationWrite(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-collaboration-write', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.collaborationWrite(parsed)
  }

  if (url.pathname === SAGE_EXTENSIONS_PATH) {
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    return deps.providers.extensionsRead()
  }

  if (url.pathname === SAGE_EXTENSIONS_CATALOG_PATH) {
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    const query = (url.searchParams.get('q') ?? '').slice(0, 200)
    const parsedLimit = Number(url.searchParams.get('limit') ?? '')
    const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(Math.floor(parsedLimit), 50) : 24
    if (url.searchParams.get('v') === '2') {
      const mode = url.searchParams.get('mode') === 'sources' ? 'sources' : 'page'
      const kind = url.searchParams.get('kind') === 'skill' ? 'skill' : 'plugin'
      const sourceId = (url.searchParams.get('sourceId') ?? '').trim().slice(0, 120)
      const view = url.searchParams.get('view') === 'installable' ? 'installable' : 'discover'
      const category = (url.searchParams.get('category') ?? '').trim().slice(0, 80)
      const parsedOffset = Number(url.searchParams.get('offset') ?? '')
      const offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? Math.floor(parsedOffset) : 0
      return deps.providers.extensionsCatalogRead({
        query,
        limit,
        v: '2',
        mode,
        kind,
        ...(sourceId === '' ? {} : { sourceId }),
        view,
        ...(category === '' ? {} : { category }),
        offset,
      })
    }
    return deps.providers.extensionsCatalogRead({ query, limit })
  }

  if (url.pathname === SAGE_EXTENSIONS_INSTALL_PATH) {
    if (request.method === 'GET') return deps.providers.pluginInstallRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseMarketV2InstallAction(body) ?? parsePluginInstallRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-plugin-install', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.pluginInstallWrite(parsed)
  }

  if (url.pathname === SAGE_EXTENSIONS_MCP_PATH) {
    if (request.method === 'GET') return deps.providers.mcpRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseMcpWriteRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-mcp-write', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.mcpWrite(parsed)
  }

  if (url.pathname === SAGE_EXPERTS_PATH) {
    if (request.method === 'GET') return deps.providers.expertsRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseExpertWriteRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-expert-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.expertsWrite(parsed)
  }

  if (url.pathname === SAGE_EXPERT_TEAMS_PATH) {
    if (request.method === 'GET') return deps.providers.teamsRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseTeamWriteRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-team-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.teamsWrite(parsed)
  }

  if (url.pathname === SAGE_MEMORY_PATH) {
    if (request.method === 'GET') return deps.providers.memoryRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseMemoryWriteRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-memory-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.memoryWrite(parsed)
  }

  if (url.pathname === SAGE_WORKSPACE_RULES_PATH) {
    if (request.method === 'GET') return deps.providers.workspaceRulesRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseWorkspaceRuleWriteRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-workspace-rule-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.workspaceRulesWrite(parsed)
  }

  if (url.pathname === SAGE_WORKSPACE_STOREFRONT_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseStorefrontDraftRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-storefront-draft-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.storefrontDraftWrite(parsed)
  }

  if (url.pathname === SAGE_REVIEWS_PATH) {
    if (request.method === 'GET') return deps.providers.reviewRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseReviewWriteRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-review-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.reviewWrite(parsed)
  }

  if (url.pathname === SAGE_KNOWLEDGE_GRAPH_PATH) {
    if (request.method === 'GET') return deps.providers.knowledgeGraphRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseGraphWriteRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-graph-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.knowledgeGraphWrite(parsed)
  }

  if (url.pathname === SAGE_INBOX_CHANNELS_PATH) {
    if (request.method === 'GET') return deps.providers.inboxChannelsRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseInboxChannelWriteRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-inbox-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.inboxChannelsWrite(parsed)
  }

  if (url.pathname === SAGE_INBOX_MESSAGES_PATH) {
    if (request.method === 'GET') return deps.providers.inboxMessagesRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseInboxMessageWriteRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-inbox-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.inboxMessagesWrite(parsed)
  }

  if (url.pathname === SAGE_CLOUD_COMMERCE_PATH) {
    if (request.method === 'GET') {
      const parsed = parseCloudCommerceRequest(url.searchParams)
      if (parsed === undefined) return transportDenial(400)
      return deps.providers.cloudCommerceRead(parsed)
    }
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    if (url.searchParams.size !== 0) return transportDenial(400)
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const storeAction = parseCloudCommerceAction(body)
    if (storeAction === undefined) return transportDenial(400)
    return deps.providers.cloudCommerceAction(storeAction)
  }

  if (url.pathname === SAGE_BILLING_PATH) {
    if (request.method === 'GET') return deps.providers.billingRead()
    if (request.method !== 'POST') return transportDenial(405, { allow: 'GET, POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseBillingWriteRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-billing-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.billingWrite(parsed)
  }

  if (url.pathname === SAGE_CONTEXT_SELECT_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseActiveMatterSelection(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-context-selection', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.selectActiveMatter(parsed)
  }

  if (url.pathname === SAGE_ACTIONS_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const declaredLength = request.headers.get('content-length')
    if (declaredLength !== null && (!/^\d+$/u.test(declaredLength) || Number(declaredLength) > MAX_SAGE_ACTION_BYTES)) {
      return transportDenial(413)
    }
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseIntent(body)
    if (parsed === undefined) return serviceJson(
      { code: 'invalid-intent', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    return deps.providers.dispatch(parsed.intent, parsed.confirmationId)
  }

  if (url.pathname === SAGE_ACTIONS_PREPARE_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const declaredLength = request.headers.get('content-length')
    if (declaredLength !== null && (!/^\d+$/u.test(declaredLength) || Number(declaredLength) > MAX_SAGE_ACTION_BYTES)) {
      return transportDenial(413)
    }
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const intent = parseConfirmableIntent(body)
    if (intent === undefined) return serviceJson(
      { code: 'invalid-intent', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    return deps.providers.prepareActionConfirmation(intent)
  }

  if (url.pathname === SAGE_LOGIN_PATH) {
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    const mode = url.searchParams.get('mode')
    return mode === 'local-byok' || mode === 'trial'
      ? deps.providers.login(mode)
      : deps.providers.login()
  }
  if (url.pathname === SAGE_LOGOUT_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    return deps.providers.logout()
  }

  if (url.pathname === SAGE_WORKSPACE_PICK_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== undefined) {
      if (contentType !== 'application/json') return transportDenial(415)
      const body = await readActionBodyWithinLimit(request)
      if (body === undefined) return transportDenial(413)
      let pickBody: unknown
      try { pickBody = JSON.parse(body) } catch { pickBody = undefined }
      if (pickBody === null || typeof pickBody !== 'object' || Array.isArray(pickBody)
        || Object.keys(pickBody as Record<string, unknown>).length !== 0) {
        return serviceJson({ code: 'invalid-workspace-pick', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
      }
    }
    return deps.providers.pickWorkspace()
  }

  if (url.pathname === SAGE_WORKSPACE_ADOPT_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    // ADR-0449: an empty body keeps the interactive picker; `{ "mode": "unassigned" }` asks for Sage's
    // own 「未关联工作区」 directory; WSX-06 `{ "candidateToken": "..." }` commits a verified pick.
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType === undefined) return deps.providers.adoptWorkspace()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseWorkspaceAdoptRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-adopt-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.adoptWorkspace(parsed === null ? undefined : parsed)
  }

  if (url.pathname === SAGE_WORKSPACE_MUTATE_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const mutation = parseWorkspaceMutation(body)
    if (mutation === undefined) {
      return serviceJson({ code: 'invalid-workspace-mutation', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.mutateWorkspace(mutation)
  }


  

  if (url.pathname === SAGE_MODEL_CONFIG_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseModelConfigRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-model-config-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.modelRoutes(parsed)
  }

  if (url.pathname === SAGE_CREDENTIALS_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseCredentialRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-credential-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.credentials(parsed)
  }

  if (url.pathname === SAGE_PLAYBOOK_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parsePlaybookRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-playbook-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (parsed.action === 'run') return deps.providers.runPlaybook(parsed.request)
    if (parsed.action === 'update') return deps.providers.updatePlaybook(parsed.request)
    if (parsed.action === 'delete') return deps.providers.deletePlaybook(parsed.request)
    return deps.providers.savePlaybook(parsed.request)
  }

  if (url.pathname === SAGE_PREFERENCES_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parsePreferencesPatch(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-preferences-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.savePreferences(parsed)
  }

  if (url.pathname === SAGE_SESSION_STOP_PATH || url.pathname === SAGE_SESSION_RESUME_PATH || url.pathname === SAGE_SESSION_PENDING_PATH || url.pathname === SAGE_SESSION_QUEUE_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const bodyLimit = (url.pathname === SAGE_SESSION_QUEUE_PATH || url.pathname === SAGE_SESSION_PENDING_PATH)
      ? MAX_SAGE_SESSION_SEND_BYTES
      : MAX_SAGE_ACTION_BYTES
    const body = await readActionBodyWithinLimit(request, bodyLimit)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSessionControlRequest(body, url.pathname)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (url.pathname === SAGE_SESSION_STOP_PATH) return deps.providers.stopSession(parsed as { matterRef: string, subSessionId?: string })
    if (url.pathname === SAGE_SESSION_RESUME_PATH) return deps.providers.resumeSession(parsed as { matterRef: string, workspaceRoot: string })
    if (url.pathname === SAGE_SESSION_QUEUE_PATH) return deps.providers.updateQueueItem(parsed as never)
    return deps.providers.updatePendingInput(parsed as never)
  }

  if (url.pathname === SAGE_SESSION_TITLE_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSessionTitleRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.renameSession(parsed)
  }

  if (url.pathname === SAGE_SESSION_HISTORY_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSessionHistoryRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (parsed.action === 'list') {
      return runProjectionRead(
        deps,
        'session.history.list',
        { kind: 'active-matter' },
        () => deps.providers.sessionHistoryList(parsed),
        () => serviceJson({ state: 'refused', code: 'session-history-unavailable' }, 200),
      )
    }
    if (parsed.action === 'sub-runs') {
      return runProjectionRead(
        deps,
        'session.history.sub-runs',
        { kind: 'active-matter' },
        () => deps.providers.sessionSubRuns(),
        () => serviceJson({ state: 'unavailable', code: 'session-sub-runs-unavailable' }, 200),
      )
    }
    return runProjectionRead(
      deps,
      'session.history.detail',
      { kind: 'active-matter' },
      () => deps.providers.sessionHistoryDetail(parsed),
      () => serviceJson({ state: 'missing', runSeq: parsed.runSeq, code: 'session-history-unavailable' }, 200),
    )
  }

  if (url.pathname === SAGE_SESSION_STREAM_PATH) {
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    // ADR-0298: the streaming read returns an SSE Response built inside the admission callback;
    // the admission still gates establishment, and the caller's abort cancels the stream body.
    return runProjectionRead(
      deps,
      'session.stream.follow',
      { kind: 'active-matter' },
      () => deps.providers.sessionStream(),
      () => serviceJson({ state: 'unavailable', code: 'session-stream-unavailable' }, 200),
    )
  }

  if (url.pathname === SAGE_SESSION_SUGGESTIONS_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSessionSuggestionsRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return runProjectionRead(
      deps,
      'session.suggestions.generate',
      { kind: 'active-matter' },
      () => deps.providers.sessionSuggestions(parsed),
      () => serviceJson({ state: 'unavailable', items: [], code: 'session-suggestions-unavailable' }, 200),
    )
  }

  if (url.pathname === SAGE_SESSION_ATTEMPT_STATUS_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    if (!isAttemptStatusRequest(body)) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return runProjectionRead(
      deps,
      'session.attempt.status',
      { kind: 'active-matter' },
      () => deps.providers.sessionAttemptStatus(),
      () => serviceJson({ state: 'unavailable', code: 'session-attempt-status-unavailable' }, 200),
    )
  }

  if (url.pathname === SAGE_SESSION_SELECTIONS_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseInputSelectionsRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (parsed.action === 'select') return deps.providers.inputSelectionsSelect(parsed)
    return deps.providers.inputSelectionsClear(parsed)
  }

  if (url.pathname === SAGE_SESSION_EDITS_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request, MAX_SAGE_SESSION_SEND_BYTES)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSessionEditsRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (parsed.action === 'save') return deps.providers.sessionEditsSave(parsed)
    if (parsed.action === 'resend') return deps.providers.sessionEditsResend(parsed)
    return deps.providers.sessionEditsVerify(parsed)
  }

  if (url.pathname === SAGE_SESSION_MESSAGE_FLAGS_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSessionMessageFlagRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.sessionMessageFlagSet(parsed)
  }

  if (url.pathname === SAGE_SESSION_ANCHORS_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSessionAnchorsRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (parsed.action === 'read') {
      return runProjectionRead(
        deps,
        'session.anchors.read',
        { kind: 'active-matter' },
        () => deps.providers.sessionAnchorsRead(parsed),
        () => serviceJson({ state: 'unavailable', code: 'session-anchors-unavailable' }, 200),
      )
    }
    return runProjectionRead(
      deps,
      'session.anchors.locate',
      { kind: 'active-matter' },
      () => deps.providers.sessionAnchorLocate(parsed),
      () => serviceJson({ state: 'missing', runSeq: parsed.runSeq, code: 'session-anchors-unavailable' }, 200),
    )
  }

  if (url.pathname === SAGE_FEEDBACK_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseFeedbackRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-feedback-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (parsed.action === 'submit') return deps.providers.feedbackSubmit(parsed)
    return deps.providers.feedbackVerify(parsed)
  }

  if (url.pathname === SAGE_SESSION_TERMINAL_READ_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseTerminalReadRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return runProjectionRead(
      deps,
      'session.terminal.read',
      { kind: 'active-matter' },
      () => deps.providers.terminalRead(parsed),
      () => serviceJson({ state: 'unavailable', code: 'terminals-provider-unavailable' }, 200),
    )
  }

  if (url.pathname === SAGE_SESSION_JOB_READ_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseJobReadRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return runProjectionRead(
      deps,
      'session.job.read',
      { kind: 'active-matter' },
      () => deps.providers.jobRead(parsed),
      () => serviceJson({ state: 'unavailable', code: 'jobs-provider-unavailable' }, 200),
    )
  }

  if (url.pathname === SAGE_SESSION_SCHEDULE_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseScheduleWriteRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.scheduleWrite(parsed)
  }

  if (url.pathname === SAGE_SESSION_APPROVAL_ANSWER_PATH || url.pathname === SAGE_SESSION_APPROVAL_WITHDRAW_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    if (url.pathname === SAGE_SESSION_APPROVAL_ANSWER_PATH) {
      const parsedAnswer = parseApprovalAnswerRequest(body)
      if (parsedAnswer === undefined) {
        return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
      }
      return deps.providers.sessionApprovalAnswer(parsedAnswer)
    }
    const parsedWithdraw = parseApprovalWithdrawRequest(body)
    if (parsedWithdraw === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.sessionApprovalWithdraw(parsedWithdraw)
  }

  if (url.pathname === SAGE_APPROVAL_GRANTS_REVOKE_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsedRevoke = parseApprovalGrantRevokeRequest(body)
    if (parsedRevoke === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.approvalGrantRevoke(parsedRevoke)
  }

  if (url.pathname === SAGE_SESSION_PLAN_MODE_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSessionPlanModeRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.sessionPlanModeSwitch(parsed)
  }

  if (url.pathname === SAGE_SESSION_CLARIFICATION_ANSWER_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseClarificationAnswerRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.sessionClarificationAnswer(parsed)
  }

  if (url.pathname === SAGE_SESSION_SEND_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request, MAX_SAGE_SESSION_SEND_BYTES)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSessionSendRequest(body, request.headers.get('x-sage-client-request-id'))
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-session-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.sessionSendIdempotency === undefined
      ? deps.providers.sendSessionPrompt(parsed)
      : deps.providers.sendSessionPrompt(parsed, deps.sessionSendIdempotency)
  }

  if (url.pathname === SAGE_ATTACHMENT_PICK_PATH || url.pathname === SAGE_ATTACHMENT_UPLOAD_PATH || url.pathname === SAGE_ATTACHMENT_CANCEL_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseAttachmentRequest(body, url.pathname)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-attachment-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (url.pathname === SAGE_ATTACHMENT_PICK_PATH) return deps.providers.pickAttachments()
    if (url.pathname === SAGE_ATTACHMENT_UPLOAD_PATH) {
      return deps.providers.uploadAttachment(parsed as { itemId: string, matterRef: string, workspaceRoot: string })
    }
    return deps.providers.cancelAttachment(parsed as { itemId: string })
  }

  if (url.pathname === SAGE_ATTACHMENT_ADOPT_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request, MAX_ATTACHMENT_ADOPT_BODY_BYTES)
    if (body === undefined) return transportDenial(413)
    const parsed = parseAttachmentAdoptRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-attachment-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.adoptAttachment(parsed)
  }

  if (url.pathname === SAGE_ATTACHMENT_THUMBNAIL_PATH) {
    // T7: read-only thumbnail of one run-local item's sealed bytes. Device-local like the
    // diagnostics export — the item's machine path never enters this route's grammar.
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    const itemId = url.searchParams.get('itemId')
    if (itemId === null || itemId.trim() === '' || itemId.length > 160) {
      return serviceJson({ code: 'invalid-attachment-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.attachmentThumbnail({ itemId })
  }

  if (url.pathname === SAGE_SIDE_CHAT_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request, MAX_SAGE_SESSION_SEND_BYTES)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSideChatRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-side-chat-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (parsed.action === 'create') return deps.providers.createSideChat({ matterRef: parsed.matterRef })
    if (parsed.action === 'send') return deps.providers.sendSideChat({ sideChatId: parsed.sideChatId, text: parsed.text })
    if (parsed.action === 'read') return deps.providers.readSideChat({ sideChatId: parsed.sideChatId })
    return deps.providers.returnSideChat({ sideChatId: parsed.sideChatId, text: parsed.text })
  }

  if (url.pathname === SAGE_SEARCH_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseSearchRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-search-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return runProjectionRead(
      deps,
      'search.query',
      { kind: 'collection', collection: 'search' },
      () => deps.providers.search(parsed),
      () => serviceJson({ state: 'refused', code: 'search-unavailable' }, 200),
    )
  }

  if (url.pathname === SAGE_DIAGNOSTICS_EXPORT_PATH) {
    // R12: device-local read. The bundle is built by main from the same diagnostics readout the
    // state poll serves; the route carries no request field, so it has nothing to validate.
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    return deps.providers.diagnosticsExport()
  }

  if (url.pathname === SAGE_ATTENTION_PATH) {
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    return deps.providers.attentionRead()
  }

  if (url.pathname === SAGE_DIAGNOSTICS_OPEN_CRASH_DUMPS_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    return deps.providers.diagnosticsOpenCrashDumps()
  }

  if (url.pathname === SAGE_ARTIFACTS_VERSIONS_PATH || url.pathname === SAGE_ARTIFACTS_DIFF_PATH) {
    // R13: device-local reads over the artifact store's one confirmed version per card. A missing
    // or over-long identifier is a grammar error; the store decides the named unavailable.
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    if (url.pathname === SAGE_ARTIFACTS_VERSIONS_PATH && url.searchParams.get('scope') === 'all') {
      return deps.providers.artifactVersions({ scope: 'all' })
    }
    const artifactId = url.searchParams.get('artifactId')
    if (artifactId === null || artifactId === '' || artifactId.length > 256) {
      return serviceJson({ code: 'invalid-artifact-version-read', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (url.pathname === SAGE_ARTIFACTS_VERSIONS_PATH) {
      return url.searchParams.get('download') === '1'
        ? deps.providers.artifactVersions({ artifactId, download: true })
        : deps.providers.artifactVersions({ artifactId })
    }
    const fromVersion = url.searchParams.get('from')
    const toVersion = url.searchParams.get('to')
    if (fromVersion === null || fromVersion === '' || fromVersion.length > 256
      || toVersion === null || toVersion === '' || toVersion.length > 256) {
      return serviceJson({ code: 'invalid-artifact-version-read', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.artifactDiff({ artifactId, fromVersion, toVersion })
  }

  if (url.pathname === SAGE_ARTIFACTS_OBSERVE_PATH || url.pathname === SAGE_ARTIFACTS_OPEN_PATH
    || url.pathname === SAGE_ARTIFACTS_CLOSE_PATH || url.pathname === SAGE_ARTIFACTS_RETRY_PATH
    || url.pathname === SAGE_ARTIFACTS_FULLSCREEN_PATH || url.pathname === SAGE_ARTIFACTS_WINDOW_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseArtifactRequest(body, url.pathname)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-artifact-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (url.pathname === SAGE_ARTIFACTS_OBSERVE_PATH) {
      const observe = parsed as { matterRef: string, workspaceRoot: string }
      return runProjectionRead(
        deps,
        'artifacts.observe',
        { kind: 'matter-workspace', matterRef: observe.matterRef, workspaceRoot: observe.workspaceRoot },
        () => deps.providers.observeArtifacts(observe),
        () => serviceJson({ state: 'refused', code: 'artifact-store-unavailable' }, 200),
      )
    }
    if (url.pathname === SAGE_ARTIFACTS_OPEN_PATH) {
      const open = parsed as { artifactId: string }
      return runProjectionRead(
        deps,
        'artifacts.open',
        { kind: 'opaque', resource: 'artifact', id: open.artifactId },
        () => deps.providers.openArtifact(open),
        () => serviceJson({ state: 'refused', code: 'artifact-preview-unavailable' }, 200),
      )
    }
    if (url.pathname === SAGE_ARTIFACTS_CLOSE_PATH) return deps.providers.closeArtifact()
    if (url.pathname === SAGE_ARTIFACTS_FULLSCREEN_PATH) return deps.providers.fullscreenArtifact(parsed as { on: boolean })
    if (url.pathname === SAGE_ARTIFACTS_WINDOW_PATH) {
      const action = parsed as { action?: unknown }
      if (action !== null && typeof action === 'object' && action.action === 'open') return deps.providers.artifactWindowOpen()
      return deps.providers.artifactWindowClose()
    }
    return runProjectionRead(
      deps,
      'artifacts.retry',
      { kind: 'opaque', resource: 'current-artifact' },
      () => deps.providers.retryArtifact(),
      () => serviceJson({ state: 'refused', code: 'artifact-preview-unavailable' }, 200),
    )
  }

  if (url.pathname === SAGE_EXTERNAL_LINK_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseExternalLinkRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-external-link-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.openExternalLink(parsed)
  }

  if (url.pathname === SAGE_EDIT_DRAFTS_CREATE_PATH || url.pathname === SAGE_EDIT_DRAFTS_UPDATE_PATH
    || url.pathname === SAGE_EDIT_DRAFTS_DIFF_PATH || url.pathname === SAGE_EDIT_DRAFTS_PREPARE_WRITEBACK_PATH
    || url.pathname === SAGE_EDIT_DRAFTS_WRITEBACK_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseEditDraftRequest(body, url.pathname)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-edit-draft-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (url.pathname === SAGE_EDIT_DRAFTS_CREATE_PATH) {
      const create = parsed as { referenceId: string }
      return runProjectionRead(
        deps,
        'edit-drafts.create',
        { kind: 'opaque', resource: 'file-reference', id: create.referenceId },
        // Only the device aggregation read (ADR-0324, state.read only) passes a null scope;
        // this matter-bound source read refuses instead of inventing a matter.
        (scope) => scope === null
          ? Promise.resolve(serviceJson({ state: 'refused', code: 'edit-draft-unavailable' }, 200))
          : deps.providers.prepareEditDraftCreate({ referenceId: create.referenceId, matterRef: scope.matterRef }),
        () => serviceJson({ state: 'refused', code: 'edit-draft-unavailable' }, 200),
      )
    }
    if (url.pathname === SAGE_EDIT_DRAFTS_UPDATE_PATH) return deps.providers.updateEditDraft(parsed as { draftId: string, proposedText: string })
    if (url.pathname === SAGE_EDIT_DRAFTS_DIFF_PATH) {
      const diff = parsed as { draftId: string }
      return runProjectionRead(
        deps,
        'edit-drafts.diff',
        { kind: 'opaque', resource: 'edit-draft', id: diff.draftId },
        () => deps.providers.diffEditDraft(diff),
        () => serviceJson({ state: 'refused', code: 'edit-draft-unavailable' }, 200),
      )
    }
    if (url.pathname === SAGE_EDIT_DRAFTS_PREPARE_WRITEBACK_PATH) return deps.providers.prepareEditDraftWriteback(parsed as { draftId: string })
    return deps.providers.writebackEditDraft(parsed as { draftId: string, confirmationId?: string, action?: 'undo' })
  }

  if (url.pathname === SAGE_COMMERCE_STORES_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseCommerceStoresRequest(body)
    if (parsed === undefined) return transportDenial(400)
    return deps.providers.commerceStores(parsed)
  }
  if (url.pathname === SAGE_MATTER_INTAKE_SCAN_PATH) {
    if (request.method !== 'GET') return transportDenial(405, { allow: 'GET' })
    if (url.search !== '') return transportDenial(400)
    return runProjectionRead(
      deps, 'matter.intake.scan', { kind: 'active-matter' },
      () => deps.providers.matterIntakeScan(),
      () => serviceJson({ state: 'refused', code: 'matter-intake-unavailable' }, 200),
    )
  }
  if (url.pathname === SAGE_MATTER_INTAKE_WRITE_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseMatterIntakeWriteRequest(body)
    if (parsed === undefined) return transportDenial(400)
    return deps.providers.matterIntakeWrite(parsed)
  }

  if (url.pathname === SAGE_EXCEL_DIFF_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseExcelDiffRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-excel-diff-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.excelDiffReview(parsed)
  }

  if (url.pathname === SAGE_EXCEL_DIFF_CONFIRM_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseExcelDiffConfirmRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-excel-diff-confirm-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.confirmExcelDiff(parsed)
  }

  if (url.pathname === SAGE_MATTER_ADMIN_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseMatterAdminRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-matter-admin-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (parsed.action === 'archive') return deps.providers.archiveMatter(parsed)
    if (parsed.action === 'restore') return deps.providers.restoreMatter(parsed)
    if (parsed.action === 'batch') return deps.providers.batchMatters(parsed)
    return deps.providers.renameMatter(parsed)
  }

  if (url.pathname === SAGE_PLANS_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parsePlanRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-plan-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (parsed.action === 'create') return deps.providers.createPlan(parsed)
    if (parsed.action === 'accept') return deps.providers.acceptPlan(parsed)
    if (parsed.action === 'update') return deps.providers.updatePlan(parsed)
    if (parsed.action === 'prepare-step') return deps.providers.preparePlanStep(parsed)
    return deps.providers.executePlanStep(parsed)
  }

  if (url.pathname === SAGE_RUN_LOG_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseRunLogRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-run-log-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return runProjectionRead(
      deps,
      'run-log.read',
      { kind: 'workspace', workspaceRoot: parsed.workspaceRoot },
      () => deps.providers.readRunLog(parsed),
      () => serviceJson({ state: 'refused', code: 'run-log-unavailable' }, 200),
    )
  }

  if (url.pathname === SAGE_MATTER_LINK_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseMatterLinkRequest(body)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-link-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    return deps.providers.linkWorkspace(parsed)
  }

  if (url.pathname === SAGE_DRAFT_RECONCILE_PATH || url.pathname === SAGE_DRAFT_PREPARE_CONFIRM_PATH || url.pathname === SAGE_DRAFT_KICKOFF_PLAN_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseDraftRequest(body, url.pathname)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-draft-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (url.pathname === SAGE_DRAFT_RECONCILE_PATH) return deps.providers.reconcileDraft(parsed as { draftId: string })
    if (url.pathname === SAGE_DRAFT_PREPARE_CONFIRM_PATH) return deps.providers.prepareDraftConfirmation(parsed as { draftId: string })
    return deps.providers.kickoffPlanDraft(parsed as { draftId: string })
  }

  if (url.pathname === SAGE_DRAFT_CREATE_PATH || url.pathname === SAGE_DRAFT_UPDATE_PATH || url.pathname === SAGE_DRAFT_CONVERT_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseDraftRequest(body, url.pathname)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-draft-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (url.pathname === SAGE_DRAFT_CREATE_PATH) return deps.providers.createDraft(parsed as { rawInput: string, forkSource?: { readonly sessionId: string, readonly turn: number } })
    if (url.pathname === SAGE_DRAFT_UPDATE_PATH) return deps.providers.updateDraft(parsed as never)
    return deps.providers.convertDraft(parsed as { draftId: string })
  }

  if (url.pathname === SAGE_FILES_CANDIDATES_PATH || url.pathname === SAGE_FILES_REFERENCE_PATH || url.pathname === SAGE_FILES_USE_PATH) {
    if (request.method !== 'POST') return transportDenial(405, { allow: 'POST' })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') return transportDenial(415)
    const body = await readActionBodyWithinLimit(request)
    if (body === undefined) return transportDenial(413)
    const parsed = parseFileRequest(body, url.pathname === SAGE_FILES_USE_PATH, url.pathname === SAGE_FILES_CANDIDATES_PATH)
    if (parsed === undefined) {
      return serviceJson({ code: 'invalid-file-request', stage: 'intent', retryable: false, correlation: deps.callerBinding.correlation }, 400)
    }
    if (url.pathname === SAGE_FILES_CANDIDATES_PATH) {
      const candidate = parsed as { workspaceRoot: string, path: string, includeDirectories?: boolean }
      return runProjectionRead(
        deps,
        'workspace.files.list-candidates',
        { kind: 'workspace', workspaceRoot: candidate.workspaceRoot },
        () => deps.providers.listFileCandidates(candidate),
        () => serviceJson({ state: 'refused', code: 'file-candidates-unavailable', entries: [], truncated: false, path: '' }, 200),
      )
    }
    if (url.pathname === SAGE_FILES_REFERENCE_PATH) {
      const reference = parsed as { workspaceRoot: string, path: string }
      return runProjectionRead(
        deps,
        'workspace.files.create-reference',
        { kind: 'workspace', workspaceRoot: reference.workspaceRoot },
        () => deps.providers.createFileReference(reference),
        () => serviceJson({ state: 'refused', code: 'file-reference-unavailable', reference: null }, 200),
      )
    }
    const use = parsed as { referenceId: string, offset?: number, limit?: number }
    return runProjectionRead(
      deps,
      'workspace.files.use-reference',
      { kind: 'opaque', resource: 'file-reference', id: use.referenceId },
      () => deps.providers.useFileReference(use),
      () => serviceJson({ state: 'unknown', code: 'file-reference-unavailable', reference: null, text: null }, 200),
    )
  }

  return transportDenial(404)
}

/** CTX-01B accepts only a matter candidate and the caller's last observed CAS generation. */
/** `{}` keeps the picker (null); `{ mode: 'unassigned' }` selects the implicit workspace;
 *  `{ candidateToken }` commits a verified pick; anything else is malformed. */
function parseWorkspaceAdoptRequest(body: string): WorkspaceAdoptRequest | null | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length === 0) return null
  if (keys.length !== 1) return undefined
  if (keys[0] === 'mode') {
    return record.mode === 'unassigned' ? { mode: 'unassigned' } : undefined
  }
  if (keys[0] === 'candidateToken') {
    const token = record.candidateToken
    if (typeof token !== 'string' || token.trim() !== token || token === '' || token.includes('\u0000') || token.length > 128) {
      return undefined
    }
    return { candidateToken: token }
  }
  return undefined
}

function parseActiveMatterSelection(body: string): { readonly matterId: string; readonly expectedContextGeneration: number } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 2 || !keys.every((key) => key === 'matterId' || key === 'expectedContextGeneration')) return undefined
  if (typeof record.matterId !== 'string' || record.matterId.trim() !== record.matterId || record.matterId === '' || record.matterId.length > 256) return undefined
  if (typeof record.expectedContextGeneration !== 'number'
    || !Number.isSafeInteger(record.expectedContextGeneration)
    || record.expectedContextGeneration < 0) return undefined
  return {
    matterId: record.matterId,
    expectedContextGeneration: record.expectedContextGeneration,
  }
}

/** ADR-0440: one patch of the NINE display preferences: known keys, known values, nothing else.
 *  `style` joined the set with B7-3; the count check below and this table must move together,
 *  or the write half answers 400 while the read half happily returns the stored value. */
const PREFERENCE_VALUES: Readonly<Record<string, readonly string[]>> = {
  theme: ['light', 'dark', 'system'],
  language: ['zh', 'en'],
  density: ['follow', 'comfortable', 'compact'],
  fontStyle: ['sans', 'serif'],
  contentWidth: ['standard', 'wide'],
  terminalTheme: ['follow', 'manual'],
  fileIcons: ['product', 'material'],
  iconAppearance: ['system', 'light', 'dark'],
  style: ['sage', 'sharp-electric', 'fashion-editorial', 'comfortable-legible', 'minimal-focus', 'dark'],
}
const PREFERENCE_KEY_LIMIT = Object.keys(PREFERENCE_VALUES).length
/**
 * ADR-0441 / B6: exactly two Playbook actions, and nothing else.
 *
 * `save` carries a name, ordered steps and where it came from; `run` carries a ref. The parser
 * refuses any other shape rather than forwarding an unknown object to the store — the store then
 * only has to decide outcomes, not shapes.
 */
function parsePlaybookRequest(body: string): { readonly action: 'save' | 'update' | 'delete' | 'run', readonly request: unknown } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (record.action === 'save') {
    if (typeof record.name !== 'string' || !Array.isArray(record.steps)) return undefined
    if (record.savedFrom !== undefined && record.savedFrom !== 'delivery' && record.savedFrom !== 'orchestration') return undefined
    return { action: 'save', request: { name: record.name, steps: record.steps, savedFrom: record.savedFrom ?? 'delivery' } }
  }
  if (record.action === 'update') {
    if (typeof record.playbookRef !== 'string' || record.playbookRef.trim() === '') return undefined
    if (typeof record.name !== 'string' || !Array.isArray(record.steps)) return undefined
    return { action: 'update', request: { playbookRef: record.playbookRef.trim(), name: record.name, steps: record.steps } }
  }
  if (record.action === 'delete') {
    if (typeof record.playbookRef !== 'string' || record.playbookRef.trim() === '') return undefined
    return { action: 'delete', request: { playbookRef: record.playbookRef.trim() } }
  }
  if (record.action === 'run') {
    if (typeof record.playbookRef !== 'string' || record.playbookRef === '') return undefined
    return { action: 'run', request: { playbookRef: record.playbookRef } }
  }
  return undefined
}

function parsePreferencesPatch(body: string): Partial<DisplayPreferenceValues> | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length === 0 || keys.length > PREFERENCE_KEY_LIMIT) return undefined
  for (const key of keys) {
    const allowed = PREFERENCE_VALUES[key]
    const candidate = record[key]
    if (allowed === undefined || typeof candidate !== 'string' || !allowed.includes(candidate)) return undefined
  }
  return {
    ...(record.theme === undefined ? {} : { theme: record.theme as DisplayPreferenceValues['theme'] }),
    ...(record.language === undefined ? {} : { language: record.language as DisplayPreferenceValues['language'] }),
    ...(record.density === undefined ? {} : { density: record.density as DisplayPreferenceValues['density'] }),
    ...(record.fontStyle === undefined ? {} : { fontStyle: record.fontStyle as DisplayPreferenceValues['fontStyle'] }),
    ...(record.contentWidth === undefined ? {} : { contentWidth: record.contentWidth as DisplayPreferenceValues['contentWidth'] }),
    ...(record.terminalTheme === undefined ? {} : { terminalTheme: record.terminalTheme as DisplayPreferenceValues['terminalTheme'] }),
    ...(record.fileIcons === undefined ? {} : { fileIcons: record.fileIcons as DisplayPreferenceValues['fileIcons'] }),
    ...(record.iconAppearance === undefined ? {} : { iconAppearance: record.iconAppearance as DisplayPreferenceValues['iconAppearance'] }),
    ...(record.style === undefined ? {} : { style: record.style as DisplayPreferenceValues['style'] }),
  }
}

/** One closed settings write: `{family, patch}` — the family whitelist plus the family's own
 *  closed parser; unknown keys and out-of-range values are rejected whole at this boundary. */
function parseSettingsWrite(body: string): SettingsWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (Object.keys(record).sort().join() !== 'family,patch') return undefined
  if (record.family === 'general') {
    const patch = parseGeneralSettingsPatch(record.patch)
    return patch === undefined ? undefined : { family: 'general', patch }
  }
  if (record.family === 'shortcuts') {
    const patch = parseShortcutSettingsPatch(record.patch)
    return patch === undefined ? undefined : { family: 'shortcuts', patch }
  }
  if (record.family === 'usage') {
    const patch = parseUsageThresholdPatch(record.patch)
    return patch === undefined ? undefined : { family: 'usage', patch }
  }
  if (record.family === 'onboarding') {
    const patch = parseOnboardingPatch(record.patch)
    return patch === undefined ? undefined : { family: 'onboarding', patch }
  }
  if (record.family === 'notifications') {
    const patch = parseNotificationPatch(record.patch)
    return patch === undefined ? undefined : { family: 'notifications', patch }
  }
  if (record.family === 'accessibility') {
    const patch = parseAccessibilityPatch(record.patch)
    return patch === undefined ? undefined : { family: 'accessibility', patch }
  }
  if (record.family === 'tokenLimits') {
    const patch = parseTokenLimitPatch(record.patch)
    return patch === undefined ? undefined : { family: 'tokenLimits', patch }
  }
  if (record.family === 'uiSession') {
    const patch = parseUiSessionPatch(record.patch)
    return patch === undefined ? undefined : { family: 'uiSession', patch }
  }
  return undefined
}

/** R5: one closed acceptance decision.
 *
 *  The reason rule lives here as well as in the store: a `returned` decision without a reason can
 *  never become a stored fact, and the route answers 400 before the admission kernel runs. */
function parseAcceptanceDecision(body: string): AcceptanceDecisionRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (!keys.every((key) => ['matterRef', 'outcome', 'reason', 'artifactVersion', 'lock'].includes(key))) return undefined
  if (!keys.includes('matterRef') || !keys.includes('outcome')) return undefined
  const matterRef = record.matterRef
  if (typeof matterRef !== 'string' || matterRef === '' || matterRef.length > 256) return undefined
  if (record.outcome !== 'accepted' && record.outcome !== 'returned') return undefined
  const reason = record.reason === undefined ? '' : record.reason
  if (typeof reason !== 'string' || reason.length > 2000) return undefined
  if (record.outcome === 'returned' && reason.trim() === '') return undefined
  const artifactVersion = record.artifactVersion === undefined ? null : record.artifactVersion
  if (artifactVersion !== null && (typeof artifactVersion !== 'string' || artifactVersion === '' || artifactVersion.length > 256)) return undefined
  if (record.lock !== undefined && typeof record.lock !== 'boolean') return undefined
  if (record.lock === true && record.outcome !== 'accepted') return undefined
  if (record.lock === true && artifactVersion === null) return undefined
  return {
    matterRef,
    outcome: record.outcome,
    reason,
    artifactVersion,
    ...(record.lock === undefined ? {} : { lock: record.lock }),
  }
}

const sortedKeys = (record: Record<string, unknown>): string => Object.keys(record).sort().join()

/** R10: one closed notification write. Three operations share the route, so the exact key set is
 *  the operation's own — an extra key is a grammar error, not a field to ignore. */
function parseNotificationWrite(body: string): NotificationWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (record.operation === 'mark-read') {
    if (sortedKeys(record) !== 'notificationId,operation') return undefined
    const notificationId = record.notificationId
    if (typeof notificationId !== 'string' || notificationId === '' || notificationId.length > 128) return undefined
    return { operation: 'mark-read', notificationId }
  }
  if (record.operation === 'mark-all-read') {
    return sortedKeys(record) === 'operation' ? { operation: 'mark-all-read' } : undefined
  }
  if (record.operation !== 'record') return undefined
  if (sortedKeys(record) !== 'body,kind,operation,title') return undefined
  if (record.kind !== 'task' && record.kind !== 'service' && record.kind !== 'system') return undefined
  const title = record.title
  if (typeof title !== 'string' || title.trim() === '' || title.length > 200) return undefined
  const bodyText = record.body
  if (typeof bodyText !== 'string' || bodyText.length > 2000) return undefined
  return { operation: 'record', kind: record.kind, title, body: bodyText }
}

/** R11 + BC-15: closed schedule union (`manual | minutes | daily | weekly | cron`). */
function parseAutomationScheduleValue(value: unknown): AutomationSchedule | undefined {
  if (!isValidAutomationSchedule(value)) return undefined
  if (value.kind === 'manual') return { kind: 'manual' }
  if (value.kind === 'minutes') return { kind: 'minutes', everyMinutes: value.everyMinutes }
  if (value.kind === 'daily') {
    return { kind: 'daily', time: value.time, ...(value.timeZone === undefined ? {} : { timeZone: value.timeZone }) }
  }
  if (value.kind === 'monthly') {
    return { kind: 'monthly', day: value.day, time: value.time, ...(value.timeZone === undefined ? {} : { timeZone: value.timeZone }) }
  }
  if (value.kind === 'weekly') {
    return { kind: 'weekly', weekdays: [...value.weekdays], time: value.time, ...(value.timeZone === undefined ? {} : { timeZone: value.timeZone }) }
  }
  return { kind: 'cron', expression: value.expression.trim(), ...(value.timeZone === undefined ? {} : { timeZone: value.timeZone }) }
}

/** R11: one closed automation write. `save` carries the definition without `nextRunAt` — the
 *  store owns that fact, so a caller cannot post a scheduled time the timer never honours. */
function parseAutomationWrite(body: string): AutomationWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (record.operation === 'save') {
    if (sortedKeys(record) !== 'definition,operation') return undefined
    const raw = record.definition
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
    const definition = raw as Record<string, unknown>
    const keys = Object.keys(definition)
    if (!keys.every((key) => ['definitionId', 'name', 'schedule', 'playbookRef', 'enabled', 'misfirePolicy', 'wakeWhenClosed', 'executor', 'contentKind', 'workflow'].includes(key))) return undefined
    if (!keys.includes('name') || !keys.includes('schedule') || !keys.includes('playbookRef') || !keys.includes('enabled')) return undefined
    const misfireRaw = definition.misfirePolicy
    if (misfireRaw !== undefined && misfireRaw !== 'skip' && misfireRaw !== 'run-once') return undefined
    const misfirePolicy = misfireRaw as AutomationMisfirePolicy | undefined
    const wakeRaw = definition.wakeWhenClosed
    if (wakeRaw !== undefined && typeof wakeRaw !== 'boolean') return undefined
    const wakeWhenClosed = wakeRaw as boolean | undefined
    const name = definition.name
    if (typeof name !== 'string' || name.trim() === '' || name.length > 200) return undefined
    const schedule = parseAutomationScheduleValue(definition.schedule)
    if (schedule === undefined) return undefined
    const playbookRef = definition.playbookRef
    if (playbookRef !== null && (typeof playbookRef !== 'string' || playbookRef === '' || playbookRef.length > 256)) return undefined
    const contentKindRaw = definition.contentKind
    if (contentKindRaw !== undefined && contentKindRaw !== 'playbook_ref' && contentKindRaw !== 'workflow_ref') return undefined
    const contentKind = contentKindRaw as AutomationContentKind | undefined
    let workflow: AutomationWorkflowRef | undefined
    if (definition.workflow !== undefined) {
      if (!isAutomationWorkflowRef(definition.workflow)) return undefined
      workflow = definition.workflow
    }
    if (contentKind === 'workflow_ref') {
      if (playbookRef !== null || workflow === undefined) return undefined
    } else if (workflow !== undefined) {
      return undefined
    }
    if (typeof definition.enabled !== 'boolean') return undefined
    const definitionId = definition.definitionId
    if (definitionId !== undefined && (typeof definitionId !== 'string' || definitionId === '' || definitionId.length > 128)) return undefined
    // T9: the optional Executor binding. It is a closed shape — a caller can name
    // the session's workspace and expert preset, never an already-running session.
    let executor: AutomationDefinition['executor'] | undefined
    if (definition.executor !== undefined) {
      if (definition.executor === null) {
        executor = null
      } else {
        const candidate = definition.executor as Record<string, unknown> | null
        if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) return undefined
        const executorKeys = Object.keys(candidate)
        if (!executorKeys.every((key) => ['workspaceRoot', 'expertRef', 'matterRef'].includes(key))) return undefined
        if (!executorKeys.includes('workspaceRoot') || !executorKeys.includes('expertRef')) return undefined
        const { workspaceRoot, expertRef, matterRef } = candidate
        // A08: this binding becomes a session cwd — same absolute/no-NUL rule as every other
        // Domain source, so a bare word can never resolve to some other directory.
        if (typeof workspaceRoot !== 'string' || !workspaceRoot.startsWith('/') || workspaceRoot.includes('\u0000') || workspaceRoot.length > 4096) return undefined
        if (typeof expertRef !== 'string' || expertRef === '' || expertRef.length > 256) return undefined
        if (matterRef !== undefined && matterRef !== null && (typeof matterRef !== 'string' || matterRef === '' || matterRef.length > 256)) return undefined
        executor = { workspaceRoot, expertRef, ...(matterRef === undefined ? {} : { matterRef }) }
      }
    }
    return {
      operation: 'save',
      definition: {
        ...(definitionId === undefined ? {} : { definitionId }),
        name,
        schedule,
        playbookRef,
        enabled: definition.enabled,
        ...(contentKind === undefined ? {} : { contentKind }),
        ...(workflow === undefined ? {} : { workflow: { workflowSlug: workflow.workflowSlug, inputs: { ...workflow.inputs }, ...(workflow.threshold === undefined ? {} : { threshold: { ...workflow.threshold } }) } }),
        ...(misfirePolicy === undefined ? {} : { misfirePolicy }),
        ...(wakeWhenClosed === undefined ? {} : { wakeWhenClosed }),
        ...(executor === undefined ? {} : { executor }),
      },
    }
  }
  if (record.operation !== 'enable' && record.operation !== 'disable' && record.operation !== 'run-now' && record.operation !== 'delete') return undefined
  if (sortedKeys(record) !== 'definitionId,operation') return undefined
  const definitionId = record.definitionId
  if (typeof definitionId !== 'string' || definitionId === '' || definitionId.length > 128) return undefined
  return { operation: record.operation, definitionId }
}

function isDomainSourceType(value: unknown): value is DomainSourceType {
  return value === 'fs-watch' || value === 'schedule' || value === 'webhook'
}

const DOMAIN_SOURCE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u

function nullableTextField(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return value
  if (typeof value !== 'string' || value.includes(String.fromCharCode(0)) || value.length > max) return undefined
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/** T9 + E2E-12: closed domain write grammar — `decide` and local Source CRUD (`source-save`/`toggle`/`remove`). */
function parseDomainWrite(body: string): DomainTicketWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (record.operation === 'decide') {
    if (sortedKeys(record) !== 'action,operation,ticketId') return undefined
    const ticketId = record.ticketId
    if (typeof ticketId !== 'string' || ticketId === '' || ticketId.length > 128) return undefined
    const action = record.action
    if (action !== 'confirm' && action !== 'reject') return undefined
    return { operation: 'decide', ticketId, action }
  }
  if (record.operation === 'source-toggle') {
    if (sortedKeys(record) !== 'enabled,id,operation,sourceType') return undefined
    if (!isDomainSourceType(record.sourceType) || typeof record.id !== 'string' || !DOMAIN_SOURCE_ID_RE.test(record.id.trim())) return undefined
    if (typeof record.enabled !== 'boolean') return undefined
    return { operation: 'source-toggle', sourceType: record.sourceType, id: record.id.trim(), enabled: record.enabled }
  }
  if (record.operation === 'source-remove') {
    if (sortedKeys(record) !== 'id,operation,sourceType') return undefined
    if (!isDomainSourceType(record.sourceType) || typeof record.id !== 'string' || !DOMAIN_SOURCE_ID_RE.test(record.id.trim())) return undefined
    return { operation: 'source-remove', sourceType: record.sourceType, id: record.id.trim() }
  }
  if (record.operation !== 'source-save' || !isDomainSourceType(record.sourceType)) return undefined
  const id = typeof record.id === 'string' && DOMAIN_SOURCE_ID_RE.test(record.id.trim()) ? record.id.trim() : undefined
  if (id === undefined) return undefined
  if (record.enabled !== undefined && typeof record.enabled !== 'boolean') return undefined
  if (record.autoDispatch !== undefined && typeof record.autoDispatch !== 'boolean') return undefined
  const workspaceId = nullableTextField(record.workspaceId, 128)
  if ('workspaceId' in record && workspaceId === undefined) return undefined
  const expertRef = nullableTextField(record.expertRef, 256)
  if ('expertRef' in record && expertRef === undefined) return undefined
  const matterRef = nullableTextField(record.matterRef, 256)
  if ('matterRef' in record && matterRef === undefined) return undefined
  const common = {
    id,
    ...(record.enabled === undefined ? {} : { enabled: record.enabled }),
    ...(record.autoDispatch === undefined ? {} : { autoDispatch: record.autoDispatch }),
    ...(workspaceId === undefined ? {} : { workspaceId }),
    ...(expertRef === undefined ? {} : { expertRef }),
    ...(matterRef === undefined ? {} : { matterRef }),
  }
  if (record.sourceType === 'fs-watch') {
    const allowed = new Set(['operation', 'sourceType', 'id', 'name', 'directory', 'instruction', 'workspaceId', 'expertRef', 'matterRef', 'enabled', 'autoDispatch'])
    if (!Object.keys(record).every((k) => allowed.has(k))) return undefined
    if (typeof record.directory !== 'string' || !record.directory.startsWith('/') || record.directory.includes(String.fromCharCode(0)) || record.directory.length > 4096) return undefined
    if (typeof record.instruction !== 'string' || record.instruction.trim() === '' || record.instruction.includes(String.fromCharCode(0)) || record.instruction.length > 4000) return undefined
    const name = nullableTextField(record.name, 160)
    if ('name' in record && name === undefined) return undefined
    const payload: DomainSourceSavePayload = {
      sourceType: 'fs-watch',
      ...common,
      ...(name === undefined ? {} : { name }),
      directory: record.directory,
      instruction: record.instruction.trim(),
    }
    return { operation: 'source-save', ...payload }
  }
  if (record.sourceType === 'schedule') {
    const allowed = new Set(['operation', 'sourceType', 'id', 'workspaceId', 'expertRef', 'matterRef', 'enabled', 'autoDispatch'])
    if (!Object.keys(record).every((k) => allowed.has(k))) return undefined
    return { operation: 'source-save', sourceType: 'schedule', ...common }
  }
  const allowed = new Set(['operation', 'sourceType', 'id', 'kind', 'secret', 'prompt', 'workspaceId', 'expertRef', 'matterRef', 'enabled', 'autoDispatch'])
  if (!Object.keys(record).every((k) => allowed.has(k))) return undefined
  if (record.kind !== undefined && record.kind !== 'github') return undefined
  if (typeof record.secret !== 'string' || record.secret.trim() === '' || record.secret.includes(String.fromCharCode(0)) || record.secret.length > 256) return undefined
  const prompt = nullableTextField(record.prompt, 4000)
  if ('prompt' in record && prompt === undefined) return undefined
  return {
    operation: 'source-save',
    sourceType: 'webhook',
    ...common,
    ...(record.kind === undefined ? {} : { kind: 'github' }),
    secret: record.secret.trim(),
    ...(prompt === undefined ? {} : { prompt }),
  }
}

function parseRepoWikiGenerate(body: string): RepoWikiGenerateRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (sortedKeys(record) !== 'workspaceId') return undefined
  if (typeof record.workspaceId !== 'string' || record.workspaceId.trim() === '' || record.workspaceId.trim().length > 128) return undefined
  return { workspaceId: record.workspaceId.trim() }
}

/** One closed knowledge-base create: exact key set `{name, scope, workspaceRefs}`.
 *  `baseId`, `documentCount` and `updatedAt` are the store's to mint — accepting them here would
 *  let a caller claim an identity or backdate a row. The 50-character ceiling matches the dialog's
 *  own counter, so the boundary cannot accept a name the UI refuses to produce. */
const OWNERSHIP_SCOPES: readonly KnowledgeOwnershipScope[] = ['personal', 'org', 'business_domain', 'business_scenario', 'company', 'sage_pack']
const RANGE_MODES: readonly ExternalSourceRange['rangeMode'][] = ['entire_connection', 'scoped_containers']
const RANGE_VALIDATION_STATES: readonly ExternalSourceRange['validationState'][] = ['pending', 'verified', 'inaccessible', 'unsupported', 'stale']
const CONNECTION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu

function parseOwnershipScopeField(value: unknown): KnowledgeOwnershipScope | undefined {
  return typeof value === 'string' && (OWNERSHIP_SCOPES as readonly string[]).includes(value)
    ? value as KnowledgeOwnershipScope : undefined
}

function parseExternalSourceRangeField(value: unknown): ExternalSourceRange | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (!Object.keys(record).every((key) => ['connectionId', 'rangeMode', 'containerRefs', 'validationState'].includes(key))) return undefined
  if (typeof record.connectionId !== 'string' || !CONNECTION_ID_RE.test(record.connectionId)) return undefined
  if (typeof record.rangeMode !== 'string' || !(RANGE_MODES as readonly string[]).includes(record.rangeMode)) return undefined
  if (typeof record.validationState !== 'string' || !(RANGE_VALIDATION_STATES as readonly string[]).includes(record.validationState)) return undefined
  if (!Array.isArray(record.containerRefs) || record.containerRefs.length > 64) return undefined
  const refs: ExternalSourceRange['containerRefs'][number][] = []
  for (const raw of record.containerRefs) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
    const item = raw as Record<string, unknown>
    if (!Object.keys(item).every((key) => ['externalId', 'label', 'isDynamicContainer'].includes(key))) return undefined
    if (typeof item.externalId !== 'string' || item.externalId.trim() === '' || item.externalId.length > 256) return undefined
    if (item.label !== undefined && (typeof item.label !== 'string' || item.label.length > 128)) return undefined
    if (typeof item.isDynamicContainer !== 'boolean') return undefined
    refs.push({
      externalId: item.externalId.trim(),
      ...(item.label === undefined ? {} : { label: item.label.trim() }),
      isDynamicContainer: item.isDynamicContainer,
    })
  }
  return {
    connectionId: record.connectionId,
    rangeMode: record.rangeMode as ExternalSourceRange['rangeMode'],
    containerRefs: refs,
    validationState: record.validationState as ExternalSourceRange['validationState'],
  }
}

function parseKnowledgeWrite(body: string): KnowledgeBaseCreateRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort().join()
  if (record.kind === 'note-append') {
    if (keys !== 'baseId,content,kind,title' && keys !== 'baseId,content,kind,sourceRef,title') return undefined
    const { baseId, title, content, sourceRef } = record
    if (typeof baseId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(baseId.trim())) return undefined
    if (typeof title !== 'string' || title.trim() === '' || title.trim().length > 256) return undefined
    if (typeof content !== 'string' || content.trim() === '' || content.trim().length > 2000) return undefined
    if (sourceRef !== undefined && (typeof sourceRef !== 'string' || sourceRef.trim() === '' || sourceRef.trim().length > 256)) return undefined
    return {
      kind: 'note-append',
      baseId: baseId.trim(),
      title: title.trim(),
      content: content.trim(),
      ...(typeof sourceRef === 'string' ? { sourceRef: sourceRef.trim() } : {}),
    }
  }
  if (record.kind === 'document-import') {
    // BR-65: sourceToken is required — a byte-only import has no provenance.
    if (keys !== 'baseId,fileName,kind,sourceToken,text') return undefined
    const { baseId, fileName, text, sourceToken } = record
    if (typeof baseId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(baseId.trim())) return undefined
    if (typeof fileName !== 'string' || fileName.trim() === '' || fileName.trim().length > 256) return undefined
    if (typeof text !== 'string' || text.trim() === '' || text.length > MAX_KNOWLEDGE_IMPORT_CHARS) return undefined
    if (typeof sourceToken !== 'string' || sourceToken.trim() === '' || sourceToken.trim().length > 128) return undefined
    return { kind: 'document-import', baseId: baseId.trim(), fileName: fileName.trim(), text, sourceToken: sourceToken.trim() }
  }
  if (record.kind === 'install-extension') {
    const hasFiles = 'files' in record
    const hasSourceToken = 'sourceToken' in record
    const hasCatalogRef = 'catalogRef' in record
    if (Number(hasFiles) + Number(hasSourceToken) + Number(hasCatalogRef) > 1) return undefined
    const payloadKeys = hasFiles ? 'category,displayName,files,id,kind'
      : hasSourceToken ? 'category,displayName,id,kind,sourceToken'
      : hasCatalogRef ? 'catalogRef,category,displayName,id,kind'
      : 'category,displayName,id,kind'
    if (keys !== payloadKeys && keys !== `${payloadKeys},version`) return undefined
    const { category, id, displayName, version } = record
    if (category !== 'plugins' && category !== 'skills' && category !== 'connectors' && category !== 'agents') return undefined
    if (typeof id !== 'string' || id.trim() === '' || id.trim().length > 128) return undefined
    if (typeof displayName !== 'string' || displayName.trim() === '' || displayName.trim().length > 200) return undefined
    if (version !== undefined && (typeof version !== 'string' || version.trim() === '' || version.trim().length > 64)) return undefined
    const parsedFiles: { path: string, content: string }[] = []
    if (hasFiles) {
      const rawFiles: unknown = record.files
      if (category !== 'skills' || !Array.isArray(rawFiles) || rawFiles.length === 0 || rawFiles.length > MAX_SKILL_INSTALL_FILES) return undefined
      let totalChars = 0
      for (const file of rawFiles) {
        if (file === null || typeof file !== 'object' || Array.isArray(file)) return undefined
        const fileKeys = Object.keys(file as Record<string, unknown>).sort().join(',')
        if (fileKeys !== 'content,path') return undefined
        const { path, content } = file as Record<string, unknown>
        if (typeof path !== 'string' || !SKILL_INSTALL_PATH.test(path) || path.split('/').includes('..')) return undefined
        if (typeof content !== 'string' || content.length === 0 || content.length > MAX_SKILL_INSTALL_FILE_CHARS) return undefined
        totalChars += content.length
        if (totalChars > MAX_SKILL_INSTALL_TOTAL_CHARS) return undefined
        parsedFiles.push({ path, content })
      }
    }
    if (hasSourceToken) {
      if (category !== 'skills') return undefined
      const sourceToken = record.sourceToken
      if (typeof sourceToken !== 'string' || sourceToken.trim() === '' || sourceToken.trim().length > 128) return undefined
    }
    if (hasCatalogRef) {
      const catalogRef = record.catalogRef
      if (typeof catalogRef !== 'string' || catalogRef.trim() === '' || catalogRef.trim().length > 128) return undefined
    }
    return {
      kind: 'install-extension',
      category,
      id: id.trim(),
      displayName: displayName.trim(),
      ...(typeof version === 'string' ? { version: version.trim() } : {}),
      ...(parsedFiles.length > 0 ? { files: parsedFiles } : {}),
      ...(hasSourceToken ? { sourceToken: (record.sourceToken as string).trim() } : {}),
      ...(hasCatalogRef ? { catalogRef: (record.catalogRef as string).trim() } : {}),
    }
  }
  if (record.kind === 'uninstall-extension') {
    if (keys !== 'category,id,kind') return undefined
    const { category, id } = record
    if (category !== 'skills' && category !== 'connectors' && category !== 'agents') return undefined
    if (typeof id !== 'string' || id.trim() === '' || id.trim().length > 128) return undefined
    return { kind: 'uninstall-extension', category, id: id.trim() }
  }
  if (record.kind === 'citation-toggle') {
    if (keys !== 'baseId,citationEnabled,kind' && keys !== 'baseId,citationEnabled,entryId,kind') return undefined
    const { baseId, entryId, citationEnabled } = record
    if (typeof baseId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(baseId.trim())) return undefined
    if (typeof citationEnabled !== 'boolean') return undefined
    if (entryId !== undefined && (typeof entryId !== 'string' || entryId.trim() === '' || entryId.trim().length > 128)) return undefined
    return {
      kind: 'citation-toggle',
      baseId: baseId.trim(),
      citationEnabled,
      ...(typeof entryId === 'string' ? { entryId: entryId.trim() } : {}),
    }
  }
  if (record.kind === 'artifact-restore-version') {
    if (keys !== 'artifactId,kind,targetVersion') return undefined
    const { artifactId, targetVersion } = record
    if (typeof artifactId !== 'string' || artifactId.trim() === '' || artifactId.trim().length > 128) return undefined
    if (typeof targetVersion !== 'string' || targetVersion.trim() === '' || targetVersion.trim().length > 64) return undefined
    return { kind: 'artifact-restore-version', artifactId: artifactId.trim(), targetVersion: targetVersion.trim() }
  }
  if (record.kind === 'runtime-capabilities-update') {
    const allowed = new Set(['kind', 'sandboxMode', 'agentTeamEnabled', 'worktreeIsolationEnabled', 'sessionSearchEnabled', 'commerceOperatorsMcpEnabled', 'knowledgeRecallMcpEnabled', 'companionBrowserEnabled', 'mobilePairingAction', 'mobilePairingAllowLan'])
    if (!Object.keys(record).every((k) => allowed.has(k))) return undefined
    if (record.sandboxMode !== undefined && record.sandboxMode !== 'workspace-write' && record.sandboxMode !== 'read-only') return undefined
    if (record.agentTeamEnabled !== undefined && typeof record.agentTeamEnabled !== 'boolean') return undefined
    if (record.worktreeIsolationEnabled !== undefined && typeof record.worktreeIsolationEnabled !== 'boolean') return undefined
    if (record.sessionSearchEnabled !== undefined && typeof record.sessionSearchEnabled !== 'boolean') return undefined
    if (record.commerceOperatorsMcpEnabled !== undefined && typeof record.commerceOperatorsMcpEnabled !== 'boolean') return undefined
    if (record.knowledgeRecallMcpEnabled !== undefined && typeof record.knowledgeRecallMcpEnabled !== 'boolean') return undefined
    if (record.companionBrowserEnabled !== undefined && typeof record.companionBrowserEnabled !== 'boolean') return undefined
    if (record.mobilePairingAction !== undefined && record.mobilePairingAction !== 'mint' && record.mobilePairingAction !== 'revoke') return undefined
    if (record.mobilePairingAllowLan !== undefined && typeof record.mobilePairingAllowLan !== 'boolean') return undefined
    return {
      kind: 'runtime-capabilities-update',
      ...(record.sandboxMode === undefined ? {} : { sandboxMode: record.sandboxMode }),
      ...(record.agentTeamEnabled === undefined ? {} : { agentTeamEnabled: record.agentTeamEnabled }),
      ...(record.worktreeIsolationEnabled === undefined ? {} : { worktreeIsolationEnabled: record.worktreeIsolationEnabled }),
      ...(record.sessionSearchEnabled === undefined ? {} : { sessionSearchEnabled: record.sessionSearchEnabled }),
      ...(record.commerceOperatorsMcpEnabled === undefined ? {} : { commerceOperatorsMcpEnabled: record.commerceOperatorsMcpEnabled }),
      ...(record.knowledgeRecallMcpEnabled === undefined ? {} : { knowledgeRecallMcpEnabled: record.knowledgeRecallMcpEnabled }),
      ...(record.companionBrowserEnabled === undefined ? {} : { companionBrowserEnabled: record.companionBrowserEnabled }),
      ...(record.mobilePairingAction === undefined ? {} : { mobilePairingAction: record.mobilePairingAction }),
      ...(record.mobilePairingAllowLan === undefined ? {} : { mobilePairingAllowLan: record.mobilePairingAllowLan }),
    }
  }
  if (record.kind === 'embedding-config-update') {
    const allowed = new Set(['kind', 'enabled', 'baseUrl', 'model', 'apiKey', 'clearApiKey'])
    if (!Object.keys(record).every((k) => allowed.has(k))) return undefined
    if (record.enabled !== undefined && typeof record.enabled !== 'boolean') return undefined
    if (record.baseUrl !== undefined && (typeof record.baseUrl !== 'string' || record.baseUrl.length > 512)) return undefined
    if (record.model !== undefined && (typeof record.model !== 'string' || record.model.length > 128)) return undefined
    if (record.apiKey !== undefined && (typeof record.apiKey !== 'string' || record.apiKey.length > 512)) return undefined
    if (record.clearApiKey !== undefined && typeof record.clearApiKey !== 'boolean') return undefined
    return {
      kind: 'embedding-config-update',
      ...(record.enabled === undefined ? {} : { enabled: record.enabled }),
      ...(record.baseUrl === undefined ? {} : { baseUrl: record.baseUrl }),
      ...(record.model === undefined ? {} : { model: record.model }),
      ...(record.apiKey === undefined ? {} : { apiKey: record.apiKey }),
      ...(record.clearApiKey === undefined ? {} : { clearApiKey: record.clearApiKey }),
    }
  }
  if (record.kind === 'workspace-lock') {
    const allowed = new Set(['kind', 'op', 'reason', 'passphrase', 'currentPassphrase'])
    if (!Object.keys(record).every((k) => allowed.has(k))) return undefined
    const op = record.op
    if (op !== 'read' && op !== 'lock' && op !== 'unlock' && op !== 'set-passphrase') return undefined
    if (record.reason !== undefined && (typeof record.reason !== 'string' || record.reason.length > 64)) return undefined
    if (record.passphrase !== undefined && (typeof record.passphrase !== 'string' || record.passphrase.length > 256)) return undefined
    if (record.currentPassphrase !== undefined && (typeof record.currentPassphrase !== 'string' || record.currentPassphrase.length > 256)) return undefined
    return {
      kind: 'workspace-lock',
      op,
      ...(record.reason === undefined ? {} : { reason: record.reason }),
      ...(record.passphrase === undefined ? {} : { passphrase: record.passphrase }),
      ...(record.currentPassphrase === undefined ? {} : { currentPassphrase: record.currentPassphrase }),
    }
  }
  if (record.kind === 'mcp-base-create') {
    const allowed = new Set(['kind', 'name', 'mcpServerName', 'scope', 'workspaceRefs', 'usageProtocol', 'unavailableFallbackText', 'recommendedPresetRef', 'ownershipScope', 'sourceRange'])
    if (!Object.keys(record).every((k) => allowed.has(k))) return undefined
    const { name, mcpServerName, scope, workspaceRefs, usageProtocol, unavailableFallbackText, recommendedPresetRef, ownershipScope, sourceRange } = record
    if (typeof name !== 'string' || name.trim() === '' || name.trim().length > 64) return undefined
    if (typeof mcpServerName !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/u.test(mcpServerName.trim())) return undefined
    if (scope !== undefined && scope !== 'user' && scope !== 'workspace') return undefined
    if (workspaceRefs !== undefined && (!Array.isArray(workspaceRefs) || workspaceRefs.some((r) => typeof r !== 'string' || r === ''))) return undefined
    const resolvedScope = scope ?? 'user'
    const resolvedRefs = (workspaceRefs ?? []) as string[]
    if (resolvedScope === 'user' && resolvedRefs.length !== 0) return undefined
    if (resolvedScope === 'workspace' && resolvedRefs.length === 0) return undefined
    if (usageProtocol !== undefined && (typeof usageProtocol !== 'string' || usageProtocol.length > 2048)) return undefined
    if (unavailableFallbackText !== undefined && (typeof unavailableFallbackText !== 'string' || unavailableFallbackText.length > 512)) return undefined
    if (recommendedPresetRef !== undefined && (typeof recommendedPresetRef !== 'string' || recommendedPresetRef.trim() === '' || recommendedPresetRef.length > 64)) return undefined
    const parsedOwnershipScope = parseOwnershipScopeField(ownershipScope)
    if (ownershipScope !== undefined && parsedOwnershipScope === undefined) return undefined
    const parsedSourceRange = parseExternalSourceRangeField(sourceRange)
    if (sourceRange !== undefined && parsedSourceRange === undefined) return undefined
    return {
      kind: 'mcp-base-create',
      name: name.trim(),
      mcpServerName: mcpServerName.trim(),
      ...(scope === undefined ? {} : { scope }),
      ...(workspaceRefs === undefined ? {} : { workspaceRefs: resolvedRefs }),
      ...(usageProtocol === undefined ? {} : { usageProtocol }),
      ...(unavailableFallbackText === undefined ? {} : { unavailableFallbackText }),
      ...(recommendedPresetRef === undefined ? {} : { recommendedPresetRef: recommendedPresetRef.trim() }),
      ...(parsedOwnershipScope === undefined ? {} : { ownershipScope: parsedOwnershipScope }),
      ...(parsedSourceRange === undefined ? {} : { sourceRange: parsedSourceRange }),
    }
  }
  if (record.kind === 'mcp-base-update') {
    const allowed = new Set(['kind', 'baseId', 'name', 'mcpServerName', 'usageProtocol', 'unavailableFallbackText', 'recommendedPresetRef', 'ownershipScope', 'sourceRange'])
    if (!Object.keys(record).every((k) => allowed.has(k))) return undefined
    const { baseId, name, mcpServerName, usageProtocol, unavailableFallbackText, recommendedPresetRef, ownershipScope, sourceRange } = record
    if (typeof baseId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(baseId.trim())) return undefined
    if (name !== undefined && (typeof name !== 'string' || name.trim() === '' || name.trim().length > 64)) return undefined
    if (mcpServerName !== undefined && (typeof mcpServerName !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/u.test(mcpServerName.trim()))) return undefined
    if (usageProtocol !== undefined && (typeof usageProtocol !== 'string' || usageProtocol.length > 2048)) return undefined
    if (unavailableFallbackText !== undefined && (typeof unavailableFallbackText !== 'string' || unavailableFallbackText.length > 512)) return undefined
    if (recommendedPresetRef !== undefined && (typeof recommendedPresetRef !== 'string' || recommendedPresetRef.length > 64)) return undefined
    const parsedOwnershipScope = parseOwnershipScopeField(ownershipScope)
    if (ownershipScope !== undefined && parsedOwnershipScope === undefined) return undefined
    const parsedSourceRange = parseExternalSourceRangeField(sourceRange)
    if (sourceRange !== undefined && parsedSourceRange === undefined) return undefined
    if (name === undefined && mcpServerName === undefined && usageProtocol === undefined && unavailableFallbackText === undefined && recommendedPresetRef === undefined && ownershipScope === undefined && sourceRange === undefined) return undefined
    return {
      kind: 'mcp-base-update',
      baseId: baseId.trim(),
      ...(name === undefined ? {} : { name: name.trim() }),
      ...(mcpServerName === undefined ? {} : { mcpServerName: mcpServerName.trim() }),
      ...(usageProtocol === undefined ? {} : { usageProtocol }),
      ...(unavailableFallbackText === undefined ? {} : { unavailableFallbackText }),
      ...(recommendedPresetRef === undefined ? {} : { recommendedPresetRef }),
      ...(parsedOwnershipScope === undefined ? {} : { ownershipScope: parsedOwnershipScope }),
      ...(parsedSourceRange === undefined ? {} : { sourceRange: parsedSourceRange }),
    }
  }
  if (record.kind === 'expert-binding-set') {
    if (keys !== 'baseId,enabled,expertId,kind,role' && keys !== 'baseId,enabled,expertId,kind,origin,role') return undefined
    const { expertId, baseId, role, enabled, origin } = record
    if (typeof expertId !== 'string' || !/^(?:MGT|AGT|USR)-[A-Za-z0-9_-]{1,32}$/u.test(expertId.trim())) return undefined
    if (typeof baseId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(baseId.trim())) return undefined
    if (role !== 'primary' && role !== 'secondary') return undefined
    if (typeof enabled !== 'boolean') return undefined
    if (origin !== undefined && origin !== 'recommended' && origin !== 'user') return undefined
    return {
      kind: 'expert-binding-set',
      expertId: expertId.trim(),
      baseId: baseId.trim(),
      role,
      enabled,
      ...(origin === undefined ? {} : { origin }),
    }
  }
  if (record.kind === 'expert-binding-remove') {
    if (keys !== 'baseId,expertId,kind') return undefined
    const { expertId, baseId } = record
    if (typeof expertId !== 'string' || !/^(?:MGT|AGT|USR)-[A-Za-z0-9_-]{1,32}$/u.test(expertId.trim())) return undefined
    if (typeof baseId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(baseId.trim())) return undefined
    return { kind: 'expert-binding-remove', expertId: expertId.trim(), baseId: baseId.trim() }
  }
  if (record.kind === 'base-rename') {
    if (keys !== 'baseId,kind,name') return undefined
    const { baseId, name } = record
    if (typeof baseId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(baseId.trim())) return undefined
    if (typeof name !== 'string' || name.trim() === '' || name.trim().length > 50) return undefined
    return { kind: 'base-rename', baseId: baseId.trim(), name: name.trim() }
  }
  if (record.kind === 'base-delete') {
    if (keys !== 'baseId,kind') return undefined
    const { baseId } = record
    if (typeof baseId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(baseId.trim())) return undefined
    return { kind: 'base-delete', baseId: baseId.trim() }
  }
  if (record.kind === 'entry-update') {
    const allowed = new Set(['kind', 'baseId', 'entryId', 'title', 'content'])
    if (!Object.keys(record).every((k) => allowed.has(k))) return undefined
    const { baseId, entryId, title, content } = record
    if (typeof baseId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(baseId.trim())) return undefined
    if (typeof entryId !== 'string' || entryId.trim() === '' || entryId.trim().length > 128) return undefined
    if (title !== undefined && (typeof title !== 'string' || title.trim() === '' || title.trim().length > 256)) return undefined
    if (content !== undefined && (typeof content !== 'string' || content.trim() === '' || content.length > MAX_KNOWLEDGE_IMPORT_CHARS)) return undefined
    if (title === undefined && content === undefined) return undefined
    return {
      kind: 'entry-update',
      baseId: baseId.trim(),
      entryId: entryId.trim(),
      ...(typeof title === 'string' ? { title: title.trim() } : {}),
      ...(typeof content === 'string' ? { content: content.trim() } : {}),
    }
  }
  if (record.kind === 'entry-remove') {
    if (keys !== 'baseId,entryId,kind') return undefined
    const { baseId, entryId } = record
    if (typeof baseId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(baseId.trim())) return undefined
    if (typeof entryId !== 'string' || entryId.trim() === '' || entryId.trim().length > 128) return undefined
    return { kind: 'entry-remove', baseId: baseId.trim(), entryId: entryId.trim() }
  }
  if (keys !== 'name,scope,workspaceRefs' && !(record.kind === 'base-create' && keys === 'kind,name,scope,workspaceRefs')) return undefined
  const { name, scope, workspaceRefs } = record
  if (typeof name !== 'string') return undefined
  const trimmed = name.trim()
  if (trimmed === '' || trimmed.length > 50) return undefined
  if (scope !== 'user' && scope !== 'workspace') return undefined
  if (!Array.isArray(workspaceRefs)) return undefined
  if (workspaceRefs.some(ref => typeof ref !== 'string' || ref === '')) return undefined
  const refs = workspaceRefs as string[]
  if (scope === 'user' && refs.length !== 0) return undefined
  if (scope === 'workspace' && refs.length === 0) return undefined
  if (new Set(refs).size !== refs.length) return undefined
  return { ...(record.kind === 'base-create' ? { kind: 'base-create' as const } : {}), name: trimmed, scope, workspaceRefs: refs }
}

/** QDR.P07: four closed collaboration writes, each an exact key set.
 *
 *  Why one route and four `kind`s rather than four routes: the objects share one store and one
 *  admission family, and every extra route enlarges the authority surface @sagesanbao-state-matrix
 *  and route-authority have to pin. The `kind` discriminator is checked against the exact key set,
 *  so a body cannot smuggle a field that belongs to another kind.
 *
 *  Timestamps are never accepted here: the store stamps them. `status` is refused on a create for
 *  `issue-move`/`project-move` because a status change must walk the transition graph as its own
 *  command, not ride a create. */
/** Wave M3 (ADR-0533): strict parser for v2 market preview/confirm & multi-source mutations. */
function parseMarketV2InstallAction(body: string): MarketV2InstallActionRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const r = value as Record<string, unknown>
  if (typeof r.action !== 'string') return undefined
  const keys = Object.keys(r).sort().join(',')
  const str = (v: unknown, max: number): string | undefined =>
    typeof v === 'string' && v.trim() !== '' && v.trim().length <= max ? v.trim() : undefined
  if (r.action === 'preview' && keys === 'action,itemId,sourceId') {
    const sourceId = str(r.sourceId, 120); const itemId = str(r.itemId, 200)
    return sourceId && itemId ? { action: 'preview', sourceId, itemId } : undefined
  }
  if (r.action === 'confirm' && keys === 'action,previewId') {
    const previewId = str(r.previewId, 120)
    return previewId ? { action: 'confirm', previewId } : undefined
  }
  if ((r.action === 'sources-select' || r.action === 'sources-remove') && keys === 'action,kind,sourceId') {
    const sourceId = str(r.sourceId, 120)
    return (r.kind === 'plugin' || r.kind === 'skill') && sourceId ? { action: r.action, kind: r.kind, sourceId } : undefined
  }
  if (r.action === 'sources-reorder' && keys === 'action,direction,kind,sourceId') {
    const sourceId = str(r.sourceId, 120)
    return (r.kind === 'plugin' || r.kind === 'skill') && (r.direction === 'up' || r.direction === 'down') && sourceId
      ? { action: 'sources-reorder', kind: r.kind, sourceId, direction: r.direction }
      : undefined
  }
  if (r.action === 'sources-add' && (keys === 'action,kind,name,url' || keys === 'action,description,kind,name,url')) {
    const name = str(r.name, 80); const url = str(r.url, 2048)
    const description = r.description === undefined ? undefined : (typeof r.description === 'string' ? r.description.trim().slice(0, 200) : null)
    if (description === null) return undefined
    return (r.kind === 'plugin' || r.kind === 'skill') && name && url
      ? { action: 'sources-add', kind: r.kind, name, url, ...(description === undefined ? {} : { description }) }
      : undefined
  }
  // PM11 (ADR-0534): lifecycle actions share the closed `action,name` grammar —
  // package-name charset is re-validated by the install store, not here.
  if ((r.action === 'toggle' || r.action === 'check-update' || r.action === 'update' || r.action === 'uninstall')
    && keys === 'action,name') {
    const name = str(r.name, 220)
    return name === undefined ? undefined : { action: r.action, name }
  }
  return undefined
}

export function parseCollaborationWrite(body: string): CollaborationWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const kind = record.kind
  const STATUSES = ['backlog', 'active', 'review', 'done'] as const
  const isStatus = (candidate: unknown): candidate is (typeof STATUSES)[number] =>
    typeof candidate === 'string' && (STATUSES as readonly string[]).includes(candidate)
  const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u
  const text = (candidate: unknown, max: number): string | undefined => {
    if (typeof candidate !== 'string') return undefined
    const trimmed = candidate.trim()
    if (trimmed === '' || trimmed.length > max) return undefined
    return trimmed
  }

  if (kind === 'project-create') {
    const keys = Object.keys(record).sort().join()
    if (keys !== 'kind,projectId,title' && keys !== 'kind,projectId,status,title'
      && keys !== 'kind,projectId,summary,title' && keys !== 'kind,projectId,status,summary,title') return undefined
    const projectId = record.projectId
    if (typeof projectId !== 'string' || !ID.test(projectId)) return undefined
    const title = text(record.title, 200)
    if (title === undefined) return undefined
    const summary = record.summary === undefined ? undefined : text(record.summary, 2000)
    if (record.summary !== undefined && summary === undefined) return undefined
    const status = record.status === undefined ? undefined : record.status
    if (status !== undefined && !isStatus(status)) return undefined
    return { kind, projectId, title, ...(summary === undefined ? {} : { summary }), ...(status === undefined ? {} : { status }) }
  }

  if (kind === 'project-move') {
    if (Object.keys(record).sort().join() !== 'kind,projectId,status') return undefined
    const projectId = record.projectId
    if (typeof projectId !== 'string' || !ID.test(projectId)) return undefined
    if (!isStatus(record.status)) return undefined
    return { kind, projectId, status: record.status }
  }

  if (kind === 'issue-create') {
    const keys = Object.keys(record).sort().join()
    const base = ['issueId', 'kind', 'projectId', 'title']
    const withSummary = ['issueId', 'kind', 'projectId', 'summary', 'title']
    const withStatus = ['issueId', 'kind', 'projectId', 'status', 'title']
    const withBoth = ['issueId', 'kind', 'projectId', 'status', 'summary', 'title']
    if (![base.join(), withSummary.join(), withStatus.join(), withBoth.join()].includes(keys)) return undefined
    const issueId = record.issueId
    const projectId = record.projectId
    if (typeof issueId !== 'string' || !ID.test(issueId)) return undefined
    if (typeof projectId !== 'string' || !ID.test(projectId)) return undefined
    const title = text(record.title, 200)
    if (title === undefined) return undefined
    const summary = record.summary === undefined ? undefined : text(record.summary, 2000)
    if (record.summary !== undefined && summary === undefined) return undefined
    const status = record.status === undefined ? undefined : record.status
    if (status !== undefined && !isStatus(status)) return undefined
    return {
      kind,
      issueId,
      projectId,
      title,
      ...(summary === undefined ? {} : { summary }),
      ...(status === undefined ? {} : { status }),
    }
  }

  if (kind === 'issue-move') {
    if (Object.keys(record).sort().join() !== 'issueId,kind,status') return undefined
    const issueId = record.issueId
    if (typeof issueId !== 'string' || !ID.test(issueId)) return undefined
    if (!isStatus(record.status)) return undefined
    return { kind, issueId, status: record.status }
  }

  // Discussion has its own three-state vocabulary; it must not borrow the issue/project enum.
  const DISCUSSION_STATUSES = ['open', 'waiting', 'resolved'] as const
  const isDiscussionStatus = (candidate: unknown): candidate is (typeof DISCUSSION_STATUSES)[number] =>
    typeof candidate === 'string' && (DISCUSSION_STATUSES as readonly string[]).includes(candidate)

  if (kind === 'discussion-create') {
    const keys = Object.keys(record).sort().join()
    if (keys !== 'discussionId,kind,title' && keys !== 'discussionId,kind,summary,title') return undefined
    const discussionId = record.discussionId
    if (typeof discussionId !== 'string' || !ID.test(discussionId)) return undefined
    const title = text(record.title, 200)
    if (title === undefined) return undefined
    const summary = record.summary === undefined ? undefined : text(record.summary, 2000)
    if (record.summary !== undefined && summary === undefined) return undefined
    return { kind, discussionId, title, ...(summary === undefined ? {} : { summary }) }
  }

  if (kind === 'work-item-create') {
    // my-work has no status: its filter is a KIND, and the source workbench's disposition action
    // only produces log feedback. There is deliberately no work-item-move kind.
    const keys = Object.keys(record).sort().join()
    const base = ['kind', 'title', 'workItemId', 'workItemKind']
    const withMeta = ['kind', 'meta', 'title', 'workItemId', 'workItemKind']
    const withSummary = ['kind', 'summary', 'title', 'workItemId', 'workItemKind']
    const withBoth = ['kind', 'meta', 'summary', 'title', 'workItemId', 'workItemKind']
    if (![base.join(), withMeta.join(), withSummary.join(), withBoth.join()].includes(keys)) return undefined
    const workItemId = record.workItemId
    if (typeof workItemId !== 'string' || !ID.test(workItemId)) return undefined
    const title = text(record.title, 200)
    if (title === undefined) return undefined
    const workItemKind = record.workItemKind
    if (workItemKind !== 'needs' && workItemKind !== 'clarification' && workItemKind !== 'updates') return undefined
    const summary = record.summary === undefined ? undefined : text(record.summary, 2000)
    if (record.summary !== undefined && summary === undefined) return undefined
    const meta = record.meta === undefined ? undefined : text(record.meta, 200)
    if (record.meta !== undefined && meta === undefined) return undefined
    return {
      kind,
      workItemId,
      title,
      workItemKind,
      ...(summary === undefined ? {} : { summary }),
      ...(meta === undefined ? {} : { meta }),
    }
  }

  if (kind === 'discussion-move') {
    if (Object.keys(record).sort().join() !== 'discussionId,kind,status') return undefined
    const discussionId = record.discussionId
    if (typeof discussionId !== 'string' || !ID.test(discussionId)) return undefined
    if (!isDiscussionStatus(record.status)) return undefined
    return { kind, discussionId, status: record.status }
  }

  return undefined
}

/** `{action:'describe'|'set', name, value?}` — the credential names stay host-allowlisted; this
 *  boundary only checks the grammar so a malformed body never reaches the bridge. */
function parseCredentialRequest(body: string): { readonly action: 'describe' | 'set' | 'unset', readonly name: string, readonly value?: string } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const action = record.action
  if (action !== 'describe' && action !== 'set' && action !== 'unset') return undefined
  const keys = Object.keys(record)
  const allowed = action === 'set' ? ['action', 'name', 'value'] : ['action', 'name']
  if (keys.length !== allowed.length || !keys.every((key) => allowed.includes(key))) return undefined
  const name = record.name
  if (typeof name !== 'string' || name === '' || name.length > 128 || !/^[A-Z][A-Z0-9_]*$/u.test(name)) return undefined
  if (action === 'describe' || action === 'unset') return { action, name }
  const secret = record.value
  if (typeof secret !== 'string' || secret.trim() !== secret || secret.length < 8 || secret.length > 512
    || /[\u0000-\u001f\u007f]/u.test(secret)) return undefined
  return { action, name, value: secret }
}

/** ADR-0339 grammar mirror: exact key sets per action, the route name grammar, the API enum,
 *  an http(s) URL with no credentials/query/fragment, and 1..64 hand-entered model ids. The host
 *  re-checks the whole profile before it reaches the settings document. */
function parseModelConfigRequest(body: string): {
  readonly action: 'list' | 'save-route' | 'remove-route' | 'test-connection' | 'test-draft' | 'catalog' | 'set-default' | 'providers' | 'save-provider-models'
  readonly route?: string
  readonly profile?: unknown
  readonly expectedRevision?: number
  readonly provider?: string
  readonly model?: string
  readonly reasoningEffort?: string
  readonly modelIds?: readonly string[]
  readonly api?: 'openai-completions' | 'openai-responses' | 'anthropic-messages'
  readonly baseURL?: string
  readonly apiKey?: string
} | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const action = record.action
  if (action !== 'list' && action !== 'save-route' && action !== 'remove-route' && action !== 'test-connection'
    && action !== 'test-draft' && action !== 'catalog' && action !== 'set-default' && action !== 'providers' && action !== 'save-provider-models') return undefined
  const keys = Object.keys(record)
  const allowed = action === 'list' || action === 'catalog' || action === 'providers'
    ? ['action']
    : action === 'save-route'
      ? ['action', 'route', 'profile', 'expectedRevision']
      : action === 'remove-route'
        ? ['action', 'route', 'expectedRevision']
        : action === 'test-connection'
          ? ['action', 'route']
          : action === 'test-draft'
            ? ['action', 'provider', 'route', 'api', 'baseURL', 'apiKey']
            : action === 'save-provider-models'
              ? ['action', 'provider', 'modelIds']
              : ['action', 'provider', 'model', 'reasoningEffort']
  if (!keys.every((key) => allowed.includes(key))) return undefined
  if (action === 'test-draft') {
    const provider = record.provider
    const route = record.route
    const api = record.api
    const baseURL = record.baseURL
    const apiKey = record.apiKey
    if (provider !== undefined && (typeof provider !== 'string' || provider.trim() === '' || provider.length > 64)) return undefined
    if (route !== undefined && (typeof route !== 'string' || route.trim() === '' || route.length > 64)) return undefined
    if (api !== undefined && api !== 'openai-completions' && api !== 'openai-responses' && api !== 'anthropic-messages') return undefined
    if (baseURL !== undefined) {
      if (typeof baseURL !== 'string' || baseURL.trim() === '' || baseURL.length > 2048) return undefined
      try {
        const u = new URL(baseURL.trim())
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined
      } catch {
        return undefined
      }
    }
    if (apiKey !== undefined && (typeof apiKey !== 'string' || apiKey.length > 4096)) return undefined
    if (provider === undefined && route === undefined && baseURL === undefined) return undefined
    return {
      action: 'test-draft',
      ...(provider === undefined ? {} : { provider: provider.trim() }),
      ...(route === undefined ? {} : { route: route.trim() }),
      ...(api === undefined ? {} : { api }),
      ...(baseURL === undefined ? {} : { baseURL: baseURL.trim() }),
      ...(apiKey === undefined ? {} : { apiKey }),
    }
  }
  if (action === 'catalog' || action === 'providers') return { action }
  if (action === 'save-provider-models') {
    const provider = record.provider
    const modelIds = record.modelIds
    const bounded = (value: unknown, cap: number): value is string =>
      typeof value === 'string' && value === value.trim() && value !== '' && value.length <= cap
    if (!bounded(provider, 64) || !/^[a-z][a-z0-9-]*$/u.test(provider)) return undefined
    if (!Array.isArray(modelIds) || modelIds.length === 0 || modelIds.length > 64) return undefined
    if (!modelIds.every(id => bounded(id, 128))) return undefined
    return { action, provider, modelIds: [...new Set(modelIds)] }
  }
  if (action === 'set-default') {
    const provider = record.provider
    const model = record.model
    const effort = record.reasoningEffort
    const bounded = (value: unknown, cap: number): value is string =>
      typeof value === 'string' && value === value.trim() && value !== '' && value.length <= cap
    if (!bounded(provider, 128) || !bounded(model, 128)) return undefined
    if (effort !== undefined && !bounded(effort, 64)) return undefined
    return { action, provider, model, ...(effort === undefined ? {} : { reasoningEffort: effort }) }
  }
  const revision = record.expectedRevision
  if (revision !== undefined && (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)) return undefined
  if (action === 'list') return { action }
  const route = record.route
  if (typeof route !== 'string' || route === '' || route.length > 64 || !/^[a-z][a-z0-9-]*$/u.test(route)) return undefined
  if (action === 'remove-route') {
    return { action, route, ...(revision === undefined ? {} : { expectedRevision: revision }) }
  }
  if (action === 'test-connection') return { action, route }
  const profile = record.profile
  if (profile === null || typeof profile !== 'object' || Array.isArray(profile)) return undefined
  const fields = profile as Record<string, unknown>
  const profileKeys = Object.keys(fields)
  if (!profileKeys.every((key) => ['displayName', 'api', 'baseURL', 'apiKeyEnv', 'models'].includes(key))) return undefined
  if (fields.displayName !== undefined
    && (typeof fields.displayName !== 'string' || fields.displayName !== fields.displayName.trim()
      || fields.displayName === '' || fields.displayName.length > 64)) return undefined
  if (fields.apiKeyEnv !== undefined
    && (typeof fields.apiKeyEnv !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/u.test(fields.apiKeyEnv))) return undefined
  // ADR-0343: the key-only catalog shape — endpoint, protocol and models come from the installed
  // catalog for a provider it ships; whether the route names one is the host's question (the
  // route grammar alone cannot know the directory).
  if (fields.api === undefined && fields.baseURL === undefined && fields.models === undefined) {
    if (fields.apiKeyEnv === undefined) return undefined
    return { action, route, profile: fields, ...(revision === undefined ? {} : { expectedRevision: revision }) }
  }
  if (fields.api !== 'openai-completions' && fields.api !== 'openai-responses' && fields.api !== 'anthropic-messages') return undefined
  const baseURL = fields.baseURL
  if (typeof baseURL !== 'string' || baseURL !== baseURL.trim() || baseURL === '' || baseURL.length > 2048) return undefined
  let parsed: URL
  try {
    parsed = new URL(baseURL)
  } catch {
    return undefined
  }
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
    || parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') return undefined
  if (!Array.isArray(fields.models) || fields.models.length === 0 || fields.models.length > 64) return undefined
  for (const model of fields.models) {
    if (model === null || typeof model !== 'object' || Array.isArray(model)) return undefined
    const row = model as Record<string, unknown>
    const id = row.id
    if (Object.keys(row).length !== 1 || typeof id !== 'string' || id !== id.trim() || id === '' || id.length > 128) return undefined
  }
  return { action, route, profile: fields, ...(revision === undefined ? {} : { expectedRevision: revision }) }
}

/** C14 (ADR-0546 B3): `{matterRef, title}` — exactly two keys, title 1–60 visible chars. */
function parseSessionTitleRequest(body: string): { readonly matterRef: string, readonly title: string } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (Object.keys(record).length !== 2) return undefined
  const isRef = (candidate: unknown): candidate is string => typeof candidate === 'string' && candidate !== '' && candidate.length <= 256
  if (!isRef(record.matterRef)) return undefined
  if (typeof record.title !== 'string') return undefined
  const title = record.title.trim()
  if (title.length < 1 || title.length > 60) return undefined
  return { matterRef: record.matterRef, title: record.title }
}

function parseSessionControlRequest(body: string, pathname: string): unknown {  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const isRef = (candidate: unknown): candidate is string => typeof candidate === 'string' && candidate !== '' && candidate.length <= 256
  if (pathname.endsWith('/stop') && keys.length === 2 && keys.every((key) => key === 'matterRef' || key === 'subSessionId') && isRef(record.matterRef) && isRef(record.subSessionId)) {
    return { matterRef: record.matterRef, subSessionId: record.subSessionId }
  }
  if (pathname.endsWith('/stop')) {
    if (keys.length !== 1 || !isRef(record.matterRef)) return undefined
    return { matterRef: record.matterRef }
  }
  if (pathname.endsWith('/resume')) {
    if (keys.length !== 2 || !isRef(record.matterRef)) return undefined
    if (typeof record.workspaceRoot !== 'string' || record.workspaceRoot === '' || record.workspaceRoot.length > 4096) return undefined
    return { matterRef: record.matterRef, workspaceRoot: record.workspaceRoot }
  }
  // pending / queue: {action: 'edit', itemId, text} | {action: 'remove', itemId}
  if (record.action === 'edit') {
    if (keys.length !== 3 || !isRef(record.itemId)) return undefined
    if (typeof record.text !== 'string' || record.text.trim() === '' || record.text.length > MAX_SAGE_SESSION_TEXT_CHARS) return undefined
    return { action: 'edit', itemId: record.itemId, text: record.text }
  }
  if (record.action === 'remove') {
    if (keys.length !== 2 || !isRef(record.itemId)) return undefined
    return { action: 'remove', itemId: record.itemId }
  }
  return undefined
}

/** Ticket 009: `{action:'list'[, beforeSeq]}` | `{action:'detail', runSeq}` — exact members. */
/** ADR-0297: `{}` exactly — the attempt read carries no caller input beyond the request itself. */
function isAttemptStatusRequest(body: string): boolean {
  try {
    const value: unknown = JSON.parse(body)
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value as Record<string, unknown>).length === 0
  } catch {
    return false
  }
}

function parseSessionSuggestionsRequest(body: string): SessionSuggestionsRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length === 0) return {}
  if (keys.length !== 1 || keys[0] !== 'runSeq') return undefined
  if (!Number.isSafeInteger(record.runSeq) || (record.runSeq as number) < 1) return undefined
  return { runSeq: record.runSeq as number }
}

function parseSessionHistoryRequest(body: string):
  | { readonly action: 'list', readonly beforeSeq?: number }
  | { readonly action: 'detail', readonly runSeq: number }
  | { readonly action: 'sub-runs' }
  | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const isInt = (candidate: unknown): candidate is number => typeof candidate === 'number' && Number.isSafeInteger(candidate) && candidate >= 0
  if (record.action === 'list') {
    if (keys.length !== 1 && keys.length !== 2) return undefined
    if (!keys.every((key) => ['action', 'beforeSeq'].includes(key))) return undefined
    if (record.beforeSeq !== undefined && !isInt(record.beforeSeq)) return undefined
    return { action: 'list', ...(record.beforeSeq === undefined ? {} : { beforeSeq: record.beforeSeq }) }
  }
  if (record.action === 'detail') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'runSeq'].includes(key))) return undefined
    if (!isInt(record.runSeq)) return undefined
    return { action: 'detail', runSeq: record.runSeq }
  }
  if (record.action === 'sub-runs') {
    if (keys.length !== 1) return undefined
    return { action: 'sub-runs' }
  }
  return undefined
}

/** `{action:'select', kind, ref}` / `{action:'clear', kind[, ref]}` — exactly (038). */
function parseInputSelectionsRequest(body: string):
  | { readonly action: 'select', readonly kind: InputSelectionKind, readonly ref: string }
  | { readonly action: 'clear', readonly kind: InputSelectionKind, readonly ref?: string }
  | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (record.kind !== 'skill' && record.kind !== 'plugin' && record.kind !== 'knowledge') return undefined
  if (record.action === 'select') {
    if (keys.length !== 3 || !keys.every((key) => ['action', 'kind', 'ref'].includes(key))) return undefined
    if (typeof record.ref !== 'string' || record.ref.trim() === '' || record.ref.length > 128) return undefined
    return { action: 'select', kind: record.kind, ref: record.ref }
  }
  if (record.action === 'clear') {
    if (keys.length !== 2 && keys.length !== 3) return undefined
    if (!keys.every((key) => ['action', 'kind', 'ref'].includes(key))) return undefined
    if (record.ref !== undefined && (typeof record.ref !== 'string' || record.ref.trim() === '' || record.ref.length > 128)) return undefined
    return { action: 'clear', kind: record.kind, ...(record.ref === undefined ? {} : { ref: record.ref }) }
  }
  return undefined
}

/** `{action:'save', messageRef, text}` / `{action:'resend', editId[, workspaceRoot]}` /
 *  `{action:'verify', editId}` — exactly the declared members (036). */
function parseSessionEditsRequest(body: string):
  | { readonly action: 'save', readonly messageRef: string, readonly text: string }
  | { readonly action: 'resend', readonly editId: string, readonly workspaceRoot?: string }
  | { readonly action: 'verify', readonly editId: string }
  | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (record.action === 'save') {
    if (keys.length !== 3 || !keys.every((key) => ['action', 'messageRef', 'text'].includes(key))) return undefined
    if (typeof record.messageRef !== 'string' || record.messageRef.trim() === '' || record.messageRef.length > 160) return undefined
    if (typeof record.text !== 'string' || record.text.length > MAX_SAGE_SESSION_TEXT_CHARS) return undefined
    return { action: 'save', messageRef: record.messageRef, text: record.text }
  }
  if (record.action === 'resend') {
    if (keys.length !== 2 && keys.length !== 3) return undefined
    if (!keys.every((key) => ['action', 'editId', 'workspaceRoot'].includes(key))) return undefined
    if (typeof record.editId !== 'string' || record.editId.trim() === '' || record.editId.length > 160) return undefined
    if (record.workspaceRoot !== undefined && (typeof record.workspaceRoot !== 'string' || record.workspaceRoot.length > 4096)) return undefined
    return { action: 'resend', editId: record.editId, ...(record.workspaceRoot === undefined ? {} : { workspaceRoot: record.workspaceRoot as string }) }
  }
  if (record.action === 'verify') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'editId'].includes(key))) return undefined
    if (typeof record.editId !== 'string' || record.editId.trim() === '' || record.editId.length > 160) return undefined
    return { action: 'verify', editId: record.editId }
  }
  return undefined
}

/** `{action:'flag'|'unflag', kind:'user-message'|'assistant-reply', ref}` — exactly the
 *  declared members (A2-5 标为重要). */
function parseSessionMessageFlagRequest(body: string):
  | { readonly action: 'flag' | 'unflag', readonly kind: 'user-message' | 'assistant-reply', readonly ref: string }
  | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 3 || !keys.every((key) => ['action', 'kind', 'ref'].includes(key))) return undefined
  if (record.action !== 'flag' && record.action !== 'unflag') return undefined
  if (record.kind !== 'user-message' && record.kind !== 'assistant-reply') return undefined
  if (typeof record.ref !== 'string' || record.ref.trim() === '' || record.ref.length > 200) return undefined
  return { action: record.action, kind: record.kind, ref: record.ref }
}

/** `{action:'read'}` / `{action:'locate', runSeq}` — exactly the declared members (035). */
function parseSessionAnchorsRequest(body: string):
  | { readonly action: 'read' }
  | { readonly action: 'locate', readonly runSeq: number }
  | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const isInt = (candidate: unknown): candidate is number => typeof candidate === 'number' && Number.isSafeInteger(candidate) && candidate >= 0
  if (record.action === 'read') {
    if (keys.length !== 1) return undefined
    return { action: 'read' }
  }
  if (record.action === 'locate') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'runSeq'].includes(key))) return undefined
    if (!isInt(record.runSeq)) return undefined
    return { action: 'locate', runSeq: record.runSeq }
  }
  return undefined
}

/** `{action:'submit', text[, code, stage, correlation]}` / `{action:'verify', requestId}` — exactly
 *  the declared members; the payload carries NOTHING else (048). */
function parseFeedbackRequest(body: string):
  | { readonly action: 'submit', readonly text: string, readonly code?: string, readonly stage?: string, readonly correlation?: string }
  | { readonly action: 'verify', readonly requestId: string }
  | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedField = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && candidate.trim() === candidate && candidate !== '' && candidate.length <= 128
  if (record.action === 'submit') {
    if (keys.length < 2 || keys.length > 5 || !keys.every((key) => ['action', 'text', 'code', 'stage', 'correlation'].includes(key))) return undefined
    if (typeof record.text !== 'string' || record.text.trim() === '' || record.text.length > 4000) return undefined
    for (const key of ['code', 'stage', 'correlation'] as const) {
      if (record[key] !== undefined && !boundedField(record[key])) return undefined
    }
    return {
      action: 'submit',
      text: record.text,
      ...(record.code === undefined ? {} : { code: record.code as string }),
      ...(record.stage === undefined ? {} : { stage: record.stage as string }),
      ...(record.correlation === undefined ? {} : { correlation: record.correlation as string }),
    }
  }
  if (record.action === 'verify') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'requestId'].includes(key))) return undefined
    if (typeof record.requestId !== 'string' || record.requestId.trim() === '' || record.requestId.length > 128) return undefined
    return { action: 'verify', requestId: record.requestId }
  }
  return undefined
}

/** `{terminalId[, offset, lines]}` — exactly the declared members (043). */
function parseTerminalReadRequest(body: string): { readonly terminalId: string, readonly offset?: number, readonly lines?: number } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length < 1 || keys.length > 3 || !keys.every((key) => ['terminalId', 'offset', 'lines'].includes(key))) return undefined
  if (typeof record.terminalId !== 'string' || record.terminalId.trim() === '' || record.terminalId.length > 128) return undefined
  for (const [key, max] of [['offset', 1_000_000], ['lines', 500]] as const) {
    const candidate = record[key]
    if (candidate === undefined) continue
    if (typeof candidate !== 'number' || !Number.isSafeInteger(candidate) || candidate < (key === 'lines' ? 1 : 0) || candidate > max) return undefined
  }
  return {
    terminalId: record.terminalId,
    ...(record.offset === undefined ? {} : { offset: record.offset as number }),
    ...(record.lines === undefined ? {} : { lines: record.lines as number }),
  }
}

/** `{jobId[, offset]}` — exactly the declared members (T3). */
function parseJobReadRequest(body: string): { readonly jobId: string, readonly offset?: number } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length < 1 || keys.length > 2 || !keys.every((key) => ['jobId', 'offset'].includes(key))) return undefined
  if (typeof record.jobId !== 'string' || record.jobId.trim() === '' || record.jobId.length > 128) return undefined
  const candidate = record.offset
  if (candidate !== undefined && (typeof candidate !== 'number' || !Number.isSafeInteger(candidate) || candidate < 0 || candidate > 16_777_216)) return undefined
  return {
    jobId: record.jobId,
    ...(record.offset === undefined ? {} : { offset: record.offset as number }),
  }
}

/** T4: `{action:'create', matterRef, title, prompt, <one selector>, executorRef?}` or
 *  `{action:'delete', matterRef, sessionId, id}` — exactly the declared members.
 *  T15: `executorRef` declares the reminder's Executor (`'default'` or a preset
 *  id); absent keeps the legacy 回投原 Session behavior. */
type ScheduleWriteRequest =
  | {
    readonly action: 'create'
    readonly matterRef: string
    readonly title: string
    readonly prompt: string
    readonly executorRef?: string
    readonly after_seconds?: number
    readonly at?: string | { readonly date: string, readonly time: string, readonly time_zone: string }
    readonly every_seconds?: number
    readonly daily?: { readonly time: string, readonly time_zone: string }
    readonly weekly?: { readonly time: string, readonly time_zone: string, readonly weekdays: readonly number[] }
    readonly cron?: { readonly expression: string, readonly time_zone: string }
  }
  | { readonly action: 'delete', readonly matterRef: string, readonly sessionId: string, readonly id: string }

function readZoneTimedInput(value: unknown, keys: readonly string[]): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const present = Object.keys(record)
  if (present.length !== keys.length || !present.every((key) => keys.includes(key))) return undefined
  return record
}

function parseScheduleWriteRequest(body: string): ScheduleWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const ref = (v: unknown): v is string => typeof v === 'string' && v !== '' && v === v.trim() && !v.includes('\u0000') && v.length <= 256
  if (record.action === 'delete') {
    const keys = Object.keys(record)
    if (keys.length !== 4 || !keys.every((key) => ['action', 'matterRef', 'sessionId', 'id'].includes(key))) return undefined
    if (!ref(record.matterRef) || !ref(record.sessionId) || !ref(record.id)) return undefined
    return { action: 'delete', matterRef: record.matterRef, sessionId: record.sessionId, id: record.id }
  }
  if (record.action !== 'create') return undefined
  const selectorKeys = ['after_seconds', 'at', 'every_seconds', 'daily', 'weekly', 'cron']
  const keys = Object.keys(record)
  if (!keys.every((key) => ['action', 'matterRef', 'title', 'prompt', 'executorRef', ...selectorKeys].includes(key))) return undefined
  if (!ref(record.matterRef)) return undefined
  if (typeof record.title !== 'string' || record.title.trim() === '' || record.title.length > 120) return undefined
  if (typeof record.prompt !== 'string' || record.prompt.trim() === '' || record.prompt.length > 4000) return undefined
  // T15: the optional Executor declaration — `'default'` or a preset id shape;
  // semantic validity (roster membership, workspace) is the store's verdict.
  if (record.executorRef !== undefined
    && (typeof record.executorRef !== 'string'
      || (record.executorRef !== 'default' && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(record.executorRef)))) return undefined
  const present = selectorKeys.filter((key) => record[key] !== undefined)
  if (present.length !== 1) return undefined
  const selector = present[0]!
  const selected = record[selector]
  const out: Record<string, unknown> = {
    action: 'create', matterRef: record.matterRef, title: record.title, prompt: record.prompt,
    ...(record.executorRef === undefined ? {} : { executorRef: record.executorRef }),
  }
  switch (selector) {
    case 'after_seconds':
    case 'every_seconds': {
      if (typeof selected !== 'number' || !Number.isSafeInteger(selected) || selected <= 0 || selected > 31_536_000) return undefined
      out[selector] = selected
      return out as ScheduleWriteRequest
    }
    case 'at': {
      if (typeof selected === 'string') {
        if (!ref(selected) || selected.length > 64) return undefined
        out.at = selected
        return out as ScheduleWriteRequest
      }
      const atInput = readZoneTimedInput(selected, ['date', 'time', 'time_zone'])
      if (atInput === undefined || !ref(atInput.date) || atInput.date.length > 16 || !ref(atInput.time) || atInput.time.length > 32 || !ref(atInput.time_zone) || atInput.time_zone.length > 64) return undefined
      out.at = { date: atInput.date, time: atInput.time, time_zone: atInput.time_zone }
      return out as ScheduleWriteRequest
    }
    case 'daily': {
      const daily = readZoneTimedInput(selected, ['time', 'time_zone'])
      if (daily === undefined || !ref(daily.time) || daily.time.length > 32 || !ref(daily.time_zone) || daily.time_zone.length > 64) return undefined
      out.daily = { time: daily.time, time_zone: daily.time_zone }
      return out as ScheduleWriteRequest
    }
    case 'weekly': {
      const weekly = readZoneTimedInput(selected, ['time', 'time_zone', 'weekdays'])
      if (weekly === undefined || !ref(weekly.time) || weekly.time.length > 32 || !ref(weekly.time_zone) || weekly.time_zone.length > 64
        || !Array.isArray(weekly.weekdays) || weekly.weekdays.length === 0 || weekly.weekdays.length > 7
        || !weekly.weekdays.every((day) => typeof day === 'number' && Number.isSafeInteger(day) && day >= 1 && day <= 7)) return undefined
      out.weekly = { time: weekly.time, time_zone: weekly.time_zone, weekdays: weekly.weekdays as readonly number[] }
      return out as ScheduleWriteRequest
    }
    case 'cron': {
      const cron = readZoneTimedInput(selected, ['expression', 'time_zone'])
      if (cron === undefined || !ref(cron.expression) || cron.expression.length > 128 || !ref(cron.time_zone) || cron.time_zone.length > 64) return undefined
      out.cron = { expression: cron.expression, time_zone: cron.time_zone }
      return out as ScheduleWriteRequest
    }
    default:
      return undefined
  }
}

/** T6: the closed `/.sage/extensions/mcp` write grammar. The parser only decides the SHAPE
 *  (which act, which closed field set); the main store re-judges every value against the
 *  plugin's own config contract — a parser that "helps" by accepting more would move the
 *  failure out of the store's named codes. */
function readBoundedTextField(value: unknown, max: number): value is string {
  return typeof value === 'string' && value !== '' && value === value.trim()
    && value.length <= max && !value.includes(String.fromCharCode(0))
}

function readStringMap(value: unknown): value is Record<string, string> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(value as Record<string, unknown>)
  return entries.length <= 64 && entries.every(([key, item]) => key !== '' && typeof item === 'string' && item.length <= 512)
}

function parseMcpAutoCreateKb(raw: unknown): Record<string, unknown> | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const obj = raw as Record<string, unknown>
  const allowed = ['name', 'usageProtocol', 'unavailableFallbackText', 'recommendedPresetRef', 'bindRecommendedExperts']
  if (!Object.keys(obj).every((k) => allowed.includes(k))) return undefined
  if (!readBoundedTextField(obj.name, 64)) return undefined
  if (obj.usageProtocol !== undefined && (typeof obj.usageProtocol !== 'string' || obj.usageProtocol.length > 2048)) return undefined
  if (obj.unavailableFallbackText !== undefined && (typeof obj.unavailableFallbackText !== 'string' || obj.unavailableFallbackText.length > 512)) return undefined
  if (obj.recommendedPresetRef !== undefined && !readBoundedTextField(obj.recommendedPresetRef, 64)) return undefined
  if (obj.bindRecommendedExperts !== undefined && typeof obj.bindRecommendedExperts !== 'boolean') return undefined
  const out: Record<string, unknown> = { name: obj.name }
  if (obj.usageProtocol !== undefined) out.usageProtocol = obj.usageProtocol
  if (obj.unavailableFallbackText !== undefined) out.unavailableFallbackText = obj.unavailableFallbackText
  if (obj.recommendedPresetRef !== undefined) out.recommendedPresetRef = obj.recommendedPresetRef
  if (obj.bindRecommendedExperts !== undefined) out.bindRecommendedExperts = obj.bindRecommendedExperts
  return out
}

function parseMcpWriteRequest(body: string): McpRouteWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (record.action === 'connector-export') {
    if (Object.keys(record).length !== 1) return undefined
    return { action: 'connector-export' }
  }
  if (record.action === 'connector-discover') {
    if (!Object.keys(record).every((key) => key === 'action' || key === 'baseUrl' || key === 'connectorId')) return undefined
    if (!readBoundedTextField(record.baseUrl, 1024)) return undefined
    if (record.connectorId !== undefined && !readBoundedTextField(record.connectorId, 64)) return undefined
    return {
      action: 'connector-discover',
      baseUrl: record.baseUrl,
      ...(record.connectorId === undefined ? {} : { connectorId: record.connectorId }),
    }
  }
  if (record.action === 'connector-revoke') {
    if (!Object.keys(record).every((key) => key === 'action' || key === 'id')) return undefined
    if (!readBoundedTextField(record.id, 128)) return undefined
    return { action: 'connector-revoke', id: record.id }
  }
  if (record.action === 'delete') {
    const keys = Object.keys(record)
    if (!keys.every((key) => ['action', 'clearCredentials', 'id'].includes(key))) return undefined
    if (!readBoundedTextField(record.id, 128)) return undefined
    if (record.clearCredentials !== undefined && typeof record.clearCredentials !== 'boolean') return undefined
    return {
      action: 'delete',
      id: record.id,
      ...(record.clearCredentials === undefined ? {} : { clearCredentials: record.clearCredentials }),
    }
  }
  if (record.action === 'restart-host') {
    const keys = Object.keys(record)
    if (!keys.every((key) => ['action', 'force'].includes(key))) return undefined
    if (record.force !== undefined && typeof record.force !== 'boolean') return undefined
    return {
      action: 'restart-host',
      ...(record.force === undefined ? {} : { force: record.force }),
    }
  }
  if (record.action === 'oauth-revoke') {
    const keys = Object.keys(record)
    if (!keys.every((key) => ['action', 'serverName'].includes(key))) return undefined
    if (typeof record.serverName !== 'string' || !readBoundedTextField(record.serverName, 64)) return undefined
    return { action: 'oauth-revoke', serverName: record.serverName }
  }
  if (record.action === 'smoke-check') {
    const allowed = [
      'action', 'connectorId', 'productSlug', 'tier', 'transport', 'url', 'headers',
      'toolsets', 'waitBudgetSec', 'command', 'args', 'cwd', 'env', 'unannotatedToolFallback',
    ]
    if (!Object.keys(record).every((key) => allowed.includes(key))) return undefined
    if (typeof record.productSlug !== 'string' || !/^[a-z][a-z0-9_]{1,23}$/u.test(record.productSlug)) return undefined
    if (record.transport !== 'streamable-http' && record.transport !== 'sse'
      && record.transport !== 'auto-http' && record.transport !== 'stdio') return undefined
    if (record.tier !== undefined && record.tier !== 'L1-EMG' && record.tier !== 'L0-UNIVERSAL') return undefined
    if (record.connectorId !== undefined && !readBoundedTextField(record.connectorId, 64)) return undefined
    if (record.url !== undefined && !readBoundedTextField(record.url, 512)) return undefined
    if (record.headers !== undefined && !readStringMap(record.headers)) return undefined
    if (record.toolsets !== undefined && (!Array.isArray(record.toolsets) || record.toolsets.length > 32
      || !record.toolsets.every((t) => typeof t === 'string' && t.length <= 64))) return undefined
    if (record.waitBudgetSec !== undefined && (typeof record.waitBudgetSec !== 'number' || !Number.isFinite(record.waitBudgetSec) || record.waitBudgetSec <= 0 || record.waitBudgetSec > 300)) return undefined
    if (record.command !== undefined && !readBoundedTextField(record.command, 512)) return undefined
    if (record.args !== undefined && (!Array.isArray(record.args) || record.args.length > 64
      || !record.args.every((arg) => typeof arg === 'string' && arg.length <= 512))) return undefined
    if (record.cwd !== undefined && !readBoundedTextField(record.cwd, 512)) return undefined
    if (record.env !== undefined && !readStringMap(record.env)) return undefined
    if (record.unannotatedToolFallback !== undefined
      && record.unannotatedToolFallback !== 'require-approval'
      && record.unannotatedToolFallback !== 'deny') return undefined
    return {
      action: 'smoke-check',
      productSlug: record.productSlug,
      transport: record.transport,
      ...(typeof record.connectorId === 'string' ? { connectorId: record.connectorId } : {}),
      ...(record.tier !== undefined ? { tier: record.tier } : {}),
      ...(typeof record.url === 'string' ? { url: record.url } : {}),
      ...(record.headers !== undefined ? { headers: record.headers as Record<string, string> } : {}),
      ...(record.toolsets !== undefined ? { toolsets: record.toolsets as string[] } : {}),
      ...(record.waitBudgetSec !== undefined ? { waitBudgetSec: record.waitBudgetSec } : {}),
      ...(typeof record.command === 'string' ? { command: record.command } : {}),
      ...(record.args !== undefined ? { args: record.args as string[] } : {}),
      ...(typeof record.cwd === 'string' ? { cwd: record.cwd } : {}),
      ...(record.env !== undefined ? { env: record.env as Record<string, string> } : {}),
      ...(record.unannotatedToolFallback !== undefined ? { unannotatedToolFallback: record.unannotatedToolFallback } : {}),
    }
  }
  if (record.action === 'oauth-start' || record.action === 'oauth-refresh') {
    const keys = Object.keys(record)
    const allowed = record.action === 'oauth-start'
      ? ['action', 'serverName', 'url', 'clientId', 'scope']
      : ['action', 'serverName', 'url', 'clientId']
    if (!keys.every((key) => allowed.includes(key))) return undefined
    if (typeof record.serverName !== 'string' || !readBoundedTextField(record.serverName, 64)) return undefined
    if (typeof record.url !== 'string' || !readBoundedTextField(record.url, 512)) return undefined
    if (record.clientId !== undefined && !readBoundedTextField(record.clientId, 256)) return undefined
    if (record.action === 'oauth-start' && record.scope !== undefined && !readBoundedTextField(record.scope, 512)) return undefined
    const clientId = typeof record.clientId === 'string' ? record.clientId : undefined
    const scope = typeof record.scope === 'string' ? record.scope : undefined
    if (record.action === 'oauth-start') {
      return {
        action: 'oauth-start',
        serverName: record.serverName,
        url: record.url,
        ...(clientId === undefined ? {} : { clientId }),
        ...(scope === undefined ? {} : { scope }),
      }
    }
    return {
      action: 'oauth-refresh',
      serverName: record.serverName,
      url: record.url,
      ...(clientId === undefined ? {} : { clientId }),
    }
  }
  if (record.action !== 'save' && record.action !== 'probe') return undefined
  const baseAllowed = [
    'action', 'serverName', 'transport', 'command', 'args', 'env', 'cwd',
    'url', 'headers', 'displayName', 'additionalWritableRoots', 'credentialWrites',
  ]
  const allowed = record.action === 'save'
    ? [...baseAllowed, 'allowFeedbackWithReadonly', 'autoCreateKnowledgeBase', 'connectorType', 'accountId', 'systemCategory', 'permissionTier', 'logtoPassthrough']
    : baseAllowed
  const keys = Object.keys(record)
  if (!keys.every((key) => allowed.includes(key))) return undefined
  if (!readBoundedTextField(record.serverName, 64)) return undefined
  if (record.transport !== 'stdio' && record.transport !== 'streamable-http') return undefined
  if (record.command !== undefined && !readBoundedTextField(record.command, 512)) return undefined
  if (record.cwd !== undefined && (typeof record.cwd !== 'string' || record.cwd.length > 512 || record.cwd.includes(String.fromCharCode(0)))) return undefined
  if (record.url !== undefined && !readBoundedTextField(record.url, 512)) return undefined
  if (record.args !== undefined
    && (!Array.isArray(record.args) || record.args.length > 64
      || !record.args.every((arg) => typeof arg === 'string' && arg.length <= 512))) return undefined
  if (record.env !== undefined && !readStringMap(record.env)) return undefined
  if (record.headers !== undefined && !readStringMap(record.headers)) return undefined
  if (record.displayName !== undefined && !readBoundedTextField(record.displayName, 64)) return undefined
  if (record.additionalWritableRoots !== undefined
    && (!Array.isArray(record.additionalWritableRoots) || record.additionalWritableRoots.length > 4
      || !record.additionalWritableRoots.every((root) => typeof root === 'string' && root.length <= 512 && !root.includes(String.fromCharCode(0))))) return undefined
  if (record.credentialWrites !== undefined) {
    if (!readStringMap(record.credentialWrites)) return undefined
    const entries = Object.entries(record.credentialWrites)
    if (entries.length > 16 || entries.some(([k]) => !/^MCP_[A-Z0-9_]{2,60}$/u.test(k))) return undefined
  }
  if (record.connectorType !== undefined && !readBoundedTextField(record.connectorType, 32)) return undefined
  if (record.accountId !== undefined && !readBoundedTextField(record.accountId, 64)) return undefined
  if (record.systemCategory !== undefined
    && record.systemCategory !== 'ecommerce' && record.systemCategory !== 'ads_marketing'
    && record.systemCategory !== 'data_search' && record.systemCategory !== 'social_im'
    && record.systemCategory !== 'docs_collab' && record.systemCategory !== 'erp_logistics') return undefined
  if (record.permissionTier !== undefined && record.permissionTier !== 'read_only' && record.permissionTier !== 'draft_write') return undefined
  if (record.logtoPassthrough !== undefined) {
    if (record.action !== 'save') return undefined
    const raw = record.logtoPassthrough
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
    const lp = raw as Record<string, unknown>
    if (!Object.keys(lp).every((key) => ['scopes', 'organizationId', 'subject'].includes(key))) return undefined
    if (!Array.isArray(lp.scopes) || lp.scopes.length === 0 || lp.scopes.length > 32
      || !lp.scopes.every((scope) => typeof scope === 'string' && scope.length <= 128 && /^[A-Za-z0-9][A-Za-z0-9:._/-]*$/u.test(scope))) return undefined
    if (lp.organizationId !== undefined && !readBoundedTextField(lp.organizationId, 128)) return undefined
    if (lp.subject !== undefined && !readBoundedTextField(lp.subject, 128)) return undefined
  }
  const out: Record<string, unknown> = {
    action: record.action,
    serverName: record.serverName,
    transport: record.transport,
  }
  for (const key of ['command', 'args', 'env', 'cwd', 'url', 'headers', 'displayName', 'additionalWritableRoots', 'credentialWrites'] as const) {
    if (record[key] !== undefined) out[key] = record[key]
  }
  if (record.action === 'save') {
    if (record.allowFeedbackWithReadonly !== undefined && typeof record.allowFeedbackWithReadonly !== 'boolean') return undefined
    if (record.allowFeedbackWithReadonly !== undefined) out.allowFeedbackWithReadonly = record.allowFeedbackWithReadonly
    if (record.connectorType !== undefined) out.connectorType = record.connectorType
    if (record.accountId !== undefined) out.accountId = record.accountId
    if (record.systemCategory !== undefined) out.systemCategory = record.systemCategory
    if (record.permissionTier !== undefined) out.permissionTier = record.permissionTier
    if (record.logtoPassthrough !== undefined) out.logtoPassthrough = record.logtoPassthrough
    if (record.autoCreateKnowledgeBase !== undefined) {
      const autoKb = parseMcpAutoCreateKb(record.autoCreateKnowledgeBase)
      if (autoKb === undefined) return undefined
      out.autoCreateKnowledgeBase = autoKb
    }
  }
  return out as McpRouteWriteRequest
}

/** T17 (ADR-0486): the closed `/.sage/extensions/install` write grammar — exact key set,
 *  bounded text fields; the install store re-judges name/spec/mountId semantics. */
function parsePluginInstallRequest(body: string): PluginInstallRouteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length < 3 || keys.length > 4
    || !keys.every((key) => ['name', 'spec', 'mountId', 'peerRange'].includes(key))) return undefined
  if (!readBoundedTextField(record.name, 256)) return undefined
  if (!readBoundedTextField(record.spec, 512)) return undefined
  if (!readBoundedTextField(record.mountId, 128)) return undefined
  if (record.peerRange !== undefined && record.peerRange !== null
    && !readBoundedTextField(record.peerRange, 256)) return undefined
  return {
    name: record.name,
    spec: record.spec,
    mountId: record.mountId,
    ...(record.peerRange === undefined ? {} : { peerRange: record.peerRange as string | null }),
  }
}

/** R14: at most this many grant scopes ride one answer. Beyond it the whole list is dropped —
 *  a truncated grant set would silently award less than the user saw. */
const MAX_APPROVAL_GRANT_SCOPES = 16
const CANONICAL_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u
const GRANT_TOOL_CLASSES = new Set(['readonly', 'feedback', 'write', 'all'])

/** R14 / MKB-07: one grant scope. The key set is exact — all four members, plus optional `toolClass`
 *  only when `scope === "connector"`, and `expiresAt` explicitly null or a canonical ISO instant. */
function parseApprovalGrantScope(value: unknown): ApprovalGrantScope | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length < 4 || keys.length > 5
    || !keys.every((key) => ['scope', 'ref', 'allowedOnce', 'expiresAt', 'toolClass'].includes(key))) return undefined
  if (record.scope !== 'matter' && record.scope !== 'workspace' && record.scope !== 'file' && record.scope !== 'connector') return undefined
  if (typeof record.ref !== 'string' || record.ref.trim() === '' || record.ref.length > 512) return undefined
  if (typeof record.allowedOnce !== 'boolean') return undefined
  const expiresAt = record.expiresAt
  if (expiresAt !== null && (typeof expiresAt !== 'string' || !CANONICAL_ISO.test(expiresAt))) return undefined
  const hasToolClass = keys.includes('toolClass')
  if (hasToolClass) {
    if (record.scope !== 'connector') return undefined
    if (typeof record.toolClass !== 'string' || !GRANT_TOOL_CLASSES.has(record.toolClass)) return undefined
  }
  return {
    scope: record.scope,
    ref: record.ref,
    allowedOnce: record.allowedOnce,
    expiresAt,
    ...(hasToolClass ? { toolClass: record.toolClass as NonNullable<ApprovalGrantScope['toolClass']> } : {}),
  }
}

/** R14: the grant list is all-or-nothing. One bad entry, an over-limit list or a non-array value
 *  drops the WHOLE list; the answer itself still travels, carrying no grants at all. */
export function parseApprovalGrantScopes(value: unknown): readonly ApprovalGrantScope[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_APPROVAL_GRANT_SCOPES) return undefined
  const scopes: ApprovalGrantScope[] = []
  for (const entry of value) {
    const scope = parseApprovalGrantScope(entry)
    if (scope === undefined) return undefined
    scopes.push(scope)
  }
  return scopes
}

/** `{matterRef, requestId, outcome, grantScopes?, capabilityLease?}` — exactly the declared
 *  members; the decision is one of the two user words (041). R14 adds the optional grant list
 *  and W3 the optional 30m capability-lease request. */
export function parseApprovalAnswerRequest(body: string): ApprovalAnswerRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length < 3 || keys.length > 5 || !keys.every((key) => ['matterRef', 'requestId', 'outcome', 'grantScopes', 'capabilityLease'].includes(key))) return undefined
  if (typeof record.matterRef !== 'string' || record.matterRef.trim() === '' || record.matterRef.length > 256) return undefined
  if (typeof record.requestId !== 'string' || record.requestId.trim() === '' || record.requestId.length > 128) return undefined
  if (record.outcome !== 'allowed-once' && record.outcome !== 'rejected') return undefined
  if (record.capabilityLease !== undefined && typeof record.capabilityLease !== 'boolean') return undefined
  const grantScopes = record.grantScopes === undefined ? undefined : parseApprovalGrantScopes(record.grantScopes)
  return {
    matterRef: record.matterRef,
    requestId: record.requestId,
    outcome: record.outcome,
    ...(grantScopes === undefined ? {} : { grantScopes }),
    ...(record.capabilityLease === true ? { capabilityLease: true } : {}),
  }
}

/** `{matterRef, requestId}` — exactly the declared members (041). */
function parseApprovalWithdrawRequest(body: string): { readonly matterRef: string, readonly requestId: string } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 2 || !keys.every((key) => ['matterRef', 'requestId'].includes(key))) return undefined
  if (typeof record.matterRef !== 'string' || record.matterRef.trim() === '' || record.matterRef.length > 256) return undefined
  if (typeof record.requestId !== 'string' || record.requestId.trim() === '' || record.requestId.length > 128) return undefined
  return { matterRef: record.matterRef, requestId: record.requestId }
}

/** `{matterRef, grantId}` — exactly the declared members (B03). */
function parseApprovalGrantRevokeRequest(body: string): { readonly matterRef: string, readonly grantId: string } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 2 || !keys.every((key) => ['matterRef', 'grantId'].includes(key))) return undefined
  if (typeof record.matterRef !== 'string' || record.matterRef.trim() === '' || record.matterRef.length > 256) return undefined
  if (typeof record.grantId !== 'string' || record.grantId.trim() === '' || record.grantId.length > 128) return undefined
  return { matterRef: record.matterRef, grantId: record.grantId }
}

/** `{active}` — exactly the one declared member; the path IS the operation (039). */
function parseSessionPlanModeRequest(body: string): { readonly active: boolean } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 1 || keys[0] !== 'active') return undefined
  if (typeof record.active !== 'boolean') return undefined
  return { active: record.active }
}

/** `{matterRef, requestId, answers}` — exactly the declared members; each answer's shape is
 *  checked against the card at the store, so only the carrier is validated here (034). */
function parseClarificationAnswerRequest(body: string): { readonly matterRef: string, readonly requestId: string, readonly answers: readonly unknown[] } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 3 || !keys.every((key) => ['matterRef', 'requestId', 'answers'].includes(key))) return undefined
  if (typeof record.matterRef !== 'string' || record.matterRef.trim() === '' || record.matterRef.length > 256) return undefined
  if (typeof record.requestId !== 'string' || record.requestId.trim() === '' || record.requestId.length > 128) return undefined
  if (!Array.isArray(record.answers) || record.answers.length < 1 || record.answers.length > 8) return undefined
  // Each entry must be a plain object with at least the two declared keys; the option labels and
  // coverage are semantic and live with the card (the store and the relay both re-check).
  for (const entry of record.answers) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return undefined
    const answer = entry as Record<string, unknown>
    const answerKeys = Object.keys(answer)
    if (answerKeys.length < 2 || answerKeys.length > 3 || !answerKeys.every((key) => ['questionId', 'selected', 'custom'].includes(key))) return undefined
    if (typeof answer.questionId !== 'string' || answer.questionId.trim() === '' || answer.questionId.length > 128) return undefined
    if (!Array.isArray(answer.selected) || answer.selected.length > 16) return undefined
    if (answer.selected.some((label) => typeof label !== 'string' || label.length > 512)) return undefined
    if (answer.custom !== undefined && (typeof answer.custom !== 'string' || answer.custom.length > 4096)) return undefined
  }
  return { matterRef: record.matterRef, requestId: record.requestId, answers: record.answers }
}

/** `{matterRef, workspaceRoot, text[, mode, agentPreset, knowledgeSelection, clientRequestId, idempotencyKey, excludeMemoryForTurn]}` */
function parseSessionSendRequest(
  body: string,
  headerClientRequestId?: string | null,
): {
  readonly matterRef: string
  readonly workspaceRoot: string
  readonly text: string
  readonly mode?: 'queue' | 'steer'
  readonly agentPreset?: string
  readonly knowledgeSelection?: import('../domain/evo-contracts.js').KnowledgeSelectionIntent
  readonly clientRequestId?: string
  readonly excludeMemoryForTurn?: boolean
} | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const allowed = [
    'matterRef',
    'workspaceRoot',
    'text',
    'mode',
    'agentPreset',
    'knowledgeSelection',
    'clientRequestId',
    'idempotencyKey',
    'excludeMemoryForTurn',
  ]
  if (keys.length < 3 || keys.length > allowed.length || !keys.every((key) => allowed.includes(key))) return undefined
  if (typeof record.matterRef !== 'string' || record.matterRef === '' || record.matterRef.length > 256) return undefined
  if (typeof record.workspaceRoot !== 'string' || record.workspaceRoot === '' || record.workspaceRoot.length > 4096) return undefined
  if (typeof record.text !== 'string' || record.text.trim() === '' || record.text.length > MAX_SAGE_SESSION_TEXT_CHARS) return undefined
  if (record.mode !== undefined && record.mode !== 'queue' && record.mode !== 'steer') return undefined
  if (record.agentPreset !== undefined && (typeof record.agentPreset !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/u.test(record.agentPreset))) return undefined
  if (record.excludeMemoryForTurn !== undefined && typeof record.excludeMemoryForTurn !== 'boolean') return undefined
  const normalizedId = normalizeSessionClientRequestId({
    headerValue: headerClientRequestId,
    bodyClientRequestId: record.clientRequestId,
    bodyIdempotencyKey: record.idempotencyKey,
  })
  if (!normalizedId.ok) return undefined
  const knowledgeSelection = record.knowledgeSelection === undefined
    ? undefined
    : parseKnowledgeSelectionIntent(record.knowledgeSelection)
  if (record.knowledgeSelection !== undefined && knowledgeSelection === null) return undefined
  return {
    matterRef: record.matterRef,
    workspaceRoot: record.workspaceRoot,
    text: record.text,
    ...(record.mode === undefined ? {} : { mode: record.mode }),
    ...(record.agentPreset === undefined ? {} : { agentPreset: record.agentPreset }),
    ...(knowledgeSelection === undefined || knowledgeSelection === null ? {} : { knowledgeSelection }),
    ...(normalizedId.clientRequestId === undefined ? {} : { clientRequestId: normalizedId.clientRequestId }),
    ...(record.excludeMemoryForTurn === undefined ? {} : { excludeMemoryForTurn: record.excludeMemoryForTurn }),
  }
}

/** Ticket 024: four named side-chat actions; each names exactly what it needs. */
function parseSideChatRequest(body: string):
  | { readonly action: 'create', readonly matterRef: string }
  | { readonly action: 'send' | 'read' | 'return', readonly sideChatId: string, readonly text: string }
  | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const bounded = (candidate: unknown, maxLength: number): candidate is string =>
    typeof candidate === 'string' && candidate !== '' && candidate.length <= maxLength
  if (record.action === 'create') {
    const keys = Object.keys(record)
    if (keys.length !== 2 || !bounded(record.matterRef, 256)) return undefined
    return { action: 'create', matterRef: record.matterRef }
  }
  if (record.action === 'send' || record.action === 'return') {
    const keys = Object.keys(record)
    if (keys.length !== 3 || !bounded(record.sideChatId, 256) || !bounded(record.text, MAX_SAGE_SESSION_TEXT_CHARS)) return undefined
    return { action: record.action, sideChatId: record.sideChatId, text: record.text }
  }
  if (record.action === 'read') {
    const keys = Object.keys(record)
    if (keys.length !== 2 || !bounded(record.sideChatId, 256)) return undefined
    return { action: 'read', sideChatId: record.sideChatId, text: '' }
  }
  return undefined
}

/** Ticket 021: one bounded query string — the base's own limits apply again at the bridge. */
function parseSearchRequest(body: string): { readonly query: string } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 1 || keys[0] !== 'query') return undefined
  if (typeof record.query !== 'string') return undefined
  const query = record.query.trim()
  if (query === '' || query.length > 500 || query.includes('\u0000')) return undefined
  return { query }
}

/** Ticket 015: observe names the matter context; open names the card; close/retry take `{}`. */
function parseArtifactRequest(body: string, pathname: string): Record<string, unknown> | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedRef = (candidate: unknown, maxLength: number): candidate is string =>
    typeof candidate === 'string' && candidate !== '' && candidate.length <= maxLength
  if (pathname === SAGE_ARTIFACTS_CLOSE_PATH || pathname === SAGE_ARTIFACTS_RETRY_PATH) {
    return keys.length === 0 ? {} : undefined
  }
  if (pathname === SAGE_ARTIFACTS_FULLSCREEN_PATH) {
    if (keys.length !== 1 || keys[0] !== 'on' || typeof record.on !== 'boolean') return undefined
    return { on: record.on }
  }
  if (pathname === SAGE_ARTIFACTS_WINDOW_PATH) {
    if (keys.length !== 1 || keys[0] !== 'action') return undefined
    if (record.action !== 'open' && record.action !== 'close') return undefined
    return { action: record.action }
  }
  if (pathname === SAGE_ARTIFACTS_OPEN_PATH) {
    if (keys.length !== 1 || keys[0] !== 'artifactId' || !boundedRef(record.artifactId, 256)) return undefined
    return { artifactId: record.artifactId }
  }
  if (keys.length !== 2 || !keys.every((key) => ['matterRef', 'workspaceRoot'].includes(key))) return undefined
  if (!boundedRef(record.matterRef, 256) || !boundedRef(record.workspaceRoot, 4096)) return undefined
  return { matterRef: record.matterRef, workspaceRoot: record.workspaceRoot }
}

function parseCompanionBounds(value: unknown): CompanionBrowserBounds | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (Object.keys(record).sort().join() !== 'height,width,x,y') return undefined
  const { x, y, width, height } = record
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > 16_384) return undefined
  if (typeof y !== 'number' || !Number.isFinite(y) || y < 0 || y > 16_384) return undefined
  if (typeof width !== 'number' || !Number.isFinite(width) || width < 0 || width > 16_384) return undefined
  if (typeof height !== 'number' || !Number.isFinite(height) || height < 0 || height > 16_384) return undefined
  return { x, y, width, height }
}

/** Ticket 033: `{url}` — exact member; plus BC-11 companion WebContentsView actions. */
function parseExternalLinkRequest(body: string): ExternalLinkRouteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (record.action === 'companion-navigate') {
    if (!keys.every((key) => ['action', 'url', 'bounds'].includes(key))) return undefined
    if (typeof record.url !== 'string' || record.url === '' || record.url.length > 2048) return undefined
    if (record.bounds !== undefined) {
      const bounds = parseCompanionBounds(record.bounds)
      if (bounds === undefined) return undefined
      return { action: 'companion-navigate', url: record.url, bounds }
    }
    return { action: 'companion-navigate', url: record.url }
  }
  if (record.action === 'companion-bounds') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'bounds'].includes(key))) return undefined
    const bounds = parseCompanionBounds(record.bounds)
    return bounds === undefined ? undefined : { action: 'companion-bounds', bounds }
  }
  if (record.action === 'companion-extract' || record.action === 'companion-capture' || record.action === 'companion-close') {
    return keys.length === 1 ? { action: record.action } : undefined
  }
  if (keys.length === 1 && keys[0] === 'updater' && record.updater !== null && typeof record.updater === 'object' && !Array.isArray(record.updater)) {
    const u = record.updater as Record<string, unknown>
    const uKeys = Object.keys(u)
    if (uKeys.length === 1 && (u.action === 'status' || u.action === 'check' || u.action === 'install')) {
      return { updater: { action: u.action } }
    }
    return undefined
  }
  if (keys.length !== 1 || keys[0] !== 'url') return undefined
  if (typeof record.url !== 'string' || record.url === '' || record.url.length > 2048) return undefined
  return { url: record.url }
}

/** Ticket 014: pick takes `{}`; upload names the item and the matter context; cancel names the item. */
function parseAttachmentRequest(body: string, pathname: string): Record<string, unknown> | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedRef = (candidate: unknown, maxLength: number): candidate is string =>
    typeof candidate === 'string' && candidate !== '' && candidate.length <= maxLength
  if (pathname === SAGE_ATTACHMENT_PICK_PATH) {
    if (keys.length !== 0) return undefined
    return {}
  }
  if (pathname === SAGE_ATTACHMENT_UPLOAD_PATH) {
    if (keys.length !== 3 || !keys.every((key) => ['itemId', 'matterRef', 'workspaceRoot'].includes(key))) return undefined
    if (!boundedRef(record.itemId, 256) || !boundedRef(record.matterRef, 256) || !boundedRef(record.workspaceRoot, 4096)) return undefined
    return { itemId: record.itemId, matterRef: record.matterRef, workspaceRoot: record.workspaceRoot }
  }
  if (keys.length !== 1 || keys[0] !== 'itemId' || !boundedRef(record.itemId, 256)) return undefined
  return { itemId: record.itemId }
}

/** Composer drop/paste adopt: `{action:'open'|'chunk'|'abort'}` — exactly the declared members.
 *  `data` is base64 of at most one 128 KiB chunk (~174 764 chars); the store re-checks the
 *  decoded size against the declared total, so a loose char bound here cannot smuggle bytes. */
function parseAttachmentAdoptRequest(body: string): AttachmentAdoptRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedRef = (candidate: unknown, maxLength: number): candidate is string =>
    typeof candidate === 'string' && candidate !== '' && candidate.length <= maxLength
  const exactKeys = (expected: readonly string[]): boolean =>
    keys.length === expected.length && keys.every((key) => expected.includes(key))
  if (record.action === 'open') {
    if (!exactKeys(['action', 'name', 'bytes'])) return undefined
    if (typeof record.name !== 'string' || record.name === '' || record.name.length > 255 || record.name.includes('\u0000')) return undefined
    if (typeof record.bytes !== 'number' || !Number.isSafeInteger(record.bytes) || record.bytes < 0 || record.bytes > 64 * 1024 * 1024) return undefined
    return { action: 'open', name: record.name, bytes: record.bytes }
  }
  if (record.action === 'chunk') {
    if (!exactKeys(['action', 'adoptId', 'seq', 'data', 'final'])) return undefined
    if (!boundedRef(record.adoptId, 256)) return undefined
    if (typeof record.seq !== 'number' || !Number.isSafeInteger(record.seq) || record.seq < 0) return undefined
    if (typeof record.data !== 'string' || record.data.length > 200_000) return undefined
    if (typeof record.final !== 'boolean') return undefined
    return { action: 'chunk', adoptId: record.adoptId, seq: record.seq, data: record.data, final: record.final }
  }
  if (record.action === 'abort') {
    if (!exactKeys(['action', 'adoptId']) || !boundedRef(record.adoptId, 256)) return undefined
    return { action: 'abort', adoptId: record.adoptId }
  }
  return undefined
}

/** `{action, matterRef}` or `{action, matterRef, workspaceRef}` — exactly the declared members. */
function parseMatterLinkRequest(body: string): { readonly action: 'link' | 'unlink' | 'set-default', readonly matterRef: string, readonly workspaceRef?: string } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (!['link', 'unlink', 'set-default'].includes(record.action as string)) return undefined
  if (typeof record.matterRef !== 'string' || record.matterRef === '' || record.matterRef.length > 256) return undefined
  const action = record.action as 'link' | 'unlink' | 'set-default'
  // `clear-default` is spelled as `set-default` without a workspace: one action, one meaning.
  const expectWorkspace = action !== 'set-default' || keys.includes('workspaceRef')
  if (keys.length !== (expectWorkspace ? 3 : 2)) return undefined
  if (!keys.every((key) => ['action', 'matterRef', 'workspaceRef'].includes(key))) return undefined
  if (!expectWorkspace) return { action, matterRef: record.matterRef }
  if (typeof record.workspaceRef !== 'string' || record.workspaceRef === '' || record.workspaceRef.length > 256) return undefined
  return { action, matterRef: record.matterRef, workspaceRef: record.workspaceRef }
}

function parseDraftRequest(body: string, pathname: string): unknown {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const boundedText = (candidate: unknown, max: number): candidate is string => typeof candidate === 'string' && candidate.length <= max
  if (pathname.endsWith('/create')) {
    // R7: an ordinary create is `{rawInput}`; a fork adds exactly `{sessionId, turn}`. The source
    // is part of the create itself, so forking needs no second route and no second store.
    const keys = Object.keys(record)
    if (!boundedText(record.rawInput, 16_384) || record.rawInput.trim() === '') return undefined
    if (keys.length === 1 && keys[0] === 'rawInput') return { rawInput: record.rawInput }
    if (keys.length === 2 && keys.includes('forkSource')) {
      const source = record.forkSource
      if (source === null || typeof source !== 'object' || Array.isArray(source)) return undefined
      const fork = source as Record<string, unknown>
      if (Object.keys(fork).length !== 2 || !Object.keys(fork).every((key) => ['sessionId', 'turn'].includes(key))) return undefined
      if (!boundedText(fork.sessionId, 256) || fork.sessionId.trim() === '') return undefined
      if (!Number.isSafeInteger(fork.turn) || (fork.turn as number) < 0) return undefined
      return { rawInput: record.rawInput, forkSource: { sessionId: fork.sessionId, turn: fork.turn as number } }
    }
    return undefined
  }
  if (pathname.endsWith('/convert')) {
    // Ticket 025: the convert carries the one-time credential of the prepared card; the body is
    // still exact — `{draftId}` or `{draftId, confirmationId}`, nothing else.
    const keys = Object.keys(record)
    if (!isDeviceDraftId(record.draftId)) return undefined
    if (keys.length === 1) return { draftId: record.draftId }
    if (keys.length === 2 && keys.includes('confirmationId')
      && typeof record.confirmationId === 'string' && record.confirmationId !== '' && record.confirmationId.length <= 256) {
      return { draftId: record.draftId, confirmationId: record.confirmationId }
    }
    return undefined
  }
  if (pathname.endsWith('/reconcile') || pathname.endsWith('/cancel') || pathname.endsWith('/prepare-confirm') || pathname.endsWith('/kickoff-plan')) {
    if (Object.keys(record).length !== 1 || !isDeviceDraftId(record.draftId)) return undefined
    return { draftId: record.draftId }
  }
  // update: {draftId, fields?, clarification?, selectedEntryIds?} — every member strictly typed.
  const keys = Object.keys(record)
  if (keys.length < 2 || keys.length > 4 || !isDeviceDraftId(record.draftId)) return undefined
  if (!keys.every((key) => ['draftId', 'fields', 'clarification', 'selectedEntryIds'].includes(key))) return undefined
  if (record.fields !== undefined) {
    if (record.fields === null || typeof record.fields !== 'object' || Array.isArray(record.fields)) return undefined
    const fields = record.fields as Record<string, unknown>
    const allowed = ['goal', 'deliverable', 'responsibility']
    if (Object.keys(fields).length === 0 || !Object.keys(fields).every((key) => allowed.includes(key))) return undefined
    if (!Object.values(fields).every((entry) => boundedText(entry, 4_096))) return undefined
  }
  if (record.clarification !== undefined && !boundedText(record.clarification, 16_384)) return undefined
  if (record.selectedEntryIds !== undefined) {
    if (!Array.isArray(record.selectedEntryIds) || record.selectedEntryIds.length > 128) return undefined
    if (!record.selectedEntryIds.every((entry) => typeof entry === 'string' && entry !== '' && entry.length <= 256)) return undefined
  }
  return {
    draftId: record.draftId,
    ...(record.fields === undefined ? {} : { fields: record.fields }),
    ...(record.clarification === undefined ? {} : { clarification: record.clarification }),
    ...(record.selectedEntryIds === undefined ? {} : { selectedEntryIds: record.selectedEntryIds }),
  }
}

/** `{ workspaceRoot, path, includeDirectories? }` for candidates, `{ workspaceRoot, path }` for reference, `{ referenceId }` for use. */
function parseFileRequest(body: string, use: boolean, allowIncludeDirs: boolean = false): { readonly workspaceRoot: string, readonly path: string, readonly includeDirectories?: boolean } | { readonly referenceId: string, readonly offset?: number, readonly limit?: number } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const bounded = (candidate: unknown, max: number): candidate is string => typeof candidate === 'string' && candidate !== '' && candidate.length <= max
  if (use) {
    const keys = Object.keys(record)
    if (!keys.every((key) => ['referenceId', 'offset', 'limit'].includes(key))) return undefined
    if (!bounded(record.referenceId, 256)) return undefined
    if (record.offset !== undefined && (!Number.isSafeInteger(record.offset) || (record.offset as number) < 1 || (record.offset as number) > 1_000_000)) return undefined
    if (record.limit !== undefined && (!Number.isSafeInteger(record.limit) || (record.limit as number) < 1 || (record.limit as number) > 400)) return undefined
    return {
      referenceId: record.referenceId,
      ...(record.offset === undefined ? {} : { offset: record.offset as number }),
      ...(record.limit === undefined ? {} : { limit: record.limit as number }),
    }
  }
  const keys = Object.keys(record)
  if (!keys.includes('workspaceRoot') || !keys.includes('path')) return undefined
  if (!keys.every((key) => key === 'workspaceRoot' || key === 'path' || (allowIncludeDirs && key === 'includeDirectories'))) return undefined
  // `path` may be '' — the workspace root itself is a valid listing target.
  if (!bounded(record.workspaceRoot, 4096) || typeof record.path !== 'string' || record.path.length > 4096) return undefined
  if (record.includeDirectories !== undefined && typeof record.includeDirectories !== 'boolean') return undefined
  return {
    workspaceRoot: record.workspaceRoot,
    path: record.path,
    ...(allowIncludeDirs && record.includeDirectories === true ? { includeDirectories: true } : {}),
  }
}

/** Read one mutation request exactly: known kind, exact members, bounded literals — nothing else. */
function parseWorkspaceMutation(body: string): WorkspaceMutationRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const isRef = (candidate: unknown): candidate is string => typeof candidate === 'string' && candidate !== '' && candidate.length <= 256
  if (record.kind === 'delete') {
    if (Object.keys(record).length !== 2 || !isRef(record.workspaceId)) return undefined
    return { kind: 'delete', workspaceId: record.workspaceId }
  }
  if (record.kind === 'rename') {
    if (Object.keys(record).length !== 3 || !isRef(record.workspaceId)) return undefined
    if (typeof record.title !== 'string' || record.title.trim() === '' || record.title !== record.title.trim() || record.title.length > 200) return undefined
    return { kind: 'rename', workspaceId: record.workspaceId, title: record.title }
  }
  if (record.kind === 'reorder') {
    if (Object.keys(record).length !== 3 || !isRef(record.workspaceId)) return undefined
    if (record.beforeWorkspaceId !== null && !isRef(record.beforeWorkspaceId)) return undefined
    if (record.beforeWorkspaceId === record.workspaceId) return undefined
    return { kind: 'reorder', workspaceId: record.workspaceId, beforeWorkspaceId: record.beforeWorkspaceId }
  }
  if (record.kind === 'meta') {
    if (Object.keys(record).length !== 3 || !isRef(record.workspaceId)) return undefined
    const meta = record.meta
    if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) return undefined
    const fields = meta as Record<string, unknown>
    const keys = Object.keys(fields)
    // A meta request that names nothing would be a save of no fact. The title is not a member:
    // it rides the rename command, which owns it.
    if (keys.length === 0) return undefined
    for (const key of keys) {
      if (key !== 'icon' && key !== 'color' && key !== 'description') return undefined
    }
    for (const key of ['icon', 'color'] as const) {
      const value = fields[key]
      if (value === undefined) continue
      if (typeof value !== 'string' || value.trim() === '' || value !== value.trim() || value.length > 40) return undefined
    }
    if (fields.description !== undefined) {
      if (typeof fields.description !== 'string' || fields.description !== fields.description.trim() || fields.description.length > 500) return undefined
    }
    return { kind: 'meta', workspaceId: record.workspaceId, meta: fields as WorkspaceMeta }
  }
  return undefined
}

async function readActionBodyWithinLimit(request: Request, maxBytes: number = MAX_SAGE_ACTION_BYTES): Promise<string | undefined> {
  if (request.body === null) return ''
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      bytes += next.value.byteLength
      if (bytes > maxBytes) return undefined
      chunks.push(next.value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), bytes).toString('utf8')
}

/** WT-02D.2A: the transport retry probe or a full exact-shape business intent (0.2 parser).
 *  Ticket 025 adds the confirmed form: `{intent, confirmationId}` — the one-time credential
 *  travels beside the intent, never inside it (the intent's own shape stays exact). */
function parseIntent(body: string): { readonly intent: SageDispatchIntent, readonly confirmationId?: string } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (Object.keys(record).length === 1 && record.type === 'retry') return { intent: { type: 'retry' } }
  if (Object.keys(record).length === 2 && 'intent' in record && 'confirmationId' in record) {
    const intent = parseSageActionIntentV2(record.intent)
    if (intent === undefined) return undefined
    if (typeof record.confirmationId !== 'string' || record.confirmationId === '' || record.confirmationId.length > 256) return undefined
    return { intent, confirmationId: record.confirmationId }
  }
  const bare = parseSageActionIntentV2(value)
  return bare === undefined ? undefined : { intent: bare }
}

/** Ticket 027: exact bodies per edit-draft verb — ids bounded, the proposal's own length capped;
 *  `proposedText` may be empty (removing everything is an edit), nothing else is admitted. */
function parseEditDraftRequest(body: string, pathname: string): unknown {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedRef = (candidate: unknown): candidate is string => typeof candidate === 'string' && candidate !== '' && candidate.length <= 256
  if (pathname.endsWith('/create')) {
    if (keys.length !== 1 || !boundedRef(record.referenceId)) return undefined
    return { referenceId: record.referenceId }
  }
  if (pathname.endsWith('/update')) {
    if (keys.length !== 2 || !keys.every((key) => ['draftId', 'proposedText'].includes(key))) return undefined
    if (!boundedRef(record.draftId)) return undefined
    if (typeof record.proposedText !== 'string' || record.proposedText.length > 65_536) return undefined
    return { draftId: record.draftId, proposedText: record.proposedText }
  }
  if (pathname.endsWith('/writeback')) {
    if (typeof record.draftId !== 'string' || record.draftId === '' || record.draftId.length > 256) return undefined
    if (keys.length === 1) return { draftId: record.draftId }
    if (keys.length === 2 && keys.includes('action') && record.action === 'undo') {
      return { draftId: record.draftId, action: 'undo' }
    }
    if (keys.length === 2 && keys.includes('confirmationId')
      && typeof record.confirmationId === 'string' && record.confirmationId !== '' && record.confirmationId.length <= 256) {
      return { draftId: record.draftId, confirmationId: record.confirmationId }
    }
    return undefined
  }
  if (keys.length !== 1 || !boundedRef(record.draftId)) return undefined
  return { draftId: record.draftId }
}

/** Ticket 028: the matter-admin route — one path, named actions, exact members per action. */
function parseMatterAdminRequest(body: string):
  | { readonly action: 'archive', readonly matterRef: string, readonly ground: 'completed' | 'stopped' }
  | { readonly action: 'restore', readonly matterRef: string }
  | { readonly action: 'batch', readonly operation: 'archive' | 'restore' | 'pin' | 'unpin' | 'mark-read' | 'mark-unread', readonly targets: readonly string[], readonly ground?: 'completed' | 'stopped' }
  | { readonly action: 'rename', readonly matterRef: string, readonly title: string }
  | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedRef = (candidate: unknown): candidate is string => typeof candidate === 'string' && candidate !== '' && candidate.length <= 256
  const isGround = (candidate: unknown): candidate is 'completed' | 'stopped' => candidate === 'completed' || candidate === 'stopped'
  if (record.action === 'archive') {
    if (keys.length !== 3 || !keys.every((key) => ['action', 'matterRef', 'ground'].includes(key))) return undefined
    if (!boundedRef(record.matterRef) || !isGround(record.ground)) return undefined
    return { action: 'archive', matterRef: record.matterRef, ground: record.ground }
  }
  if (record.action === 'restore') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'matterRef'].includes(key))) return undefined
    if (!boundedRef(record.matterRef)) return undefined
    return { action: 'restore', matterRef: record.matterRef }
  }
  if (record.action === 'batch') {
    if (keys.length < 3 || keys.length > 4 || !keys.every((key) => ['action', 'operation', 'targets', 'ground'].includes(key))) return undefined
    const batchOperation = record.operation
    if (batchOperation !== 'archive' && batchOperation !== 'restore' && batchOperation !== 'pin' && batchOperation !== 'unpin' && batchOperation !== 'mark-read' && batchOperation !== 'mark-unread') return undefined
    if (!Array.isArray(record.targets) || record.targets.length === 0 || record.targets.length > 32) return undefined
    if (!record.targets.every((target) => boundedRef(target))) return undefined
    if (batchOperation === 'archive') {
      if (!isGround(record.ground)) return undefined
      return { action: 'batch', operation: 'archive', targets: record.targets as string[], ground: record.ground }
    }
    if (record.ground !== undefined) return undefined
    return { action: 'batch', operation: batchOperation, targets: record.targets as string[] }
  }
  if (record.action === 'rename') {
    if (keys.length !== 3 || !keys.every((key) => ['action', 'matterRef', 'title'].includes(key))) return undefined
    if (!boundedRef(record.matterRef)) return undefined
    if (typeof record.title !== 'string' || record.title.trim() === '' || record.title.length > 200) return undefined
    return { action: 'rename', matterRef: record.matterRef, title: record.title }
  }
  return undefined
}

/** T-W3-04 + TKT-F4-04: one bounded grammar for the isolated spreadsheet review and its
 *  UndoWritebackStack snapshot reads / byte-exact rollback. */
const EXCEL_REVIEW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const EXCEL_SNAPSHOT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$/u

function parseExcelDiffRequest(body: string): ExcelDiffLocalRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedText = (candidate: unknown, max: number): candidate is string =>
    typeof candidate === 'string' && candidate.trim() !== '' && candidate.length <= max
  if (record.action === 'open') {
    if (keys.length !== 3 || !keys.every((key) => ['action', 'matterRef', 'path'].includes(key))) return undefined
    if (!boundedText(record.matterRef, 256) || !boundedText(record.path, 512)) return undefined
    return { action: 'open', matterRef: record.matterRef, path: record.path }
  }
  if (record.action === 'open-artifact') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'artifactId'].includes(key))) return undefined
    if (!boundedText(record.artifactId, 256)) return undefined
    return { action: 'open-artifact', artifactId: record.artifactId }
  }
  if (record.action === 'discard') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'reviewId'].includes(key))) return undefined
    if (typeof record.reviewId !== 'string' || !EXCEL_REVIEW_ID.test(record.reviewId)) return undefined
    return { action: 'discard', reviewId: record.reviewId }
  }
  if (record.action === 'read') {
    if (record.mode === undefined) {
      if (keys.length !== 2 || !keys.every((key) => ['action', 'reviewId'].includes(key))) return undefined
      if (typeof record.reviewId !== 'string' || !EXCEL_REVIEW_ID.test(record.reviewId)) return undefined
      return { action: 'read', reviewId: record.reviewId }
    }
    if (record.mode === 'list-snapshots') {
      if (!keys.every((key) => ['action', 'mode', 'workspaceId', 'path', 'matterRef'].includes(key))) return undefined
      if (record.workspaceId !== undefined && !boundedText(record.workspaceId, 256)) return undefined
      if (record.path !== undefined && !boundedText(record.path, 512)) return undefined
      if (record.matterRef !== undefined && !boundedText(record.matterRef, 256)) return undefined
      return {
        action: 'read',
        mode: 'list-snapshots',
        ...(record.workspaceId === undefined ? {} : { workspaceId: record.workspaceId }),
        ...(record.path === undefined ? {} : { path: record.path }),
        ...(record.matterRef === undefined ? {} : { matterRef: record.matterRef }),
      }
    }
    if (record.mode === 'snapshot-diff') {
      if (!keys.every((key) => ['action', 'mode', 'snapshotId', 'workspaceId', 'matterRef'].includes(key))) return undefined
      if (typeof record.snapshotId !== 'string' || !EXCEL_SNAPSHOT_ID.test(record.snapshotId)) return undefined
      if (record.workspaceId !== undefined && !boundedText(record.workspaceId, 256)) return undefined
      if (record.matterRef !== undefined && !boundedText(record.matterRef, 256)) return undefined
      return {
        action: 'read',
        mode: 'snapshot-diff',
        snapshotId: record.snapshotId,
        ...(record.workspaceId === undefined ? {} : { workspaceId: record.workspaceId }),
        ...(record.matterRef === undefined ? {} : { matterRef: record.matterRef }),
      }
    }
    if (record.mode === 'preview-workbook') {
      if (!keys.every((key) => ['action', 'mode', 'workspaceId', 'path', 'matterRef'].includes(key))) return undefined
      if (!boundedText(record.path, 512)) return undefined
      if (record.workspaceId === undefined && record.matterRef === undefined) return undefined
      if (record.workspaceId !== undefined && !boundedText(record.workspaceId, 256)) return undefined
      if (record.matterRef !== undefined && !boundedText(record.matterRef, 256)) return undefined
      return {
        action: 'read',
        mode: 'preview-workbook',
        path: record.path,
        ...(record.workspaceId === undefined ? {} : { workspaceId: record.workspaceId }),
        ...(record.matterRef === undefined ? {} : { matterRef: record.matterRef }),
      }
    }
  }
  return undefined
}

function parseExcelDiffConfirmRequest(body: string): ExcelDiffConfirmRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedText = (candidate: unknown, max: number): candidate is string =>
    typeof candidate === 'string' && candidate.trim() !== '' && candidate.length <= max
  if (keys.length === 1 && keys[0] === 'reviewId') {
    if (typeof record.reviewId !== 'string' || !EXCEL_REVIEW_ID.test(record.reviewId)) return undefined
    return { reviewId: record.reviewId }
  }
  const hasRollbackId = record.rollbackSnapshotId !== undefined
  const hasRollbackAction = record.action === 'rollback'
  if (!hasRollbackId && !hasRollbackAction) return undefined
  const allowedKeys = hasRollbackId
    ? ['rollbackSnapshotId', 'forceOverwriteConflict', 'workspaceId', 'matterRef']
    : ['action', 'snapshotId', 'forceOverwriteConflict', 'workspaceId', 'matterRef']
  if (!keys.every((key) => allowedKeys.includes(key))) return undefined
  const rawSnapshotId = hasRollbackId ? record.rollbackSnapshotId : record.snapshotId
  if (typeof rawSnapshotId !== 'string' || !EXCEL_SNAPSHOT_ID.test(rawSnapshotId)) return undefined
  if (record.forceOverwriteConflict !== undefined && typeof record.forceOverwriteConflict !== 'boolean') return undefined
  if (record.workspaceId !== undefined && !boundedText(record.workspaceId, 256)) return undefined
  if (record.matterRef !== undefined && !boundedText(record.matterRef, 256)) return undefined
  return {
    action: 'rollback',
    snapshotId: rawSnapshotId,
    ...(record.forceOverwriteConflict === undefined ? {} : { forceOverwriteConflict: record.forceOverwriteConflict }),
    ...(record.workspaceId === undefined ? {} : { workspaceId: record.workspaceId }),
    ...(record.matterRef === undefined ? {} : { matterRef: record.matterRef }),
  }
}

/** Figma expert directory: one route per object, named actions, exact members per act. */
function parseExpertWriteRequest(body: string): ExpertWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedText = (candidate: unknown, max: number): candidate is string =>
    typeof candidate === 'string' && candidate.trim() !== '' && candidate.length <= max
  const boundedList = (candidate: unknown): candidate is string[] =>
    Array.isArray(candidate) && candidate.length <= 20
    && candidate.every((item) => typeof item === 'string' && item.trim() !== '' && item.length <= 60)
  const fieldKeys = ['action', 'expertId', 'name', 'role', 'duty', 'style', 'skills', 'tools', 'knowledge', 'group']
  if (!keys.every((key) => fieldKeys.includes(key))) return undefined
  const collectOptional = (): {
    readonly style?: string
    readonly skills?: readonly string[]
    readonly tools?: readonly string[]
    readonly knowledge?: string
    readonly group?: string | null
  } | undefined => {
    const out: {
      style?: string
      skills?: readonly string[]
      tools?: readonly string[]
      knowledge?: string
      group?: string | null
    } = {}
    if (record.style !== undefined) {
      if (typeof record.style !== 'string' || record.style.length > 2000) return undefined
      out.style = record.style
    }
    if (record.skills !== undefined) {
      if (!boundedList(record.skills)) return undefined
      out.skills = record.skills
    }
    if (record.tools !== undefined) {
      if (!boundedList(record.tools)) return undefined
      out.tools = record.tools
    }
    if (record.knowledge !== undefined) {
      if (typeof record.knowledge !== 'string' || record.knowledge.length > 2000) return undefined
      out.knowledge = record.knowledge
    }
    if (record.group !== undefined) {
      if (!(record.group === null || (typeof record.group === 'string' && record.group.length <= 60))) return undefined
      out.group = record.group
    }
    return out
  }
  if (record.action === 'create') {
    if (!boundedText(record.name, 60) || !boundedText(record.role, 120) || !boundedText(record.duty, 2000)) return undefined
    if (record.expertId !== undefined) return undefined
    const optional = collectOptional()
    if (optional === undefined) return undefined
    return { kind: 'expert-create', name: record.name, role: record.role, duty: record.duty, ...optional }
  }
  if (record.action === 'update') {
    if (typeof record.expertId !== 'string' || !/^USR-[A-Za-z0-9]{8}$/u.test(record.expertId)) return undefined
    const hasField = ['name', 'role', 'duty', 'style', 'skills', 'tools', 'knowledge', 'group'].some((key) => record[key] !== undefined)
    if (!hasField) return undefined
    if (record.name !== undefined && !boundedText(record.name, 60)) return undefined
    if (record.role !== undefined && !boundedText(record.role, 120)) return undefined
    if (record.duty !== undefined && !boundedText(record.duty, 2000)) return undefined
    const optional = collectOptional()
    if (optional === undefined) return undefined
    return {
      kind: 'expert-update',
      expertId: record.expertId,
      ...(record.name === undefined ? {} : { name: record.name as string }),
      ...(record.role === undefined ? {} : { role: record.role as string }),
      ...(record.duty === undefined ? {} : { duty: record.duty as string }),
      ...optional,
    }
  }
  if (record.action === 'remove') {
    if (keys.length !== 2 || typeof record.expertId !== 'string' || !/^USR-[A-Za-z0-9]{8}$/u.test(record.expertId)) return undefined
    return { kind: 'expert-remove', expertId: record.expertId }
  }
  return undefined
}

function parseTeamWriteRequest(body: string): TeamWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedRefs = (candidate: unknown): candidate is string[] =>
    Array.isArray(candidate) && candidate.length > 0 && candidate.length <= 64
    && candidate.every((ref) => typeof ref === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(ref))
  if (record.action === 'create') {
    if (keys.length !== 3 || !keys.every((key) => ['action', 'name', 'memberRefs'].includes(key))) return undefined
    if (typeof record.name !== 'string' || record.name.trim() === '' || record.name.length > 60) return undefined
    if (!boundedRefs(record.memberRefs)) return undefined
    return { kind: 'team-create', name: record.name, memberRefs: record.memberRefs }
  }
  if (record.action === 'update') {
    if (keys.length < 3 || keys.length > 4 || !keys.every((key) => ['action', 'teamId', 'name', 'memberRefs'].includes(key))) return undefined
    if (typeof record.teamId !== 'string' || !/^TEAM-[A-Za-z0-9]{8}$/u.test(record.teamId)) return undefined
    if (record.name === undefined && record.memberRefs === undefined) return undefined
    if (record.name !== undefined && (typeof record.name !== 'string' || record.name.trim() === '' || record.name.length > 60)) return undefined
    if (record.memberRefs !== undefined && !boundedRefs(record.memberRefs)) return undefined
    return {
      kind: 'team-update',
      teamId: record.teamId,
      ...(record.name === undefined ? {} : { name: record.name as string }),
      ...(record.memberRefs === undefined ? {} : { memberRefs: record.memberRefs as string[] }),
    }
  }
  if (record.action === 'remove') {
    if (keys.length !== 2 || typeof record.teamId !== 'string' || !/^TEAM-[A-Za-z0-9]{8}$/u.test(record.teamId)) return undefined
    return { kind: 'team-remove', teamId: record.teamId }
  }
  return undefined
}

/** Figma memory domain (S070): one route, four named acts — items and settings share the body
 *  but each act keeps its own exact member set, nothing else. */
function parseMemoryWriteRequest(body: string): MemoryWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedText = (candidate: unknown, max: number): candidate is string =>
    typeof candidate === 'string' && candidate.trim() !== '' && candidate.length <= max
  const isCategory = (candidate: unknown): candidate is 'about-me' | 'recent-projects' | 'lessons' =>
    candidate === 'about-me' || candidate === 'recent-projects' || candidate === 'lessons'
  const isMemoryId = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^MEM-[A-Za-z0-9]{8}$/u.test(candidate)
  const parseSource = (candidate: unknown): { kind: string; refId: string; label: string } | undefined | null => {
    if (candidate === undefined) return undefined
    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) return null
    const source = candidate as Record<string, unknown>
    const sourceKeys = Object.keys(source)
    if (!sourceKeys.every((key) => ['kind', 'refId', 'label'].includes(key))) return null
    if (typeof source.kind !== 'string' || source.kind.length > 40) return null
    if (typeof source.refId !== 'string' || source.refId.length > 120) return null
    if (typeof source.label !== 'string' || source.label.length > 120) return null
    return { kind: source.kind, refId: source.refId, label: source.label }
  }
  if (record.action === 'item-create') {
    if (!keys.every((key) => ['action', 'category', 'content', 'source'].includes(key))) return undefined
    if (!isCategory(record.category) || !boundedText(record.content, 500)) return undefined
    const source = parseSource(record.source)
    if (source === null) return undefined
    return { kind: 'item-create', category: record.category, content: record.content, ...(source === undefined ? {} : { source }) }
  }
  if (record.action === 'item-update') {
    if (!keys.every((key) => ['action', 'memoryId', 'category', 'content', 'source'].includes(key))) return undefined
    if (!isMemoryId(record.memoryId)) return undefined
    if (record.category === undefined && record.content === undefined && record.source === undefined) return undefined
    if (record.category !== undefined && !isCategory(record.category)) return undefined
    if (record.content !== undefined && !boundedText(record.content, 500)) return undefined
    const source = parseSource(record.source)
    if (source === null) return undefined
    return {
      kind: 'item-update',
      memoryId: record.memoryId,
      ...(record.category === undefined ? {} : { category: record.category }),
      ...(record.content === undefined ? {} : { content: record.content as string }),
      ...(source === undefined ? {} : { source }),
    }
  }
  if (record.action === 'item-remove') {
    if (keys.length !== 2 || !isMemoryId(record.memoryId)) return undefined
    return { kind: 'item-remove', memoryId: record.memoryId }
  }
  if (record.action === 'items-clear-all') {
    if (keys.length !== 1) return undefined
    return { kind: 'items-clear-all' }
  }
  if (record.action === 'proposal-create') {
    if (!keys.every((key) => ['action', 'clusterKey', 'content', 'sampleRefs'].includes(key))) return undefined
    if (!boundedText(record.clusterKey, 200) || !boundedText(record.content, 500)) return undefined
    const refs = record.sampleRefs
    if (!Array.isArray(refs) || refs.length > 5
      || !refs.every((ref) => typeof ref === 'string' && ref.length <= 120)) return undefined
    return { kind: 'proposal-create', clusterKey: record.clusterKey, content: record.content, sampleRefs: refs as string[] }
  }
  if (record.action === 'proposal-promote') {
    if (keys.length !== 3 || !keys.every((key) => ['action', 'proposalId', 'regressionEvidenceRef'].includes(key))) return undefined
    if (typeof record.proposalId !== 'string' || !/^PROP-[A-Za-z0-9]{8}$/u.test(record.proposalId)) return undefined
    if (typeof record.regressionEvidenceRef !== 'string' || !REGRESSION_EVIDENCE_REF.test(record.regressionEvidenceRef)) return undefined
    return { kind: 'proposal-promote', proposalId: record.proposalId, regressionEvidenceRef: record.regressionEvidenceRef }
  }
  if (record.action === 'proposal-discard') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'proposalId'].includes(key))) return undefined
    if (typeof record.proposalId !== 'string' || !/^PROP-[A-Za-z0-9]{8}$/u.test(record.proposalId)) return undefined
    return { kind: 'proposal-discard', proposalId: record.proposalId }
  }
  if (record.action === 'candidate-accept' || record.action === 'candidate-discard') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'candidateId'].includes(key))) return undefined
    if (typeof record.candidateId !== 'string' || !/^MCAND-[A-Za-z0-9]{8}$/u.test(record.candidateId)) return undefined
    return { kind: record.action, candidateId: record.candidateId }
  }
  if (record.action === 'settings-update') {
    if (!keys.every((key) => ['action', 'autoMemory', 'distillModel', 'recallEnabled', 'promptOnNewMemory'].includes(key))) return undefined
    if (keys.length < 2) return undefined
    if (record.autoMemory !== undefined && typeof record.autoMemory !== 'boolean') return undefined
    if (record.distillModel !== undefined && !boundedText(record.distillModel, 60)) return undefined
    if (record.recallEnabled !== undefined && typeof record.recallEnabled !== 'boolean') return undefined
    if (record.promptOnNewMemory !== undefined && typeof record.promptOnNewMemory !== 'boolean') return undefined
    return {
      kind: 'settings-update',
      ...(record.autoMemory === undefined ? {} : { autoMemory: record.autoMemory as boolean }),
      ...(record.distillModel === undefined ? {} : { distillModel: record.distillModel as string }),
      ...(record.recallEnabled === undefined ? {} : { recallEnabled: record.recallEnabled as boolean }),
      ...(record.promptOnNewMemory === undefined ? {} : { promptOnNewMemory: record.promptOnNewMemory as boolean }),
    }
  }
  return undefined
}

/** Figma workspace-rules domain (帧 17): one route, four named acts — each keeps its own
 *  exact member set, nothing else. The store stamps ids, timestamps and version numbers. */
function parseWorkspaceRuleWriteRequest(body: string): WorkspaceRuleWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedText = (candidate: unknown, max: number, allowEmpty = false): candidate is string =>
    typeof candidate === 'string' && candidate.length <= max && (allowEmpty || candidate.trim() !== '')
  const isRuleId = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^WR-[A-Za-z0-9]{8}$/u.test(candidate)
  const isWorkspaceRef = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u.test(candidate)
  if (record.action === 'rule-create') {
    if (!keys.every((key) => ['action', 'workspaceRef', 'title', 'body'].includes(key))) return undefined
    if (!isWorkspaceRef(record.workspaceRef) || !boundedText(record.title, 80) || !boundedText(record.body, 16_384, true)) return undefined
    return { kind: 'rule-create', workspaceRef: record.workspaceRef, title: record.title, body: record.body }
  }
  if (record.action === 'rule-update') {
    if (!keys.every((key) => ['action', 'ruleId', 'title', 'body'].includes(key))) return undefined
    if (!isRuleId(record.ruleId)) return undefined
    if (record.title === undefined && record.body === undefined) return undefined
    if (record.title !== undefined && !boundedText(record.title, 80)) return undefined
    if (record.body !== undefined && !boundedText(record.body, 16_384, true)) return undefined
    return {
      kind: 'rule-update',
      ruleId: record.ruleId,
      ...(record.title === undefined ? {} : { title: record.title as string }),
      ...(record.body === undefined ? {} : { body: record.body as string }),
    }
  }
  if (record.action === 'rule-remove') {
    if (keys.length !== 2 || !isRuleId(record.ruleId)) return undefined
    return { kind: 'rule-remove', ruleId: record.ruleId }
  }
  if (record.action === 'rule-rollback') {
    if (!keys.every((key) => ['action', 'ruleId', 'version'].includes(key))) return undefined
    if (!isRuleId(record.ruleId)) return undefined
    if (typeof record.version !== 'number' || !Number.isInteger(record.version) || record.version < 1 || record.version > 1_000_000) return undefined
    return { kind: 'rule-rollback', ruleId: record.ruleId, version: record.version }
  }
  return undefined
}

function parseStorefrontDraftRequest(body: string): StorefrontDraftRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const isRef = (candidate: unknown): candidate is string => typeof candidate === 'string' && candidate.trim() !== '' && candidate.length <= 128 && !candidate.includes('\0')
  if (record.action === 'preview') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'workspaceId'].includes(key))) return undefined
    if (!isRef(record.workspaceId)) return undefined
    return { action: 'preview', workspaceId: record.workspaceId.trim() }
  }
  if (record.action !== 'publish') return undefined
  const allowed = ['action', 'workspaceId', 'humanApproved', 'channel', 'gatewayUrl', 'shopDomain', 'targetThemeId', 'pageHandle', 'secretRef']
  if (!keys.every((key) => allowed.includes(key))) return undefined
  if (!isRef(record.workspaceId) || typeof record.humanApproved !== 'boolean') return undefined
  if (record.channel !== undefined && record.channel !== 'shopify-draft-theme' && record.channel !== 'static-preview-webhook') return undefined
  if (record.gatewayUrl !== undefined && (typeof record.gatewayUrl !== 'string' || record.gatewayUrl.length > 2048)) return undefined
  if (record.shopDomain !== undefined && (typeof record.shopDomain !== 'string' || record.shopDomain.length > 253)) return undefined
  if (record.targetThemeId !== undefined && ((typeof record.targetThemeId !== 'string' && typeof record.targetThemeId !== 'number') || String(record.targetThemeId).length > 64)) return undefined
  if (record.pageHandle !== undefined && (typeof record.pageHandle !== 'string' || record.pageHandle.length > 128)) return undefined
  if (record.secretRef !== undefined && (typeof record.secretRef !== 'string' || record.secretRef.length > 128)) return undefined
  return {
    action: 'publish',
    workspaceId: record.workspaceId.trim(),
    humanApproved: record.humanApproved,
    ...(record.channel === undefined ? {} : { channel: record.channel }),
    ...(record.gatewayUrl === undefined ? {} : { gatewayUrl: record.gatewayUrl as string }),
    ...(record.shopDomain === undefined ? {} : { shopDomain: record.shopDomain as string }),
    ...(record.targetThemeId === undefined ? {} : { targetThemeId: record.targetThemeId as string | number }),
    ...(record.pageHandle === undefined ? {} : { pageHandle: record.pageHandle as string }),
    ...(record.secretRef === undefined ? {} : { secretRef: record.secretRef as string }),
  }
}

/** Figma review domain (S023): one route, five named acts — reports and findings share the
 *  body but each act keeps its own exact member set, nothing else. */
function parseReviewWriteRequest(body: string): ReviewWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedText = (candidate: unknown, max: number): candidate is string =>
    typeof candidate === 'string' && candidate.trim() !== '' && candidate.length <= max
  const isRef = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(candidate)
  const isReportId = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^RPT-[A-Za-z0-9]{8}$/u.test(candidate)
  const isFindingId = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^FND-[A-Za-z0-9]{8}$/u.test(candidate)
  const isSeverity = (candidate: unknown): candidate is 'high' | 'medium' | 'low' =>
    candidate === 'high' || candidate === 'medium' || candidate === 'low'
  const parseOccurrenceRef = (candidate: unknown):
    | { readonly filePath: string, readonly revisionId: string, readonly startLine: number, readonly endLine: number, readonly exactQuote: string }
    | null
    | undefined => {
    if (candidate === undefined || candidate === null) return candidate
    if (typeof candidate !== 'object' || Array.isArray(candidate)) return undefined
    const ref = candidate as Record<string, unknown>
    if (!Object.keys(ref).every((k) => ['filePath', 'revisionId', 'startLine', 'endLine', 'exactQuote'].includes(k))) return undefined
    if (!boundedText(ref.filePath, 260) || !boundedText(ref.revisionId, 256) || !boundedText(ref.exactQuote, 2000)) return undefined
    if (typeof ref.startLine !== 'number' || typeof ref.endLine !== 'number'
      || !Number.isSafeInteger(ref.startLine) || !Number.isSafeInteger(ref.endLine)
      || ref.startLine < 1 || ref.endLine < ref.startLine) return undefined
    return { filePath: ref.filePath, revisionId: ref.revisionId, startLine: ref.startLine, endLine: ref.endLine, exactQuote: ref.exactQuote }
  }
  const parseFindingFields = (source: Record<string, unknown>, allowed: readonly string[]):
    | {
      readonly category: string
      readonly severity: 'high' | 'medium' | 'low'
      readonly quote: string
      readonly suggestion: string
      readonly basis?: string | null
      readonly occurrenceRef?: { readonly filePath: string, readonly revisionId: string, readonly startLine: number, readonly endLine: number, readonly exactQuote: string } | null
    }
    | undefined => {
    if (!Object.keys(source).every((key) => allowed.includes(key))) return undefined
    if (!boundedText(source.category, 40) || !isSeverity(source.severity)
      || !boundedText(source.quote, 2000) || !boundedText(source.suggestion, 2000)) return undefined
    if (source.basis !== undefined && source.basis !== null
      && (typeof source.basis !== 'string' || source.basis.length > 500)) return undefined
    const occurrenceRef = source.occurrenceRef === undefined ? undefined : parseOccurrenceRef(source.occurrenceRef)
    if (source.occurrenceRef !== undefined && occurrenceRef === undefined) return undefined
    return {
      category: source.category,
      severity: source.severity,
      quote: source.quote,
      suggestion: source.suggestion,
      ...(source.basis === undefined ? {} : { basis: source.basis as string | null }),
      ...(occurrenceRef === undefined ? {} : { occurrenceRef }),
    }
  }
  if (record.action === 'report-create') {
    if (!keys.every((key) => ['action', 'matterId', 'artifactId', 'baselinePackageRevisionId', 'verdict', 'expertIds', 'findings'].includes(key))) return undefined
    if (!isRef(record.matterId) || !boundedText(record.verdict, 120)) return undefined
    if (record.artifactId !== undefined && record.artifactId !== null && !isRef(record.artifactId)) return undefined
    if (record.baselinePackageRevisionId !== undefined && record.baselinePackageRevisionId !== null
      && !boundedText(record.baselinePackageRevisionId, 256)) return undefined
    if (!Array.isArray(record.expertIds) || record.expertIds.length === 0 || record.expertIds.length > 32
      || !record.expertIds.every((id) => isRef(id))) return undefined
    let findings: NonNullable<ReturnType<typeof parseFindingFields>>[] | undefined
    if (record.findings !== undefined) {
      if (!Array.isArray(record.findings) || record.findings.length > 200) return undefined
      findings = []
      for (const item of record.findings) {
        if (item === null || typeof item !== 'object' || Array.isArray(item)) return undefined
        const draft = parseFindingFields(item as Record<string, unknown>, ['category', 'severity', 'quote', 'suggestion', 'basis', 'occurrenceRef'])
        if (draft === undefined) return undefined
        findings.push(draft)
      }
    }
    return {
      kind: 'report-create',
      matterId: record.matterId,
      ...(record.artifactId === undefined ? {} : { artifactId: record.artifactId as string | null }),
      ...(record.baselinePackageRevisionId === undefined ? {} : { baselinePackageRevisionId: record.baselinePackageRevisionId as string | null }),
      verdict: record.verdict,
      expertIds: record.expertIds as string[],
      ...(findings === undefined ? {} : { findings }),
    }
  }
  if (record.action === 'finding-create') {
    if (!isReportId(record.reportId)) return undefined
    const draft = parseFindingFields(record, ['action', 'reportId', 'category', 'severity', 'quote', 'suggestion', 'basis', 'occurrenceRef'])
    if (draft === undefined) return undefined
    return { kind: 'finding-create', reportId: record.reportId, ...draft }
  }
  if (record.action === 'finding-update') {
    if (!keys.every((key) => ['action', 'findingId', 'category', 'severity', 'quote', 'suggestion', 'basis'].includes(key))) return undefined
    if (!isFindingId(record.findingId)) return undefined
    if (record.category !== undefined && !boundedText(record.category, 40)) return undefined
    if (record.severity !== undefined && !isSeverity(record.severity)) return undefined
    if (record.quote !== undefined && !boundedText(record.quote, 2000)) return undefined
    if (record.suggestion !== undefined && !boundedText(record.suggestion, 2000)) return undefined
    if (record.basis !== undefined && record.basis !== null
      && (typeof record.basis !== 'string' || record.basis.length > 500)) return undefined
    if (keys.length < 3) return undefined
    return {
      kind: 'finding-update',
      findingId: record.findingId,
      ...(record.category === undefined ? {} : { category: record.category as string }),
      ...(record.severity === undefined ? {} : { severity: record.severity as 'high' | 'medium' | 'low' }),
      ...(record.quote === undefined ? {} : { quote: record.quote as string }),
      ...(record.suggestion === undefined ? {} : { suggestion: record.suggestion as string }),
      ...(record.basis === undefined ? {} : { basis: record.basis as string | null }),
    }
  }
  if (record.action === 'finding-apply' || record.action === 'finding-dismiss' || record.action === 'finding-revert') {
    if (keys.length !== 2 || !isFindingId(record.findingId)) return undefined
    return { kind: record.action, findingId: record.findingId }
  }
  if (record.action === 'report-apply-all') {
    if (!keys.every((k) => ['action', 'reportId', 'sourceText', 'baselineDocument'].includes(k)) || !isReportId(record.reportId)) return undefined
    if (record.sourceText !== undefined && record.sourceText !== null && (typeof record.sourceText !== 'string' || record.sourceText.length > 32_768)) return undefined
    let baselineDocument: { readonly filePath: string, readonly revisionId: string, readonly content: string } | null | undefined
    if (record.baselineDocument !== undefined) {
      if (record.baselineDocument === null) {
        baselineDocument = null
      } else {
        if (typeof record.baselineDocument !== 'object' || Array.isArray(record.baselineDocument)) return undefined
        const doc = record.baselineDocument as Record<string, unknown>
        if (!Object.keys(doc).every((k) => ['filePath', 'revisionId', 'content'].includes(k))) return undefined
        if (!boundedText(doc.filePath, 260) || !boundedText(doc.revisionId, 256) || typeof doc.content !== 'string' || doc.content.length > 65_536) return undefined
        baselineDocument = { filePath: doc.filePath, revisionId: doc.revisionId, content: doc.content }
      }
    }
    return {
      kind: 'report-apply-all',
      reportId: record.reportId,
      ...(record.sourceText === undefined ? {} : { sourceText: record.sourceText as string | null }),
      ...(baselineDocument === undefined ? {} : { baselineDocument }),
    }
  }
  return undefined
}

/** Figma knowledge-graph domain (S042): one route, five named acts over the business
 *  entity family. Exact members per act, nothing else. */
function parseGraphWriteRequest(body: string): GraphWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedText = (candidate: unknown, max: number): candidate is string =>
    typeof candidate === 'string' && candidate.trim() !== '' && candidate.length <= max
  const isEntityId = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^GENT-[A-Za-z0-9]{8}$/u.test(candidate)
  const isEdgeId = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^GEDG-[A-Za-z0-9]{8}$/u.test(candidate)
  const ENTITY_TYPES = ['market', 'competitor', 'regulation', 'product', 'channel', 'matter'] as const
  const EDGE_KINDS = ['belongs-to', 'requires', 'plans-enter', 'channel', 'references'] as const
  const isType = (candidate: unknown): candidate is (typeof ENTITY_TYPES)[number] =>
    typeof candidate === 'string' && (ENTITY_TYPES as readonly string[]).includes(candidate)
  const isKind = (candidate: unknown): candidate is (typeof EDGE_KINDS)[number] =>
    typeof candidate === 'string' && (EDGE_KINDS as readonly string[]).includes(candidate)
  const isStatus = (candidate: unknown): candidate is 'current' | 'superseded' =>
    candidate === 'current' || candidate === 'superseded'
  const parseFacts = (candidate: unknown): GraphEntityFactDraft[] | undefined => {
    if (!Array.isArray(candidate) || candidate.length > 50) return undefined
    const facts: GraphEntityFactDraft[] = []
    for (const item of candidate) {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) return undefined
      const fact = item as Record<string, unknown>
      if (!Object.keys(fact).every((key) => ['text', 'source', 'at', 'status'].includes(key))) return undefined
      if (!boundedText(fact.text, 500)) return undefined
      if (fact.source !== undefined && fact.source !== null
        && (typeof fact.source !== 'string' || fact.source.length > 200)) return undefined
      if (fact.at !== undefined && fact.at !== null
        && (typeof fact.at !== 'string' || Number.isNaN(Date.parse(fact.at)))) return undefined
      if (fact.status !== undefined && !isStatus(fact.status)) return undefined
      facts.push({
        text: fact.text,
        ...(fact.source === undefined ? {} : { source: fact.source as string | null }),
        ...(fact.at === undefined ? {} : { at: fact.at as string | null }),
        ...(fact.status === undefined ? {} : { status: fact.status as 'current' | 'superseded' }),
      })
    }
    return facts
  }
  if (record.action === 'entity-create') {
    if (!keys.every((key) => ['action', 'type', 'title', 'summary', 'status', 'facts'].includes(key))) return undefined
    if (!isType(record.type) || !boundedText(record.title, 120)) return undefined
    if (record.summary !== undefined && record.summary !== null
      && (typeof record.summary !== 'string' || record.summary.length > 500)) return undefined
    if (record.status !== undefined && !isStatus(record.status)) return undefined
    const facts = record.facts === undefined ? undefined : parseFacts(record.facts)
    if (record.facts !== undefined && facts === undefined) return undefined
    return {
      kind: 'entity-create', type: record.type, title: record.title,
      ...(record.summary === undefined ? {} : { summary: record.summary as string | null }),
      ...(record.status === undefined ? {} : { status: record.status as 'current' | 'superseded' }),
      ...(facts === undefined ? {} : { facts }),
    }
  }
  if (record.action === 'entity-update') {
    if (!isEntityId(record.entityId)) return undefined
    if (record.title !== undefined && !boundedText(record.title, 120)) return undefined
    if (record.summary !== undefined && record.summary !== null
      && (typeof record.summary !== 'string' || record.summary.length > 500)) return undefined
    if (record.status !== undefined && !isStatus(record.status)) return undefined
    const facts = record.facts === undefined ? undefined : parseFacts(record.facts)
    if (record.facts !== undefined && facts === undefined) return undefined
    if (keys.length < 3) return undefined
    return {
      kind: 'entity-update', entityId: record.entityId,
      ...(record.title === undefined ? {} : { title: record.title as string }),
      ...(record.summary === undefined ? {} : { summary: record.summary as string | null }),
      ...(record.status === undefined ? {} : { status: record.status as 'current' | 'superseded' }),
      ...(facts === undefined ? {} : { facts }),
    }
  }
  if (record.action === 'entity-remove') {
    if (keys.length !== 2 || !isEntityId(record.entityId)) return undefined
    return { kind: 'entity-remove', entityId: record.entityId }
  }
  if (record.action === 'edge-create') {
    if (!keys.every((key) => ['action', 'fromId', 'toId', 'edgeKind'].includes(key))) return undefined
    if (!isEntityId(record.fromId) || !isEntityId(record.toId) || !isKind(record.edgeKind)) return undefined
    return { kind: 'edge-create', fromId: record.fromId, toId: record.toId, edgeKind: record.edgeKind }
  }
  if (record.action === 'edge-remove') {
    if (keys.length !== 2 || !isEdgeId(record.edgeId)) return undefined
    return { kind: 'edge-remove', edgeId: record.edgeId }
  }
  return undefined
}

/** Figma inbox-channel domain (S051/S052): one route, four named acts. Exact members
 *  per act; `webhook` is admitted only for `wecom` platform channels (loopback receiver). */
function parseInboxChannelWriteRequest(body: string): InboxChannelWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedText = (candidate: unknown, max: number): candidate is string =>
    typeof candidate === 'string' && candidate.trim() !== '' && candidate.length <= max
  const isChannelId = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^INB-[A-Za-z0-9]{8}$/u.test(candidate)
  // Same name grammar the /.sage/credentials route enforces — the ref names one
  // write-only credential; composite channel secrets live inside that value.
  const isCredRef = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^[A-Z][A-Z0-9_]{0,127}$/u.test(candidate)
  const isInterval = (candidate: unknown): candidate is number =>
    Number.isSafeInteger(candidate) && (candidate as number) >= 30 && (candidate as number) <= 3600
  const parseWake = (candidate: unknown):
    | { readonly ok: true, readonly value?: { readonly mode: 'poll' | 'webhook' | 'websocket', readonly intervalSec: number } }
    | { readonly ok: false } => {
    if (candidate === undefined) return { ok: true }
    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) return { ok: false }
    const wake = candidate as Record<string, unknown>
    if (!Object.keys(wake).every((key) => ['mode', 'intervalSec'].includes(key))) return { ok: false }
    if ((wake.mode !== 'poll' && wake.mode !== 'webhook' && wake.mode !== 'websocket') || !isInterval(wake.intervalSec)) return { ok: false }
    return { ok: true, value: { mode: wake.mode, intervalSec: wake.intervalSec } }
  }
  const isDeliveryMode = (candidate: unknown): candidate is 'realtime' | 'digest' | 'silent' =>
    candidate === 'realtime' || candidate === 'digest' || candidate === 'silent'
  const isSource = (candidate: unknown): candidate is 'file' | 'platform' =>
    candidate === 'file' || candidate === 'platform'
  const isChatId = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^-?[A-Za-z0-9][A-Za-z0-9:._-]{0,127}$/u.test(candidate)
  const isChannelType = (candidate: unknown): candidate is 'feishu' | 'wecom' | 'dingtalk' | 'telegram' =>
    candidate === 'feishu' || candidate === 'wecom' || candidate === 'dingtalk' || candidate === 'telegram'
  if (record.action === 'channel-create') {
    if (!keys.every((key) => ['action', 'type', 'name', 'source', 'chatId', 'credentialsRef', 'wakePolicy', 'deliveryMode'].includes(key))) return undefined
    if (!isChannelType(record.type)) return undefined
    if (!boundedText(record.name, 80)) return undefined
    if (record.source !== undefined && !isSource(record.source)) return undefined
    if (record.chatId !== undefined && record.chatId !== null && !isChatId(record.chatId)) return undefined
    if (record.credentialsRef !== undefined && record.credentialsRef !== null && !isCredRef(record.credentialsRef)) return undefined
    if (record.deliveryMode !== undefined && !isDeliveryMode(record.deliveryMode)) return undefined
    const wake = parseWake(record.wakePolicy)
    if (!wake.ok) return undefined
    if (wake.value?.mode === 'webhook' && record.type !== 'wecom' && record.type !== 'dingtalk') return undefined
    if (wake.value?.mode === 'websocket' && record.type !== 'feishu') return undefined
    return {
      kind: 'channel-create', type: record.type, name: record.name,
      ...(record.source === undefined ? {} : { source: record.source }),
      ...(record.chatId === undefined ? {} : { chatId: record.chatId as string | null }),
      ...(record.credentialsRef === undefined ? {} : { credentialsRef: record.credentialsRef as string | null }),
      ...(wake.value === undefined ? {} : { wakePolicy: wake.value }),
      ...(record.deliveryMode === undefined ? {} : { deliveryMode: record.deliveryMode }),
    }
  }
  if (record.action === 'channel-update') {
    if (!isChannelId(record.channelId)) return undefined
    if (record.name !== undefined && !boundedText(record.name, 80)) return undefined
    if (record.source !== undefined && !isSource(record.source)) return undefined
    if (record.chatId !== undefined && record.chatId !== null && !isChatId(record.chatId)) return undefined
    if (record.credentialsRef !== undefined && record.credentialsRef !== null && !isCredRef(record.credentialsRef)) return undefined
    if (record.status !== undefined && !['active', 'paused', 'error'].includes(record.status as string)) return undefined
    if (record.deliveryMode !== undefined && !isDeliveryMode(record.deliveryMode)) return undefined
    const wake = parseWake(record.wakePolicy)
    if (!wake.ok) return undefined
    if (keys.length < 3) return undefined
    return {
      kind: 'channel-update', channelId: record.channelId,
      ...(record.name === undefined ? {} : { name: record.name as string }),
      ...(record.source === undefined ? {} : { source: record.source }),
      ...(record.chatId === undefined ? {} : { chatId: record.chatId as string | null }),
      ...(record.credentialsRef === undefined ? {} : { credentialsRef: record.credentialsRef as string | null }),
      ...(record.status === undefined ? {} : { status: record.status as 'active' | 'paused' | 'error' }),
      ...(wake.value === undefined ? {} : { wakePolicy: wake.value }),
      ...(record.deliveryMode === undefined ? {} : { deliveryMode: record.deliveryMode }),
    }
  }
  if (record.action === 'channel-remove') {
    if (keys.length !== 2 || !isChannelId(record.channelId)) return undefined
    return { kind: 'channel-remove', channelId: record.channelId }
  }
  if (record.action === 'channel-poll-record') {
    if (!keys.every((key) => ['action', 'channelId', 'ok', 'error'].includes(key))) return undefined
    if (!isChannelId(record.channelId) || typeof record.ok !== 'boolean') return undefined
    if (record.error !== undefined && (typeof record.error !== 'string' || record.error.length > 300)) return undefined
    return {
      kind: 'channel-poll-record', channelId: record.channelId, ok: record.ok,
      ...(record.error === undefined ? {} : { error: record.error as string }),
    }
  }
  if (record.action === 'remote-approver-arm') {
    if (!keys.every((key) => ['action', 'channelId', 'principalId', 'armed'].includes(key))) return undefined
    if (!isChannelId(record.channelId)) return undefined
    if (typeof record.principalId !== 'string' || !/^[A-Za-z0-9:._-]{1,128}$/u.test(record.principalId)) return undefined
    if (typeof record.armed !== 'boolean') return undefined
    return { kind: 'remote-approver-arm', channelId: record.channelId, principalId: record.principalId, armed: record.armed }
  }
  return undefined
}

/** Figma inbox-message domain (S047–S053): one route, four named acts. Exact members
 *  per act; `message-update` fields use explicit-null-clears patch semantics — an
 *  absent key keeps the stored value, null clears it, a string sets it. */
function parseInboxMessageWriteRequest(body: string): InboxMessageWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedText = (candidate: unknown, max: number): candidate is string =>
    typeof candidate === 'string' && candidate.trim() !== '' && candidate.length <= max
  const nullableText = (candidate: unknown, max: number): candidate is string | null =>
    candidate === null || (typeof candidate === 'string' && candidate.length <= max)
  const isMessageId = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^MSG-[A-Za-z0-9]{8}$/u.test(candidate)
  const isChannelId = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^INB-[A-Za-z0-9]{8}$/u.test(candidate)
  const isExternalId = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' && /^[A-Za-z0-9][A-Za-z0-9:._/-]{0,255}$/u.test(candidate)
  if (record.action === 'message-record') {
    if (!keys.every((key) => ['action', 'channelId', 'channelType', 'externalId', 'senderName', 'text', 'receivedAt'].includes(key))) return undefined
    if (!isChannelId(record.channelId)) return undefined
    if (record.channelType !== 'feishu' && record.channelType !== 'wecom' && record.channelType !== 'dingtalk' && record.channelType !== 'telegram') return undefined
    if (!isExternalId(record.externalId)) return undefined
    if (!boundedText(record.senderName, 120)) return undefined
    if (typeof record.text !== 'string' || record.text.length > 2000) return undefined
    if (record.receivedAt !== undefined && !isIso(record.receivedAt)) return undefined
    return {
      kind: 'message-record', channelId: record.channelId, channelType: record.channelType,
      externalId: record.externalId, senderName: record.senderName, text: record.text,
      ...(record.receivedAt === undefined ? {} : { receivedAt: record.receivedAt as string }),
    }
  }
  if (record.action === 'message-read') {
    if (keys.length !== 2 || !isMessageId(record.messageId)) return undefined
    return { kind: 'message-read', messageId: record.messageId }
  }
  if (record.action === 'message-update') {
    if (!isMessageId(record.messageId)) return undefined
    if (record.matterRef !== undefined && record.matterRef !== null && !boundedText(record.matterRef, 200)) return undefined
    if (record.assignee !== undefined && !nullableText(record.assignee, 120)) return undefined
    if (record.delegatedFrom !== undefined && !nullableText(record.delegatedFrom, 120)) return undefined
    if (record.handoverNote !== undefined && !nullableText(record.handoverNote, 300)) return undefined
    if (record.linkedDraftId !== undefined && record.linkedDraftId !== null && !boundedText(record.linkedDraftId, 128)) return undefined
    const patchKeys = ['matterRef', 'assignee', 'delegatedFrom', 'handoverNote', 'linkedDraftId'].filter((key) => record[key] !== undefined)
    if (patchKeys.length === 0) return undefined
    return {
      kind: 'message-update', messageId: record.messageId,
      ...(record.matterRef === undefined ? {} : { matterRef: record.matterRef as string | null }),
      ...(record.assignee === undefined ? {} : { assignee: record.assignee as string | null }),
      ...(record.delegatedFrom === undefined ? {} : { delegatedFrom: record.delegatedFrom as string | null }),
      ...(record.handoverNote === undefined ? {} : { handoverNote: record.handoverNote as string | null }),
      ...(record.linkedDraftId === undefined ? {} : { linkedDraftId: record.linkedDraftId as string | null }),
    }
  }
  if (record.action === 'message-remove') {
    if (keys.length !== 2 || !isMessageId(record.messageId)) return undefined
    return { kind: 'message-remove', messageId: record.messageId }
  }
  if (record.action === 'message-reply') {
    if (Object.keys(record).sort().join() !== 'action,confirmed,messageId,text') return undefined
    if (!isMessageId(record.messageId) || !boundedText(record.text, 2000) || record.confirmed !== true) return undefined
    return { kind: 'message-reply', messageId: record.messageId, text: record.text, confirmed: true }
  }
  return undefined
}

/** Figma billing domain (S064/S066): one route, two named acts. `billing-generate`
 *  takes an optional `YYYY-MM` period; `price-book-update` carries only unit-price
 *  patches over the closed unit set. */
function parseBillingWriteRequest(body: string): BillingWriteRequest | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const UNITS = ['flow-run', 'review-report', 'outcome-evaluation', 'playbook-run'] as const
  const isUnitPrice = (candidate: unknown): candidate is number =>
    typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0 && candidate <= 1_000_000
  if (record.action === 'billing-generate') {
    if (!keys.every((key) => ['action', 'period'].includes(key))) return undefined
    if (record.period !== undefined
      && (typeof record.period !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/u.test(record.period))) return undefined
    return { kind: 'billing-generate', ...(record.period === undefined ? {} : { period: record.period as string }) }
  }
  if (record.action === 'price-book-update') {
    if (!keys.every((key) => ['action', 'units'].includes(key))) return undefined
    if (!Array.isArray(record.units) || record.units.length === 0 || record.units.length > UNITS.length) return undefined
    const seen = new Set<string>()
    const units: { unit: (typeof UNITS)[number], unitPrice: number }[] = []
    for (const item of record.units) {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) return undefined
      const entry = item as Record<string, unknown>
      if (!Object.keys(entry).every((key) => ['unit', 'unitPrice'].includes(key))) return undefined
      if (typeof entry.unit !== 'string' || !UNITS.includes(entry.unit as (typeof UNITS)[number])) return undefined
      if (seen.has(entry.unit)) return undefined
      seen.add(entry.unit)
      if (!isUnitPrice(entry.unitPrice)) return undefined
      units.push({ unit: entry.unit as (typeof UNITS)[number], unitPrice: entry.unitPrice })
    }
    return { kind: 'price-book-update', units }
  }
  return undefined
}

/** Ticket 032: one route, four named acts — exact members per act, nothing else. */
function parsePlanRequest(body: string):
  | { readonly action: 'create', readonly matterRef: string, readonly title: string, readonly steps: readonly string[] }
  | { readonly action: 'accept', readonly planId: string }
  | { readonly action: 'update', readonly planId: string, readonly title: string, readonly steps: readonly string[] }
  | { readonly action: 'prepare-step', readonly planId: string, readonly stepNo: number }
  | { readonly action: 'execute-step', readonly planId: string, readonly stepNo: number, readonly confirmationId?: string }
  | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const boundedRef = (candidate: unknown): candidate is string => typeof candidate === 'string' && candidate !== '' && candidate.length <= 256
  const isStepNo = (candidate: unknown): candidate is number => Number.isSafeInteger(candidate) && (candidate as number) >= 1 && (candidate as number) <= 12
  if (record.action === 'create') {
    if (keys.length !== 4 || !keys.every((key) => ['action', 'matterRef', 'title', 'steps'].includes(key))) return undefined
    if (!boundedRef(record.matterRef)) return undefined
    if (typeof record.title !== 'string' || record.title.trim() === '' || record.title.length > 200) return undefined
    if (!Array.isArray(record.steps) || record.steps.length === 0 || record.steps.length > 12) return undefined
    if (!record.steps.every((step) => typeof step === 'string' && step.length <= 200)) return undefined
    return { action: 'create', matterRef: record.matterRef, title: record.title, steps: record.steps as string[] }
  }
  if (record.action === 'accept') {
    if (keys.length !== 2 || !keys.every((key) => ['action', 'planId'].includes(key)) || !boundedRef(record.planId)) return undefined
    return { action: 'accept', planId: record.planId }
  }
  if (record.action === 'update') {
    if (keys.length !== 4 || !keys.every((key) => ['action', 'planId', 'title', 'steps'].includes(key))) return undefined
    if (!boundedRef(record.planId)) return undefined
    if (typeof record.title !== 'string' || record.title.trim() === '' || record.title.length > 200) return undefined
    if (!Array.isArray(record.steps) || record.steps.length === 0 || record.steps.length > 12) return undefined
    if (!record.steps.every((step) => typeof step === 'string' && step.length <= 200)) return undefined
    return { action: 'update', planId: record.planId, title: record.title, steps: record.steps as string[] }
  }
  if (record.action === 'prepare-step') {
    if (keys.length !== 3 || !keys.every((key) => ['action', 'planId', 'stepNo'].includes(key))) return undefined
    if (!boundedRef(record.planId) || !isStepNo(record.stepNo)) return undefined
    return { action: 'prepare-step', planId: record.planId, stepNo: record.stepNo }
  }
  if (record.action === 'execute-step') {
    if (keys.length < 3 || keys.length > 4 || !keys.every((key) => ['action', 'planId', 'stepNo', 'confirmationId'].includes(key))) return undefined
    if (!boundedRef(record.planId) || !isStepNo(record.stepNo)) return undefined
    if (record.confirmationId !== undefined && (typeof record.confirmationId !== 'string' || record.confirmationId === '' || record.confirmationId.length > 256)) return undefined
    return { action: 'execute-step', planId: record.planId, stepNo: record.stepNo, ...(record.confirmationId === undefined ? {} : { confirmationId: record.confirmationId }) }
  }
  return undefined
}

/** Ticket 031: `{workspaceRoot, path[, fromLine, expectVersion, expectBytes]}` — exact members. */
function parseRunLogRequest(body: string): { readonly workspaceRoot: string, readonly path: string, readonly fromLine?: number, readonly expectVersion?: string, readonly expectBytes?: number } | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length < 2 || keys.length > 5 || !keys.every((key) => ['workspaceRoot', 'path', 'fromLine', 'expectVersion', 'expectBytes'].includes(key))) return undefined
  if (typeof record.workspaceRoot !== 'string' || record.workspaceRoot === '' || record.workspaceRoot.length > 4096) return undefined
  if (typeof record.path !== 'string' || record.path.length > 4096) return undefined
  if (record.fromLine !== undefined && (!Number.isSafeInteger(record.fromLine) || (record.fromLine as number) < 1)) return undefined
  if (record.expectVersion !== undefined && (typeof record.expectVersion !== 'string' || record.expectVersion === '' || record.expectVersion.length > 256)) return undefined
  if (record.expectBytes !== undefined && (!Number.isSafeInteger(record.expectBytes) || (record.expectBytes as number) < 0)) return undefined
  return {
    workspaceRoot: record.workspaceRoot,
    path: record.path,
    ...(record.fromLine === undefined ? {} : { fromLine: record.fromLine as number }),
    ...(record.expectVersion === undefined ? {} : { expectVersion: record.expectVersion }),
    ...(record.expectBytes === undefined ? {} : { expectBytes: record.expectBytes as number }),
  }
}

/** Ticket 025: the prepare route takes the exact bare business intent; the retry probe has no
 *  external effect and nothing to confirm. */
function parseConfirmableIntent(body: string): SageActionIntentV2 | BusinessActionIntentV1 | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  const actionIntent = parseSageActionIntentV2(value)
  if (actionIntent !== undefined) return actionIntent
  return parseBusinessActionIntent(value)
}

/** T-W6-01: `{matterRef, businessAction}` — exact keys; the action itself is re-validated by the
 *  domain guard before main's store sees it. Nested payload data is refused, not flattened. */
function parseBusinessActionIntent(value: unknown): BusinessActionIntentV1 | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 2 || !keys.includes('matterRef') || !keys.includes('businessAction')) return undefined
  if (typeof record.matterRef !== 'string' || record.matterRef.trim() === '' || record.matterRef.length > 256) return undefined
  const action = parseDiagnosticAction(record.businessAction)
  if (action === null) return undefined
  return { matterRef: record.matterRef, businessAction: action }
}
