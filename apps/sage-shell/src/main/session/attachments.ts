/** Ticket 014 (US-071~076/083): the attachment chain, from a picked file to a sent message.
 *
 * Three rules carry the acceptance, and all three come from the base's own contracts:
 *
 * - **Selection makes a candidate, nothing more** (US-071). Picking seals the exact bytes
 *   (`sha256` + length) in main and produces an item; no upload happens until the confirm act.
 * - **Upload is streamed and content-addressed** (US-072/073). Main hands ordered bounded chunks to
 *   the host's `fileUploads.uploadStream` (ADR-0216's queue on that side); the receipt carries the
 *   store's own `attachmentId` — the sha256 of exactly the stored bytes — so "content verified" is
 *   this device's digest matching the receipt, not a claim. The machine path never crosses any
 *   projection; only the display name, the byte count, and the digest do.
 * - **A receipt is same-session authority** (US-083). The upload runs on the session the send will
 *   use; the base refuses a receipt staged for another session at prompt time. Every record here is
 *   run-local — reopening reads the durable log instead (US-076).
 */
import { createHash } from 'node:crypto'
import { createReadStream, rmSync, statSync } from 'node:fs'
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

import type {
  AttachmentAdoptAbortOutcome,
  AttachmentAdoptChunkOutcome,
  AttachmentAdoptOpenOutcome,
  AttachmentControlOutcome,
  AttachmentItem,
  AttachmentPickOutcome,
  AttachmentStage,
  AttachmentStatus,
  AttachmentThumbnail,
  AttachmentUploadOutcome,
} from '../../appservice/contracts.js'
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_CHUNK_BYTES } from '../../protocol.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'

const MAX_ITEMS = 16
const MAX_PICKED_PER_DIALOG = 8
/** Open adopt sessions in flight at once; a drop/paste batch is capped at the same 8. */
const MAX_ADOPT_SESSIONS = 8
/** T7: a data-URL thumbnail rides one GET response, so it stays well under the 64 MiB file cap. */
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024

export interface StoredAttachment {
  readonly receiptId: string
  readonly attachmentId: string
  readonly name: string
  readonly bytes: number
}

interface AttachmentRecord {
  readonly itemId: string
  /** Main-only: the picked file's location. Never part of any projection. */
  readonly path: string
  name: string
  readonly bytes: number
  /** The sealed version's digest: content never regenerates; a changed source must be re-picked. */
  readonly sha256: string
  readonly pickedAt: string
  stage: AttachmentStage
  code: string | null
  sentBytes: number
  matterRef: string | null
  sessionId: string | null
  /** Run-local authority from the base's fileUploads; never projected, never persisted. */
  receiptId: string | null
  attachmentId: string | null
  uploadId: string | null
  sentRequestId: string | null
  /** True when `path` is our own adopt temp file — cancel/sent must delete it; a picked path is the user's file and is never touched. */
  readonly adoptedTemp: boolean
}

/** One renderer-bytes adopt in flight: chunks land in `path` until `final` seals it into a record. */
interface AdoptSession {
  readonly adoptId: string
  readonly name: string
  readonly declaredBytes: number
  readonly path: string
  received: number
  nextSeq: number
  done: boolean
}

export interface AttachmentsStore {
  readonly pick: () => Promise<AttachmentPickOutcome>
  /** Renderer-bytes adopt (drop/paste): open reserves a temp file, ordered chunks fill it,
   *  the final chunk seals it into a candidate — the same stage the pick produces. */
  readonly adoptOpen: (input: { readonly name: string, readonly bytes: number }) => Promise<AttachmentAdoptOpenOutcome>
  readonly adoptChunk: (input: { readonly adoptId: string, readonly seq: number, readonly data: string, readonly final: boolean }) => Promise<AttachmentAdoptChunkOutcome>
  readonly adoptAbort: (input: { readonly adoptId: string }) => Promise<AttachmentAdoptAbortOutcome>
  readonly upload: (input: { readonly itemId: string, readonly matterRef: string, readonly workspaceRoot: string }) => Promise<AttachmentUploadOutcome>
  readonly cancel: (input: { readonly itemId: string }) => Promise<AttachmentControlOutcome>
  readonly snapshot: (matterRef: string | null) => AttachmentStatus
  /** T7: the sealed image bytes of one run-local item for the 资料 rail's thumbnail. The read
   *  re-verifies the sealed digest before serving — a rewritten picked file answers
   *  `attachment-source-changed`, exactly like the upload precheck. */
  readonly thumbnail: (input: { readonly itemId: string }) => Promise<AttachmentThumbnail>
  /** The stored-but-unsent items of one matter, in pick order — what the next send carries. */
  readonly storedFor: (matterRef: string) => readonly StoredAttachment[]
  readonly markSent: (receiptIds: readonly string[], requestId: string) => void
}

