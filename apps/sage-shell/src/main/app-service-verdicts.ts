/** Verdict guards and write-outcome types extracted from `app-service.ts` (line-count contract).
 *  Pure `value is` predicates plus the collaboration rejection body helper — same checks,
 *  same order, relocated so the service assembly stays under its pinned line budget. */
import { SAGE_RUNTIME_STATUSES, SageRuntimeStatus } from '../product/contracts.js'
import type { ExtensionsEntries, ExtensionsRuntimeState, LocalSystemBootstrapState, CollaborationWriteReceipt, PluginCatalogReadValue } from '../appservice/contracts.js'
import type { CustomExpertRecord, ExpertDirectoryWriteOutcome, ExpertTeamRecord } from './extensions/expert-directory-store.js'
import type { MemoryItemRecord, MemorySettingsRecord, MemoryWriteOutcome } from './memory/memory-store.js'
import type { MemoryProposalView } from '../appservice/contracts.js'
import type { ReviewFindingRecord, ReviewReportRecord, ReviewWriteOutcome } from './matter/review-store.js'
import type { GraphWriteOutcome, KnowledgeGraphProjection } from './knowledge/graph-store.js'
import type { InboxChannelWriteOutcome } from './inbox/inbox-channel-store.js'
import type { InboxMessageWriteOutcome } from './inbox/inbox-message-store.js'
import type { BillingWriteOutcome } from './commerce/billing-store.js'
import { hasExactKeys, isCanonicalIsoTimestamp } from './dto-validation.js'

export type CollaborationWriteOutcome =
  | CollaborationWriteReceipt
  | { readonly state: 'rejected', readonly code: string, readonly message: string }

export function isCollaborationRejection(value: unknown): value is { readonly state: 'rejected', readonly code: string, readonly message: string } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return record.state === 'rejected' && typeof record.code === 'string' && typeof record.message === 'string'
}

export function collaborationRejectionBody(
  value: { readonly code: string, readonly message: string },
  correlation: string,
): Record<string, string | boolean> {
  return { code: value.code, stage: 'intent', retryable: false, correlation }
}
export function isLocalSystemBootstrapState(value: unknown): value is LocalSystemBootstrapState {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (!hasExactKeys(record, ['auth', 'display', 'identityFailure', 'runtime', 'trialActive'])) return false
  const runtime = record.runtime as { readonly status?: unknown } | null | undefined
  const auth = record.auth as { readonly status?: unknown } | null | undefined
  const display = record.display as { readonly theme?: unknown, readonly density?: unknown } | null | undefined
  return typeof runtime === 'object' && runtime !== null
    && hasExactKeys(runtime as Record<string, unknown>, ['status'])
    && SAGE_RUNTIME_STATUSES.includes(runtime.status as SageRuntimeStatus)
    && typeof auth === 'object' && auth !== null
    && hasExactKeys(auth as Record<string, unknown>, ['status'])
    && (auth.status === 'signed-in' || auth.status === 'signed-out' || auth.status === 'pending')
    && typeof display === 'object' && display !== null
    && hasExactKeys(display as Record<string, unknown>, ['density', 'theme'])
    && (display.theme === 'light' || display.theme === 'dark' || display.theme === 'system')
    && (display.density === 'comfortable' || display.density === 'compact')
    && (record.identityFailure === null
      || record.identityFailure === 'identity-refresh-unavailable'
      || record.identityFailure === 'identity-refresh-rejected')
    && typeof record.trialActive === 'boolean'
}
/** QDR.P07: the collaboration write receipt. Exact keys, a store-stamped time, and a status from
 *  the closed set — nothing the store did not itself produce. */
