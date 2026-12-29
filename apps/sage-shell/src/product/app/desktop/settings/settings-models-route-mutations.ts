import { INSTANCE_CREDENTIAL_NAME } from './instance-credential.js'
import {
  DEEPSEEK_OFFICIAL_PROVIDER,
  catalogApiKeyEnv,
  type ModelRouteRead,
  type ModelRoutesController,
} from './model-routes.js'
import { routeApiFor, routeSaveNotice, type DeepseekModelsRead } from './settings-models-controls.js'
import { BUILTIN_DEEPSEEK_FALLBACK_MODELS, type ModelProviderId } from './settings-models.js'

export { BUILTIN_DEEPSEEK_FALLBACK_MODELS }

const DEEPSEEK_FLASH_ALIASES = new Set(['deepseek-chat', 'deepseek-flash', 'deepseek-v4.1-flash'])
const DEEPSEEK_REASONER_ALIASES = new Set(['deepseek-reasoner', 'deepseek-v4-pro'])

function deepseekAliasGroup(value: string): ReadonlySet<string> | null {
  const lower = value.toLowerCase()
  if (DEEPSEEK_FLASH_ALIASES.has(lower)) return DEEPSEEK_FLASH_ALIASES
  if (DEEPSEEK_REASONER_ALIASES.has(lower)) return DEEPSEEK_REASONER_ALIASES
  return null
}

/** Reconcile requested or alias DeepSeek model IDs to catalog IDs in catalog order. */
export function reconcileDeepseekModelIds(
  requestedIds: readonly string[] | null,
  catalogModels: readonly { readonly id: string; readonly name?: string }[],
): readonly string[] {
  if (catalogModels.length === 0) return requestedIds ?? []
  if (requestedIds === null || requestedIds.length === 0) return catalogModels.map((m) => m.id)
  const matched: string[] = []
  const seen = new Set<string>()
  for (const m of catalogModels) {
    const idLower = m.id.toLowerCase()
    const nameLower = (m.name ?? '').toLowerCase()
    const idGroup = deepseekAliasGroup(idLower)
    const nameGroup = nameLower === '' ? null : deepseekAliasGroup(nameLower)
    const hit = requestedIds.some((raw) => {
      const req = raw.toLowerCase()
      if (req === idLower || (nameLower !== '' && req === nameLower)) return true
      const reqGroup = deepseekAliasGroup(req)
      return reqGroup !== null && (reqGroup === idGroup || reqGroup === nameGroup)
    })
    if (hit && !seen.has(m.id)) {
      seen.add(m.id)
      matched.push(m.id)
    }
  }
  return matched.length > 0 ? matched : catalogModels.map((m) => m.id)
}

