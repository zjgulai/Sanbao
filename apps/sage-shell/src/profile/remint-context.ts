/** ADR-0518: the sealed remint-context receipt row.
 *
 *  `remint-context.json` lives inside a remint generation's own receipt: it binds the
 *  generation to the `cordis.local.patch.yml` digest its compatibility overlay was minted
 *  against, plus the first non-remint ancestor (`baseGeneration`) a shipped-template move is
 *  detected against. The reader applies the same two-level seal as the overlay loader —
 *  manifest bytes must hash to the observed pointer seal, the receipt row must hash to the
 *  file bytes — so pairing and reconciliation never trust unverifiable lineage.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { PROFILE_MANIFEST_FILE, type ActiveProfile, type SagePaths } from './paths.js'
import { isRecord } from '../base/record.js'
import { sha256Hex } from './digest.js'

/** The sealed receipt row binding a remint generation to the patch bytes it covers. */
export const REMINT_CONTEXT_FILE = 'remint-context.json'

export interface RemintContext {
  readonly schemaVersion: 1
  /** sha256 hex of the patch bytes at mint time, or the literal 'absent'. */
  readonly localPatchSha256: string
  /** The non-remint generation this chain is based on (the shipped template generation at
   *  first remint). Boot compares it against the current template manifest: a move means a
   *  new DMG release and the chain must ride the normal upgrade path once. */
  readonly baseGeneration: string
}

export type RemintContextRead =
  | { readonly state: 'none' }
  | { readonly state: 'read'; readonly context: RemintContext }
  | { readonly state: 'broken'; readonly reason: string }


export function readRemintContext(input: {
  readonly paths: SagePaths
  readonly profile: ActiveProfile
  readonly readFileBytes?: (absolutePath: string) => Buffer
}): RemintContextRead {
  const readFileBytes = input.readFileBytes ?? ((absolutePath: string) => readFileSync(absolutePath))
  const profileDir = input.profile.profileDir
  let manifestBytes: Buffer
  try {
    manifestBytes = readFileBytes(join(profileDir, PROFILE_MANIFEST_FILE))
  } catch {
    return { state: 'broken', reason: 'generation receipt is unreadable' }
  }
  if (sha256Hex(manifestBytes) !== input.profile.manifestSha256) {
    return { state: 'broken', reason: 'generation receipt no longer matches the observed seal' }
  }
  let receipt: unknown
  try {
    receipt = JSON.parse(manifestBytes.toString('utf8'))
  } catch {
    return { state: 'broken', reason: 'generation receipt is unparseable' }
  }
  const files = isRecord(receipt) ? receipt.files : undefined
  if (!Array.isArray(files)) return { state: 'broken', reason: 'generation receipt carries no file list' }
  const row = files.find((item) => isRecord(item) && item.path === REMINT_CONTEXT_FILE)
  if (row === undefined) return { state: 'none' }
  if (!isRecord(row) || typeof row.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(row.sha256)) {
    return { state: 'broken', reason: 'remint context receipt row is malformed' }
  }
  let contextBytes: Buffer
  try {
    contextBytes = readFileBytes(join(profileDir, REMINT_CONTEXT_FILE))
  } catch {
    return { state: 'broken', reason: 'receipt lists the remint context but the file is unreadable' }
  }
  if (sha256Hex(contextBytes) !== row.sha256) {
    return { state: 'broken', reason: 'remint context bytes no longer match the receipt seal' }
  }
  let value: unknown
  try {
    value = JSON.parse(contextBytes.toString('utf8'))
  } catch {
    return { state: 'broken', reason: 'remint context is not valid JSON' }
  }
  if (!isRecord(value) || value.schemaVersion !== 1
    || typeof value.localPatchSha256 !== 'string'
    || typeof value.baseGeneration !== 'string' || value.baseGeneration === '') {
    return { state: 'broken', reason: 'remint context has an unsupported shape' }
  }
  return {
    state: 'read',
    context: { schemaVersion: 1, localPatchSha256: value.localPatchSha256, baseGeneration: value.baseGeneration },
  }
}
