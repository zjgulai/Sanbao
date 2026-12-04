import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import { identityRefusal } from '../client/client-request.js'
import { nonEmpty } from '../../../../base/non-empty.js'
/**
 * The attachment family's pick act: `POST /.sage/attachments/pick`.
 *
 * Backend facts this client is written against (read at the cited lines, not assumed):
 *
 * 1. The route's request grammar is exactly `{}` — `route-skeleton.ts` `parseAttachmentRequest`
 *    rejects any extra member with 400 `invalid-attachment-request` (route-skeleton.ts:1500-1503,
 *    583-585). So the `workspaceRoot` / `matterRef` pair below is deliberately NOT sent. It is
 *    validated locally against the upload grammar (route-skeleton.ts:1505-1506) because those
 *    candidate rows can only ever be uploaded with that exact pair; an invalid pair would open a
 *    dialog whose result can never leave `candidate`.
 * 2. The provider is real: `main/index.ts:747` injects `attachmentsPick: () => attachments.pick()`,
 *    and `main/session/attachments.ts:140-200` awaits `pickFiles`, wired at `main/index.ts:550-553` to
 *    `dialog.showOpenDialog` — wall-clock owned by the person at the modal, not by the service.
 * 3. The route authority matrix classifies pick `protected-effect` but records
 *    `{status:'violation', mode:'direct-provider-bypass'}` (route-authority-matrix.json:1301-1323):
 *    `composition.ts:1328-1334` calls the provider directly and never runs
 *    `admitSessionCoreProtectedEffect`, unlike upload and cancel (composition.ts:1335-1360). Only
 *    the main-level identity freshness gate stands in front (main/index.ts:1616-1625).
 *
 * Consequence for the four honest ends. All business answers arrive as HTTP 200: `picked`,
 * `cancelled` and `refused` are the service's own states (contracts.ts `AttachmentPickOutcome`,
 * 1690-1694). `cancelled` is the dialog's fact — not a failure and not an empty pick. Anything
 * else — a 5xx, an unreadable body, a malformed `picked` row, or this client's own abort — must be
 * `unknown`: aborting the fetch does not close `showOpenDialog` and does not undo the records
 * `attachments.pick()` already sealed, so claiming a refusal would be a lie about an effect that
 * may have happened. Only the identity gate's `{code, stage:'identity'}` (no `state`; it returns
 * before dispatch, so the handler provably never ran), the route's own `{state:'refused', code}`,
 * and a local syntax failure are determinate refusals.
 */

/** The pick dialog is human-paced. The shared 5 s bound (`product/contracts.ts:30`) would abort
 *  while an ordinary user is still browsing, and the abort cannot close the native modal — the
 *  result would be a false `unknown` for the most common case. 120 s still bounds a wedged main
 *  while leaving every deliberate selection well inside the window. No other route in this desktop
 *  family awaits a human, which is why this one does not use `SAGE_REQUEST_TIMEOUT_MS`. */
export const ATTACHMENT_PICK_TIMEOUT_MS = 120_000

/** The seven stages main can project (`contracts.ts` `AttachmentStage`, 1671). */
export type DesktopAttachmentStage =
  | 'candidate'
  | 'uploading'
  | 'stored'
  | 'sent'
  | 'failed'
  | 'source-changed'
  | 'cancelled'

/** One candidate row (`contracts.ts` `AttachmentItem`, 1673-1683). Display name only — the
 *  machine path never crosses this projection. */
export interface DesktopAttachmentItem {
  readonly itemId: string
  readonly name: string
  readonly bytes: number
  readonly stage: DesktopAttachmentStage
  /** Bytes handed to the host so far while `uploading`, else null. */
  readonly sentBytes: number | null
  /** The refusal code of a failed / source-changed item; null otherwise. */
  readonly code: string | null
}

/** One file the pick saw but did not accept, with the service's own reason. */
export interface DesktopAttachmentPickRefusal {
  readonly name: string
  readonly code: string
}

