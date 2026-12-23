/**
 * Wave H2 SANBAO-10 / RT-025 / XREPO-05/13: ownership receipts and safe rollback for
 * AccessPlan mounts.
 *
 * Every mutating mounter records exactly what THIS mount newly created. A receipt never
 * covers reused or pre-existing resources, so `retainSafeComponents=false` can undo only
 * this mount's additions. Built-in 53 seats are never deleted: seat rollback restores the
 * `profile-current.json` pointer and removes only the agents-layer row this mount added.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, rmdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { ExpertKnowledgeBindingRecord } from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import type { AccessPlanItemWire } from '../../domain/access-plan-contracts.js'
import { writeAtomicBytes0600, writeAtomicJson0600, writeEnvelope } from '../../persistence/atomic-json-store.js'
import type { SagePaths } from '../../profile/paths.js'
import type { ConnectorRegistry } from '../extensions/connector-registry.js'
import {
  CUSTOM_EXPERTS_SCHEMA,
  customExpertsPath,
  readExpertDirectory,
  type CustomExpertRecord,
} from '../extensions/expert-directory-store.js'
import {
  readExtensionsUserLayer,
  removeExtensionsCategoryEntry,
} from '../extensions/extensions.js'
import { uninstallSkillFiles } from '../extensions/skill-install.js'
import {
  EXPERT_KB_BINDINGS_SCHEMA,
  expertKbBindingsPath,
  readExpertKnowledgeBindings,
} from '../knowledge/expert-kb-bindings.js'
import {
  deleteKnowledgeBase,
  readKnowledgeBases,
  readKnowledgeEntries,
  removeKnowledgeEntry,
  writeKnowledgeBases,
  type KnowledgeBaseRecord,
} from '../knowledge/knowledge-store.js'
import type { PlaybookStore } from '../knowledge/playbook-store.js'

const SAFE_COMPONENT_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const SAFE_SKILL_ID_RE = /^[a-z0-9][a-z0-9-]{0,62}$/u

/** Pre-mount bytes of a file this mount overwrote, restored on rollback. */
export interface AccessPlanFileSnapshot {
  readonly path: string
  readonly base64: string
}

export interface AccessPlanSkillOwnershipReceipt {
  readonly slug: string
  /** True only when `<harnessHome>/skills/<slug>` did not exist before this mount. */
  readonly createdSkillDir: boolean
  /** Relative paths this mount created inside a pre-existing skill directory. */
  readonly createdFilePaths: readonly string[]
  readonly overwrittenFiles: readonly AccessPlanFileSnapshot[]
  readonly addedSkillsLayerEntry: boolean
}

export interface AccessPlanPlaybookOwnershipReceipt {
  readonly playbookRef: string
}

export interface AccessPlanSagepackOwnershipReceipt {
  readonly slug: string
  readonly createdArchiveFile: boolean
  readonly overwrittenArchive: AccessPlanFileSnapshot | null
  readonly createdSlugDir: boolean
  readonly createdRelativeFiles: readonly string[]
  readonly overwrittenFiles: readonly AccessPlanFileSnapshot[]
}

export interface AccessPlanKnowledgeBaseOwnershipReceipt {
  readonly baseId: string
  readonly createdBaseRecord: boolean
  readonly priorBaseRecord: KnowledgeBaseRecord | null
  /** Entry ids that existed before this mount; entries outside this set are this mount's. */
  readonly priorEntryIds: readonly string[] | null
  readonly sagepack: AccessPlanSagepackOwnershipReceipt | null
}

export interface AccessPlanExtensionOwnershipReceipt {
  readonly slug: string
  readonly createdExtensionDir: boolean
  /** Relative paths this mount created inside the extension directory. */
  readonly createdRelativePaths: readonly string[]
  readonly overwrittenRelativeFiles: readonly AccessPlanFileSnapshot[]
  readonly contributedSkills: readonly AccessPlanSkillOwnershipReceipt[]
  readonly addedAgentsLayerIds: readonly string[]
  readonly addedConnectorsLayerIds: readonly string[]
}

