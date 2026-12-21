/**
 * Local memory store (Figma S070 domain — settings › 记忆).
 *
 * Two Sage-owned JSON files under the data root:
 *
 *   $SAGE_ROOT/memory/items.json      (0600, entries envelope)
 *   $SAGE_ROOT/memory/settings.json   (0600, single settings object)
 *
 * Items are distilled personal memory the user can read, edit and forget from the
 * settings pane. `category` is the three-group taxonomy the frame shows
 * (关于我 / 近期项目 / 经验教训); `source` records where the item came from
 * (首次引导 / 任务:<ref>) so the pane can print the same provenance line Figma does.
 * `status` exists for lifecycle honesty but today only 'active' is written — 忘掉
 * removes the record, it does not tombstone it.
 *
 * Settings hold the two knobs the frame exposes: 自动记忆 and 记忆提炼模型.
 * An absent file is an honest empty read with product defaults; a malformed file
 * is `unavailable`, never an empty list — same contract as the expert directory.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { REGRESSION_EVIDENCE_REF, type MemoryCategory, type MemorySource, type MemoryWriteRequest } from '../../appservice/contracts.js'
import {
  readMemoryCandidates,
  SAFE_CANDIDATE_ID,
  writeMemoryCandidates,
} from './memory-candidate-store.js'
import { verifyImmutableEvolutionTarget } from '../knowledge/evolution-verifier.js'
import { createProposal, discardProposal, markProposalPromoted, readProposals } from '../knowledge/proposal-store.js'
import { isRecord } from '../../base/record.js'
import { mintId, writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export type { MemoryCategory, MemorySource } from '../../appservice/contracts.js'

export const MEMORY_ITEMS_SCHEMA = 'sage.memory.items.v1'
export const MEMORY_SETTINGS_SCHEMA = 'sage.memory.settings.v1'

export const MEMORY_CATEGORIES = ['about-me', 'recent-projects', 'lessons'] as const satisfies readonly MemoryCategory[]

export interface MemoryItemRecord {
  readonly memoryId: string
  readonly category: MemoryCategory
  readonly content: string
  readonly source: MemorySource
  readonly status: 'active'
  readonly createdAt: string
  readonly updatedAt: string
}

export interface MemorySettingsRecord {
  readonly autoMemory: boolean
  readonly distillModel: string
  readonly recallEnabled: boolean
  readonly promptOnNewMemory?: boolean
}

export const MEMORY_DEFAULT_SETTINGS: MemorySettingsRecord = { autoMemory: true, distillModel: 'sage-standard', recallEnabled: true }

export const MAX_MEMORY_ITEMS = 500

export type MemoryStoreRead =
  | { readonly state: 'read'; readonly items: readonly MemoryItemRecord[]; readonly settings: MemorySettingsRecord }
  | { readonly state: 'unavailable' }

export type MemoryWriteOutcome =
  | { readonly state: 'saved'; readonly entity: 'item' | 'settings' | 'proposal' | 'candidate'; readonly id: string; readonly savedAt: string }
  | { readonly state: 'rejected'; readonly code: string; readonly message: string }
  | { readonly state: 'unavailable' }

export function memoryItemsPath(root: string): string {
  return join(root, DATA_FILES.memoryItems)
}

export function memorySettingsPath(root: string): string {
  return join(root, DATA_FILES.memorySettings)
}

const SAFE_MEMORY_ID = /^MEM-[A-Za-z0-9]{8}$/u

function parseSource(value: unknown): MemorySource | null {
  if (!isRecord(value)) return null
  const { kind, refId, label } = value
  if (typeof kind !== 'string' || kind.length > 40) return null
  if (typeof refId !== 'string' || refId.length > 120) return null
  if (typeof label !== 'string' || label.length > 120) return null
  return { kind, refId, label }
}

function parseItem(value: unknown): MemoryItemRecord | null {
  if (!isRecord(value)) return null
  const { memoryId, category, content, source, status, createdAt, updatedAt } = value
  if (typeof memoryId !== 'string' || !SAFE_MEMORY_ID.test(memoryId)) return null
  if (typeof category !== 'string' || !(MEMORY_CATEGORIES as readonly string[]).includes(category)) return null
  if (typeof content !== 'string' || content.trim() === '' || content.length > 500) return null
  const parsedSource = parseSource(source)
  if (parsedSource === null) return null
  if (status !== 'active') return null
  if (typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt))) return null
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) return null
  return {
    memoryId,
    category: category as MemoryCategory,
    content,
    source: parsedSource,
    status: 'active',
    createdAt,
    updatedAt,
  }
}

function parseSettings(value: unknown): MemorySettingsRecord | null {
  if (!isRecord(value)) return null
  const { autoMemory, distillModel } = value
  if (typeof autoMemory !== 'boolean') return null
  if (typeof distillModel !== 'string' || distillModel.trim() === '' || distillModel.length > 60) return null
  // Files written before A05 have no `recallEnabled`; absent means the product default (on).
  const recallEnabled = value.recallEnabled ?? true
  if (typeof recallEnabled !== 'boolean') return null
  if (value.promptOnNewMemory !== undefined && typeof value.promptOnNewMemory !== 'boolean') return null
  return {
    autoMemory,
    distillModel,
    recallEnabled,
    ...(typeof value.promptOnNewMemory === 'boolean' ? { promptOnNewMemory: value.promptOnNewMemory } : {}),
  }
}

function readItems(filePath: string): readonly MemoryItemRecord[] | 'absent' | 'invalid' {
  if (!existsSync(filePath)) return 'absent'
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (!isRecord(parsed) || parsed.schemaVersion !== MEMORY_ITEMS_SCHEMA || !Array.isArray(parsed.entries)) return 'invalid'
    const entries: MemoryItemRecord[] = []
    for (const item of parsed.entries) {
      const record = parseItem(item)
      if (record === null) return 'invalid'
      entries.push(record)
    }
    return entries
  } catch {
    return 'invalid'
  }
}

function readSettings(filePath: string): MemorySettingsRecord | 'absent' | 'invalid' {
  if (!existsSync(filePath)) return 'absent'
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (!isRecord(parsed) || parsed.schemaVersion !== MEMORY_SETTINGS_SCHEMA) return 'invalid'
    const settings = parseSettings(parsed.settings)
    return settings === null ? 'invalid' : settings
  } catch {
    return 'invalid'
  }
}

function writeJson(filePath: string, payload: unknown): boolean {
  return writeAtomicJson0600(filePath, payload).ok
}

const writeItems = (filePath: string, entries: readonly MemoryItemRecord[]): boolean =>
  writeJson(filePath, { schemaVersion: MEMORY_ITEMS_SCHEMA, entries })

const writeSettings = (filePath: string, settings: MemorySettingsRecord): boolean =>
  writeJson(filePath, { schemaVersion: MEMORY_SETTINGS_SCHEMA, settings })

export function readMemoryStore(root: string): MemoryStoreRead {
  const items = readItems(memoryItemsPath(root))
  const settings = readSettings(memorySettingsPath(root))
  if (items === 'invalid' || settings === 'invalid') return { state: 'unavailable' }
  return {
    state: 'read',
    items: items === 'absent' ? [] : items,
    settings: settings === 'absent' ? MEMORY_DEFAULT_SETTINGS : settings,
  }
}

const isCategory = (value: unknown): value is MemoryCategory =>
  typeof value === 'string' && (MEMORY_CATEGORIES as readonly string[]).includes(value)

export function mutateMemoryStore(root: string, request: MemoryWriteRequest): MemoryWriteOutcome {
  const current = readMemoryStore(root)
  if (current.state !== 'read') return { state: 'unavailable' }
  const now = new Date().toISOString()
  const itemsPath = memoryItemsPath(root)
  const settingsPath = memorySettingsPath(root)

  if (request.kind === 'settings-update') {
    const promptOnNewMemory = request.promptOnNewMemory ?? current.settings.promptOnNewMemory
    const next: MemorySettingsRecord = {
      autoMemory: request.autoMemory ?? current.settings.autoMemory,
      distillModel: request.distillModel ?? current.settings.distillModel,
      recallEnabled: request.recallEnabled ?? current.settings.recallEnabled,
      ...(promptOnNewMemory === undefined ? {} : { promptOnNewMemory }),
    }
    if (!writeSettings(settingsPath, next)) return { state: 'unavailable' }
    return { state: 'saved', entity: 'settings', id: 'settings', savedAt: now }
  }

  if (request.kind === 'items-clear-all') {
    if (!writeItems(itemsPath, [])) return { state: 'unavailable' }
    return { state: 'saved', entity: 'item', id: 'all', savedAt: now }
  }

  if (request.kind === 'item-remove') {
    const next = current.items.filter((item) => item.memoryId !== request.memoryId)
    if (next.length === current.items.length) {
      if (SAFE_CANDIDATE_ID.test(request.memoryId)) {
        const cands = readMemoryCandidates(root)
        if (cands.state !== 'read') return { state: 'unavailable' }
        const nextCands = cands.candidates.filter((c) => c.candidateId !== request.memoryId)
        if (nextCands.length !== cands.candidates.length) {
          if (!writeMemoryCandidates(root, nextCands)) return { state: 'unavailable' }
          return { state: 'saved', entity: 'candidate', id: request.memoryId, savedAt: now }
        }
      }
      return { state: 'rejected', code: 'memory-not-found', message: '记忆不存在' }
    }
    if (!writeItems(itemsPath, next)) return { state: 'unavailable' }
    const cands = readMemoryCandidates(root)
    if (cands.state === 'read' && cands.candidates.some((c) => c.conflictMemoryId === request.memoryId)) {
      writeMemoryCandidates(
        root,
        cands.candidates.map((c) => (c.conflictMemoryId === request.memoryId ? { ...c, conflictMemoryId: null } : c)),
      )
    }
    return { state: 'saved', entity: 'item', id: request.memoryId, savedAt: now }
  }

  // A16 (ADR-0501): the proposal acts. Drafts stay in proposals.json — a file the recall chain
  // never reads — so nothing is injected into a prompt before a human promotes it.
  if (request.kind === 'proposal-create') {
    const outcome = createProposal(root, {
      clusterKey: request.clusterKey,
      content: request.content,
      sampleRefs: request.sampleRefs,
    })
    if (outcome.state !== 'saved') return outcome.state === 'unavailable' ? outcome : { state: 'rejected', code: outcome.code, message: '提案未保存' }
    return { state: 'saved', entity: 'proposal', id: outcome.proposal.proposalId, savedAt: now }
  }
  if (request.kind === 'proposal-discard') {
    const outcome = discardProposal(root, request.proposalId)
    if (outcome.state !== 'saved') return outcome.state === 'unavailable' ? outcome : { state: 'rejected', code: outcome.code, message: '提案未丢弃' }
    return { state: 'saved', entity: 'proposal', id: outcome.proposal.proposalId, savedAt: now }
  }
  if (request.kind === 'proposal-promote') {
    // The regression gate: no A03 evidence reference, no promotion. The ref is an attestation
    // bound to the runner's output convention (the app cannot read the repo in a packaged build).
    if (!REGRESSION_EVIDENCE_REF.test(request.regressionEvidenceRef)) {
      return { state: 'rejected', code: 'regression-evidence-required', message: '晋级需要 A03 回归证据引用' }
    }
    const proposals = readProposals(root)
    if (proposals.state !== 'read') return { state: 'unavailable' }
    const target = proposals.proposals.find((entry) => entry.proposalId === request.proposalId)
    if (target === undefined) return { state: 'rejected', code: 'proposal-not-found', message: '提案不存在' }
    if (target.status !== 'draft') return { state: 'rejected', code: 'proposal-not-draft', message: '只有草案可以晋级' }
    const rulerCheck = verifyImmutableEvolutionTarget(target.targetRef, target.minimalDiff)
    if (!rulerCheck.ok) return { state: 'rejected', code: rulerCheck.code, message: rulerCheck.message }
    if (current.items.length >= MAX_MEMORY_ITEMS) {
      return { state: 'rejected', code: 'memory-capacity-exceeded', message: '记忆条目数量超出上限。' }
    }
    const memoryId = mintId('MEM', new Set(current.items.map((item) => item.memoryId)))
    const record: MemoryItemRecord = {
      memoryId,
      category: 'lessons',
      content: target.content,
      source: { kind: 'proposal', refId: target.proposalId, label: target.clusterKey.slice(0, 120) },
      status: 'active',
      createdAt: now,
      updatedAt: now,
    }
    if (!writeItems(itemsPath, [...current.items, record])) return { state: 'unavailable' }
    // The lesson lands first and the proposal second: a crash between the two leaves the draft
    // promotable again (a retry appends one more lesson) rather than a promoted proposal whose
    // lesson never exists. The window is one local rename.
    const marked = markProposalPromoted(root, {
      proposalId: target.proposalId,
      regressionEvidenceRef: request.regressionEvidenceRef,
      memoryId,
    })
    if (marked.state !== 'saved') {
      return marked.state === 'unavailable'
        ? marked
        : { state: 'rejected', code: marked.code, message: '提案状态未更新' }
    }
    return { state: 'saved', entity: 'proposal', id: target.proposalId, savedAt: now }
  }

  // A19: candidate confirmation / dismissal. Candidates live in memory/candidates.json until accepted.
  if (request.kind === 'candidate-discard') {
    const cands = readMemoryCandidates(root)
    if (cands.state !== 'read') return { state: 'unavailable' }
    const nextCands = cands.candidates.filter((c) => c.candidateId !== request.candidateId)
    if (nextCands.length === cands.candidates.length) {
      return { state: 'rejected', code: 'candidate-not-found', message: '待确认记忆不存在' }
    }
    if (!writeMemoryCandidates(root, nextCands)) return { state: 'unavailable' }
    return { state: 'saved', entity: 'candidate', id: request.candidateId, savedAt: now }
  }
  if (request.kind === 'candidate-accept') {
    const cands = readMemoryCandidates(root)
    if (cands.state !== 'read') return { state: 'unavailable' }
    const target = cands.candidates.find((c) => c.candidateId === request.candidateId)
    if (target === undefined) return { state: 'rejected', code: 'candidate-not-found', message: '待确认记忆不存在' }
    let targetMemoryId: string
    let nextItems: readonly MemoryItemRecord[]
    const conflictIdx = target.conflictMemoryId === null
      ? -1
      : current.items.findIndex((i) => i.memoryId === target.conflictMemoryId)
    if (conflictIdx !== -1) {
      const prev = current.items[conflictIdx]!
      targetMemoryId = prev.memoryId
      const merged: MemoryItemRecord = {
        ...prev,
        content: target.content,
        source: target.source,
        updatedAt: now,
      }
      const copy = [...current.items]
      copy[conflictIdx] = merged
      nextItems = copy
    } else {
      if (current.items.length >= MAX_MEMORY_ITEMS) {
        return { state: 'rejected', code: 'memory-capacity-exceeded', message: '记忆条目数量超出上限。' }
      }
      targetMemoryId = mintId('MEM', new Set(current.items.map((i) => i.memoryId)))
      nextItems = [...current.items, {
        memoryId: targetMemoryId,
        category: target.category,
        content: target.content,
        source: target.source,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      }]
    }
    if (!writeItems(itemsPath, nextItems)) return { state: 'unavailable' }
    if (!writeMemoryCandidates(root, cands.candidates.filter((c) => c.candidateId !== request.candidateId))) {
      return { state: 'unavailable' }
    }
    return { state: 'saved', entity: 'item', id: targetMemoryId, savedAt: now }
  }

  const content = typeof request.content === 'string' && request.content.trim() !== '' && request.content.length <= 500
    ? request.content : undefined
  if (request.kind === 'item-create') {
    if (!isCategory(request.category) || content === undefined) {
      return { state: 'rejected', code: 'memory-field-invalid', message: '分类必填且内容不能为空、长度有上限' }
    }
    if (current.items.length >= MAX_MEMORY_ITEMS) {
      return { state: 'rejected', code: 'memory-capacity-exceeded', message: '记忆条目数量超出上限。' }
    }
    const source = parseSource(request.source) ?? { kind: 'manual', refId: '', label: '手动' }
    const memoryId = mintId('MEM', new Set(current.items.map((item) => item.memoryId)))
    const record: MemoryItemRecord = {
      memoryId, category: request.category, content, source, status: 'active', createdAt: now, updatedAt: now,
    }
    if (!writeItems(itemsPath, [...current.items, record])) return { state: 'unavailable' }
    return { state: 'saved', entity: 'item', id: memoryId, savedAt: now }
  }

  // item-update
  const index = current.items.findIndex((item) => item.memoryId === request.memoryId)
  if (index === -1) return { state: 'rejected', code: 'memory-not-found', message: '记忆不存在' }
  const existing = current.items[index] as MemoryItemRecord
  if (request.category !== undefined && !isCategory(request.category)) {
    return { state: 'rejected', code: 'memory-field-invalid', message: '分类无效' }
  }
  if (request.content !== undefined && content === undefined) {
    return { state: 'rejected', code: 'memory-field-invalid', message: '内容不能为空、长度有上限' }
  }
  const record: MemoryItemRecord = {
    ...existing,
    ...(request.category === undefined ? {} : { category: request.category }),
    ...(content === undefined ? {} : { content }),
    ...(request.source === undefined ? {} : { source: parseSource(request.source) ?? existing.source }),
    updatedAt: now,
  }
  const next = [...current.items]
  next[index] = record
  if (!writeItems(itemsPath, next)) return { state: 'unavailable' }
  return { state: 'saved', entity: 'item', id: record.memoryId, savedAt: now }
}