/**
 * The four honest ends. `picked` with zero items and a non-empty `refused` is a determinate
 * "nothing was accepted" — never draw it as "the user picked nothing". Both lists empty is the
 * dialog's own empty selection, which is still `picked`, not `cancelled`. `unknown` means
 * candidates may exist in main; the caller must re-read the state projection instead of assuming
 * no effect.
 */
export type DesktopAttachmentPickOutcome =
  | {
      readonly kind: 'picked'
      readonly items: readonly DesktopAttachmentItem[]
      readonly refused: readonly DesktopAttachmentPickRefusal[]
    }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

const PATHS = {
  pick: '/.sage/attachments/pick',
  upload: '/.sage/attachments/upload',
  cancel: '/.sage/attachments/cancel',
  adopt: '/.sage/attachments/adopt',
  thumbnail: '/.sage/attachments/thumbnail',
} as const

const INVALID_REQUEST = 'invalid-attachment-request'
/** Only used when a `{state:'refused'}` body carries no code at all; the service's code wins. */
const UNRECOGNISED = 'attachment-pick-result-unrecognised'

/** The upload parser's bounds (route-skeleton.ts:1505-1506). Pick itself carries no fields; the
 *  pair is validated here because it is what the follow-up upload will carry. */
const MAX_WORKSPACE_ROOT_LENGTH = 4096
const MAX_MATTER_REF_LENGTH = 256

/** Transport-level verdicts that arrive before the provider runs, so they stay determinate. */
const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: INVALID_REQUEST,
  403: 'caller-denied',
  405: 'method-not-allowed',
  413: 'request-too-large',
  415: 'content-type-rejected',
}

const STAGES: readonly string[] = [
  'candidate', 'uploading', 'stored', 'sent', 'failed', 'source-changed', 'cancelled',
]

/** The projection-read admission's typed denials (`route-skeleton.ts:142-165`). This route does
 *  not wrap `runProjectionRead` today; the shape is accepted only in its exact form because the
 *  service defines that form as a pre-provider verdict (`runProjectionRead`, route-skeleton.ts:170-186). */
