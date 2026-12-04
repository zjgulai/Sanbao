/** Ticket 002 (US-004/007/009/010/011): the device-local draft store.
 *
 * A draft is **not** a matter. It lives on this device only, is never synced, and every record is
 * written as AES-256-GCM ciphertext under a device key file that its own directory holds; while
 * signed out the store refuses to read or write anything (the product's "locked" state).
 *
 * What this protects and what it does not is written down in ADR-0209: the ciphertext keeps draft
 * text out of plain disk inspection, and the session gate keeps the product from projecting drafts
 * while signed out. A local attacker who can read the device key file is out of scope of this
 * slice, and the ADR says so instead of implying otherwise.
 *
 * Nothing here mints a formal matter: a conversion carries the confirmed fields and the user's
 * selected fragments into the custody action (ADR-0201), and the draft only records the receipt
 * the custody side returned.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'
import { isDeviceDraftId } from '../../appservice/draft-custody-admission.js'

const FILE_VERSION = 1
const KEY_BYTES = 32
const IV_BYTES = 12
const MAX_DRAFT_BYTES = 256 * 1024
const DEVICE_KEY_FILE = '.device-key'

/** The three required fields plus the optional single project (US-007/009). */
export interface DraftFields {
  readonly goal: string
  readonly deliverable: string
  readonly responsibility: string
  readonly projectRef: string
}

/** One "前史" entry: an input the user sent, kept in the draft and attached only when selected. */
export interface DraftHistoryEntry {
  readonly entryId: string
  readonly text: string
  readonly selected: boolean
}

/** Ticket 003 (US-005/119): the creation request this draft last started, and how it ended.
 *  A request whose result never came back stays `unknown` — the surface then offers 核对 only. */
export interface DraftAttempt {
  readonly correlation: string
  readonly at: string
  readonly state: 'pending' | 'dispatching' | 'unknown' | 'failed'
  /** Monotonic content revision for prepared claims; legacy attempts lack this binding. */
  readonly draftVersion?: number
  readonly intentDigest?: string
}

export interface DraftRecord {
  readonly draftId: string
  /** Absent until a confirmation was started; cleared by a settled creation. */
  readonly attempt?: DraftAttempt
  /** The confirmed, organized result: filled by the user's own update, never by an organizer. */
  readonly fields: DraftFields
  readonly clarification: string
  readonly history: readonly DraftHistoryEntry[]
  readonly status: 'editing' | 'converted'
  /** Set only from the custody receipt; a local id is never written here (ADR-0201). */
  readonly matterRef: string | null
  /** Monotonic content revision; absent only on records written before prepared claims. */
  readonly contentRevision?: number
  /** R7: the message this draft was forked from; absent on records written before forks existed
   *  and on every ordinary draft. */
  readonly forkSource?: ForkSource
  readonly createdAt: string
  readonly updatedAt: string
}

import type { DraftConversionRequest, ForkSource } from '../../appservice/contracts.js'
export type { DraftConversionRequest }

export type DraftGate =
  | { readonly state: 'locked' }
  | { readonly state: 'ready', readonly drafts: readonly DraftRecord[] }
  /** ADR-0392: at least one draft file exists and could not be read. `drafts` is then NOT the
   *  full set, so a caller must not present it as "these are your drafts". */
  | { readonly state: 'unreadable', readonly drafts: readonly DraftRecord[], readonly code: string }

