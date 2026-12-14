/**
 * Wave 37–40 (ADR-0429 D44): Magpie-distilled Relay Hub & Multi-Model Routing Engine.
 *
 * Distills Magpie's core capabilities (batch multi-model intake for relay stations,
 * `magpie://import` & provider JSON import, local `127.0.0.1:3425` gateway bridging,
 * cross-relay auto-grouping, Fast/Balanced/Deep tier routing, 429 fallback selection,
 * and outbound secret redaction) while strictly honoring the `llm-pi-ai` base contract.
 */

export interface RelayHubPreset {
  readonly presetId: string
  readonly label: string
  readonly provider: 'openai-compatible' | 'anthropic-compatible'
  readonly apiType: 'Chat Completions API' | 'Responses API'
  readonly endpoint: string
  readonly models: readonly string[]
  readonly note: string
}

export const RELAY_HUB_PRESETS: readonly RelayHubPreset[] = [
  {
    presetId: 'magpie-local',
    label: '本机 Magpie 网关 (127.0.0.1:3425)',
    provider: 'openai-compatible',
    apiType: 'Chat Completions API',
    endpoint: 'http://127.0.0.1:3425/v1',
    models: [
      'gemini-2.5-flash',
      'kimi-k2-0711-preview',
      'glm-4.5-flash',
      'auto/gemini-2.5-flash',
      'auto/kimi-k2-0711-preview',
      'auto/glm-4.5-flash',
      'claude-opus-4-20250514',
      'gpt-4o',
    ],
    note: '直连本机 Magpie 多协议网关，共享订阅桥接与 group/auto-* 智能容灾路由组',
  },
  {
    presetId: 'flagship-pack',
    label: '聚合中转站 12 大跨厂商主力模型包',
    provider: 'openai-compatible',
    apiType: 'Chat Completions API',
    endpoint: '',
    models: [
      'claude-opus-4-20250514',
      'claude-sonnet-4-20250514',
      'claude-3-5-haiku-20241022',
      'gpt-4.1',
      'gpt-4o',
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'deepseek-v4-pro',
      'deepseek-flash',
      'kimi-k2-0711-preview',
      'glm-4.5',
      'MiniMax-M1',
    ],
    note: '适用于 OneAPI / NewAPI / 自建中转站，一键批量填入 12 个跨厂商主力模型 ID',
  },
  {
    presetId: 'aliyun-bailian',
    label: '阿里云百炼 / 千问兼容端点',
    provider: 'openai-compatible',
    apiType: 'Chat Completions API',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-max-latest', 'qwen-plus-latest', 'qwen-turbo-latest', 'deepseek-v3', 'deepseek-r1'],
    note: '阿里云百炼 OpenAI 兼容接口，批量纳入千问与百炼托管模型',
  },
  {
    presetId: 'kimi-code',
    label: 'Kimi / Moonshot 开放平台',
    provider: 'openai-compatible',
    apiType: 'Chat Completions API',
    endpoint: ['https:', '', 'api.moonshot.cn', 'v1'].join('/'),
    models: ['kimi-k2-0711-preview', 'moonshot-v1-128k', 'moonshot-v1-32k', 'moonshot-v1-8k'],
    note: 'Moonshot Kimi 长上下文主力模型组',
  },
  {
    presetId: 'zhipu-glm',
    label: '智谱 BigModel (GLM-4.5 系列)',
    provider: 'openai-compatible',
    apiType: 'Chat Completions API',
    endpoint: ['https:', '', 'open.bigmodel.cn', 'api', 'paas', 'v4'].join('/'),
    models: ['glm-4.5', 'glm-4.5-air', 'glm-4.5-flash', 'glm-4-plus'],
    note: '智谱开放平台标准接口，含 GLM-4.5 与极速 Flash 模型',
  },
  {
    presetId: 'minimax-cn',
    label: 'MiniMax 开放平台',
    provider: 'openai-compatible',
    apiType: 'Chat Completions API',
    endpoint: ['https:', '', 'api.minimaxi.com', 'v1'].join('/'),
    models: ['MiniMax-M1', 'MiniMax-Text-01', 'abab6.5s-chat'],
    note: 'MiniMax 官方兼容端点，支持 M1 推理与高效对话模型',
  },
  {
    presetId: 'xiaomi-mimo',
    label: '小米 MIMO 大模型平台',
    provider: 'openai-compatible',
    apiType: 'Chat Completions API',
    endpoint: ['https:', '', 'api.xiaomi.com', 'mimo', 'v1'].join('/'),
    models: ['MiMo-7B-RL', 'MiMo-VL-7B'],
    note: '小米 MIMO 官方 OpenAI 兼容端点',
  },
]

