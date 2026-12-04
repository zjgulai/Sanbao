/**
 * Figma kickoff 规划卡（帧 04）：为开工确认卡生成七段结构化计划。
 *
 * 通道已验证可行（2026-11-14 侦察）：`session/create` 不要求 matterRef——host 会话可以
 * 不受事项绑定存在。本模块驱动一条「工具会话」：在 $SAGE_ROOT 下的专用 scratch 目录建
 * 会话 → 发一条要求纯 JSON 输出的规划 prompt → 用 `session/page` 轮询到 `turn/end` →
 * 折叠出最后一条 `assistant/message` → 抽取并校验七段字段。
 *
 * 诚实边界（决策 Note 同述）：
 *  - 会话无删除 API，每次规划留下一个单回合 host 会话；`session/search` 可能命中其转录。
 *  - 这是一次完整 agent 回合（可带工具），不是单次 completion；超时取消并如实报 unavailable。
 *  - 计划是模型生成的草稿——调用方必须标注「AI 生成，确认前可编辑」，不得冒充确定性规格。
 *  - 任何一步失败都回答具名 unavailable，绝不伪造计划字段。
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import type { KickoffPlan, KickoffPlanOutcome } from '../../appservice/contracts.js'
import type { DraftGate } from '../matter/draft-store.js'
import { foldSessionFrames } from './session-channel.js'
import { readSessionPages } from './session-page-chain.js'
import { isRecord } from '../../base/record.js'
import { asBridgeAnswer } from '../runtime/bridge-answer.js'

export interface KickoffPlannerDeps {
  /** Raw host bridge — same seam session-channel uses (`host.bridgeCall`). */
  readonly callBridge: (endpoint: string, payload?: readonly unknown[]) => Promise<unknown>
  /** Scratch cwd the utility session runs in — kept inside $SAGE_ROOT, never a user workspace. */
  readonly scratchDir: string
  readonly nextId: () => string
  readonly now?: () => number
  readonly sleep?: (ms: number) => Promise<void>
  /** Wall-clock budget for the whole plan turn; default 90s. */
  readonly timeoutMs?: number
  /** Page poll cadence; default 1.5s. */
  readonly pollMs?: number
}

const PLAN_FIELDS = ['goal', 'scope', 'deliverable', 'constraints', 'acceptance', 'capabilityGaps', 'executionPlan'] as const
const MAX_FIELD_CHARS = 4_000
const MAX_TOTAL_CHARS = 24_000
const DEFAULT_TIMEOUT_MS = 90_000
const DEFAULT_POLL_MS = 1_500
const MAX_PAGE_FAILURES = 3

async function bridgeCall(deps: KickoffPlannerDeps, endpoint: string, payload: readonly unknown[]): Promise<{ readonly ok: true, readonly result: unknown } | { readonly ok: false, readonly code: string }> {
  try {
    return asBridgeAnswer(await deps.callBridge(endpoint, payload))
  } catch (error) {
    return {
      ok: false,
      code: isRecord(error) && typeof error.code === 'string' && error.code !== '' ? error.code : 'bridge-host-not-ready',
    }
  }
}

function buildPrompt(goal: string): string {
  return [
    '你是 Sage 的开工规划助手。根据下面的任务目标，输出一份结构化开工计划。',
    '只输出一个 JSON 对象，不要输出任何其他文字、解释或 Markdown 代码围栏。',
    'JSON 必须包含以下 7 个字符串字段：',
    '- goal：任务目标（一句话复述）',
    '- scope：范围（做什么、不做什么）',
    '- deliverable：交付物形态',
    '- constraints：约束条件（无则写「无」）',
    '- acceptance：验收清单（用「；」分隔的可检验条目）',
    '- capabilityGaps：当前能力缺口（无则写「无」）',
    '- executionPlan：执行计划（按步骤，用「；」分隔）',
    '任务目标：',
    goal,
  ].join('\n')
}

/** Pull the JSON object out of the assistant text: a fenced block wins, else the widest
 *  brace span. Anything unparseable is a named failure, never a partial plan. */
function extractPlanJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/u.exec(text)
  let candidate: string | undefined = fenced?.[1]
  if (candidate === undefined) {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    candidate = start >= 0 && end > start ? text.slice(start, end + 1) : undefined
  }
  if (candidate === undefined || candidate.trim() === '') return undefined
  try {
    return JSON.parse(candidate)
  } catch {
    return undefined
  }
}

