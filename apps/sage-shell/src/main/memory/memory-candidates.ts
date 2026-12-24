/**
 * A19: Event-triggered Auto-Memory Distillation & 4-Check Candidate Queue.
 *
 * Stored in `$SAGE_ROOT/memory/candidates.json` (0600) — physically isolated from `memory/items.json`
 * so unapproved candidates NEVER enter `recallMemory` (prevents AP-SYNTH-T12-05 latent injection).
 *
 * Every distilled candidate must pass 4 deterministic gates before staging:
 * 1. Source provenance (`matterRef` non-empty).
 * 2. Canonical ISO timestamp.
 * 3. Conflict / duplicate check against active `items` and pending `candidates`.
 * 4. Outbound secret & PII sanitization (`redactOutboundSecrets` + credential pattern rejection).
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'

import type { MemoryCategory } from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { redactOutboundSecrets } from '../../product/models/relay-hub-engine.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'
import { foldSessionFrames } from '../session/session-channel-fold.js'
import { readSessionPages } from '../session/session-page-chain.js'
import {
  MAX_MEMORY_CANDIDATES,
  readMemoryCandidates,
  writeMemoryCandidates,
  type MemoryCandidateRecord,
} from './memory-candidate-store.js'
import { readMemoryStore, type MemoryItemRecord, type MemoryStoreRead } from './memory-store.js'

export {
  MAX_MEMORY_CANDIDATES,
  MEMORY_CANDIDATES_SCHEMA,
  SAFE_CANDIDATE_ID,
  memoryCandidatesPath,
  readMemoryCandidates,
  writeMemoryCandidates,
} from './memory-candidate-store.js'
export type { MemoryCandidateRecord, MemoryCandidatesRead } from './memory-candidate-store.js'

function tokenSet(text: string): Set<string> {
  const clean = text.toLowerCase().replace(/\s+/gu, '')
  const out = new Set<string>()
  for (let i = 0; i + 1 < clean.length; i += 1) out.add(clean.slice(i, i + 2))
  if (out.size === 0 && clean.length === 1) out.add(clean)
  return out
}

function jaccardOverlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let inter = 0
  for (const item of a) if (b.has(item)) inter += 1
  return inter / (a.size + b.size - inter)
}

const PREF_HINT = /偏好|习惯|以后都|统一用|默认按|不要用|必须先|禁止|切记|教训|踩坑/u
const ABOUT_HINT = /我们公司|主营|目标市场|主力渠道|我的角色|负责/u
const PII_SECRET_HINT = /\b(?:password|passwd|secret|api[_-]?key|private[_-]?key|bearer\s+[A-Za-z0-9._-]+)\b|密码是/iu

function classifyCandidate(text: string): MemoryCategory {
  if (ABOUT_HINT.test(text)) return 'about-me'
  if (PREF_HINT.test(text)) return 'lessons'
  return 'recent-projects'
}

interface RawCandidateSnippet {
  readonly category?: MemoryCategory
  readonly content: string
}

function extractRegexSnippets(goalText: string, assistantReply?: string | null): RawCandidateSnippet[] {
  const rawGoal = goalText
    .replace(/<sage_output_guideline>[\s\S]*?<\/sage_output_guideline>/giu, '')
    .replace(/<sage_context_bar>[\s\S]*?<\/sage_context_bar>/giu, '')
    .trim()
  const rawSnippets: RawCandidateSnippet[] = []
  if (rawGoal.length >= 8) {
    const firstSentence = rawGoal.split(/[。\n！？!?]/u)[0]?.trim() ?? ''
    if (firstSentence.length >= 8) rawSnippets.push({ content: firstSentence.slice(0, 240) })
  }
  if (typeof assistantReply === 'string' && assistantReply.trim() !== '') {
    for (const line of assistantReply.split('\n')) {
      const cleaned = line.replace(/^[-*>#\d.\s]+/u, '').trim()
      if (cleaned.length >= 12 && cleaned.length <= 240 && PREF_HINT.test(cleaned)) {
        rawSnippets.push({ content: cleaned })
        if (rawSnippets.length >= 3) break
      }
    }
  }
  return rawSnippets
}

function stageDistilledSnippets(
  root: string,
  store: Extract<MemoryStoreRead, { readonly state: 'read' }>,
  existingCandidates: readonly MemoryCandidateRecord[],
  matterRef: string,
  createdAt: string,
  snippets: readonly RawCandidateSnippet[],
):
  | { readonly state: 'skipped'; readonly reason: 'nothing-distillable' }
  | { readonly state: 'staged'; readonly added: readonly MemoryCandidateRecord[] }
  | { readonly state: 'unavailable' } {
  const staged: MemoryCandidateRecord[] = []
  const takenIds = new Set(existingCandidates.map((c) => c.candidateId))

  for (const snippet of snippets.slice(0, 3)) {
    // Check 4: Privacy & Secret Sanitization
    if (PII_SECRET_HINT.test(snippet.content)) continue
    const redacted = redactOutboundSecrets(snippet.content)
    if (redacted.redactedCount > 0) continue
    const sanitized = redacted.redactedText.trim()
    if (sanitized.length < 8 || sanitized.length > 500) continue

    // Check 3: Conflict & Duplicate detection against active items and pending candidates
    const candidateTokens = tokenSet(sanitized)
    const duplicatePending = existingCandidates.some((c) =>
      c.content === sanitized || jaccardOverlap(candidateTokens, tokenSet(c.content)) >= 0.85)
    if (duplicatePending) continue

    let conflictMemoryId: string | null = null
    let exactActive = false
    for (const item of store.items as readonly MemoryItemRecord[]) {
      if (item.content === sanitized) { exactActive = true; break }
      const overlap = jaccardOverlap(candidateTokens, tokenSet(item.content))
      if (overlap >= 0.9) { exactActive = true; break }
      if (overlap >= 0.55 && conflictMemoryId === null) conflictMemoryId = item.memoryId
    }
    if (exactActive) continue

    let candidateId = ''
    for (let i = 0; i < 8; i += 1) {
      const candidate = `MCAND-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`
      if (!takenIds.has(candidate)) { candidateId = candidate; takenIds.add(candidate); break }
    }
    if (candidateId === '') continue

    staged.push({
      candidateId,
      category: snippet.category ?? classifyCandidate(sanitized),
      content: sanitized,
      source: { kind: 'auto-distill', refId: matterRef.slice(0, 120), label: `自动提炼 · ${matterRef.slice(0, 24)}` },
      conflictMemoryId,
      distillModel: store.settings.distillModel,
      createdAt,
    })
  }

  if (staged.length === 0) return { state: 'skipped', reason: 'nothing-distillable' }

  const merged = [...staged, ...existingCandidates].slice(0, MAX_MEMORY_CANDIDATES)
  if (!writeMemoryCandidates(root, merged)) return { state: 'unavailable' }
  return { state: 'staged', added: staged }
}

/**
 * A19: Extract & 4-check validate candidate memories at turn completion when `autoMemory` is enabled.
 */