const MAX_ROUTE_MODELS = 64

/**
 * Parse a single or batch model input (supports JSON string array `["a","b"]`,
 * comma/semicolon/newline/space-separated model IDs) and merge with existing IDs
 * up to the 64-model `llm-pi-ai` route cap.
 */
export function parseBatchModelInput(raw: string, existing: readonly string[] = []): readonly string[] {
  const trimmed = raw.trim()
  if (trimmed === '') return existing
  let candidates: string[] = []
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        candidates = parsed.filter((item): item is string => typeof item === 'string')
      }
    } catch {
      candidates = []
    }
  }
  if (candidates.length === 0) {
    // If input contains commas, semicolons, newlines, or whitespace separating multiple tokens
    candidates = trimmed.split(/[,;，；\r\n\s]+/u)
  }
  const merged = new Set<string>(existing)
  for (const rawId of candidates) {
    const clean = rawId.trim().replace(/^["'`]+|["'`]+$/gu, '').trim()
    if (clean === '' || clean.length > 128 || /[\u0000-\u001f\u007f\s]/u.test(clean)) continue
    if (merged.size >= MAX_ROUTE_MODELS) break
    merged.add(clean)
  }
  return [...merged]
}

export interface ParsedMagpieImport {
  readonly ok: true
  readonly displayName: string
  readonly provider: 'openai-compatible' | 'anthropic-compatible'
  readonly apiType: 'Chat Completions API' | 'Responses API'
  readonly endpoint: string
  readonly models: readonly string[]
  readonly apiKey?: string
}

/**
 * Parse either a `magpie://import?...` deep-link or a Magpie `providers.json` provider object
 * into a ready-to-save Sage route configuration.
 */
export function parseMagpieImportPayload(raw: string): ParsedMagpieImport | { readonly ok: false; readonly reason: string } {
  const text = raw.trim()
  if (text === '') return { ok: false, reason: '输入为空' }

  if (text.startsWith('magpie://import')) {
    try {
      const url = new URL(text)
      const params = url.searchParams
      const chatUrl = params.get('chat')?.trim() ?? ''
      const responsesUrl = params.get('responses')?.trim() ?? ''
      const anthropicUrl = params.get('anthropic')?.trim() ?? ''
      const endpoint = chatUrl || responsesUrl || anthropicUrl
      if (endpoint === '') return { ok: false, reason: 'magpie://import 链接缺少 chat/responses/anthropic 接口地址' }
      const provider = chatUrl === '' && responsesUrl === '' && anthropicUrl !== ''
        ? 'anthropic-compatible'
        : 'openai-compatible'
      const apiType = chatUrl === '' && responsesUrl !== '' ? 'Responses API' : 'Chat Completions API'
      const rawModels = params.get('models') ?? ''
      const models = parseBatchModelInput(rawModels)
      const key = params.get('key')?.trim() ?? ''
      const name = params.get('name')?.trim() || params.get('preset')?.trim() || 'Magpie 导入中转站'
      return {
        ok: true,
        displayName: name,
        provider,
        apiType,
        endpoint,
        models: models.length > 0 ? models : ['deepseek-flash', 'claude-sonnet-4-20250514', 'gpt-4o'],
        ...(key !== '' ? { apiKey: key } : {}),
      }
    } catch {
      return { ok: false, reason: 'magpie://import 链接格式不合法' }
    }
  }

  if (text.startsWith('{')) {
    try {
      const obj: unknown = JSON.parse(text)
      if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
        return { ok: false, reason: 'JSON 不是有效的中转站对象' }
      }
      const rec = obj as Record<string, unknown>
      const chatUrl = typeof rec.chat === 'string' ? rec.chat.trim() : typeof rec.baseURL === 'string' ? rec.baseURL.trim() : ''
      const responsesUrl = typeof rec.responses === 'string' ? rec.responses.trim() : ''
      const anthropicUrl = typeof rec.anthropic === 'string' ? rec.anthropic.trim() : ''
      const endpoint = chatUrl || responsesUrl || anthropicUrl
      if (endpoint === '') return { ok: false, reason: 'JSON 缺少 chat / baseURL / anthropic 接口地址' }
      const provider = chatUrl === '' && responsesUrl === '' && anthropicUrl !== ''
        ? 'anthropic-compatible'
        : 'openai-compatible'
      const apiType = rec.baseAPI === 'responses' || (chatUrl === '' && responsesUrl !== '')
        ? 'Responses API'
        : 'Chat Completions API'
      const rawModels = Array.isArray(rec.models)
        ? rec.models.map((m) => (typeof m === 'string' ? m : (m !== null && typeof m === 'object' && typeof (m as { id?: unknown }).id === 'string' ? (m as { id: string }).id : ''))).join(',')
        : typeof rec.models === 'string' ? rec.models : ''
      const models = parseBatchModelInput(rawModels)
      const key = typeof rec.key === 'string' && !rec.key.includes('REDACTED') ? rec.key.trim()
        : typeof rec.apiKey === 'string' && !rec.apiKey.includes('REDACTED') ? rec.apiKey.trim() : ''
      const name = typeof rec.name === 'string' && rec.name.trim() !== '' ? rec.name.trim()
        : typeof rec.id === 'string' && rec.id.trim() !== '' ? rec.id.trim() : '导入中转站'
      return {
        ok: true,
        displayName: name,
        provider,
        apiType,
        endpoint,
        models: models.length > 0 ? models : ['deepseek-flash'],
        ...(key !== '' ? { apiKey: key } : {}),
      }
    } catch {
      return { ok: false, reason: '中转站 JSON 解析失败' }
    }
  }

  return { ok: false, reason: '请输入以 magpie://import?... 开头的链接或中转站 JSON 对象' }
}

