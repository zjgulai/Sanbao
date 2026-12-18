import { existsSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { writeAtomicJson0600, type WriteResult } from '../../persistence/atomic-json-store.js'
import type { PlaybookOutcome, PlaybookRecord, PlaybookRunRecord, PlaybookRunStepRecord, PlaybookRunStepStatus, PlaybookStep } from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { ACCESS_PLAN_CODE_RE } from '../../domain/access-plan-contracts.js'

/**
 * ADR-0441 / B6: the Playbook store (frames 22 and 59).
 *
 * Constraints that shaped this file:
 *   - A Playbook owns only what the author approved: name, ordered steps, provenance. It copies no
 *     matter, expert or delivery fact — those keep their own owners (P-07: one fact, one home).
 *   - Nothing here schedules anything. Frame 59 is "run a Playbook now"; turning a Playbook into a
 *     cron entry is `automations/schedules.json`'s job and is deliberately NOT done here, because a
 *     schedule record cannot carry instructions and would silently drop them.
 *   - A run is a durable record of "this was started", not a claim that it finished. The product has
 *     no multi-expert execution runtime, so `started` is the honest terminal answer.
 */

const MAX_NAME = 100
const MAX_STEPS = 64
const MAX_INSTRUCTION = 4000
const MAX_PLAYBOOKS = 256
const MAX_RUNS = 512

export interface PlaybookHandoffEnvelope {
  readonly fromOrdinal: number
  readonly expertRef: string | null
  readonly outputRef: string | null
  readonly summary: string | null
}

export type PlaybookStepExecutionResult =
  | { readonly status: 'succeeded', readonly outputRef: string | null, readonly ackRef?: string | null, readonly handoffSummary?: string | null }
  | { readonly status: 'failed', readonly reason: string, readonly ackRef?: string | null }

export interface PlaybookStoreDeps {
  readonly filePath?: string
  readonly runsFilePath?: string
  readonly now: () => string
  readonly nextId?: () => string
  /** ADR-0493 P2: validates a step's expertRef before execution; failure records a failed step with reason. */
  readonly validateExpertRef?: (expertRef: string) => { readonly ok: true } | { readonly ok: false, readonly reason: string }
  /** AP-T02 (ADR-0687 D3): blocks playbook dispatch when its owning AccessPlan is `partial_blocked`. */
  readonly isRunBlocked?: (playbook: PlaybookRecord) =>
    | { readonly blocked: false }
    | { readonly blocked: true; readonly code: string }
  /** ADR-0493 P2 + A26: executes one step with upstream handoff envelopes and role metadata. */
  readonly executeStep?: (step: {
    readonly runRef: string
    readonly playbookRef: string
    readonly ordinal: number
    readonly instruction: string
    readonly expertRef: string | null
    readonly role?: 'executor' | 'verifier'
    readonly upstreamHandoffs?: readonly PlaybookHandoffEnvelope[]
  }) => PlaybookStepExecutionResult | Promise<PlaybookStepExecutionResult>
}

export interface PlaybookStore {
  readonly list: () => { readonly state: 'read' | 'unavailable', readonly playbooks: readonly PlaybookRecord[], readonly reason: string | null }
  readonly runs: () => readonly PlaybookRunRecord[]
  readonly save: (request: unknown) => PlaybookOutcome
  readonly update: (request: unknown) => PlaybookOutcome
  readonly delete: (request: unknown) => PlaybookOutcome
  readonly run: (request: unknown) => PlaybookOutcome | Promise<PlaybookOutcome>
}

/** Read steps strictly: a malformed step is a malformed Playbook, never a silently shorter one. */
function parseSteps(value: unknown): readonly PlaybookStep[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_STEPS) return undefined
  const steps: PlaybookStep[] = []
  for (const [index, entry] of value.entries()) {
    if (!isRecord(entry)) return undefined
    const instruction = entry.instruction
    if (typeof instruction !== 'string' || instruction.trim() === '' || instruction.length > MAX_INSTRUCTION) return undefined
    const expertRef = entry.expertRef
    if (expertRef !== null && expertRef !== undefined && typeof expertRef !== 'string') return undefined
    const ordinal = index + 1
    let dependsOn: readonly number[] | undefined
    if (entry.dependsOn !== undefined) {
      if (!Array.isArray(entry.dependsOn)) return undefined
      const parsedDeps: number[] = []
      for (const dep of entry.dependsOn) {
        if (typeof dep !== 'number' || !Number.isSafeInteger(dep) || dep < 1 || dep >= ordinal) return undefined
        if (!parsedDeps.includes(dep)) parsedDeps.push(dep)
      }
      dependsOn = parsedDeps
    }
    const role = entry.role
    if (role !== undefined && role !== 'executor' && role !== 'verifier') return undefined
    steps.push({
      ordinal,
      instruction: instruction.trim(),
      expertRef: typeof expertRef === 'string' && expertRef !== '' ? expertRef : null,
      ...(dependsOn === undefined ? {} : { dependsOn }),
      ...(role === undefined ? {} : { role }),
    })
  }
  return steps
}

