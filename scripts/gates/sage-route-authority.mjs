/**
 * AUTH-01 truth checker for the main-owned `/.sage/*` route surface.
 *
 * A green result means the checked-in matrix still describes the current
 * source. It deliberately does not mean the registered authority violations
 * are safe, accepted, or exempted.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const readDefaultRepoText = (relPath) => {
  try {
    return readFileSync(join(REPO_ROOT, relPath), 'utf8')
  } catch {
    return ''
  }
}

// Unique route paths / source constants. A path may register one record per method — the
// settings route carries GET (read) and POST (save) records — so `routes.length` may exceed
// this denominator while the unique-path count must match it exactly.
const EXPECTED_ROUTES = 99
const CLASSIFICATION_COUNTS = Object.freeze({
  'read-only': 17,
  'local-preference': 0,
  'local-system': 46,
  'protected-effect': 48,
  unsupported: 0,
})

const READ_ONLY_PATHS = new Set([
  '/.sage/state',
  '/.sage/workspace/files/candidates',
  '/.sage/workspace/files/reference',
  '/.sage/workspace/files/use',
  '/.sage/session/history',
  '/.sage/session/anchors',
  '/.sage/session/terminal-read',
  '/.sage/session/job-read',
  '/.sage/session/attempt-status',
  '/.sage/session/stream',
  '/.sage/session/suggestions',
  '/.sage/search',
  '/.sage/artifacts/observe',
  '/.sage/artifacts/open',
  '/.sage/artifacts/retry',
  '/.sage/edit-drafts/diff',
  '/.sage/run-log',
])

const LOCAL_PREFERENCE_PATHS = new Set([])

const UNSUPPORTED_PATHS = new Set([])

const LOCAL_SYSTEM_PATHS = new Set([
  '/.sage/bootstrap',
  '/.sage/device-preferences',
  // One settings path, two method records — both ride the local-system admission family.
  '/.sage/settings',
  // P04: the local extensions store read.
  '/.sage/extensions',
  // T16 (ADR-0477): the community plugin catalog proxy read (main fetches the public CDN index).
  '/.sage/extensions/catalog',
  // T17 (ADR-0486): the generational plugin install — GET folds the install ledger with the
  // active-generation proof, POST is the named install act behind the write-side admission.
  '/.sage/extensions/install',
  // T6: the MCP server layer — GET reads the patch rows folded with the live tool registry,
  // POST saves/deletes one row in that same instance-local file.
  '/.sage/extensions/mcp',
  // T12: the local knowledge-base write half (the read half rides /.sage/state's readout).
  '/.sage/knowledge/bases',
  // BR-65: the main-owned document-import source pick — dialog + admission + single-use token.
  '/.sage/knowledge/import-source-pick',
  // BR-65: the main-owned skill-bundle source pick — same pick/token contract for installs.
  '/.sage/extensions/skill-source-pick',
  // QDR.P07: the collaboration write half — device-local data, no matter/session/external system.
  '/.sage/collaboration',
  // R5: the acceptance ledger — device-local decisions and locks.
  '/.sage/acceptance/decide',
  // R10: the notification ledger — device-local records; the unread count is derived.
  '/.sage/notifications',
  // R11: the automation ledgers and the main-side scheduler.
  '/.sage/automation',
  // R8: the knowledge detail read (the list half rides /.sage/state's readout).
  '/.sage/knowledge/detail',
  // A07 / E2E-12: on-demand bounded repoWiki generation.
  '/.sage/knowledge/wiki/generate',
  // R12: the exportable diagnostics bundle (device-local, scrubbed).
  '/.sage/diagnostics/export',
  // NA-06: open crash-dumps directory in OS file manager (device-local, never exposes path).
  '/.sage/diagnostics/open-crash-dumps',
  // CUX-15: cross-matter attention summary across pending approvals, clarifications and failures.
  '/.sage/attention',
  // R13: the artifact version history and the two-version diff.
  '/.sage/artifacts/versions',
  '/.sage/artifacts/diff',
  // T7: the attachment thumbnail read — sealed image bytes of a run-local item, device-local.
  '/.sage/attachments/thumbnail',
  // Figma expert directory: custom experts and user teams are device-local catalogue data.
  '/.sage/experts',
  '/.sage/teams',
  // Figma memory domain: personal memory items and settings are device-local personal data.
  '/.sage/memory',
  // Figma workspace-rules domain: workspace-scoped convention rules are device-local data.
  '/.sage/workspace-rules',
  // Figma review domain: review reports/findings are a device-local ledger keyed by matter ref.
  '/.sage/reviews',
  // Figma knowledge-graph domain: business entities/edges plus computed expert relations are
  // device-local graph data under knowledge/.
  '/.sage/knowledge/graph',
  // Figma inbox domain: channel configuration, wake policy and the inbound message
  // ledger are device-local data.
  '/.sage/inbox/channels',
  '/.sage/inbox/messages',
  // Figma billing domain: estimate records and the price book are device-local data.
  '/.sage/billing',
  // B03: the approval-grant ledger — device-local revocation; coverage reads ride the
  // session approvals status, never this write route.
  '/.sage/approval-grants/revoke',
  // WSX-06 (ADR-0587 D2): main-owned workspace directory preview issuing candidateToken.
  '/.sage/workspace/pick',
  // T9: the domain Ticket decide write — the ledger is a device-local sealed file and the
  // human-facing act is one POST-only decide; the read half rides /.sage/state's domain slot.
  '/.sage/domain',
])

const LOCAL_SYSTEM_ROUTE_FACTS = new Map([
  ['/.sage/bootstrap', [{ method: 'GET', operations: ['read'], providers: ['bootstrapRead'] }]],
  ['/.sage/device-preferences', [{ method: 'GET', operations: ['read'], providers: ['devicePreferencesRead'] }]],
  ['/.sage/settings', [
    { method: 'GET', operations: ['read'], providers: ['settingsRead'] },
    { method: 'POST', operations: ['save'], providers: ['settingsWrite'] },
  ]],
  ['/.sage/knowledge/bases', [{ method: 'POST', operations: ['create'], providers: ['knowledgeWrite'] }]],
  ['/.sage/knowledge/import-source-pick', [{ method: 'POST', operations: ['pick'], providers: ['importSourcePick'] }]],
  ['/.sage/extensions/skill-source-pick', [{ method: 'POST', operations: ['pick'], providers: ['skillSourcePick'] }]],
  ['/.sage/knowledge/detail', [{ method: 'GET', operations: ['read'], providers: ['knowledgeRead'] }]],
  ['/.sage/knowledge/wiki/generate', [{ method: 'POST', operations: ['generate'], providers: ['repoWikiGenerate'] }]],
  ['/.sage/acceptance/decide', [{ method: 'POST', operations: ['decide'], providers: ['acceptanceDecide'] }]],
  ['/.sage/notifications', [{ method: 'POST', operations: ['mark-read', 'mark-all-read', 'record'], providers: ['notificationWrite'] }]],
  ['/.sage/automation', [{ method: 'POST', operations: ['save', 'enable', 'disable', 'run-now', 'delete'], providers: ['automationWrite'] }]],
  // T9 + E2E-12: the domain Ticket decide and local Source CRUD writes — read half rides domain slot.
  ['/.sage/domain', [{ method: 'POST', operations: ['decide', 'source-save', 'source-toggle', 'source-remove'], providers: ['domainWrite'] }]],
  ['/.sage/collaboration', [{ method: 'POST', operations: ['create', 'move'], providers: ['collaborationWrite'] }]],
  ['/.sage/extensions', [
    { method: 'GET', operations: ['read'], providers: ['extensionsRead'] },
  ]],
  ['/.sage/extensions/catalog', [
    { method: 'GET', operations: ['read'], providers: ['extensionsCatalogRead'] },
  ]],
  ['/.sage/extensions/install', [
    { method: 'GET', operations: ['read'], providers: ['pluginInstallRead'] },
    { method: 'POST', operations: ['install'], providers: ['pluginInstallWrite'] },
  ]],
  ['/.sage/extensions/mcp', [
    { method: 'GET', operations: ['read'], providers: ['mcpRead'] },
    { method: 'POST', operations: ['save', 'delete', 'probe', 'restart-host'], providers: ['mcpWrite'] },
  ]],
  ['/.sage/diagnostics/export', [{ method: 'GET', operations: ['read'], providers: ['diagnosticsExport'] }]],
  ['/.sage/diagnostics/open-crash-dumps', [{ method: 'POST', operations: ['open'], providers: ['diagnosticsOpenCrashDumps'] }]],
  ['/.sage/attention', [{ method: 'GET', operations: ['read'], providers: ['attentionRead'] }]],
  ['/.sage/workspace/pick', [{ method: 'POST', operations: ['pick'], providers: ['pickWorkspace'] }]],
  ['/.sage/artifacts/versions', [{ method: 'GET', operations: ['read'], providers: ['artifactVersions'] }]],
  ['/.sage/artifacts/diff', [{ method: 'GET', operations: ['read'], providers: ['artifactDiff'] }]],
  ['/.sage/attachments/thumbnail', [{ method: 'GET', operations: ['read'], providers: ['attachmentThumbnail'] }]],
  ['/.sage/experts', [
    { method: 'GET', operations: ['read'], providers: ['expertsRead'] },
    { method: 'POST', operations: ['create', 'update', 'remove'], providers: ['expertsWrite'] },
  ]],
  ['/.sage/teams', [
    { method: 'GET', operations: ['read'], providers: ['teamsRead'] },
    { method: 'POST', operations: ['create', 'update', 'remove'], providers: ['teamsWrite'] },
  ]],
  ['/.sage/memory', [
    { method: 'GET', operations: ['read'], providers: ['memoryRead'] },
    { method: 'POST', operations: ['item-create', 'item-update', 'item-remove', 'settings-update', 'proposal-create', 'proposal-promote', 'proposal-discard', 'candidate-accept', 'candidate-discard'], providers: ['memoryWrite'] },
  ]],
  ['/.sage/workspace-rules', [
    { method: 'GET', operations: ['read'], providers: ['workspaceRulesRead'] },
    { method: 'POST', operations: ['rule-create', 'rule-update', 'rule-remove', 'rule-rollback'], providers: ['workspaceRulesWrite'] },
  ]],
  ['/.sage/reviews', [
    { method: 'GET', operations: ['read'], providers: ['reviewRead'] },
    { method: 'POST', operations: ['report-create', 'finding-create', 'finding-update', 'finding-apply', 'finding-dismiss', 'report-apply-all', 'finding-revert'], providers: ['reviewWrite'] },
  ]],
  ['/.sage/knowledge/graph', [
    { method: 'GET', operations: ['read'], providers: ['knowledgeGraphRead'] },
    { method: 'POST', operations: ['entity-create', 'entity-update', 'entity-remove', 'edge-create', 'edge-remove'], providers: ['knowledgeGraphWrite'] },
  ]],
  ['/.sage/inbox/channels', [
    { method: 'GET', operations: ['read'], providers: ['inboxChannelsRead'] },
    { method: 'POST', operations: ['channel-create', 'channel-update', 'channel-remove', 'channel-poll-record'], providers: ['inboxChannelsWrite'] },
  ]],
  ['/.sage/inbox/messages', [
    { method: 'GET', operations: ['read'], providers: ['inboxMessagesRead'] },
    { method: 'POST', operations: ['message-record', 'message-read', 'message-update', 'message-remove'], providers: ['inboxMessagesWrite'] },
  ]],
  ['/.sage/billing', [
    { method: 'GET', operations: ['read'], providers: ['billingRead'] },
    { method: 'POST', operations: ['billing-generate', 'price-book-update'], providers: ['billingWrite'] },
  ]],
  ['/.sage/approval-grants/revoke', [{ method: 'POST', operations: ['revoke'], providers: ['approvalGrantRevoke'] }]],
])

const RUN_COMMAND_PATHS = new Set([
  '/.sage/actions',
  '/.sage/draft/convert',
])

/**
 * The exact set of routes that still bypass every registered protected-effect admission.
 *
 * Pinned by NAME, not by count. A count-only assertion (`length === 10`) accepts swapping one
 * route out and another in, so a real conversion and a real regression cancel out and the gate
 * stays green — the same "instrument that cannot see" defect this repo keeps re-finding.
 * Converting one of these is a deliberate, reviewable diff: remove it here, in the matrix, and in
 * the count, together.
 */
const DIRECT_PROVIDER_BYPASS_PATHS = new Set([])

// ADR-0381 D1: the device-instance-config family. Both routes terminate in main-owned ports
// behind one shared identity admission (`admitDeviceInstanceConfig`), so the family has a name
// of its own instead of being booked as an anonymous direct-provider bypass. Membership is this
// exact pair — ADR-0381 D5 keeps the other eight direct-provider routes out of it.
const DEVICE_INSTANCE_CONFIG_ADMISSION_PATHS = new Set([
  '/.sage/credentials',
  '/.sage/model-config',
])

const PROTECTED_ADMISSION_PATHS = new Set([
  '/.sage/attachments/adopt',
  '/.sage/attachments/cancel',
  '/.sage/attachments/upload',
  '/.sage/matter/link',
  '/.sage/session/send',
  '/.sage/session/stop',
  '/.sage/session/resume',
  // C14 (ADR-0546 B3): the session-title rename — the precheck slice of the same family
  // (plan-mode/pending precedent): front chain admits, provider executes, no persistence step.
  '/.sage/session/title',
  '/.sage/session/pending',
  '/.sage/session/queue',
  '/.sage/session/clarification-answer',
  '/.sage/session/edits',
  // A2-5: the 标为重要 flag write — session-core admission like every session sibling.
  '/.sage/session/message-flags',
  '/.sage/session/plan-mode',
  '/.sage/session/approval-answer',
  '/.sage/session/approval-withdraw',
  // T4: the two dsh-schedule management writes — session-bound Host effects, never ledger data.
  '/.sage/session/schedule',
  // Ticket 024's side chats: the four commands used to call their providers directly, so any
  // frame-bearing caller could create a side chat under any matterRef and address any sideChatId.
  // They now run the session-core admission like every sibling and stay unavailable-first.
  '/.sage/side-chats',
  // L1-A (ADR-0320): the matter-admin family — archive/restore/batch/rename only; the groups,
  // action-items and projects routes were deleted with the WP22 batch (ADR-0474).
  '/.sage/matter-admin',
  // L1-C (ADR-0323/ADR-0351): the draft-custody family's custody commands (create/update/reconcile;
  // cancel went with the device-draft surface, ADR-0474) plus the two confirmation-pipeline commands
  // (prepare-confirm and convert) that run the same-source device precheck via
  // admitDraftConversionPrecheck before touching the store.
  '/.sage/draft/create',
  '/.sage/draft/update',
  '/.sage/draft/reconcile',
  '/.sage/edit-drafts/update',
  '/.sage/external-link',
  '/.sage/plans',
  '/.sage/workspace/adopt',
  '/.sage/workspace/mutate',
  '/.sage/attachments/pick',
  '/.sage/edit-drafts/prepare-writeback',
  '/.sage/actions/prepare',
  '/.sage/session/selections',
  '/.sage/artifacts/close',
  '/.sage/artifacts/fullscreen',
  '/.sage/artifacts/window',
  '/.sage/preferences',
  '/.sage/feedback',
  '/.sage/edit-drafts/writeback',
  '/.sage/edit-drafts/create',
  '/.sage/draft/prepare-confirm',
  '/.sage/draft/kickoff-plan',
  '/.sage/playbook',
])

// L1-C (ADR-0351) + E2E-14 (ADR-0607): the conversion-precheck paths run admitDraftConversionPrecheck
// before touching the store; `prepare-confirm` and `kickoff-plan` enter compliant protected-effect
// admission, and `convert` stays in `runCommand`.
const CONVERSION_PRECHECK_PATHS = new Set([
  '/.sage/draft/prepare-confirm',
  '/.sage/draft/convert',
  '/.sage/draft/kickoff-plan',
])

// P1-T4 (ADR-0370): stop/resume run the session family's front authority chain
// (caller → context → candidate → identity/policy) and then the main-injected channel port.
// They are not published compatibility targets, so their exact source facts are checked here
// instead of the generic protected-admission helper.
const SESSION_CONTROL_ADMISSION_PATHS = new Set([
  '/.sage/session/stop',
  '/.sage/session/resume',
])

const EDIT_DRAFT_CREATE_PATH = '/.sage/edit-drafts/create'
const EDIT_DRAFT_CREATE_AUTHORITY = Object.freeze({
  status: 'compliant',
  mode: 'protected-effect-source-read-and-precheck-admitted',
})

const MATTER_LINK_PATH = '/.sage/matter/link'
const ATTACHMENT_UPLOAD_PATH = '/.sage/attachments/upload'
const ATTACHMENT_UPLOAD_ACTIVE_CONTEXT = 'request matterRef is a candidate only; itemId is an opaque clue and renderer workspaceRoot is not authority'
const ATTACHMENT_CANCEL_PATH = '/.sage/attachments/cancel'
/** ADR-0389: the side-chat route names its subject, so the gate can pin the resolver contract. */
const SIDE_CHAT_PATH = '/.sage/side-chats'
const ATTACHMENT_CANCEL_ACTIVE_CONTEXT = 'active session is resolved server-side; itemId is an opaque clue and not authority'

// P0-5-T1 (ADR-0323 D6): the four device-scope draft commands. The device scope is bound only to
// the trusted caller binding, the identity session and the frame generation — it carries no matter,
// revision or workspace authority — and a caller-supplied draftId is a candidate the main-owned
// device draft store must match, never an authoritative id.
const DRAFT_CREATE_PATH = '/.sage/draft/create'
const DRAFT_CREATE_ACTIVE_CONTEXT = 'device scope from caller binding, identity session and frame generation only; the draft store mints the id and no matter, revision or workspace authority exists'
const DRAFT_UPDATE_PATH = '/.sage/draft/update'
const DRAFT_UPDATE_ACTIVE_CONTEXT = 'caller draftId is a candidate only, matched against the main-owned device draft store inside the device scope; no matter, revision or workspace authority'
const DRAFT_RECONCILE_PATH = '/.sage/draft/reconcile'
const DRAFT_RECONCILE_ACTIVE_CONTEXT = 'caller draftId is a candidate only; the device scope is re-checked with session, frame and operation policy after the reconcile await and a corrupted trail is unavailable, never read-empty'

// L1-C (ADR-0351): the two confirmation-pipeline commands run the same-source device precheck via
// admitDraftConversionPrecheck before touching the store; convert adds the layered create-matter
// grant (D2b). The precise activeContext strings lock the admission fact against generic phrasing.
const DRAFT_PREPARE_CONFIRM_PATH = '/.sage/draft/prepare-confirm'
const DRAFT_PREPARE_CONFIRM_ACTIVE_CONTEXT = 'caller draftId is a candidate only, matched against the main-owned device draft store inside the device scope via admitDraftConversionPrecheck before any confirmation card or store operation; no matter, revision or workspace authority'
const DRAFT_CONVERT_PATH = '/.sage/draft/convert'
const DRAFT_CONVERT_ACTIVE_CONTEXT = 'caller draftId is a candidate only, matched against the main-owned device draft store inside the device scope via admitDraftConversionPrecheck (with layered create-matter grant check) before any draft read or custodian operation; no matter, revision or workspace authority'
const DRAFT_KICKOFF_PLAN_PATH = '/.sage/draft/kickoff-plan'
const DRAFT_KICKOFF_PLAN_ACTIVE_CONTEXT = 'caller draftId is a candidate only, matched against the main-owned device draft store inside the device scope via admitDraftConversionPrecheck before any planner call or store operation; no matter, revision or workspace authority'

const CONTEXT_SELECTION_PATHS = new Set([
  '/.sage/context/select',
])

const PREPARE_ONLY_PATHS = new Set([
  // ADR-0441 / B6: the Playbook writes run the session-core precheck (allow/deny with no dispatch)
  // and then this route's own store performs the write — the same shape as the prepare-confirm
  // pipeline, so it belongs to this named family rather than to the anonymous bypass set.
  '/.sage/playbook',
  '/.sage/actions/prepare',
  '/.sage/draft/prepare-confirm',
  '/.sage/draft/kickoff-plan',
  '/.sage/edit-drafts/prepare-writeback',
])

const AUTH_LIFECYCLE_PATHS = new Set([
  '/.sage/login',
  '/.sage/logout',
])

const MIXED_POLICY = new Map([])

const CB1_CHECKS = Object.freeze([
  'sage-service-url',
  'origin-required',
  'frame-ready',
  'frame-not-contaminated',
  'active-session',
  'read-policy',
])

const CB1_MISSING = Object.freeze([])

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function stringArray(value) {
  return Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string' && item !== '')
}

function sameStrings(actual, expected) {
  return Array.isArray(actual)
    && actual.length === expected.length
    && actual.every((item, index) => item === expected[index])
}

function unique(values) {
  return [...new Set(values)]
}

function classificationFor(path) {
  if (READ_ONLY_PATHS.has(path)) return 'read-only'
  if (LOCAL_PREFERENCE_PATHS.has(path)) return 'local-preference'
  if (LOCAL_SYSTEM_PATHS.has(path)) return 'local-system'
  if (UNSUPPORTED_PATHS.has(path)) return 'unsupported'
  return 'protected-effect'
}

function policyProfileFor(path, classification) {
  const mixed = MIXED_POLICY.get(path)
  if (mixed !== undefined) return mixed.policyProfile
  if (CONTEXT_SELECTION_PATHS.has(path)) return 'context-selection'
  if (PREPARE_ONLY_PATHS.has(path)) return 'prepare-only'
  if (AUTH_LIFECYCLE_PATHS.has(path)) return 'auth-lifecycle'
  if (classification === 'local-system') return 'local-system'
  if (classification === 'read-only') return 'projection-read'
  if (classification === 'local-preference') return 'local-preference'
  return 'business-command'
}

function authorityFor(path, classification) {
  if (classification === 'unsupported') return { status: 'unsupported', mode: 'named-unavailable' }
  if (classification === 'local-system') return { status: 'compliant', mode: 'local-system-admission-unavailable-first' }
  if (classification === 'read-only') return { status: 'compliant', mode: 'projection-read-admission-unavailable-first' }
  if (classification === 'local-preference') return { status: 'partial', mode: 'local-main-with-partial-caller-binding' }
  if (path === EDIT_DRAFT_CREATE_PATH) return EDIT_DRAFT_CREATE_AUTHORITY
  if (AUTH_LIFECYCLE_PATHS.has(path)) return { status: 'compliant', mode: 'auth-lifecycle-admission-unavailable-first' }
  if (RUN_COMMAND_PATHS.has(path)) return { status: 'compliant', mode: 'runCommand' }
  if (SESSION_CONTROL_ADMISSION_PATHS.has(path)) return { status: 'compliant', mode: 'session-control-front-authority-admission' }
  if (PROTECTED_ADMISSION_PATHS.has(path)) return { status: 'compliant', mode: 'protected-effect-admission-unavailable-first' }
  // ADR-0381 D1/D4: must precede the default violation, and stays scoped to its two paths.
  if (DEVICE_INSTANCE_CONFIG_ADMISSION_PATHS.has(path)) {
    return { status: 'compliant', mode: 'device-instance-config-admission-unavailable-first' }
  }
  if (CONTEXT_SELECTION_PATHS.has(path)) return { status: 'compliant', mode: 'active-context-selection-unavailable-first' }
  if (PREPARE_ONLY_PATHS.has(path)) return { status: 'violation', mode: 'prepare-only-bypass' }
  return { status: 'violation', mode: 'direct-provider-bypass' }
}

function discoverRouteConstants(text) {
  if (typeof text !== 'string') return []
  return [...text.matchAll(/^const (SAGE_[A-Z0-9_]+_PATH) = '([^']+)'\s*$/gmu)].map((match) => ({
    sourceConstant: match[1],
    path: match[2],
  }))
}

function discoverRouteBranches(text) {
  if (typeof text !== 'string') return []
  const handlerIndex = text.indexOf('export async function handleSageServiceRequest')
  if (handlerIndex < 0) return []
  const handlerText = text.slice(handlerIndex)
  const starts = [...handlerText.matchAll(/^  if \(url\.pathname === /gmu)].map((match) => match.index)
  return starts.map((start, index) => {
    const end = starts[index + 1] ?? handlerText.length
    const source = handlerText.slice(start, end)
    const constants = unique([...source.matchAll(/url\.pathname === (SAGE_[A-Z0-9_]+_PATH)/gu)].map((match) => match[1]))
    // One branch may admit more than one method (the settings route): `=== 'M'` early returns
    // name an admitted method, and a lone `!== 'M'` guard admits exactly the remaining one.
    const admitted = unique([...source.matchAll(/request\.method === '(GET|POST)'/gu)].map((match) => match[1]))
    const guarded = unique([...source.matchAll(/request\.method !== '(GET|POST)'/gu)].map((match) => match[1]))
    const methods = admitted.length > 0 ? unique([...admitted, ...guarded]) : guarded
    const providers = unique([...source.matchAll(/deps\.providers\.([A-Za-z0-9_]+)/gu)].map((match) => match[1]))
    return { constants, methods, providers, projectionRead: source.includes('runProjectionRead(') }
  }).filter((branch) => branch.constants.length > 0)
}

function extractMethodBlock(text, methodName) {
  if (typeof text !== 'string') return null
  const marker = `async ${methodName}(`
  const start = text.indexOf(marker)
  if (start < 0) return null
  const nextMethod = text.indexOf('\n    async ', start + marker.length)
  const end = nextMethod < 0 ? text.length : nextMethod
  return text.slice(start, end)
}

/**
 * Extract one arrow-function property from an object literal: `name: () => { … }`.
 *
 * `extractMethodBlock` only matches `async name(`, so the wiring objects in `main/index.ts`
 * (properties, not methods) had no extractor. ADR-0378 needs one: pinning a behaviour inside
 * `runtimeInventoryObservation` requires reading THAT property's body and nothing else.
 *
 * Brace-counting is enough here — these blocks carry no template literals with unbalanced
 * braces — and it stops at the matching close, so a later property cannot satisfy the check.
 */
function extractPropertyBlock(text, propertyName) {
  if (typeof text !== 'string') return ''
  let start = text.indexOf(`${propertyName}: `)
  if (start < 0) start = text.indexOf(`${propertyName}:()`)
  if (start < 0) return ''
  const open = text.indexOf('{', start)
  if (open < 0) return ''
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return text.slice(open, i + 1)
    }
  }
  return ''
}

function providerUsesRunCommand(compositionText, providers) {
  return providers.some((provider) => extractMethodBlock(compositionText, provider)?.includes('runCommand(') === true)
}

function providerUsesProtectedAdmission(compositionText, providers) {
  // Two protected-effect families exist (ADR-0320): the session-core helper and the matter-
  // governance helper. A route counts as admitted when its provider blocks call a helper that
  // is actually bound in this composition.
  const sessionHelperBound = compositionText.includes('function admitSessionCoreProtectedEffect(')
    && compositionText.includes('return admitProtectedEffect({')
  const matterHelperBound = compositionText.includes('function admitMatterGovernanceProtectedEffect(')
    && compositionText.includes('return admitMatterGovernanceEffect({')
  const draftHelperBound = compositionText.includes('function admitDraftCustodyProtectedEffect(')
    && compositionText.includes('return admitDraftCustodyEffect({')
  // L1-C (ADR-0351): the draft conversion precheck runs the same device-draft front ports before
  // any store operation; its presence in a provider block satisfies the admission requirement.
  const draftConversionPrecheckBound = compositionText.includes('async function precheckDraftConversion(')
  if (!sessionHelperBound && !matterHelperBound && !draftHelperBound && !draftConversionPrecheckBound) return false
  return providers.some((provider) => {
    const block = extractMethodBlock(compositionText, provider)
    if (block === null) return false
    if (sessionHelperBound && block.includes('admitSessionCoreProtectedEffect(')) return true
    if (matterHelperBound && block.includes('admitMatterGovernanceProtectedEffect(')) return true
    if (draftHelperBound && block.includes('admitDraftCustodyProtectedEffect(')) return true
    if (draftConversionPrecheckBound && block.includes('precheckDraftConversion(')) return true
    return false
  })
}

/** C14 (ADR-0546 B3): the exact source facts of the session-title rename — the provider block
 *  must run the front chain through admitSessionCorePrecheck (the plan-mode slice's shape),
 *  gate the port on the verdict, and never touch the full persistence step (Sanbao#1 wedge). */
function sessionTitleAdmissionViolations(compositionText) {
  const violations = []
  const block = extractMethodBlock(compositionText, 'renameSession')
  if (block === null) {
    violations.push('renameSession block not found')
    return violations
  }
  if (!block.includes('admitSessionCorePrecheck({')) violations.push('renameSession must call admitSessionCorePrecheck')
  if (!block.includes("operation: 'session.title.rename'")) violations.push('renameSession precheck operation must be session.title.rename')
  if (!block.includes("candidate: { kind: 'matter', matterRef: request.matterRef }")) violations.push('renameSession candidate must pair the request matterRef')
  if (!block.includes('options.sessionTitle')) violations.push('renameSession must dispatch options.sessionTitle after the precheck')
  if (block.includes('admitSessionCoreProtectedEffect(')) violations.push('renameSession must not run the full persistence chain (Sanbao#1 wedge)')
  return violations
}

function playbookAdmissionViolations(compositionText) {
  const violations = []
  if (typeof compositionText !== 'string') {
    violations.push('compositionText unavailable for playbook admission check')
    return violations
  }
  const helperIdx = compositionText.indexOf('async function precheckLocalPlaybookWrite(')
  const helperEnd = helperIdx < 0 ? -1 : compositionText.indexOf('async function precheckAuthLifecycleRoute(', helperIdx)
  const helperBlock = helperIdx < 0 || helperEnd < 0 ? null : compositionText.slice(helperIdx, helperEnd)
  if (helperBlock === null
    || !helperBlock.includes('admitSessionCorePrecheck({')
    || !helperBlock.includes('admitAuthLifecycle({')) {
    violations.push('precheckLocalPlaybookWrite must enforce both admitSessionCorePrecheck and admitAuthLifecycle (E2E-14)')
  }
  for (const [method, operation] of [
    ['savePlaybook', 'playbook.save'],
    ['updatePlaybook', 'playbook.update'],
    ['deletePlaybook', 'playbook.delete'],
  ]) {
    const block = extractMethodBlock(compositionText, method)
    if (block === null || !block.includes(`precheckLocalPlaybookWrite(options, '${operation}', request)`)) {
      violations.push(`${method} must run precheckLocalPlaybookWrite('${operation}') before store mutation`)
    }
  }
  const runBlock = extractMethodBlock(compositionText, 'runPlaybook')
  if (runBlock === null || !runBlock.includes('admitSessionCorePrecheck({') || !runBlock.includes("operation: 'playbook.run'")) {
    violations.push('runPlaybook must unconditionally call admitSessionCorePrecheck for playbook.run')
  }
  return violations
}