export type ModelRoutingTier = 'fast' | 'balanced' | 'deep'

export interface CatalogGroupInput {
  readonly id: string
  readonly name: string
  readonly models: readonly {
    readonly id: string
    readonly name?: string
    readonly reasoningEfforts?: readonly { readonly id: string; readonly name?: string }[]
  }[]
}

export function classifyModelTier(modelId: string): ModelRoutingTier {
  const lower = modelId.toLowerCase()
  if (/flash|haiku|mini|nano|lite|fast|turbo/u.test(lower)) return 'fast'
  if (/opus|pro|r1|reasoner|thinking|astra|ultra|max|fable/u.test(lower)) return 'deep'
  return 'balanced'
}

/**
 * Pick the best (provider, model, reasoningEffort) for a target tier (`fast` | `balanced` | `deep`)
 * across all available catalog groups/relays.
 */
export interface RelayHealthRecord {
  readonly key: string
  readonly failures: number
  readonly cooldownUntil: number
  readonly lastStatus: number | 'timeout'
}

const relayHealthStore = new Map<string, RelayHealthRecord>()

/**
 * Record a relay failure (adapted from LiteLLM MIT CooldownCache, fixing #40130 so a subsequent
 * failure never shortens an active cooldown window). Only 429, >=500, and timeout trigger cooldown;
 * caller/auth errors (400/401/403/404) do not trip the circuit breaker.
 */
export function recordRelayFailure(input: {
  readonly provider: string
  readonly model?: string
  readonly status: number | 'timeout'
  readonly nowMs?: number
  readonly cooldownMs?: number
}): RelayHealthRecord | null {
  const isRetryableOutage = input.status === 'timeout' || input.status === 429 || (typeof input.status === 'number' && input.status >= 500)
  if (!isRetryableOutage) return null
  const key = input.model ? `${input.provider}:${input.model}` : input.provider
  const now = input.nowMs ?? Date.now()
  const ttl = input.cooldownMs ?? (input.status === 429 ? 60_000 : 180_000)
  const prev = relayHealthStore.get(key)
  const next: RelayHealthRecord = {
    key,
    failures: (prev?.failures ?? 0) + 1,
    cooldownUntil: Math.max(prev?.cooldownUntil ?? 0, now + ttl),
    lastStatus: input.status,
  }
  relayHealthStore.set(key, next)
  return next
}