export function isCollaborationWriteReceipt(value: unknown): value is CollaborationWriteReceipt {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  const idOk = typeof record.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(record.id)
  const savedOk = typeof record.savedAt === 'string' && isCanonicalIsoTimestamp(record.savedAt)
  if (record.state !== 'saved' || !idOk || !savedOk) return false
  if (record.entity === 'work-item') {
    if (!hasExactKeys(record, ['entity', 'id', 'savedAt', 'state', 'workItemKind'])) return false
    return record.workItemKind === 'needs' || record.workItemKind === 'clarification' || record.workItemKind === 'updates'
  }
  if (!hasExactKeys(record, ['entity', 'id', 'savedAt', 'state', 'status'])) return false
  return (record.entity === 'project' || record.entity === 'issue' || record.entity === 'discussion')
    && (record.status === 'backlog' || record.status === 'active' || record.status === 'review' || record.status === 'done'
      || record.status === 'open' || record.status === 'waiting' || record.status === 'resolved')
}

/** The admitted value is either the receipt or the store's own refusal — never a third shape. */
export function isCollaborationWriteOutcome(value: unknown): value is CollaborationWriteOutcome {
  return isCollaborationWriteReceipt(value) || isCollaborationRejection(value)
}

/** The closed save receipt: one exact family, the confirmed timestamp, the saved marker. */
/** T12: the create receipt. Exact keys, a minted id, and a canonical timestamp — nothing the
 *  store did not itself produce. */
export function isKnowledgeBaseSavedReceipt(value: unknown): value is {
  readonly state: 'saved'
  readonly baseId: string
  readonly savedAt: string
  readonly pairing?: { readonly url: string | null; readonly expiresAt: string | null; readonly lanEnabled: boolean }
  readonly workspaceLock?: { readonly locked: boolean; readonly reason: string | null; readonly lockedAt: string | null; readonly hasPassphrase: boolean }
} {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  const hasPairing = 'pairing' in record
  const hasWorkspaceLock = 'workspaceLock' in record
  if (hasPairing && hasWorkspaceLock) return false
  const expectedKeys = hasPairing
    ? ['baseId', 'pairing', 'savedAt', 'state']
    : hasWorkspaceLock
      ? ['baseId', 'savedAt', 'state', 'workspaceLock']
      : ['baseId', 'savedAt', 'state']
  if (!hasExactKeys(record, expectedKeys)) return false
  if (hasPairing) {
    const p = record.pairing
    if (p === null || typeof p !== 'object' || Array.isArray(p)) return false
    const pr = p as Record<string, unknown>
    if (!hasExactKeys(pr, ['expiresAt', 'lanEnabled', 'url'])) return false
    if ((pr.url !== null && typeof pr.url !== 'string')
      || (pr.expiresAt !== null && typeof pr.expiresAt !== 'string')
      || typeof pr.lanEnabled !== 'boolean') return false
  }
  if (hasWorkspaceLock) {
    const wl = record.workspaceLock
    if (wl === null || typeof wl !== 'object' || Array.isArray(wl)) return false
    const wr = wl as Record<string, unknown>
    if (!hasExactKeys(wr, ['hasPassphrase', 'locked', 'lockedAt', 'reason'])) return false
    if (typeof wr.locked !== 'boolean'
      || typeof wr.hasPassphrase !== 'boolean'
      || (wr.reason !== null && typeof wr.reason !== 'string')
      || (wr.lockedAt !== null && typeof wr.lockedAt !== 'string')) return false
  }
  // The write union's receipt vocabulary: kb-<uuid> bases, the extension declaration
  // receipt, runtime-capabilities (+PAIR:<code> on pairing mint), workspace-lock and
  // artifact version restores (v<n>). Anything else is not a receipt this route produced.
  return record.state === 'saved'
    && typeof record.baseId === 'string'
    && (/^kb-[0-9a-f-]{36}$/u.test(record.baseId)
      || record.baseId === 'ext-declaration'
      || record.baseId === 'runtime-capabilities'
      || record.baseId === 'workspace-lock'
      || /^PAIR:[0-9]{6}$/u.test(record.baseId)
      || /^v[0-9]+$/u.test(record.baseId))
    && typeof record.savedAt === 'string' && isCanonicalIsoTimestamp(record.savedAt)
}