function parsePlan(text: string): KickoffPlanOutcome {
  const parsed = extractPlanJson(text)
  if (!isRecord(parsed)) return { state: 'unavailable', code: 'kickoff-plan-unparseable' }
  const plan: Record<string, string> = {}
  let total = 0
  for (const field of PLAN_FIELDS) {
    const value = parsed[field]
    if (typeof value !== 'string' || value.trim() === '' || value.length > MAX_FIELD_CHARS) {
      return { state: 'unavailable', code: 'kickoff-plan-unparseable' }
    }
    plan[field] = value
    total += value.length
  }
  if (total > MAX_TOTAL_CHARS) return { state: 'unavailable', code: 'kickoff-plan-unparseable' }
  return { state: 'read', plan: plan as unknown as KickoffPlan }
}

export function createKickoffPlanner(deps: KickoffPlannerDeps) {
  const now = deps.now ?? (() => Date.now())
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const pollMs = deps.pollMs ?? DEFAULT_POLL_MS

  return {
    async plan(goal: string): Promise<KickoffPlanOutcome> {
      const trimmed = goal.trim()
      if (trimmed === '' || trimmed.length > 16_384) return { state: 'unavailable', code: 'kickoff-plan-goal-invalid' }
      try {
        mkdirSync(deps.scratchDir, { recursive: true, mode: 0o700 })
      } catch {
        return { state: 'unavailable', code: 'kickoff-plan-scratch-unavailable' }
      }

      const created = await bridgeCall(deps, 'session/create', [{ cwd: deps.scratchDir }])
      if (!created.ok) return { state: 'unavailable', code: created.code }
      const sessionId = isRecord(created.result) && typeof created.result.sessionId === 'string' && created.result.sessionId !== ''
        ? created.result.sessionId
        : undefined
      if (sessionId === undefined) return { state: 'unavailable', code: 'bridge-answer-unrecognised' }

      const prompted = await bridgeCall(deps, 'session/prompt', [{
        requestId: `kickoff-${deps.nextId()}`,
        sessionId,
        mode: 'queue',
        text: buildPrompt(trimmed),
      }])
      if (!prompted.ok) return { state: 'unavailable', code: prompted.code }
      const accepted = isRecord(prompted.result) && prompted.result.accepted === true
      if (!accepted) return { state: 'unavailable', code: 'bridge-answer-unrecognised' }

      const deadline = now() + timeoutMs
      let pageFailures = 0
      for (;;) {
        const pages = await readSessionPages(
          { callBridge: (endpoint, payload) => deps.callBridge(endpoint, payload) },
          { sessionId, maxMessages: 200 },
        )
        if (!pages.ok) {
          pageFailures += 1
          if (pageFailures >= MAX_PAGE_FAILURES) return { state: 'unavailable', code: pages.code }
        } else {
          pageFailures = 0
          const fold = foldSessionFrames(pages.events.map((event) => ({ type: 'event', event })))
          if (fold.executingTurn === null && fold.lastTurnEnd !== null) {
            if (fold.lastTurnEnd !== 'completed') {
              return { state: 'unavailable', code: `kickoff-plan-turn-${fold.lastTurnEnd}` }
            }
            if (fold.assistantText === null || fold.assistantText.trim() === '') {
              return { state: 'unavailable', code: 'kickoff-plan-empty-reply' }
            }
            return parsePlan(fold.assistantText)
          }
        }
        if (now() >= deadline) {
          // Best effort: a stuck turn keeps burning tokens until cancelled.
          await bridgeCall(deps, 'session/cancel', [{ sessionId }])
          return { state: 'unavailable', code: 'kickoff-plan-timeout' }
        }
        await sleep(pollMs)
      }
    },
  }
}

/** index.ts 装配面：规划只读草稿目标文本（locked→missing、unreadable→具名 unavailable，
 *  绝不把损坏账本读成「无草稿」）+ 一次性工具会话规划器。scratch cwd 在 $SAGE_ROOT 下。 */
export function kickoffDraftPorts(input: {
  readonly sageRoot: string
  readonly callBridge: (endpoint: string, payload?: readonly unknown[]) => Promise<unknown>
  readonly nextId: () => string
  readonly listDrafts: () => DraftGate
}) {
  return {
    draftKickoffGoal: (request: { readonly draftId: string }) => {
      const gate = input.listDrafts()
      if (gate.state === 'locked') return { state: 'missing' as const }
      if (gate.state === 'unreadable') return { state: 'unavailable' as const, code: gate.code }
      const record = gate.drafts.find((draft) => draft.draftId === request.draftId)
      return record === undefined
        ? { state: 'missing' as const }
        : { state: 'read' as const, goal: record.fields.goal }
    },
    kickoffPlanner: createKickoffPlanner({
      callBridge: input.callBridge,
      scratchDir: join(input.sageRoot, 'kickoff-planning'),
      nextId: input.nextId,
    }),
  }
}