function parseAccessPlanSource(value: unknown): PlaybookRecord['accessPlanSource'] | null {
  if (value === undefined) return undefined
  if (!isRecord(value)) return null
  if (typeof value.planCode !== 'string' || !ACCESS_PLAN_CODE_RE.test(value.planCode)) return null
  if (typeof value.slug !== 'string' || value.slug.trim() === '' || value.slug.length > 128) return null
  if (typeof value.version !== 'string' || value.version.trim() === '' || value.version.length > 64) return null
  return { planCode: value.planCode, slug: value.slug.trim(), version: value.version.trim() }
}

function parseStored(value: unknown): PlaybookRecord | undefined {
  if (!isRecord(value)) return undefined
  const { playbookRef, name, savedFrom, createdAt } = value
  if (typeof playbookRef !== 'string' || playbookRef === '') return undefined
  if (typeof name !== 'string' || name === '' || name.length > MAX_NAME) return undefined
  if (savedFrom !== 'delivery' && savedFrom !== 'orchestration' && savedFrom !== 'store_access_plan') return undefined
  if (typeof createdAt !== 'string' || createdAt === '') return undefined
  const accessPlanSource = parseAccessPlanSource(value.accessPlanSource)
  if (accessPlanSource === null) return undefined
  const steps = parseSteps(value.steps)
  if (steps === undefined) return undefined
  return {
    playbookRef,
    name,
    steps,
    savedFrom,
    ...(accessPlanSource === undefined ? {} : { accessPlanSource }),
    createdAt,
  }
}

type Loaded<T> =
  | { readonly state: 'ok'; readonly items: T[] }
  | { readonly state: 'corrupt' }

/**
 * A file that exists but cannot be read in full is `corrupt`, never an empty list.
 *
 * Every save rewrites the whole file from the in-memory array, so reading a damaged file as empty
 * would delete every Playbook it still held, with no backup and no recovery entry point. A single
 * unparseable record counts too: writing back the trimmed array would drop it as well.
 */
function loadArray<T>(filePath: string | undefined, parse: (value: unknown) => T | undefined): Loaded<T> {
  if (filePath === undefined || !existsSync(filePath)) return { state: 'ok', items: [] }
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath).toString('utf8'))
    if (!Array.isArray(parsed)) return { state: 'corrupt' }
    const out: T[] = []
    for (const entry of parsed) {
      const item = parse(entry)
      if (item === undefined) return { state: 'corrupt' }
      out.push(item)
    }
    return { state: 'ok', items: out }
  } catch {
    return { state: 'corrupt' }
  }
}

const RUN_STEP_STATUSES: readonly PlaybookRunStepStatus[] = ['unrun', 'running', 'succeeded', 'failed', 'skipped']