const PROJECTION_REFUSAL_CODES: Readonly<Record<string, string>> = {
  unavailable: 'projection-read-unavailable',
  denied: 'projection-read-denied',
  stale: 'projection-read-stale',
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

function countOrNull(value: unknown): number | null | undefined {
  if (value === null) return null
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function strOrNull(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

/**
 * The identity freshness gate answers before the provider runs, with a body that has no `state`
 * field at all (main/index.ts:1619-1624). It is a determinate refusal: the handler never ran, so
 * nothing was picked. Mapping it to `unknown` would tell the user the dialog may have opened when
 * it provably did not.
 */
function projectionRefusal(value: Record<string, unknown>): string | null {
  const expected = typeof value.state === 'string' ? PROJECTION_REFUSAL_CODES[value.state] : undefined
  if (expected === undefined || value.code !== expected) return null
  if (!nonEmpty(value.stage) || typeof value.retryable !== 'boolean' || !nonEmpty(value.correlation)) return null
  return expected
}

function parseItem(value: unknown): DesktopAttachmentItem | null {
  if (!isRecord(value) || !nonEmpty(value.itemId)) return null
  if (typeof value.name !== 'string') return null
  const bytes = count(value.bytes)
  if (bytes === null) return null
  if (typeof value.stage !== 'string' || !STAGES.includes(value.stage)) return null
  const sentBytes = countOrNull(value.sentBytes)
  if (sentBytes === undefined) return null
  const code = strOrNull(value.code)
  if (code === undefined || (code !== null && code === '')) return null
  return {
    itemId: value.itemId,
    name: value.name,
    bytes,
    stage: value.stage as DesktopAttachmentStage,
    sentBytes,
    code,
  }
}

function parseRefusal(value: unknown): DesktopAttachmentPickRefusal | null {
  if (!isRecord(value) || typeof value.name !== 'string' || !nonEmpty(value.code)) return null
  return { name: value.name, code: value.code }
}

/** Validate the answer field by field. A `picked` body with a malformed row is `unknown`, never
 *  `refused`: this is a protected effect and main may already have sealed the candidates it
 *  cannot describe to us. `{state:'refused'}` is the service's own verdict — it keeps the
 *  service's code, or a fixed local code when the service omitted one. */
export function classifyAttachmentPickOutcome(input: unknown): DesktopAttachmentPickOutcome {
  if (!isRecord(input)) return { kind: 'unknown' }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  const projection = projectionRefusal(input)
  if (projection !== null) return { kind: 'refused', code: projection }
  if (input.state === 'cancelled') return { kind: 'cancelled' }
  if (input.state === 'refused') {
    return { kind: 'refused', code: nonEmpty(input.code) ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'picked' || !Array.isArray(input.items) || !Array.isArray(input.refused)) {
    return { kind: 'unknown' }
  }
  const items: DesktopAttachmentItem[] = []
  for (const candidate of input.items) {
    const item = parseItem(candidate)
    if (item === null) return { kind: 'unknown' }
    items.push(item)
  }
  const refused: DesktopAttachmentPickRefusal[] = []
  for (const candidate of input.refused) {
    const entry = parseRefusal(candidate)
    if (entry === null) return { kind: 'unknown' }
    refused.push(entry)
  }
  return { kind: 'picked', items, refused }
}

/**
 * Open the native picker for the given matter context.
 *
 * `workspaceRoot` and `matterRef` are the pair the follow-up upload needs; they are validated
 * here with the upload route's own bounds and then intentionally not transmitted, because the pick
 * route's body must be exactly `{}` (see the header). An invalid pair refuses locally so no dialog
 * is opened for a pick that could never be stored.
 */
export async function pickDesktopAttachments(
  workspaceRoot: string,
  matterRef: string,
): Promise<DesktopAttachmentPickOutcome> {
  if (workspaceRoot === '' || workspaceRoot.length > MAX_WORKSPACE_ROOT_LENGTH) {
    return { kind: 'refused', code: INVALID_REQUEST }
  }
  if (matterRef === '' || matterRef.length > MAX_MATTER_REF_LENGTH) {
    return { kind: 'refused', code: INVALID_REQUEST }
  }
  try {
    const response = await fetch(PATHS.pick, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
      cache: 'no-store',
      signal: AbortSignal.timeout(ATTACHMENT_PICK_TIMEOUT_MS),
    })
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    // Any other non-2xx (notably 5xx) may have happened after the dialog ran: indeterminate.
    if (!response.ok) return { kind: 'unknown' }
    return classifyAttachmentPickOutcome(await response.json())
  } catch {
    return { kind: 'unknown' }
  }
}

export interface DesktopAttachmentStatus {
  readonly state: 'read' | 'unavailable'
  readonly items: readonly DesktopAttachmentItem[]
}

export type DesktopAttachmentUploadOutcome =
  | { readonly kind: 'stored'; readonly item: DesktopAttachmentItem }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export type DesktopAttachmentCancelOutcome =
  | { readonly kind: 'cancelled'; readonly itemId: string }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export function parseDesktopAttachmentStatus(input: unknown): DesktopAttachmentStatus | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (!Array.isArray(input.items)) return null
  const items: DesktopAttachmentItem[] = []
  for (const candidate of input.items) {
    const item = parseItem(candidate)
    if (item === null) return null
    items.push(item)
  }
  return { state: input.state, items }
}

export function classifyAttachmentUploadOutcome(input: unknown): DesktopAttachmentUploadOutcome {
  if (!isRecord(input)) return { kind: 'unknown' }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  const projection = projectionRefusal(input)
  if (projection !== null) return { kind: 'refused', code: projection }
  if (input.state === 'refused') {
    if (input.code === 'protected-effect-outcome-unknown') return { kind: 'unknown' }
    return { kind: 'refused', code: nonEmpty(input.code) ? input.code : 'attachment-upload-result-unrecognised' }
  }
  if (input.state !== 'stored') return { kind: 'unknown' }
  const item = parseItem(input.item)
  if (item === null) return { kind: 'unknown' }
  return { kind: 'stored', item }
}

export function classifyAttachmentCancelOutcome(input: unknown): DesktopAttachmentCancelOutcome {
  if (!isRecord(input)) return { kind: 'unknown' }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  const projection = projectionRefusal(input)
  if (projection !== null) return { kind: 'refused', code: projection }
  if (input.state === 'refused') {
    return { kind: 'refused', code: nonEmpty(input.code) ? input.code : 'attachment-cancel-result-unrecognised' }
  }
  if (input.state !== 'cancelled' || !nonEmpty(input.itemId)) return { kind: 'unknown' }
  return { kind: 'cancelled', itemId: input.itemId }
}

export async function uploadDesktopAttachment(
  itemId: string,
  matterRef: string,
  workspaceRoot: string,
): Promise<DesktopAttachmentUploadOutcome> {
  if (!nonEmpty(itemId) || itemId.length > MAX_MATTER_REF_LENGTH
    || !nonEmpty(matterRef) || matterRef.length > MAX_MATTER_REF_LENGTH
    || !nonEmpty(workspaceRoot) || workspaceRoot.length > MAX_WORKSPACE_ROOT_LENGTH) {
    return { kind: 'refused', code: INVALID_REQUEST }
  }
  try {
    const response = await fetch(PATHS.upload, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ itemId, matterRef, workspaceRoot }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!response.ok) return { kind: 'unknown' }
    return classifyAttachmentUploadOutcome(await response.json())
  } catch {
    return { kind: 'unknown' }
  }
}

export async function cancelDesktopAttachment(itemId: string): Promise<DesktopAttachmentCancelOutcome> {
  if (!nonEmpty(itemId) || itemId.length > MAX_MATTER_REF_LENGTH) {
    return { kind: 'refused', code: INVALID_REQUEST }
  }
  try {
    const response = await fetch(PATHS.cancel, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ itemId }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!response.ok) return { kind: 'unknown' }
    return classifyAttachmentCancelOutcome(await response.json())
  } catch {
    return { kind: 'unknown' }
  }
}