export interface AttachmentStoreDeps {
  readonly callBridge: BridgeCaller
  /** The system file dialog (injected from main); `null` is the user's own cancellation. */
  readonly pickFiles: () => Promise<readonly string[] | null>
  /** The same explicit act that creates a session for a resume serves the upload's session too. */
  readonly ensureSession: (matterRef: string, workspaceRoot: string) => Promise<{ readonly ok: true, readonly sessionId: string } | { readonly ok: false, readonly code: string }>
  readonly now: () => string
  readonly nextId: () => string
  /** Dedicated temp dir for adopt chunks; absent keeps adopt unavailable-first. Contents are
   *  swept once at construction — records are run-local, so anything present is stale. */
  readonly adoptTempDir?: string
}

function readString(value: unknown, key: string): string | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const candidate = (value as Record<string, unknown>)[key]
  return typeof candidate === 'string' && candidate !== '' ? candidate : undefined
}

function isPickablePath(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value.startsWith('/')
    && !value.includes('\u0000') && value.length <= 4096
}

/** T7: image mime is sniffed from the sealed bytes themselves — the display name is user input
 *  and never authority for content type. */
function sniffImageMime(bytes: Buffer): string | undefined {
  const latin = (from: number, to: number) => bytes.subarray(from, to).toString('latin1')
  if (bytes.length >= 8 && bytes[0] === 0x89 && latin(1, 4) === 'PNG' && bytes[4] === 0x0d && bytes[5] === 0x0a) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 6 && (latin(0, 6) === 'GIF87a' || latin(0, 6) === 'GIF89a')) return 'image/gif'
  if (bytes.length >= 12 && latin(0, 4) === 'RIFF' && latin(8, 12) === 'WEBP') return 'image/webp'
  if (bytes.length >= 12 && latin(4, 8) === 'ftyp' && (latin(8, 12) === 'avif' || latin(8, 12) === 'avis')) return 'image/avif'
  if (bytes.length >= 2 && latin(0, 2) === 'BM') return 'image/bmp'
  if (bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) return 'image/x-icon'
  const head = bytes.subarray(0, 1024).toString('utf8').replace(/^\s+/u, '')
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml'
  return undefined
}

/** Stream one sealing pass: bounded memory, digest and byte count of exactly these bytes. */
function sealFile(path: string): Promise<{ readonly sha256: string, readonly bytes: number }> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    let bytes = 0
    const stream = createReadStream(path, { highWaterMark: MAX_ATTACHMENT_CHUNK_BYTES })
    stream.on('data', (chunk) => { bytes += chunk.length; hash.update(chunk) })
    stream.on('error', reject)
    stream.on('end', () => { resolve({ sha256: hash.digest('hex'), bytes }) })
  })
}