function editDraftCreatePrecheckViolations(compositionText) {
  const violations = []
  const block = extractMethodBlock(compositionText, 'prepareEditDraftCreate')
  if (block === null) {
    violations.push('prepareEditDraftCreate block not found')
    return violations
  }
  const precheckAt = block.indexOf('admitSessionCorePrecheck({')
  const runAt = block.indexOf('await run(request)')
  if (precheckAt < 0 || !block.includes("operation: 'edit-drafts.create'") || runAt < 0 || runAt < precheckAt) {
    violations.push('prepareEditDraftCreate must run admitSessionCorePrecheck(edit-drafts.create) before calling run(request)')
  }
  return violations
}

/** P1-T4 (ADR-0370): the exact source facts that make stop/resume admitted without a published
 *  target/registry entry. The helper must run the front authority chain before the port; the
 *  resume block must derive its cwd from the main-owned default link, never from the request. */
function sessionControlAdmissionViolations(compositionText, path) {
  const violations = []
  const method = path === '/.sage/session/stop' ? 'stopSession' : 'resumeSession'
  const operation = path === '/.sage/session/stop' ? 'session.stop' : 'session.resume'
  const port = path === '/.sage/session/stop' ? 'options.sessionStop' : 'options.sessionResume'
  const block = extractMethodBlock(compositionText, method)
  if (block === null || !block.includes('runSessionControl(')) {
    violations.push(`${method} must call runSessionControl`)
  } else {
    if (!block.includes(`'${operation}'`)) violations.push(`${method} runSessionControl operation must be ${operation}`)
    if (!block.includes(port)) violations.push(`${method} must pass ${port}`)
    if (!block.includes("unknown: 'protected-effect-outcome-unknown'")) {
      violations.push(`${method} unsettled outcome must use protected-effect-outcome-unknown`)
    }
  }
  const helperStart = compositionText.indexOf('async function runSessionControl(')
  const helperEnd = helperStart < 0 ? -1 : compositionText.indexOf('\n}\n', helperStart)
  const helper = helperStart < 0 || helperEnd < 0 ? '' : compositionText.slice(helperStart, helperEnd + 3)
  if (!helper.includes('admitSessionCorePrecheck({')) {
    violations.push('runSessionControl must call admitSessionCorePrecheck')
  }
  if (!helper.includes("precheck.state !== 'allowed'")) {
    violations.push('runSessionControl must gate the port on the precheck verdict')
  }
  if (!helper.includes('return await run()')) {
    violations.push('runSessionControl must dispatch the port after the precheck')
  }
  if (path === '/.sage/session/resume' && (block === null || !block.includes('options.matterLinks?.()'))) {
    violations.push('resumeSession workspace root must come from options.matterLinks')
  }
  if (path === '/.sage/session/resume' && block !== null && block.includes('workspaceRoot: request.workspaceRoot')) {
    violations.push('resumeSession must not pass renderer workspaceRoot as cwd')
  }
  return violations
}

function matterLinkAdmissionViolations(input) {
  const block = extractMethodBlock(input.compositionText, 'linkWorkspace')
  const violations = []
  if (block === null || !block.includes('await options.admitMatterLink?.(request)')
    || block.includes('matterLinkApply')) violations.push('linkWorkspace must use main-owned admission without a raw store fallback')
  if (!input.mainAppServiceText.includes('admitMatterLink: createMatterLinkAdmission({')
    || !input.mainAppServiceText.includes('readIdentitySession: () => options.vault.identitySession()')
    || !input.mainAppServiceText.includes('readFrame: options.framePolicySnapshot')
    || !input.mainAppServiceText.includes('authorizeAction: (operation) =>')) {
    violations.push('matter link main assembly must bind caller, session, frame and exact action authorization')
  }
  if (!input.mainIndexText.includes('matterLinkAdmission: {')
    || !input.mainIndexText.includes('authorizeMatterRead: ({ sessionRef, matterRef }) =>')
    || !input.mainIndexText.includes('matterRehydrate.resolveCurrent(matterRef)')
    || !input.mainIndexText.includes('readWorkspaces: foldWorkspaces')
    || input.mainIndexText.includes("'session:anonymous'")) {
    violations.push('matter link must use independent read grant, formal matter and fresh workspace fold')
  }
  if (!input.matterLinkAdmissionText?.includes('export function createMatterLinkAdmission(')
    || !input.matterLinkAdmissionText.includes('const liveReadGrant = liveSession === null ? undefined : ports.authorizeMatterRead(')
    || !input.matterLinkAdmissionText.includes('const liveActionGrant = ports.authorizeAction(operation)')
    || !input.matterLinkAdmissionText.includes("liveActionGrant?.state !== 'allowed' || liveActionGrant.actorRef !== fresh.actorRef")
    || !input.matterLinkAdmissionText.includes('const written = ports.write({')
    || !input.matterLinkAdmissionText.includes('links: written.links.filter((entry) => entry.matterRef === request.matterRef)')
    || !input.matterLinkAdmissionText.includes('trail: written.trail.filter((entry) => entry.matterRef === request.matterRef)')) {
    violations.push('matter link admission must recheck authority and scope its receipt before answering')
  }
  return violations
}

/**
 * ADR-0389: the side-chat commands name their subject, so the gate pins the resolver's own
 * contract rather than the older "there is no resolver" fact. Three things must hold:
 *
 *   1. send/read/return pass a `side-chat` candidate carrying the request's own id — going back
 *      to `active-session` would silently restore the cross-matter hole.
 *   2. main's candidate port resolves that id against the Sage-owned store and pairs the owner
 *      with the matter the kernel already bound.
 *   3. main injects that resolver; an unassembled port would fail closed but also go unnoticed.
 */
function sideChatAdmissionViolations({ compositionText, mainAppServiceText, mainIndexText, path }) {
  const violations = []
  for (const [method, operation] of [
    ['sendSideChat', 'session.side-chat.send'],
    ['readSideChat', 'session.side-chat.read'],
    ['returnSideChat', 'session.side-chat.return'],
  ]) {
    const block = extractMethodBlock(compositionText, method)
    if (block === null) {
      violations.push(`${method} method is missing`)
      continue
    }
    if (!block.includes('await admitSessionCoreProtectedEffect(')) {
      violations.push(`${method} must call admitSessionCoreProtectedEffect`)
      continue
    }
    if (!block.includes(`'${operation}'`)) {
      violations.push(`${method} admission operation must be ${operation}`)
    }
    if (!block.includes("{ kind: 'side-chat', sideChatId: request.sideChatId }")) {
      violations.push(`${method} admission candidate must be the request sideChatId`)
    }
    if (block.includes("{ kind: 'active-session' }")) {
      violations.push(`${method} must not fall back to the ownerless active-session candidate`)
    }
  }
  const createBlock = extractMethodBlock(compositionText, 'createSideChat')
  if (createBlock === null) violations.push('createSideChat method is missing')
  else if (!createBlock.includes("{ kind: 'matter', matterRef: request.matterRef }")) {
    violations.push('createSideChat admission candidate must be the request matterRef')
  }
  if (mainAppServiceText !== null) {
    const port = extractMethodBlock(mainAppServiceText, 'candidatePort')
    const portText = port ?? mainAppServiceText
    if (!portText.includes("candidate.kind === 'side-chat'")) {
      violations.push("main's candidate port must answer the side-chat candidate kind")
    }
    if (!/owned !== undefined\s*&& owned\.matterRef === context\.matterRef/u.test(portText)) {
      violations.push("main's side-chat resolver must pair the stored owner with the bound matter")
    }
  } else {
    violations.push(`${path}: main app-service source cannot be read, so the resolver cannot be verified`)
  }
  if (mainIndexText !== null) {
    if (!mainIndexText.includes('sideChatScope: sideChats.scopeOf,')) {
      violations.push('main must inject sideChatScope from the side-chat store')
    }
  } else {
    violations.push(`${path}: main index source cannot be read, so the resolver wiring cannot be verified`)
  }
  return violations
}

function attachmentUploadProtectedAdmissionViolations(compositionText) {
  const block = extractMethodBlock(compositionText, 'uploadAttachment')
  if (block === null) return ['uploadAttachment method is missing']

  const violations = []
  const callMarker = 'const admission = await admitSessionCoreProtectedEffect('
  const callStart = block.indexOf(callMarker)
  if (callStart < 0) {
    violations.push('uploadAttachment must call admitSessionCoreProtectedEffect')
  } else {
    const callEnd = block.indexOf('\n      )', callStart)
    if (callEnd < 0) {
      violations.push('uploadAttachment admission call boundary cannot be verified')
    } else {
      const call = block.slice(callStart, callEnd + '\n      )'.length)
      if (!call.includes("'session.attachment.upload'")) {
        violations.push('uploadAttachment admission operation must be session.attachment.upload')
      }
      if (!call.includes("{ kind: 'matter', matterRef: request.matterRef }")) {
        violations.push('uploadAttachment admission candidate must be request matterRef')
      }
      if (!call.includes('{ itemId: request.itemId }')) {
        violations.push('uploadAttachment admission payload must contain only request itemId')
      }
      const exactBinding = /const admission = await admitSessionCoreProtectedEffect\(\s*options,\s*'session\.attachment\.upload',\s*\{ kind: 'matter', matterRef: request\.matterRef \},\s*\{ itemId: request\.itemId \},\s*\)/u
      if (!exactBinding.test(call)) {
        violations.push('uploadAttachment admission helper, operation, matter candidate, and itemId payload must be one exact call')
      }
      if (/\bworkspaceRoot\b/u.test(call)) {
        violations.push('uploadAttachment must not place renderer workspaceRoot in the protected intent')
      }
    }
  }
  const uploadRefs = (block.match(/options\.attachmentsUpload/gu) ?? []).length
  if (uploadRefs > 1 || (uploadRefs === 1 && !block.includes("const run = options.attachmentsUpload\n      if (run !== undefined) {\n        const precheck = await admitSessionCorePrecheck("))) {
    violations.push('uploadAttachment must not retain an options.attachmentsUpload raw-provider fallback')
  }
  if (!block.includes('protectedEffectFailureCode(admission)')) {
    violations.push('uploadAttachment must derive its unavailable-first outcome from admission')
  }
  return violations
}

function attachmentCancelProtectedAdmissionViolations(compositionText) {
  const block = extractMethodBlock(compositionText, 'cancelAttachment')
  if (block === null) return ['cancelAttachment method is missing']

  const violations = []
  const callMarker = 'const admission = await admitSessionCoreProtectedEffect('
  const callStart = block.indexOf(callMarker)
  if (callStart < 0) {
    violations.push('cancelAttachment must call admitSessionCoreProtectedEffect')
  } else {
    const callEnd = block.indexOf('\n      )', callStart)
    if (callEnd < 0) {
      violations.push('cancelAttachment admission call boundary cannot be verified')
    } else {
      const call = block.slice(callStart, callEnd + '\n      )'.length)
      if (!call.includes("'session.attachment.cancel'")) {
        violations.push('cancelAttachment admission operation must be session.attachment.cancel')
      }
      if (!call.includes("{ kind: 'active-session' }")) {
        violations.push('cancelAttachment admission candidate must be active-session')
      }
      if (!/\{\s*itemId:\s*request\.itemId\s*\}/u.test(call)) {
        violations.push('cancelAttachment admission payload must contain only request itemId')
      }
      const exactBinding = /const admission = await admitSessionCoreProtectedEffect\(\s*options,\s*'session\.attachment\.cancel',\s*\{ kind: 'active-session' \},\s*\{ itemId: request\.itemId \},\s*\)/u
      if (!exactBinding.test(call)) {
        violations.push('cancelAttachment admission helper, operation, active-session candidate, and itemId payload must be one exact call')
      }
    }
  }
  const cancelRefs = (block.match(/options\.attachmentsCancel/gu) ?? []).length
  if (cancelRefs > 1 || (cancelRefs === 1 && !block.includes("const run = options.attachmentsCancel\n      if (run !== undefined) {\n        const precheck = await admitSessionCorePrecheck("))) {
    violations.push('cancelAttachment must not retain an options.attachmentsCancel raw-provider fallback')
  }
  if (!block.includes('protectedEffectFailureCode(admission)')) {
    violations.push('cancelAttachment must derive its unavailable-first outcome from admission')
  }
  return violations
}

function providerUsesContextSelection(compositionText, providers) {
  return providers.some((provider) =>
    provider === 'selectActiveMatter'
    && extractMethodBlock(compositionText, provider)?.includes('options.selectActiveMatter') === true)
}