/* ------------------------------------------------------------------ *
 * Composer drop/paste adopt: `POST /.sage/attachments/adopt`.
 *
 * The sandboxed renderer never sees a machine path for a dropped or pasted file — only bytes.
 * The route's open/chunk/abort grammar mirrors `attachment/upload-chunk` on the host side: `open`
 * reserves a main-owned temp file, ordered base64 chunks fill it, and the `final` chunk seals it
 * into the same `candidate` record `pick` produces. Nothing uploads until the separate upload act.
 *
 * Honest ends: `refused` is determinate (the service's own code, a transport verdict that precedes
 * the provider, or a local syntax failure). `unknown` means main may hold partial bytes — this
 * client then sends a best-effort `abort` and reports `unknown` so the caller re-reads the status
 * projection instead of assuming the adopt left no trace.
 * ------------------------------------------------------------------ */

/** One adopt chunk on the wire: 128 KiB raw → ~171 KiB base64, inside the route's 256 KiB body cap. */
const ADOPT_CHUNK_BYTES = 128 * 1024
const MAX_ADOPT_NAME_LENGTH = 255
const MAX_ADOPT_FILE_BYTES = 64 * 1024 * 1024

/** The slice shape both `File` and `Blob` satisfy; tests pass a plain object. */
export interface DesktopAdoptableBlob {
  readonly name: string
  readonly size: number
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> }
}

export type DesktopAttachmentAdoptFileOutcome =
  | { readonly kind: 'adopted'; readonly item: DesktopAttachmentItem }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.byteLength; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

async function postAdopt(body: Record<string, unknown>): Promise<unknown | null> {
  const response = await fetch(PATHS.adopt, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
  })
  const transportRefusal = TRANSPORT_REFUSALS[response.status]
  if (transportRefusal !== undefined) return { __transportRefusal: transportRefusal }
  if (!response.ok) return null
  return response.json()
}