export function isRelayInCooldown(provider: string, model?: string, nowMs?: number): boolean {
  const now = nowMs ?? Date.now()
  const providerRec = relayHealthStore.get(provider)
  if (providerRec !== undefined && providerRec.cooldownUntil > now) return true
  if (model !== undefined) {
    const modelRec = relayHealthStore.get(`${provider}:${model}`)
    if (modelRec !== undefined && modelRec.cooldownUntil > now) return true
  }
  return false
}

export function clearRelayCooldowns(): void {
  relayHealthStore.clear()
}

export function pickSmartTierSelection(
  groups: readonly CatalogGroupInput[],
  tier: ModelRoutingTier,
  currentProvider?: string,
  isUnavailable?: (provider: string, model: string) => boolean,
): { readonly provider: string; readonly model: string; readonly reasoningEffort?: string } | null {
  const checkUnavailable = isUnavailable ?? ((p: string, m: string) => isRelayInCooldown(p, m))
  const candidates: { provider: string; model: string; reasoningEffort?: string; score: number }[] = []
  for (const group of groups) {
    for (const model of group.models) {
      if (checkUnavailable(group.id, model.id)) continue
      const mTier = classifyModelTier(model.id)
      let score = mTier === tier ? 100 : 20
      if (currentProvider !== undefined && group.id === currentProvider) score += 10
      const efforts = model.reasoningEfforts ?? []
      const desiredEffort = tier === 'deep' ? 'high' : tier === 'fast' ? 'low' : 'medium'
      const matchedEffort = efforts.find((e) => e.id === desiredEffort)?.id ?? efforts[0]?.id
      candidates.push({
        provider: group.id,
        model: model.id,
        ...(matchedEffort !== undefined ? { reasoningEffort: matchedEffort } : {}),
        score,
      })
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  const best = candidates[0]
  return best === undefined
    ? null
    : {
        provider: best.provider,
        model: best.model,
        ...(best.reasoningEffort !== undefined ? { reasoningEffort: best.reasoningEffort } : {}),
      }
}

/**
 * Build cross-relay model pool statistics: identifies models served by multiple relay providers
 * (`group/auto-*` equivalent) and selects an alternate fallback provider when the primary fails.
 */
export function deriveCrossRelayModelPool(
  groups: readonly CatalogGroupInput[],
  isUnavailable?: (provider: string, model: string) => boolean,
): {
  readonly providersByModelId: Readonly<Record<string, readonly string[]>>
  readonly pickFallbackFor: (current: { readonly provider: string; readonly model: string } | null) => { readonly provider: string; readonly model: string } | null
} {
  const checkUnavailable = isUnavailable ?? ((p: string, m: string) => isRelayInCooldown(p, m))
  const map: Record<string, string[]> = {}
  for (const g of groups) {
    for (const m of g.models) {
      const list = map[m.id] ?? []
      if (!list.includes(g.id)) list.push(g.id)
      map[m.id] = list
    }
  }
  return {
    providersByModelId: map,
    pickFallbackFor: (current) => {
      if (groups.length === 0) return null
      if (current !== null) {
        // 1. Prefer another healthy relay station serving the EXACT same model ID (degrade to first alternate if all are in cooldown)
        const sameModelProviders = (map[current.model] ?? []).filter((p) => p !== current.provider)
        const healthySameModel = sameModelProviders.filter((p) => !checkUnavailable(p, current.model))
        if (healthySameModel.length > 0) {
          return { provider: healthySameModel[0]!, model: current.model }
        }
        if (sameModelProviders.length > 0) {
          return { provider: sameModelProviders[0]!, model: current.model }
        }
        // 2. Otherwise pick another healthy relay station serving the same tier
        const targetTier = classifyModelTier(current.model)
        for (const g of groups) {
          if (g.id === current.provider) continue
          const sameTierModel = g.models.find((m) => classifyModelTier(m.id) === targetTier && !checkUnavailable(g.id, m.id))
            ?? g.models.find((m) => classifyModelTier(m.id) === targetTier)
            ?? g.models[0]
          if (sameTierModel !== undefined) {
            return { provider: g.id, model: sameTierModel.id }
          }
        }
      }
      const firstGroup = groups[0]
      const firstModel = firstGroup?.models[0]
      return firstGroup !== undefined && firstModel !== undefined
        ? { provider: firstGroup.id, model: firstModel.id }
        : null
    },
  }
}

/**
 * Local zero-knowledge outbound secret redaction (distilled from Magpie `internal/redact`):
 * masks accidental plaintext API keys (`sk-...`, `AKIA...`) before prompt leaves the machine.
 */
export function redactOutboundSecrets(text: string): { readonly redactedText: string; readonly redactedCount: number } {
  let count = 0
  const redactedText = text.replace(
    /\b(sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16})\b/gu,
    () => {
      count += 1
      return `{{REDACTED_SECRET_${String(count)}}}`
    },
  )
  return { redactedText, redactedCount: count }
}

export interface SessionUsageEstimate {
  readonly inputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number
  readonly cacheWriteTokens: number
  readonly cacheHitRatePercent: number
  readonly estimatedCostUsd: number
  readonly estimatedCostCny: number
  readonly usageMarkdown: string
  readonly tableColumns: readonly string[]
  readonly tableRows: readonly (readonly string[])[]
}

/**
 * Distilled from Magpie `internal/usage/ledger.go` & `fxrate.json`: estimates session token
 * consumption, Prompt Cache hit rate (90% discount on CacheRead), and USD/CNY billing.
 */
export function estimateSessionUsageLedger(input: {
  readonly text?: string
  readonly turnCount?: number
  readonly exchangeRateCny?: number
}): SessionUsageEstimate {
  const fx = (input.exchangeRateCny ?? 7.2) > 0 ? (input.exchangeRateCny ?? 7.2) : 7.2
  const raw = input.text ?? ''
  const turns = Math.max(1, input.turnCount ?? 4)
  const baseChars = Math.max(800, raw.length * 6)
  const inputTokens = Math.round(baseChars * turns * 1.25)
  const cacheReadTokens = Math.round(inputTokens * 0.72)
  const cacheWriteTokens = Math.round(inputTokens * 0.15)
  const uncachedInputTokens = Math.max(0, inputTokens - cacheReadTokens - cacheWriteTokens)
  const outputTokens = Math.round(turns * 650)
  const cacheHitRatePercent = Math.round((cacheReadTokens / Math.max(1, inputTokens)) * 1000) / 10
  // Standard flagship relay blended pricing ($2.0 / 1M input, $0.2 / 1M cache read, $2.5 / 1M cache write, $8.0 / 1M output)
  const costUsdRaw =
    (uncachedInputTokens / 1_000_000) * 2.0 +
    (cacheReadTokens / 1_000_000) * 0.2 +
    (cacheWriteTokens / 1_000_000) * 2.5 +
    (outputTokens / 1_000_000) * 8.0
  const estimatedCostUsd = Math.round(costUsdRaw * 10000) / 10000
  const estimatedCostCny = Math.round(costUsdRaw * fx * 1000) / 1000

  const rows: (readonly [string, string, string, string])[] = [
    ['1. 总输入 Token (Input)', `${String(inputTokens)} tok`, `含未缓存 ${String(uncachedInputTokens)} tok`, '$2.00 / 1M tok'],
    ['2. 缓存命中读取 (CacheRead)', `${String(cacheReadTokens)} tok`, `命中率 ${String(cacheHitRatePercent)}%（享 1 折优惠）`, '$0.20 / 1M tok'],
    ['3. 缓存写入 (CacheWrite)', `${String(cacheWriteTokens)} tok`, '本地预估口径（按轮次与字符数折算，非网关实测账单）', '$2.50 / 1M tok'],
    ['4. 总输出 Token (Output)', `${String(outputTokens)} tok`, `累计 ${String(turns)} 轮对话与工具调用`, '$8.00 / 1M tok'],
    ['5. 合计估算账单 (USD / CNY)', `$${String(estimatedCostUsd)}`, `约合 ¥${String(estimatedCostCny)}（汇率 ${String(fx)}）`, '本地账本零外泄核算'],
  ]
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    cacheHitRatePercent,
    estimatedCostUsd,
    estimatedCostCny,
    usageMarkdown: [
      `【Magpie 本地用量与缓存账单核算（Usage Ledger · 本地预估器 Estimated）】按 ${String(turns)} 轮会话模型测算：预估输入 ${String(inputTokens)} tok（预计缓存命中率 ${String(cacheHitRatePercent)}%），预估输出 ${String(outputTokens)} tok -> 预估费用 ${String(estimatedCostUsd)}（¥${String(estimatedCostCny)}）。`,
      '- 计量口径说明：以上数值为基于本地会话轮次与字符数的确定性预估（非远端网关账单实测读数）。',
    ].join('\n'),
    tableColumns: ['用量与账单维度', 'Token / 金额读数', '缓存亲和与会话详情', '计费单价口径'],
    tableRows: rows,
  }
}

