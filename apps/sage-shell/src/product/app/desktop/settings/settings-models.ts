/** Model provider catalog & compatible API descriptors for Sage desktop settings
 *  (Figma `dnmr3E1NLP19pX3X3ZSRxo` frame 72 设置 · 模型). */

export type ModelProviderId = 'aliyun' | 'deepseek' | 'openai-compatible' | 'anthropic-compatible'

export interface ModelProviderGroup {
  readonly group: string
  readonly names: readonly string[]
}

/** QB20-03: the provider menu's three groups / 17 entries, verbatim order. */
export const PROVIDER_GROUPS: readonly ModelProviderGroup[] = [
  { group: '推荐', names: ['阿里云百炼 - 中国', '阿里云百炼 - 新加坡', '阿里云百炼 - 美国', '千问AI平台 - 中国', '千问AI平台 - 新加坡'] },
  { group: '更多', names: ['智谱 - 中国', '智谱 - 国际', 'Kimi', 'MiniMax - 中国', 'MiniMax - 国际', 'DeepSeek', '小米 MIMO - 中国', 'OpenAI', 'Google', 'OpenRouter'] },
  { group: '自定义', names: ['OpenAI Compatible', 'Anthropic Compatible'] },
]

export const PROVIDER_NAMES: Readonly<Record<ModelProviderId, string>> = {
  aliyun: '阿里云百炼 - 中国',
  deepseek: 'DeepSeek',
  'openai-compatible': 'OpenAI Compatible',
  'anthropic-compatible': 'Anthropic Compatible',
}

/** ADR-0345（证据：L2 分析 drafts/analysis/analysis-qoder-provider-key-mapping-draft-20261013.md，
 *  本机 Qoder 0.4.4 asar providerIcons 词表）：观测菜单中与已装 pi-ai 目录 id **同名且语义一致**
 *  的条目——只收无歧义项。其余观测条目（Kimi/MiniMax/智谱/小米/千问/阿里云百炼）目录映射
 *  多候选或缺失，保持不猜、不接线。 */
export const OBSERVED_CATALOG_PROVIDERS: Readonly<Record<string, string>> = {
  OpenAI: 'openai',
  Google: 'google',
  OpenRouter: 'openrouter',
}

/** QB20-04..06: DeepSeek's observed type options and model checklist. */
export const DEEPSEEK_TYPE_OPTIONS: readonly string[] = ['按量付费']
export const DEEPSEEK_MODEL_OPTIONS: readonly string[] = ['全选', 'DeepSeek-V4-Pro', 'DeepSeek-Flash']

/** Built-in DeepSeek model fallback when a cold root catalog cannot yet list official models. */
export const BUILTIN_DEEPSEEK_FALLBACK_MODELS = [
  { id: 'DeepSeek-V4.1-Flash', name: 'DeepSeek-V4.1-Flash' },
  { id: 'DeepSeek-V4-Pro', name: 'DeepSeek-V4-Pro' },
] as const

/** QB20 openai-compatible: the observed api-type options. */
export const OPENAI_COMPATIBLE_API_TYPES: readonly string[] = ['Chat Completions API', 'Responses API']