function editDraftCreateSourceViolations({ routeSkeletonText, mainAppServiceText, mainIndexText, compositionText }) {
  const violations = []
  const routeStart = typeof routeSkeletonText === 'string'
    ? routeSkeletonText.indexOf("if (url.pathname === SAGE_EDIT_DRAFTS_CREATE_PATH)")
    : -1
  const routeEnd = routeStart < 0 ? -1 : routeSkeletonText.indexOf("if (url.pathname === SAGE_EDIT_DRAFTS_UPDATE_PATH)", routeStart)
  const routeBlock = routeStart < 0 || routeEnd < 0 ? null : routeSkeletonText.slice(routeStart, routeEnd)
  if (routeBlock === null) {
    violations.push('edit-drafts/create source-read route block is missing')
  } else {
    if (!routeBlock.includes("'edit-drafts.create'")) violations.push('edit-drafts/create must use operation edit-drafts.create')
    if (!routeBlock.includes("{ kind: 'opaque', resource: 'file-reference', id: create.referenceId }")) {
      violations.push('edit-drafts/create candidate must be the opaque file-reference id')
    }
    if (!routeBlock.includes('matterRef: scope.matterRef')) {
      violations.push('edit-drafts/create provider matterRef must come from the admitted scope')
    }
    if (!routeBlock.includes('prepareEditDraftCreate(')) {
      violations.push('edit-drafts/create must invoke the preparation provider')
    }
    if (!routeBlock.includes('runProjectionRead(')) violations.push('edit-drafts/create must enter projection-read admission')
    if (routeBlock.includes('parsed as { referenceId: string, matterRef: string }')) {
      violations.push('edit-drafts/create must not accept renderer matterRef')
    }
  }

  const parserStart = typeof routeSkeletonText === 'string'
    ? routeSkeletonText.indexOf('function parseEditDraftRequest(')
    : -1
  const parserEnd = parserStart < 0 ? -1 : routeSkeletonText.indexOf('\n/** Ticket 028:', parserStart)
  const parserBlock = parserStart < 0 || parserEnd < 0 ? null : routeSkeletonText.slice(parserStart, parserEnd)
  if (parserBlock === null) {
    violations.push('edit-drafts/create parser source block is missing')
  } else {
    const createStart = parserBlock.indexOf("if (pathname.endsWith('/create'))")
    const createEnd = createStart < 0 ? -1 : parserBlock.indexOf("if (pathname.endsWith('/update'))", createStart)
    const createParser = createStart < 0 || createEnd < 0 ? '' : parserBlock.slice(createStart, createEnd)
    if (!createParser.includes('keys.length !== 1')) violations.push('edit-drafts/create parser must accept exactly one key')
    if (!createParser.includes('boundedRef(record.referenceId)')) violations.push('edit-drafts/create parser must validate referenceId')
    if (createParser.includes('record.matterRef')) violations.push('edit-drafts/create parser must not read renderer matterRef')
  }

  const runnerStart = typeof mainAppServiceText === 'string'
    ? mainAppServiceText.indexOf('function createProjectionReadRunner(')
    : -1
  const runnerEnd = runnerStart < 0 ? -1 : mainAppServiceText.indexOf('\n/** T02:', runnerStart)
  const runnerBlock = runnerStart < 0 || runnerEnd < 0 ? null : mainAppServiceText.slice(runnerStart, runnerEnd)
  if (runnerBlock === null) {
    violations.push('projection-read runner source block is missing')
  } else {
    if (!runnerBlock.includes("candidate.resource === 'file-reference'")) violations.push('file-reference resolver is missing')
    if (!runnerBlock.includes('reference.matterRef === scope.matterRef')) violations.push('file-reference resolver must bind matterRef to scope')
    if (!runnerBlock.includes('reference.workspaceRoot === scope.trustedWorkspaceRoot')) {
      violations.push('file-reference resolver must bind workspaceRoot to trusted scope')
    }
    if (!/return reference !== undefined\s*&& reference\.matterRef === scope\.matterRef\s*&& reference\.workspaceRoot === scope\.trustedWorkspaceRoot\s*\?/u.test(runnerBlock)) {
      violations.push('file-reference scope checks must be conjunctive')
    }
    if (!runnerBlock.includes("intent.operation === 'edit-drafts.create' && isPreparedEditDraftResponse(value)")) {
      violations.push('only edit-drafts.create may admit a preparation')
    }
    // The edit-draft opaque resolver exists, so the old blanket "edit-draft stays blocked"
    // marker is gone. What replaces it pins the resolver's own contract, on the same terms as
    // the file-reference one beside it: bound to the fresh scope, conjunctive, and
    // non-enumerating for anything that does not match.
    if (!runnerBlock.includes("candidate.resource === 'edit-draft'")) violations.push('edit-draft resolver is missing')
    if (!runnerBlock.includes('owned.matterRef === scope.matterRef')) violations.push('edit-draft resolver must bind matterRef to scope')
    if (!runnerBlock.includes('owned.workspaceRoot === scope.trustedWorkspaceRoot')) {
      violations.push('edit-draft resolver must bind workspaceRoot to trusted scope')
    }
    if (!/return owned !== undefined\s*&& owned\.matterRef === scope\.matterRef\s*&& owned\.workspaceRoot === scope\.trustedWorkspaceRoot\s*\?/u.test(runnerBlock)) {
      violations.push('edit-draft scope checks must be conjunctive')
    }
    // ADR-0403: the artifact opaque resolver now EXISTS, exactly like the edit-draft one above, so
    // the old blanket "artifact stays blocked" marker is gone by design. This branch going red on
    // that marker was the gate doing its job: it refuses to let a resource gain a resolver while the
    // registry still claims it has none. What replaces the marker pins the resolver's own contract
    // on the same terms as its two neighbours — bound to the fresh scope, conjunctive, and
    // non-enumerating for anything that does not match. current-artifact stays blocked.
    if (!runnerBlock.includes("candidate.resource === 'artifact'")) violations.push('artifact resolver is missing')
    if (!runnerBlock.includes('owned.matterRef === scope.matterRef')) violations.push('artifact resolver must bind matterRef to scope')
    if (!runnerBlock.includes('owned.workspaceRoot === scope.trustedWorkspaceRoot')) {
      violations.push('artifact resolver must bind workspaceRoot to trusted scope')
    }
    if (!/return owned !== undefined\s*&& owned\.matterRef === scope\.matterRef\s*&& owned\.workspaceRoot === scope\.trustedWorkspaceRoot\s*\?/u.test(runnerBlock)) {
      violations.push('artifact scope checks must be conjunctive')
    }
    if (!runnerBlock.includes("candidate.resource === 'current-artifact'")) violations.push('current-artifact resolver is missing')
    if (!runnerBlock.includes('current.matterRef === scope.matterRef')) violations.push('current-artifact resolver must bind matterRef to scope')
    if (!runnerBlock.includes('current.workspaceRoot === scope.trustedWorkspaceRoot')) {
      violations.push('current-artifact resolver must bind workspaceRoot to trusted scope')
    }
    if (!/return current !== undefined\s*&& current\.matterRef === scope\.matterRef\s*&& current\.workspaceRoot === scope\.trustedWorkspaceRoot\s*\?/u.test(runnerBlock)) {
      violations.push('current-artifact scope checks must be conjunctive')
    }
    const admissionAt = runnerBlock.indexOf('const result = await admitProjectionRead<ProjectionReadCandidate, ProjectionReadValue>({')
    const acceptedAt = runnerBlock.indexOf("if (result.state !== 'read') return result")
    const commitAt = runnerBlock.indexOf('return { ...result, value: result.value.commit() }')
    if (admissionAt < 0 || acceptedAt < admissionAt || commitAt < acceptedAt) {
      violations.push('edit-draft commit must await successful read admission')
    }
    const recheckAt = runnerBlock.indexOf("const state = readScope === undefined ? 'unavailable' : matchesProjectionReadScope(options, readScope)")
    const commitBoundary = recheckAt < 0 || commitAt < 0 ? '' : runnerBlock.slice(recheckAt, commitAt)
    if (recheckAt < acceptedAt || !commitBoundary.includes("if (state === 'unavailable') {")
      || !commitBoundary.includes("if (state === 'stale') {")
      || !commitBoundary.includes("return { state, code: 'projection-read-unavailable'")
      || !commitBoundary.includes("return { state, code: 'projection-read-stale'")) {
      violations.push('edit-draft commit must synchronously recheck scope')
    }
    if (commitAt < 0 || /\bawait\b/u.test(commitBoundary)
      || [...runnerBlock.matchAll(/\.commit\(/gu)].length !== 1) {
      violations.push('edit-draft commit must remain synchronous')
    }
    if (!runnerBlock.includes("candidate.collection === 'state'")) violations.push('state collection source fact is missing')
    if (!runnerBlock.includes(": { state: 'unavailable' as const }")) violations.push('unresolved collections and opaque resources must remain unavailable')
  }

  const compositionBlock = typeof compositionText === 'string'
    ? extractMethodBlock(compositionText, 'prepareEditDraftCreate')
    : null
  if (compositionBlock === null
    || !compositionBlock.includes('const run = options.editDraftPrepareCreate')
    || !compositionBlock.includes("return { kind: 'edit-draft-create', commit: () => serviceJson(preparation.commit(), 200) }")
    || [...compositionBlock.matchAll(/preparation\.commit\(/gu)].length !== 1) {
    violations.push('composition must defer edit-draft commit')
  }
  if (typeof mainIndexText !== 'string' || !mainIndexText.includes('editDraftPrepareCreate: editDrafts.prepareCreate,')) {
    violations.push('index must wire the preparation-only edit-draft port')
  }
  if (typeof mainAppServiceText !== 'string'
    || !mainAppServiceText.includes('...(options.editDraftPrepareCreate === undefined ? {} : { editDraftPrepareCreate: options.editDraftPrepareCreate }),')) {
    violations.push('app-service must merge the preparation-only edit-draft port')
  }
  if (typeof mainIndexText !== 'string'
    || !/createFileReference:[\s\S]*?fileReferences\.create\(\{\s*\.\.\.request,\s*matterRef: scopedMatterRef\(\),\s*\}\)/u.test(mainIndexText)) {
    violations.push('file-reference creation must bind the admitted matter')
  }
  if (typeof mainIndexText !== 'string'
    || !mainIndexText.includes('currentArtifactScope: () => artifactPreview.failedScope(),')) {
    violations.push('index must wire currentArtifactScope to artifactPreview.failedScope()')
  }
  return violations
}

function matterCustodyViolations(input) {
  const violations = []
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const appServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''
  const custodyText = typeof input?.matterCustodyText === 'string' ? input.matterCustodyText : ''
  if (indexText === '' || appServiceText === '' || custodyText === '') {
    violations.push('custody wiring source facts are unavailable')
    return violations
  }
  // The home-page creation branch gains its real custodian (T04); the honest placeholder query
  // must not come back into the composition root.
  if (!indexText.includes('const matterCustody = createMatterCustody({ sagePaths: paths })')) {
    violations.push('index must construct the custody provider from the Sage paths')
  }
  if (!indexText.includes('createMatter: (request) => matterCustody.createMatter(request)')) {
    violations.push('index must wire createMatter to the custody provider')
  }
  if (!indexText.includes('reconcileDraftCreation: (request: { readonly draftId: string, readonly correlation: string }) => matterCustody.reconcileCreation(request)')) {
    violations.push('index must wire reconcileDraftCreation to the custody query')
  }
  if (indexText.includes('custodian-query-unavailable')) {
    violations.push('the placeholder custodian query must not return to index')
  }
  if (!appServiceText.includes('...(options.createMatter === undefined ? {} : { createMatter: options.createMatter }),')) {
    violations.push('app-service must merge createMatter only when explicitly provided')
  }
  // The custodian appends the first stream only, idempotent per attempt, and a receipt exists
  // only when the store proved the commit.
  if (!custodyText.includes("expectedVersion: { kind: 'not-exists' }")) {
    violations.push('custody must create only non-existent streams')
  }
  if (!custodyText.includes('appendId: `draft-conversion:${request.correlation}`')) {
    violations.push('custody must key its append idempotency on the attempt correlation')
  }
  if (!custodyText.includes('const matterId = `matter:${request.correlation}`')) {
    violations.push('custody must derive the formal identity from the service-issued correlation')
  }
  if (!custodyText.includes("case 'commit-unknown':") || !custodyText.includes('return { unknown: true }')) {
    violations.push('commit-unknown must answer outcome-unknown, never a receipt')
  }
  if (!custodyText.includes("state: 'unknown', code: 'custodian-query-unavailable'")) {
    violations.push('an unobservable custodian query must stay unknown')
  }
  if ((custodyText.match(/publicStoreFailure\(error\)/gu) ?? []).length < 3) {
    violations.push('matter-custody.ts must map BusinessMatterEventStoreError through publicStoreFailure on both open and append (ADR-0424)')
  }
  return violations
}

function sessionCoreIdentityViolations(input) {
  const violations = []
  const appServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''
  const tableText = typeof input?.actionAuthorityTableText === 'string' ? input.actionAuthorityTableText : ''
  const identityText = typeof input?.sessionCoreIdentityText === 'string' ? input.sessionCoreIdentityText : ''
  if (appServiceText === '' || tableText === '' || identityText === '') {
    violations.push('session-core identity source facts are unavailable')
    return violations
  }
  // The step is wired only behind the instance-authority option: ungating it would evaluate
  // policy for instances that never provisioned one.
  const gatedMerge = [
    'const identityPolicyPort = options.authority === undefined',
    '    ? undefined',
    '    : createSessionCoreIdentityPort({ vault: options.vault, authority: options.authority })',
  ].join('\n')
  if (!appServiceText.includes(gatedMerge)) {
    violations.push('session-core identity step must be wired only behind the instance authority option')
  }
  if (!tableText.includes("'session.send': Object.freeze({")) {
    violations.push('session.send must be registered in the action authority table')
  }
  if (!tableText.includes("actionScope: 'session.prompt'")) {
    violations.push('session.send action scope must stay session.prompt')
  }
  if (!identityText.includes('if (ACTION_AUTHORITY_TABLE[intent.operation] === undefined) return { state: \'unavailable\' }')) {
    violations.push('an unregistered session-family operation must answer not-ready before any policy read')
  }
  if (!identityText.includes("if (resolution.kind !== 'authorized') return { state: 'denied' }")) {
    violations.push('a non-authorized resolution must map to a denial')
  }
  if (!identityText.includes('const assembled = assembleSessionCoreAuthorizationRequest({')
    || !identityText.includes('const resolution = runtime.resolve(assembled.request)')) {
    violations.push('the session-core assembly and kernel resolve must stay wired')
  }
  return violations
}

function runtimeInventoryRegistryViolations(input) {
  const violations = []
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const providerText = typeof input?.capabilityRegistryProviderText === 'string' ? input.capabilityRegistryProviderText : ''
  const bundleText = typeof input?.publicationBundleText === 'string' ? input.publicationBundleText : ''
  if (indexText === '' || providerText === '' || bundleText === '') {
    violations.push('runtime inventory registry sources are unavailable')
    return violations
  }
  // C2D.2A + ADR-0285: the bundled provider must stay wired into the inventory composition, the
  // default body stays the empty internal set, and a non-empty published snapshot only ever
  // arrives through the loader with the seal round trip proven — never as an edited constant.
  if (!indexText.includes('const capabilityRegistryPublication = loadSessionPromptCapabilityRegistry()')
    || !indexText.includes('capabilityRegistryPublication.ok ? capabilityRegistryPublication.snapshotBody : undefined')) {
    violations.push('index must load the published registry snapshot and pass its body to the bundled factory')
  }
  if (!bundleText.includes('loadSessionPromptCapabilityRegistry')
    || !bundleText.includes('parseCapabilityRegistrySnapshot(file.value)')
    || !bundleText.includes('resealed.value.snapshotId !== snapshot.snapshotId')) {
    violations.push('the registry publication loader must kernel-parse and prove the seal round trip')
  }
  if (!indexText.includes('registry: { read: () => bundledRegistry.read() },')) {
    violations.push('index must wire the bundled registry into the runtime inventory provider')
  }
  // The provider seals through the kernel and fails closed; the bundled default body stays the
  // empty internal set (non-empty entries arrive only as new published snapshots).
  if (!providerText.includes('sealCapabilityRegistrySnapshot(snapshotBody)')) {
    violations.push('the bundled registry provider must seal through the kernel')
  }
  if (!providerText.includes('if (!sealed.ok) throw new Error')) {
    violations.push('an unsealable bundled registry must fail closed on read')
  }
  if (!providerText.includes('entries: Object.freeze([] as CapabilityRegistryEntryBodyV1[])')) {
    violations.push('the bundled first snapshot must stay the empty internal set')
  }
  return violations
}

function sessionPromptPublicationViolations(input) {
  const violations = []
  const text = typeof input?.sessionPromptPublicationText === 'string' ? input.sessionPromptPublicationText : ''
  if (text === '') {
    violations.push('session-prompt publication source is unavailable')
    return violations
  }
  // The owner rulings (2026-10-10) ship verbatim; drift here changes what was approved.
  if (!text.includes("statement: '实例操作员（role:owner）可发起 session.prompt。',")) {
    violations.push('the permission policy statement must stay the owner-approved text')
  }
  if (!text.includes("statement: '消息文本可发送至用户配置的模型提供方；产物与记录留存本机 Sage 数据根。',")) {
    violations.push('the data-boundary policy statement must stay the owner-approved text')
  }
  if (!text.includes("requirementId: 'requirement:sage-session-prompt',")
    || !text.includes("requirementVersion: '1.0.0',")) {
    violations.push('the first requirement identity and version must stay the approved plan')
  }
  if (!text.includes("Object.freeze({ actionScope: 'session.prompt', effectClass: 'external-write' as const, requiresDecision: false }),")) {
    violations.push('the first action requirement must stay the approved session.prompt tuple')
  }
  if (!text.includes("decisionId: 'decision:sage-t05-first-session-prompt',")
    || !text.includes("ownerId: 'owner:sage-product',")) {
    violations.push('the first publication decision must stay the owner decision')
  }
  if (!text.includes('sealCandidateTargetRequirement(candidate, SESSION_PROMPT_PUBLICATION_DECISION)')) {
    violations.push('the publication must seal through the candidate line and the kernel')
  }
  return violations
}

function sessionPromptTargetViolations(input) {
  const violations = []
  const appServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const targetText = typeof input?.sessionPromptTargetText === 'string' ? input.sessionPromptTargetText : ''
  const bundleText = typeof input?.publicationBundleText === 'string' ? input.publicationBundleText : ''
  if (appServiceText === '' || indexText === '' || targetText === '' || bundleText === '') {
    violations.push('session-prompt target sources are unavailable')
    return violations
  }
  // T05-mid (ADR-0282): the real target step is wired only when BOTH the instance authority and
  // the startup-loaded requirement bundle exist; every provider failure collapses to unavailable.
  if (!appServiceText.includes('options.authority === undefined || options.requirementBundle === undefined')
    || !appServiceText.includes('createSessionPromptTargetPort({')
    || !appServiceText.includes('{ resolveTarget: targetPort }')) {
    violations.push('the real target step must be wired only behind the requirement-bundle option')
  }
  if (!indexText.includes('const requirementBundle = loadSessionPromptRequirementBundle()')) {
    violations.push('index must load the requirement bundle once at startup')
  }
  if (!targetText.includes('ACTION_AUTHORITY_TABLE[intent.operation]')
    || !targetText.includes('createBundledCompatibilityTargetProvider')) {
    violations.push('the target port must resolve the registered action scope through the bundled C2.2T provider')
  }
  if (!targetText.includes('declaring.length === 1')) {
    violations.push('an ambiguous published requirement must answer unavailable, never a guess')
  }
  if (!targetText.includes('target:${resolved.snapshotId}:${resolved.requirement.requirementDigest}')) {
    violations.push('the target ref must bind the snapshot id and requirement digest')
  }
  if (targetText.includes("'denied'")) {
    violations.push('a missing or failing target must map to unavailable, never a policy denial')
  }
  if (!bundleText.includes('parseCompatibilityTargetRequirementSnapshot(')) {
    violations.push('the bundle loader must validate through the C2.2T kernel parse')
  }
  return violations
}

function sessionCoreCompatibilityViolations(input) {
  const violations = []
  const appServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const compatibilityText = typeof input?.sessionPromptCompatibilityText === 'string' ? input.sessionPromptCompatibilityText : ''
  const bundleText = typeof input?.publicationBundleText === 'string' ? input.publicationBundleText : ''
  if (appServiceText === '' || indexText === '' || compatibilityText === '' || bundleText === '') {
    violations.push('session-prompt compatibility sources are unavailable')
    return violations
  }
  // T05-mid step 6 (ADR-0284): the real compatibility step is wired only when every main-owned
  // input exists (matrix publication + observation + revision digest + requirement + authority).
  if (!appServiceText.includes('resolveCompatibility: createSessionPromptCompatibilityPort({')
    || !appServiceText.includes('options.revisionDigest === undefined')
    || !appServiceText.includes('options.compatibilityPublication === undefined')
    || !appServiceText.includes('options.runtimeInventoryObservation === undefined')
    || !appServiceText.includes('options.revisionDigest === undefined')) {
    violations.push('the compatibility step must be wired only behind all main-owned inputs')
  }
  if (!indexText.includes('const compatibilityPublication = loadSessionPromptCompatibilityPublication()')
    || !indexText.includes('runtimeInventoryObservation:')
    || !indexText.includes('createRevisionDigestReader(')) {
    violations.push('index must load the matrix publication and expose the observation and revision-digest surfaces')
  }
  if (!compatibilityText.includes('resolveCompatibilityV2(')
    || !compatibilityText.includes('toCompatibilityMatrixV2ProviderResult(')
    || !compatibilityText.includes('computeTargetEvidenceDigestV2(')) {
    violations.push('the compatibility port must compose the exact V2 resolve input through the kernel adapters')
  }
  if (!compatibilityText.includes('const evaluatedAt = observation.evidence.observedAt')) {
    violations.push('compatibility must evaluate at the last trusted observation instant (ADR-0284)')
  }
  if ((compatibilityText.match(/state: 'denied'/gu) ?? []).length !== 1
    || !compatibilityText.includes("resolved.outcome === 'requires-new-revision') return { state: 'denied' }")) {
    violations.push('only a published requires-new-revision rule may deny; everything else answers unavailable')
  }
  if (!bundleText.includes('loadSessionPromptCompatibilityPublication')
    || !bundleText.includes('createBundledCompatibilityMatrixProviderV2(')) {
    violations.push('the publication loader must kernel-parse and assemble the bundled matrix provider')
  }
  if (!compatibilityText.includes('const code = matterStoreFailureOf(error)')
    || !indexText.includes('if (revisionDigestOpenError !== undefined) throw revisionDigestOpenError')) {
    violations.push('session-prompt-compatibility.ts and revisionDigestFor must preserve BusinessMatterEventStoreError named causes (ADR-0424 D3)')
  }
  return violations
}

function sessionPromptDispatchViolations(input) {
  const violations = []
  const appServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''
  const admissionText = typeof input?.protectedEffectAdmissionText === 'string' ? input.protectedEffectAdmissionText : ''
  const compositionText = typeof input?.compositionText === 'string' ? input.compositionText : ''
  const dispatchText = typeof input?.sessionPromptDispatchText === 'string' ? input.sessionPromptDispatchText : ''
  const recorderText = typeof input?.sessionDispatchUnknownText === 'string' ? input.sessionDispatchUnknownText : ''
  const closeText = typeof input?.sessionControlCloseText === 'string' ? input.sessionControlCloseText : ''
  const matterText = typeof input?.matterGovernanceAdmissionText === 'string' ? input.matterGovernanceAdmissionText : ''
  if (appServiceText === '' || admissionText === '' || compositionText === '' || dispatchText === '' || recorderText === '' || closeText === '' || matterText === '') {
    violations.push('session-prompt dispatch sources are unavailable')
    return violations
  }
  // T05-mid step 10 (ADR-0289): dispatch is wired only when the channel port and every
  // re-verification input exist.
  if (!appServiceText.includes('dispatch: createSessionPromptDispatchPort({')
    || !appServiceText.includes('|| options.matterLinks === undefined')
    || !appServiceText.includes('|| options.sessionPromptAttempts === undefined\n      || options.authority === undefined')) {
    violations.push('the dispatch step must be wired only behind the channel and every re-verification input')
  }
  // ADR-0296 D4: the durable unknown marker is a separate main-owned recorder over the same
  // store handle — dispatch itself still writes no closure events inline.
  if (!appServiceText.includes('recordDispatchUnknown: createSessionDispatchUnknownRecorder({')
    || !appServiceText.includes('attempts: options.sessionPromptAttempts,')) {
    violations.push('the unknown marker recorder must be wired from the same store handle')
  }
  // The admitted evidence must survive the admission seam; dropping it fails every real send
  // closed at persistence (the ADR-0288 defect the step-10 end-to-end spec caught).
  if (!admissionText.includes('...(compatibilityStep.value.evidence === undefined ? {} : { evidence: compatibilityStep.value.evidence }),')) {
    violations.push('the admitted evidence must survive the admission seam')
  }
  // The kernel keeps receipt detail, determinate refusal, pre-call refusal and the unknown apart.
  if (!admissionText.includes('|| (dispatchResult.detail !== undefined && !isSessionCoreDispatchDetail(dispatchResult.detail))')) {
    violations.push('a malformed receipt detail must be the conservative unknown')
  }
  if (!admissionText.includes("dispatchResult.state === 'refused' && isRef(dispatchResult.code)")) {
    violations.push('a determinate channel refusal must surface with its own code')
  }
  if (!admissionText.includes("if (isRecord(dispatchResult) && dispatchResult.state === 'not-dispatched') {")) {
    violations.push('a pre-call refusal must stay retryable, never outcome-unknown')
  }
  // The route maps the receipt detail to the caller-facing outcome.
  if (!compositionText.includes("admission.detail?.kind === 'session-send-accepted'")
    || !compositionText.includes("admission.detail?.kind === 'session-send-deferred'")
    || !compositionText.includes(": { state: 'refused', code: 'protected-effect-outcome-unknown' }")) {
    violations.push('the route must map the receipt detail to the channel outcome')
  }
  // The dispatch port: verify first, re-run the cheap real ports, compare refs, call last.
  if (!dispatchText.includes('verifyAdmittedFactsStillHold(options,')) {
    violations.push('the dispatch step must re-verify through the shared step-9/10 helper')
  }
  if (!dispatchText.includes('reTarget.value.targetRef !== target.targetRef')
    || !dispatchText.includes('reRegistry.value.mappingRef !== registry.mappingRef')
    || !dispatchText.includes('rePreflight.value.preflightRef !== admittedPreflight.preflightRef')) {
    violations.push('the dispatch step must re-run the cheap real ports and require ref equality')
  }
  const verifyIndex = dispatchText.indexOf('verifyAdmittedFactsStillHold')
  const callIndex = dispatchText.indexOf('options.sessionSend({')
  if (verifyIndex < 0 || callIndex < 0 || verifyIndex > callIndex) {
    violations.push('the channel call must happen only after the re-verification')
  }
  if (!dispatchText.includes('receipt:session-send:${outcome.requestId}')
    || !dispatchText.includes("return { state: 'refused', code: outcome.code }")) {
    violations.push('the channel outcomes must normalize to receipt detail or a determinate refusal')
  }
  if (dispatchText.includes('startAttempt(') || dispatchText.includes('recordReceipt(')) {
    violations.push('dispatch must not start another attempt or invent a receipt event')
  }
  if (!dispatchText.includes('failAttempt(read.matter, {')
    || !dispatchText.includes('appendId: `session-send-failed:${attemptId}`')
    || !dispatchText.includes("if (append.kind !== 'appended' && append.kind !== 'replayed') return answerUnknown")) {
    violations.push('a deterministic refused send must close the persisted attempt before answering')
  }
  // ADR-0296 D4/D5: the request id derives from the attempt identity (one identity, no second
  // mint), and the unknown is marked durably before it is answered.
  if (!dispatchText.includes("if (typeof evidence.attemptId !== 'string' || evidence.attemptId === '') return { state: 'not-dispatched' }")
    || !dispatchText.includes('requestId: sessionRequestIdForAttempt(evidence.attemptId),')
    || !dispatchText.includes('await options.recordDispatchUnknown({ matterRef, attemptId })')) {
    violations.push('the dispatch must derive the request id and mark the unknown durably')
  }
  if (!dispatchText.includes("return `req-${attemptId.replace(/^attempt:/u, '')}`")) {
    violations.push('the channel request id must derive from the attempt identity')
  }
  // B batch stage 3 (ADR-0317 D4): the approval receipt is load-bearing — shape-checked at the
  // kernel seam and identity-paired to the detail, and the route maps each dispatched receipt
  // 1:1 (no re-read, no re-derivation). An unwired control handler keeps exactly its own
  // operation not-dispatched.
  if (!admissionText.includes('isApprovalReceiptView(value.receipt)')
    || !admissionText.includes('value.receipt.requestId === value.requestId')) {
    violations.push('the approval receipt must be shape-checked and identity-paired across the seam')
  }
  if (!compositionText.includes("admission.detail?.kind === 'approval-answer-recorded'")
    || !compositionText.includes('admission.detail.itemId === request.itemId')) {
    violations.push('the control routes must map the dispatched receipt detail 1:1')
  }
  if (!dispatchText.includes("if (prepared.op === 'session.approval.answer' && options.approvalAnswer === undefined) return { state: 'not-dispatched' }")) {
    violations.push('an unwired control handler must keep its own operation not-dispatched')
  }
  // ADR-0548 (retires ADR-0317 D4 stage 4): a control operation mints no attempt, so dispatch
  // has no control attempt to close and none to mark unknown. Only `session.send` reaches the
  // attempt recorders.
  if (appServiceText.includes('recordControlClosed') || dispatchText.includes('recordControlClosed')
    || dispatchText.includes('closeControl(')) {
    violations.push('a control operation owns no attempt; dispatch must not carry a control closure (ADR-0548)')
  }
  if (!dispatchText.includes("const answerUnknownForRequest = (): Promise<{ state: 'outcome-unknown' }> => intent.operation === 'session.send'\n      ? answerUnknown(context.matterRef, evidence.attemptId)\n      : Promise.resolve({ state: 'outcome-unknown' })")) {
    violations.push('only session.send may write the dispatch-unknown attempt marker (ADR-0548)')
  }
  if (!closeText.includes('succeedAttempt(readMatter.matter,')
    || !closeText.includes('failAttempt(readMatter.matter,')) {
    violations.push('the control closure must author its events through the domain kernel')
  }
  // L1-A (ADR-0320): the matter-governance family — the admin route rides its own admission,
  // and the renderer's matterRef is paired against the active context, never authority.
  if (!compositionText.includes('admitMatterGovernanceProtectedEffect(')) {
    violations.push('the matter-admin route must ride the matter-governance admission')
  }
  if (!matterText.includes('intentCandidate.matterRef !== context.matterRef')) {
    violations.push('the matter family must pair the candidate matter against the active context')
  }
  // The recorder: domain-authored payload, idempotent marker append, best-effort only.
  if (! recorderText.includes('markDispatchUnknown(readMatter.matter, {')
    || !recorderText.includes('attempt-unknown:${attemptId}')) {
    violations.push('the unknown marker must be domain-authored and idempotent per attempt')
  }
  if (!dispatchText.includes("if (typeof status?.code === 'string' && status.code.startsWith('pending-store-')) return false")
    || !dispatchText.includes('return failSendForRequest(nonIdleCode)')) {
    violations.push('isIdleFirstSend must reject pending-store-* read codes and dispatch must forward sendState.code (ADR-0423)')
  }
  return violations
}

const EXPECTED_WORKSPACE_ROOT_PARSERS = Object.freeze([
  'parseArtifactRequest',
  'parseAttachmentRequest',
  // T9: the automation save carries the declared Executor binding — a device-local
  // config row, not a per-request cwd; the dispatch still routes through
  // sessionChannel.send's own authority chain after a human confirm.
  'parseAutomationWrite',
  'parseFileRequest',
  'parseRunLogRequest',
  'parseSessionControlRequest',
  'parseSessionEditsRequest',
  'parseSessionSendRequest',
])

function rendererPathAuthorityViolations(input) {
  const violations = []
  const routeSkeletonText = typeof input?.routeSkeletonText === 'string' ? input.routeSkeletonText : ''
  const compositionText = typeof input?.compositionText === 'string' ? input.compositionText : ''
  const mainAppServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''
  const mainIndexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const dispatchText = typeof input?.sessionPromptDispatchText === 'string' ? input.sessionPromptDispatchText : ''
  if (
    routeSkeletonText === ''
    || compositionText === ''
    || mainAppServiceText === ''
    || mainIndexText === ''
    || dispatchText === ''
  ) {
    return violations
  }

  const parserHeaders = [...routeSkeletonText.matchAll(/^(?:export\s+)?function\s+(parse[A-Za-z0-9_]+)\s*\(/gmu)]
  const observedParsers = []
  for (let index = 0; index < parserHeaders.length; index += 1) {
    const current = parserHeaders[index]
    const nextStart = index + 1 < parserHeaders.length
      ? parserHeaders[index + 1].index
      : routeSkeletonText.length
    const rawBody = routeSkeletonText.slice(current.index, nextStart)
    const body = rawBody.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/\/\/.*$/gmu, '')
    if (/\bworkspaceRoot\b/u.test(body)) {
      observedParsers.push(current[1])
    }
    if (current[1] === 'parseSessionControlRequest') {
      const resumeBranch = body.match(/if\s*\(pathname\.endsWith\('\/resume'\)\)\s*\{[\s\S]*?\n  \}/u)?.[0] ?? ''
      const rest = body.replace(resumeBranch, '')
      if (!/\bworkspaceRoot\b/u.test(resumeBranch) || /\bworkspaceRoot\b/u.test(rest)) {
        violations.push('parseSessionControlRequest may only parse workspaceRoot on the /resume branch (P1-T31)')
      }
    }
  }
  const sortedObserved = [...observedParsers].sort()
  for (const name of sortedObserved) {
    if (!EXPECTED_WORKSPACE_ROOT_PARSERS.includes(name)) {
      violations.push(`unregistered workspaceRoot parser in route-skeleton.ts: ${name} (P1-T31)`)
    }
  }
  for (const name of EXPECTED_WORKSPACE_ROOT_PARSERS) {
    if (!sortedObserved.includes(name)) {
      violations.push(`registered workspaceRoot parser missing from route-skeleton.ts: ${name} (P1-T31)`)
    }
  }

  for (const method of ['sendSessionPrompt', 'uploadAttachment', 'sessionEditsResend']) {
    const block = extractMethodBlock(compositionText, method)
    if (block === null) {
      violations.push(`renderer path authority cannot find composition method ${method} (P1-T31)`)
      continue
    }
    if (/workspaceRoot\s*:\s*(?:request|parsed)\.workspaceRoot\b/u.test(block)) {
      violations.push(`${method} must not pass renderer workspaceRoot as provider cwd (P1-T31)`)
    }
  }

  if (
    !mainAppServiceText.includes('readWorkspaceRoot: (matterRef) => {')
    || !dispatchText.includes('const workspaceRoot = options.readWorkspaceRoot(context.matterRef)')
    || !dispatchText.includes("if (workspaceRoot === undefined) return failSendForRequest('session-workspace-unavailable')")
  ) {
    violations.push('session prompt dispatch must resolve workspaceRoot from main-owned matterLinks and fail closed when absent (P1-T31)')
  }

  if (
    !dispatchText.includes('context.matterRef,\n      )')
    || !mainIndexText.includes('queueItemUpdate: (\n      request:')
    || !mainIndexText.includes('matterRef: string,')
  ) {
    violations.push('queueItemUpdate must receive the admitted context.matterRef from session-prompt-dispatch (ADR-0418)')
  }
  const queueStart = mainIndexText.indexOf('queueItemUpdate:')
  const queueEnd = queueStart < 0 ? -1 : mainIndexText.indexOf('modelQueue:', queueStart)
  const queueBlock = queueStart < 0 || queueEnd < 0 ? '' : mainIndexText.slice(queueStart, queueEnd)
  if (queueBlock === '' || queueBlock.includes('scopedMatterRef()')) {
    violations.push('queueItemUpdate in main/index.ts must not call projection-only scopedMatterRef() (ADR-0418)')
  }

  if (
    !mainIndexText.includes('const trustedDefaultWorkspaceRoot = (matterRef: string): string | undefined => {')
    || (mainIndexText.match(/trustedDefaultWorkspaceRoot\(/gu) ?? []).length < 5
    || mainIndexText.includes('ensureSession: (matterRef, workspaceRoot) => sessionChannel.ensureSession(matterRef, workspaceRoot)')
    || mainIndexText.includes('workspaceRoot: request.workspaceRoot')
  ) {
    violations.push('main/index.ts must derive session workspaceRoot from trustedDefaultWorkspaceRoot and never forward caller workspaceRoot (P1-T31 / ADR-0418)')
  }

  return violations
}

function deviceInstanceConfigAdmissionViolations(input) {
  const violations = []
  const admissionText = typeof input?.deviceInstanceConfigAdmissionText === 'string'
    ? input.deviceInstanceConfigAdmissionText
    : readDefaultRepoText('apps/sage-shell/src/appservice/device-instance-config-admission.ts')
  const credentialText = typeof input?.instanceCredentialText === 'string'
    ? input.instanceCredentialText
    : readDefaultRepoText('apps/sage-shell/src/main/authority/instance-credential.ts')
  const modelConfigText = typeof input?.modelConfigText === 'string'
    ? input.modelConfigText
    : readDefaultRepoText('apps/sage-shell/src/main/settings/model-config.ts')

  if (
    !admissionText.includes('export function admitDeviceInstanceConfig(')
    || !admissionText.includes('if (input.identitySession() === null)')
    || !admissionText.includes("code: input.operation === 'credentials' ? 'credential-identity-unavailable' : 'model-config-identity-unavailable'")
  ) {
    violations.push('device-instance-config-admission.ts must export admitDeviceInstanceConfig and refuse null identitySession with named codes (ADR-0381)')
  }

  const credAdmissionAt = credentialText.indexOf("const admission = admitDeviceInstanceConfig({ operation: 'credentials', identitySession })")
  const credRefusalAt = credentialText.indexOf("if (admission.state === 'refused')", credAdmissionAt)
  const credBridgeAt = credentialText.indexOf('await callBridgeAnswer(')
  if (credAdmissionAt < 0 || credRefusalAt < credAdmissionAt || credBridgeAt < credRefusalAt) {
    violations.push('instance-credential.ts must gate on admitDeviceInstanceConfig before any callBridgeAnswer call (ADR-0381)')
  }

  const modelAdmissionAt = modelConfigText.indexOf("const admission = admitDeviceInstanceConfig({ operation: 'model-config', identitySession })")
  const modelRefusalAt = modelConfigText.indexOf("if (admission.state === 'refused')", modelAdmissionAt)
  const modelBridgeAt = modelConfigText.indexOf('await callBridgeAnswer(')
  if (modelAdmissionAt < 0 || modelRefusalAt < modelAdmissionAt || modelBridgeAt < modelRefusalAt) {
    violations.push('model-config.ts must gate on admitDeviceInstanceConfig before any callBridgeAnswer call (ADR-0381)')
  }

  return violations
}

function authLifecycleAdmissionViolations(input) {
  const violations = []
  const admissionText = typeof input?.authLifecycleAdmissionText === 'string'
    ? input.authLifecycleAdmissionText
    : readDefaultRepoText('apps/sage-shell/src/appservice/auth-lifecycle-admission.ts')
  const compositionText = typeof input?.compositionText === 'string' ? input.compositionText : ''
  const mainAppServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''

  if (
    !admissionText.includes('export async function admitAuthLifecycle(')
    || !admissionText.includes("caller.state !== 'allowed' || caller.value.bindingRef !== input.correlation")
    || !admissionText.includes("frame.state !== 'allowed'")
    || !admissionText.includes("code: 'auth-lifecycle-unavailable'")
  ) {
    violations.push('auth-lifecycle-admission.ts must export admitAuthLifecycle enforcing caller & frame with named code (E2E-14)')
  }

  const helperIdx = compositionText.indexOf('async function precheckAuthLifecycleRoute(')
  const helperEnd = helperIdx < 0 ? -1 : compositionText.indexOf('function capabilityStatus(', helperIdx)
  const helperBlock = helperIdx < 0 || helperEnd < 0 ? null : compositionText.slice(helperIdx, helperEnd)
  if (helperBlock === null || !helperBlock.includes('admitAuthLifecycle({')) {
    violations.push('composition.ts precheckAuthLifecycleRoute must invoke admitAuthLifecycle')
  }
  for (const [method, operation] of [['login', 'auth.login'], ['logout', 'auth.logout']]) {
    const block = extractMethodBlock(compositionText, method)
    const gateAt = block?.indexOf(`precheckAuthLifecycleRoute(options, '${operation}')`) ?? -1
    const optAt = block?.indexOf(`options.${method}(`) ?? -1
    if (block === null || gateAt < 0 || (optAt >= 0 && optAt < gateAt)) {
      violations.push(`composition.ts ${method} must invoke precheckAuthLifecycleRoute before options.${method}`)
    }
  }

  if (
    !mainAppServiceText.includes('authLifecyclePorts: {')
    || !mainAppServiceText.includes('!frame.ready || frame.contaminated')
  ) {
    violations.push('main/app-service.ts must wire authLifecyclePorts verifying callerBinding and ready uncontaminated frame')
  }
  return violations
}

function sessionStreamViolations(input) {
  const violations = []
  const routeSkeletonText = typeof input?.routeSkeletonText === 'string' ? input.routeSkeletonText : ''
  const channelText = typeof input?.sessionChannelText === 'string' ? input.sessionChannelText : ''
  if (routeSkeletonText === '' || channelText === '') {
    violations.push('session stream sources are unavailable')
    return violations
  }
  // ADR-0298: the stream is a named projection read; it may not bypass the unified admission.
  if (!routeSkeletonText.includes("'session.stream.follow',")
    || !routeSkeletonText.includes('deps.providers.sessionStream()')
    || !routeSkeletonText.includes("code: 'session-stream-unavailable'")) {
    violations.push('the session stream route must enter the unified read admission with its named operation')
  }
  // The live loop: bounded re-subscribes, chunk-index dedupe, stop at the turn end or abort.
  if (!channelText.includes('async followLive(input) {')
    || !channelText.includes('index > lastChunkIndex')
    || !channelText.includes('if (sawTurnEnd || input.signal.aborted) return')) {
    violations.push('the live follow must dedupe chunks and stop at the turn end or abort')
  }
  return violations
}

function sessionAttemptStatusViolations(input) {
  const violations = []
  const routeSkeletonText = typeof input?.routeSkeletonText === 'string' ? input.routeSkeletonText : ''
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const compositionText = typeof input?.compositionText === 'string' ? input.compositionText : ''
  if (routeSkeletonText === '' || indexText === '' || compositionText === '') {
    violations.push('session attempt-status sources are unavailable')
    return violations
  }
  // ADR-0297: the reconciliation entry is a named projection read — it may not bypass admission.
  if (!routeSkeletonText.includes("'session.attempt.status',")
    || !routeSkeletonText.includes('deps.providers.sessionAttemptStatus()')
    || !routeSkeletonText.includes("code: 'session-attempt-status-unavailable'")) {
    violations.push('the attempt-status route must enter the unified read admission with its named operation')
  }
  // The provider derives every fact from the matter record and the fold, and derives the
  // request id from the attempt identity (ADR-0296 D5) — it never writes and never invents.
  if (!indexText.includes('sessionAttemptStatus: async (): Promise<SessionAttemptStatus> => {')
    || !indexText.includes('const readMatter = sessionPromptAttempts.readMatter(matterRef)')
    || !indexText.includes('requestId: sessionRequestIdForAttempt(attempt.attemptId),')
    || !indexText.includes("code: 'session-attempt-status-unavailable'")) {
    violations.push('the attempt-status provider must read the matter record and derive the request id')
  }
  // The composition passthrough keeps the honest unavailable default for an unassembled provider.
  if (!compositionText.includes('const run = options.sessionAttemptStatus')
    || !compositionText.includes("code: 'session-attempt-status-unavailable'")) {
    violations.push('the composition must pass the attempt-status provider through or answer unavailable')
  }
  return violations
}

function readoutEpochViolations(input) {
  const violations = []
  const readoutText = typeof input?.sageReadoutText === 'string' ? input.sageReadoutText : ''
  if (readoutText === '') {
    violations.push('sage readout source is unavailable')
    return violations
  }
  // ADR-0295: the plugin readout lists rows only for the observed epoch.
  if (!readoutText.includes("if (observation.kind !== 'active') {")
    || !readoutText.includes("code: 'host-epoch-unavailable'")) {
    violations.push('a gone Host epoch must make the plugin rows unavailable')
  }
  if (!readoutText.includes('if (!isInventoryObservationCurrent(inventory.evidence, observation)) {')
    || !readoutText.includes("code: 'inventory-epoch-stale'")) {
    violations.push('an available inventory must belong to the observed epoch')
  }
  return violations
}

/**
 * ADR-0378: the currency check must receive the live snapshot AS ITS OWN ARGUMENT.
 *
 * Two independent substring hits would accept a file where the call and the snapshot never
 * meet (e.g. the call in one branch, `host.readSnapshot()` in an unrelated one), which would
 * weaken the ADR-0294 guard. This pins the shape of ONE call whose final argument is the live
 * snapshot, while leaving the first argument free to be renamed (ADR-0375 renamed it and the
 * old literal spelling reddened a correct refactor).
 *
 * Boundary: the argument body excludes `)`, so this matches a single nesting level. The
 * current first argument is a plain member expression (`readiness.result.evidence`); a future
 * first argument containing its own call would not match and would need this widened.
 */
const INVENTORY_CURRENCY_CALL = /isInventoryObservationCurrent\([^)]*,\s*host\.readSnapshot\(\)\s*\)/

function hostEpochCurrencyViolations(input) {
  const violations = []
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const currencyText = typeof input?.runtimeInventoryCurrencyText === 'string' ? input.runtimeInventoryCurrencyText : ''
  if (indexText === '' || currencyText === '') {
    violations.push('host epoch currency sources are unavailable')
    return violations
  }
  // ADR-0294: the admission-visible observation is served only while the live Host snapshot
  // still names the same active epoch.
  //
  // ADR-0378: this used to pin the exact argument spelling
  // (`isInventoryObservationCurrent(runtimeInventoryResult.evidence, ...)`). ADR-0375 renamed
  // that binding to `readiness.result.evidence`, so the gate reddened against a variable that no
  // longer exists — a false alarm on a correct refactor.
  //
  // The obligation is the BEHAVIOUR, but it is one behaviour: the currency check must receive
  // the live snapshot AS ITS OWN ARGUMENT. Two independent substring hits would accept a file
  // where the call and the snapshot never meet, which would weaken the guard. So the shape is
  // pinned by a single expression whose argument list must end in `host.readSnapshot()`, while
  // the first argument stays free to be renamed.
  const observationBlock = extractPropertyBlock(indexText, 'runtimeInventoryObservation')
  if (observationBlock === '') {
    violations.push('the inventory observation closure must exist')
  } else if (!INVENTORY_CURRENCY_CALL.test(observationBlock)) {
    violations.push('the inventory observation closure must check the live Host epoch before serving')
  }
  if (!currencyText.includes("snapshot.kind === 'active'")
    || !currencyText.includes('snapshot.bootId === evidence.bootId')
    || !currencyText.includes('snapshot.runtimeGeneration === evidence.runtimeGeneration')) {
    violations.push('the currency check must require an active snapshot of the same boot and generation')
  }
  return violations
}

function sessionSendReconcileViolations(input) {
  const violations = []
  const appServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''
  const compositionText = typeof input?.compositionText === 'string' ? input.compositionText : ''
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const reconcileText = typeof input?.sessionSendReconcileText === 'string' ? input.sessionSendReconcileText : ''
  if (appServiceText === '' || compositionText === '' || indexText === '' || reconcileText === '') {
    violations.push('session send-reconcile sources are unavailable')
    return violations
  }
  // ADR-0293 alternative C: reconcile rides the send path BEFORE prepare, best-effort only.
  const reconcileIndex = compositionText.indexOf('await options.reconcileSessionAttempt({ matterRef: request.matterRef })')
  const prepareIndex = compositionText.indexOf('await options.prepareSessionPrompt({ matterRef: request.matterRef, text: request.text })')
  if (reconcileIndex < 0 || prepareIndex < 0 || reconcileIndex > prepareIndex) {
    violations.push('the send-path reconcile must run before the prepare runner')
  }
  if (!compositionText.includes('readonly reconcileSessionAttempt?: (request: { readonly matterRef: string }) => Promise<void>')
    || !appServiceText.includes('sessionSendReconcile')
    || !indexText.includes('close: sessionTurnClose')) {
    violations.push('the reconcile must be an injectable option wired from the same closure runner')
  }
  // The reconcile module: cheap no-op first, never interrupt a running turn, never reimplement.
  const readMatterIndex = reconcileText.indexOf('options.attempts.readMatter(matterRef)')
  const readChannelIndex = reconcileText.indexOf('await options.readChannel(matterRef)')
  if (readMatterIndex < 0 || readChannelIndex < 0 || readMatterIndex > readChannelIndex) {
    violations.push('the reconcile must check for an active attempt before reading the channel')
  }
  if (!reconcileText.includes("if (fold.execution === 'executing') return")) {
    violations.push('the reconcile must never interrupt a running turn')
  }
  // ADR-0296: the edge is the reconcile's evidence input; without it nothing may be closed.
  if (!reconcileText.includes('fold.lastTurnEndEdge === null')) {
    violations.push('the reconcile must carry the turn-end edge, never only the kind')
  }
  if (!reconcileText.includes('await options.close({ matterRef, endKind: fold.lastTurnEnd, edge: fold.lastTurnEndEdge })')) {
    violations.push('the reconcile must reuse the closure runner, never a second write path')
  }
  if (reconcileText.includes('succeedAttempt(') || reconcileText.includes('failAttempt(')) {
    violations.push('the reconcile must not reimplement the closure writes')
  }
  // TODO-D01: an attempt that predates this process cannot have a live dispatch — the fold
  // may show no newer edge, so the orphan adjudication must fail it, never leave it open.
  if (!reconcileText.includes('attemptStartedAt < options.processStartedAt')
    || !reconcileText.includes("code: 'orphan-process-restart'")
    || !indexText.includes('processStartedAt: new Date().toISOString()')) {
    violations.push('the reconcile must adjudicate pre-boot orphan attempts as failed, never leave them open')
  }
  return violations
}

function sessionPromptTurnCloseViolations(input) {
  const violations = []
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const channelText = typeof input?.sessionChannelText === 'string' ? input.sessionChannelText : ''
  const closeText = typeof input?.sessionTurnCloseText === 'string' ? input.sessionTurnCloseText : ''
  const protocolText = typeof input?.protocolText === 'string' ? input.protocolText : ''
  if (indexText === '' || channelText === '' || closeText === '' || protocolText === '') {
    violations.push('session turn-close sources are unavailable')
    return violations
  }
  // ADR-0293: the observer keys on the EDGE and closes before the artifact observation.
  // The fold spans session-channel.ts + session-channel-fold.ts (Wave 145 split); the edge
  // literal may live in either — the invariant is that the fold exposes it somewhere.
  const foldSources = channelText + '\n' + (typeof input?.sessionChannelFoldText === 'string' ? input.sessionChannelFoldText : '')
  if (!foldSources.includes('lastTurnEndEdge: `${seq}:${turnEndKind(data)}`')) {
    violations.push('the session fold must expose the cursor-keyed turn-end edge')
  }
  if (!indexText.includes('observePostTurn(matterRef, status.lastTurnEndEdge, status.lastTurnEnd)')) {
    violations.push('the post-turn observer must key on the edge, not the bare kind')
  }
  const closeIndex = indexText.indexOf('void sessionTurnClose({ matterRef, endKind: kind, edge })')
  const observeIndex = indexText.indexOf('void artifacts.observe({ matterRef, workspaceRoot: defaultLink.workspacePath })')
  if (closeIndex < 0 || observeIndex < 0 || closeIndex > observeIndex) {
    violations.push('the turn-end closure must run before the artifact observation')
  }
  // The closure runner: kind taxonomy, honest left-open, idempotent append, domain-authored.
  if (!closeText.includes("const SUCCESS_KINDS = new Set(['completed'])")
    || !closeText.includes("const FAILURE_KINDS = new Set(['error', 'max-tokens', 'aborted', 'interrupted'])")) {
    violations.push('the closure taxonomy must keep completed light and error kinds as failures')
  }
  if (!closeText.includes('succeedAttempt(readMatter.matter, {')
    || !closeText.includes('failAttempt(readMatter.matter, {')) {
    violations.push('both closure styles must be authored by the domain kernel')
  }
  if (!closeText.includes("source: 'runtime',")) {
    violations.push('a turn failure closes with the runtime source')
  }
  if (!closeText.includes('turn-close:${attemptId}:${endKind}')) {
    violations.push('the closure append must be idempotent per attempt and kind')
  }
  if (!closeText.includes("if (!SUCCESS_KINDS.has(endKind) && !FAILURE_KINDS.has(endKind)) { debug(matterRef, 'kind', endKind); return false }")) {
    violations.push('blocked and unknown kinds must leave the attempt open')
  }
  // ADR-0295 strategy split: a decision-demanding scope keeps the review path.
  if (!closeText.includes('policy.actionScope === scope && policy.requiresDecision === true')
    || !closeText.includes("if (SUCCESS_KINDS.has(endKind) && reviewRequired) { debug(matterRef, 'review-required', endKind); return false }")) {
    violations.push('a completed turn on a decision-demanding scope must stay open for review')
  }
  // ADR-0296/0347: the edge must be newer. The page must prove this exact request, turn
  // and reply. A separate physical-prefix read must prove that the end event was persisted.
  if (!closeText.includes('endSeq > baselineSeq')
    || !closeText.includes("if (attemptId === undefined || !edgeIsNew) {\n      debug(matterRef, 'attempt-edge', `attempt=${String(attemptId)} edge=${edge} baseline=${String(baselineEdge)}`)\n      return false\n    }")
    || !closeText.includes('const sessionId = await hasMatchingTurn(options.readDurablePage, matterRef, endSeq, endKind, attemptId)')
    || !closeText.includes("if (sessionId === undefined) { debug(matterRef, 'matching-turn', `endSeq=${endSeq} kind=${endKind} attempt=${attemptId}`); return false }")
    || !closeText.includes("if (!await options.readPersistedTurnEnd({ matterRef, sessionId, endSeq, endKind })) { debug(matterRef, 'persisted-end', `seq=${endSeq} kind=${endKind}`); return false }")
    || !closeText.includes('source.rpcId === sessionRequestIdForAttempt(attemptId)')
    || !closeText.includes("endKind !== 'completed' || (assistantSeq !== undefined && assistantSeq > requestSeq)")) {
    violations.push('the closure must bind a newer edge to the durable request, turn and assistant reply')
  }
  if (!indexText.includes('readDurablePage: async (request) =>')
    || !indexText.includes('readPersistedTurnEnd,')
    || !indexText.includes("host.bridgeCall('session/durable-end', [{")
    || !indexText.includes('sessionId === undefined || sessionId !== request.sessionId')
    || !indexText.includes('if (closed) lastTurnEndSeen.set(matterRef, edge)')
    || !indexText.includes('if (artifactEdgeSeen.get(matterRef) === edge) return')
    || !indexText.includes('artifactEdgeSeen.set(matterRef, edge)')) {
    violations.push('main must bind one Session, keep failed closure retryable and dedupe artifact observation')
  }
  if (!protocolText.includes("'session/durable-end': 'read'")) {
    violations.push('the durable-end endpoint must stay classified read in the protocol')
  }
  return violations
}

function sessionPromptPrepareViolations(input) {
  const violations = []
  const appServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''
  const tableText = typeof input?.actionAuthorityTableText === 'string' ? input.actionAuthorityTableText : ''
  const storeText = typeof input?.sessionPromptAttemptStoreText === 'string' ? input.sessionPromptAttemptStoreText : ''
  const prepareText = typeof input?.sessionPromptPrepareText === 'string' ? input.sessionPromptPrepareText : ''
  const compositionText = typeof input?.compositionText === 'string' ? input.compositionText : ''
  if (appServiceText === '' || tableText === '' || storeText === '' || prepareText === '' || compositionText === '') {
    violations.push('session-prompt prepare sources are unavailable')
    return violations
  }
  // T05 prepare (ADR-0290): a registered local-write operation, over the SAME front ports.
  if (!tableText.includes("'session.prepare': Object.freeze({")
    || !tableText.includes("effectClass: 'local-write',")) {
    violations.push('session.prepare must be registered in the action authority table as a local write')
  }
  if (!appServiceText.includes('createSessionPromptPrepareRunner({')
    || !appServiceText.includes('identityPolicyPort === undefined')) {
    violations.push('the prepare runner must ride the same front ports and stay gated on them')
  }
  if (!storeText.includes('readMatter: (matterId) => {')
    || !storeText.includes('appendRevision: (request) => {')
    || !storeText.includes('return database.append({')) {
    violations.push('the prepare write must use the matter read and the plain idempotent append')
  }
  // Order and geometry of the runner: the four ports in chain order, then the write.
  const order = [
    'options.ports.verifyCaller!(',
    'options.ports.resolveActiveContext!(',
    'options.ports.matchCandidate!(',
    'options.ports.resolveIdentityPolicy!(',
  ].map((marker) => prepareText.indexOf(marker))
  if (order.some((index) => index < 0) || order.some((index, i) => i > 0 && index < order[i - 1])) {
    violations.push('the prepare runner must run the front ports in their chain order')
  }
  if (!prepareText.includes("{ source: 'user-input' }")
    || !prepareText.includes("{ source: 'user-selection' }")) {
    violations.push('the user explicit input and selection are the prepare witnesses')
  }
  if (!prepareText.includes('actionPolicies: requirement.actionRequirements.map((action) => ({')) {
    violations.push("the revision's run policies must project the requirement declaration")
  }
  if (!prepareText.includes('code: FAILURE_CODES[step.state]')) {
    violations.push('port failures must keep their per-state protected-effect refusal family')
  }
  // Read-before-policy: the decision must run before the guard sequence, so an already-prepared
  // matter never demands the prepare grant (the over-gating defect caught by the step-10 E2E).
  const decideIndex = prepareText.indexOf('const decision = decideRunRevision(options, matterRef)')
  const guardIndex = prepareText.indexOf('options.ports.verifyCaller!(')
  if (decideIndex < 0 || guardIndex < 0 || decideIndex > guardIndex) {
    violations.push('the prepare decision must run before the guard sequence')
  }
  if (!prepareText.includes("'session-prepare-declined'")) {
    violations.push('a domain decline must answer honestly, never as prepared')
  }
  if (!prepareText.includes('options.attempts.openFailure?.()')
    || !prepareText.includes('matterStoreFailureOf(error)')) {
    violations.push('session-prompt-prepare.ts must propagate attempts.openFailure() and matterStoreFailureOf(error) (ADR-0424)')
  }
  if (!prepareText.includes('session-prepare:${requestId}')) {
    violations.push('the prepare append must be idempotent per service-issued request identity')
  }
  for (const forbidden of ['options.sessionSend', 'resolveCompatibility', 'appendWithCompatibilityEvidence', 'startAttempt(']) {
    if (prepareText.includes(forbidden)) {
      violations.push('a local preparation write must not reach the external-effect surfaces')
      break
    }
  }
  // The route orchestrates the first send through the prepare runner and honours its refusal.
  if (!compositionText.includes('options.prepareSessionPrompt !== undefined')
    || !compositionText.includes("prepared.state === 'refused'")) {
    violations.push('the send route must run the prepare runner first and stop on its refusal')
  }
  // ADR-0291: the selection-time ensure — ordered hook, honest refusal, shared identity check.
  const selectionText = typeof input?.activeMatterSelectionText === 'string' ? input.activeMatterSelectionText : ''
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  if (selectionText === '' || indexText === '') {
    violations.push('session-prompt selection ensure sources are unavailable')
    return violations
  }
  const ensureIndex = selectionText.indexOf('request.ports.ensureRunnableRevision!({ matterId: candidate.matterId })')
  const revisionIndex = selectionText.indexOf('request.ports.resolveCurrentRevision({ matterId: candidate.matterId })')
  if (ensureIndex < 0 || revisionIndex < 0 || ensureIndex > revisionIndex) {
    violations.push('the ensure must run after read authorization and before the current-revision read')
  }
  if (!selectionText.includes("if (ensured === undefined || ensured.state === 'refused') return refused('revision-ensure-refused')")) {
    violations.push('an ensure refusal must stop the selection, never bind it')
  }
  if (!prepareText.includes('createSessionPromptPrepareEnsure(')
    || !prepareText.includes('identityPolicy({ intent, correlation: options.correlation }')) {
    violations.push('the selection ensure must re-check the prepare grant through the identity port')
  }
  if (!indexText.includes('ensureRunnableRevision: prepareEnsure,')) {
    violations.push('index must hand the selection kernel the governed ensure')
  }
  return violations
}

function sessionPromptPersistenceViolations(input) {
  const violations = []
  const appServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const compositionText = typeof input?.compositionText === 'string' ? input.compositionText : ''
  const persistText = typeof input?.sessionPromptPersistenceText === 'string' ? input.sessionPromptPersistenceText : ''
  const attemptStoreText = typeof input?.sessionPromptAttemptStoreText === 'string' ? input.sessionPromptAttemptStoreText : ''
  const evidenceBuilderText = typeof input?.sessionPromptEvaluationEvidenceText === 'string' ? input.sessionPromptEvaluationEvidenceText : ''
  const compatibilityText = typeof input?.sessionPromptCompatibilityText === 'string' ? input.sessionPromptCompatibilityText : ''
  if (appServiceText === '' || indexText === '' || compositionText === '' || persistText === ''
    || attemptStoreText === '' || evidenceBuilderText === '' || compatibilityText === '') {
    violations.push('session-prompt persistence sources are unavailable')
    return violations
  }
  // T05-mid step 9 (ADR-0288): the persistence step is wired only when every main-owned input
  // exists, over the store handle index opened under the Sage-owned paths.
  if (!appServiceText.includes('persist: createSessionPromptPersistencePort({')
    || !appServiceText.includes('|| options.sessionPromptAttempts === undefined\n      || options.readObservedTurnEndEdge === undefined\n      || reverifyReads === undefined')) {
    violations.push('the persistence step must be wired only behind the store handle and every main-owned input')
  }
  if (!indexText.includes('const sessionPromptAttempts = createSessionPromptAttemptStore({ sagePaths: paths })')
    || !indexText.includes('sessionPromptAttempts,')
    || !indexText.includes('sessionPromptAttempts.close()')) {
    violations.push('index must open the attempt store on the Sage-owned paths, hand it over, and close it on quit')
  }
  // The operation identity is service-issued and per-request unique; reusing the caller
  // correlation (possibly a constant binding ref) would mint one attempt identity for every
  // request of a caller — the pre-ADR-0288 defect.
  if (!compositionText.includes('requestId: randomUUID(),')
    || compositionText.includes('requestId: correlation,')) {
    violations.push('the operation identity must be service-issued per request, never the caller correlation')
  }
  // What is written is exactly the evidence the compatibility step admitted; without it nothing
  // is written. The event payload is authored by the domain kernel, and the append is atomic.
  if (!compatibilityText.includes('buildSessionPromptEvaluationEvidence({')
    || !compatibilityText.includes('evidence: built.evidence,')) {
    violations.push('the compatibility step must seal and carry the evaluation evidence it admitted')
  }
  if (!evidenceBuilderText.includes('sealCompatibilityEvaluationEvidence(body)')
    || !evidenceBuilderText.includes('matrixBytesReference(input.matrixResult.canonicalMatrix)')) {
    violations.push('the evidence builder must seal through the codec and share the canonical-matrix forma')
  }
  if (!persistText.includes('if (evidence === undefined || typeof evidence.evidenceDigest !== \'string\') return { state: \'unavailable\' }')) {
    violations.push('the persistence step must refuse without the admitted evidence')
  }
  const reverifyText = typeof input?.sessionPromptReverifyText === 'string' ? input.sessionPromptReverifyText : ''
  if (!persistText.includes('verifyAdmittedFactsStillHold(options, {')) {
    violations.push('the persistence step must re-verify through the shared step-9/10 helper')
  }
  if (!reverifyText.includes("if (!rehydrated.current) return { ok: false, state: 'stale' }")
    || !reverifyText.includes('storeRevisionDigest !== admitted.revisionDigest')
    || !reverifyText.includes('if (frame.generation !== liveContext.frameGeneration) return { ok: false, state: \'stale\' }')) {
    violations.push('the shared re-verification must check current revision, frame agreement and the store-validated revision digest')
  }
  if (!persistText.includes('startAttempt(reverified.matter, {')) {
    violations.push('the attempt event payload must be authored by the domain kernel')
  }
  if (!persistText.includes('options.attempts.appendAttempt(')
    || persistText.includes('.appendWithCompatibilityEvidence(')) {
    violations.push('the persistence step must append through the store handle, never a second write path')
  }
  if (!persistText.includes('session-prompt-attempt:${evidence.attemptId}')) {
    violations.push('the attempt append must be idempotent per service-issued attempt identity')
  }
  // ADR-0296: the closure baseline is observed before the attempt event is authored; an
  // unreadable fold fails the step closed instead of recording an unadjudicable attempt.
  // ADR-0548 D1: only the attempt branch has a baseline to observe.
  if (!persistText.includes('const observedTurnEndEdge = createsAttempt\n      ? await options.readObservedTurnEndEdge(context.matterRef)\n      : null')
    || !persistText.includes("if (observedTurnEndEdge === undefined) return { state: 'unavailable' }")
    || !persistText.includes('observedTurnEndEdge,')) {
    violations.push('the persistence step must record the fold edge baseline or fail closed')
  }
  // ADR-0548: `session.send` is the only attempt owner. Every other operation records the
  // zero-state `session-op-recorded` marker through the domain kernel, keyed by the
  // service-issued request identity, in its own appendId namespace.
  if (!persistText.includes("const createsAttempt = intent.operation === 'session.send'")
    || !persistText.includes('next = createsAttempt\n        ? startAttempt(reverified.matter, {')
    || !persistText.includes(': recordSessionDecision(reverified.matter, {')) {
    violations.push('only session.send may mint an attempt; every other operation must record session-op-recorded through the domain kernel (ADR-0548)')
  }
  if (!persistText.includes('eventId: `session-op:${intent.requestId}`')
    || !persistText.includes(': `session-op:${intent.requestId}`,')
    || !persistText.includes('evidence.attemptId !== `attempt:sage.${intent.requestId}`')) {
    violations.push('a decision-class write must use the session-op namespace and bind the sealed evidence to the request identity (ADR-0548 D5)')
  }
  // ADR-0548 D6: an action scope the shipped requirement snapshot does not declare stays
  // refused for every operation; the fork must not turn the gate into a send-only check.
  if (!persistText.includes('const requirement = declaring.length === 1 ? declaring[0] : undefined\n    if (requirement === undefined) {')) {
    violations.push('the requirement declaration gate must stay for every operation (ADR-0548 D6)')
  }
  if (!indexText.includes('readObservedTurnEndEdge: async (matterRef: string) => {')
    || !indexText.includes("status.state === 'read' || status.state === 'no-session' ? status.lastTurnEndEdge : undefined")) {
    violations.push('index must wire the closure baseline read from the raw channel fold')
  }
  if (!attemptStoreText.includes('return database.appendWithCompatibilityEvidence({')) {
    violations.push('the attempt store must append event and evidence in one transaction')
  }
  if (persistText.includes("case 'commit-unknown'")) {
    violations.push('commit-unknown must fail closed, never proceed to dispatch')
  }
  const readSendStart = indexText.indexOf('const readSendState = async (matterRef: string): Promise<SessionSendState | undefined> => {')
  const readSendEnd = readSendStart < 0 ? -1 : indexText.indexOf('const readDurablePage =', readSendStart)
  const readSendBlock = readSendStart < 0 || readSendEnd < 0 ? '' : indexText.slice(readSendStart, readSendEnd)
  if (readSendBlock === ''
    || !readSendBlock.includes('code: status.code,')
    || readSendBlock.includes("status.state !== 'read'")) {
    violations.push('readSendState in main/index.ts must forward unavailable channel status and its named code (ADR-0423)')
  }
  if ((attemptStoreText.match(/matterStoreFailureOf\(error\)/gu) ?? []).length < 4
    || !persistText.includes('attempts.openFailure?.()')
    || !persistText.includes('matterStoreFailureOf(error)')) {
    violations.push('session-prompt-attempt-store.ts and session-prompt-persistence.ts must record and forward named store failures across open, load, readRevisionDigest, and appendAttempt (ADR-0424)')
  }
  return violations
}

function sessionPromptPreflightViolations(input) {
  const violations = []
  const appServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const preflightText = typeof input?.sessionPromptPreflightText === 'string' ? input.sessionPromptPreflightText : ''
  if (appServiceText === '' || indexText === '' || preflightText === '') {
    violations.push('session-prompt preflight sources are unavailable')
    return violations
  }
  // T05-mid step 8 (ADR-0287): the real preflight step is wired only when the requirement bundle
  // and the live runtime-effective read exist; the chain reads the Host only per request.
  if (!appServiceText.includes('createSessionPromptPreflightPort({')
    || !appServiceText.includes('{ preflight: preflightPort }')
    || !appServiceText.includes('options.requirementBundle === undefined || options.runtimeEffective === undefined')) {
    violations.push('the preflight step must be wired only behind the bundle and the live runtime read')
  }
  if (!indexText.includes('runtimeEffective: () => {')
    || !indexText.includes('isRuntimeEffectiveObservation(observation)')) {
    violations.push('index must expose the live runtime-effective read as a validated main-owned closure')
  }
  if (!preflightText.includes('isRuntimeEffectiveObservation(live)')) {
    violations.push('the preflight step must validate the live runtime-effective observation')
  }
  if (!preflightText.includes("if (live.kind !== 'observed') return { state: 'unavailable' }")) {
    violations.push('a non-observed runtime must answer unavailable, never allowed')
  }
  if (!preflightText.includes("!registry.mappingRef.startsWith('mapping:')")) {
    violations.push('the preflight step must refuse a malformed mapping ref before reading the Host')
  }
  if (!preflightText.includes("'urn:sage:preflight:v1:'")) {
    violations.push('the preflight ref must carry its own domain-separated namespace')
  }
  if ((preflightText.match(/state: 'denied'/gu) ?? []).length !== 0
    || (preflightText.match(/state: 'stale'/gu) ?? []).length !== 0) {
    violations.push('the preflight step never denies and never stales; a missing runtime answers unavailable')
  }
  return violations
}

function sessionPromptRegistryViolations(input) {
  const violations = []
  const appServiceText = typeof input?.mainAppServiceText === 'string' ? input.mainAppServiceText : ''
  const indexText = typeof input?.mainIndexText === 'string' ? input.mainIndexText : ''
  const registryText = typeof input?.sessionPromptRegistryText === 'string' ? input.sessionPromptRegistryText : ''
  const derivationText = typeof input?.capabilityEntryDerivationText === 'string' ? input.capabilityEntryDerivationText : ''
  const inventoryText = typeof input?.runtimeInventoryProviderText === 'string' ? input.runtimeInventoryProviderText : ''
  if (appServiceText === '' || indexText === '' || registryText === '' || derivationText === '' || inventoryText === '') {
    violations.push('session-prompt registry sources are unavailable')
    return violations
  }
  // T05-mid step 7 (ADR-0286): the real registry step is wired only when the requirement bundle,
  // the main-owned registry provider and the last trusted observation all exist.
  if (!appServiceText.includes('createSessionPromptRegistryPort({')
    || !appServiceText.includes('{ resolveRegistry: registryPort }')
    || !appServiceText.includes('options.capabilityRegistry === undefined')
    || !appServiceText.includes('options.runtimeInventoryObservation === undefined')) {
    violations.push('the registry step must be wired only behind the bundle, the provider and the observation')
  }
  if (!indexText.includes('capabilityRegistry: bundledRegistry,')) {
    violations.push('index must hand the admission step the SAME published-snapshot provider instance')
  }
  if (registryText.includes('createBundledCapabilityRegistryProvider')) {
    violations.push('the registry step must not open a second registry source')
  }
  if (!registryText.includes('parseCapabilityRegistrySnapshot(sealed)')) {
    violations.push('the registry step must kernel-parse the provider bytes')
  }
  if (!registryText.includes('contentDigestOf(snapshot.snapshotId) !== observation.evidence.registrySnapshotDigest')) {
    violations.push('the registry step must bind the admitted snapshot generation (ADR-0286)')
  }
  if (!registryText.includes("if (claiming.length !== 1) return { state: 'unavailable' }")) {
    violations.push('an ambiguous or absent operation mapping must answer unavailable, never a guess')
  }
  if ((registryText.match(/state: 'denied'/gu) ?? []).length !== 1
    || !registryText.includes("if (entry.state === 'disabled' || entry.state === 'revoked') return { state: 'denied' }")) {
    violations.push('only disabled / revoked entries may deny; candidate and mismatches answer unavailable')
  }
  if (!registryText.includes('capability.adapterMappingDigest !== mappingDigest')
    || !registryText.includes('capability.registryDescriptorDigest !== capabilityRegistryDescriptorDigest(entry)')) {
    violations.push('the registry step must cross-check the requirement declaration against the snapshot entry')
  }
  if (!registryText.includes('mapping:${snapshot.snapshotId}:${mappingDigest}')) {
    violations.push('the mapping ref must bind the sealed snapshot id and the adapter mapping digest')
  }
  if (!derivationText.includes('export function capabilityAdapterMappingDigest')
    || !derivationText.includes('export function capabilityRegistryDescriptorDigest')
    || !inventoryText.includes("from './capability-entry-derivation.js'")
    || !registryText.includes("from '../runtime/capability-entry-derivation.js'")) {
    violations.push('the derivation forma must stay single-sourced across the inventory producer and the registry step')
  }
  return violations
}

function extractFunctionBlock(text, functionName) {
  if (typeof text !== 'string') return null
  const marker = `function ${functionName}(`
  const start = text.indexOf(marker)
  if (start < 0) return null
  const next = text.indexOf('\nfunction ', start + marker.length)
  const end = next < 0 ? text.length : next
  return text.slice(start, end)
}

function bootstrapLocalSystemAdmissionViolations(mainAppServiceText) {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the local-system runner must import the admitted kernel from appservice/local-system-admission.ts')
  }
  if (!mainAppServiceText.includes('bootstrapRead: createLocalSystemBootstrapRunner(options)')) {
    violations.push('the service assembly must forward bootstrapRead: createLocalSystemBootstrapRunner(options)')
  }
  const block = extractFunctionBlock(mainAppServiceText, 'createLocalSystemBootstrapRunner')
  if (block === null) return [...violations, 'createLocalSystemBootstrapRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemRead<LocalSystemBootstrapState>({')) {
    violations.push('the local-system runner must enter admitLocalSystemRead with the closed bootstrap DTO type')
  }
  const serviceJsonCalls = [...block.matchAll(/serviceJson\(/gu)].length
  if (serviceJsonCalls !== 2) {
    violations.push('the local-system runner must answer with exactly two serviceJson exits (the kernel value or the stable denial)')
  }
  if (!block.includes('serviceJson(result.value, 200)')) {
    violations.push('the local-system success exit must be the admitted kernel value')
  }
  if (!block.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
    violations.push('the local-system denial exit must derive every field from the kernel result')
  }
  if (block.includes('new Response(')) {
    violations.push('the local-system runner must answer only through serviceJson')
  }
  if (block.includes('options.vault.snapshot') || block.includes('...options.vault') || block.includes('identitySession')) {
    violations.push('the local-system runner must not read the vault snapshot, identity session, or spread vault state')
  }
  if (!block.includes('options.callerBinding')) {
    violations.push('the local-system runner must derive its caller fact from the request-scoped binding')
  }
  if (!block.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
    violations.push('the local-system runner must verify a ready, uncontaminated frame before the read')
  }
  if (!block.includes("if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }")) {
    violations.push('the local-system runner must re-verify a ready, uncontaminated frame after the read')
  }
  if (!block.includes('frame.generation === frameGeneration')) {
    violations.push('the local-system runner must re-check the frame generation after the read')
  }
  if (!block.includes('options.vault.status() !== beforeStatus')) {
    violations.push('the local-system runner must discard a read that raced an identity change')
  }
  if (!block.includes('options.viewState?.status')) {
    violations.push('the local-system runtime status must come from the assembled view state')
  }
  if (block.includes('displayName') || /\bmatterRef\b/u.test(block) || /\bworkspaceRoot\b/u.test(block)) {
    violations.push('the local-system runner must not carry names, matter or workspace authority')
  }
  return violations
}

function devicePreferencesAdmissionViolations(mainAppServiceText) {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the device-preferences runner must import the admitted local-system kernel')
  }
  if (!mainAppServiceText.includes('devicePreferencesRead: createDevicePreferencesRunner(options)')) {
    violations.push('the service assembly must forward devicePreferencesRead: createDevicePreferencesRunner(options)')
  }
  const block = extractFunctionBlock(mainAppServiceText, 'createDevicePreferencesRunner')
  if (block === null) return [...violations, 'createDevicePreferencesRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemRead<DevicePreferencesState>({')) {
    violations.push('the device-preferences runner must enter admitLocalSystemRead with its exact DTO type')
  }
  if (!block.includes("unavailableCode: 'device-preferences-unavailable'")) {
    violations.push('the device-preferences runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesReadValue: isDevicePreferencesState')) {
    violations.push('the device-preferences runner must validate the exact device DTO')
  }
  const serviceJsonCalls = [...block.matchAll(/serviceJson\(/gu)].length
  if (serviceJsonCalls !== 2) {
    violations.push('the device-preferences runner must answer with exactly two serviceJson exits')
  }
  if (!block.includes('serviceJson(result.value, 200)')) {
    violations.push('the device-preferences success exit must be the admitted kernel value')
  }
  if (!block.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
    violations.push('the device-preferences denial exit must derive every field from the kernel result')
  }
  if (block.includes('new Response(')) {
    violations.push('the device-preferences runner must answer only through serviceJson')
  }
  if (!block.includes('options.callerBinding')) {
    violations.push('the device-preferences runner must derive its caller fact from the request-scoped binding')
  }
  if (!block.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
    violations.push('the device-preferences runner must verify a ready, uncontaminated frame before the read')
  }
  if (!block.includes("if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }")) {
    violations.push('the device-preferences runner must re-verify a ready, uncontaminated frame after the read')
  }
  if (!block.includes('frame.generation === frameGeneration')) {
    violations.push('the device-preferences runner must re-check the frame generation after the read')
  }
  if (!block.includes('options.vault.status() !== beforeStatus')) {
    violations.push('the device-preferences runner must discard a read that raced an identity change')
  }
  if (!block.includes('const preferences = options.preferences?.()')) {
    violations.push('the device-preferences runner must read the main-owned preference projection')
  }
  for (const projection of [
    'requested: preferences.requested',
    'savedAt: preferences.savedAt',
    'effectiveTheme: preferences.effectiveTheme',
  ]) {
    if (!block.includes(projection)) violations.push(`the device-preferences DTO must project ${projection}`)
  }
  if (block.includes('options.preferencesSave') || block.includes('preferences.save(')) {
    violations.push('the device-preferences GET runner must not call a preference mutation port')
  }
  if (/\bsystemDark\b|\bapplies\b|\bdisplayName\b|\bidentitySession\b|\bmatterRef\b|\bworkspaceRoot\b/u.test(block)) {
    violations.push('the device-preferences runner must not widen its exact device-only DTO or authority')
  }
  // The validator pins are scoped to the validator's own function: another guard carrying the
  // same idiom must never stand in for the device DTO contract.
  const validatorBlock = extractFunctionBlock(mainAppServiceText, 'isDevicePreferencesState') ?? ''
  // ADR-0440: the inner DTO gained `style` (the ninth display preference). The outer three keys are
  // unchanged, so both levels are still pinned exactly — the pin just names the current set.
  if (!validatorBlock.includes("hasExactKeys(record, ['effectiveTheme', 'requested', 'savedAt'])")
    || !validatorBlock.includes("hasExactKeys(fields, ['contentWidth', 'density', 'fileIcons', 'fontStyle', 'iconAppearance', 'language', 'style', 'terminalTheme', 'theme'])")) {
    violations.push('the device-preferences validator must keep both DTO levels exact')
  }
  if (!validatorBlock.includes('record.savedAt === null || isCanonicalIsoTimestamp(record.savedAt)')) {
    violations.push('the device-preferences validator must require canonical ISO savedAt values')
  }
  return violations
}