export function distillTurnMemoryCandidates(root: string, input: {
  readonly matterRef: string
  readonly goalText: string
  readonly assistantReply?: string | null
  readonly now?: string
}):
  | { readonly state: 'skipped'; readonly reason: 'auto-memory-disabled' | 'invalid-provenance' | 'nothing-distillable' }
  | { readonly state: 'staged'; readonly added: readonly MemoryCandidateRecord[] }
  | { readonly state: 'unavailable' } {
  const matterRef = input.matterRef.trim()
  if (matterRef === '') return { state: 'skipped', reason: 'invalid-provenance' }

  const store = readMemoryStore(root)
  if (store.state !== 'read') return { state: 'unavailable' }
  if (!store.settings.autoMemory) return { state: 'skipped', reason: 'auto-memory-disabled' }

  const existingCandidates = readMemoryCandidates(root)
  if (existingCandidates.state !== 'read') return { state: 'unavailable' }

  const createdAt = input.now ?? new Date().toISOString()
  if (Number.isNaN(Date.parse(createdAt))) return { state: 'skipped', reason: 'invalid-provenance' }

  const rawSnippets = extractRegexSnippets(input.goalText, input.assistantReply)
  return stageDistilledSnippets(root, store, existingCandidates.candidates, matterRef, createdAt, rawSnippets)
}

