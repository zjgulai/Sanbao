/**
 * CUX-14 (ADR-0585 §6 #12 / B4): generate 2-3 <=24-char seller follow-up suggestions
 * after a completed turn using an isolated scratch utility session (same host bridge seam
 * as `kickoff-planner.ts`). Bounded by a 10s timeout, in-memory cache (per matter+runSeq+turn),
 * engineering-jargon filter, and local token telemetry attribution.
 */
import { mkdirSync } from 'node:fs'

import type {
  SessionChannelStatus,
  SessionSuggestionsOutcome,
  SessionSuggestionsRequest,
} from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { asBridgeAnswer } from '../runtime/bridge-answer.js'
import {
  contextBreakdownOf,
  foldSessionFrames,
  modelSelectionOf,
  tokenUsageOf,
} from './session-channel-fold.js'
import { readSessionPages } from './session-page-chain.js'

export interface SuggestionTurnSnapshot {
  readonly execution: 'idle' | 'executing'
  readonly runSeq: number | null
  readonly turn: number | null
  readonly endKind: string | null
  readonly agentPreset: string | null
  readonly lastUserText: string
  readonly lastAnswerText: string
}

export interface SessionSuggestionsDeps {
  readonly callBridge: (endpoint: string, payload?: readonly unknown[]) => Promise<unknown>
  readonly scratchDir: string
  readonly readPromptSuggestionsEnabled: () => boolean
  readonly readTurnSnapshot: (matterRef: string) => Promise<SuggestionTurnSnapshot | null>
  readonly recordUsage?: (
    matterRef: string,
    status: SessionChannelStatus,
    meta?: { readonly agentPreset?: string | null },
  ) => void
  readonly nextId: () => string
  readonly now?: () => number
  readonly sleep?: (ms: number) => Promise<void>
  readonly timeoutMs?: number
  readonly pollMs?: number
}

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_POLL_MS = 300
const MAX_PAGE_FAILURES = 3
const MAX_CACHE_ENTRIES = 64
const MAX_SUGGESTION_COUNT = 3
const MAX_SUGGESTION_CHARS = 24

const BANNED_SUGGESTION_PATTERN = /(?:\bbash\b|\bapply_patch\b|\btool\b|\btokens?\b|\bKV\b|\bCache\b|\bsessionId\b|\bcallId\b|\brunSeq\b|遥测|缓存命中|会话\s?ID|\/dream|\brequestId\b|有效上下文指纹|候选产物|\bunsent\b|\btoolCallId\b|\bprovider\b)/iu

async function bridgeCall(
  deps: SessionSuggestionsDeps,
  endpoint: string,
  payload: readonly unknown[],
): Promise<{ readonly ok: true; readonly result: unknown } | { readonly ok: false; readonly code: string }> {
  try {
    return asBridgeAnswer(await deps.callBridge(endpoint, payload))
  } catch (error) {
    return {
      ok: false,
      code: isRecord(error) && typeof error.code === 'string' && error.code !== '' ? error.code : 'bridge-host-not-ready',
    }
  }
}

function buildSuggestionsPrompt(snapshot: SuggestionTurnSnapshot): string {
  const userExcerpt = snapshot.lastUserText.replace(/\s+/gu, ' ').trim().slice(0, 600)
  const answerExcerpt = snapshot.lastAnswerText.replace(/\s+/gu, ' ').trim().slice(0, 1200)
  return [
    '你是跨境电商卖家工作台的下一步追问建议助手。',
    '根据下面最近一轮用户提问和助手回复，生成 2 到 3 条卖家最可能紧接着点击的下一步操作建议。',
    '严格要求：',
    '1. 只输出一个 JSON 字符串数组（例如 ["核对高ACOS词并降价","导出低转化词清单"]），不要输出解释或代码块；',
    '2. 每条建议简短自然，不超过 24 个字；',
    '3. 禁止出现任何研发/内部工程词汇（如 token、KV、Cache、sessionId、requestId、callId、runSeq、provider、tool、bash、apply_patch、遥测、候选产物、/dream 等）。',
    `用户问题摘要：${userExcerpt || '未提供'}`,
    `助手回复摘要：${answerExcerpt || '已完成本轮任务'}`,
  ].join('\n')
}

function extractSuggestionsJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/u.exec(text)
  let candidate: string | undefined = fenced?.[1]
  if (candidate === undefined) {
    const start = text.indexOf('[')
    const end = text.lastIndexOf(']')
    candidate = start >= 0 && end > start ? text.slice(start, end + 1) : undefined
  }
  if (candidate === undefined || candidate.trim() === '') return undefined
  try {
    return JSON.parse(candidate)
  } catch {
    return undefined
  }
}

export function filterAndNormalizeSuggestions(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const cleaned = item.replace(/\s+/gu, ' ').trim()
    if (cleaned === '' || BANNED_SUGGESTION_PATTERN.test(cleaned)) continue
    const clipped = cleaned.length <= MAX_SUGGESTION_CHARS
      ? cleaned
      : `${cleaned.slice(0, MAX_SUGGESTION_CHARS - 1)}…`
    if (clipped === '' || seen.has(clipped)) continue
    seen.add(clipped)
    out.push(clipped)
    if (out.length >= MAX_SUGGESTION_COUNT) break
  }
  return out
}

interface TelemetryProjection {
  readonly tokenUsage: ReturnType<typeof tokenUsageOf>
  readonly modelSelection: ReturnType<typeof modelSelectionOf>
  readonly contextBreakdown: ReturnType<typeof contextBreakdownOf>
}

function buildTelemetryStatus(
  sessionId: string,
  runSeq: number | null,
  turn: number | null,
  agentPreset: string | null,
  fold: ReturnType<typeof foldSessionFrames>,
  telemetry: TelemetryProjection,
): SessionChannelStatus {
  const turnProcess = {
    durationMs: null,
    endedAt: null,
    iterations: null,
    fileWrites: [] as const,
  }
  return {
    state: 'read',
    sessionId,
    sessionTitle: null,
    lastCommand: null,
    commands: [],
    goal: null,
    tokenUsage: telemetry.tokenUsage ?? fold.tokenUsage,
    modelSelection: telemetry.modelSelection ?? fold.modelSelection,
    agentPreset,
    contextBreakdown: telemetry.contextBreakdown ?? fold.contextBreakdown,
    reply: { text: fold.assistantText, endKind: fold.lastTurnEnd, failed: false, actions: [] },
    execution: 'idle',
    lastTurnEnd: fold.lastTurnEnd ?? 'completed',
    lastTurnEndEdge: `suggestions:${sessionId}:${String(runSeq ?? 0)}:${String(turn ?? 0)}:${fold.lastTurnEndEdge ?? 'done'}`,
    turnProcess,
    contextUsage: null,
    transcript: [],
    turns: [],
    reconciled: false,
    streamBroken: false,
    code: null,
    records: 0,
    unapplied: 0,
    paused: false,
    pending: [],
    queue: { state: 'read', occurrences: [], reason: null },
  }
}

async function readTelemetryProjection(
  deps: SessionSuggestionsDeps,
  sessionId: string,
): Promise<TelemetryProjection> {
  const answer = await bridgeCall(deps, 'session/projections', [{ sessionId }])
  if (!answer.ok || !isRecord(answer.result) || answer.result.kind !== 'sequenced' || !isRecord(answer.result.values)) {
    return { tokenUsage: null, modelSelection: null, contextBreakdown: null }
  }
  const block = { values: answer.result.values }
  return {
    tokenUsage: tokenUsageOf(block),
    modelSelection: modelSelectionOf(block),
    contextBreakdown: contextBreakdownOf(block),
  }
}