function parseRunSteps(value: unknown): readonly PlaybookRunStepRecord[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: PlaybookRunStepRecord[] = []
  for (const entry of value) {
    if (!isRecord(entry)) return undefined
    const { ordinal, instruction, expertRef, status, outputRef, reason, startedAt, endedAt } = entry
    if (typeof ordinal !== 'number' || !Number.isSafeInteger(ordinal) || ordinal < 1) return undefined
    if (typeof instruction !== 'string' || instruction.trim() === '') return undefined
    if (expertRef !== null && typeof expertRef !== 'string') return undefined
    if (typeof status !== 'string' || !(RUN_STEP_STATUSES as readonly string[]).includes(status)) return undefined
    if (outputRef !== null && typeof outputRef !== 'string') return undefined
    if (reason !== null && typeof reason !== 'string') return undefined
    if (startedAt !== null && typeof startedAt !== 'string') return undefined
    if (endedAt !== null && typeof endedAt !== 'string') return undefined
    const ackRef = entry.ackRef === undefined ? null : entry.ackRef
    if (ackRef !== null && typeof ackRef !== 'string') return undefined
    let dependsOn: readonly number[] | undefined
    if (entry.dependsOn !== undefined) {
      if (!Array.isArray(entry.dependsOn) || !entry.dependsOn.every((d) => typeof d === 'number' && Number.isSafeInteger(d) && d >= 1 && d < ordinal)) {
        return undefined
      }
      dependsOn = entry.dependsOn as number[]
    }
    const role = entry.role
    if (role !== undefined && role !== 'executor' && role !== 'verifier') return undefined
    const handoffSummary = entry.handoffSummary === undefined ? undefined : entry.handoffSummary
    if (handoffSummary !== undefined && handoffSummary !== null && typeof handoffSummary !== 'string') return undefined
    out.push({
      ordinal,
      instruction,
      expertRef,
      status: status as PlaybookRunStepStatus,
      outputRef,
      ackRef,
      reason,
      startedAt,
      endedAt,
      ...(dependsOn === undefined ? {} : { dependsOn }),
      ...(role === undefined ? {} : { role }),
      ...(handoffSummary === undefined ? {} : { handoffSummary }),
    })
  }
  return out
}