export interface MemoryDistillLlmDeps {
  readonly invokeModel?: (request: { readonly model: string; readonly prompt: string; readonly timeoutMs: number }) => Promise<string | null>
}

export function parseLlmDistillCandidates(rawText: string): readonly RawCandidateSnippet[] {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/u.exec(rawText)
  let candidateText = fenced?.[1]
  if (candidateText === undefined) {
    const start = rawText.indexOf('[')
    const end = rawText.lastIndexOf(']')
    candidateText = start >= 0 && end > start ? rawText.slice(start, end + 1) : undefined
  }
  if (candidateText === undefined || candidateText.trim() === '') return []
  let parsed: unknown
  try { parsed = JSON.parse(candidateText) } catch { return [] }
  if (!Array.isArray(parsed)) return []

  const validCats = new Set<MemoryCategory>(['about-me', 'recent-projects', 'lessons'])
  const out: RawCandidateSnippet[] = []
  for (const item of parsed) {
    if (typeof item === 'string') {
      const content = item.replace(/\s+/gu, ' ').trim()
      if (content.length >= 8 && content.length <= 300) out.push({ content })
    } else if (isRecord(item) && typeof item.content === 'string') {
      const content = item.content.replace(/\s+/gu, ' ').trim()
      if (content.length < 8 || content.length > 300) continue
      const category = typeof item.category === 'string' && validCats.has(item.category as MemoryCategory)
        ? (item.category as MemoryCategory)
        : undefined
      out.push(category === undefined ? { content } : { category, content })
    }
    if (out.length >= 3) break
  }
  return out
}

function buildDistillPrompt(goalText: string, assistantReply?: string | null): string {
  const goal = goalText
    .replace(/<sage_output_guideline>[\s\S]*?<\/sage_output_guideline>/giu, '')
    .replace(/<sage_context_bar>[\s\S]*?<\/sage_context_bar>/giu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 600)
  const reply = (assistantReply ?? '').replace(/\s+/gu, ' ').trim().slice(0, 1200)
  return [
    '你是桌面工作台长期记忆提炼器。从下面对话回合中提炼 0 到 3 条值得跨会话保留的用户稳定偏好、经营背景或经验教训。',
    '严格要求：',
    '1. 仅输出 JSON 数组，元素格式为 {"category":"about-me"|"recent-projects"|"lessons","content":"简洁中文陈述"}；',
    '2. 每条 12 到 160 字，禁止包含任何密钥、Token、密码、邮箱、手机号或临时寒暄；',
    '3. 没有值得长期保留的信息时输出 []。',
    `用户目标：${goal || '未提供'}`,
    `助手回复：${reply || '未提供'}`,
  ].join('\n')
}

export async function distillTurnMemoryCandidatesAsync(
  root: string,
  input: {
    readonly matterRef: string
    readonly goalText: string
    readonly assistantReply?: string | null
    readonly now?: string
  },
  llmDeps?: MemoryDistillLlmDeps,
): Promise<
  | { readonly state: 'skipped'; readonly reason: 'auto-memory-disabled' | 'invalid-provenance' | 'nothing-distillable' }
  | { readonly state: 'staged'; readonly added: readonly MemoryCandidateRecord[]; readonly mode: 'llm' | 'regex-fallback' }
  | { readonly state: 'unavailable' }