export interface AccessPlanPriorSeatBinding {
  readonly seatId: string
  readonly version: string
  readonly planCode: string
  readonly updatedAt: string
}

export interface AccessPlanSeatBindingOwnershipReceipt {
  readonly slug: string
  readonly boundSeatId: string
  readonly profileMutated: boolean
  readonly priorActiveSeatId: string | null
  readonly priorSeatBinding: AccessPlanPriorSeatBinding | null
  readonly addedAgentsLayerId: string | null
}

export interface AccessPlanCustomExpertOwnershipReceipt {
  readonly expertId: string
  readonly createdNewExpert: boolean
  readonly priorExpertRecord: CustomExpertRecord | null
}

export interface AccessPlanExpertKbBindingOwnershipReceipt {
  readonly expertId: string
  readonly baseId: string
  readonly priorBinding: ExpertKnowledgeBindingRecord | null
}

export interface AccessPlanConnectorOwnershipReceipt {
  readonly connectorSlug: string
  readonly createdRegistryRecord: boolean
  readonly addedConnectorsLayerEntry: boolean
}

export interface AccessPlanItemOwnershipReceipt {
  readonly slug: string
  readonly assetKind: AccessPlanItemWire['asset_kind']
  readonly disposition: 'reused' | 'added'
  readonly skills: readonly AccessPlanSkillOwnershipReceipt[]
  readonly playbooks: readonly AccessPlanPlaybookOwnershipReceipt[]
  readonly knowledgeBases: readonly AccessPlanKnowledgeBaseOwnershipReceipt[]
  readonly extensions: readonly AccessPlanExtensionOwnershipReceipt[]
  readonly seatBindings: readonly AccessPlanSeatBindingOwnershipReceipt[]
  readonly customExperts: readonly AccessPlanCustomExpertOwnershipReceipt[]
  readonly expertKbBindings: readonly AccessPlanExpertKbBindingOwnershipReceipt[]
  readonly connectors: readonly AccessPlanConnectorOwnershipReceipt[]
}

export interface AccessPlanOwnershipRollbackContext {
  readonly paths: SagePaths
  readonly playbookStore: PlaybookStore
  readonly connectorRegistry?: { readonly removeConnector?: ConnectorRegistry['removeConnector'] }
}

export interface AccessPlanOwnershipRollbackResult {
  readonly removedSkills: string[]
  readonly removedPlaybooks: string[]
  readonly removedKnowledgeBases: string[]
  readonly removedSagepacks: string[]
  readonly removedExtensions: string[]
  readonly restoredSeatBindings: string[]
  readonly restoredCustomExperts: string[]
  readonly restoredKbBindings: string[]
  readonly removedConnectors: string[]
  readonly errors: string[]
}

export function createItemOwnershipReceipt(input: {
  readonly slug: string
  readonly assetKind: AccessPlanItemWire['asset_kind']
  readonly disposition: 'reused' | 'added'
  readonly skills?: readonly AccessPlanSkillOwnershipReceipt[]
  readonly playbooks?: readonly AccessPlanPlaybookOwnershipReceipt[]
  readonly knowledgeBases?: readonly AccessPlanKnowledgeBaseOwnershipReceipt[]
  readonly extensions?: readonly AccessPlanExtensionOwnershipReceipt[]
  readonly seatBindings?: readonly AccessPlanSeatBindingOwnershipReceipt[]
  readonly customExperts?: readonly AccessPlanCustomExpertOwnershipReceipt[]
  readonly expertKbBindings?: readonly AccessPlanExpertKbBindingOwnershipReceipt[]
  readonly connectors?: readonly AccessPlanConnectorOwnershipReceipt[]
}): AccessPlanItemOwnershipReceipt {
  return {
    slug: input.slug,
    assetKind: input.assetKind,
    disposition: input.disposition,
    skills: input.skills ?? [],
    playbooks: input.playbooks ?? [],
    knowledgeBases: input.knowledgeBases ?? [],
    extensions: input.extensions ?? [],
    seatBindings: input.seatBindings ?? [],
    customExperts: input.customExperts ?? [],
    expertKbBindings: input.expertKbBindings ?? [],
    connectors: input.connectors ?? [],
  }
}