export function createPlaybookStore(deps: PlaybookStoreDeps): PlaybookStore {
  const loadedBooks = loadArray(deps.filePath, parseStored)
  const booksCorrupt = loadedBooks.state === 'corrupt'
  const books: PlaybookRecord[] = loadedBooks.state === 'ok' ? loadedBooks.items : []
  const loadedRuns = loadArray<PlaybookRunRecord>(deps.runsFilePath, (value) => {
    if (!isRecord(value)) return undefined
    const { runRef, playbookRef, playbookName, stepCount, startedAt } = value
    if (typeof runRef !== 'string' || runRef === '') return undefined
    if (typeof playbookRef !== 'string' || playbookRef === '') return undefined
    if (typeof playbookName !== 'string' || playbookName === '') return undefined
    if (typeof stepCount !== 'number' || !Number.isSafeInteger(stepCount) || stepCount < 0) return undefined
    if (typeof startedAt !== 'string' || startedAt === '') return undefined
    const parsedSteps = value.steps === undefined ? undefined : parseRunSteps(value.steps)
    const fallbackBook = books.find((b) => b.playbookRef === playbookRef)
    const steps: readonly PlaybookRunStepRecord[] = parsedSteps ?? (fallbackBook !== undefined
      ? fallbackBook.steps.map((st) => ({
        ordinal: st.ordinal,
        instruction: st.instruction,
        expertRef: st.expertRef,
        status: 'unrun' as const,
        outputRef: null,
        ackRef: null,
        reason: null,
        startedAt: null,
        endedAt: null,
      }))
      : [])
    return { runRef, playbookRef, playbookName, stepCount, startedAt, steps }
  })
  const runs = loadedRuns.state === 'ok' ? loadedRuns.items : []

  const persistBooks = (): boolean => {
    if (deps.filePath === undefined) return false
    const result: WriteResult = writeAtomicJson0600(deps.filePath, books.slice(-MAX_PLAYBOOKS))
    return result.ok
  }
  const persistRuns = (): boolean => {
    if (deps.runsFilePath === undefined) return false
    const result: WriteResult = writeAtomicJson0600(deps.runsFilePath, runs.slice(-MAX_RUNS))
    return result.ok
  }

  return {
    list: () => ({
      state: deps.filePath === undefined || booksCorrupt ? 'unavailable' as const : 'read' as const,
      playbooks: booksCorrupt ? [] : books.map((book) => ({ ...book, steps: book.steps.map((step) => ({ ...step })) })),
      reason: deps.filePath === undefined
        ? 'playbook-store-unavailable'
        : booksCorrupt ? 'playbook-store-corrupt' : null,
    }),
    runs: () => runs.map((run) => ({ ...run })),
    save: (request) => {
      // Writing would replace the damaged file with only the new record: the user's Playbooks die
      // silently. Refuse until the operator repairs the file, and say which state we are in.
      if (booksCorrupt) return { state: 'refused', code: 'playbook-store-corrupt' }
      if (!isRecord(request)) return { state: 'refused', code: 'invalid-playbook' }
      const name = typeof request.name === 'string' ? request.name.trim() : ''
      if (name === '' || name.length > MAX_NAME) return { state: 'refused', code: 'invalid-playbook-name' }
      const steps = parseSteps(request.steps)
      if (steps === undefined) return { state: 'refused', code: 'invalid-playbook-steps' }
      const savedFrom = request.savedFrom === 'orchestration'
        ? 'orchestration' as const
        : request.savedFrom === 'store_access_plan'
          ? 'store_access_plan' as const
          : 'delivery' as const
      const accessPlanSource = parseAccessPlanSource(request.accessPlanSource)
      if (accessPlanSource === null) return { state: 'refused', code: 'invalid-playbook' }
      if (savedFrom === 'store_access_plan' && accessPlanSource !== undefined) {
        const existing = books.find((book) => (
          book.savedFrom === 'store_access_plan'
          && book.accessPlanSource !== undefined
          && book.accessPlanSource.slug === accessPlanSource.slug
          && book.accessPlanSource.version === accessPlanSource.version
          && (book.accessPlanSource.planCode === accessPlanSource.planCode || book.name === name)
        ))
        if (existing !== undefined) {
          return { state: 'saved', playbook: { ...existing, steps: existing.steps.map((step) => ({ ...step })) } }
        }
      }
      if (books.length >= MAX_PLAYBOOKS) return { state: 'refused', code: 'playbook-limit-reached' }
      const nextId = deps.nextId ?? (() => `playbook-${randomUUID()}`)
      const playbook: PlaybookRecord = {
        playbookRef: nextId(),
        name,
        steps,
        savedFrom,
        ...(accessPlanSource === undefined ? {} : { accessPlanSource }),
        createdAt: deps.now(),
      }
      books.push(playbook)
      if (!persistBooks()) {
        books.pop()
        return { state: 'refused', code: 'playbook-write-failed' }
      }
      return { state: 'saved', playbook: { ...playbook, steps: playbook.steps.map((step) => ({ ...step })) } }
    },
    update: (request) => {
      if (booksCorrupt) return { state: 'refused', code: 'playbook-store-corrupt' }
      if (!isRecord(request) || typeof request.playbookRef !== 'string' || request.playbookRef.trim() === '') {
        return { state: 'refused', code: 'invalid-playbook' }
      }
      const idx = books.findIndex((b) => b.playbookRef === request.playbookRef)
      if (idx === -1) return { state: 'refused', code: 'playbook-not-found' }
      const name = typeof request.name === 'string' ? request.name.trim() : ''
      if (name === '' || name.length > MAX_NAME) return { state: 'refused', code: 'invalid-playbook-name' }
      const steps = parseSteps(request.steps)
      if (steps === undefined) return { state: 'refused', code: 'invalid-playbook-steps' }
      const previous = books[idx]!
      const updated: PlaybookRecord = {
        ...previous,
        name,
        steps,
      }
      books[idx] = updated
      if (!persistBooks()) {
        books[idx] = previous
        return { state: 'refused', code: 'playbook-write-failed' }
      }
      return { state: 'saved', playbook: { ...updated, steps: updated.steps.map((step) => ({ ...step })) } }
    },
    delete: (request) => {
      if (booksCorrupt) return { state: 'refused', code: 'playbook-store-corrupt' }
      if (!isRecord(request) || typeof request.playbookRef !== 'string' || request.playbookRef.trim() === '') {
        return { state: 'refused', code: 'invalid-playbook' }
      }
      const idx = books.findIndex((b) => b.playbookRef === request.playbookRef)
      if (idx === -1) return { state: 'refused', code: 'playbook-not-found' }
      const inProgress = runs.some((run) => (
        run.playbookRef === request.playbookRef
        && (run.steps ?? []).some((step) => step.status === 'running')
      ))
      if (inProgress) return { state: 'refused', code: 'playbook-run-in-progress' }
      const [removed] = books.splice(idx, 1)
      if (!persistBooks()) {
        books.splice(idx, 0, removed!)
        return { state: 'refused', code: 'playbook-write-failed' }
      }
      return { state: 'deleted', playbookRef: removed!.playbookRef }
    },
    run: (request) => {
      if (booksCorrupt) return { state: 'refused', code: 'playbook-store-corrupt' }
      if (!isRecord(request)) return { state: 'refused', code: 'invalid-playbook-run' }
      // An empty or non-string ref is a malformed request, not a missing Playbook: answering
      // `not-found` for `{}` would tell the caller its shape was acceptable when it was not.
      const playbookRef = request.playbookRef
      if (typeof playbookRef !== 'string' || playbookRef === '') return { state: 'refused', code: 'invalid-playbook-run' }
      const playbook = books.find((book) => book.playbookRef === playbookRef)
      // An unknown ref is refused exactly like a malformed one: "I cannot find it" is not a run.
      if (playbook === undefined) return { state: 'refused', code: 'playbook-not-found' }
      const blockVerdict = deps.isRunBlocked?.(playbook)
      if (blockVerdict?.blocked === true) return { state: 'refused', code: blockVerdict.code }
      if (runs.length >= MAX_RUNS) return { state: 'refused', code: 'playbook-run-limit-reached' }
      const nextId = deps.nextId ?? (() => `playbook-run-${randomUUID()}`)
      const mutableSteps: PlaybookRunStepRecord[] = playbook.steps.map((st) => ({
        ordinal: st.ordinal,
        instruction: st.instruction,
        expertRef: st.expertRef,
        status: 'unrun' as const,
        outputRef: null,
        ackRef: null,
        reason: null,
        startedAt: null,
        endedAt: null,
        ...(st.dependsOn === undefined ? {} : { dependsOn: [...st.dependsOn] }),
        ...(st.role === undefined ? {} : { role: st.role }),
      }))
      const record: PlaybookRunRecord = {
        runRef: nextId(),
        playbookRef: playbook.playbookRef,
        playbookName: playbook.name,
        stepCount: playbook.steps.length,
        startedAt: deps.now(),
        steps: mutableSteps,
      }
      runs.push(record)
      if (!persistRuns()) {
        runs.pop()
        return { state: 'refused', code: 'playbook-run-write-failed' }
      }
      if (deps.executeStep === undefined && deps.validateExpertRef === undefined) {
        return { state: 'started', run: { ...record, steps: mutableSteps.map((s) => ({ ...s })) } }
      }
      const effectiveDeps = (st: PlaybookRunStepRecord): readonly number[] =>
        st.dependsOn !== undefined ? st.dependsOn : (st.ordinal > 1 ? [st.ordinal - 1] : [])

      const propagateBlockedSkips = (): void => {
        let changed = true
        while (changed) {
          changed = false
          for (let i = 0; i < mutableSteps.length; i += 1) {
            const st = mutableSteps[i]!
            if (st.status !== 'unrun') continue
            const depBlocked = effectiveDeps(st).some((depOrd) => {
              const depStep = mutableSteps[depOrd - 1]
              return depStep !== undefined && (depStep.status === 'failed' || depStep.status === 'skipped')
            })
            if (depBlocked) {
              mutableSteps[i] = {
                ...st,
                status: 'skipped',
                outputRef: null,
                reason: 'previous-step-failed',
                startedAt: null,
                endedAt: deps.now(),
              }
              changed = true
            }
          }
        }
      }

      const writeStepResult = (idx: number, res: PlaybookStepExecutionResult): void => {
        const endedAt = deps.now()
        const ackRef = res.ackRef ?? null
        if (res.status === 'succeeded') {
          mutableSteps[idx] = {
            ...mutableSteps[idx]!,
            status: 'succeeded',
            outputRef: res.outputRef,
            ackRef,
            reason: null,
            endedAt,
            ...(res.handoffSummary === undefined ? {} : { handoffSummary: res.handoffSummary }),
          }
        } else {
          mutableSteps[idx] = { ...mutableSteps[idx]!, status: 'failed', outputRef: null, ackRef, reason: res.reason, endedAt }
        }
      }

      const runWave = (): PlaybookOutcome | Promise<PlaybookOutcome> => {
        propagateBlockedSkips()
        persistRuns()
        const readyIndices: number[] = []
        for (let i = 0; i < mutableSteps.length; i += 1) {
          const st = mutableSteps[i]!
          if (st.status !== 'unrun') continue
          const allDepsSucceeded = effectiveDeps(st).every((depOrd) => mutableSteps[depOrd - 1]?.status === 'succeeded')
          if (allDepsSucceeded) readyIndices.push(i)
        }
        if (readyIndices.length === 0) {
          return { state: 'started', run: { ...record, steps: mutableSteps.map((s) => ({ ...s })) } }
        }
        const waveStartedAt = deps.now()
        for (const idx of readyIndices) {
          mutableSteps[idx] = { ...mutableSteps[idx]!, status: 'running', startedAt: waveStartedAt }
        }
        persistRuns()

        const syncOutcomes: Array<{ readonly idx: number, readonly res: PlaybookStepExecutionResult }> = []
        const asyncTasks: Array<Promise<{ readonly idx: number, readonly res: PlaybookStepExecutionResult }>> = []

        for (const idx of readyIndices) {
          const current = mutableSteps[idx]!
          const depOrdinals = effectiveDeps(current)
          // A26: Independent Verifier Guard — a verifier step must not share the same expertRef as its immediate upstream executor.
          if (current.role === 'verifier' && current.expertRef !== null) {
            const normRef = current.expertRef.replace(/^expert:/u, '').trim()
            const selfReviewed = depOrdinals.some((depOrd) => {
              const up = mutableSteps[depOrd - 1]
              return up !== undefined && up.expertRef !== null && up.expertRef.replace(/^expert:/u, '').trim() === normRef
            })
            if (selfReviewed) {
              syncOutcomes.push({ idx, res: { status: 'failed', reason: 'verifier-same-as-executor' } })
              continue
            }
          }
          if (current.expertRef !== null && deps.validateExpertRef !== undefined) {
            const check = deps.validateExpertRef(current.expertRef)
            if (!check.ok) {
              syncOutcomes.push({ idx, res: { status: 'failed', reason: check.reason } })
              continue
            }
          }
          if (deps.executeStep === undefined) {
            syncOutcomes.push({ idx, res: { status: 'succeeded', outputRef: null } })
            continue
          }
          const upstreamHandoffs: PlaybookHandoffEnvelope[] = depOrdinals
            .map((depOrd) => mutableSteps[depOrd - 1])
            .filter((up): up is PlaybookRunStepRecord => up !== undefined && up.status === 'succeeded')
            .map((up) => ({
              fromOrdinal: up.ordinal,
              expertRef: up.expertRef,
              outputRef: up.outputRef,
              summary: up.handoffSummary ?? null,
            }))
          let stepResult: PlaybookStepExecutionResult | Promise<PlaybookStepExecutionResult>
          try {
            stepResult = deps.executeStep({
              runRef: record.runRef,
              playbookRef: playbook.playbookRef,
              ordinal: current.ordinal,
              instruction: current.instruction,
              expertRef: current.expertRef,
              ...(current.role === undefined ? {} : { role: current.role }),
              upstreamHandoffs,
            })
          } catch {
            syncOutcomes.push({ idx, res: { status: 'failed', reason: 'step-execution-error' } })
            continue
          }
          if (stepResult instanceof Promise) {
            asyncTasks.push(
              stepResult.then(
                (res) => ({ idx, res }),
                () => ({ idx, res: { status: 'failed' as const, reason: 'step-execution-error' } }),
              ),
            )
          } else {
            syncOutcomes.push({ idx, res: stepResult })
          }
        }

        if (asyncTasks.length > 0) {
          return Promise.all([
            ...syncOutcomes.map((o) => Promise.resolve(o)),
            ...asyncTasks,
          ]).then((allOutcomes) => {
            for (const { idx, res } of allOutcomes) writeStepResult(idx, res)
            persistRuns()
            return runWave()
          })
        }

        for (const { idx, res } of syncOutcomes) writeStepResult(idx, res)
        persistRuns()
        return runWave()
      }

      return runWave()
    },
  }
}