/** The settings route's exact read + write source contract. One path, two method
 *  records, both behind the local-system admission family — the read half over the sealed
 *  families document, the write half over the same admission with the save port as its kernel. */
function settingsAdmissionViolations(mainAppServiceText) {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the settings runners must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('settingsRead: createSettingsReadRunner(options)')) {
    violations.push('the service assembly must forward settingsRead: createSettingsReadRunner(options)')
  }
  if (!mainAppServiceText.includes('settingsWrite: createSettingsWriteRunner(options)')) {
    violations.push('the service assembly must forward settingsWrite: createSettingsWriteRunner(options)')
  }
  const readBlock = extractFunctionBlock(mainAppServiceText, 'createSettingsReadRunner')
  if (readBlock === null) return [...violations, 'createSettingsReadRunner is missing from the main app-service assembly']
  if (!readBlock.includes("admitLocalSystemRead<{ readonly state: 'read', readonly savedAt: string | null, readonly families: SettingsFamilies }>({")) {
    violations.push('the settings read runner must enter admitLocalSystemRead with its exact DTO type')
  }
  if (!readBlock.includes("unavailableCode: 'settings-unavailable'")) {
    violations.push('the settings read runner must use its route-specific unavailable code')
  }
  if (!readBlock.includes('validatesReadValue: isSettingsStoredRead')) {
    violations.push('the settings read runner must validate the exact stored DTO')
  }
  const readServiceJsonCalls = [...readBlock.matchAll(/serviceJson\(/gu)].length
  if (readServiceJsonCalls !== 2) {
    violations.push('the settings read runner must answer with exactly two serviceJson exits')
  }
  if (!readBlock.includes('serviceJson(result.value, 200)')) {
    violations.push('the settings read success exit must be the admitted kernel value')
  }
  if (!readBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
    violations.push('the settings read denial exit must derive every field from the kernel result')
  }
  if (!readBlock.includes('options.callerBinding')) {
    violations.push('the settings read runner must derive its caller fact from the request-scoped binding')
  }
  if (!readBlock.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
    violations.push('the settings read runner must verify a ready, uncontaminated frame before the read')
  }
  if (!readBlock.includes('frame.generation === frameGeneration')) {
    violations.push('the settings read runner must re-check the frame generation after the read')
  }
  if (!readBlock.includes('options.vault.status() !== beforeStatus')) {
    violations.push('the settings read runner must discard a read that raced an identity change')
  }
  if (!readBlock.includes('const settings = options.settings?.()')) {
    violations.push('the settings read runner must read the main-owned settings projection')
  }
  for (const projection of ["state: 'read' as const", 'savedAt: settings.savedAt', 'families: settings.families']) {
    if (!readBlock.includes(projection)) violations.push(`the settings read DTO must project ${projection}`)
  }
  if (readBlock.includes('options.settingsSave')) {
    violations.push('the settings read runner must not call the settings write port')
  }
  const writeBlock = extractFunctionBlock(mainAppServiceText, 'createSettingsWriteRunner')
  if (writeBlock === null) return [...violations, 'createSettingsWriteRunner is missing from the main app-service assembly']
  if (!writeBlock.includes("admitLocalSystemWrite<{ readonly state: 'saved', readonly family: 'general' | 'shortcuts' | 'usage' | 'onboarding' | 'notifications' | 'tokenLimits', readonly savedAt: string | null }>({")) {
    violations.push('the settings write runner must enter admitLocalSystemWrite with its exact receipt type')
  }
  if (!writeBlock.includes("unavailableCode: 'settings-unavailable'")) {
    violations.push('the settings write runner must use its route-specific unavailable code')
  }
  if (!writeBlock.includes('validatesWriteValue: isSettingsSavedReceipt')) {
    violations.push('the settings write runner must validate the exact save receipt')
  }
  const writeServiceJsonCalls = [...writeBlock.matchAll(/serviceJson\(/gu)].length
  if (writeServiceJsonCalls !== 2) {
    violations.push('the settings write runner must answer with exactly two serviceJson exits')
  }
  if (!writeBlock.includes('serviceJson(result.value, 200)')) {
    violations.push('the settings write success exit must be the admitted kernel value')
  }
  if (!writeBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
    violations.push('the settings write denial exit must derive every field from the kernel result')
  }
  if (!writeBlock.includes('const saved = options.settingsSave?.(request)')) {
    violations.push('the settings write runner must save through the main-owned settings port')
  }
  if (!writeBlock.includes('options.vault.status() !== beforeStatus')) {
    violations.push('the settings write runner must discard a write that raced an identity change')
  }
  if (!writeBlock.includes('frame.generation === frameGeneration')) {
    violations.push('the settings write runner must re-check the frame generation after the write')
  }
  const readGuard = extractFunctionBlock(mainAppServiceText, 'isSettingsStoredRead')
  if (readGuard === null || !readGuard.includes('record.savedAt !== null && !isCanonicalIsoTimestamp(record.savedAt)')) {
    violations.push('the settings read validator must require canonical ISO savedAt values')
  }
  return violations
}

/** P04: the extensions route's exact read source contract — one kernel call, one closed DTO,
 *  the route-specific unavailable code, and no write port anywhere near it. */
function extensionsAdmissionViolations(mainAppServiceText) {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the extensions runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('extensionsRead: createExtensionsReadRunner(options)')) {
    violations.push('the service assembly must forward extensionsRead: createExtensionsReadRunner(options)')
  }
  const block = extractFunctionBlock(mainAppServiceText, 'createExtensionsReadRunner')
  if (block === null) return [...violations, 'createExtensionsReadRunner is missing from the main app-service assembly']
  if (!block.includes("admitLocalSystemRead<{ readonly state: 'read', readonly capturedAt: string, readonly entries: ExtensionsEntries, readonly runtime: ExtensionsRuntimeState }>({")) {
    violations.push('the extensions runner must enter admitLocalSystemRead with its exact DTO type')
  }
  if (!block.includes("unavailableCode: 'extensions-store-unavailable'")) {
    violations.push('the extensions runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesReadValue: isExtensionsStoredRead')) {
    violations.push('the extensions runner must validate the exact stored DTO')
  }
  const serviceJsonCalls = [...block.matchAll(/serviceJson\(/gu)].length
  if (serviceJsonCalls !== 2) {
    violations.push('the extensions runner must answer with exactly two serviceJson exits')
  }
  if (!block.includes('serviceJson(result.value, 200)')) {
    violations.push('the extensions success exit must be the admitted kernel value')
  }
  if (!block.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
    violations.push('the extensions denial exit must derive every field from the kernel result')
  }
  if (!block.includes('options.callerBinding')) {
    violations.push('the extensions runner must derive its caller fact from the request-scoped binding')
  }
  if (!block.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
    violations.push('the extensions runner must verify a ready, uncontaminated frame before the read')
  }
  if (!block.includes('frame.generation === frameGeneration')) {
    violations.push('the extensions runner must re-check the frame generation after the read')
  }
  if (!block.includes('options.vault.status() !== beforeStatus')) {
    violations.push('the extensions runner must discard a read that raced an identity change')
  }
  if (!block.includes('const extensions = options.extensions?.()')) {
    violations.push('the extensions runner must read the main-owned extensions projection')
  }
  for (const projection of ["state: 'read' as const", 'capturedAt: extensions.capturedAt', 'entries: extensions.entries', 'runtime']) {
    if (!block.includes(projection)) violations.push(`the extensions DTO must project ${projection}`)
  }
  if (!block.includes('options.pluginInventory')) {
    violations.push('the extensions runner must fold the host pluginManager inventory port (ADR-0477)')
  }
  if (block.includes('settingsSave') || block.includes('extensionsSave') || block.includes('installBundle') || block.includes('setPluginEnabled')) {
    violations.push('the extensions read runner must not call a write port or an install action')
  }
  return violations
}

/** T16 (ADR-0477): the community catalog read runner — same local-system contract as the
 *  extensions read, plus the provider-level query/limit forward. Only the 'read' variant
 *  may leave as a wire value; the unavailable variant degrades to the named code. */
function extensionsCatalogAdmissionViolations(mainAppServiceText) {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the catalog runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('extensionsCatalogRead: createExtensionsCatalogReadRunner(options)')) {
    violations.push('the service assembly must forward extensionsCatalogRead: createExtensionsCatalogReadRunner(options)')
  }
  const block = extractFunctionBlock(mainAppServiceText, 'createExtensionsCatalogReadRunner')
  if (block === null) return [...violations, 'createExtensionsCatalogReadRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemRead<PluginCatalogReadValue>({')) {
    violations.push('the catalog runner must enter admitLocalSystemRead with its exact DTO type')
  }
  if (!block.includes("unavailableCode: 'plugin-catalog-unavailable'")) {
    violations.push('the catalog runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesReadValue: isPluginCatalogReadValue')) {
    violations.push('the catalog runner must validate the exact read DTO')
  }
  const serviceJsonCalls = [...block.matchAll(/serviceJson\(/gu)].length
  if (serviceJsonCalls !== 2) {
    violations.push('the catalog runner must answer with exactly two serviceJson exits')
  }
  if (!block.includes('serviceJson(result.value, 200)')) {
    violations.push('the catalog success exit must be the admitted kernel value')
  }
  if (!block.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
    violations.push('the catalog denial exit must derive every field from the kernel result')
  }
  if (!block.includes('options.callerBinding')) {
    violations.push('the catalog runner must derive its caller fact from the request-scoped binding')
  }
  if (!block.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
    violations.push('the catalog runner must verify a ready, uncontaminated frame before the read')
  }
  if (!block.includes('frame.generation === frameGeneration')) {
    violations.push('the catalog runner must re-check the frame generation after the read')
  }
  if (!block.includes('options.vault.status() !== beforeStatus')) {
    violations.push('the catalog runner must discard a read that raced an identity change')
  }
  if (!block.includes('options.pluginCatalog === undefined')) {
    violations.push('the catalog runner must fail closed when the main-owned reader is absent')
  }
  for (const projection of ['query: catalog.query', 'total: catalog.total', 'items: catalog.items']) {
    if (!block.includes(projection)) violations.push(`the catalog DTO must project ${projection}`)
  }
  if (block.includes('settingsSave') || block.includes('extensionsSave') || block.includes('installBundle')) {
    violations.push('the catalog read runner must not call a write port or an install action')
  }
  return violations
}