/** W9-B-2 / ADR-0517 D2: deterministic skill-payload refusals ride the receipt channel so the
 *  caller sees the named code; IO failures stay on the framework unavailable path. */
export type KnowledgeWriteOutcome =
  | {
    readonly state: 'saved'
    readonly baseId: string
    readonly savedAt: string
    readonly pairing?: { readonly url: string | null; readonly expiresAt: string | null; readonly lanEnabled: boolean }
    readonly workspaceLock?: { readonly locked: boolean; readonly reason: string | null; readonly lockedAt: string | null; readonly hasPassphrase: boolean }
  }
  | { readonly state: 'rejected', readonly code: string, readonly message: string }

type SkillInstallRejectCode = 'skill-id-refused' | 'skill-path-refused' | 'skill-files-refused'
  // BR-65: source-admission refusals shared by document-import and skill bundles.
  | 'source-admission-required' | 'source-path-invalid' | 'source-protected-root'
  | 'source-unreadable' | 'source-not-file' | 'source-too-large' | 'catalog-ref-unknown'
  | 'source-token-unknown' | 'source-token-expired' | 'source-token-kind' | 'source-drifted'
  | 'source-unsupported-binary' | 'document-parse-failed' | 'source-empty'
  | 'embedding-url-invalid' | 'embedding-model-invalid' | 'embedding-key-sealed-unavailable'
  | 'workspace-lock-passphrase-required' | 'workspace-lock-passphrase-too-short'
  | 'workspace-lock-invalid-passphrase' | 'workspace-lock-store-unavailable'

const SKILL_INSTALL_REJECT_MESSAGES: Readonly<Record<SkillInstallRejectCode, string>> = {
  'skill-id-refused': '技能标识不是合法的包目录名',
  'skill-path-refused': '技能包内文件路径越出包根',
  'skill-files-refused': '技能包文件数或单文件体积超出上限',
  'source-admission-required': '缺少文件来源证明——内容必须来自经主进程核验的文件',
  'source-path-invalid': '文件来源路径无效',
  'source-protected-root': '所选文件位于受保护的数据目录内',
  'source-unreadable': '无法读取所选文件',
  'source-not-file': '所选来源不是普通文件',
  'source-too-large': '所选文件超出大小上限',
  'catalog-ref-unknown': '官方技能包引用无效',
  'source-token-unknown': '文件来源凭据无效或已使用——请重新选择文件',
  'source-token-expired': '文件来源凭据已过期——请重新选择文件',
  'source-token-kind': '文件来源凭据类型不匹配',
  'source-drifted': '所选文件在选择后发生了变化——请重新选择',
  'source-unsupported-binary': '暂不支持该二进制文件格式，请导入 PDF、DOCX、XLSX、PPTX、DOC、XLS 或 UTF-8 文档',
  'document-parse-failed': '文档内容解析失败，请确认文件未损坏且未加密后重试',
  'source-empty': '文件内容为空，未导入任何知识片段',
  'embedding-url-invalid': 'Embedding 接口地址必须为 https:// 或本机 localhost / 127.0.0.1 地址，且不得包含内嵌用户名密码',
  'embedding-model-invalid': 'Embedding 模型名不能为空或超过 128 字符',
  'embedding-key-sealed-unavailable': '本机系统密钥保险箱当前不可用，无法密封保存 Embedding API Key',
  'workspace-lock-passphrase-required': '请输入解锁口令',
  'workspace-lock-passphrase-too-short': '解锁口令长度不足（至少 4 个字符）',
  'workspace-lock-invalid-passphrase': '解锁口令不正确，工作区保持锁定',
  'workspace-lock-store-unavailable': '安全锁存储暂不可用，工作区保持锁定',
}

export function skillInstallRejection(code: SkillInstallRejectCode): { readonly state: 'rejected', readonly code: string, readonly message: string } {
  return { state: 'rejected', code, message: SKILL_INSTALL_REJECT_MESSAGES[code] }
}