function adoptRefusalOf(value: unknown): string | null {
  if (!isRecord(value)) return null
  const identity = identityRefusal(value)
  if (identity !== null) return identity
  const projection = projectionRefusal(value)
  if (projection !== null) return projection
  if (value.state === 'refused') return nonEmpty(value.code) ? value.code : 'attachment-adopt-result-unrecognised'
  return null
}

/** Best-effort discard of an in-flight adopt; failures leave a temp file the next launch sweeps. */
async function abortAdoptQuietly(adoptId: string): Promise<void> {
  try {
    await fetch(PATHS.adopt, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'abort', adoptId }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
  } catch {
    // The sweep at store construction owns leftovers; nothing else to do here.
  }
}

/**
 * Adopt one dropped/pasted blob into a run-local attachment candidate.
 *
 * Local pre-validation mirrors the service bounds so an obviously invalid file never opens a
 * session; the service re-checks everything at its own boundary. `size === 0` is refused locally —
 * an empty paste carries no content and the store would seal zero bytes.
 */
export async function adoptDesktopAttachmentBlob(
  blob: DesktopAdoptableBlob,
): Promise<DesktopAttachmentAdoptFileOutcome> {
  const name = blob.name
  if (typeof name !== 'string' || name === '' || name.length > MAX_ADOPT_NAME_LENGTH || name.includes('\u0000')) {
    return { kind: 'refused', code: 'attachment-name-invalid' }
  }
  if (!Number.isSafeInteger(blob.size) || blob.size < 0 || blob.size > MAX_ADOPT_FILE_BYTES) {
    return { kind: 'refused', code: 'attachment-too-large' }
  }
  if (blob.size === 0) return { kind: 'refused', code: 'attachment-empty' }
  let opened: unknown
  try {
    opened = await postAdopt({ action: 'open', name, bytes: blob.size })
  } catch {
    return { kind: 'unknown' }
  }
  if (opened === null) return { kind: 'unknown' }
  const transport = isRecord(opened) ? opened.__transportRefusal : undefined
  if (typeof transport === 'string') return { kind: 'refused', code: transport }
  const adoptRefusal = adoptRefusalOf(opened)
  if (adoptRefusal !== null) return { kind: 'refused', code: adoptRefusal }
  if (!isRecord(opened) || opened.state !== 'opened' || !nonEmpty(opened.adoptId)) {
    return { kind: 'unknown' }
  }
  const adoptId = opened.adoptId

  let seq = 0
  for (let offset = 0; offset < blob.size; offset += ADOPT_CHUNK_BYTES) {
    const end = Math.min(offset + ADOPT_CHUNK_BYTES, blob.size)
    let data: string
    try {
      const buffer = await blob.slice(offset, end).arrayBuffer()
      data = bytesToBase64(new Uint8Array(buffer))
    } catch {
      await abortAdoptQuietly(adoptId)
      return { kind: 'unknown' }
    }
    let chunked: unknown
    try {
      chunked = await postAdopt({
        action: 'chunk', adoptId, seq, data, final: end === blob.size,
      })
    } catch {
      await abortAdoptQuietly(adoptId)
      return { kind: 'unknown' }
    }
    if (chunked === null) {
      await abortAdoptQuietly(adoptId)
      return { kind: 'unknown' }
    }
    const chunkTransport = isRecord(chunked) ? chunked.__transportRefusal : undefined
    if (typeof chunkTransport === 'string') {
      await abortAdoptQuietly(adoptId)
      return { kind: 'refused', code: chunkTransport }
    }
    const chunkRefusal = adoptRefusalOf(chunked)
    if (chunkRefusal !== null) {
      await abortAdoptQuietly(adoptId)
      return { kind: 'refused', code: chunkRefusal }
    }
    if (!isRecord(chunked)) {
      await abortAdoptQuietly(adoptId)
      return { kind: 'unknown' }
    }
    if (chunked.state === 'chunked' && end !== blob.size) {
      seq += 1
      continue
    }
    if (chunked.state === 'adopted') {
      const item = parseItem(chunked.item)
      return item === null ? { kind: 'unknown' } : { kind: 'adopted', item }
    }
    await abortAdoptQuietly(adoptId)
    return { kind: 'unknown' }
  }
  // blob.size > 0 was enforced above, so the loop always issued at least one chunk; reaching
  // here means every response was 'chunked' with final never sent — a protocol desync.
  await abortAdoptQuietly(adoptId)
  return { kind: 'unknown' }
}

