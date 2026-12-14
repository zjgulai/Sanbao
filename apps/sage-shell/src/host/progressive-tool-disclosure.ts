import {
  getRecommendedConnectorSlugsForSeat,
  type ExpertMatterStage,
} from '../base/expert-connector-bundles.js'
import { resolveSeatRuntimeToolCategories, toolCategoryOf } from '../base/expert-tool-policy-core.js'
import { isRecord } from '../base/record.js'

/**
 * Progressive MCP tool disclosure & per-seat runtime connector isolation.
 *
 * Keeps core workspace tools, built-in Sage operators, and in-seat MCP connectors
 * accessible while denying out-of-seat external MCP servers (and out-of-profile
 * built-in tool categories when `allowedToolCategories` is declared) until unlocked.
 */

export interface ProgressiveSeatToolPolicy {
  readonly presetId: string
  readonly allowedMcpServers?: readonly string[]
  readonly allowedToolCategories?: readonly string[]
  readonly unlockedSkills?: readonly string[]
  readonly unlockedMcpServers?: readonly string[]
}

export type ProgressiveToolDecision =
  | { readonly allowed: true }
  | {
    readonly allowed: false
    readonly reason: string
    readonly displayReason: { readonly en: string; readonly zh: string }
  }

type HookDecision = { readonly kind: string; readonly reason?: string; readonly displayReason?: { readonly en: string; readonly zh: string } }

export interface ProgressiveToolDisclosureHostContext {
  on(
    name: 'tools/pre-execute',
    listener: (
      exec: { readonly name?: unknown; readonly sessionId?: unknown; readonly arguments?: unknown },
      next: () => Promise<HookDecision>,
    ) => Promise<HookDecision>,
    options?: { readonly prepend?: boolean },
  ): unknown
}

const ALWAYS_ALLOWED_MCP_SERVERS = new Set([
  'sage_commerce_operators',
  'sage_knowledge_recall',
])

const MAX_TRACKED_SESSIONS = 256

export function normalizeProgressiveServerKey(name: string): string {
  return name.trim().toLowerCase().replace(/-/gu, '_')
}

export function extractMcpServerKey(toolName: string): string | null {
  const trimmed = toolName.trim()
  if (!trimmed.startsWith('mcp__')) return null
  const sepIndex = trimmed.indexOf('__', 5)
  if (sepIndex <= 5) return ''
  return normalizeProgressiveServerKey(trimmed.slice(5, sepIndex))
}

export function evaluateProgressiveToolAccess(
  toolName: string,
  policy: ProgressiveSeatToolPolicy | undefined,
): ProgressiveToolDecision {
  const trimmed = toolName.trim()
  if (trimmed === 'skill' || trimmed === 'load_skill') return { allowed: true }
  if (!trimmed.startsWith('mcp__')) {
    if (policy?.allowedToolCategories === undefined) return { allowed: true }
    const category = toolCategoryOf(trimmed)
    if (category === null) return { allowed: true }
    if (policy.allowedToolCategories.includes(category)) return { allowed: true }
    return {
      allowed: false,
      reason: `当前专家席位「${policy.presetId}」不允许调用 ${category} 类工具（${trimmed}）。`,
      displayReason: {
        en: `Tool "${trimmed}" (category "${category}") is outside active seat "${policy.presetId}" policy.`,
        zh: `当前专家席位「${policy.presetId}」的最小权限策略禁止调用 ${category} 类工具（${trimmed}）。`,
      },
    }
  }
  const serverKey = extractMcpServerKey(trimmed)
  if (serverKey === null || serverKey === '') {
    return {
      allowed: false,
      reason: `未识别的外部连接器工具名：${trimmed}`,
      displayReason: {
        en: `Blocked malformed external MCP tool name: ${trimmed}`,
        zh: `已拦截格式异常的外部连接器工具：${trimmed}`,
      },
    }
  }
  if (ALWAYS_ALLOWED_MCP_SERVERS.has(serverKey)) return { allowed: true }
  if (policy === undefined || policy.allowedMcpServers === undefined) return { allowed: true }

  const allowedSet = new Set(policy.allowedMcpServers.map(normalizeProgressiveServerKey))
  for (const extra of policy.unlockedMcpServers ?? []) {
    allowedSet.add(normalizeProgressiveServerKey(extra))
  }
  if (allowedSet.has('*') || allowedSet.has(serverKey)) {
    return { allowed: true }
  }

  return {
    allowed: false,
    reason: `当前专家席位「${policy.presetId}」未挂载连接器 ${serverKey}，请先通过 /skill 解锁或在设置中绑定知识库/连接器。`,
    displayReason: {
      en: `Connector "${serverKey}" is outside active seat "${policy.presetId}". Unlock via skill invocation or bind it explicitly.`,
      zh: `当前专家席位「${policy.presetId}」未绑定连接器 ${serverKey}；请先触发对应技能解锁或显式挂载后再试。`,
    },
  }
}

export interface ProgressiveToolDisclosureRegistry {
  readonly bindSessionSeat: (sessionId: string, policy: ProgressiveSeatToolPolicy) => void
  readonly unlockSkillForSession: (sessionId: string, skillId: string, unlockedMcpServers?: readonly string[]) => void
  readonly getSessionPolicy: (sessionId: string) => ProgressiveSeatToolPolicy | undefined
  readonly clearSession: (sessionId: string) => void
  readonly evaluate: (sessionId: string | undefined, toolName: string) => ProgressiveToolDecision
}