export function isSkillInstallRejection(value: unknown): value is { readonly state: 'rejected', readonly code: string, readonly message: string } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state !== 'rejected' || typeof record.code !== 'string' || typeof record.message !== 'string') return false
  return record.code in SKILL_INSTALL_REJECT_MESSAGES
    && record.message === SKILL_INSTALL_REJECT_MESSAGES[record.code as SkillInstallRejectCode]
}

/** The admitted value is either the saved receipt or a named skill refusal — never a third shape. */
export function isKnowledgeWriteOutcome(value: unknown): value is KnowledgeWriteOutcome {
  return isKnowledgeBaseSavedReceipt(value) || isSkillInstallRejection(value)
}

export function isSettingsSavedReceipt(value: unknown): value is { readonly state: 'saved', readonly family: 'general' | 'shortcuts' | 'usage' | 'onboarding' | 'notifications' | 'accessibility' | 'tokenLimits' | 'uiSession', readonly savedAt: string | null } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (!hasExactKeys(record, ['family', 'savedAt', 'state'])) return false
  return record.state === 'saved'
    && (record.family === 'general' || record.family === 'shortcuts' || record.family === 'usage' || record.family === 'onboarding' || record.family === 'notifications' || record.family === 'accessibility' || record.family === 'tokenLimits' || record.family === 'uiSession')
    && (record.savedAt === null || isCanonicalIsoTimestamp(record.savedAt))
}
export type ExpertDirectorySliceRead =
  | { readonly state: 'read', readonly capturedAt: string, readonly experts: readonly CustomExpertRecord[] }
  | { readonly state: 'read', readonly capturedAt: string, readonly teams: readonly ExpertTeamRecord[] }

export function isExpertDirectorySliceRead(value: unknown): value is ExpertDirectorySliceRead {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state !== 'read' || typeof record.capturedAt !== 'string' || !isCanonicalIsoTimestamp(record.capturedAt)) return false
  if (Object.keys(record).length === 3 && Array.isArray(record.experts)) return true
  return Object.keys(record).length === 3 && Array.isArray(record.teams)
}

export function isExpertDirectoryWriteOutcome(value: unknown): value is ExpertDirectoryWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') return true
  if (record.state === 'rejected') {
    return typeof record.code === 'string' && record.code !== '' && typeof record.message === 'string'
  }
  return record.state === 'saved'
    && (record.entity === 'expert' || record.entity === 'team')
    && typeof record.id === 'string' && record.id !== ''
    && typeof record.savedAt === 'string' && isCanonicalIsoTimestamp(record.savedAt)
}
export type MemoryReadValue =
  | {
    readonly state: 'read'
    readonly capturedAt: string
    readonly items: readonly MemoryItemRecord[]
    readonly settings: MemorySettingsRecord
    /** A16: the proposal ledger, or null when that file is unreadable — a named absence, never
     *  an empty list standing in for a failed read. */
    readonly proposals: readonly MemoryProposalView[] | null
    readonly candidates?: readonly unknown[] | null
  }

export function isMemoryReadValue(value: unknown): value is MemoryReadValue {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return record.state === 'read'
    && typeof record.capturedAt === 'string' && isCanonicalIsoTimestamp(record.capturedAt)
    && Array.isArray(record.items)
    && (record.proposals === null || Array.isArray(record.proposals))
    && (record.candidates === undefined || record.candidates === null || Array.isArray(record.candidates))
    && record.settings !== null && typeof record.settings === 'object' && !Array.isArray(record.settings)
}