export function createSessionSuggestions(deps: SessionSuggestionsDeps) {
  const now = deps.now ?? (() => Date.now())
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const pollMs = deps.pollMs ?? DEFAULT_POLL_MS
  const cache = new Map<string, SessionSuggestionsOutcome>()
  const inFlight = new Map<string, Promise<SessionSuggestionsOutcome>>()

  const putCache = (key: string, value: SessionSuggestionsOutcome): void => {
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(key, value)
  }

  const runUtilityTurn = async (
    matterRef: string,
    snapshot: SuggestionTurnSnapshot,
    cacheKey: string,
  ): Promise<SessionSuggestionsOutcome> => {
    try {
      mkdirSync(deps.scratchDir, { recursive: true, mode: 0o700 })
    } catch {
      return { state: 'unavailable', items: [], code: 'suggestions-scratch-unavailable' }
    }

    const created = await bridgeCall(deps, 'session/create', [{ cwd: deps.scratchDir }])
    if (!created.ok) return { state: 'unavailable', items: [], code: created.code }
    const sessionId = isRecord(created.result) && typeof created.result.sessionId === 'string' && created.result.sessionId !== ''
      ? created.result.sessionId
      : undefined
    if (sessionId === undefined) return { state: 'unavailable', items: [], code: 'bridge-answer-unrecognised' }

    const prompted = await bridgeCall(deps, 'session/prompt', [{
      requestId: `suggest-${deps.nextId()}`,
      sessionId,
      mode: 'queue',
      text: buildSuggestionsPrompt(snapshot),
    }])
    if (!prompted.ok) return { state: 'unavailable', items: [], code: prompted.code }
    const accepted = isRecord(prompted.result) && prompted.result.accepted === true
    if (!accepted) return { state: 'unavailable', items: [], code: 'bridge-answer-unrecognised' }

    const deadline = now() + timeoutMs
    let pageFailures = 0
    for (;;) {
      const pages = await readSessionPages(
        { callBridge: (endpoint, payload) => deps.callBridge(endpoint, payload) },
        { sessionId, maxMessages: 200 },
      )
      if (!pages.ok) {
        pageFailures += 1
        if (pageFailures >= MAX_PAGE_FAILURES) return { state: 'unavailable', items: [], code: pages.code }
      } else {
        pageFailures = 0
        const fold = foldSessionFrames(pages.events.map((event) => ({ type: 'event', event })))
        if (fold.executingTurn === null && fold.lastTurnEnd !== null) {
          if (deps.recordUsage !== undefined) {
            const telemetry = await readTelemetryProjection(deps, sessionId)
            if ((telemetry.tokenUsage ?? fold.tokenUsage) !== null) {
              deps.recordUsage(
                matterRef,
                buildTelemetryStatus(sessionId, snapshot.runSeq, snapshot.turn, snapshot.agentPreset, fold, telemetry),
                { agentPreset: snapshot.agentPreset },
              )
            }
          }
          if (fold.lastTurnEnd !== 'completed') {
            return { state: 'unavailable', items: [], code: `session-suggestions-turn-${fold.lastTurnEnd}` }
          }
          if (fold.assistantText === null || fold.assistantText.trim() === '') {
            const empty: SessionSuggestionsOutcome = { state: 'empty', items: [], code: null }
            putCache(cacheKey, empty)
            return empty
          }
          const parsed = extractSuggestionsJson(fold.assistantText)
          const items = filterAndNormalizeSuggestions(parsed)
          const outcome: SessionSuggestionsOutcome = items.length > 0
            ? { state: 'read', items, code: null }
            : { state: 'empty', items: [], code: null }
          putCache(cacheKey, outcome)
          return outcome
        }
      }
      if (now() >= deadline) {
        await bridgeCall(deps, 'session/cancel', [{ sessionId }])
        return { state: 'unavailable', items: [], code: 'session-suggestions-timeout' }
      }
      await sleep(pollMs)
    }
  }

  return {
    async generate(matterRef: string, request: SessionSuggestionsRequest = {}): Promise<SessionSuggestionsOutcome> {
      if (!deps.readPromptSuggestionsEnabled()) {
        return { state: 'disabled', items: [], code: 'suggestions-disabled' }
      }
      const snapshot = await deps.readTurnSnapshot(matterRef)
      if (
        snapshot === null
        || snapshot.execution !== 'idle'
        || snapshot.endKind !== 'completed'
        || (request.runSeq !== undefined && snapshot.runSeq !== request.runSeq)
      ) {
        return { state: 'skipped', items: [], code: 'turn-incomplete' }
      }
      const cacheKey = `${matterRef}:${String(snapshot.runSeq ?? 0)}:${String(snapshot.turn ?? 0)}`
      const cached = cache.get(cacheKey)
      if (cached !== undefined) return cached
      const pending = inFlight.get(cacheKey)
      if (pending !== undefined) return pending
      const work = runUtilityTurn(matterRef, snapshot, cacheKey).finally(() => {
        inFlight.delete(cacheKey)
      })
      inFlight.set(cacheKey, work)
      return work
    },
  }
}
