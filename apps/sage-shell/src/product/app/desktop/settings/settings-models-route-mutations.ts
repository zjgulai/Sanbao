import { INSTANCE_CREDENTIAL_NAME } from './instance-credential.js'
import {
  DEEPSEEK_OFFICIAL_PROVIDER,
  catalogApiKeyEnv,
  type ModelRouteRead,
  type ModelRoutesController,
} from './model-routes.js'
import { routeApiFor, routeSaveNotice, type DeepseekModelsRead } from './settings-models-controls.js'
import type { ModelProviderId } from './settings-models.js'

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
): void {
  if (modelRoutes === undefined) return
  setDeepseekRead(null)
  void modelRoutes.catalog().then((outcome) => {
    if (outcome.kind !== 'read') { setDeepseekRead({ kind: 'unavailable' }); return }
    const group = outcome.catalog.groups.find(candidate => candidate.id === DEEPSEEK_OFFICIAL_PROVIDER)
    if (group === undefined) { setDeepseekRead({ kind: 'unavailable' }); return }
    const models = group.models.flatMap(model => model.id === '' ? [] : [{ id: model.id, name: model.name ?? model.id }])
    setDeepseekRead({ kind: 'read', models })
    setCheckedModels(previous => previous ?? models.map(model => model.id))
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
  const models = await modelRoutes.saveProviderModels({ provider: DEEPSEEK_OFFICIAL_PROVIDER, modelIds: checkedModels ?? [] })
  if (models.kind !== 'saved') {
    setBusy(false)
    setNotice(routeSaveNotice('模型范围', models))
    return
  }
  if (keyDraft !== '') {
    const stored = await modelRoutes.saveCredential({ name: INSTANCE_CREDENTIAL_NAME, value: keyDraft })
    if (stored.kind !== 'saved') {
      setBusy(false)
      setNotice(`模型范围已保存；${routeSaveNotice('密钥', stored)}`)
      return
    }
  }
  setBusy(false)
  leaveForm()
  setNotice(`模型范围已保存（${checkedModels?.length ?? 0} 个模型）；保存不触发供应商请求。`)
}