export function isMemoryWriteOutcome(value: unknown): value is MemoryWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') return true
  if (record.state === 'rejected') {
    return typeof record.code === 'string' && record.code !== '' && typeof record.message === 'string'
  }
  return record.state === 'saved'
    && (record.entity === 'item' || record.entity === 'settings' || record.entity === 'proposal' || record.entity === 'candidate')
    && typeof record.id === 'string' && record.id !== ''
    && typeof record.savedAt === 'string' && isCanonicalIsoTimestamp(record.savedAt)
}
export function isKnowledgeGraphReadValue(value: unknown): value is KnowledgeGraphProjection | { readonly state: 'unavailable' } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') return true
  return Array.isArray(record.entities) && Array.isArray(record.edges)
    && Array.isArray(record.expertNodes) && Array.isArray(record.collaborationEdges)
    && typeof record.capturedAt === 'string' && isCanonicalIsoTimestamp(record.capturedAt)
}

export function isGraphWriteOutcome(value: unknown): value is GraphWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') return true
  if (record.state === 'rejected') {
    return typeof record.code === 'string' && record.code !== '' && typeof record.message === 'string'
  }
  return record.state === 'saved'
    && (record.entity === 'entity' || record.entity === 'edge')
    && typeof record.id === 'string' && record.id !== ''
    && typeof record.savedAt === 'string' && isCanonicalIsoTimestamp(record.savedAt)
}
export function isInboxChannelWriteOutcome(value: unknown): value is InboxChannelWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') return true
  if (record.state === 'rejected') {
    return typeof record.code === 'string' && record.code !== '' && typeof record.message === 'string'
  }
  return record.state === 'saved'
    && record.entity === 'channel'
    && typeof record.id === 'string' && record.id !== ''
    && typeof record.savedAt === 'string' && isCanonicalIsoTimestamp(record.savedAt)
}
export function isInboxMessageWriteOutcome(value: unknown): value is InboxMessageWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') return true
  if (record.state === 'rejected') {
    return typeof record.code === 'string' && record.code !== '' && typeof record.message === 'string'
  }
  return record.state === 'saved'
    && record.entity === 'message'
    && typeof record.id === 'string' && record.id !== ''
    && typeof record.deduplicated === 'boolean'
    && typeof record.savedAt === 'string' && isCanonicalIsoTimestamp(record.savedAt)
}
export function isBillingWriteOutcome(value: unknown): value is BillingWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') return true
  if (record.state === 'rejected') {
    return typeof record.code === 'string' && record.code !== '' && typeof record.message === 'string'
  }
  return record.state === 'saved'
    && record.entity === 'billing'
    && typeof record.id === 'string' && record.id !== ''
    && typeof record.savedAt === 'string' && isCanonicalIsoTimestamp(record.savedAt)
}

export type ReviewReadValue =
  | { readonly state: 'read', readonly capturedAt: string, readonly reports: readonly ReviewReportRecord[], readonly findings: readonly ReviewFindingRecord[] }

export function isReviewReadValue(value: unknown): value is ReviewReadValue {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return record.state === 'read'
    && typeof record.capturedAt === 'string' && isCanonicalIsoTimestamp(record.capturedAt)
    && Array.isArray(record.reports)
    && Array.isArray(record.findings)
}

export function isReviewWriteOutcome(value: unknown): value is ReviewWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') return true
  if (record.state === 'rejected') {
    return typeof record.code === 'string' && record.code !== '' && typeof record.message === 'string'
  }
  return record.state === 'saved'
    && (record.entity === 'report' || record.entity === 'finding')
    && typeof record.id === 'string' && record.id !== ''
    && typeof record.savedAt === 'string' && isCanonicalIsoTimestamp(record.savedAt)
}

export function isExtensionEntry(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return hasExactKeys(record, ['displayName', 'id', 'origin', 'version'])
    && typeof record.id === 'string' && record.id !== ''
    && typeof record.displayName === 'string' && record.displayName !== ''
    && typeof record.version === 'string'
    && (record.origin === 'user' || record.origin === 'local-upload')
}

/** One closed category state: read carries its items, unavailable carries its named code. */
export function isExtensionsCategoryState(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'read') {
    return hasExactKeys(record, ['items', 'state'])
      && Array.isArray(record.items)
      && record.items.every((item) => isExtensionEntry(item))
  }
  if (record.state === 'unavailable') {
    return hasExactKeys(record, ['code', 'state']) && typeof record.code === 'string' && record.code !== ''
  }
  return false
}