export interface DraftStore {
  /** Every draft on this device, oldest first; locked says locked, never "no drafts". */
  readonly list: (allowed: boolean) => DraftGate
  readonly create: (rawInput: string, allowed: boolean, forkSource?: ForkSource) => DraftGate | undefined
  readonly update: (draftId: string, patch: { readonly fields?: Partial<DraftFields>, readonly clarification?: string, readonly selectedEntryIds?: readonly string[] }, allowed: boolean) => DraftGate | undefined
  /** Validate the draft and build the custody action; refuses without touching the custody side. */
  readonly prepareConversion: (draftId: string, allowed: boolean) => { readonly state: 'locked' | 'missing' | 'incomplete' | 'already-converted' | 'attempt-pending' | 'attempt-dispatching' | 'attempt-unknown' } | { readonly state: 'unreadable', readonly code: string } | { readonly state: 'ready', readonly request: DraftConversionRequest }
  /** Record the custody receipt; the only place a matterRef is written. */
  readonly commitConversion: (draftId: string, matterRef: string) => DraftRecord | undefined
  /** Late custody receipts may settle only the attempt they originally queried. */
  readonly settleAttempt: (draftId: string, correlation: string, matterRef: string) => DraftRecord | undefined
  /** Ticket 003: open the attempt for one confirmation (the request's identity is its correlation). */
  readonly beginAttempt: (draftId: string, correlation: string, request?: DraftConversionRequest) => DraftRecord | undefined
  /** The dispatch boundary freezes a pending request before external custody is reached. */
  readonly markDispatched: (draftId: string, correlation: string) => DraftRecord | undefined
  /** Ticket 003: how that attempt ended — unknown stays unknown until a reconcile says otherwise. */
  readonly noteAttempt: (draftId: string, correlation: string, state: 'unknown' | 'failed') => DraftRecord | undefined
  readonly noteMatchingAttempt: (draftId: string, correlation: string, state: 'unknown' | 'failed') => DraftRecord | undefined
  /** Ticket 003 (US-006): cancel an unsubmitted confirmation; the content is untouched. */
  /** ADR-0408: local custodian rename for a converted matter, returning only the sealed disk read-back title. */
  readonly renameConvertedMatter: (matterRef: string, title: string, allowed: boolean) => { readonly effectiveTitle: string } | { readonly denied: string }
}

export interface DraftStoreDeps {
  readonly draftsDir: string
  readonly now: () => string
  readonly nextId: () => string
  /** 32 fresh random bytes for a new device key. */
  readonly randomKey: () => Buffer
}

function emptyFields(): DraftFields {
  return { goal: '', deliverable: '', responsibility: '', projectRef: '' }
}