export function hasExtensionsLayerEntry(
  paths: SagePaths,
  category: 'skills' | 'connectors' | 'agents',
  id: string,
): boolean {
  const layer = readExtensionsUserLayer(paths).entries[category]
  return layer.state === 'read' && layer.items.some((item) => item.id === id)
}

export function skillDirectoryExists(harnessHome: string, slug: string): boolean {
  if (!SAFE_SKILL_ID_RE.test(slug)) return false
  return existsSync(join(harnessHome, 'skills', slug))
}

export function skillFileExists(harnessHome: string, slug: string, relPath: string): boolean {
  if (!SAFE_SKILL_ID_RE.test(slug)) return false
  const segments = relPath.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return false
  return existsSync(join(harnessHome, 'skills', slug, ...segments))
}

function safeRelativeSegments(relPath: string): readonly string[] | null {
  if (relPath === '' || relPath.includes('\\') || relPath.includes('\u0000')) return null
  const segments = relPath.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return null
  return segments
}

export function snapshotExistingFile(absPath: string, relPath: string): AccessPlanFileSnapshot | null {
  try {
    if (!existsSync(absPath)) return null
    const stat = lstatSync(absPath)
    if (stat.isSymbolicLink() || !stat.isFile()) return null
    return { path: relPath, base64: readFileSync(absPath).toString('base64') }
  } catch {
    return null
  }
}

function restoreRelativeFiles(baseDir: string, snapshots: readonly AccessPlanFileSnapshot[]): boolean {
  let restored = false
  for (const snapshot of snapshots) {
    const segments = safeRelativeSegments(snapshot.path)
    if (segments === null) continue
    const target = join(baseDir, ...segments)
    try {
      if (existsSync(target) && lstatSync(target).isSymbolicLink()) continue
      mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
      if (writeAtomicBytes0600(target, Buffer.from(snapshot.base64, 'base64')).ok) restored = true
    } catch {
      // Best-effort restore: keep rolling back remaining resources.
    }
  }
  return restored
}

export function inspectSkillOwnership(
  harnessHome: string,
  slug: string,
  files: readonly { readonly path: string }[],
): { readonly createdSkillDir: boolean; readonly createdFilePaths: readonly string[]; readonly overwrittenFiles: readonly AccessPlanFileSnapshot[] } {
  const createdSkillDir = !skillDirectoryExists(harnessHome, slug)
  const createdFilePaths: string[] = []
  const overwrittenFiles: AccessPlanFileSnapshot[] = []
  if (!createdSkillDir && SAFE_SKILL_ID_RE.test(slug)) {
    const base = join(harnessHome, 'skills', slug)
    for (const file of files) {
      const segments = safeRelativeSegments(file.path)
      if (segments === null) continue
      const abs = join(base, ...segments)
      if (!existsSync(abs)) {
        if (!createdFilePaths.includes(file.path)) createdFilePaths.push(file.path)
        continue
      }
      const snapshot = snapshotExistingFile(abs, file.path)
      if (snapshot !== null && !overwrittenFiles.some((entry) => entry.path === snapshot.path)) {
        overwrittenFiles.push(snapshot)
      }
    }
  }
  return { createdSkillDir, createdFilePaths, overwrittenFiles }
}