/** T16: one trimmed pluginManager entry — every field is plain data the bridge already crossed. */
function isPluginRuntimeEntry(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return hasExactKeys(record, ['enabled', 'entryId', 'fiberPhase', 'moduleName', 'patchId', 'readOnlyReason'])
    && typeof record.entryId === 'string' && record.entryId !== ''
    && typeof record.moduleName === 'string' && record.moduleName !== ''
    && typeof record.enabled === 'boolean'
    && (record.fiberPhase === null || typeof record.fiberPhase === 'string')
    && (record.patchId === null || typeof record.patchId === 'string')
    && (record.readOnlyReason === null || typeof record.readOnlyReason === 'string')
}

/** T16: the runtime fold — a read carries trimmed rows, unavailable carries a named code. */
export function isExtensionsRuntimeState(value: unknown): value is ExtensionsRuntimeState {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'read') {
    return hasExactKeys(record, ['entries', 'state'])
      && Array.isArray(record.entries)
      && record.entries.every((entry) => isPluginRuntimeEntry(entry))
  }
  if (record.state === 'unavailable') {
    return hasExactKeys(record, ['code', 'state']) && typeof record.code === 'string' && record.code !== ''
  }
  return false
}

/** P04: the closed extensions store value — one capture instant, the four category states and
 *  the T16 runtime-inventory fold (ADR-0477: listPlugins evidence, never an install claim). */
export function isExtensionsStoredRead(value: unknown): value is { readonly state: 'read', readonly capturedAt: string, readonly entries: ExtensionsEntries, readonly runtime: ExtensionsRuntimeState } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (!hasExactKeys(record, ['capturedAt', 'entries', 'runtime', 'state'])) return false
  if (record.state !== 'read' || !isCanonicalIsoTimestamp(record.capturedAt)) return false
  if (!isExtensionsRuntimeState(record.runtime)) return false
  const entries = record.entries
  if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) return false
  const entriesRecord = entries as Record<string, unknown>
  return hasExactKeys(entriesRecord, ['agents', 'connectors', 'plugins', 'skills'])
    && isExtensionsCategoryState(entriesRecord.plugins)
    && isExtensionsCategoryState(entriesRecord.skills)
    && isExtensionsCategoryState(entriesRecord.connectors)
    && isExtensionsCategoryState(entriesRecord.agents)
}

function isNullableText(value: unknown): boolean {
  return value === null || typeof value === 'string'
}

function isPluginCatalogItem(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return hasExactKeys(record, ['category', 'description', 'enginesDsh', 'homepage', 'name', 'peerStatus', 'publishedAt', 'repository', 'title', 'version'])
    && typeof record.name === 'string' && record.name !== ''
    && typeof record.title === 'string' && record.title !== ''
    && isNullableText(record.description)
    && isNullableText(record.version)
    && isNullableText(record.category)
    && isNullableText(record.enginesDsh)
    && isNullableText(record.publishedAt)
    && isNullableText(record.homepage)
    && isNullableText(record.repository)
    && (record.peerStatus === 'ok' || record.peerStatus === 'incompatible' || record.peerStatus === 'unknown')
}

/** T16 (ADR-0477): the closed catalog read value — query echo, matched total and the bounded
 *  item slice. Remote rows reach the wire only through this shape. */
export function isPluginCatalogReadValue(value: unknown): value is PluginCatalogReadValue {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return hasExactKeys(record, ['capturedAt', 'items', 'query', 'state', 'total'])
    && record.state === 'read'
    && isCanonicalIsoTimestamp(record.capturedAt)
    && typeof record.query === 'string'
    && typeof record.total === 'number' && Number.isInteger(record.total) && record.total >= 0
    && Array.isArray(record.items)
    && record.items.every((item) => isPluginCatalogItem(item))
}