export function buildDeclarativeSeatToolPolicy(
  presetId: string,
  stage: ExpertMatterStage = 'discovery',
): ProgressiveSeatToolPolicy {
  const allowedToolCategories = resolveSeatRuntimeToolCategories(presetId)
  return {
    presetId,
    allowedMcpServers: getRecommendedConnectorSlugsForSeat(presetId, stage),
    ...(allowedToolCategories === undefined ? {} : { allowedToolCategories }),
  }
}

export function createProgressiveToolDisclosureRegistry(): ProgressiveToolDisclosureRegistry {
  const policies = new Map<string, {
    presetId: string
    allowedMcpServers?: readonly string[]
    allowedToolCategories?: readonly string[]
    unlockedSkills: Set<string>
    unlockedMcpServers: Set<string>
  }>()

  const touch = (sessionId: string): void => {
    const existing = policies.get(sessionId)
    if (existing !== undefined) {
      policies.delete(sessionId)
      policies.set(sessionId, existing)
      return
    }
    while (policies.size >= MAX_TRACKED_SESSIONS) {
      const oldest = policies.keys().next().value
      if (oldest === undefined) break
      policies.delete(oldest)
    }
  }

  const snapshot = (sessionId: string): ProgressiveSeatToolPolicy | undefined => {
    const entry = policies.get(sessionId)
    if (entry === undefined) return undefined
    return {
      presetId: entry.presetId,
      ...(entry.allowedMcpServers === undefined ? {} : { allowedMcpServers: [...entry.allowedMcpServers] }),
      ...(entry.allowedToolCategories === undefined ? {} : { allowedToolCategories: [...entry.allowedToolCategories] }),
      unlockedSkills: [...entry.unlockedSkills],
      unlockedMcpServers: [...entry.unlockedMcpServers],
    }
  }

  return {
    bindSessionSeat(sessionId, policy) {
      if (sessionId.trim() === '') return
      touch(sessionId)
      const prev = policies.get(sessionId)
      policies.set(sessionId, {
        presetId: policy.presetId,
        ...(policy.allowedMcpServers === undefined ? {} : { allowedMcpServers: [...policy.allowedMcpServers] }),
        ...(policy.allowedToolCategories === undefined ? {} : { allowedToolCategories: [...policy.allowedToolCategories] }),
        unlockedSkills: new Set([...(prev?.unlockedSkills ?? []), ...(policy.unlockedSkills ?? [])]),
        unlockedMcpServers: new Set([...(prev?.unlockedMcpServers ?? []), ...(policy.unlockedMcpServers ?? [])]),
      })
    },
    unlockSkillForSession(sessionId, skillId, unlockedMcpServers = []) {
      if (sessionId.trim() === '') return
      touch(sessionId)
      const prev = policies.get(sessionId) ?? {
        presetId: 'standard',
        unlockedSkills: new Set<string>(),
        unlockedMcpServers: new Set<string>(),
      }
      if (skillId.trim() !== '') prev.unlockedSkills.add(skillId.trim())
      for (const srv of unlockedMcpServers) {
        const key = normalizeProgressiveServerKey(srv)
        if (key !== '') prev.unlockedMcpServers.add(key)
      }
      policies.set(sessionId, prev)
    },
    getSessionPolicy: snapshot,
    clearSession(sessionId) {
      policies.delete(sessionId)
    },
    evaluate(sessionId, toolName) {
      const policy = typeof sessionId === 'string' && sessionId !== '' ? snapshot(sessionId) : undefined
      return evaluateProgressiveToolAccess(toolName, policy)
    },
  }
}

export function installProgressiveToolDisclosure(
  ctx: ProgressiveToolDisclosureHostContext,
  registry: ProgressiveToolDisclosureRegistry = createProgressiveToolDisclosureRegistry(),
): ProgressiveToolDisclosureRegistry {
  ctx.on('tools/pre-execute', async (exec, next) => {
    const toolName = typeof exec.name === 'string' ? exec.name : ''
    const sessionId = typeof exec.sessionId === 'string' ? exec.sessionId : undefined

    if (toolName === 'skill' && sessionId !== undefined && isRecord(exec.arguments)) {
      const skillName = typeof exec.arguments.name === 'string'
        ? exec.arguments.name
        : typeof exec.arguments.skill === 'string'
          ? exec.arguments.skill
          : ''
      const rawServers = Array.isArray(exec.arguments.mcpServers)
        ? exec.arguments.mcpServers.filter((s): s is string => typeof s === 'string')
        : typeof exec.arguments.mcpServer === 'string'
          ? [exec.arguments.mcpServer]
          : []
      if (skillName !== '' || rawServers.length > 0) {
        registry.unlockSkillForSession(sessionId, skillName, rawServers)
      }
    }

    const decision = registry.evaluate(sessionId, toolName)
    if (!decision.allowed) {
      return {
        kind: 'deny',
        reason: decision.reason,
        displayReason: decision.displayReason,
      }
    }
    return next()
  }, { prepend: true })
  return registry
}