export function inspectSagepackOwnership(
  root: string,
  slug: string,
  relativeFilePaths: readonly string[] = [],
): AccessPlanSagepackOwnershipReceipt {
  const empty: AccessPlanSagepackOwnershipReceipt = {
    slug,
    createdArchiveFile: false,
    overwrittenArchive: null,
    createdSlugDir: false,
    createdRelativeFiles: [],
    overwrittenFiles: [],
  }
  if (!SAFE_COMPONENT_SLUG_RE.test(slug)) return empty
  const packRoot = join(root, 'knowledge', 'sage_pack')
  const archiveRel = `${slug}.sagepack`
  const archiveAbs = join(packRoot, archiveRel)
  const createdArchiveFile = !existsSync(archiveAbs)
  const overwrittenArchive = createdArchiveFile ? null : snapshotExistingFile(archiveAbs, archiveRel)
  const slugDirAbs = join(packRoot, slug)
  const createdSlugDir = !existsSync(slugDirAbs)
  const createdRelativeFiles: string[] = []
  const overwrittenFiles: AccessPlanFileSnapshot[] = []
  if (!createdSlugDir) {
    for (const relPath of relativeFilePaths) {
      const segments = safeRelativeSegments(relPath)
      if (segments === null) continue
      const abs = join(slugDirAbs, ...segments)
      if (!existsSync(abs)) {
        if (!createdRelativeFiles.includes(relPath)) createdRelativeFiles.push(relPath)
        continue
      }
      const snapshot = snapshotExistingFile(abs, `${slug}/${relPath}`)
      if (snapshot !== null && !overwrittenFiles.some((entry) => entry.path === snapshot.path)) {
        overwrittenFiles.push(snapshot)
      }
    }
  }
  return {
    slug,
    createdArchiveFile,
    overwrittenArchive,
    createdSlugDir,
    createdRelativeFiles,
    overwrittenFiles,
  }
}

export function cleanupSagepackOwnership(
  root: string,
  receipt: AccessPlanSagepackOwnershipReceipt,
): boolean {
  if (!SAFE_COMPONENT_SLUG_RE.test(receipt.slug)) return false
  const packRoot = join(root, 'knowledge', 'sage_pack')
  if (!existsSync(packRoot) || lstatSync(packRoot).isSymbolicLink()) return false
  let removed = false
  try {
    const archivePath = join(packRoot, `${receipt.slug}.sagepack`)
    if (receipt.createdArchiveFile && existsSync(archivePath) && !lstatSync(archivePath).isSymbolicLink()) {
      rmSync(archivePath, { force: true })
      removed = true
    } else if (receipt.overwrittenArchive !== null) {
      if (restoreRelativeFiles(packRoot, [receipt.overwrittenArchive])) removed = true
    }
    const slugDir = join(packRoot, receipt.slug)
    if (receipt.createdSlugDir && existsSync(slugDir) && !lstatSync(slugDir).isSymbolicLink()) {
      rmSync(slugDir, { recursive: true, force: true })
      removed = true
    } else if (!receipt.createdSlugDir && existsSync(slugDir) && !lstatSync(slugDir).isSymbolicLink()) {
      if (removeCreatedFiles(slugDir, receipt.createdRelativeFiles)) removed = true
      if (restoreRelativeFiles(packRoot, receipt.overwrittenFiles)) removed = true
    }
    try {
      if (readdirSync(packRoot).length === 0) rmdirSync(packRoot)
    } catch {
      // Parent directory cleanup is best-effort only.
    }
  } catch {
    return removed
  }
  return removed
}

/** Strips the read-time derived `path` field so a restored record never persists it. */
export function toPersistableKnowledgeRecord(record: KnowledgeBaseRecord): KnowledgeBaseRecord {
  const out: Record<string, unknown> = { ...(record as unknown as Record<string, unknown>) }
  delete out.path
  return out as unknown as KnowledgeBaseRecord
}

function pruneEmptyDirectories(rootDir: string, fromDir: string): void {
  let cursor = fromDir
  while (cursor.startsWith(rootDir) && cursor !== rootDir) {
    try {
      if (readdirSync(cursor).length > 0) return
      rmdirSync(cursor)
    } catch {
      return
    }
    cursor = dirname(cursor)
  }
}

function removeCreatedFiles(baseDir: string, relativePaths: readonly string[]): boolean {
  let removed = false
  for (const relPath of relativePaths) {
    const segments = relPath.split('/')
    if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) continue
    const target = join(baseDir, ...segments)
    try {
      if (!existsSync(target) || lstatSync(target).isSymbolicLink() || !lstatSync(target).isFile()) continue
      rmSync(target, { force: true })
      removed = true
      pruneEmptyDirectories(baseDir, dirname(target))
    } catch {
      // Best-effort cleanup: continue with remaining paths.
    }
  }
  return removed
}

