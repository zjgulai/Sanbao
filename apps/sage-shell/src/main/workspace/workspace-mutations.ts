/** Ticket 012 (write half): turn the bridge's rename / delete / reorder answers into outcomes.
 *
 * Three rules carry this module's half of the ticket:
 *
 * - **Delete is de-registration, and the projection says so.** The base's own `delete` "removes
 *   the registration while retaining files and Sessions", and this path reaches it through a
 *   bridge with no filesystem access at all — so an outcome can never claim a directory changed.
 * - **A refusal keeps the base's refusal as a Sage code.** `bridge-workspace-name-conflict` and
 *   friends come from the bridge's classification; the surface words them, this module never
 *   forwards the base's message (it names the title or path that was refused).
 * - **Nothing is inferred from a claim.** A rename is `settled` only when the base's answer names
 *   the same workspace back; a reorder only when its order is a list of ids.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import type {
  WorkspaceListStatus,
  WorkspaceMeta,
  WorkspaceMutationOutcome,
  WorkspaceMutationRequest,
} from '../../appservice/contracts.js'

import { createDeviceSealer } from '../matter/draft-store.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'
import { DATA_FILES } from '../../persistence/data-files.js'

async function safeCallBridge(callBridge: BridgeCaller, endpoint: string, payload: readonly unknown[]): Promise<{ readonly ok: true, readonly result: unknown } | { readonly ok: false, readonly code: string }> {
  try {
    return asBridgeAnswer(await callBridge(endpoint, payload))
  } catch (error) {
    if (error !== null && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string' && (error as { code: string }).code !== '') {
      return { ok: false, code: (error as { code: string }).code }
    }
    throw error
  }
}

function readString(value: unknown, key: string): string | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const candidate = (value as Record<string, unknown>)[key]
  return typeof candidate === 'string' && candidate !== '' ? candidate : undefined
}

export function createWorkspaceMutations(
  callBridge: BridgeCaller,
  metaStore?: WorkspaceMetaStore,
): (request: WorkspaceMutationRequest) => Promise<WorkspaceMutationOutcome> {
  return async (request) => {
    if (request.kind === 'rename') {
      const answer = await safeCallBridge(callBridge, 'workspace/rename', [{ workspaceId: request.workspaceId, title: request.title }])
      if (!answer.ok) return { state: 'refused', kind: 'rename', code: answer.code }
      const workspace = (answer.result as { workspace?: unknown } | null | undefined)?.workspace
      // The answer must name the same workspace back: another id would be an answer about a
      // different row, and reporting it as this rename's settlement would be a false receipt.
      if (readString(workspace, 'workspaceId') !== request.workspaceId) {
        return { state: 'refused', kind: 'rename', code: 'bridge-answer-unrecognised' }
      }
      return { state: 'settled', kind: 'rename', workspaceId: request.workspaceId, title: readString(workspace, 'title') ?? request.title }
    }

    if (request.kind === 'meta') {
      // R3: icon / color / description are device-local display facts with no base slot. The
      // title is deliberately absent — it rides the rename command so the registry keeps the
      // only copy. A missing store is a named refusal, never a silent keep.
      if (metaStore === undefined) return { state: 'refused', kind: 'meta', code: 'workspace-meta-store-unavailable' }
      const saved = metaStore.save(request.workspaceId, request.meta)
      if (saved === undefined) return { state: 'refused', kind: 'meta', code: 'workspace-meta-write-failed' }
      const record = saved.find((entry) => entry.workspaceId === request.workspaceId)
      if (record === undefined) return { state: 'refused', kind: 'meta', code: 'workspace-meta-write-failed' }
      return {
        state: 'settled',
        kind: 'meta',
        workspaceId: request.workspaceId,
        meta: {
          ...(record.icon === undefined ? {} : { icon: record.icon }),
          ...(record.color === undefined ? {} : { color: record.color }),
          ...(record.description === undefined ? {} : { description: record.description }),
        },
      }
    }

    if (request.kind === 'delete') {
      const answer = await safeCallBridge(callBridge, 'workspace/delete', [{ workspaceId: request.workspaceId }])
      if (!answer.ok) return { state: 'refused', kind: 'delete', code: answer.code }
      // The base's receipt is `{ deleted: true }`; anything else did not report a deletion.
      if ((answer.result as { deleted?: unknown } | null | undefined)?.deleted !== true) {
        return { state: 'refused', kind: 'delete', code: 'bridge-answer-unrecognised' }
      }
      return { state: 'settled', kind: 'delete', workspaceId: request.workspaceId }
    }

    const answer = await safeCallBridge(callBridge, 'workspace/insert-before', [request.beforeWorkspaceId === null
      ? { workspaceId: request.workspaceId }
      : { workspaceId: request.workspaceId, beforeWorkspaceId: request.beforeWorkspaceId }])
    if (!answer.ok) return { state: 'refused', kind: 'reorder', code: answer.code }
    const order = (answer.result as { workspaceIds?: unknown } | null | undefined)?.workspaceIds
    if (!Array.isArray(order) || !order.every((id): id is string => typeof id === 'string' && id !== '')) {
      return { state: 'refused', kind: 'reorder', code: 'bridge-answer-unrecognised' }
    }
    return { state: 'settled', kind: 'reorder', order }
  }
}

/** R3: one workspace's saved display metadata. `updatedAt` is the store's own stamp. */
export interface WorkspaceMetaRecord {
  readonly workspaceId: string
  readonly icon?: string
  readonly color?: string
  readonly description?: string
  readonly updatedAt: string
}

