import { randomUUID } from "node:crypto"
import { existsSync, readFileSync, renameSync } from "node:fs"
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
/** A2-5 (Figma 回复菜单「标为重要」): a per-matter set of flagged message keys.
 *
 * The flag is a durable user annotation, not a message rewrite: keys are composed here from a
 * typed target (`u:{requestId}` for a user row, `a:{turn}` for the assistant reply) so the
 * renderer never sends an opaque blob main cannot bound. The store is a local JSON file with
 * the same atomic-write/rollback contract as input-selections; a corrupt file is renamed aside
 * and the flags read as empty — an empty set is the truth after that reset, never a guess.
 */
import type {
  SessionMessageFlagOutcome,
  SessionMessageFlagsStatus,
} from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'

const MAX_FLAGS_PER_MATTER = 64
const MAX_REF_CHARS = 200

export type MessageFlagKind = 'user-message' | 'assistant-reply'

export interface MessageFlagsDeps {
  readonly filePath?: string
  readonly now: () => string
}

export interface MessageFlagsStore {
  readonly status: (matterRef: string) => SessionMessageFlagsStatus
  readonly set: (input: {
    readonly matterRef: string
    readonly kind: MessageFlagKind
    readonly ref: string
    readonly flagged: boolean
  }) => SessionMessageFlagOutcome
}

/** The one place a flag key is minted: `u:` user rows carry the durable requestId, `a:` replies
 *  carry the producing turn number — both bounded, both validated before they reach the file. */
export function messageFlagKey(kind: MessageFlagKind, ref: string): string | null {
  const trimmed = ref.trim()
  if (trimmed === '' || trimmed.length > MAX_REF_CHARS) return null
  if (kind === 'user-message') {
    // requestIds are opaque to main; printable, non-empty, bounded is the honest check.
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null
    return `u:${trimmed}`
  }
  if (!/^\d{1,10}$/.test(trimmed)) return null
  return `a:${trimmed}`
}

export function createMessageFlags(deps: MessageFlagsDeps): MessageFlagsStore {
  const flags = new Map<string, string[]>()
  if (deps.filePath !== undefined && existsSync(deps.filePath)) {
    try {
      const raw = readFileSync(deps.filePath)
      const text = raw.toString('utf8')
      if (Buffer.from(text, 'utf8').equals(raw)) {
        const parsed: unknown = JSON.parse(text)
        if (isRecord(parsed) && isRecord(parsed.flags)) {
          for (const [mRef, list] of Object.entries(parsed.flags)) {
            if (Array.isArray(list)) {
              flags.set(mRef, list.filter((x): x is string => typeof x === 'string' && x.length <= MAX_REF_CHARS + 2).slice(0, MAX_FLAGS_PER_MATTER))
            }
          }
        }
      }
    } catch {
      try { renameSync(deps.filePath, `${deps.filePath}.corrupt-${randomUUID()}`) } catch {}
    }
  }
  const persist = (): boolean => {
    if (deps.filePath === undefined) return true
    try {
      const obj: Record<string, string[]> = {}
      for (const [k, v] of flags.entries()) obj[k] = v
      return writeAtomicJson0600(deps.filePath, { schemaVersion: 1, flags: obj }).ok
    } catch {
      return false
    }
  }

  const listOf = (matterRef: string): readonly string[] => flags.get(matterRef) ?? []

  return {
    status(matterRef) {
      return { state: 'read', flags: [...listOf(matterRef)], code: null, at: deps.now() }
    },

    set(input) {
      const key = messageFlagKey(input.kind, input.ref)
      if (key === null) return { state: 'refused', code: 'message-flag-target-invalid' }
      const list = [...listOf(input.matterRef)]
      const has = list.includes(key)
      if (input.flagged === has) return { state: 'unchanged', flags: list }
      const next = input.flagged ? [...list, key] : list.filter((entry) => entry !== key)
      if (input.flagged && next.length > MAX_FLAGS_PER_MATTER) {
        return { state: 'refused', code: 'message-flag-limit-reached' }
      }
      const prev = flags.get(input.matterRef)
      flags.set(input.matterRef, next)
      if (!persist()) {
        if (prev === undefined) flags.delete(input.matterRef)
        else flags.set(input.matterRef, prev)
        return { state: 'refused', code: 'persistence-unavailable' }
      }
      return { state: input.flagged ? 'flagged' : 'unflagged', flags: next }
    },
  }
}