export function createAttachments(deps: AttachmentStoreDeps): AttachmentsStore {
  const records: AttachmentRecord[] = []
  const adopts = new Map<string, AdoptSession>()
  // Records are run-local, so every file in the adopt dir at construction time is a stale
  // leftover from a crashed run — sweep once, then let opens recreate it lazily.
  if (deps.adoptTempDir !== undefined) {
    try {
      rmSync(deps.adoptTempDir, { recursive: true, force: true })
    } catch {
      // A sweep failure must not block the store; opens still validate the dir themselves.
    }
  }

  const dropAdoptTemp = async (session: AdoptSession): Promise<void> => {
    adopts.delete(session.adoptId)
    await rm(session.path, { force: true }).catch(() => undefined)
  }

  const dropRecordTemp = async (record: AttachmentRecord): Promise<void> => {
    if (!record.adoptedTemp) return
    await rm(record.path, { force: true }).catch(() => undefined)
  }

  const project = (record: AttachmentRecord): AttachmentItem => ({
    itemId: record.itemId,
    name: record.name,
    bytes: record.bytes,
    stage: record.stage,
    sentBytes: record.stage === 'uploading' ? record.sentBytes : null,
    code: record.code,
  })

  const abortOpen = async (record: AttachmentRecord): Promise<void> => {
    if (record.uploadId === null) return
    const uploadId = record.uploadId
    record.uploadId = null
    try {
      await deps.callBridge('attachment/upload-abort', [{ uploadId }])
    } catch {
      // The host may be gone; the record's own state already says the upload is over.
    }
  }

  return {
    async pick() {
      let paths: readonly string[] | null
      try {
        paths = await deps.pickFiles()
      } catch {
        return { state: 'refused', code: 'attachment-pick-failed' }
      }
      if (paths === null) return { state: 'cancelled' }
      const items: AttachmentItem[] = []
      const refused: Array<{ name: string, code: string }> = []
      for (const path of paths.slice(0, MAX_PICKED_PER_DIALOG)) {
        const name = isPickablePath(path) ? basename(path) : '未命名'
        if (!isPickablePath(path)) {
          refused.push({ name, code: 'attachment-path-invalid' })
          continue
        }
        if (records.length >= MAX_ITEMS) {
          refused.push({ name, code: 'attachment-list-full' })
          continue
        }
        try {
          const info = statSync(path)
          if (!info.isFile()) {
            refused.push({ name, code: 'attachment-not-regular-file' })
            continue
          }
          if (info.size > MAX_ATTACHMENT_BYTES) {
            refused.push({ name, code: 'attachment-too-large' })
            continue
          }
          const sealed = await sealFile(path)
          if (sealed.bytes !== info.size) {
            // The file changed while it was being sealed: this is not a version we can name.
            refused.push({ name, code: 'attachment-source-changed' })
            continue
          }
          const record: AttachmentRecord = {
            itemId: `att-${deps.nextId()}`,
            path,
            name,
            bytes: sealed.bytes,
            sha256: sealed.sha256,
            pickedAt: deps.now(),
            stage: 'candidate',
            code: null,
            sentBytes: 0,
            matterRef: null,
            sessionId: null,
            receiptId: null,
            attachmentId: null,
            uploadId: null,
            sentRequestId: null,
            adoptedTemp: false,
          }
          records.push(record)
          items.push(project(record))
        } catch {
          refused.push({ name, code: 'attachment-source-unreadable' })
        }
      }
      return { state: 'picked', items, refused }
    },

    async adoptOpen(input) {
      const tempDir = deps.adoptTempDir
      if (tempDir === undefined) return { state: 'refused', code: 'attachment-adopt-unavailable' }
      const name = input.name
      if (typeof name !== 'string' || name === '' || name.length > 255 || name.includes('\u0000')) {
        return { state: 'refused', code: 'attachment-name-invalid' }
      }
      const declared = input.bytes
      if (!Number.isSafeInteger(declared) || declared < 0 || declared > MAX_ATTACHMENT_BYTES) {
        return { state: 'refused', code: 'attachment-too-large' }
      }
      if (declared === 0) return { state: 'refused', code: 'attachment-empty' }
      if (adopts.size >= MAX_ADOPT_SESSIONS) return { state: 'refused', code: 'attachment-adopt-limit' }
      const adoptId = `adopt-${deps.nextId()}`
      const path = join(tempDir, `${adoptId}.part`)
      try {
        await mkdir(tempDir, { recursive: true })
        await writeFile(path, '')
      } catch {
        return { state: 'refused', code: 'attachment-adopt-storage-unavailable' }
      }
      adopts.set(adoptId, { adoptId, name, declaredBytes: declared, path, received: 0, nextSeq: 0, done: false })
      return { state: 'opened', adoptId }
    },

    async adoptChunk(input) {
      const session = adopts.get(input.adoptId)
      if (session === undefined) return { state: 'refused', code: 'attachment-adopt-unknown' }
      if (session.done) return { state: 'refused', code: 'attachment-adopt-closed' }
      if (input.seq !== session.nextSeq) return { state: 'refused', code: 'attachment-adopt-out-of-order' }
      const chunk = Buffer.from(input.data, 'base64')
      if (session.received + chunk.byteLength > session.declaredBytes) {
        await dropAdoptTemp(session)
        return { state: 'refused', code: 'attachment-adopt-overflow' }
      }
      try {
        if (chunk.byteLength > 0) await appendFile(session.path, chunk)
      } catch {
        await dropAdoptTemp(session)
        return { state: 'refused', code: 'attachment-source-unreadable' }
      }
      session.received += chunk.byteLength
      session.nextSeq += 1
      if (!input.final) return { state: 'chunked', received: session.received }
      session.done = true
      if (session.received !== session.declaredBytes) {
        await dropAdoptTemp(session)
        return { state: 'refused', code: 'attachment-adopt-size-mismatch' }
      }
      if (records.length >= MAX_ITEMS) {
        await dropAdoptTemp(session)
        return { state: 'refused', code: 'attachment-list-full' }
      }
      try {
        const sealed = await sealFile(session.path)
        if (sealed.bytes !== session.declaredBytes) {
          await dropAdoptTemp(session)
          return { state: 'refused', code: 'attachment-adopt-size-mismatch' }
        }
        const record: AttachmentRecord = {
          itemId: `att-${deps.nextId()}`,
          path: session.path,
          name: session.name,
          bytes: sealed.bytes,
          sha256: sealed.sha256,
          pickedAt: deps.now(),
          stage: 'candidate',
          code: null,
          sentBytes: 0,
          matterRef: null,
          sessionId: null,
          receiptId: null,
          attachmentId: null,
          uploadId: null,
          sentRequestId: null,
          adoptedTemp: true,
        }
        records.push(record)
        adopts.delete(session.adoptId)
        return { state: 'adopted', item: project(record) }
      } catch {
        await dropAdoptTemp(session)
        return { state: 'refused', code: 'attachment-source-unreadable' }
      }
    },

    async adoptAbort(input) {
      const session = adopts.get(input.adoptId)
      if (session === undefined) return { state: 'refused', code: 'attachment-adopt-unknown' }
      if (session.done) return { state: 'refused', code: 'attachment-adopt-closed' }
      await dropAdoptTemp(session)
      return { state: 'aborted', adoptId: session.adoptId }
    },

    async upload(input) {
      const record = records.find((entry) => entry.itemId === input.itemId)
      if (record === undefined) return { state: 'refused', code: 'attachment-unknown' }
      if (record.stage === 'uploading') return { state: 'refused', code: 'attachment-uploading' }
      if (record.stage === 'source-changed') return { state: 'refused', code: 'attachment-source-changed' }
      if (record.stage === 'sent' || record.stage === 'cancelled') return { state: 'refused', code: 'attachment-frozen' }

      const session = await deps.ensureSession(input.matterRef, input.workspaceRoot)
      if (!session.ok) return { state: 'refused', code: session.code }
      const begun = asBridgeAnswer(await deps.callBridge('attachment/upload-begin', [{
        sessionId: session.sessionId,
        name: record.name,
        bytes: record.bytes,
      }]))
      if (!begun.ok) return { state: 'refused', code: begun.code }
      const uploadId = readString(begun.result, 'uploadId')
      if (uploadId === undefined) return { state: 'refused', code: 'bridge-answer-unrecognised' }

      record.stage = 'uploading'
      record.code = null
      record.sentBytes = 0
      record.matterRef = input.matterRef
      record.sessionId = session.sessionId
      record.uploadId = uploadId

      const failRecord = (stage: AttachmentStage, code: string): AttachmentUploadOutcome => {
        record.stage = stage
        record.code = code
        record.uploadId = null
        return { state: 'refused', code }
      }

      // The commit call is armed before the first chunk so the host's consumer streams: chunks are
      // enqueued while `uploadStream` pulls, and the queue never holds more than the piece in flight.
      const commitAnswer = deps
        .callBridge('attachment/upload-commit', [{ uploadId }])
        .then(asBridgeAnswer, () => ({ ok: false as const, code: 'bridge-host-not-ready' }))
      // `cancel()` may flip the stage while the loop runs; read it through a call so the compiler
      // does not assume the assignment above is the final word.
      const stageNow = (): AttachmentStage => record.stage

      try {
        const stream = createReadStream(record.path, { highWaterMark: MAX_ATTACHMENT_CHUNK_BYTES })
        let seq = 0
        for await (const chunk of stream) {
          if (stageNow() === 'cancelled') {
            await commitAnswer
            return { state: 'refused', code: 'attachment-upload-cancelled' }
          }
          const piece = chunk as Buffer
          const nextTotal = record.sentBytes + piece.byteLength
          if (nextTotal > record.bytes) {
            // More bytes than the sealed version: the source changed mid-flight; re-pick required.
            await abortOpen(record)
            await commitAnswer
            return failRecord('source-changed', 'attachment-source-changed')
          }
          const pushed = asBridgeAnswer(await deps.callBridge('attachment/upload-chunk', [{
            uploadId,
            seq,
            data: piece.toString('base64'),
            final: nextTotal === record.bytes,
          }]))
          if (!pushed.ok) {
            await abortOpen(record)
            await commitAnswer
            if (stageNow() === 'cancelled') return { state: 'refused', code: 'attachment-upload-cancelled' }
            return failRecord('failed', pushed.code)
          }
          seq += 1
          record.sentBytes = nextTotal
        }
        if (record.sentBytes !== record.bytes) {
          // Fewer bytes than sealed: same verdict — the source no longer matches this version.
          await abortOpen(record)
          await commitAnswer
          return failRecord('source-changed', 'attachment-source-changed')
        }
      } catch {
        await abortOpen(record)
        await commitAnswer
        return failRecord('failed', 'attachment-source-unreadable')
      }

      const receipt = await commitAnswer
      if (!receipt.ok) {
        await abortOpen(record)
        if (stageNow() === 'cancelled') return { state: 'refused', code: 'attachment-upload-cancelled' }
        return failRecord('failed', receipt.code)
      }
      const receiptId = readString(receipt.result, 'receiptId')
      const file = receipt.result !== null && typeof receipt.result === 'object'
        ? (receipt.result as Record<string, unknown>).file
        : undefined
      const attachmentId = readString(file, 'attachmentId')
      const storedBytes = file !== null && typeof file === 'object' ? (file as Record<string, unknown>).bytes : undefined
      // Content-addressed integrity: the store's own id must be sha256 of exactly the sealed bytes.
      if (receiptId === undefined || attachmentId === undefined || typeof storedBytes !== 'number') {
        return failRecord('failed', 'bridge-answer-unrecognised')
      }
      const normalizedAttachmentHash = attachmentId.startsWith('sha256:') ? attachmentId.slice('sha256:'.length) : attachmentId
      if (normalizedAttachmentHash !== record.sha256 || storedBytes !== record.bytes) {
        return failRecord('source-changed', 'attachment-source-changed')
      }
      record.stage = 'stored'
      record.code = null
      record.receiptId = receiptId
      record.attachmentId = attachmentId
      record.name = readString(file, 'name') ?? record.name
      record.uploadId = null
      return { state: 'stored', item: project(record) }
    },

    async cancel(input) {
      const record = records.find((entry) => entry.itemId === input.itemId)
      if (record === undefined) return { state: 'refused', code: 'attachment-unknown' }
      if (record.stage === 'sent') return { state: 'refused', code: 'attachment-frozen' }
      record.stage = 'cancelled'
      record.code = null
      await dropRecordTemp(record)
      await abortOpen(record)
      return { state: 'cancelled', itemId: record.itemId }
    },

    snapshot(matterRef) {
      const items = records
        .filter((record) => record.matterRef === null || record.matterRef === matterRef)
        .map(project)
      return { state: 'read', items }
    },

    async thumbnail(input) {
      const record = records.find((entry) => entry.itemId === input.itemId)
      if (record === undefined) return { state: 'refused', code: 'attachment-unknown' }
      let info: ReturnType<typeof statSync>
      try {
        info = statSync(record.path)
      } catch {
        return { state: 'refused', code: 'attachment-unreadable' }
      }
      if (!info.isFile()) return { state: 'refused', code: 'attachment-unreadable' }
      if (info.size !== record.bytes) return { state: 'refused', code: 'attachment-source-changed' }
      if (info.size > MAX_THUMBNAIL_BYTES) return { state: 'refused', code: 'attachment-too-large' }
      let bytes: Buffer
      try {
        bytes = await readFile(record.path)
      } catch {
        return { state: 'refused', code: 'attachment-unreadable' }
      }
      // Same rule as the upload precheck: only the sealed version may leave main.
      if (createHash('sha256').update(bytes).digest('hex') !== record.sha256) {
        return { state: 'refused', code: 'attachment-source-changed' }
      }
      const mime = sniffImageMime(bytes)
      if (mime === undefined) return { state: 'refused', code: 'attachment-not-image' }
      return { state: 'read', item: { itemId: record.itemId, name: record.name, mime, data: bytes.toString('base64') } }
    },

    storedFor(matterRef) {
      const out: StoredAttachment[] = []
      for (const record of records) {
        if (record.stage !== 'stored' || record.matterRef !== matterRef) continue
        if (record.receiptId === null || record.attachmentId === null) continue
        out.push({ receiptId: record.receiptId, attachmentId: record.attachmentId, name: record.name, bytes: record.bytes })
      }
      return out
    },

    markSent(receiptIds, requestId) {
      const wanted = new Set(receiptIds)
      for (const record of records) {
        if (record.receiptId === null || !wanted.has(record.receiptId)) continue
        record.stage = 'sent'
        record.sentRequestId = requestId
        // The sealed bytes now live in the host's content-addressed store; the adopt temp
        // copy has no further reader.
        void dropRecordTemp(record)
      }
    },
  }
}