export async function submitEditedModelRoute(params: {
  readonly modelRoutes: ModelRoutesController
  readonly editRoute: ModelRouteRead
  readonly expectedRevision: number | undefined
  readonly provider: ModelProviderId
  readonly apiType: string
  readonly endpoint: string
  readonly modelIds: readonly string[]
  readonly keyDraft: string
  readonly derived: { readonly route: string; readonly apiKeyEnv: string } | undefined
  readonly setBusy: (busy: boolean) => void
  readonly setNotice: (notice: string | null) => void
  readonly leaveForm: () => void
  readonly clearEditRoute: () => void
  readonly refresh: () => Promise<void>
}): Promise<void> {
  const { modelRoutes, editRoute, expectedRevision, provider, apiType, endpoint, modelIds, keyDraft, derived, setBusy, setNotice, leaveForm, clearEditRoute, refresh } = params
  if (editRoute.catalog === true || editRoute.baseURL === null) {
    const apiKeyEnv = editRoute.apiKeyEnv ?? catalogApiKeyEnv(editRoute.route)
    setBusy(true)
    setNotice(null)
    const saved = await modelRoutes.saveRoute({
      route: editRoute.route,
      profile: { apiKeyEnv },
      ...(expectedRevision === undefined ? {} : { expectedRevision }),
    })
    if (saved.kind !== 'saved') {
      setBusy(false)
      setNotice(routeSaveNotice('配置', saved))
      return
    }
    if (keyDraft !== '') {
      const stored = await modelRoutes.saveCredential({ name: apiKeyEnv, value: keyDraft })
      if (stored.kind !== 'saved') {
        setBusy(false)
        setNotice(`配置已保存；${routeSaveNotice('密钥', stored)}`)
        await refresh()
        return
      }
    }
    setBusy(false)
    leaveForm()
    clearEditRoute()
    await refresh()
    setNotice(keyDraft === '' || editRoute.apiKeyEnv === undefined ? '配置已保存，密钥未改动。' : '配置和密钥已保存。')
    return
  }
  if (derived === undefined || modelIds.length === 0) return
  setBusy(true)
  setNotice(null)
  const saved = await modelRoutes.saveRoute({
    route: editRoute.route,
    profile: {
      api: routeApiFor(provider, apiType),
      baseURL: endpoint.trim(),
      ...(editRoute.apiKeyEnv === undefined ? {} : { apiKeyEnv: editRoute.apiKeyEnv }),
      models: modelIds.map(id => ({ id })),
    },
    ...(expectedRevision === undefined ? {} : { expectedRevision }),
  })
  if (saved.kind !== 'saved') {
    setBusy(false)
    setNotice(routeSaveNotice('配置', saved))
    return
  }
  if (keyDraft !== '' && editRoute.apiKeyEnv !== undefined) {
    const stored = await modelRoutes.saveCredential({ name: editRoute.apiKeyEnv, value: keyDraft })
    if (stored.kind !== 'saved') {
      setBusy(false)
      setNotice(`配置已保存；${routeSaveNotice('密钥', stored)}`)
      await refresh()
      return
    }
  }
  setBusy(false)
  leaveForm()
  clearEditRoute()
  await refresh()
  setNotice(keyDraft === '' ? '配置已保存，密钥未改动。' : '配置和密钥已保存。')
}

export async function submitAddedModelRoute(params: {
  readonly modelRoutes: ModelRoutesController
  readonly catalogMode: boolean
  readonly catalogRoute: string | null
  readonly canSubmit: boolean
  readonly derived: { readonly route: string; readonly apiKeyEnv: string } | undefined
  readonly provider: ModelProviderId
  readonly apiType: string
  readonly endpoint: string
  readonly modelIds: readonly string[]
  readonly keyDraft: string
  readonly setBusy: (busy: boolean) => void
  readonly setNotice: (notice: string | null) => void
  readonly leaveForm: () => void
  readonly refresh: () => Promise<void>
}): Promise<void> {
  const { modelRoutes, catalogMode, catalogRoute, canSubmit, derived, provider, apiType, endpoint, modelIds, keyDraft, setBusy, setNotice, leaveForm, refresh } = params
  if (catalogMode) {
    const route = catalogRoute as string
    const apiKeyEnv = catalogApiKeyEnv(route)
    if (!canSubmit) return
    setBusy(true)
    setNotice(null)
    const saved = await modelRoutes.saveRoute({ route, profile: { apiKeyEnv } })
    if (saved.kind !== 'saved') {
      setBusy(false)
      setNotice(routeSaveNotice('配置', saved))
      return
    }
    const stored = await modelRoutes.saveCredential({ name: apiKeyEnv, value: keyDraft })
    setBusy(false)
    if (stored.kind !== 'saved') {
      setNotice(`配置已保存；${routeSaveNotice('密钥', stored)}`)
      await refresh()
      return
    }
    leaveForm()
    await refresh()
    setNotice('已保存。需要验证通不通，请点「测试连接」。')
    return
  }
  if (!canSubmit || derived === undefined) return
  setBusy(true)
  setNotice(null)
  const saved = await modelRoutes.saveRoute({
    route: derived.route,
    profile: {
      api: routeApiFor(provider, apiType),
      baseURL: endpoint.trim(),
      apiKeyEnv: derived.apiKeyEnv,
      models: modelIds.map(id => ({ id })),
    },
  })
  if (saved.kind !== 'saved') {
    setBusy(false)
    setNotice(routeSaveNotice('配置', saved))
    return
  }
  const stored = await modelRoutes.saveCredential({ name: derived.apiKeyEnv, value: keyDraft })
  setBusy(false)
  if (stored.kind !== 'saved') {
    setNotice(`配置已保存；${routeSaveNotice('密钥', stored)}`)
    await refresh()
    return
  }
  leaveForm()
  await refresh()
  setNotice('已保存、未测试：保存不触发供应商请求；真实调用只在显式「测试连接」后发生。')
}