function removeExtensionDir(paths: SagePaths, slug: string): boolean {
  if (!SAFE_COMPONENT_SLUG_RE.test(slug)) return false
  const extRoot = join(paths.root, 'extensions')
  const pkgDir = join(extRoot, slug)
  if (!existsSync(extRoot) || lstatSync(extRoot).isSymbolicLink()) return false
  if (!existsSync(pkgDir) || lstatSync(pkgDir).isSymbolicLink() || !lstatSync(pkgDir).isDirectory()) return false
  rmSync(pkgDir, { recursive: true, force: true })
  try {
    if (readdirSync(extRoot).length === 0) rmdirSync(extRoot)
  } catch {
    // Parent directory cleanup is best-effort only.
  }
  return true
}

function removeSkillReceipt(paths: SagePaths, receipt: AccessPlanSkillOwnershipReceipt): boolean {
  let changed = false
  if (receipt.createdSkillDir) {
    const outcome = uninstallSkillFiles(paths.harnessHome, receipt.slug)
    if (outcome.state === 'removed') changed = true
  } else if (SAFE_SKILL_ID_RE.test(receipt.slug)) {
    const skillDir = join(paths.harnessHome, 'skills', receipt.slug)
    if (existsSync(skillDir) && !lstatSync(skillDir).isSymbolicLink()) {
      if (receipt.createdFilePaths.length > 0 && removeCreatedFiles(skillDir, receipt.createdFilePaths)) changed = true
      if (receipt.overwrittenFiles.length > 0 && restoreRelativeFiles(skillDir, receipt.overwrittenFiles)) changed = true
    }
  }
  if (receipt.addedSkillsLayerEntry) {
    if (removeExtensionsCategoryEntry(paths, 'skills', receipt.slug)) changed = true
  }
  return changed
}

export function cleanupExtensionOwnership(
  paths: SagePaths,
  receipt: AccessPlanExtensionOwnershipReceipt,
): void {
  for (const skill of [...receipt.contributedSkills].reverse()) {
    try { removeSkillReceipt(paths, skill) } catch { /* best-effort cleanup */ }
  }
  for (const id of receipt.addedAgentsLayerIds) {
    try { removeExtensionsCategoryEntry(paths, 'agents', id) } catch { /* best-effort cleanup */ }
  }
  for (const id of receipt.addedConnectorsLayerIds) {
    try { removeExtensionsCategoryEntry(paths, 'connectors', id) } catch { /* best-effort cleanup */ }
  }
  if (receipt.createdExtensionDir) {
    try { removeExtensionDir(paths, receipt.slug) } catch { /* best-effort cleanup */ }
    return
  }
  const pkgDir = join(paths.root, 'extensions', receipt.slug)
  try {
    if (existsSync(pkgDir) && !lstatSync(pkgDir).isSymbolicLink()) {
      if (receipt.createdRelativePaths.length > 0) removeCreatedFiles(pkgDir, receipt.createdRelativePaths)
      if (receipt.overwrittenRelativeFiles.length > 0) restoreRelativeFiles(pkgDir, receipt.overwrittenRelativeFiles)
    }
  } catch { /* best-effort cleanup */ }
}

function restoreKbBindings(
  root: string,
  bindings: readonly AccessPlanExpertKbBindingOwnershipReceipt[],
): boolean {
  if (bindings.length === 0) return false
  const current = readExpertKnowledgeBindings(root)
  if (current.state !== 'read') return false
  const next = [...current.entries]
  let changed = false
  for (const binding of [...bindings].reverse()) {
    const idx = next.findIndex((entry) => entry.expertId === binding.expertId && entry.baseId === binding.baseId)
    if (binding.priorBinding === null) {
      if (idx !== -1) {
        next.splice(idx, 1)
        changed = true
      }
      continue
    }
    const restored: ExpertKnowledgeBindingRecord = { ...binding.priorBinding }
    if (idx === -1) next.push(restored)
    else next[idx] = restored
    changed = true
  }
  if (!changed) return false
  return writeEnvelope(expertKbBindingsPath(root), EXPERT_KB_BINDINGS_SCHEMA, next)
}

