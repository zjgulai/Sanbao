import { readJsonObjectWithCorruptBackup, writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'
/** Ticket 038 (US-189~191): the input-area skill & plugin selectors.
 *
 * The rules the ticket names:
 *
 * - **Both lists are read-only projections of what is actually mounted.** Skills come from the
 *   base's own registry (`ctx.skills.snapshot` through the bridge) with its discovery-completeness
 *   flag; plugins come from the same composed runtime inventory the rear readout prints. Nothing
 *   here writes enablement state, and an incomplete observation is never shown as "gone".
 * - **A selection is a per-request reference.** It is validated against the CURRENT projection
 *   (user-invocable skill / mounted plugin), held per matter, carried with the next send as a
 *   bounded `[/skill:name]`-style prefix, and consumed by that request (`consume`) — a refused
 *   send keeps it so the user can retry; selections for one matter never bleed into another.
 * - **Unavailable-first.** Before any read, nothing is selectable (`selection-skills-unread` /
 *   `selection-plugins-unread`); a provider that is absent answers a named `unavailable`, never an
 *   empty catalog.
 */
import type {
  InputPluginView,
  InputSelectedView,
  InputSelectionKind,
  InputSelectionOutcome,
  InputSelectionsStatus,
  InputSkillView,
} from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import type { SessionContextBindingsStore } from './context-bindings-store.js'

const MAX_SKILLS = 500
/** WP15.9 / v0.4.4: the host snapshot stays bounded at `MAX_SKILLS`, while the repository-authored
 *  preset and installed local roster has its own ceiling so neither preset nor user skills clip. */
const MAX_LOCAL_SKILLS = 1200
const HAN_RE = /[\u4e00-\u9fff]/u
const MAX_PLUGINS = 32
const MAX_SELECTED = 4
const MAX_REF_CHARS = 128

export interface InputSelectionsDeps {
  readonly filePath?: string
  readonly callBridge: BridgeCaller
  readonly now: () => string
  /** The composed runtime inventory's component rows — the SAME projection the readout prints. */
  readonly plugins: () => { readonly state: 'read', readonly rows: readonly InputPluginView[] } | { readonly state: 'unavailable', readonly code: string }
  readonly localSkills?: () => readonly InputSkillView[]
  readonly contextBindings?: SessionContextBindingsStore
  readonly knowledgeBases?: () => { readonly state: 'read', readonly baseIds: readonly string[] } | { readonly state: 'unavailable', readonly code: string }
  readonly isExpertDefaultKnowledgeBase?: (matterRef: string, baseId: string) => boolean
}

export interface InputSelectionsStore {
  readonly read: (input: { readonly matterRef: string }) => Promise<InputSelectionsStatus>
  readonly select: (input: { readonly matterRef: string, readonly kind: InputSelectionKind, readonly ref: string }) => InputSelectionOutcome
  readonly clear: (input: { readonly matterRef: string, readonly kind: InputSelectionKind, readonly ref?: string }) => InputSelectionOutcome
  /** The prefix a send must carry for this matter (`''` when nothing is selected). */
  readonly carryPrefix: (matterRef: string) => string
  /** The request consumed the selections (accepted/deferred); a refused send keeps them. */
  readonly consume: (matterRef: string) => void
  readonly selectedOf: (matterRef: string) => readonly InputSelectedView[]
  readonly selectedKnowledgeBasesOf: (matterRef: string) => readonly string[]
}

function boundedText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed
}