export interface WorkspaceMetaStore {
  readonly records: () => readonly WorkspaceMetaRecord[]
  /** Merge one patch and return the new records; undefined means the write failed. */
  readonly save: (workspaceId: string, meta: WorkspaceMeta) => readonly WorkspaceMetaRecord[] | undefined
}

const META_FILE_VERSION = 'sage.workspace-meta.v1'

/** The main-owned store behind R3: `<root>/preferences/workspace-meta.v1`, sealed with the same
 *  device key as the other preference documents and written atomically. An unreadable document
 *  reads as no metadata and refuses every save — writing defaults over it would drop every other
 *  workspace's row.
 *
 *  Display metadata is not an authorization fact, so a corrupt file never blocks the workspace
 *  list itself; `withWorkspaceMeta` simply adds nothing. */
export function createWorkspaceMetaStore(deps: {
  readonly file: string
  readonly now: () => string
  readonly randomKey: () => Buffer
}): WorkspaceMetaStore {
  const sealer = createDeviceSealer({
    keyFile: join(deps.file, '..', '.device-key'),
    directory: join(deps.file, '..'),
    randomKey: deps.randomKey,
  })

  const readRecord = (value: unknown): WorkspaceMetaRecord | undefined => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
    const record = value as Record<string, unknown>
    if (typeof record.workspaceId !== 'string' || record.workspaceId === '') return undefined
    if (typeof record.updatedAt !== 'string') return undefined
    const optional = (key: 'icon' | 'color' | 'description'): string | undefined =>
      typeof record[key] === 'string' && record[key] !== '' ? record[key] as string : undefined
    const icon = optional('icon')
    const color = optional('color')
    const description = optional('description')
    return {
      workspaceId: record.workspaceId,
      updatedAt: record.updatedAt,
      ...(icon === undefined ? {} : { icon }),
      ...(color === undefined ? {} : { color }),
      ...(description === undefined ? {} : { description }),
    }
  }

  const readAll = (): { readonly records: readonly WorkspaceMetaRecord[], readonly unreadable: boolean } => {
    if (!existsSync(deps.file)) return { records: [], unreadable: false }
    try {
      if (statSync(deps.file).size > 256 * 1024) return { records: [], unreadable: true }
      const opened = sealer.open(readFileSync(deps.file))
      if (opened === null || typeof opened !== 'object' || Array.isArray(opened)) return { records: [], unreadable: true }
      const record = opened as Record<string, unknown>
      if (record.schemaVersion !== META_FILE_VERSION || !Array.isArray(record.records)) return { records: [], unreadable: true }
      const records: WorkspaceMetaRecord[] = []
      for (const entry of record.records) {
        const parsed = readRecord(entry)
        if (parsed !== undefined) records.push(parsed)
      }
      return { records, unreadable: false }
    } catch {
      return { records: [], unreadable: true }
    }
  }

  return {
    records: () => readAll().records,
    save(workspaceId, meta) {
      const current = readAll()
      if (current.unreadable) return undefined
      const updatedAt = deps.now()
      // Patch semantics: a save that names only the icon must not drop the saved colour.
      const existing = current.records.find((entry) => entry.workspaceId === workspaceId)
      const icon = meta.icon ?? existing?.icon
      const color = meta.color ?? existing?.color
      const description = meta.description ?? existing?.description
      const next: WorkspaceMetaRecord = {
        workspaceId,
        updatedAt,
        ...(icon === undefined ? {} : { icon }),
        ...(color === undefined ? {} : { color }),
        ...(description === undefined ? {} : { description }),
      }
      const records = current.records.some((entry) => entry.workspaceId === workspaceId)
        ? current.records.map((entry) => entry.workspaceId === workspaceId ? next : entry)
        : [...current.records, next]
      try {
        if (!writeAtomicBytes0600(deps.file, sealer.seal({ schemaVersion: META_FILE_VERSION, records })).ok) return undefined
      } catch {
        return undefined
      }
      return records
    },
  }
}

/** R3 read half: attach saved metadata to the folded rows. Rows the store does not name keep
 *  their exact shape, so "no metadata saved" never renders as an empty icon. */
export function withWorkspaceMeta(status: WorkspaceListStatus, records: readonly WorkspaceMetaRecord[]): WorkspaceListStatus {
  if (status.state !== 'read' || records.length === 0) return status
  const byId = new Map(records.map((record) => [record.workspaceId, record]))
  return {
    ...status,
    entries: status.entries.map((entry) => {
      const meta = byId.get(entry.workspaceId)
      if (meta === undefined) return entry
      return {
        ...entry,
        ...(meta.icon === undefined ? {} : { icon: meta.icon }),
        ...(meta.color === undefined ? {} : { color: meta.color }),
        ...(meta.description === undefined ? {} : { description: meta.description }),
      }
    }),
  }
}

/** R3 wiring: the sealed store plus the fold decorator, so main/index.ts keeps its line budget. */
export function createWorkspaceMetaWiring(root: string): {
  readonly store: WorkspaceMetaStore
  readonly decorate: (status: WorkspaceListStatus) => WorkspaceListStatus
} {
  const store = createWorkspaceMetaStore({
    file: join(root, DATA_FILES.preferencesWorkspaceMeta),
    now: () => new Date().toISOString(),
    randomKey: () => randomBytes(32),
  })
  return { store, decorate: (status: WorkspaceListStatus) => withWorkspaceMeta(status, store.records()) }
}