function restoreCustomExpert(root: string, receipt: AccessPlanCustomExpertOwnershipReceipt): boolean {
  const current = readExpertDirectory(root)
  if (current.state !== 'read') return false
  if (receipt.createdNewExpert) {
    if (!current.experts.some((expert) => expert.expertId === receipt.expertId)) return false
    const next = current.experts.filter((expert) => expert.expertId !== receipt.expertId)
    return writeEnvelope(customExpertsPath(root), CUSTOM_EXPERTS_SCHEMA, next)
  }
  if (receipt.priorExpertRecord === null) return false
  const idx = current.experts.findIndex((expert) => expert.expertId === receipt.expertId)
  const next = idx === -1
    ? [...current.experts, receipt.priorExpertRecord]
    : current.experts.map((expert, index) => (index === idx ? receipt.priorExpertRecord! : expert))
  return writeEnvelope(customExpertsPath(root), CUSTOM_EXPERTS_SCHEMA, next)
}

function restoreSeatBinding(paths: SagePaths, receipt: AccessPlanSeatBindingOwnershipReceipt): boolean {
  let changed = false
  if (receipt.addedAgentsLayerId !== null) {
    if (removeExtensionsCategoryEntry(paths, 'agents', receipt.addedAgentsLayerId)) changed = true
  }
  if (!receipt.profileMutated) return changed
  const file = paths.activeProfileFile
  if (!existsSync(file) || lstatSync(file).isSymbolicLink()) return changed
  const raw = readFileSync(file, 'utf8').trim()
  if (!raw.startsWith('{')) return changed
  const parsed: unknown = JSON.parse(raw)
  if (!isRecord(parsed)) return changed
  const currentBindings = isRecord(parsed.seatBindings) ? { ...parsed.seatBindings } : {}
  if (receipt.priorSeatBinding !== null) {
    currentBindings[receipt.slug] = { ...receipt.priorSeatBinding }
  } else {
    delete currentBindings[receipt.slug]
  }
  const next: Record<string, unknown> = { ...parsed }
  if (receipt.priorActiveSeatId !== null) next.activeSeatId = receipt.priorActiveSeatId
  else delete next.activeSeatId
  if (Object.keys(currentBindings).length > 0) next.seatBindings = currentBindings
  else delete next.seatBindings
  return writeAtomicJson0600(file, next).ok || changed
}

function restoreKnowledgeBase(
  root: string,
  receipt: AccessPlanKnowledgeBaseOwnershipReceipt,
): { readonly removedBase: boolean; readonly removedSagepack: boolean } {
  let removedSagepack = false
  if (receipt.sagepack !== null) {
    removedSagepack = cleanupSagepackOwnership(root, receipt.sagepack)
  }
  if (receipt.createdBaseRecord) {
    const outcome = deleteKnowledgeBase(root, { baseId: receipt.baseId })
    return { removedBase: outcome.state === 'saved', removedSagepack }
  }
  if (receipt.priorBaseRecord === null) return { removedBase: false, removedSagepack }

  if (receipt.priorEntryIds !== null) {
    const currentEntries = readKnowledgeEntries(root, receipt.baseId)
    if (currentEntries !== null) {
      const priorIds = new Set(receipt.priorEntryIds)
      for (const entry of currentEntries) {
        if (priorIds.has(entry.entryId)) continue
        removeKnowledgeEntry(root, { baseId: receipt.baseId, entryId: entry.entryId })
      }
    }
  }
  try {
    const current = readKnowledgeBases(root)
    if (current.state === 'read') {
      const others = current.bases
        .filter((base) => base.baseId !== receipt.baseId)
        .map((base) => toPersistableKnowledgeRecord(base))
      writeKnowledgeBases(root, [...others, toPersistableKnowledgeRecord(receipt.priorBaseRecord)])
    }
  } catch {
    // Best-effort restore of the pre-existing record.
  }
  return { removedBase: false, removedSagepack }
}

function restorePlaybook(ctx: AccessPlanOwnershipRollbackContext, playbookRef: string): boolean {
  const outcome = ctx.playbookStore.delete({ playbookRef })
  return outcome.state === 'deleted'
}