/* ------------------------------------------------------------------ *
 * 资料 rail thumbnail: `GET /.sage/attachments/thumbnail?itemId=…`.
 *
 * A device-local read through the local-system admission (route-skeleton.ts:992-1001,
 * local-system-runners.ts `createAttachmentThumbnailRunner`): main re-verifies the sealed
 * sha256 and sniffs the image type from magic bytes, so this client never infers a MIME from
 * the display name and never sees the machine path. `data` is canonical base64 of the sealed
 * bytes — it becomes a `data:` URL verbatim.
 *
 * Honest ends: `refused` carries the store's own named verdict (`attachment-not-image`,
 * `attachment-source-changed`, `attachment-too-large`, `attachment-unreadable`,
 * `attachment-unknown`) — the item exists but has no serveable preview. `unavailable` is the
 * admission's retryable denial (`attachment-thumbnail-unavailable`): main could not vouch the
 * read at all. `unknown` covers malformed bodies and transport failure; the caller renders it
 * as "no preview", never as an empty or failed image.
 * ------------------------------------------------------------------ */

/** The route's own itemId bound (route-skeleton.ts:997). */
const MAX_THUMBNAIL_ITEM_ID_LENGTH = 160

/** One sealed image thumbnail as main serves it (`contracts.ts` `AttachmentThumbnailItem`). */
export interface DesktopAttachmentThumbnailItem {
  readonly itemId: string
  readonly name: string
  readonly mime: string
  readonly data: string
}

export type DesktopAttachmentThumbnailOutcome =
  | { readonly kind: 'read', readonly item: DesktopAttachmentThumbnailItem }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'refused', readonly code: string }
  | { readonly kind: 'unknown' }

/** The admission's typed denial arrives with no `state` field, like the identity gate. */
function localSystemRefusal(value: Record<string, unknown>): string | null {
  return value.stage === 'local-system' && nonEmpty(value.code) ? value.code : null
}

export function classifyAttachmentThumbnailOutcome(input: unknown): DesktopAttachmentThumbnailOutcome {
  if (!isRecord(input)) return { kind: 'unknown' }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (localSystemRefusal(input) !== null) return { kind: 'unavailable' }
  if (input.state === 'refused') {
    return { kind: 'refused', code: nonEmpty(input.code) ? input.code : 'attachment-thumbnail-result-unrecognised' }
  }
  if (input.state !== 'read' || !isRecord(input.item)) return { kind: 'unknown' }
  const item = input.item
  if (!nonEmpty(item.itemId) || typeof item.name !== 'string'
    || typeof item.mime !== 'string' || !item.mime.startsWith('image/')
    || !nonEmpty(item.data)) {
    return { kind: 'unknown' }
  }
  return { kind: 'read', item: { itemId: item.itemId, name: item.name, mime: item.mime, data: item.data } }
}

/** Fetch one run-local item's sealed image thumbnail. Non-2xx transports refuse; a malformed
 *  body is `unknown` — never an empty preview drawn as a read. */
export async function fetchDesktopAttachmentThumbnail(
  itemId: string,
): Promise<DesktopAttachmentThumbnailOutcome> {
  if (!nonEmpty(itemId) || itemId.length > MAX_THUMBNAIL_ITEM_ID_LENGTH) {
    return { kind: 'refused', code: INVALID_REQUEST }
  }
  try {
    const response = await fetch(`${PATHS.thumbnail}?itemId=${encodeURIComponent(itemId)}`, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!response.ok) return { kind: 'unknown' }
    return classifyAttachmentThumbnailOutcome(await response.json())
  } catch {
    return { kind: 'unknown' }
  }
}