/** T6: the extensions/mcp read+write pair. Both runners live in local-system-runners.ts and must
 *  ride the admitted kernels — the read folds the patch rows with the live tool registry, the
 *  write rewrites the client rows after the closed grammar re-judged the candidate fields. */
function mcpAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!localSystemRunnersText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the mcp runners must import the admitted local-system kernels')
  }
  for (const assembly of ['mcpRead: createMcpReadRunner(options)', 'mcpWrite: createMcpWriteRunner(options)']) {
    if (!mainAppServiceText.includes(assembly)) {
      violations.push(`the service assembly must forward ${assembly}`)
    }
  }
  const readBlock = extractFunctionBlock(localSystemRunnersText, 'createMcpReadRunner')
  if (readBlock === null) {
    violations.push('createMcpReadRunner is missing from the local-system runners')
  } else {
    if (!readBlock.includes('admitLocalSystemRead<')) {
      violations.push('the mcp read runner must enter admitLocalSystemRead')
    }
    if (!readBlock.includes("unavailableCode: 'mcp-store-unavailable'")) {
      violations.push('the mcp read runner must use its route-specific unavailable code')
    }
    if (!readBlock.includes('validatesReadValue: isMcpReadValue')) {
      violations.push('the mcp read runner must validate the exact read DTO')
    }
    for (const exit of [
      'serviceJson(result.value, 200)',
      'serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)',
    ]) {
      if (!readBlock.includes(exit)) violations.push(`the mcp read runner must answer ${exit}`)
    }
    if (!readBlock.includes('options.callerBinding')) {
      violations.push('the mcp read runner must derive its caller fact from the request-scoped binding')
    }
    if (!readBlock.includes('!frame.ready || frame.contaminated')) {
      violations.push('the mcp read runner must verify a ready, uncontaminated frame')
    }
    if (!readBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the mcp read runner must re-check the frame generation after the read')
    }
    if (!readBlock.includes('options.vault?.status() !== beforeStatus')) {
      violations.push('the mcp read runner must discard a read that raced an identity change')
    }
    if (!readBlock.includes('options.mcpCatalog')) {
      violations.push('the mcp read runner must read through the main-owned catalog port')
    }
  }
  const writeBlock = extractFunctionBlock(localSystemRunnersText, 'createMcpWriteRunner')
  if (writeBlock === null) {
    violations.push('createMcpWriteRunner is missing from the local-system runners')
  } else {
    if (!writeBlock.includes('admitLocalSystemWrite<McpWriteOutcome>({')) {
      violations.push('the mcp write runner must enter admitLocalSystemWrite with its exact outcome type')
    }
    if (!writeBlock.includes("unavailableCode: 'mcp-store-unavailable'")) {
      violations.push('the mcp write runner must use its route-specific unavailable code')
    }
    if (!writeBlock.includes('validatesWriteValue: isMcpWriteOutcome')) {
      violations.push('the mcp write runner must validate the exact receipt-or-refusal shape')
    }
    for (const port of ['options.mcpSave', 'options.mcpDelete', 'options.mcpProbe', 'options.mcpRestartHost']) {
      if (!writeBlock.includes(port)) violations.push(`the mcp write runner must write through ${port}`)
    }
    if (!writeBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the mcp write runner must re-check the frame generation after the write')
    }
  }
  return violations
}

/** T17 (ADR-0486): the extensions/install read+write pair. The read folds the install ledger,
 *  the mount rows and the active-generation dependency proof; the write is the named install
 *  act whose ledger+mount commit precedes the sealed-generation transaction. Both runners live
 *  in local-system-runners.ts and must ride the admitted kernels — domain refusals (busy,
 *  incompatible, already-installed, packaged) arrive on the 200 write receipt, never as a
 *  transport error. */
function pluginInstallAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!localSystemRunnersText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the plugin-install runners must import the admitted local-system kernels')
  }
  for (const assembly of ['pluginInstallRead: createPluginInstallReadRunner(options)', 'pluginInstallWrite: createPluginInstallWriteRunner(options)']) {
    if (!mainAppServiceText.includes(assembly)) {
      violations.push(`the service assembly must forward ${assembly}`)
    }
  }
  const readBlock = extractFunctionBlock(localSystemRunnersText, 'createPluginInstallReadRunner')
  if (readBlock === null) {
    violations.push('createPluginInstallReadRunner is missing from the local-system runners')
  } else {
    if (!readBlock.includes('admitLocalSystemRead<')) {
      violations.push('the plugin-install read runner must enter admitLocalSystemRead')
    }
    if (!readBlock.includes("unavailableCode: 'plugin-install-unavailable'")) {
      violations.push('the plugin-install read runner must use its route-specific unavailable code')
    }
    if (!readBlock.includes('validatesReadValue: isPluginInstallReadValue')) {
      violations.push('the plugin-install read runner must validate the exact read DTO')
    }
    for (const exit of [
      'serviceJson(result.value, 200)',
      'serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)',
    ]) {
      if (!readBlock.includes(exit)) violations.push(`the plugin-install read runner must answer ${exit}`)
    }
    if (!readBlock.includes('options.callerBinding')) {
      violations.push('the plugin-install read runner must derive its caller fact from the request-scoped binding')
    }
    if (!readBlock.includes('!frame.ready || frame.contaminated')) {
      violations.push('the plugin-install read runner must verify a ready, uncontaminated frame')
    }
    if (!readBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the plugin-install read runner must re-check the frame generation after the read')
    }
    if (!readBlock.includes('options.pluginInstallStatus')) {
      violations.push('the plugin-install read runner must read through the main-owned status port')
    }
  }
  const writeBlock = extractFunctionBlock(localSystemRunnersText, 'createPluginInstallWriteRunner')
  if (writeBlock === null) {
    violations.push('createPluginInstallWriteRunner is missing from the local-system runners')
  } else {
    if (!writeBlock.includes('admitLocalSystemWrite<PluginInstallWriteOutcome>({')) {
      violations.push('the plugin-install write runner must enter admitLocalSystemWrite with its exact outcome type')
    }
    if (!writeBlock.includes("unavailableCode: 'plugin-install-unavailable'")) {
      violations.push('the plugin-install write runner must use its route-specific unavailable code')
    }
    if (!writeBlock.includes('validatesWriteValue: isPluginInstallWriteValue')) {
      violations.push('the plugin-install write runner must validate the exact receipt-or-refusal shape')
    }
    if (!writeBlock.includes('options.pluginInstall')) {
      violations.push('the plugin-install write runner must write through the main-owned install port')
    }
    if (!writeBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the plugin-install write runner must re-check the frame generation after the write')
    }
  }
  return violations
}

/** T12: the same family for the knowledge-base create. The pins are the ones that would still hold
 *  if the runner were rewired tomorrow: the exact kernel, the route-specific code, the receipt
 *  validator, the two serviceJson exits, and the frame generation re-check after the write. */
function knowledgeAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the knowledge runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('knowledgeWrite: createKnowledgeWriteRunner(options)')) {
    violations.push('the service assembly must forward knowledgeWrite: createKnowledgeWriteRunner(options)')
  }
  const block = extractFunctionBlock(mainAppServiceText, 'createKnowledgeWriteRunner')
  if (block === null) return [...violations, 'createKnowledgeWriteRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemWrite<KnowledgeWriteOutcome>({')) {
    violations.push('the knowledge runner must enter admitLocalSystemWrite with its exact outcome type')
  }
  if (!block.includes("unavailableCode: 'knowledge-store-unavailable'")) {
    violations.push('the knowledge runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesWriteValue: isKnowledgeWriteOutcome')) {
    violations.push('the knowledge runner must validate the exact write outcome')
  }
  const serviceJsonCalls = [...block.matchAll(/serviceJson\(/gu)].length
  if (serviceJsonCalls !== 2) {
    violations.push('the knowledge runner must answer with exactly two serviceJson exits')
  }
  if (!block.includes('serviceJson(result.value, 200)')) {
    violations.push('the knowledge success exit must be the admitted kernel value')
  }
  if (!block.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
    violations.push('the knowledge denial exit must derive every field from the kernel result')
  }
  if (!block.includes('options.callerBinding')) {
    violations.push('the knowledge runner must derive its caller fact from the request-scoped binding')
  }
  if (!block.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
    violations.push('the knowledge runner must verify a ready, uncontaminated frame before the write')
  }
  if (!block.includes('frame.generation === frameGeneration')) {
    violations.push('the knowledge runner must re-check the frame generation after the write')
  }
  if (!block.includes('const saved = options.knowledgeCreate?.(request)')) {
    violations.push('the knowledge runner must write through the main-owned create port')
  }
  if (block.includes('readKnowledgeBases')) {
    violations.push('the knowledge write runner must not read the projection')
  }
  // R8: the detail read half has its own runner and its own assembly line; a missing read runner
  // would leave the GET method answering the write route's denial.
  const readBlock = extractFunctionBlock(localSystemRunnersText, 'createKnowledgeReadRunner')
  if (readBlock === null) {
    violations.push('createKnowledgeReadRunner is missing from the main app-service assembly')
  } else {
    if (!mainAppServiceText.includes('knowledgeRead: createKnowledgeReadRunner(options)')) {
      violations.push('the service assembly must forward knowledgeRead: createKnowledgeReadRunner(options)')
    }
    if (!readBlock.includes('admitLocalSystemRead<KnowledgeBaseDetail>({')) {
      violations.push('the knowledge detail read must enter admitLocalSystemRead with its exact DTO type')
    }
    if (!readBlock.includes('validatesReadValue: isKnowledgeBaseDetail')) {
      violations.push('the knowledge detail read must validate the exact detail DTO')
    }
    if (!readBlock.includes('options.knowledgeRead?.(request)')) {
      violations.push('the knowledge detail read must read through the main-owned port')
    }
  }
  return violations
}

/** E2E-12 (A07): explicit on-demand repoWiki generator behind local-system write admission. */
function repoWikiGenerateAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes('repoWikiGenerate: createRepoWikiGenerateRunner(options)')) {
    violations.push('the service assembly must forward repoWikiGenerate: createRepoWikiGenerateRunner(options)')
  }
  const block = extractFunctionBlock(localSystemRunnersText, 'createRepoWikiGenerateRunner')
  if (block === null) return [...violations, 'createRepoWikiGenerateRunner is missing from the local-system runners assembly']
  if (!block.includes('admitLocalSystemWrite<RepoWikiGenerateOutcome>({')) {
    violations.push('the repoWiki runner must enter admitLocalSystemWrite with RepoWikiGenerateOutcome')
  }
  if (!block.includes("unavailableCode: 'repo-wiki-store-unavailable'")) {
    violations.push('the repoWiki runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesWriteValue: isRepoWikiGenerateOutcome')) {
    violations.push('the repoWiki runner must validate the closed RepoWikiGenerateOutcome shape')
  }
  if (!block.includes('const written = await options.repoWikiGenerate?.(request)')) {
    violations.push('the repoWiki runner must write through the main-owned repoWikiGenerate port')
  }
  return violations
}

/** R5: the acceptance decision write. Pinned like the other device-local writes, plus the one
 *  rule this family exists for: the refusal values (`acceptance-locked`, …) must travel as a
 *  written outcome, never be folded into the store-unavailable exit. */
function acceptanceAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the acceptance runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('acceptanceDecide: createAcceptanceDecideRunner(options)')) {
    violations.push('the service assembly must forward acceptanceDecide: createAcceptanceDecideRunner(options)')
  }
  const block = extractFunctionBlock(localSystemRunnersText, 'createAcceptanceDecideRunner')
  if (block === null) return [...violations, 'createAcceptanceDecideRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemWrite<AcceptanceDecideOutcome>({')) {
    violations.push('the acceptance runner must enter admitLocalSystemWrite with its exact outcome type')
  }
  if (!block.includes("unavailableCode: 'acceptance-store-unavailable'")) {
    violations.push('the acceptance runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesWriteValue: isAcceptanceDecideOutcome')) {
    violations.push('the acceptance runner must validate the exact decision outcome')
  }
  if (!block.includes('const written = options.acceptanceDecide?.(request)')) {
    violations.push('the acceptance runner must write through the main-owned decision port')
  }
  if (block.includes("reason === 'acceptance-locked'")) {
    violations.push('the acceptance runner must not special-case a refusal; the store outcome travels whole')
  }
  return violations
}

/** R10: the notification write family. Pinned exactly like the acceptance family: the same
 *  admitted kernel, its own unavailable code, a closed receipt validator, and the main-owned
 *  port as the only writer. */
function notificationAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the notification runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('notificationWrite: createNotificationWriteRunner(options)')) {
    violations.push('the service assembly must forward notificationWrite: createNotificationWriteRunner(options)')
  }
  const block = extractFunctionBlock(localSystemRunnersText, 'createNotificationWriteRunner')
  if (block === null) return [...violations, 'createNotificationWriteRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemWrite<NotificationWriteOutcome>({')) {
    violations.push('the notification runner must enter admitLocalSystemWrite with its exact outcome type')
  }
  if (!block.includes("unavailableCode: 'notification-store-unavailable'")) {
    violations.push('the notification runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesWriteValue: isNotificationWriteOutcome')) {
    violations.push('the notification runner must validate the exact receipt-or-refusal shape')
  }
  if (!block.includes('const written = options.notificationWrite?.(request)')) {
    violations.push('the notification runner must write through the main-owned notification port')
  }
  return violations
}

/** R11: the automation write family. Same pin as the notification family; the scheduler itself is
 *  verified by its own spec, not by this route matrix. */
function automationAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the automation runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('automationWrite: createAutomationWriteRunner(options)')) {
    violations.push('the service assembly must forward automationWrite: createAutomationWriteRunner(options)')
  }
  const block = extractFunctionBlock(localSystemRunnersText, 'createAutomationWriteRunner')
  if (block === null) return [...violations, 'createAutomationWriteRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemWrite<AutomationWriteOutcome>({')) {
    violations.push('the automation runner must enter admitLocalSystemWrite with its exact outcome type')
  }
  if (!block.includes("unavailableCode: 'automation-store-unavailable'")) {
    violations.push('the automation runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesWriteValue: isAutomationWriteOutcome')) {
    violations.push('the automation runner must validate the exact receipt-or-refusal shape')
  }
  if (!block.includes('const written = options.automationWrite?.(request)')) {
    violations.push('the automation runner must write through the main-owned automation port')
  }
  return violations
}

/** T9: the domain Ticket decide write. Same pin as the automation family — the runner
 *  must ride admitLocalSystemWrite with its own unavailable code, validate the exact
 *  outcome shape, and write through the main-owned domainDecide port. */
function domainAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the domain runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('domainWrite: createDomainWriteRunner(options)')) {
    violations.push('the service assembly must forward domainWrite: createDomainWriteRunner(options)')
  }
  const block = extractFunctionBlock(localSystemRunnersText, 'createDomainWriteRunner')
  if (block === null) return [...violations, 'createDomainWriteRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemWrite<DomainTicketWriteOutcome>({')) {
    violations.push('the domain runner must enter admitLocalSystemWrite with its exact outcome type')
  }
  if (!block.includes("unavailableCode: 'domain-store-unavailable'")) {
    violations.push('the domain runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesWriteValue: isDomainTicketWriteOutcome')) {
    violations.push('the domain runner must validate the exact receipt-or-refusal shape')
  }
  if (!block.includes('const written = await options.domainDecide?.(request)')) {
    violations.push('the domain runner must write through the main-owned domain decide port')
  }
  return violations
}

/** B03: the approval-grant revoke. Same pin as the notification family — the runner must ride
 *  admitLocalSystemWrite with its own unavailable code and validate the exact outcome shape. */
function approvalGrantRevokeAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the approval-grant runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('approvalGrantRevoke: createApprovalGrantRevokeRunner(options)')) {
    violations.push('the service assembly must forward approvalGrantRevoke: createApprovalGrantRevokeRunner(options)')
  }
  const block = extractFunctionBlock(localSystemRunnersText, 'createApprovalGrantRevokeRunner')
  if (block === null) return [...violations, 'createApprovalGrantRevokeRunner is missing from the local-system runners']
  if (!block.includes('admitLocalSystemWrite<ApprovalGrantRevokeOutcome>({')) {
    violations.push('the approval-grant runner must enter admitLocalSystemWrite with its exact outcome type')
  }
  if (!block.includes("unavailableCode: 'approval-grants-unavailable'")) {
    violations.push('the approval-grant runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesWriteValue: isApprovalGrantRevokeOutcome')) {
    violations.push('the approval-grant runner must validate the exact receipt-or-refusal shape')
  }
  if (!block.includes('const written = options.approvalGrantRevoke?.(request)')) {
    violations.push('the approval-grant runner must write through the main-owned grant port')
  }
  return violations
}

/** QDR.P07: the collaboration write family. Same shape as the knowledge pins, plus the one thing
 *  that family does not have: a domain refusal must stay distinguishable from an admission
 *  failure, so the runner must accept the refusal as a written value and answer with its own code
 *  rather than collapsing every failure into store-unavailable. */
function collaborationAdmissionViolations(mainAppServiceText) {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the collaboration runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('collaborationWrite: createCollaborationWriteRunner(options)')) {
    violations.push('the service assembly must forward collaborationWrite: createCollaborationWriteRunner(options)')
  }
  const block = extractFunctionBlock(mainAppServiceText, 'createCollaborationWriteRunner')
  if (block === null) return [...violations, 'createCollaborationWriteRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemWrite<CollaborationWriteOutcome>({')) {
    violations.push('the collaboration runner must enter admitLocalSystemWrite with its exact outcome type')
  }
  if (!block.includes("unavailableCode: 'collaboration-store-unavailable'")) {
    violations.push('the collaboration runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesWriteValue: isCollaborationWriteOutcome')) {
    violations.push('the collaboration runner must validate the exact receipt-or-refusal shape')
  }
  const serviceJsonCalls = [...block.matchAll(/serviceJson\(/gu)].length
  if (serviceJsonCalls !== 2) {
    violations.push('the collaboration runner must answer with exactly two serviceJson exits')
  }
  if (!block.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
    violations.push('the collaboration denial exit must derive every field from the kernel result')
  }
  if (!block.includes('options.callerBinding')) {
    violations.push('the collaboration runner must derive its caller fact from the request-scoped binding')
  }
  if (!block.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
    violations.push('the collaboration runner must verify a ready, uncontaminated frame before the write')
  }
  if (!block.includes('frame.generation === frameGeneration')) {
    violations.push('the collaboration runner must re-check the frame generation after the write')
  }
  if (!block.includes('const written = options.collaborationWrite?.(request)')) {
    violations.push('the collaboration runner must write through the main-owned collaboration port')
  }
  if (!block.includes('isCollaborationRejection(result.value)')) {
    violations.push('the collaboration runner must keep a domain refusal distinguishable from an admission failure')
  }
  return violations
}