/** Guard the shape: a record that does not parse is refused, never partially adopted. */
function parseRecord(value: unknown): DraftRecord | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const fields = record.fields
  if (fields === null || typeof fields !== 'object') return undefined
  const fieldRecord = fields as Record<string, unknown>
  const strings = ['goal', 'deliverable', 'responsibility', 'projectRef'] as const
  if (!strings.every((key) => typeof fieldRecord[key] === 'string')) return undefined
  if (!isDeviceDraftId(record.draftId)) return undefined
  if (typeof record.clarification !== 'string') return undefined
  if (typeof record.status !== 'string' || (record.status !== 'editing' && record.status !== 'converted')) return undefined
  if (record.matterRef !== null && typeof record.matterRef !== 'string') return undefined
  if (record.contentRevision !== undefined && (!Number.isSafeInteger(record.contentRevision) || Number(record.contentRevision) < 0)) return undefined
  if (typeof record.createdAt !== 'string' || typeof record.updatedAt !== 'string') return undefined
  if (!Array.isArray(record.history)) return undefined
  const history: DraftHistoryEntry[] = []
  for (const entry of record.history) {
    if (entry === null || typeof entry !== 'object') return undefined
    const item = entry as Record<string, unknown>
    if (typeof item.entryId !== 'string' || item.entryId === '' || typeof item.text !== 'string' || typeof item.selected !== 'boolean') return undefined
    history.push({ entryId: item.entryId, text: item.text, selected: item.selected })
  }
  let attempt: DraftAttempt | undefined
  if (record.attempt !== undefined) {
    const raw = record.attempt
    if (raw === null || typeof raw !== 'object') return undefined
    const item = raw as Record<string, unknown>
    if (typeof item.correlation !== 'string' || item.correlation === '' || typeof item.at !== 'string') return undefined
    if (item.state !== 'pending' && item.state !== 'dispatching' && item.state !== 'unknown' && item.state !== 'failed') return undefined
    if (item.draftVersion !== undefined && (!Number.isSafeInteger(item.draftVersion) || Number(item.draftVersion) < 0)) return undefined
    if (item.intentDigest !== undefined && (typeof item.intentDigest !== 'string' || !/^[0-9a-f]{64}$/u.test(item.intentDigest))) return undefined
    attempt = {
      correlation: item.correlation, at: item.at, state: item.state,
      ...(item.draftVersion === undefined ? {} : { draftVersion: item.draftVersion as number }),
      ...(item.intentDigest === undefined ? {} : { intentDigest: item.intentDigest }),
    }
  }
  let forkSource: ForkSource | undefined
  if (record.forkSource !== undefined) {
    const raw = record.forkSource
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
    const item = raw as Record<string, unknown>
    if (typeof item.sessionId !== 'string' || item.sessionId === '' || item.sessionId.length > 256) return undefined
    if (!Number.isSafeInteger(item.turn) || (item.turn as number) < 0) return undefined
    forkSource = { sessionId: item.sessionId, turn: item.turn as number }
  }
  return {
    draftId: record.draftId,
    ...(attempt === undefined ? {} : { attempt }),
    ...(forkSource === undefined ? {} : { forkSource }),
    fields: {
      goal: fieldRecord.goal as string,
      deliverable: fieldRecord.deliverable as string,
      responsibility: fieldRecord.responsibility as string,
      projectRef: fieldRecord.projectRef as string,
    },
    clarification: record.clarification,
    history,
    status: record.status,
    matterRef: record.matterRef as string | null,
    ...(record.contentRevision === undefined ? {} : { contentRevision: record.contentRevision as number }),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function isComplete(fields: DraftFields): boolean {
  return fields.goal.trim() !== '' && fields.deliverable.trim() !== '' && fields.responsibility.trim() !== ''
}

function intentDigestOf(request: DraftConversionRequest): string {
  return createHash('sha256').update(JSON.stringify([
    request.draftId, request.matterId, request.revisionId,
    Object.keys(request.payload).sort().map((key) => [key, request.payload[key]]),
  ]), 'utf8').digest('hex')
}

/**
 * The one at-rest sealing used by every device-local record (drafts, pending inputs): AES-256-GCM
 * under a 0600 device key. One home, so a record family cannot silently get a weaker scheme.
 */
export interface DeviceSealer {
  readonly seal: (value: unknown) => Buffer
  readonly open: (bytes: Buffer) => unknown
}

export function createDeviceSealer(input: { readonly keyFile: string, readonly directory: string, readonly randomKey: () => Buffer }): DeviceSealer {
  let cachedKey: Buffer | undefined
  const readExistingKey = (): Buffer | undefined => {
    if (cachedKey !== undefined) return cachedKey
    if (!existsSync(input.keyFile)) return undefined
    const key = readFileSync(input.keyFile)
    if (key.byteLength !== KEY_BYTES) throw new Error('sage shell: device key has an unexpected length')
    cachedKey = key
    return key
  }
  const deviceKey = (): Buffer => {
    const existing = readExistingKey()
    if (existing !== undefined) return existing
    mkdirSync(input.directory, { recursive: true, mode: 0o700 })
    const key = input.randomKey()
    if (key.byteLength !== KEY_BYTES) throw new Error('sage shell: device key must be 32 bytes')
    writeFileSync(input.keyFile, key, { mode: 0o600, flag: 'wx' })
    cachedKey = key
    return key
  }
  return {
    seal(value) {
      const iv = randomBytes(IV_BYTES)
      const cipher = createCipheriv('aes-256-gcm', deviceKey(), iv)
      const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
      return Buffer.from(JSON.stringify({
        v: FILE_VERSION,
        iv: iv.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        data: body.toString('base64'),
      }), 'utf8')
    },
    open(bytes) {
      let envelope: unknown
      try {
        envelope = JSON.parse(bytes.toString('utf8')) as unknown
      } catch {
        return undefined
      }
      if (envelope === null || typeof envelope !== 'object') return undefined
      const record = envelope as Record<string, unknown>
      if (record.v !== FILE_VERSION || typeof record.iv !== 'string' || typeof record.tag !== 'string' || typeof record.data !== 'string') return undefined
      try {
        const key = readExistingKey()
        if (key === undefined) return undefined
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'))
        decipher.setAuthTag(Buffer.from(record.tag, 'base64'))
        const plain = Buffer.concat([decipher.update(Buffer.from(record.data, 'base64')), decipher.final()])
        return JSON.parse(plain.toString('utf8')) as unknown
      } catch {
        return undefined
      }
    },
  }
}

export function createDraftStore(deps: DraftStoreDeps): DraftStore {
  const fileOf = (draftId: string): string => join(deps.draftsDir, `${draftId}.draft`)
  const sealer = createDeviceSealer({ keyFile: join(deps.draftsDir, DEVICE_KEY_FILE), directory: deps.draftsDir, randomKey: deps.randomKey })

  const seal = (record: DraftRecord): Buffer => sealer.seal(record)

  /**
   * ADR-0392: the three states the write paths never needed and the two READ paths did.
   *
   * `open()` below collapses all of these to `undefined`, which is correct for a mutation (it
   * cannot act on a record it cannot read) but wrong for a listing: a draft whose file exists and
   * cannot be decrypted used to vanish from the device list, so the user saw "no drafts" and wrote
   * the same one again. `prepareConversion` likewise answered `missing` — a claim about the draft
   * — when the truth was a claim about the file.
   */
  type OpenDetail =
    | { readonly state: 'absent' }
    | { readonly state: 'read', readonly record: DraftRecord }
    | { readonly state: 'unreadable', readonly code: 'draft-oversize' | 'draft-unreadable' }
  const openDetail = (draftId: string): OpenDetail => {
    if (!isDeviceDraftId(draftId)) return { state: 'absent' }
    const path = fileOf(draftId)
    if (!existsSync(path)) return { state: 'absent' }
    let bytes: Buffer
    try {
      if (statSync(path).size > MAX_DRAFT_BYTES) return { state: 'unreadable', code: 'draft-oversize' }
      bytes = readFileSync(path)
    } catch {
      return { state: 'unreadable', code: 'draft-unreadable' }
    }
    // A record that exists but does not decrypt is a fact about the FILE. There is no repair here
    // and no write: this store only reports it.
    const record = parseRecord(sealer.open(bytes))
    return record === undefined ? { state: 'unreadable', code: 'draft-unreadable' } : { state: 'read', record }
  }
  /** The mutation view: anything short of a readable record means "cannot act". */
  const open = (draftId: string): DraftRecord | undefined => {
    const detail = openDetail(draftId)
    return detail.state === 'read' ? detail.record : undefined
  }

  /** Enumerated only on the unlocked path: the locked gate never even lists the directory. */
  const listIds = (): string[] => {
    if (!existsSync(deps.draftsDir)) return []
    return readdirSync(deps.draftsDir).filter((name) => name.endsWith('.draft'))
      .map((name) => name.slice(0, -'.draft'.length)).filter(isDeviceDraftId).sort()
  }

  const write = (record: DraftRecord): void => {
    if (!isDeviceDraftId(record.draftId)) throw new Error('sage shell: invalid draft id')
    // ADR-0577: the canonical primitive folds fs detail into persistence-unavailable; the raw
    // error object never crossed a boundary — callers only branch on thrown-or-not.
    const written = writeAtomicBytes0600(fileOf(record.draftId), seal(record))
    if (!written.ok) throw new Error(`sage shell: draft write failed: ${written.code}`)
  }

  const snapshot = (allowed: boolean): DraftGate => {
    if (!allowed) return { state: 'locked' }
    const drafts: DraftRecord[] = []
    let unreadable: string | null = null
    for (const id of listIds()) {
      const detail = openDetail(id)
      if (detail.state === 'read') drafts.push(detail.record)
      else if (detail.state === 'unreadable') unreadable ??= detail.code
    }
    drafts.sort((left, right) => left.createdAt === right.createdAt ? left.draftId.localeCompare(right.draftId) : left.createdAt.localeCompare(right.createdAt))
    // The readable drafts still ride along — they are real. What must not happen is calling this
    // set complete: the caller has to be able to say "some drafts could not be read".
    return unreadable === null ? { state: 'ready', drafts } : { state: 'unreadable', drafts, code: unreadable }
  }

  return {
    list: snapshot,
    create(rawInput, allowed, forkSource) {
      if (!allowed) return { state: 'locked' }
      const timestamp = deps.now()
      const draftId = `draft-${deps.nextId()}`
      if (!isDeviceDraftId(draftId)) return undefined
      const record: DraftRecord = {
        draftId,
        // US-010: the organized result never lands in the fields. Only the user's own update fills
        // them, so a fresh draft carries the raw input as history and nothing else.
        fields: emptyFields(),
        clarification: '',
        history: [{ entryId: `entry-${deps.nextId()}`, text: rawInput, selected: false }],
        status: 'editing',
        matterRef: null,
        contentRevision: 0,
        ...(forkSource === undefined ? {} : { forkSource }),
        createdAt: timestamp,
        updatedAt: timestamp,
      }
      write(record)
      return { state: 'ready', drafts: [record] }
    },
    update(draftId, patch, allowed) {
      if (!allowed) return { state: 'locked' }
      const existing = open(draftId)
      if (existing === undefined) return undefined
      if (existing.status === 'converted') return { state: 'ready', drafts: [existing] }
      if (existing.attempt !== undefined && existing.attempt.state !== 'failed') return undefined
      const next: DraftRecord = {
        ...existing,
        fields: patch.fields === undefined ? existing.fields : { ...existing.fields, ...patch.fields },
        clarification: patch.clarification ?? existing.clarification,
        history: patch.selectedEntryIds === undefined
          ? existing.history
          : existing.history.map((entry) => ({ ...entry, selected: patch.selectedEntryIds?.includes(entry.entryId) ?? entry.selected })),
        contentRevision: (existing.contentRevision ?? 0) + 1,
        updatedAt: deps.now(),
      }
      write(next)
      return { state: 'ready', drafts: [next] }
    },
    prepareConversion(draftId, allowed) {
      if (!allowed) return { state: 'locked' }
      const detail = openDetail(draftId)
      // A file that exists and cannot be decrypted is not a missing draft: answering `missing`
      // invites the user to write it again, which is how the same work gets created twice.
      if (detail.state === 'unreadable') return { state: 'unreadable', code: detail.code }
      if (detail.state === 'absent') return { state: 'missing' }
      const draft = detail.record
      // "重开不重复创建": a converted draft never reaches the custody side a second time.
      if (draft.status === 'converted') return { state: 'already-converted' }
      if (draft.attempt !== undefined && draft.attempt.state !== 'failed') return { state: `attempt-${draft.attempt.state}` }
      if (!isComplete(draft.fields)) return { state: 'incomplete' }
      const attached = draft.history.filter((entry) => entry.selected).map((entry) => entry.text)
      return {
        state: 'ready',
        request: {
          draftId,
          draftVersion: draft.contentRevision ?? 0,
          matterId: `draft:${draftId}`,
          // The revision counter is the draft's own conversion attempt count in identity form; the
          // custody side owns the formal revision identity (ADR-0201).
          revisionId: 'draft-revision:1',
          payload: {
            goal: draft.fields.goal,
            deliverable: draft.fields.deliverable,
            responsibleParty: draft.fields.responsibility,
            // W3 (ADR-0508): the wizard's 证据 step rides the same clarification the draft view
            // already exposes; empty text adds no key, so older intents keep their digest shape.
            ...(draft.clarification.trim() === '' ? {} : { clarification: draft.clarification }),
            // US-004: only the user's selected fragments travel; the rest of the history stays here.
            ...(attached.length === 0 ? {} : { attachedFragments: JSON.stringify(attached) }),
            // R7: the fork source travels with the conversion intent so the created matter names
            // the message it came from; an ordinary draft adds nothing.
            ...(draft.forkSource === undefined ? {} : { forkSource: JSON.stringify(draft.forkSource) }),
          },
        },
      }
    },
    commitConversion(draftId, matterRef) {
      const existing = open(draftId)
      if (existing === undefined) return undefined
      // A settled creation closes the attempt: there is nothing left to reconcile.
      const next: DraftRecord = { ...existing, status: 'converted', matterRef, updatedAt: deps.now() }
      delete (next as { attempt?: DraftAttempt }).attempt
      write(next)
      return next
    },
    settleAttempt(draftId, correlation, matterRef) {
      const existing = open(draftId)
      if (existing === undefined || existing.status !== 'editing'
        || existing.attempt?.correlation !== correlation) return undefined
      const attempt = existing.attempt
      if (attempt.draftVersion === undefined || attempt.intentDigest === undefined) {
        if (attempt.draftVersion !== undefined || attempt.intentDigest !== undefined
          || !['pending', 'dispatching', 'unknown'].includes(attempt.state)) return undefined
      } else if (attempt.state !== 'dispatching' || attempt.draftVersion !== (existing.contentRevision ?? 0)) return undefined
      const next: DraftRecord = { ...existing, status: 'converted', matterRef, updatedAt: deps.now() }
      delete (next as { attempt?: DraftAttempt }).attempt
      write(next)
      return next
    },
    beginAttempt(draftId, correlation, request) {
      const existing = open(draftId)
      if (existing === undefined || existing.status === 'converted') return undefined
      if (existing.attempt !== undefined && existing.attempt.state !== 'failed') return undefined
      const prepared = this.prepareConversion(draftId, true)
      if (prepared.state !== 'ready') return undefined
      if (request !== undefined && (
        request.draftId !== draftId || request.draftVersion !== prepared.request.draftVersion
        || intentDigestOf(request) !== intentDigestOf(prepared.request)
      )) return undefined
      const next: DraftRecord = {
        ...existing,
        attempt: {
          correlation, at: deps.now(), state: 'pending',
          ...(request === undefined ? {} : { draftVersion: request.draftVersion, intentDigest: intentDigestOf(request) }),
        },
        updatedAt: deps.now(),
      }
      write(next)
      return next
    },
    markDispatched(draftId, correlation) {
      const existing = open(draftId)
      if (existing === undefined || existing.status !== 'editing'
        || existing.attempt?.correlation !== correlation || existing.attempt.state !== 'pending') return undefined
      const next: DraftRecord = { ...existing, attempt: { ...existing.attempt, state: 'dispatching' }, updatedAt: deps.now() }
      write(next)
      return next
    },
    noteAttempt(draftId, correlation, state) {
      const existing = open(draftId)
      if (existing === undefined) return undefined
      // Only the attempt that is actually open may be updated: a stale answer never rewrites a
      // newer request's state.
      if (existing.attempt === undefined || existing.attempt.correlation !== correlation
        || existing.status !== 'editing' || existing.attempt.state === 'failed') return existing
      if (existing.attempt.state === state) return existing
      const next: DraftRecord = { ...existing, attempt: { ...existing.attempt, state }, updatedAt: deps.now() }
      write(next)
      return next
    },
    noteMatchingAttempt(draftId, correlation, state) {
      const existing = open(draftId)
      if (existing === undefined || existing.status !== 'editing'
        || existing.attempt?.correlation !== correlation || existing.attempt.state === 'failed') return undefined
      if (existing.attempt.state === state) return existing
      const next: DraftRecord = { ...existing, attempt: { ...existing.attempt, state }, updatedAt: deps.now() }
      write(next)
      return next
    },
    renameConvertedMatter(matterRef, title, allowed) {
      if (!allowed) return { denied: 'matter-rename-unavailable' }
      const trimmed = title.trim()
      if (trimmed === '' || trimmed.length > 200) return { denied: 'rename-title-invalid' }
      let target: DraftRecord | undefined
      for (const id of listIds()) {
        const record = open(id)
        if (record !== undefined && record.status === 'converted' && record.matterRef === matterRef) {
          if (target === undefined || record.updatedAt >= target.updatedAt) target = record
        }
      }
      if (target === undefined) return { denied: 'matter-unknown' }
      const next: DraftRecord = {
        ...target,
        fields: { ...target.fields, goal: trimmed },
        updatedAt: deps.now(),
      }
      try {
        write(next)
      } catch {
        return { denied: 'matter-rename-unavailable' }
      }
      const readBack = open(target.draftId)
      if (readBack === undefined || readBack.matterRef !== matterRef) {
        return { denied: 'matter-rename-unavailable' }
      }
      return { effectiveTitle: readBack.fields.goal }
    },
  }
}