> {
  const matterRef = input.matterRef.trim()
  if (matterRef === '') return { state: 'skipped', reason: 'invalid-provenance' }

  const store = readMemoryStore(root)
  if (store.state !== 'read') return { state: 'unavailable' }
  if (!store.settings.autoMemory) return { state: 'skipped', reason: 'auto-memory-disabled' }

  const existingCandidates = readMemoryCandidates(root)
  if (existingCandidates.state !== 'read') return { state: 'unavailable' }

  const createdAt = input.now ?? new Date().toISOString()
  if (Number.isNaN(Date.parse(createdAt))) return { state: 'skipped', reason: 'invalid-provenance' }

  let snippets: readonly RawCandidateSnippet[] = []
  let mode: 'llm' | 'regex-fallback' = 'regex-fallback'
  if (typeof llmDeps?.invokeModel === 'function') {
    try {
      const raw = await llmDeps.invokeModel({
        model: store.settings.distillModel,
        prompt: buildDistillPrompt(input.goalText, input.assistantReply),
        timeoutMs: 10_000,
      })
      if (typeof raw === 'string' && raw.trim() !== '') {
        const parsed = parseLlmDistillCandidates(raw)
        if (parsed.length > 0) {
          snippets = parsed
          mode = 'llm'
        }
      }
    } catch {
      // Fallback gracefully to regex extractor below.
    }
  }
  if (snippets.length === 0) {
    snippets = extractRegexSnippets(input.goalText, input.assistantReply)
    mode = 'regex-fallback'
  }
  const result = stageDistilledSnippets(root, store, existingCandidates.candidates, matterRef, createdAt, snippets)
  if (result.state !== 'staged') return result
  return { state: 'staged', added: result.added, mode }
}

export function resolveDistillModelChoice(rawModel: string): { readonly provider: string; readonly model: string } | null {
  const trimmed = rawModel.trim()
  if (trimmed === '' || trimmed === 'sage-standard') return null
  const slashIdx = trimmed.indexOf('/')
  if (slashIdx > 0 && slashIdx < trimmed.length - 1) {
    return { provider: trimmed.slice(0, slashIdx).trim(), model: trimmed.slice(slashIdx + 1).trim() }
  }
  const lower = trimmed.toLowerCase()
  if (lower.startsWith('deepseek')) return { provider: 'deepseek', model: trimmed }
  if (lower.startsWith('claude-')) return { provider: 'anthropic', model: trimmed }
  if (lower.startsWith('gpt-') || /^o[134](?:$|-)/u.test(lower)) return { provider: 'openai', model: trimmed }
  return null
}

/** BC-17: scratch utility session bridge invoker with distillModel routing and BC-06 try/finally cancel cleanup. */
export function createBridgeDistillInvoker(deps: {
  readonly callBridge: BridgeCaller
  readonly scratchDir: string
  readonly nextId?: () => string
  readonly pollMs?: number
}): NonNullable<MemoryDistillLlmDeps['invokeModel']> {
  const nextId = deps.nextId ?? randomUUID
  const pollMs = deps.pollMs ?? 300
  return async ({ model, prompt, timeoutMs }) => {
    try { mkdirSync(deps.scratchDir, { recursive: true, mode: 0o700 }) } catch { return null }
    const created = asBridgeAnswer(await deps.callBridge('session/create', [{ cwd: deps.scratchDir }]).catch(() => null))
    if (!created.ok || !isRecord(created.result) || typeof created.result.sessionId !== 'string' || created.result.sessionId === '') {
      return null
    }
    const sessionId = created.result.sessionId
    let settled = false
    try {
      const choice = resolveDistillModelChoice(model)
      if (choice !== null) {
        await deps.callBridge('session/select-model', [{
          sessionId,
          provider: choice.provider,
          model: choice.model,
        }]).catch(() => null)
      }
      const sent = asBridgeAnswer(await deps.callBridge('session/prompt', [{
        requestId: `distill-${nextId()}`,
        sessionId,
        mode: 'queue',
        text: prompt,
      }]).catch(() => null))
      if (!sent.ok || !isRecord(sent.result) || sent.result.accepted !== true) return null
      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        const pages = await readSessionPages({ callBridge: deps.callBridge }, { sessionId, maxMessages: 100 }).catch(() => null)
        if (pages !== null && pages.ok) {
          const fold = foldSessionFrames(pages.events.map((event) => ({ type: 'event', event })))
          if (fold.executingTurn === null && fold.lastTurnEnd !== null) {
            settled = true
            return fold.lastTurnEnd === 'completed' ? fold.assistantText : null
          }
        }
        await new Promise<void>((resolve) => setTimeout(resolve, pollMs))
      }
      return null
    } finally {
      if (!settled) {
        await deps.callBridge('session/cancel', [{ sessionId }]).catch(() => undefined)
      }
    }
  }
}