function restoreConnector(
  ctx: AccessPlanOwnershipRollbackContext,
  receipt: AccessPlanConnectorOwnershipReceipt,
): boolean {
  let changed = false
  if (receipt.createdRegistryRecord && ctx.connectorRegistry?.removeConnector !== undefined) {
    try {
      if (ctx.connectorRegistry.removeConnector(receipt.connectorSlug, { clearSecrets: true })) {
        changed = true
      }
    } catch {
      // Best-effort rollback: continue removing remaining resources.
    }
  }
  if (receipt.addedConnectorsLayerEntry) {
    if (removeExtensionsCategoryEntry(ctx.paths, 'connectors', receipt.connectorSlug)) changed = true
  }
  return changed
}

export function rollbackAccessPlanOwnership(
  ctx: AccessPlanOwnershipRollbackContext,
  itemReceipts: readonly AccessPlanItemOwnershipReceipt[],
  preRegisteredConnectors: readonly AccessPlanConnectorOwnershipReceipt[] = [],
): AccessPlanOwnershipRollbackResult {
  const result = {
    removedSkills: [] as string[],
    removedPlaybooks: [] as string[],
    removedKnowledgeBases: [] as string[],
    removedSagepacks: [] as string[],
    removedExtensions: [] as string[],
    restoredSeatBindings: [] as string[],
    restoredCustomExperts: [] as string[],
    restoredKbBindings: [] as string[],
    removedConnectors: [] as string[],
    errors: [] as string[],
  }

  for (const item of [...itemReceipts].reverse()) {
    if (item.expertKbBindings.length > 0) {
      try {
        if (restoreKbBindings(ctx.paths.root, item.expertKbBindings)) {
          result.restoredKbBindings.push(item.slug)
        }
      } catch {
        result.errors.push(`expert-kb-binding:${item.slug}`)
      }
    }
    for (const expert of [...item.customExperts].reverse()) {
      try {
        if (restoreCustomExpert(ctx.paths.root, expert)) {
          result.restoredCustomExperts.push(expert.expertId)
        }
      } catch {
        result.errors.push(`custom-expert:${expert.expertId}`)
      }
    }
    for (const seat of [...item.seatBindings].reverse()) {
      try {
        if (restoreSeatBinding(ctx.paths, seat)) {
          result.restoredSeatBindings.push(seat.slug)
        }
      } catch {
        result.errors.push(`seat-binding:${seat.slug}`)
      }
    }
    for (const playbook of [...item.playbooks].reverse()) {
      try {
        if (restorePlaybook(ctx, playbook.playbookRef)) {
          result.removedPlaybooks.push(playbook.playbookRef)
        }
      } catch {
        result.errors.push(`playbook:${playbook.playbookRef}`)
      }
    }
    for (const extension of [...item.extensions].reverse()) {
      try {
        cleanupExtensionOwnership(ctx.paths, extension)
        result.removedExtensions.push(extension.slug)
      } catch {
        result.errors.push(`extension:${extension.slug}`)
      }
    }
    for (const skill of [...item.skills].reverse()) {
      try {
        if (removeSkillReceipt(ctx.paths, skill)) {
          result.removedSkills.push(skill.slug)
        }
      } catch {
        result.errors.push(`skill:${skill.slug}`)
      }
    }
    for (const kb of [...item.knowledgeBases].reverse()) {
      try {
        const cleaned = restoreKnowledgeBase(ctx.paths.root, kb)
        if (cleaned.removedBase) result.removedKnowledgeBases.push(kb.baseId)
        if (cleaned.removedSagepack) result.removedSagepacks.push(kb.baseId)
      } catch {
        result.errors.push(`knowledge-base:${kb.baseId}`)
      }
    }
    for (const connector of [...item.connectors].reverse()) {
      try {
        if (restoreConnector(ctx, connector)) {
          result.removedConnectors.push(connector.connectorSlug)
        }
      } catch {
        result.errors.push(`connector:${connector.connectorSlug}`)
      }
    }
  }

  for (const connector of [...preRegisteredConnectors].reverse()) {
    try {
      if (restoreConnector(ctx, connector)) {
        result.removedConnectors.push(connector.connectorSlug)
      }
    } catch {
      result.errors.push(`connector:${connector.connectorSlug}`)
    }
  }

  return result
}