/** R12: the diagnostics export read. Same device-local kernel as the knowledge detail read; the
 *  closed bundle type and its own unavailable code are pinned so the raw readout (which carries
 *  the machine data root) cannot be returned in its place. */
function diagnosticsExportAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the diagnostics runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('diagnosticsExport: createDiagnosticsExportRunner(options)')) {
    violations.push('the service assembly must forward diagnosticsExport: createDiagnosticsExportRunner(options)')
  }
  const block = extractFunctionBlock(localSystemRunnersText, 'createDiagnosticsExportRunner')
  if (block === null) return [...violations, 'createDiagnosticsExportRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemRead<DiagnosticBundle>({')) {
    violations.push('the diagnostics runner must enter admitLocalSystemRead with the closed bundle type')
  }
  if (!block.includes("unavailableCode: 'diagnostics-unavailable'")) {
    violations.push('the diagnostics runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesReadValue: isDiagnosticBundle')) {
    violations.push('the diagnostics runner must validate the closed bundle shape')
  }
  if (!block.includes('const bundle = options.diagnosticsExport?.()')) {
    violations.push('the diagnostics runner must read through the main-owned diagnostics port')
  }
  return violations
}

/** NA-06: open crash-dumps directory behind the same local-system read admission. */
function diagnosticsOpenCrashDumpsAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes('diagnosticsOpenCrashDumps: createDiagnosticsOpenCrashDumpsRunner(options)')) {
    violations.push('the service assembly must forward diagnosticsOpenCrashDumps: createDiagnosticsOpenCrashDumpsRunner(options)')
  }
  const block = extractFunctionBlock(localSystemRunnersText, 'createDiagnosticsOpenCrashDumpsRunner')
  if (block === null) return [...violations, 'createDiagnosticsOpenCrashDumpsRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemRead<DiagnosticsOpenCrashDumpsOutcome>({')) {
    violations.push('the diagnostics crash-dumps runner must enter admitLocalSystemRead with DiagnosticsOpenCrashDumpsOutcome')
  }
  if (!block.includes("unavailableCode: 'diagnostics-unavailable'")) {
    violations.push('the diagnostics crash-dumps runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesReadValue: isDiagnosticsOpenCrashDumpsOutcome')) {
    violations.push('the diagnostics crash-dumps runner must validate the closed outcome shape')
  }
  if (!block.includes('options.diagnosticsOpenCrashDumps')) {
    violations.push('the diagnostics crash-dumps runner must call options.diagnosticsOpenCrashDumps')
  }
  return violations
}

/** CUX-15: cross-matter attention read behind local-system read admission. */
function attentionReadAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes('attentionRead: createAttentionReadRunner(options)')) {
    violations.push('the service assembly must forward attentionRead: createAttentionReadRunner(options)')
  }
  const block = extractFunctionBlock(localSystemRunnersText, 'createAttentionReadRunner')
  if (block === null) return [...violations, 'createAttentionReadRunner is missing from the local-system runners assembly']
  if (!block.includes('admitLocalSystemRead<AttentionSummaryView>({')) {
    violations.push('the attention runner must enter admitLocalSystemRead with AttentionSummaryView')
  }
  if (!block.includes("unavailableCode: 'attention-unavailable'")) {
    violations.push('the attention runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesReadValue: isAttentionSummaryView')) {
    violations.push('the attention runner must validate the closed AttentionSummaryView shape')
  }
  if (!block.includes('await options.attentionRead?.()')) {
    violations.push('the attention runner must read through the main-owned attention port')
  }
  return violations
}

/** WSX-06: read-only workspace directory preview behind local-system read admission. */
function workspacePickAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes('pickWorkspace: createWorkspacePickRunner(options)')) {
    violations.push('the service assembly must forward pickWorkspace: createWorkspacePickRunner(options)')
  }
  const block = extractFunctionBlock(localSystemRunnersText, 'createWorkspacePickRunner')
  if (block === null) return [...violations, 'createWorkspacePickRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemRead<WorkspacePickOutcome>({')) {
    violations.push('the workspace pick runner must enter admitLocalSystemRead with WorkspacePickOutcome')
  }
  if (!block.includes("unavailableCode: 'workspace-pick-unavailable'")) {
    violations.push('the workspace pick runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesReadValue: isWorkspacePickOutcome')) {
    violations.push('the workspace pick runner must validate the closed outcome shape')
  }
  if (!block.includes('options.pickWorkspace')) {
    violations.push('the workspace pick runner must call options.pickWorkspace')
  }
  return violations
}

/** R13: the two artifact reads. Both ride the same device-local kernel; each keeps its own DTO
 *  validator and the same named unavailable, so neither can answer an empty list as a history. */
function artifactVersionReadViolations(path, mainAppServiceText, localSystemRunnersText = '') {
  const diff = path === '/.sage/artifacts/diff'
  const runner = diff ? 'createArtifactDiffRunner' : 'createArtifactVersionsRunner'
  const dto = diff ? 'ArtifactDiff' : 'ArtifactVersionList'
  const validator = diff ? 'isArtifactDiff' : 'isArtifactVersionList'
  const port = diff ? 'artifactDiff' : 'artifactVersions'
  const local = diff ? 'diff' : 'versions'
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push(`the ${port} runner must import the admitted local-system kernels`)
  }
  if (!mainAppServiceText.includes(`${port}: ${runner}(options)`)) {
    violations.push(`the service assembly must forward ${port}: ${runner}(options)`)
  }
  const block = extractFunctionBlock(localSystemRunnersText, runner)
  if (block === null) return [...violations, `${runner} is missing from the main app-service assembly`]
  if (!block.includes(`admitLocalSystemRead<${dto}>({`)) {
    violations.push(`the ${port} runner must enter admitLocalSystemRead with its exact DTO type`)
  }
  if (!block.includes("unavailableCode: 'artifact-versions-unavailable'")) {
    violations.push(`the ${port} runner must use its route-specific unavailable code`)
  }
  if (!block.includes(`validatesReadValue: ${validator}`)) {
    violations.push(`the ${port} runner must validate its exact DTO shape`)
  }
  if (!block.includes(`const ${local} = options.${port}?.(request)`)) {
    violations.push(`the ${port} runner must read through the main-owned artifact port`)
  }
  return violations
}

/** T7: the attachment thumbnail read — same local-system kernel as the artifact version reads.
 *  The store port stays main-owned: the renderer names an itemId, main decides what its own
 *  sealed bytes can serve, and the machine path never crosses the route. */
function attachmentThumbnailAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the attachmentThumbnail runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes('attachmentThumbnail: createAttachmentThumbnailRunner(options)')) {
    violations.push('the service assembly must forward attachmentThumbnail: createAttachmentThumbnailRunner(options)')
  }
  const block = extractFunctionBlock(localSystemRunnersText, 'createAttachmentThumbnailRunner')
  if (block === null) return [...violations, 'createAttachmentThumbnailRunner is missing from the local-system runners']
  if (!block.includes('admitLocalSystemRead<AttachmentThumbnail>({')) {
    violations.push('the attachmentThumbnail runner must enter admitLocalSystemRead with its exact DTO type')
  }
  if (!block.includes("unavailableCode: 'attachment-thumbnail-unavailable'")) {
    violations.push('the attachmentThumbnail runner must use its route-specific unavailable code')
  }
  if (!block.includes('validatesReadValue: isAttachmentThumbnail')) {
    violations.push('the attachmentThumbnail runner must validate its exact DTO shape')
  }
  if (!block.includes('const thumbnail = await options.attachmentsThumbnail?.(request)')) {
    violations.push('the attachmentThumbnail runner must read through the main-owned attachment port')
  }
  return violations
}

/** Figma expert directory (S027/S030/S032): the custom-expert and team stores are
 *  device-local catalogue data, so both routes ride the same local-system kernel as the
 *  collaboration write — caller, ready frame, the store port, post-write freshness. The
 *  store's own verdict (saved / rejected / unavailable) is the admitted value, so a domain
 *  refusal keeps its code and message. */
function expertDirectoryAdmissionViolations(mainAppServiceText) {
  const violations = []
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the expert directory runners must import the admitted local-system kernels')
  }
  for (const wiring of [
    "expertsRead: createExpertDirectorySliceRunner(options, 'experts')",
    'expertsWrite: createExpertDirectoryWriteRunner(options)',
    "teamsRead: createExpertDirectorySliceRunner(options, 'teams')",
    'teamsWrite: createExpertDirectoryWriteRunner(options)',
  ]) {
    if (!mainAppServiceText.includes(wiring)) {
      violations.push(`the service assembly must forward ${wiring}`)
    }
  }
  const readBlock = extractFunctionBlock(mainAppServiceText, 'createExpertDirectorySliceRunner')
  if (readBlock === null) {
    violations.push('createExpertDirectorySliceRunner is missing from the main app-service assembly')
  } else {
    if (!readBlock.includes('admitLocalSystemRead<')) {
      violations.push('the expert directory read runner must enter admitLocalSystemRead')
    }
    if (!readBlock.includes("unavailableCode: 'expert-directory-store-unavailable'")) {
      violations.push('the expert directory read runner must use its route-specific unavailable code')
    }
    if (!readBlock.includes('validatesReadValue: isExpertDirectorySliceRead')) {
      violations.push('the expert directory read runner must validate the exact slice shape')
    }
    const serviceJsonCalls = [...readBlock.matchAll(/serviceJson\(/gu)].length
    if (serviceJsonCalls !== 2) {
      violations.push('the expert directory read runner must answer with exactly two serviceJson exits')
    }
    if (!readBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
      violations.push('the expert directory read denial exit must derive every field from the kernel result')
    }
    if (!readBlock.includes('options.callerBinding')) {
      violations.push('the expert directory read runner must derive its caller fact from the request-scoped binding')
    }
    if (!readBlock.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
      violations.push('the expert directory read runner must verify a ready, uncontaminated frame')
    }
    if (!readBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the expert directory read runner must re-check the frame generation')
    }
    if (!readBlock.includes('options.expertDirectoryRead?.()')) {
      violations.push('the expert directory read runner must read through the main-owned port')
    }
    if (!readBlock.includes('options.vault.status() !== beforeStatus')) {
      violations.push('the expert directory read runner must discard a read that raced an identity change')
    }
  }
  const writeBlock = extractFunctionBlock(mainAppServiceText, 'createExpertDirectoryWriteRunner')
  if (writeBlock === null) {
    violations.push('createExpertDirectoryWriteRunner is missing from the main app-service assembly')
  } else {
    if (!writeBlock.includes('admitLocalSystemWrite<ExpertDirectoryWriteOutcome>({')) {
      violations.push('the expert directory write runner must enter admitLocalSystemWrite with its exact outcome type')
    }
    if (!writeBlock.includes("unavailableCode: 'expert-directory-store-unavailable'")) {
      violations.push('the expert directory write runner must use its route-specific unavailable code')
    }
    if (!writeBlock.includes('validatesWriteValue: isExpertDirectoryWriteOutcome')) {
      violations.push('the expert directory write runner must validate the exact verdict shape')
    }
    const serviceJsonCalls = [...writeBlock.matchAll(/serviceJson\(/gu)].length
    if (serviceJsonCalls !== 2) {
      violations.push('the expert directory write runner must answer with exactly two serviceJson exits')
    }
    if (!writeBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
      violations.push('the expert directory write denial exit must derive every field from the kernel result')
    }
    if (!writeBlock.includes('options.callerBinding')) {
      violations.push('the expert directory write runner must derive its caller fact from the request-scoped binding')
    }
    if (!writeBlock.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
      violations.push('the expert directory write runner must verify a ready, uncontaminated frame before the write')
    }
    if (!writeBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the expert directory write runner must re-check the frame generation after the write')
    }
    if (!writeBlock.includes('const written = options.expertDirectoryWrite?.(request)')) {
      violations.push('the expert directory write runner must write through the main-owned port')
    }
  }
  return violations
}

/** Figma memory domain (S070): distilled personal memory items and the auto-memory settings are
 *  device-local personal data, so the route rides the same local-system kernel as the expert
 *  directory — caller, ready frame, the store port, post-write freshness. The store's own
 *  verdict (saved / rejected / unavailable) is the admitted value, so a domain refusal keeps
 *  its code and message. */
function memoryAdmissionViolations(mainAppServiceText) {
  const violations = []
  for (const wiring of [
    'memoryRead: createMemoryReadRunner(options)',
    'memoryWrite: createMemoryWriteRunner(options)',
  ]) {
    if (!mainAppServiceText.includes(wiring)) {
      violations.push(`the service assembly must forward ${wiring}`)
    }
  }
  const readBlock = extractFunctionBlock(mainAppServiceText, 'createMemoryReadRunner')
  if (readBlock === null) {
    violations.push('createMemoryReadRunner is missing from the main app-service assembly')
  } else {
    if (!readBlock.includes('admitLocalSystemRead<')) {
      violations.push('the memory read runner must enter admitLocalSystemRead')
    }
    if (!readBlock.includes("unavailableCode: 'memory-store-unavailable'")) {
      violations.push('the memory read runner must use its route-specific unavailable code')
    }
    if (!readBlock.includes('validatesReadValue: isMemoryReadValue')) {
      violations.push('the memory read runner must validate the exact read shape')
    }
    const serviceJsonCalls = [...readBlock.matchAll(/serviceJson\(/gu)].length
    if (serviceJsonCalls !== 2) {
      violations.push('the memory read runner must answer with exactly two serviceJson exits')
    }
    if (!readBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
      violations.push('the memory read denial exit must derive every field from the kernel result')
    }
    if (!readBlock.includes('options.callerBinding')) {
      violations.push('the memory read runner must derive its caller fact from the request-scoped binding')
    }
    if (!readBlock.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
      violations.push('the memory read runner must verify a ready, uncontaminated frame')
    }
    if (!readBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the memory read runner must re-check the frame generation')
    }
    if (!readBlock.includes('options.memoryStoreRead?.()')) {
      violations.push('the memory read runner must read through the main-owned port')
    }
    if (!readBlock.includes('options.vault.status() !== beforeStatus')) {
      violations.push('the memory read runner must discard a read that raced an identity change')
    }
  }
  const writeBlock = extractFunctionBlock(mainAppServiceText, 'createMemoryWriteRunner')
  if (writeBlock === null) {
    violations.push('createMemoryWriteRunner is missing from the main app-service assembly')
  } else {
    if (!writeBlock.includes('admitLocalSystemWrite<MemoryWriteOutcome>({')) {
      violations.push('the memory write runner must enter admitLocalSystemWrite with its exact outcome type')
    }
    if (!writeBlock.includes("unavailableCode: 'memory-store-unavailable'")) {
      violations.push('the memory write runner must use its route-specific unavailable code')
    }
    if (!writeBlock.includes('validatesWriteValue: isMemoryWriteOutcome')) {
      violations.push('the memory write runner must validate the exact verdict shape')
    }
    const serviceJsonCalls = [...writeBlock.matchAll(/serviceJson\(/gu)].length
    if (serviceJsonCalls !== 2) {
      violations.push('the memory write runner must answer with exactly two serviceJson exits')
    }
    if (!writeBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
      violations.push('the memory write denial exit must derive every field from the kernel result')
    }
    if (!writeBlock.includes('options.callerBinding')) {
      violations.push('the memory write runner must derive its caller fact from the request-scoped binding')
    }
    if (!writeBlock.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
      violations.push('the memory write runner must verify a ready, uncontaminated frame before the write')
    }
    if (!writeBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the memory write runner must re-check the frame generation after the write')
    }
    if (!writeBlock.includes('const written = options.memoryStoreWrite?.(request)')) {
      violations.push('the memory write runner must write through the main-owned port')
    }
  }
  return violations
}

/** Figma workspace-rules domain (帧 17): workspace-scoped convention rules are a
 *  device-local ledger, so the route rides the same local-system kernel as the memory
 *  domain — caller, ready frame, the store port, post-write freshness. The store's own
 *  verdict (saved / rejected / unavailable) is the admitted value. */
function workspaceRulesAdmissionViolations(mainAppServiceText, localSystemRunnersText = '') {
  const violations = []
  for (const wiring of [
    'workspaceRulesRead: createWorkspaceRulesReadRunner(options)',
    'workspaceRulesWrite: createWorkspaceRulesWriteRunner(options)',
  ]) {
    if (!mainAppServiceText.includes(wiring)) {
      violations.push(`the service assembly must forward ${wiring}`)
    }
  }
  const readBlock = extractFunctionBlock(localSystemRunnersText, 'createWorkspaceRulesReadRunner')
  if (readBlock === null) {
    violations.push('createWorkspaceRulesReadRunner is missing from the local-system runners assembly')
  } else {
    if (!readBlock.includes('admitLocalSystemRead<')) {
      violations.push('the workspace-rules read runner must enter admitLocalSystemRead')
    }
    if (!readBlock.includes("unavailableCode: 'workspace-rules-unavailable'")) {
      violations.push('the workspace-rules read runner must use its route-specific unavailable code')
    }
    if (!readBlock.includes('validatesReadValue: isWorkspaceRulesReadValue')) {
      violations.push('the workspace-rules read runner must validate the exact read shape')
    }
    const serviceJsonCalls = [...readBlock.matchAll(/serviceJson\(/gu)].length
    if (serviceJsonCalls !== 2) {
      violations.push('the workspace-rules read runner must answer with exactly two serviceJson exits')
    }
    if (!readBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
      violations.push('the workspace-rules read denial exit must derive every field from the kernel result')
    }
    if (!readBlock.includes('options.callerBinding')) {
      violations.push('the workspace-rules read runner must derive its caller fact from the request-scoped binding')
    }
    if (!readBlock.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
      violations.push('the workspace-rules read runner must verify a ready, uncontaminated frame')
    }
    if (!readBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the workspace-rules read runner must re-check the frame generation')
    }
    if (!readBlock.includes('options.workspaceRulesStoreRead?.()')) {
      violations.push('the workspace-rules read runner must read through the main-owned port')
    }
  }
  const writeBlock = extractFunctionBlock(localSystemRunnersText, 'createWorkspaceRulesWriteRunner')
  if (writeBlock === null) {
    violations.push('createWorkspaceRulesWriteRunner is missing from the local-system runners assembly')
  } else {
    if (!writeBlock.includes('admitLocalSystemWrite<WorkspaceRuleWriteOutcome>({')) {
      violations.push('the workspace-rules write runner must enter admitLocalSystemWrite with its exact outcome type')
    }
    if (!writeBlock.includes("unavailableCode: 'workspace-rules-unavailable'")) {
      violations.push('the workspace-rules write runner must use its route-specific unavailable code')
    }
    if (!writeBlock.includes('validatesWriteValue: isWorkspaceRuleWriteOutcome')) {
      violations.push('the workspace-rules write runner must validate the exact verdict shape')
    }
    const serviceJsonCalls = [...writeBlock.matchAll(/serviceJson\(/gu)].length
    if (serviceJsonCalls !== 2) {
      violations.push('the workspace-rules write runner must answer with exactly two serviceJson exits')
    }
    if (!writeBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
      violations.push('the workspace-rules write denial exit must derive every field from the kernel result')
    }
    if (!writeBlock.includes('options.callerBinding')) {
      violations.push('the workspace-rules write runner must derive its caller fact from the request-scoped binding')
    }
    if (!writeBlock.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
      violations.push('the workspace-rules write runner must verify a ready, uncontaminated frame before the write')
    }
    if (!writeBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the workspace-rules write runner must re-check the frame generation after the write')
    }
    if (!writeBlock.includes('const written = options.workspaceRulesStoreWrite?.(request)')) {
      violations.push('the workspace-rules write runner must write through the main-owned port')
    }
  }
  return violations
}

/** Figma review domain (S023): review reports and findings are a device-local ledger, so the
 *  route rides the same local-system kernel as the memory domain — caller, ready frame, the
 *  store port, post-write freshness. The store's own verdict (saved / rejected / unavailable)
 *  is the admitted value, so a domain refusal keeps its code and message. */
function reviewAdmissionViolations(mainAppServiceText) {
  const violations = []
  for (const wiring of [
    'reviewRead: createReviewReadRunner(options)',
    'reviewWrite: createReviewWriteRunner(options)',
  ]) {
    if (!mainAppServiceText.includes(wiring)) {
      violations.push(`the service assembly must forward ${wiring}`)
    }
  }
  const readBlock = extractFunctionBlock(mainAppServiceText, 'createReviewReadRunner')
  if (readBlock === null) {
    violations.push('createReviewReadRunner is missing from the main app-service assembly')
  } else {
    if (!readBlock.includes('admitLocalSystemRead<')) {
      violations.push('the review read runner must enter admitLocalSystemRead')
    }
    if (!readBlock.includes("unavailableCode: 'review-store-unavailable'")) {
      violations.push('the review read runner must use its route-specific unavailable code')
    }
    if (!readBlock.includes('validatesReadValue: isReviewReadValue')) {
      violations.push('the review read runner must validate the exact read shape')
    }
    const serviceJsonCalls = [...readBlock.matchAll(/serviceJson\(/gu)].length
    if (serviceJsonCalls !== 2) {
      violations.push('the review read runner must answer with exactly two serviceJson exits')
    }
    if (!readBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
      violations.push('the review read denial exit must derive every field from the kernel result')
    }
    if (!readBlock.includes('options.callerBinding')) {
      violations.push('the review read runner must derive its caller fact from the request-scoped binding')
    }
    if (!readBlock.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
      violations.push('the review read runner must verify a ready, uncontaminated frame')
    }
    if (!readBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the review read runner must re-check the frame generation')
    }
    if (!readBlock.includes('options.reviewStoreRead?.()')) {
      violations.push('the review read runner must read through the main-owned port')
    }
    if (!readBlock.includes('options.vault.status() !== beforeStatus')) {
      violations.push('the review read runner must discard a read that raced an identity change')
    }
  }
  const writeBlock = extractFunctionBlock(mainAppServiceText, 'createReviewWriteRunner')
  if (writeBlock === null) {
    violations.push('createReviewWriteRunner is missing from the main app-service assembly')
  } else {
    if (!writeBlock.includes('admitLocalSystemWrite<ReviewWriteOutcome>({')) {
      violations.push('the review write runner must enter admitLocalSystemWrite with its exact outcome type')
    }
    if (!writeBlock.includes("unavailableCode: 'review-store-unavailable'")) {
      violations.push('the review write runner must use its route-specific unavailable code')
    }
    if (!writeBlock.includes('validatesWriteValue: isReviewWriteOutcome')) {
      violations.push('the review write runner must validate the exact verdict shape')
    }
    const serviceJsonCalls = [...writeBlock.matchAll(/serviceJson\(/gu)].length
    if (serviceJsonCalls !== 2) {
      violations.push('the review write runner must answer with exactly two serviceJson exits')
    }
    if (!writeBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
      violations.push('the review write denial exit must derive every field from the kernel result')
    }
    if (!writeBlock.includes('options.callerBinding')) {
      violations.push('the review write runner must derive its caller fact from the request-scoped binding')
    }
    if (!writeBlock.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
      violations.push('the review write runner must verify a ready, uncontaminated frame before the write')
    }
    if (!writeBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the review write runner must re-check the frame generation after the write')
    }
    if (!writeBlock.includes('const written = options.reviewStoreWrite?.(request)')) {
      violations.push('the review write runner must write through the main-owned port')
    }
  }
  return violations
}

/** Figma knowledge-graph domain (S042, DB-9): the merged graph read and the business-family
 *  writes ride the same local-system kernel as the review domain — caller, ready frame, the
 *  main-owned port, post-write freshness. */
function graphAdmissionViolations(mainAppServiceText) {
  const violations = []
  for (const wiring of [
    'knowledgeGraphRead: createKnowledgeGraphReadRunner(options)',
    'knowledgeGraphWrite: createKnowledgeGraphWriteRunner(options)',
  ]) {
    if (!mainAppServiceText.includes(wiring)) {
      violations.push(`the service assembly must forward ${wiring}`)
    }
  }
  const readBlock = extractFunctionBlock(mainAppServiceText, 'createKnowledgeGraphReadRunner')
  if (readBlock === null) {
    violations.push('createKnowledgeGraphReadRunner is missing from the main app-service assembly')
  } else {
    if (!readBlock.includes('admitLocalSystemRead<')) {
      violations.push('the graph read runner must enter admitLocalSystemRead')
    }
    if (!readBlock.includes("unavailableCode: 'knowledge-graph-unavailable'")) {
      violations.push('the graph read runner must use its route-specific unavailable code')
    }
    if (!readBlock.includes('validatesReadValue: isKnowledgeGraphReadValue')) {
      violations.push('the graph read runner must validate the exact read shape')
    }
    const serviceJsonCalls = [...readBlock.matchAll(/serviceJson\(/gu)].length
    if (serviceJsonCalls !== 2) {
      violations.push('the graph read runner must answer with exactly two serviceJson exits')
    }
    if (!readBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
      violations.push('the graph read denial exit must derive every field from the kernel result')
    }
    if (!readBlock.includes('options.callerBinding')) {
      violations.push('the graph read runner must derive its caller fact from the request-scoped binding')
    }
    if (!readBlock.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
      violations.push('the graph read runner must verify a ready, uncontaminated frame')
    }
    if (!readBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the graph read runner must re-check the frame generation')
    }
    if (!readBlock.includes('options.knowledgeGraphRead?.()')) {
      violations.push('the graph read runner must read through the main-owned port')
    }
    if (!readBlock.includes('options.vault.status() !== beforeStatus')) {
      violations.push('the graph read runner must discard a read that raced an identity change')
    }
  }
  const writeBlock = extractFunctionBlock(mainAppServiceText, 'createKnowledgeGraphWriteRunner')
  if (writeBlock === null) {
    violations.push('createKnowledgeGraphWriteRunner is missing from the main app-service assembly')
  } else {
    if (!writeBlock.includes('admitLocalSystemWrite<GraphWriteOutcome>({')) {
      violations.push('the graph write runner must enter admitLocalSystemWrite with its exact outcome type')
    }
    if (!writeBlock.includes("unavailableCode: 'knowledge-graph-unavailable'")) {
      violations.push('the graph write runner must use its route-specific unavailable code')
    }
    if (!writeBlock.includes('validatesWriteValue: isGraphWriteOutcome')) {
      violations.push('the graph write runner must validate the exact verdict shape')
    }
    const serviceJsonCalls = [...writeBlock.matchAll(/serviceJson\(/gu)].length
    if (serviceJsonCalls !== 2) {
      violations.push('the graph write runner must answer with exactly two serviceJson exits')
    }
    if (!writeBlock.includes('serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)')) {
      violations.push('the graph write denial exit must derive every field from the kernel result')
    }
    if (!writeBlock.includes('options.callerBinding')) {
      violations.push('the graph write runner must derive its caller fact from the request-scoped binding')
    }
    if (!writeBlock.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
      violations.push('the graph write runner must verify a ready, uncontaminated frame before the write')
    }
    if (!writeBlock.includes('frame.generation === frameGeneration')) {
      violations.push('the graph write runner must re-check the frame generation after the write')
    }
    if (!writeBlock.includes('const written = options.knowledgeGraphWrite?.(request)')) {
      violations.push('the graph write runner must write through the main-owned port')
    }
  }
  return violations
}

function inboxChannelsAdmissionViolations(mainAppServiceText) {
  const violations = []
  for (const wiring of [
    'inboxChannelsRead: createInboxChannelsReadRunner(options)',
    'inboxChannelsWrite: createInboxChannelsWriteRunner(options)',
  ]) {
    if (!mainAppServiceText.includes(wiring)) violations.push(`the service assembly must forward ${wiring}`)
  }
  const readBlock = extractFunctionBlock(mainAppServiceText, 'createInboxChannelsReadRunner')
  if (readBlock === null) {
    violations.push('createInboxChannelsReadRunner is missing from the main app-service assembly')
  } else {
    if (!readBlock.includes('admitLocalSystemRead<')) violations.push('the inbox read runner must enter admitLocalSystemRead')
    if (!readBlock.includes("unavailableCode: 'inbox-channels-unavailable'")) violations.push('the inbox read runner must use its route-specific unavailable code')
    if (!readBlock.includes('options.inboxChannelsStoreRead?.()')) violations.push('the inbox read runner must read through the main-owned port')
    if (!readBlock.includes('options.vault.status() !== beforeStatus')) violations.push('the inbox read runner must discard a read that raced an identity change')
    if (!readBlock.includes('frame.generation === frameGeneration')) violations.push('the inbox read runner must re-check the frame generation')
  }
  const writeBlock = extractFunctionBlock(mainAppServiceText, 'createInboxChannelsWriteRunner')
  if (writeBlock === null) {
    violations.push('createInboxChannelsWriteRunner is missing from the main app-service assembly')
  } else {
    if (!writeBlock.includes('admitLocalSystemWrite<InboxChannelWriteOutcome>({')) violations.push('the inbox write runner must enter admitLocalSystemWrite with its exact outcome type')
    if (!writeBlock.includes("unavailableCode: 'inbox-channels-unavailable'")) violations.push('the inbox write runner must use its route-specific unavailable code')
    if (!writeBlock.includes('validatesWriteValue: isInboxChannelWriteOutcome')) violations.push('the inbox write runner must validate the exact verdict shape')
    if (!writeBlock.includes('const written = options.inboxChannelsStoreWrite?.(request)')) violations.push('the inbox write runner must write through the main-owned port')
    if (!writeBlock.includes('frame.generation === frameGeneration')) violations.push('the inbox write runner must re-check the frame generation after the write')
  }
  return violations
}

function inboxMessagesAdmissionViolations(mainAppServiceText) {
  const violations = []
  for (const wiring of [
    'inboxMessagesRead: createInboxMessagesReadRunner(options)',
    'inboxMessagesWrite: createInboxMessagesWriteRunner(options)',
  ]) {
    if (!mainAppServiceText.includes(wiring)) violations.push(`the service assembly must forward ${wiring}`)
  }
  const readBlock = extractFunctionBlock(mainAppServiceText, 'createInboxMessagesReadRunner')
  if (readBlock === null) {
    violations.push('createInboxMessagesReadRunner is missing from the main app-service assembly')
  } else {
    if (!readBlock.includes('admitLocalSystemRead<')) violations.push('the inbox messages read runner must enter admitLocalSystemRead')
    if (!readBlock.includes("unavailableCode: 'inbox-messages-unavailable'")) violations.push('the inbox messages read runner must use its route-specific unavailable code')
    if (!readBlock.includes('options.inboxMessagesStoreRead?.()')) violations.push('the inbox messages read runner must read through the main-owned port')
    if (!readBlock.includes('options.vault.status() !== beforeStatus')) violations.push('the inbox messages read runner must discard a read that raced an identity change')
    if (!readBlock.includes('frame.generation === frameGeneration')) violations.push('the inbox messages read runner must re-check the frame generation')
  }
  const writeBlock = extractFunctionBlock(mainAppServiceText, 'createInboxMessagesWriteRunner')
  if (writeBlock === null) {
    violations.push('createInboxMessagesWriteRunner is missing from the main app-service assembly')
  } else {
    if (!writeBlock.includes('admitLocalSystemWrite<InboxMessageWriteOutcome>({')) violations.push('the inbox messages write runner must enter admitLocalSystemWrite with its exact outcome type')
    if (!writeBlock.includes("unavailableCode: 'inbox-messages-unavailable'")) violations.push('the inbox messages write runner must use its route-specific unavailable code')
    if (!writeBlock.includes('validatesWriteValue: isInboxMessageWriteOutcome')) violations.push('the inbox messages write runner must validate the exact verdict shape')
    if (!writeBlock.includes('const written = options.inboxMessagesStoreWrite?.(request)')) violations.push('the inbox messages write runner must write through the main-owned port')
    if (!writeBlock.includes('frame.generation === frameGeneration')) violations.push('the inbox messages write runner must re-check the frame generation after the write')
  }
  return violations
}

function billingAdmissionViolations(mainAppServiceText) {
  const violations = []
  for (const wiring of [
    'billingRead: createBillingReadRunner(options)',
    'billingWrite: createBillingWriteRunner(options)',
  ]) {
    if (!mainAppServiceText.includes(wiring)) violations.push(`the service assembly must forward ${wiring}`)
  }
  const readBlock = extractFunctionBlock(mainAppServiceText, 'createBillingReadRunner')
  if (readBlock === null) {
    violations.push('createBillingReadRunner is missing from the main app-service assembly')
  } else {
    if (!readBlock.includes('admitLocalSystemRead<')) violations.push('the billing read runner must enter admitLocalSystemRead')
    if (!readBlock.includes("unavailableCode: 'billing-unavailable'")) violations.push('the billing read runner must use its route-specific unavailable code')
    if (!readBlock.includes('options.billingStoreRead?.()')) violations.push('the billing read runner must read through the main-owned port')
    if (!readBlock.includes('options.vault.status() !== beforeStatus')) violations.push('the billing read runner must discard a read that raced an identity change')
    if (!readBlock.includes('frame.generation === frameGeneration')) violations.push('the billing read runner must re-check the frame generation')
  }
  const writeBlock = extractFunctionBlock(mainAppServiceText, 'createBillingWriteRunner')
  if (writeBlock === null) {
    violations.push('createBillingWriteRunner is missing from the main app-service assembly')
  } else {
    if (!writeBlock.includes('admitLocalSystemWrite<BillingWriteOutcome>({')) violations.push('the billing write runner must enter admitLocalSystemWrite with its exact outcome type')
    if (!writeBlock.includes("unavailableCode: 'billing-unavailable'")) violations.push('the billing write runner must use its route-specific unavailable code')
    if (!writeBlock.includes('validatesWriteValue: isBillingWriteOutcome')) violations.push('the billing write runner must validate the exact verdict shape')
    if (!writeBlock.includes('const written = options.billingStoreWrite?.(request)')) violations.push('the billing write runner must write through the main-owned port')
    if (!writeBlock.includes('frame.generation === frameGeneration')) violations.push('the billing write runner must re-check the frame generation after the write')
  }
  return violations
}

/** BR-65: the two source-pick routes share one runner. Same device-local kernel as the
 *  knowledge family — caller binding, ready uncontaminated frame, post-read freshness — and
 *  the pick outcome itself is the read value. Each route pins its own provider and its own
 *  unavailable code at the service assembly so a swapped provider cannot pass silently. */
function sourcePickAdmissionViolations(path, mainAppServiceText) {
  const violations = []
  const isImportPick = path === '/.sage/knowledge/import-source-pick'
  const provider = isImportPick ? 'importSourcePick' : 'skillSourcePick'
  const unavailableCode = isImportPick ? 'import-source-pick-unavailable' : 'skill-source-pick-unavailable'
  if (!mainAppServiceText.includes("import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'")) {
    violations.push('the source-pick runner must import the admitted local-system kernels')
  }
  if (!mainAppServiceText.includes(`${provider}: createSourcePickRunner(options, options.${provider}, '${unavailableCode}')`)) {
    violations.push(`the service assembly must forward ${provider}: createSourcePickRunner(options, options.${provider}, '${unavailableCode}')`)
  }
  const block = extractFunctionBlock(mainAppServiceText, 'createSourcePickRunner')
  if (block === null) return [...violations, 'createSourcePickRunner is missing from the main app-service assembly']
  if (!block.includes('admitLocalSystemRead<')) {
    violations.push('the source-pick runner must enter admitLocalSystemRead')
  }
  if (!block.includes('validatesReadValue: isSourcePickOutcome')) {
    violations.push('the source-pick runner must validate the pick outcome shape')
  }
  if (!block.includes('options.callerBinding')) {
    violations.push('the source-pick runner must derive its caller fact from the request-scoped binding')
  }
  if (!block.includes('return frame === undefined || !frame.ready || frame.contaminated')) {
    violations.push('the source-pick runner must verify a ready, uncontaminated frame before the pick')
  }
  if (!block.includes('frame.generation === frameGeneration')) {
    violations.push('the source-pick runner must re-check the frame generation after the pick')
  }
  if (!block.includes('await pick().catch(() => undefined)')) {
    violations.push('the source-pick runner must invoke the main-owned pick port and collapse a throw to unavailable')
  }
  return violations
}

function localSystemAdmissionViolations(path, mainAppServiceText, localSystemRunnersText) {
  if (path === '/.sage/bootstrap') return bootstrapLocalSystemAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/device-preferences') return devicePreferencesAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/settings') return settingsAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/extensions') return extensionsAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/extensions/catalog') return extensionsCatalogAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/extensions/install') return pluginInstallAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/extensions/mcp') return mcpAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/knowledge/bases' || path === '/.sage/knowledge/detail') return knowledgeAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/knowledge/wiki/generate') return repoWikiGenerateAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/knowledge/import-source-pick' || path === '/.sage/extensions/skill-source-pick') return sourcePickAdmissionViolations(path, mainAppServiceText)
  if (path === '/.sage/collaboration') return collaborationAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/acceptance/decide') return acceptanceAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/notifications') return notificationAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/automation') return automationAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/domain') return domainAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/diagnostics/export') return diagnosticsExportAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/diagnostics/open-crash-dumps') return diagnosticsOpenCrashDumpsAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/attention') return attentionReadAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/workspace/pick') return workspacePickAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/artifacts/versions' || path === '/.sage/artifacts/diff') return artifactVersionReadViolations(path, mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/attachments/thumbnail') return attachmentThumbnailAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/experts' || path === '/.sage/teams') return expertDirectoryAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/memory') return memoryAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/workspace-rules') return workspaceRulesAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  if (path === '/.sage/reviews') return reviewAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/knowledge/graph') return graphAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/inbox/channels') return inboxChannelsAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/inbox/messages') return inboxMessagesAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/billing') return billingAdmissionViolations(mainAppServiceText)
  if (path === '/.sage/approval-grants/revoke') return approvalGrantRevokeAdmissionViolations(mainAppServiceText, localSystemRunnersText)
  return ['registered local-system route has no exact source contract']
}

