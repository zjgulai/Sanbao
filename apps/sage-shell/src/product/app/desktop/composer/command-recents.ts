/** W2 (2026-11-20): the command palette's recently-chosen pages, persisted in the session
 *  window bag alongside the other renderer-local preferences. `rankCommands` already knows how
 *  to boost a `recent` id list — this module only owns the bounded read/write of that list.
 *  Session scope is deliberate: Blender's recents are per-workspace-session, and a page you
 *  jumped to yesterday is not evidence you want it first today. */
import { readSessionWindowBag, writeSessionWindowBag } from '../session/session-window-bag.js'

const BAG_KEY = 'sageCommandRecents'
const MAX_RECENTS = 8

function isIdList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string' && entry !== '')
}

export function readCommandRecents(): readonly string[] {
  const raw = readSessionWindowBag()[BAG_KEY]
  return isIdList(raw) ? raw.slice(-MAX_RECENTS) : []
}

/** Records one pick: dedup, then append so the LAST element is the newest (rankCommands reads
 *  `lastIndexOf`, which is exactly that contract). Over the bound, the oldest drops off. */
export function recordCommandPick(id: string): void {
  if (id === '') return
  const next = [...readCommandRecents().filter((entry) => entry !== id), id].slice(-MAX_RECENTS)
  writeSessionWindowBag({ [BAG_KEY]: next })
}