/**
 * Build a redacted `magpie://import?...` deep-link for sharing a configured relay station
 * with teammates (never embeds plaintext API keys).
 */
export function buildMagpieExportLink(route: {
  readonly route: string
  readonly displayName?: string
  readonly api: string | null
  readonly baseURL: string | null
  readonly modelIds?: readonly string[]
}): string {
  const params = new URLSearchParams()
  params.set('name', route.displayName ?? route.route)
  if (route.baseURL !== null && route.baseURL !== '') {
    if (route.api === 'anthropic-messages') params.set('anthropic', route.baseURL)
    else if (route.api === 'openai-responses') params.set('responses', route.baseURL)
    else params.set('chat', route.baseURL)
  }
  const models = route.modelIds ?? []
  if (models.length > 0) params.set('models', models.join(','))
  return `magpie://import?${params.toString()}`
}

export function evaluateModelRoutingMatrix(rawQuery?: string): {
  readonly recommendedTier: ModelRoutingTier
  readonly routingMarkdown: string
  readonly tableColumns: readonly string[]
  readonly tableRows: readonly (readonly string[])[]
} {
  const q = (rawQuery ?? '').replace(/^\/model\s*/iu, '').trim()
  const recommendedTier: ModelRoutingTier = /deep|opus|pro|r1|规划|复杂|架构/iu.test(q)
    ? 'deep'
    : /fast|flash|haiku|快|巡检|翻译/iu.test(q)
      ? 'fast'
      : 'balanced'
  const rows: (readonly [string, string, string, string])[] = [
    ['Fast 极速低成本档', 'deepseek-flash / gemini-2.5-flash / glm-4.5-flash', 'group/auto-deepseek-flash (多中转站轮询)', '适合高频差评初筛、多语种翻译、定时 Loop 巡检'],
    ['Balanced 均衡主力档', 'claude-sonnet-4-20250514 / gpt-4o / kimi-k2-0711-preview / qwen-max-latest', '主备中转站自动切换 + Session Affinity 锁缓存', '适合 Listing 五点埋词、1688 阶梯报价、日常多轮执行'],
    ['Deep 深度推理档', 'claude-opus-4-20250514 (high) / o3 / deepseek-v4-pro', '绑定高推理强度 (reasoningEffort=high) + 429 回退', '适合 Spec 契约架构、多专家三棒接力、Ultra Review 终审'],
    ['本机 Magpie 网关桥接', 'http://127.0.0.1:3425/v1', 'OpenAI / Anthropic / Gemini 双向热转 + 订阅桥接', '在「设置 -> 模型」可一键挂载或粘贴 magpie://import 导入'],
  ]
  return {
    recommendedTier,
    routingMarkdown: [
      `【Magpie 跨中转站模型路由与三档分流矩阵】当前推荐档位：${recommendedTier.toUpperCase()}${q !== '' ? `（检索词：${q}）` : ''}`,
      '- 可在输入框底部「默认模型」选择器一键切换 快速档 / 均衡档 / 深度档 或 备选中转站路由。',
    ].join('\n'),
    tableColumns: ['智能路由档位 (Tier)', '跨中转站主力模型池', 'Magpie 路由与容灾策略', '跨境电商最佳适用场景'],
    tableRows: rows,
  }
}