export function createInputSelections(deps: InputSelectionsDeps): InputSelectionsStore {
  /** The last successfully read skills catalog (global — skills are not matter-scoped). */
  let skills: readonly InputSkillView[] = []
  let skillsRead = false
  let skillsNote: string | null = null
  let skillsCode: string | null = null
  const pending = new Map<string, InputSelectedView[]>()
  const persisted = readJsonObjectWithCorruptBackup(deps.filePath)
  if (persisted !== null && isRecord(persisted.pending)) {
    for (const [mRef, list] of Object.entries(persisted.pending)) {
      if (Array.isArray(list)) {
        pending.set(mRef, list.filter((x): x is InputSelectedView => isRecord(x) && (x.kind === 'skill' || x.kind === 'plugin') && typeof x.ref === 'string'))
      }
    }
  }
  const persist = (): boolean => {
    if (deps.filePath === undefined) return true
    try {
      const obj: Record<string, InputSelectedView[]> = {}
      for (const [k, v] of pending.entries()) obj[k] = v
      return writeAtomicJson0600(deps.filePath, { schemaVersion: 1, pending: obj }).ok
    } catch {
      return false
    }
  }

  const selectedOf = (matterRef: string): readonly InputSelectedView[] => pending.get(matterRef) ?? []
  const selectedKnowledgeBasesOf = (matterRef: string): readonly string[] =>
    deps.contextBindings?.get(matterRef)?.selectedBaseIds ?? []

  const mergedSkills = (): readonly InputSkillView[] => {
    const locals = deps.localSkills?.() ?? []
    if (locals.length === 0) return skills
    const localByName = new Map<string, InputSkillView>()
    for (const local of locals) {
      if (!localByName.has(local.name)) localByName.set(local.name, local)
    }
    const hostMerged = skills.map((host) => {
      const localDisplay = boundedText(localByName.get(host.name)?.displayName, MAX_REF_CHARS)
      const hostDisplay = boundedText(host.displayName, MAX_REF_CHARS)
      if (localDisplay === null || (hostDisplay !== null && (HAN_RE.test(hostDisplay) || !HAN_RE.test(localDisplay)))) {
        return host
      }
      return { ...host, displayName: localDisplay }
    })
    const seen = new Set(skills.map((s) => s.name))
    // Host rows keep their own 500-row bound; the preset/local roster is appended without
    // borrowing that bound (WP15.9 / v0.4.4). Each side is bounded, so the wire stays finite.
    return [...hostMerged, ...locals.filter((l) => !seen.has(l.name)).slice(0, MAX_LOCAL_SKILLS)]
  }

  const snapshotOf = (matterRef: string, pluginView: ReturnType<InputSelectionsDeps['plugins']>): InputSelectionsStatus => {
    const allSkills = mergedSkills()
    const ready = skillsRead || allSkills.length > 0
    const contextBinding = deps.contextBindings?.get(matterRef) ?? null
    return {
    state: ready ? 'read' : 'unavailable',
    skills: allSkills,
    skillsNote,
    plugins: pluginView.state === 'read' ? pluginView.rows.slice(0, MAX_PLUGINS) : [],
    pluginsNote: pluginView.state === 'read' ? null : '未核验：挂载清单不可读（不以空列表冒充，也不说成已停用）。',
    selected: selectedOf(matterRef),
    ...(contextBinding !== null && contextBinding.selectedBaseIds.length > 0
      ? { selectedKnowledgeBaseIds: contextBinding.selectedBaseIds }
      : {}),
    ...(contextBinding !== null && contextBinding.excludedBaseIds.length > 0
      ? { excludedKnowledgeBaseIds: contextBinding.excludedBaseIds }
      : {}),
    ...(contextBinding !== null && contextBinding.activePresetId !== null
      ? { activePresetId: contextBinding.activePresetId }
      : {}),
    code: ready ? null : (skillsCode ?? (pluginView.state === 'unavailable' ? pluginView.code : null)),
    at: deps.now(),
  }}

  return {
    async read(input) {
      let code: string | null = null
      try {
        const answer = await deps.callBridge('skills/snapshot', [])
        const record = isRecord(answer) ? answer : null
        if (record !== null && record.ok === true && isRecord(record.result) && Array.isArray(record.result.skills)) {
          const rows: InputSkillView[] = []
          for (const entry of record.result.skills) {
            if (!isRecord(entry)) continue
            const name = boundedText(entry.name, MAX_REF_CHARS)
            if (name === null) continue
            const displayName = boundedText(entry.displayName, MAX_REF_CHARS)
            rows.push({
              name,
              ...(displayName === null ? {} : { displayName }),
              description: boundedText(entry.description, 200),
              source: boundedText(entry.source, 64),
              provider: boundedText(entry.provider, 64),
              userInvocable: entry.userInvocable === true,
              modelInvocable: entry.modelInvocable === true,
            })
          }
          skills = rows.slice(0, MAX_SKILLS)
          skillsRead = true
          // US-190: an incomplete discovery is not "the skill is gone" — keep the note.
          skillsNote = record.result.complete === true ? null : '清单不完整（发现未完成）：不得当作"已失效"，可稍后重试。'
          skillsCode = null
        } else {
          code = record !== null && record.ok === false && typeof record.code === 'string' ? record.code : 'skills-answer-unrecognised'
          skillsRead = false
          skillsCode = code
          skillsNote = null
        }
      } catch (error) {
        code = isRecord(error) && typeof error.code === 'string' ? error.code : 'bridge-host-not-ready'
        skillsRead = false
        skillsCode = code
        skillsNote = null
      }
      return snapshotOf(input.matterRef, deps.plugins())
    },

    select(input) {
      const ref = input.ref.trim()
      if (ref === '' || ref.length > MAX_REF_CHARS) return { state: 'refused', code: 'selection-ref-invalid' }
      if (input.kind === 'knowledge') {
        if (deps.knowledgeBases === undefined) return { state: 'refused', code: 'selection-knowledge-unread' }
        const kbView = deps.knowledgeBases()
        if (kbView.state !== 'read') return { state: 'refused', code: 'selection-knowledge-unread' }
        if (!kbView.baseIds.includes(ref)) return { state: 'refused', code: 'selection-knowledge-not-listed' }
        if (deps.contextBindings === undefined) return { state: 'refused', code: 'persistence-unavailable' }
        const saved = deps.contextBindings.selectKnowledgeBase(input.matterRef, ref)
        return saved.state === 'saved'
          ? {
              state: 'selected',
              selected: selectedOf(input.matterRef),
              selectedKnowledgeBaseIds: saved.entry.selectedBaseIds,
              excludedKnowledgeBaseIds: saved.entry.excludedBaseIds,
            }
          : { state: 'refused', code: saved.code }
      }
      if (input.kind === 'skill') {
        const allSkills = mergedSkills()
        if (!skillsRead && allSkills.length === 0) return { state: 'refused', code: 'selection-skills-unread' }
        const skill = allSkills.find((entry) => entry.name === ref)
        // US-190: not in the mounted catalog keeps its own honest name — never "已失效".
        if (skill === undefined) return { state: 'refused', code: 'selection-skill-not-listed' }
        if (!skill.userInvocable) return { state: 'refused', code: 'selection-skill-model-only' }
      } else {
        const pluginView = deps.plugins()
        if (pluginView.state !== 'read') return { state: 'refused', code: 'selection-plugins-unread' }
        if (!pluginView.rows.some((row) => row.identity === ref)) return { state: 'refused', code: 'selection-plugin-not-mounted' }
      }
      const prev = [...(pending.get(input.matterRef) ?? [])]
      const list = [...prev]
      if (list.some((entry) => entry.kind === input.kind && entry.ref === ref)) {
        return { state: 'selected', selected: selectedOf(input.matterRef) }
      }
      if (list.length >= MAX_SELECTED) return { state: 'refused', code: 'selection-limit-reached' }
      list.push({ kind: input.kind, ref })
      pending.set(input.matterRef, list)
      if (!persist()) {
        pending.set(input.matterRef, prev)
        return { state: 'refused', code: 'persistence-unavailable' }
      }
      return { state: 'selected', selected: selectedOf(input.matterRef) }
    },

    clear(input) {
      if (input.kind === 'knowledge') {
        if (deps.contextBindings === undefined) return { state: 'refused', code: 'persistence-unavailable' }
        const outcome = input.ref === undefined
          ? deps.contextBindings.clearKnowledgeBases(input.matterRef)
          : deps.contextBindings.deselectKnowledgeBase(input.matterRef, input.ref.trim(), {
              excludeDefault: deps.isExpertDefaultKnowledgeBase?.(input.matterRef, input.ref.trim()) === true,
            })
        return outcome.state === 'saved'
          ? {
              state: 'cleared',
              selected: selectedOf(input.matterRef),
              selectedKnowledgeBaseIds: outcome.entry.selectedBaseIds,
              excludedKnowledgeBaseIds: outcome.entry.excludedBaseIds,
            }
          : { state: 'refused', code: outcome.code }
      }
      const list = pending.get(input.matterRef) ?? []
      const next = input.ref === undefined
        ? list.filter((entry) => entry.kind !== input.kind)
        : list.filter((entry) => !(entry.kind === input.kind && entry.ref === input.ref))
      const prev = [...list]
      pending.set(input.matterRef, next)
      if (!persist()) {
        pending.set(input.matterRef, prev)
        return { state: 'refused', code: 'persistence-unavailable' }
      }
      return { state: 'cleared', selected: selectedOf(input.matterRef) }
    },

    carryPrefix(matterRef) {
      const list = (pending.get(matterRef) ?? []).filter((entry) => entry.kind === 'skill' || entry.kind === 'plugin')
      if (list.length === 0) return ''
      return list.map((entry) => entry.kind === 'skill' ? `[/skill:${entry.ref}]` : `[/plugin:${entry.ref}]`).join(' ') + ' '
    },

    consume(matterRef) {
      pending.delete(matterRef)
      persist()
    },

    selectedOf,
    selectedKnowledgeBasesOf,
  }
}