export function loadDeepseekCatalogModels(
  modelRoutes: ModelRoutesController | undefined,
  setDeepseekRead: (read: DeepseekModelsRead) => void,
  setCheckedModels: (updater: (previous: readonly string[] | null) => readonly string[] | null) => void,
  options?: { readonly allowFallback?: boolean },
): void {
  if (modelRoutes === undefined) return
  setDeepseekRead(null)
  void modelRoutes.catalog().then((outcome) => {
    const applyFallback = (): void => {
      const models = BUILTIN_DEEPSEEK_FALLBACK_MODELS.map(model => ({ id: model.id, name: model.name }))
      setDeepseekRead({ kind: 'read', models })
      setCheckedModels(previous => (previous === null || previous.length === 0 ? models.map(model => model.id) : previous))
    }
    if (outcome.kind !== 'read') {
      if (options?.allowFallback === true) { applyFallback(); return }
      setDeepseekRead({ kind: 'unavailable' })
      return
    }
    const group = outcome.catalog.groups.find(candidate => candidate.id === DEEPSEEK_OFFICIAL_PROVIDER)
    if (group === undefined) {
      if (options?.allowFallback === true) { applyFallback(); return }
      setDeepseekRead({ kind: 'unavailable' })
      return
    }
    const models = group.models.flatMap(model => model.id === '' ? [] : [{ id: model.id, name: model.name ?? model.id }])
    if (models.length === 0 && options?.allowFallback === true) { applyFallback(); return }
    setDeepseekRead({ kind: 'read', models })
    setCheckedModels(previous => reconcileDeepseekModelIds(previous, models))
  })
}

export async function submitDeepseekProviderModels(params: {
  readonly modelRoutes: ModelRoutesController
  readonly checkedModels: readonly string[] | null
  readonly keyDraft: string
  readonly setBusy: (busy: boolean) => void
  readonly setNotice: (notice: string | null) => void
  readonly leaveForm: () => void
}): Promise<void> {
  const { modelRoutes, checkedModels, keyDraft, setBusy, setNotice, leaveForm } = params
  setBusy(true)
  setNotice(null)
  if (keyDraft !== '') {
    const stored = await modelRoutes.saveCredential({ name: INSTANCE_CREDENTIAL_NAME, value: keyDraft })
    if (stored.kind !== 'saved') {
      setBusy(false)
      setNotice(routeSaveNotice('密钥', stored))
      return
    }
  }
  const requestedIds = checkedModels ?? []
  let resolvedIds: readonly string[] = requestedIds
  if (typeof modelRoutes.catalog === 'function') {
    const outcome = await modelRoutes.catalog().catch(() => null)
    const group = outcome !== null && outcome.kind === 'read'
      ? outcome.catalog.groups.find(candidate => candidate.id === DEEPSEEK_OFFICIAL_PROVIDER)
      : undefined
    const catalogModels = group?.models.filter(model => model.id !== '') ?? []
    if (catalogModels.length > 0) {
      resolvedIds = reconcileDeepseekModelIds(requestedIds, catalogModels)
    }
  }
  const models = await modelRoutes.saveProviderModels({ provider: DEEPSEEK_OFFICIAL_PROVIDER, modelIds: resolvedIds })
  if (models.kind !== 'saved') {
    setBusy(false)
    if (keyDraft !== '' && models.kind === 'refused' && models.code === 'bridge-model-entry-unresolved') {
      leaveForm()
      setNotice('密钥已保存，模型目录待同步，可在对话中直接使用或稍后刷新模型列表。')
      return
    }
    setNotice(keyDraft !== '' ? `密钥已保存；${routeSaveNotice('模型范围', models)}` : routeSaveNotice('模型范围', models))
    return
  }
  setBusy(false)
  leaveForm()
  setNotice(`模型范围已保存（${resolvedIds.length} 个模型）；保存不触发供应商请求。`)
}