function failAll(discovered, violations) {
  return {
    status: 'fail',
    expected: EXPECTED_ROUTES,
    discovered,
    checked: 0,
    skipped: 0,
    failed: EXPECTED_ROUTES,
    typedSkips: [],
    reason: `Sage route authority matrix drifted: ${violations.length} violation(s)`,
    note: 'Registry mismatch is a gate failure; registered authority violations are not exemptions.',
    violations,
  }
}

/**
 * @param {{matrixText: string|null, routeSkeletonText: string|null, compositionText: string|null, callerBindingText: string|null, mainAppServiceText: string|null, projectionReadAdmissionText: string|null, hostProcessText: string|null, hostEntryText: string|null, mainIndexText: string|null, matterCustodyText: string|null, sessionCoreIdentityText: string|null, actionAuthorityTableText: string|null, capabilityRegistryProviderText: string|null, sessionPromptPublicationText: string|null, sessionPromptTargetText: string|null, publicationBundleText: string|null, sessionPromptCompatibilityText: string|null, sessionPromptRegistryText: string|null, capabilityEntryDerivationText: string|null, runtimeInventoryProviderText: string|null, sessionPromptPreflightText: string|null, sessionPromptPersistenceText: string|null, sessionPromptAttemptStoreText: string|null, sessionPromptEvaluationEvidenceText: string|null, sessionPromptReverifyText: string|null, sessionPromptDispatchText: string|null, protectedEffectAdmissionText: string|null, sessionPromptPrepareText: string|null, activeMatterSelectionText: string|null, sessionTurnCloseText: string|null, sessionChannelText: string|null, sessionChannelFoldText: string|null, sessionSendReconcileText: string|null, matterLinkAdmissionText: string|null, protocolText: string|null, runtimeInventoryCurrencyText: string|null, sageReadoutText: string|null}} input
 */
export function checkSageRouteAuthority(input) {
  const sourceRoutes = discoverRouteConstants(input?.routeSkeletonText)
  const discovered = sourceRoutes.length
  if (typeof input?.routeSkeletonText !== 'string') {
    return failAll(0, ['route skeleton unavailable; route denominator cannot be discovered'])
  }
  if (typeof input?.compositionText !== 'string') {
    return failAll(discovered, ['composition unavailable; runCommand authority cannot be checked'])
  }
  if (typeof input?.callerBindingText !== 'string') {
    return failAll(discovered, ['caller binding unavailable; CB1 source cannot be checked'])
  }
  if (typeof input?.mainAppServiceText !== 'string') {
    return failAll(discovered, ['main app-service unavailable; projection-read assembly cannot be checked'])
  }
  if (typeof input?.projectionReadAdmissionText !== 'string') {
    return failAll(discovered, ['projection-read admission module unavailable; the device aggregation read cannot be checked'])
  }
  if (typeof input?.hostProcessText !== 'string') {
    return failAll(discovered, ['host-process source unavailable; the bridge-result terminal contract cannot be checked'])
  }
  if (typeof input?.hostEntryText !== 'string') {
    return failAll(discovered, ['host entry source unavailable; the runtime-invalidation filter cannot be checked'])
  }
  if (typeof input?.mainIndexText !== 'string') {
    return failAll(discovered, ['main index unavailable; projection-read owner cannot be checked'])
  }
  if (typeof input?.matterCustodyText !== 'string') {
    return failAll(discovered, ['matter custody module unavailable; the creation-branch custodian cannot be checked'])
  }
  if (typeof input?.sessionCoreIdentityText !== 'string' || typeof input?.actionAuthorityTableText !== 'string') {
    return failAll(discovered, ['session-core identity sources unavailable; the session-family identity step cannot be checked'])
  }
  if (typeof input?.capabilityRegistryProviderText !== 'string') {
    return failAll(discovered, ['capability registry provider source unavailable; the bundled first snapshot cannot be checked'])
  }
  if (typeof input?.sessionPromptPublicationText !== 'string') {
    return failAll(discovered, ['session-prompt publication source unavailable; the first publication cannot be checked'])
  }
  if (typeof input?.sessionPromptTargetText !== 'string' || typeof input?.publicationBundleText !== 'string') {
    return failAll(discovered, ['session-prompt target sources unavailable; the shipped requirement bundle cannot be checked'])
  }
  if (typeof input?.sessionPromptCompatibilityText !== 'string') {
    return failAll(discovered, ['session-prompt compatibility source unavailable; the shipped matrix publication cannot be checked'])
  }
  if (typeof input?.sessionPromptRegistryText !== 'string'
    || typeof input?.capabilityEntryDerivationText !== 'string'
    || typeof input?.runtimeInventoryProviderText !== 'string') {
    return failAll(discovered, ['session-prompt registry sources unavailable; the real registry step cannot be checked'])
  }
  if (typeof input?.sessionPromptPreflightText !== 'string') {
    return failAll(discovered, ['session-prompt preflight source unavailable; the real preflight step cannot be checked'])
  }
  if (typeof input?.sessionPromptPersistenceText !== 'string'
    || typeof input?.sessionPromptAttemptStoreText !== 'string'
    || typeof input?.sessionPromptEvaluationEvidenceText !== 'string'
    || typeof input?.sessionPromptReverifyText !== 'string'
    || typeof input?.sessionPromptDispatchText !== 'string') {
    return failAll(discovered, ['session-prompt persistence sources unavailable; the real persistence step cannot be checked'])
  }
  if (typeof input?.sessionPromptPrepareText !== 'string') {
    return failAll(discovered, ['session-prompt prepare source unavailable; the preparation write cannot be checked'])
  }
  if (typeof input?.sessionTurnCloseText !== 'string' || typeof input?.sessionChannelText !== 'string') {
    return failAll(discovered, ['session turn-close sources unavailable; the turn-end closure cannot be checked'])
  }
  if (typeof input?.sessionSendReconcileText !== 'string') {
    return failAll(discovered, ['session send-reconcile source unavailable; the send-path reconcile cannot be checked'])
  }
  if (typeof input?.matterLinkAdmissionText !== 'string') {
    return failAll(discovered, ['matter-link admission source unavailable; the link write boundary cannot be checked'])
  }
  if (typeof input?.protocolText !== 'string') {
    return failAll(discovered, ['durable-end protocol classification unavailable; the read classification cannot be checked'])
  }
  if (typeof input?.runtimeInventoryCurrencyText !== 'string') {
    return failAll(discovered, ['runtime inventory currency source unavailable; the epoch check cannot be checked'])
  }
  if (typeof input?.sageReadoutText !== 'string') {
    return failAll(discovered, ['sage readout source unavailable; the epoch-gated projection cannot be checked'])
  }
  if (typeof input?.activeMatterSelectionText !== 'string') {
    return failAll(discovered, ['active matter selection source unavailable; the governed ensure cannot be checked'])
  }
  if (typeof input?.matrixText !== 'string') {
    return failAll(discovered, ['route authority matrix unavailable'])
  }

  let matrix
  try {
    matrix = JSON.parse(input.matrixText)
  } catch (error) {
    return failAll(discovered, [`matrix JSON is invalid: ${error instanceof Error ? error.message : String(error)}`])
  }
  if (!isRecord(matrix) || !Array.isArray(matrix.routes)) {
    return failAll(discovered, ['matrix JSON must be an object with a routes array'])
  }

  const violations = []
  const failedRoutes = new Set()
  let globalFailure = false
  const failGlobal = (message) => {
    violations.push(message)
    globalFailure = true
  }
  const failRoute = (path, message) => {
    failedRoutes.add(path)
    violations.push(`${path}: ${message}`)
  }

  if (matrix.schemaVersion !== 1) failGlobal('schemaVersion must remain 1')
  if (matrix.sourceCommit !== 'eeff8967190815c7b5018f7d11b748818d487d37') {
    failGlobal('sourceCommit must remain the audited eeff896 baseline')
  }
  const denominator = matrix.denominator
  if (!isRecord(denominator)
    || denominator.expected !== EXPECTED_ROUTES
    || denominator.sourcePath !== 'apps/sage-shell/src/appservice/route-skeleton.ts'
    || denominator.constantPattern !== '^const SAGE_.*_PATH') {
    failGlobal('matrix route denominator declaration drifted')
  }
  if (discovered !== EXPECTED_ROUTES) {
    failGlobal(`route denominator expected ${EXPECTED_ROUTES}, discovered ${discovered}`)
  }
  const uniqueMatrixPaths = new Set(matrix.routes.map((route) =>
    (isRecord(route) && typeof route.path === 'string' ? route.path : '<missing-path>')))
  if (uniqueMatrixPaths.size !== EXPECTED_ROUTES) {
    failGlobal(`matrix route denominator expected ${EXPECTED_ROUTES} unique paths, registered ${uniqueMatrixPaths.size}`)
  }

  const sourceByConstant = new Map(sourceRoutes.map((route) => [route.sourceConstant, route]))
  const sourceByPath = new Map(sourceRoutes.map((route) => [route.path, route]))
  if (sourceByConstant.size !== sourceRoutes.length || sourceByPath.size !== sourceRoutes.length) {
    failGlobal('route denominator contains duplicate constants or paths')
  }

  const branches = discoverRouteBranches(input.routeSkeletonText)
  const branchByConstant = new Map()
  for (const branch of branches) {
    for (const sourceConstant of branch.constants) {
      if (branchByConstant.has(sourceConstant)) failGlobal(`${sourceConstant}: appears in more than one route branch`)
      branchByConstant.set(sourceConstant, branch)
    }
  }

  const registeredPaths = new Set()
  const registeredRegistrations = new Set()
  const registeredConstants = new Set()
  const registeredConstantMethods = new Map()
  const classCounts = Object.fromEntries(Object.keys(CLASSIFICATION_COUNTS).map((key) => [key, 0]))

  for (const rawRoute of matrix.routes) {
    if (!isRecord(rawRoute)) {
      failGlobal('matrix contains a non-object route row')
      continue
    }
    const path = typeof rawRoute.path === 'string' ? rawRoute.path : '<missing-path>'
    const registrationKey = `${path} ${String(rawRoute.method)}`
    if (registeredRegistrations.has(registrationKey)) failRoute(path, 'duplicate matrix path+method')
    registeredRegistrations.add(registrationKey)
    registeredPaths.add(path)
    if (typeof rawRoute.sourceConstant !== 'string') failRoute(path, 'sourceConstant is required')
    else {
      // One constant may back several method records (the settings route) — but never the same
      // method twice.
      const methods = registeredConstantMethods.get(rawRoute.sourceConstant) ?? new Set()
      if (methods.has(rawRoute.method)) failRoute(path, 'duplicate sourceConstant')
      methods.add(rawRoute.method)
      registeredConstantMethods.set(rawRoute.sourceConstant, methods)
      registeredConstants.add(rawRoute.sourceConstant)
    }

    const source = typeof rawRoute.sourceConstant === 'string' ? sourceByConstant.get(rawRoute.sourceConstant) : undefined
    if (source === undefined) failRoute(path, 'source constant is not declared by route-skeleton.ts')
    else if (source.path !== path) failRoute(source.path, `matrix path is ${path}`)
    if (!sourceByPath.has(path)) failRoute(path, 'path is not declared by route-skeleton.ts')

    const expectedClassification = classificationFor(path)
    if (rawRoute.classification !== expectedClassification) {
      failRoute(path, `classification must be ${expectedClassification}`)
    } else classCounts[expectedClassification] += 1

    const expectedPolicy = policyProfileFor(path, expectedClassification)
    if (rawRoute.policyProfile !== expectedPolicy) failRoute(path, `policyProfile must be ${expectedPolicy}`)
    if (!stringArray(rawRoute.operations)) failRoute(path, 'operations must be a non-empty string array')
    if (rawRoute.callerBinding !== 'CB1') failRoute(path, 'callerBinding must be CB1')
    for (const field of ['activeContext', 'persistence', 'runtimeLevel']) {
      if (typeof rawRoute[field] !== 'string' || rawRoute[field] === '') failRoute(path, `${field} must be a non-empty string`)
    }
    if (path === ATTACHMENT_UPLOAD_PATH && rawRoute.activeContext !== ATTACHMENT_UPLOAD_ACTIVE_CONTEXT) {
      failRoute(path, `activeContext must be ${ATTACHMENT_UPLOAD_ACTIVE_CONTEXT}`)
    }
    if (path === ATTACHMENT_CANCEL_PATH && rawRoute.activeContext !== ATTACHMENT_CANCEL_ACTIVE_CONTEXT) {
      failRoute(path, `activeContext must be ${ATTACHMENT_CANCEL_ACTIVE_CONTEXT}`)
    }
    if (path === DRAFT_CREATE_PATH && rawRoute.activeContext !== DRAFT_CREATE_ACTIVE_CONTEXT) {
      failRoute(path, `activeContext must be ${DRAFT_CREATE_ACTIVE_CONTEXT}`)
    }
    if (path === DRAFT_UPDATE_PATH && rawRoute.activeContext !== DRAFT_UPDATE_ACTIVE_CONTEXT) {
      failRoute(path, `activeContext must be ${DRAFT_UPDATE_ACTIVE_CONTEXT}`)
    }
    if (path === DRAFT_RECONCILE_PATH && rawRoute.activeContext !== DRAFT_RECONCILE_ACTIVE_CONTEXT) {
      failRoute(path, `activeContext must be ${DRAFT_RECONCILE_ACTIVE_CONTEXT}`)
    }
    if (path === DRAFT_PREPARE_CONFIRM_PATH && rawRoute.activeContext !== DRAFT_PREPARE_CONFIRM_ACTIVE_CONTEXT) {
      failRoute(path, `activeContext must be ${DRAFT_PREPARE_CONFIRM_ACTIVE_CONTEXT}`)
    }
    if (path === DRAFT_CONVERT_PATH && rawRoute.activeContext !== DRAFT_CONVERT_ACTIVE_CONTEXT) {
      failRoute(path, `activeContext must be ${DRAFT_CONVERT_ACTIVE_CONTEXT}`)
    }
    if (path === DRAFT_KICKOFF_PLAN_PATH && rawRoute.activeContext !== DRAFT_KICKOFF_PLAN_ACTIVE_CONTEXT) {
      failRoute(path, `activeContext must be ${DRAFT_KICKOFF_PLAN_ACTIVE_CONTEXT}`)
    }
    if (!stringArray(rawRoute.providers)) failRoute(path, 'providers must be a non-empty string array')

    const branch = typeof rawRoute.sourceConstant === 'string' ? branchByConstant.get(rawRoute.sourceConstant) : undefined
    if (branch === undefined) failRoute(path, 'route branch could not be discovered')
    else {
      if (!branch.methods.includes(rawRoute.method)) {
        failRoute(path, `method must be one of source ${branch.methods.join('/') || '<missing>'}`)
      }
      if (Array.isArray(rawRoute.providers)) {
        for (const provider of rawRoute.providers) {
          if (!branch.providers.includes(provider)) failRoute(path, `provider ${provider} is not called by its source branch`)
        }
      }
    }

    const expectedRunCommand = RUN_COMMAND_PATHS.has(path)
    const expectedProtectedAdmission = PROTECTED_ADMISSION_PATHS.has(path)
    const expectedContextSelection = CONTEXT_SELECTION_PATHS.has(path)
    const expectedAuthLifecycle = AUTH_LIFECYCLE_PATHS.has(path)
    const expectedRunCommandRequired = expectedClassification === 'protected-effect'
      && !expectedProtectedAdmission
      && !expectedContextSelection
      && !expectedAuthLifecycle
    if (!isRecord(rawRoute.runCommand)) failRoute(path, 'runCommand object is required')
    else {
      if (rawRoute.runCommand.required !== expectedRunCommandRequired) {
        failRoute(path, `runCommand.required must be ${expectedRunCommandRequired}`)
      }
      if (rawRoute.runCommand.actual !== expectedRunCommand) {
        failRoute(path, `runCommand.actual must be ${expectedRunCommand}`)
      }
      const sourceActual = Array.isArray(rawRoute.providers)
        && providerUsesRunCommand(input.compositionText, rawRoute.providers)
      if (sourceActual !== rawRoute.runCommand.actual) {
        failRoute(path, `runCommand source fact is ${sourceActual}, matrix says ${String(rawRoute.runCommand.actual)}`)
      }
    }
    if (expectedProtectedAdmission) {
      if (!isRecord(rawRoute.protectedAdmission)) {
        failRoute(path, 'protectedAdmission object is required')
      } else {
        if (rawRoute.protectedAdmission.required !== true) failRoute(path, 'protectedAdmission.required must be true')
        if (rawRoute.protectedAdmission.actual !== true) failRoute(path, 'protectedAdmission.actual must be true')
        const exactAdmissionViolations = path === MATTER_LINK_PATH
          ? matterLinkAdmissionViolations(input)
          : SESSION_CONTROL_ADMISSION_PATHS.has(path)
            ? sessionControlAdmissionViolations(input.compositionText, path)
          : path === ATTACHMENT_UPLOAD_PATH
            ? attachmentUploadProtectedAdmissionViolations(input.compositionText)
            : path === ATTACHMENT_CANCEL_PATH
              ? attachmentCancelProtectedAdmissionViolations(input.compositionText)
            : path === SIDE_CHAT_PATH
              ? sideChatAdmissionViolations({
                  compositionText: input.compositionText,
                  mainAppServiceText: input.mainAppServiceText ?? null,
                  mainIndexText: input.mainIndexText ?? null,
                  path,
                })
            : path === '/.sage/session/title'
              ? sessionTitleAdmissionViolations(input.compositionText)
            : path === '/.sage/playbook'
              ? playbookAdmissionViolations(input.compositionText)
            : path === EDIT_DRAFT_CREATE_PATH
              ? editDraftCreatePrecheckViolations(input.compositionText)
              : []
        for (const violation of exactAdmissionViolations) failRoute(path, violation)
        const sourceActual = path === MATTER_LINK_PATH || SESSION_CONTROL_ADMISSION_PATHS.has(path)
          || path === ATTACHMENT_UPLOAD_PATH || path === ATTACHMENT_CANCEL_PATH
          || path === SIDE_CHAT_PATH || path === '/.sage/session/title'
          || path === '/.sage/playbook' || path === EDIT_DRAFT_CREATE_PATH
          ? exactAdmissionViolations.length === 0
          : Array.isArray(rawRoute.providers)
            && providerUsesProtectedAdmission(input.compositionText, rawRoute.providers)
        if (sourceActual !== rawRoute.protectedAdmission.actual) {
          failRoute(path, `protectedAdmission source fact is ${sourceActual}, matrix says ${String(rawRoute.protectedAdmission.actual)}`)
        }
      }
    } else if (rawRoute.protectedAdmission !== undefined && !CONVERSION_PRECHECK_PATHS.has(path)) {
      failRoute(path, 'protectedAdmission is only valid for the registered protected-effect admission slice')
    }
    if (expectedAuthLifecycle) {
      if (!isRecord(rawRoute.authLifecycleAdmission)) {
        failRoute(path, 'authLifecycleAdmission object is required')
      } else {
        if (rawRoute.authLifecycleAdmission.required !== true) failRoute(path, 'authLifecycleAdmission.required must be true')
        if (rawRoute.authLifecycleAdmission.actual !== true) failRoute(path, 'authLifecycleAdmission.actual must be true')
        const authViolations = authLifecycleAdmissionViolations(input)
        for (const violation of authViolations) failRoute(path, violation)
      }
    } else if (rawRoute.authLifecycleAdmission !== undefined) {
      failRoute(path, 'authLifecycleAdmission is only valid for auth-lifecycle routes')
    }
    // L1-C (ADR-0351): the conversion-precheck paths run admitDraftConversionPrecheck before any
    // store operation but keep their existing authority declarations (prepare-only-bypass and
    // runCommand). Track the precheck separately so the matrix can record it without changing them.
    if (CONVERSION_PRECHECK_PATHS.has(path)) {
      if (!isRecord(rawRoute.protectedAdmission)) {
        failRoute(path, 'protectedAdmission object is required for conversion-precheck paths')
      } else {
        if (rawRoute.protectedAdmission.required !== true) failRoute(path, 'protectedAdmission.required must be true')
        if (rawRoute.protectedAdmission.actual !== true) failRoute(path, 'protectedAdmission.actual must be true')
        const sourceActual = Array.isArray(rawRoute.providers)
          && providerUsesProtectedAdmission(input.compositionText, rawRoute.providers)
        if (sourceActual !== rawRoute.protectedAdmission.actual) {
          failRoute(path, `protectedAdmission source fact is ${sourceActual}, matrix says ${String(rawRoute.protectedAdmission.actual)}`)
        }
      }
    }
    if (expectedContextSelection) {
      if (!isRecord(rawRoute.contextSelection)) {
        failRoute(path, 'contextSelection object is required')
      } else {
        if (rawRoute.contextSelection.required !== true) failRoute(path, 'contextSelection.required must be true')
        if (rawRoute.contextSelection.actual !== true) failRoute(path, 'contextSelection.actual must be true')
        const sourceActual = Array.isArray(rawRoute.providers)
          && providerUsesContextSelection(input.compositionText, rawRoute.providers)
        if (sourceActual !== rawRoute.contextSelection.actual) {
          failRoute(path, `contextSelection source fact is ${sourceActual}, matrix says ${String(rawRoute.contextSelection.actual)}`)
        }
      }
    } else if (rawRoute.contextSelection !== undefined) {
      failRoute(path, 'contextSelection is only valid for the explicit context selection route')
    }
    const expectedLocalSystem = LOCAL_SYSTEM_PATHS.has(path)
    if (expectedLocalSystem) {
      const facts = LOCAL_SYSTEM_ROUTE_FACTS.get(path)
      if (facts === undefined) {
        failRoute(path, 'registered local-system route has no immutable method/operation/provider fact')
      } else {
        const fact = facts.find((candidate) => candidate.method === rawRoute.method)
        if (fact === undefined) {
          failRoute(path, `local-system route method must be one of [${facts.map((candidate) => candidate.method).join(', ')}]`)
        } else {
          if (!sameStrings(rawRoute.operations, fact.operations)) {
            failRoute(path, `local-system route operations must remain [${fact.operations.join(', ')}]`)
          }
          if (!sameStrings(rawRoute.providers, fact.providers)) {
            failRoute(path, `local-system route providers must remain [${fact.providers.join(', ')}]`)
          }
        }
      }
      if (!isRecord(rawRoute.localSystemAdmission)) {
        failRoute(path, 'localSystemAdmission object is required')
      } else {
        if (rawRoute.localSystemAdmission.required !== true) failRoute(path, 'localSystemAdmission.required must be true')
        if (rawRoute.localSystemAdmission.actual !== true) failRoute(path, 'localSystemAdmission.actual must be true')
        const sourceViolations = localSystemAdmissionViolations(path, input.mainAppServiceText, input.localSystemRunnersText)
        for (const violation of sourceViolations) failRoute(path, violation)
        const sourceActual = sourceViolations.length === 0
        if (sourceActual !== rawRoute.localSystemAdmission.actual) {
          failRoute(path, `localSystemAdmission source fact is ${sourceActual}, matrix says ${String(rawRoute.localSystemAdmission.actual)}`)
        }
      }
    } else if (rawRoute.localSystemAdmission !== undefined) {
      failRoute(path, 'localSystemAdmission is only valid for the registered local-system route')
    }
    const expectedProjectionRead = expectedClassification === 'read-only'
    if (expectedProjectionRead) {
      if (!isRecord(rawRoute.projectionReadAdmission)) {
        failRoute(path, 'projectionReadAdmission object is required')
      } else {
        if (rawRoute.projectionReadAdmission.required !== true) failRoute(path, 'projectionReadAdmission.required must be true')
        if (rawRoute.projectionReadAdmission.actual !== true) failRoute(path, 'projectionReadAdmission.actual must be true')
        if (branch?.projectionRead !== rawRoute.projectionReadAdmission.actual) {
          failRoute(path, `projectionReadAdmission source fact is ${String(branch?.projectionRead)}, matrix says ${String(rawRoute.projectionReadAdmission.actual)}`)
        }
      }
    } else if (rawRoute.projectionReadAdmission !== undefined) {
      failRoute(path, 'projectionReadAdmission is only valid for read-only routes')
    }

    const expectedSourceRead = path === EDIT_DRAFT_CREATE_PATH
    if (expectedSourceRead) {
      if (!isRecord(rawRoute.sourceReadAdmission)) {
        failRoute(path, 'sourceReadAdmission object is required')
      } else {
        if (rawRoute.sourceReadAdmission.required !== true) failRoute(path, 'sourceReadAdmission.required must be true')
        if (rawRoute.sourceReadAdmission.actual !== true) failRoute(path, 'sourceReadAdmission.actual must be true')
        const sourceViolations = editDraftCreateSourceViolations(input)
        for (const violation of sourceViolations) failRoute(path, violation)
        if (sourceViolations.length !== 0) failRoute(path, 'sourceReadAdmission source facts are incomplete')
      }
    } else if (rawRoute.sourceReadAdmission !== undefined) {
      failRoute(path, 'sourceReadAdmission is only valid for edit-drafts/create')
    }

    const mixed = MIXED_POLICY.get(path)
    const expectedUnsupported = mixed?.unsupportedOperations ?? []
    if (!sameStrings(rawRoute.unsupportedOperations, expectedUnsupported)) {
      failRoute(path, `unsupportedOperations must be [${expectedUnsupported.join(', ')}]`)
    }

    const expectedAuthority = authorityFor(path, expectedClassification)
    if (!isRecord(rawRoute.currentAuthority)
      || rawRoute.currentAuthority.status !== expectedAuthority.status
      || rawRoute.currentAuthority.mode !== expectedAuthority.mode) {
      failRoute(path, `currentAuthority must be ${expectedAuthority.status}/${expectedAuthority.mode}`)
    }
  }

  for (const source of sourceRoutes) {
    if (!registeredPaths.has(source.path)) failRoute(source.path, 'source route missing from matrix')
    if (!registeredConstants.has(source.sourceConstant)) failRoute(source.path, 'source constant missing from matrix')
  }

  for (const [classification, expected] of Object.entries(CLASSIFICATION_COUNTS)) {
    if (classCounts[classification] !== expected) {
      failGlobal(`${classification} classification expected ${expected}, registered ${classCounts[classification]}`)
    }
  }

  for (const branch of branches) {
    const registeredProviders = unique(matrix.routes
      .filter((route) => isRecord(route) && branch.constants.includes(route.sourceConstant))
      .flatMap((route) => Array.isArray(route.providers) ? route.providers : []))
    const missingProviders = branch.providers.filter((provider) => !registeredProviders.includes(provider))
    if (missingProviders.length > 0) {
      for (const sourceConstant of branch.constants) {
        const source = sourceByConstant.get(sourceConstant)
        failRoute(source?.path ?? sourceConstant, `source branch providers not fully registered: ${missingProviders.join(', ')}`)
      }
    }
  }

  const callerBindings = matrix.callerBindings
  const cb1 = isRecord(callerBindings) ? callerBindings.CB1 : null
  if (!isRecord(cb1)
    || cb1.status !== 'complete'
    || cb1.symbol !== 'verifySageServiceCaller'
    || !sameStrings(cb1.checks, CB1_CHECKS)
    || !sameStrings(cb1.missing, CB1_MISSING)) {
    failGlobal('CB1 must be complete with all 6 registered checks and empty missing dimensions')
  }

  const bindingSourceMatches = input.callerBindingText.includes('export function verifySageServiceCaller(')
    && input.callerBindingText.includes('if (!isSageServiceUrl(url)) return null')
    && input.callerBindingText.includes("const origin = request.headers.get('origin')")
    && input.callerBindingText.includes('if (origin !== null && origin !== SAGE_APP_ORIGIN) return null')
    && input.callerBindingText.includes('const resolvedOrigin = authority?.readVerifiedOrigin !== undefined')
    && input.callerBindingText.includes('if (resolvedOrigin !== SAGE_APP_ORIGIN) return null')
    && input.callerBindingText.includes('if (!frame.ready || frame.contaminated) return null')
    && input.callerBindingText.includes('authority?.readActiveSession?.()')
    && input.callerBindingText.includes('authority?.hasReadPolicy?.() === true')
    && input.mainIndexText.includes('installSageCallerGate(')
    && input.mainIndexText.includes('readVerifiedOrigin:')
    && input.mainIndexText.includes('readActiveSession:')
    && input.mainIndexText.includes('hasReadPolicy:')
  if (!bindingSourceMatches) failGlobal('CB1 source no longer matches the registered complete caller-binding checks')

  const projectionReadAssemblyMatches = input.mainAppServiceText.includes('function createProjectionReadRunner(')
    && input.mainAppServiceText.includes('const result = await admitProjectionRead<ProjectionReadCandidate, ProjectionReadValue>({')
    && input.mainAppServiceText.includes('runProjectionRead: createProjectionReadRunner(options)')
    // T03/A (user-authorised): the device state collection rides the active-matter grant; the
    // blanket "every collection unavailable" pin must not return, and no other collection is
    // resolved without its own main-owned object resolver.
    && input.mainAppServiceText.includes("return candidate.collection === 'state'")
    && !input.mainAppServiceText.includes("if (candidate.kind === 'collection') return { state: 'unavailable' as const }")
  if (!projectionReadAssemblyMatches) failGlobal('projection-read main assembly is missing or bypassed')

  // CTX-01C (ADR-0324) + F-021 (ADR-0456): the pre-selection session-scoped reads. Exactly two
  // operations may ride the device aggregate path (state.read, search.query), only while the
  // context is inactive, and the kernel must keep its session/frame admission and its post-read
  // echo. A third operation, a relaxed guard or a lost admission step is a drift; the kernel's
  // own exclusivity is covered by projection-read-device-aggregate.spec.ts.
  const deviceAggregateReadMatches = input.mainAppServiceText.includes(
    "if ((intent.operation === 'state.read' || intent.operation === 'search.query')\n      && options.activeMatterContext?.snapshot() === null) {",
  )
    && input.mainAppServiceText.includes('admitDeviceAggregateRead<Response>({')
    && (input.mainAppServiceText.match(/admitDeviceAggregateRead</gu) ?? []).length === 1
    && input.projectionReadAdmissionText.includes('export async function admitDeviceAggregateRead<TValue>(input: {')
    && input.projectionReadAdmissionText.includes('const sessionStep = await checkStep(ports.verifyIdentitySession, callerRequest, isIdentitySessionFact)')
    && input.projectionReadAdmissionText.includes('const frameStep = await checkStep(ports.verifyFrame, callerRequest, isFrameFact)')
    && input.projectionReadAdmissionText.includes('if (postSessionStep.value.sessionRef !== sessionStep.value.sessionRef) {')
    && input.projectionReadAdmissionText.includes('if (postFrameStep.value.frameGeneration !== frameStep.value.frameGeneration) {')
    && input.projectionReadAdmissionText.includes("return failure(sessionStep.state, 'initial-context', correlation)")
    && input.projectionReadAdmissionText.includes("return failure(frameStep.state, 'fresh-scope', correlation)")
  if (!deviceAggregateReadMatches) {
    failGlobal('the device aggregation read (ADR-0324/ADR-0456) is missing, widened beyond the session-scoped pair, or lost its admission steps')
  }

  // ADR-0325: the bridge terminal resolves the declared ANSWER ({ok:true, result}) — every
  // consumer parses that shape via asBridgeAnswer; resolving message.result alone handed them
  // a bare payload that every reader classified as 'bridge-answer-unrecognised'.
  const bridgeResultContractMatches = input.hostProcessText.includes('pending.resolve({ ok: true, result: message.result })')
    && !input.hostProcessText.includes('pending.resolve(message.result)')
  if (!bridgeResultContractMatches) {
    failGlobal('the bridge-result terminal must resolve the declared answer shape (ADR-0325)')
  }

  // ADR-0327: only a MATERIALLY degraded fiber (FAILED=3 / DISPOSED=4) invalidates the attested
  // runtime — cordis emits internal/status for every transition, and the unfiltered listener
  // killed the bridge on the first session's routine lazy activation.
  const hostInvalidationFilterMatches = input.hostEntryText.includes('if (fiber.state !== 3 && fiber.state !== 4 && fiber.state !== 5) return')
    && !input.hostEntryText.includes("hostCtx.on('internal/status', () => {")
  if (!hostInvalidationFilterMatches) {
    failGlobal('the host runtime-invalidation listener must filter to degraded fiber states (ADR-0327)')
  }

  // ADR-0334: the instance credential surface. The route must keep its three-part grammar
  // (exact action/name/value keys, uppercase name, 8–512 trimmed non-control value), the port
  // must keep the identity-session gate and stay the single createCredentials call site, and
  // the composition must keep its unavailable-first default. A widened key set, a dropped
  // identity gate or a second call site is a drift.
  const credentialSurfaceMatches = input.routeSkeletonText.includes("const SAGE_CREDENTIALS_PATH = '/.sage/credentials'")
    && input.routeSkeletonText.includes("const allowed = action === 'set' ? ['action', 'name', 'value'] : ['action', 'name']")
    && input.routeSkeletonText.includes('!/^[A-Z][A-Z0-9_]*$/u.test(name)')
    && input.routeSkeletonText.includes('secret.length < 8 || secret.length > 512')
    // ADR-0464: the port is hoisted so the inbox poller's presence probe shares the same
    // write-only bridge — one createCredentials call site still, wired to the route as
    // `credentials: credentialsPort`.
    && input.mainIndexText.includes('credentialsPort = createCredentials(')
    && input.mainIndexText.includes('credentials: credentialsPort')
    && (input.mainIndexText.match(/createCredentials\(/gu) ?? []).length === 1
    && input.mainIndexText.includes('() => vault.identitySession(),')
    && input.compositionText.includes("code: 'credentials-unavailable'")
    && input.compositionText.includes("code: 'credentials-failed'")
  if (!credentialSurfaceMatches) {
    failGlobal('the instance credential surface (ADR-0334) lost its grammar, identity gate, single call site or unavailable-first default')
  }

  // ADR-0339: the saved-model-routes surface. Grammar (route/api/URL/models), the identity gate
  // and the single createModelConfig call site stay pinned; the test action must keep reading
  // the SAVED route (a renderer-supplied endpoint would be a key-exfiltration seam).
  const modelRoutesSurfaceMatches = input.routeSkeletonText.includes("const SAGE_MODEL_CONFIG_PATH = '/.sage/model-config'")
    && input.routeSkeletonText.includes("fields.api !== 'openai-completions' && fields.api !== 'openai-responses' && fields.api !== 'anthropic-messages'")
    && input.routeSkeletonText.includes('fields.models.length === 0 || fields.models.length > 64')
    && input.mainIndexText.includes('const modelRoutesPort = createModelConfig(')
    && input.mainIndexText.includes('modelRoutes: modelRoutesPort,')
    && (input.mainIndexText.match(/createModelConfig\(/gu) ?? []).length === 1
    && input.compositionText.includes("code: 'model-config-unavailable'")
    && input.compositionText.includes("code: 'model-config-failed'")
  if (!modelRoutesSurfaceMatches) {
    failGlobal('the saved-model-routes surface (ADR-0339) lost its grammar, single call site or unavailable-first default')
  }

  const projectionReadOwnerMatches = input.mainIndexText.includes("import { projectionReadScope } from './authority/projection-read-scope.js'")
    && input.mainIndexText.includes('const scope = projectionReadScope.current()')
    // T03 (authorised wiring): the read-policy ports are bound to one memoised main-owned policy —
    // selection-time matter.read grants and per-operation projection.read grants over the
    // instance-local organization policy (local-read only). The previous explicit-absent pins
    // must not return, and the per-request rebuild (which would drop the bound-scope ledger) is a drift.
    && input.mainIndexText.includes("import { createProjectionReadPolicy, type ProjectionReadPolicy } from './authority/projection-read-policy.js'")
    && input.mainIndexText.includes('let readPolicy: ProjectionReadPolicy | null = null')
    && input.mainIndexText.includes('authorizeMatterRead: (request) => readPolicyFor().authorizeMatterRead(request)')
    && input.mainIndexText.includes('authorizeProjectionRead: (request) => readPolicyFor().authorizeProjectionRead(request)')
    && !input.mainIndexText.includes('authorizeMatterRead: () => undefined')
    && !input.mainIndexText.includes('authorizeProjectionRead: () => undefined')
    && !input.mainIndexText.includes('currentMatterRef')
    && !input.mainIndexText.includes('newest converted draft')
  if (!projectionReadOwnerMatches) failGlobal('projection-read request owner or production read-policy wiring drifted')

  const protectedBypasses = matrix.routes.filter((route) => isRecord(route)
    && route.classification === 'protected-effect'
    && isRecord(route.currentAuthority)
    && route.currentAuthority.status === 'violation')
  if (protectedBypasses.length !== 0) {
    failGlobal(`expected 0 protected-effect bypass violations, registered ${protectedBypasses.length}`)
  }

  const directProviderBypasses = protectedBypasses.filter((route) => route.currentAuthority.mode === 'direct-provider-bypass')
  if (directProviderBypasses.length !== 0) {
    failGlobal(`expected 0 direct-provider-bypass violations, registered ${directProviderBypasses.length}`)
  }
  // Name the set, not just its size: swapping one bypass for another must not read as "still 10".
  const directProviderPaths = directProviderBypasses.map((route) => route.path)
  for (const path of directProviderPaths) {
    if (!DIRECT_PROVIDER_BYPASS_PATHS.has(path)) {
      failGlobal(`unregistered direct-provider-bypass path: ${path} (add it to DIRECT_PROVIDER_BYPASS_PATHS with a reason)`)
    }
  }
  for (const path of DIRECT_PROVIDER_BYPASS_PATHS) {
    if (!directProviderPaths.includes(path)) {
      failGlobal(`DIRECT_PROVIDER_BYPASS_PATHS names ${path} but the matrix no longer reports it as a direct-provider bypass; update the set and the count in the same change`)
    }
  }

  const admittedProtectedRoutes = matrix.routes.filter((route) => isRecord(route)
    && route.classification === 'protected-effect'
    && isRecord(route.protectedAdmission)
    && route.protectedAdmission.actual === true
    && isRecord(route.currentAuthority)
    && route.currentAuthority.status === 'compliant')
  // E2E-14 (ADR-0607): prepare-confirm, kickoff-plan, playbook and edit-drafts/create enter compliant admission (42 admitted protected routes total).
  if (admittedProtectedRoutes.length !== 42) {
    failGlobal(`expected 42 protected-effect admitted routes, registered ${admittedProtectedRoutes.length}`)
  }

  const custodyViolations = matterCustodyViolations(input)
  for (const violation of custodyViolations) failGlobal(violation)

  const identityViolations = sessionCoreIdentityViolations(input)
  for (const violation of identityViolations) failGlobal(violation)

  const registryViolations = runtimeInventoryRegistryViolations(input)
  for (const violation of registryViolations) failGlobal(violation)

  const publicationViolations = sessionPromptPublicationViolations(input)
  for (const violation of publicationViolations) failGlobal(violation)

  const targetViolations = sessionPromptTargetViolations(input)
  for (const violation of targetViolations) failGlobal(violation)

  const compatibilityViolations = sessionCoreCompatibilityViolations(input)
  for (const violation of compatibilityViolations) failGlobal(violation)

  const registryStepViolations = sessionPromptRegistryViolations(input)
  for (const violation of registryStepViolations) failGlobal(violation)

  const preflightViolations = sessionPromptPreflightViolations(input)
  for (const violation of preflightViolations) failGlobal(violation)

  const prepareViolations = sessionPromptPrepareViolations(input)
  for (const violation of prepareViolations) failGlobal(violation)

  const turnCloseViolations = sessionPromptTurnCloseViolations(input)
  for (const violation of turnCloseViolations) failGlobal(violation)

  const reconcileViolations = sessionSendReconcileViolations(input)
  for (const violation of reconcileViolations) failGlobal(violation)

  const currencyViolations = hostEpochCurrencyViolations(input)
  for (const violation of currencyViolations) failGlobal(violation)

  const readoutViolations = readoutEpochViolations(input)
  for (const violation of readoutViolations) failGlobal(violation)

  const attemptStatusViolations = sessionAttemptStatusViolations(input)
  for (const violation of attemptStatusViolations) failGlobal(violation)

  const streamViolations = sessionStreamViolations(input)
  for (const violation of streamViolations) failGlobal(violation)

  const persistenceViolations = sessionPromptPersistenceViolations(input)
  for (const violation of persistenceViolations) failGlobal(violation)

  const dispatchViolations = sessionPromptDispatchViolations(input)
  for (const violation of dispatchViolations) failGlobal(violation)

  const pathAuthorityViolations = rendererPathAuthorityViolations(input)
  for (const violation of pathAuthorityViolations) failGlobal(violation)

  const deviceInstanceConfigViolations = deviceInstanceConfigAdmissionViolations(input)
  for (const violation of deviceInstanceConfigViolations) failGlobal(violation)

  if (violations.length === 0) {
    return {
      status: 'pass',
      expected: EXPECTED_ROUTES,
      discovered,
      checked: EXPECTED_ROUTES,
      skipped: 0,
      failed: 0,
      typedSkips: [],
      reason: `${EXPECTED_ROUTES} Sage routes match the checked-in authority truth matrix`,
      note: '17 read-only routes enter projection-read admission; projection reads evaluate the main-owned read policy (identity session + instance-local organization policy grants, local-read only) and stay unavailable without a session, grants or a bound selection; the device state collection rides the active-matter grant (T03/A), file-reference is the only admitted opaque resolver for edit-drafts/create source reads, the edit-draft resolver binds a draft id to the fresh matter and trusted root for the diff read, and search plus other opaque-object reads still need their own main-owned object resolvers. CTX-01C (ADR-0324) + ADR-0456: while the context is inactive, exactly two reads are admitted session-scoped — the device aggregation (`state.read`), how the renderer learns the matter roster and the CAS generation that activate the first matter, and `search.query`, whose hits span every local matter draft and the base session corpus and therefore bind to no single matter — gated on the request-scoped caller, a signed-in identity session and a ready, uncontaminated frame, carrying no matter fact and echoing identity/frame after the read; the typed admission failure rides the wire with its real stage instead of the former generic collapse. 46 local-system route records enter device-local admission (WSX-06 adds /.sage/workspace/pick; NA-06 adds /.sage/diagnostics/open-crash-dumps; CUX-15 adds /.sage/attention; B03 adds /.sage/approval-grants/revoke; E2E-12 adds /.sage/knowledge/wiki/generate — the bounded on-demand repoWiki generator over admitted workspace roots, behind the same write-side admission): bootstrap exposes only the runtime enum, auth status and requested theme/density; device-preferences exposes only the eight requested values, savedAt and observed effectiveTheme; the settings route serves the five closed settings families through its read and write halves — GET reads the sealed families document, POST saves one closed family patch through the write-side admission; the extensions route reads the instance-local plugin-declaration layer while the skills, connectors and agents homes still answer their own named unavailable, and the extensions/mcp route reads and rewrites the instance-local MCP client rows in cordis.local.patch.yml re-judged against the live tool registry; T17 (ADR-0486) adds the extensions/install pair — GET folds the install ledger, the mount rows and the active-generation dependency proof into one status, POST is the named install act that commits one ledger entry plus one mount row and runs a sealed-generation materialize transaction whose rollback removes both writes on failure, with domain refusals arriving on the 200 receipt. R12 adds the exportable diagnostics bundle — versions, platform and three-state checks only, with machine paths scrubbed, and the extensions catalog proxy serves the trimmed community dsh-plugin-catalog index through the same read-side admission; R13 adds the artifact version list and the two-version diff over the one confirmed readable version, naming any version it does not hold instead of synthesizing lines. The Figma expert directory adds /.sage/experts and /.sage/teams: user-created experts (USR- ids) and user-created teams are device-local catalogue data — reads answer the store rows and writes are the named create/update/remove acts, with team membership validated against the built-in registry and USR- experts; a custom expert is a directory entry, never a runtime grant. The Figma memory domain adds /.sage/memory: distilled personal memory items and the auto-memory/distill-model settings are device-local personal data — the read answers the store rows plus the effective settings and the write is the named item-create/item-update/item-remove/settings-update acts; A16 adds the proposal-create/proposal-promote/proposal-discard acts over a separate memory/proposals.json ledger — drafts never enter the recall chain and promotion requires an A03 regression evidence reference Each remains unavailable-first without its own main-owned runner. Figma review domain adds /.sage/reviews: review reports and findings are a device-local ledger keyed by matter reference — the read answers the store rows and the write is the named report-create/finding-create/finding-update/finding-apply/finding-dismiss acts with the pending to applied-or-dismissed state machine; finding-apply records the decision only, the rewritten artifact revision belongs to the the orchestration artifact-recorded flow. Each remains unavailable-first without its own main-owned runner. Figma knowledge-graph domain adds /.sage/knowledge/graph: business entities and edges are device-local graph data under knowledge/graph-entities.json and knowledge/graph-edges.json — the read answers the merged projection (business stores plus materialized expert nodes and collaboration edges computed at read time from flow runs and review reports) and the write is the named entity-create/entity-update/entity-remove/edge-create/edge-remove acts; expert nodes and collaboration edges have no write act. It remains unavailable-first without its own main-owned runner. Figma inbox domain adds /.sage/inbox/channels: channel configuration (feishu/wecom), wake policy and poll bookkeeping are device-local data under inbox/channels.json — credentialsRef names the instance-credential store and values never enter the file; wake mode persists only poll (webhook reserved, never enabled locally). It remains unavailable-first without its own main-owned runner. Figma inbox domain adds /.sage/inbox/messages: the inbound message ledger (inbox/messages.json) is device-local data — message-record dedupes on (channelId, externalId), message-update links a matterRef validated against the matterList projection, and credential values never enter the file. It remains unavailable-first without its own main-owned runner. Figma billing domain adds /.sage/billing: local-estimate records (billing/records.json) and the editable price book (billing/price-book.json) are device-local data — billing-generate counts the real usage ledgers (flow runs, review reports, outcome evaluations, playbook runs) inside a YYYY-MM period and prices them; it is an estimate, never vendor billing, and no payment provider exists. It remains unavailable-first without its own main-owned runner. The Figma workspace-rules domain adds /.sage/workspace-rules: workspace-scoped convention rules are device-local documents with append-only version history — the read answers every rule row and the write is the named rule-create/rule-update/rule-remove/rule-rollback acts; rollback appends a new version, never rewrites history, and rules carry no enforcement or session-injection claim. It remains unavailable-first without its own main-owned runner. T9 adds the domain decide write; T7 adds the attachments/thumbnail read — the sealed image bytes of one run-local item through the same read-side admission, the machine path never in the grammar. The home-page creation branch rides the real custodian over the Sage-owned authoritative store (T04): appendId idempotent per attempt, formal identity derived from the service-issued correlation, and a receipt only from a proven commit. The session family evaluates the real Identity / Policy step for the registered session.send (T05 first cut): an unregistered operation answers not-ready before any policy read, a missing grant is a denial, and the chain now also passes the real target step over the shipped requirement bundle (T05 mid, ADR-0282) and the real compatibility step over the shipped matrix publication at the last trusted observation instant (T05 mid step 6, ADR-0284) and the real registry step (T05 mid step 7, ADR-0286) — which resolves the approved first-party capability of the operation from the same published-snapshot provider the inventory observed, binding snapshot generation, requirement declaration and approval state — the real preflight step over the live runtime-effective observation of the Host epoch (T05 mid step 8, ADR-0287) and the real persistence step — pre-write re-verification plus the atomic attempt and evaluation-evidence append over the Sage-owned store (T05 mid step 9, ADR-0288) — the real dispatch step — shared re-verification, cheap port re-runs, then the sole channel call with its own outcome detail (T05 mid step 10, ADR-0289) — the governed first-revision prepare over the same front ports (T05 prepare, ADR-0290) — where the selection kernel ensures the runnable revision before its CAS, so the bound context names the revision that runs (ADR-0291) — the turn-end closure that completes the attempt, light `attempt-succeeded` for completed turns and the existing `attempt-failed` for error kinds, keyed on the cursor-edged turn end (ADR-0293), and the send-path reconcile that heals a stuck attempt from the observable fold before the next admission (ADR-0293 alternative C). The admission-visible inventory observation is served only while the live Host snapshot still names the same active epoch (ADR-0294), and the plugin readout lists rows only for that same epoch (ADR-0295). Completed turns on decision-demanding scopes stay open for the review path (ADR-0295). The runtime inventory composition carries the Capability Registry at its kernel-sealed published face (C2D.2A; first-party publication, ADR-0285): a shipped first-party snapshot — admitted only through the kernel parse plus re-seal round trip — supersedes the bundled empty default, releasing the descriptor stage end to end. The first session-prompt target publication (T05 mid): owner-approved policy statements and plan constants compose through the candidate line into a sealed requirement over a freshly re-observed descriptor (strict exact model face), the sealed snapshot ships in the shell-owned publications tree and is kernel-parsed once at startup. 45 protected-effect routes enter unavailable-first or source-read+precheck/auth-lifecycle governed admission; 0 protected-effect bypasses remain registered as violations, including 0 direct-provider bypasses and one protected route with both source-read and session-core precheck admission (E2E-14 / CB1 complete). Ticket 024 side chats joined the admission (2026-10-22): the four commands used to call their providers directly, so any frame-bearing caller could create a side chat under any matterRef and address any sideChatId; create now carries its matterRef as a candidate against main-owned active context, send/read/return carry an opaque sideChatId that the main-owned side-chat store resolves to its owning matter, and the candidate step compares that owner with the matter the kernel already bound (ADR-0389), so a foreign id answers unavailable exactly like an unknown one; all four answer unavailable-first because none is registered in ACTION_AUTHORITY_TABLE. Matter link (ADR-0348): link/default writes use an independent matter-read grant, exact local-write grant, formal current Matter, fresh workspace/follow fold and a final main-owned recheck before the durable trail append; link may precede active context selection, but never activates it. L1-A (ADR-0320): the matter-governance family is the second protected-effect family — its five-step profile (caller/context/candidate/identity/dispatch) admits the four matter.admin writes over the real identity policy, the renderer matterRef is only a candidate paired against the active context, and each dispatched receipt carries the provider-owned read-back status. L1-B (ADR-0321): the matter-groups route joins the same family — the four named group commands (create/rename/remove/membership) ride the five-step profile, membership stays row-by-row, and the route pairs each receipt identity before answering. L1-C (ADR-0323/ADR-0351): the draft-custody family is the third — the four custody commands (create/update/cancel/reconcile) ride the same five-step profile over the Sage-owned draft store, the reconcile verdict (settled/failed/unknown) is the custodian-owned determinate answer, and the two confirmation-pipeline routes (prepare-confirm and convert) run the same-source device precheck (admitDraftConversionPrecheck) before touching the store; convert adds the layered creation grant (D2b, ADR-0351). ADR-0370: stop/resume ride the session-family front authority chain (caller/context/candidate/identity) and then the main-injected channel port; they have no published target/registry entry, and the resume cwd comes from the main-owned default link. B batch stage 3 (ADR-0317): the dispatch step serves all seven registered session-control operations through their own real handlers — each success carries a per-operation receipt, the approval receipt is shape-checked and identity-paired across the kernel seam, and an unwired handler keeps exactly its own operation not-dispatched (retryable admission-unavailable). B batch stage 4: a control operation closes its attempt synchronously with the proven outcome — succeeded or failed through the domain kernel, outcome-unknown keeps the durable marker and the attempt stays open fail-closed. ADR-0339 adds the device-local saved-model-routes surface (/.sage/model-config): identity-gated in the main-owned port, path-addressed settings writes into the llm-pi-ai user layer, and a connectivity test that interrogates only the SAVED route (renderer never supplies an endpoint) with no business content — registered as a protected-effect bypass like its credential sibling. ADR-0334 adds the device-local instance credential surface (/.sage/credentials): caller-bound, identity-session-gated, name-allowlisted and value-grammar-checked in the main-owned port before the bridge hop; the value is write-only and the read half cannot carry it — registered as a protected-effect bypass because its bespoke admission is not a member of any registered family. BR-65 adds the two source-pick routes — /.sage/knowledge/import-source-pick and /.sage/extensions/skill-source-pick — the main-owned dialog picks that fingerprint the admitted source and hold a single-use in-memory token the matching write re-verifies; the renderer never supplies file bytes or paths. Gate pass is registry/source agreement, not full product availability.',
      violations: [],
    }
  }

  if (globalFailure) return failAll(discovered, violations)
  const failed = Math.max(1, Math.min(EXPECTED_ROUTES, failedRoutes.size))
  return {
    status: 'fail',
    expected: EXPECTED_ROUTES,
    discovered,
    checked: EXPECTED_ROUTES - failed,
    skipped: 0,
    failed,
    typedSkips: [],
    reason: `Sage route authority matrix drifted on ${failed} route(s)`,
    note: 'Registry mismatch is a gate failure; registered authority violations are not exemptions.',
    violations,
  }
}
