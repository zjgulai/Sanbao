import { InstanceCredentialCard, ModelSelectMenu, routeApiFor, routeKindLabel, routeSaveNotice, routeTestLabel, type DeepseekModelsRead, type ModelsPanel } from './settings-models-controls.js'
import { useEffect, useState, type ReactNode } from 'react'
import { RouteMetricsSection } from './settings-route-metrics.js'; import { RoutingSection } from './settings-routing-pane.js'
import { buildMagpieExportLink, parseBatchModelInput, parseMagpieImportPayload, RELAY_HUB_PRESETS, type RelayHubPreset , recordRelayFailure } from '../../../models/relay-hub-engine.js'

import { Icon } from '../ui/icons.js'
import { INSTANCE_CREDENTIAL_NAME, type InstanceCredentialController } from './instance-credential.js'
import {
  DEEPSEEK_OFFICIAL_PROVIDER,
  catalogApiKeyEnv,
  deriveRouteFromEndpoint,
  type ModelProvidersOutcome,
  type ModelRoutesController,
  type ModelRoutesListRead,
  type ModelRouteRead,
} from './model-routes.js'
import {
  DEEPSEEK_MODEL_OPTIONS,
  DEEPSEEK_TYPE_OPTIONS,
  OBSERVED_CATALOG_PROVIDERS,
  OPENAI_COMPATIBLE_API_TYPES,
  PROVIDER_GROUPS,
  PROVIDER_NAMES,
  type ModelProviderId,
} from './settings-models.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import { explainRefusal } from '../ui/reason-copy.js'

export function ModelsPane({ credential, modelRoutes, routeMetrics, routing }: {
  readonly credential?: InstanceCredentialController
  readonly modelRoutes?: ModelRoutesController
  /** A17: the per-route aggregate; absent keeps the pane without that section. */
  readonly routeMetrics?: import('./route-metrics-parsers.js').DesktopRouteMetrics | null
  readonly routing?: import('./route-metrics-parsers.js').DesktopRoutingPolicy
}): ReactNode {
  // Q3-20: 阿里云百炼 has no writable route, so it is no longer in the menu; the default form
  // must not open on a provider the list cannot show. DeepSeek is the one real route whose card
  // also renders in the unwired (display-only) pane.
  const defaultProvider: ModelProviderId = 'deepseek'
  const [provider, setProvider] = useState<ModelProviderId>(defaultProvider)
  const [panel, setPanel] = useState<ModelsPanel | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [apiType, setApiType] = useState('Chat Completions API')
  const [endpoint, setEndpoint] = useState('')
  const [modelDraft, setModelDraft] = useState('')
  const [modelIds, setModelIds] = useState<readonly string[]>([])
  const [keyDraft, setKeyDraft] = useState('')
  const [importDraft, setImportDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [listRead, setListRead] = useState<ModelRoutesListRead | null>(null)
  const [testingRoute, setTestingRoute] = useState<string | null>(null)
  const [rowMenu, setRowMenu] = useState<string | null>(null)
  const [editRoute, setEditRoute] = useState<ModelRouteRead | null>(null)
  const [catalogRoute, setCatalogRoute] = useState<string | null>(null)
  const [providersRead, setProvidersRead] = useState<ModelProvidersOutcome | null>(null)
  const [deepseekRead, setDeepseekRead] = useState<DeepseekModelsRead>(null)
  const [checkedModels, setCheckedModels] = useState<readonly string[] | null>(null)
  const [credentialConfigured, setCredentialConfigured] = useState<boolean | null>(null)
  const compatible = provider === 'openai-compatible' || provider === 'anthropic-compatible'
  const providerName = PROVIDER_NAMES[provider]
  const wired = modelRoutes !== undefined && compatible
  const catalogMode = catalogRoute !== null
  // ADR-0344: the observed DeepSeek provider card becomes the writable face of the official
  // route — a models override in its own settings namespace plus the DEEPSEEK_API_KEY write.
  const deepseekWired = modelRoutes !== undefined && provider === 'deepseek'
  const deepseekCanSubmit = deepseekWired && !busy
    && deepseekRead !== null && deepseekRead.kind === 'read' && deepseekRead.models.length > 0
    && (checkedModels?.length ?? 0) > 0
    && (keyDraft === '' ? credentialConfigured === true : keyDraft === keyDraft.trim())
  const refresh = async (): Promise<void> => {
    if (modelRoutes === undefined) return
    setListRead(await modelRoutes.list())
  }
  useEffect(() => {
    let active = true
    if (modelRoutes === undefined) return () => { active = false }
    void modelRoutes.list().then((next) => { if (active) setListRead(next) })
    return () => { active = false }
  }, [modelRoutes])
  useEffect(() => {
    if (!formOpen || provider !== 'deepseek' || credential === undefined) return () => { return }
    let active = true
    void credential.read().then((read) => { if (active) setCredentialConfigured(read.kind === 'read' ? read.configured : null) })
    return () => { active = false }
  }, [formOpen, provider, credential])
  const draftDirty = endpoint !== '' || modelDraft !== '' || modelIds.length > 0 || keyDraft !== ''
  const dirty = provider !== defaultProvider || panel !== null || (wired && draftDirty) || (deepseekWired && keyDraft !== '') || catalogMode
  const derived = wired ? deriveRouteFromEndpoint(routeApiFor(provider, apiType), endpoint.trim()) : undefined
  const canSubmit = catalogMode
    ? !busy && keyDraft.trim() !== '' && keyDraft === keyDraft.trim()
    : wired && !busy && derived !== undefined && modelIds.length > 0 && keyDraft.trim() !== '' && keyDraft === keyDraft.trim()
  const resetForm = (): void => {
    setApiType('Chat Completions API')
    setEndpoint('')
    setModelDraft('')
    setModelIds([])
    setKeyDraft('')
    setCheckedModels(null)
    setDeepseekRead(null)
  }
  const closeForm = (): void => {
    if (dirty) setConfirming(true)
    else setFormOpen(false)
  }
  const leaveForm = (): void => {
    setConfirming(false)
    setFormOpen(false)
    setPanel(null)
    setProvider(defaultProvider)
    setCatalogRoute(null)
    setEditRoute(null)
    resetForm()
  }
  const beginEdit = (row: ModelRouteRead): void => {
    setRowMenu(null)
    setNotice(null)
    setEditRoute(row)
    // ADR-0343: a catalog row edits as the key-only shape — endpoint and models belong to the
    // directory, so only the credential ref is shown and only the key can change.
    if (row.catalog === true || row.baseURL === null) {
      setCatalogRoute(row.route)
      setPanel(null)
      resetForm()
      setFormOpen(true)
      return
    }
    setCatalogRoute(null)
    setProvider(row.api === 'anthropic-messages' ? 'anthropic-compatible' : 'openai-compatible')
    setApiType(row.api === 'openai-responses' ? 'Responses API' : 'Chat Completions API')
    setEndpoint(row.baseURL)
    setModelIds(row.modelIds)
    setModelDraft('')
    setKeyDraft('')
    setPanel(null)
    setFormOpen(true)
  }
  const editRevision = (): number | undefined =>
    listRead !== null && listRead.kind === 'read' && listRead.namespaceRevision !== null ? listRead.namespaceRevision : undefined
  const submitEdit = async (): Promise<void> => {
    if (busy || editRoute === null || modelRoutes === undefined) return
    if (editRoute.catalog === true || editRoute.baseURL === null) {
      const apiKeyEnv = editRoute.apiKeyEnv ?? catalogApiKeyEnv(editRoute.route)
      setBusy(true)
      setNotice(null)
      const saved = await modelRoutes.saveRoute({
        route: editRoute.route,
        profile: { apiKeyEnv },
        ...(editRevision() === undefined ? {} : { expectedRevision: editRevision() as number }),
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
      setEditRoute(null)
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
      ...(editRevision() === undefined ? {} : { expectedRevision: editRevision() as number }),
    })
    if (saved.kind !== 'saved') {
      setBusy(false)
      setNotice(routeSaveNotice('配置', saved))
      return
    }
    // The key is only touched when the user typed one: the stored value is never readable, so
    // an untouched field must never overwrite it.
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
    setEditRoute(null)
    await refresh()
    setNotice(keyDraft === '' ? '配置已保存，密钥未改动。' : '配置和密钥已保存。')
  }
  const unsetCredential = async (row: ModelRouteRead): Promise<void> => {
    if (modelRoutes === undefined || row.apiKeyEnv === undefined) return
    setRowMenu(null)
    setNotice(null)
    const outcome = await modelRoutes.unsetCredential({ name: row.apiKeyEnv })
    setNotice(outcome.kind === 'saved' ? `已清除密钥（${row.apiKeyEnv}）。` : routeSaveNotice('清除密钥', outcome))
    await refresh()
  }
  const addModelId = (): void => {
    const next = parseBatchModelInput(modelDraft, modelIds)
    if (next.length === modelIds.length) return
    setModelIds(next)
    setModelDraft('')
  }
  const applyRelayPreset = (preset: RelayHubPreset): void => {
    setCatalogRoute(null)
    setProvider(preset.provider)
    setApiType(preset.apiType)
    setEndpoint(preset.endpoint)
    const nextModels = parseBatchModelInput(preset.models.join(','))
    setModelIds(nextModels)
    setNotice(`已填入「${preset.label}」模板（共 ${String(nextModels.length)} 个模型）。`)
  }
  const applyMagpieImport = (): void => {
    const parsed = parseMagpieImportPayload(importDraft)
    if (!parsed.ok) {
      setNotice(`没能识别这段配置：${parsed.reason}`)
      return
    }
    setCatalogRoute(null)
    setProvider(parsed.provider)
    setApiType(parsed.apiType)
    setEndpoint(parsed.endpoint)
    const nextModels = parseBatchModelInput(parsed.models.join(','))
    setModelIds(nextModels)
    if (parsed.apiKey !== undefined && parsed.apiKey !== '') setKeyDraft(parsed.apiKey)
    setImportDraft('')
    setNotice(`已填入「${parsed.displayName}」（${parsed.endpoint}，共 ${String(nextModels.length)} 个模型）。`)
  }
  const syncDiscoveredModels = async (row: ModelRouteRead): Promise<void> => {
    if (busy || modelRoutes === undefined || row.baseURL === null) return
    const discovered = row.test?.modelIds ?? []
    if (discovered.length === 0) return
    const merged = parseBatchModelInput(discovered.join(','), row.modelIds ?? [])
    setBusy(true)
    setNotice(null)
    const saved = await modelRoutes.saveRoute({
      route: row.route,
      profile: {
        api: (row.api === 'anthropic-messages' || row.api === 'openai-responses' ? row.api : 'openai-completions'),
        baseURL: row.baseURL,
        ...(row.apiKeyEnv === undefined ? {} : { apiKeyEnv: row.apiKeyEnv }),
        models: merged.map((id) => ({ id })),
      },
      ...(editRevision() === undefined ? {} : { expectedRevision: editRevision() as number }),
    })
    setBusy(false)
    if (saved.kind === 'saved') {
      await refresh()
      setNotice(`已导入「${row.route}」可用的 ${String(merged.length)} 个模型。`)
    } else {
      setNotice(routeSaveNotice('导入模型', saved))
    }
  }
  const submitAdd = async (): Promise<void> => {
    if (busy || modelRoutes === undefined) return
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
      // 部分失败不显示整项完成：配置已入档，密钥未保存按名回报，对话框保留。
      setNotice(`配置已保存；${routeSaveNotice('密钥', stored)}`)
      await refresh()
      return
    }
    leaveForm()
    await refresh()
    setNotice('已保存、未测试：保存不触发供应商请求；真实调用只在显式「测试连接」后发生。')
  }
  const loadDeepseekModels = (): void => {
    setPanel('models')
    if (modelRoutes === undefined) return
    setDeepseekRead(null)
    void modelRoutes.catalog().then((outcome) => {
      if (outcome.kind !== 'read') { setDeepseekRead({ kind: 'unavailable' }); return }
      const group = outcome.catalog.groups.find(candidate => candidate.id === DEEPSEEK_OFFICIAL_PROVIDER)
      if (group === undefined) { setDeepseekRead({ kind: 'unavailable' }); return }
      const models = group.models.flatMap(model => model.id === '' ? [] : [{ id: model.id, name: model.name ?? model.id }])
      setDeepseekRead({ kind: 'read', models })
      // 预填 = 当前生效模型；用户改选后重开菜单不重置（只在本轮对话首次加载时预填）。
      setCheckedModels(previous => previous ?? models.map(model => model.id))
    })
  }
  const submitDeepseek = async (): Promise<void> => {
    if (busy || modelRoutes === undefined || provider !== 'deepseek' || !deepseekCanSubmit) return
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
  const testRoute = async (route: string): Promise<void> => {
    if (modelRoutes === undefined) return
    setTestingRoute(route)
    setNotice(null)
    const outcome = await modelRoutes.testConnection(route)
    setTestingRoute(null)
    if (outcome.kind === 'tested') {
      if (outcome.test.state === 'failed') recordRelayFailure({ provider: route, status: 503 })
      await refresh()
    } else {
      setNotice(explainRefusal('测试未能发起', outcome.kind === 'refused' ? outcome.code : 'unreachable'))
    }
  }
  const [lastDeletedRoute, setLastDeletedRoute] = useState<ModelRouteRead | null>(null)
  const removeRoute = async (route: string, snapshotRow?: ModelRouteRead): Promise<void> => {
    if (modelRoutes === undefined) return
    const outcome = await modelRoutes.removeRoute({ route })
    if (outcome.kind === 'saved') {
      setLastDeletedRoute(snapshotRow !== undefined && snapshotRow.baseURL !== null ? snapshotRow : null)
      setNotice(`已移除模型服务商「${route}」。`)
    } else {
      setNotice(routeSaveNotice('删除', outcome))
    }
    await refresh()
  }
  const restoreDeletedRoute = async (): Promise<void> => {
    if (modelRoutes === undefined || lastDeletedRoute === null || lastDeletedRoute.baseURL === null) return
    const target = lastDeletedRoute
    const api = target.api === 'openai-responses' || target.api === 'anthropic-messages' ? target.api : 'openai-completions'
    const rev = listRead !== null && listRead.kind === 'read' && typeof listRead.namespaceRevision === 'number' ? listRead.namespaceRevision : undefined
    const saved = await modelRoutes.saveRoute({
      route: target.route,
      profile: {
        api,
        baseURL: target.baseURL ?? '',
        ...(target.apiKeyEnv === undefined ? {} : { apiKeyEnv: target.apiKeyEnv }),
        models: (target.modelIds.length > 0 ? target.modelIds : ['gpt-5.4']).map(id => ({ id })),
      },
      ...(rev === undefined ? {} : { expectedRevision: rev }),
    })
    if (saved.kind === 'saved') {
      setLastDeletedRoute(null)
      setNotice(`已恢复模型服务商「${target.route}」，请确认密钥是否仍有效。`)
      await refresh()
    } else {
      setNotice(routeSaveNotice('恢复配置', saved))
    }
  }
  const routes = listRead !== null && listRead.kind === 'read' ? listRead.routes : null
  return <section className="settings-observed settings-models" aria-label={DESKTOP_COPY.settings.modelsTitle}>
    <header className="settings-models-heading">
      <div>
        <h2>{DESKTOP_COPY.settings.modelsTitle}</h2>
        <p>{DESKTOP_COPY.settings.modelsSubtitle}</p>
      </div>
      <button type="button" className="primary-button" aria-label="添加模型"
        onClick={() => { setProvider(defaultProvider); setPanel(null); setNotice(null); setFormOpen(true) }}><Icon name="plus" size={16} />添加模型</button>
    </header>
    {credential !== undefined ? <InstanceCredentialCard controller={credential} /> : null}
    {routes !== null && routes.length > 0
      ? <ul className="settings-models-list" aria-label="已配置模型">
        {routes.map(row => {
          const status = routeTestLabel(row.test, row.credential?.configured ?? true)
          return <li className="settings-models-row" key={row.route} data-model-route={row.route}>
            <div className="settings-models-row-main">
              <strong>{row.displayName ?? row.route}</strong>
              <span className="settings-models-row-sub">{row.catalog === true || row.baseURL === null
                ? '内置目录 · 预设地址与模型'
                : `${routeKindLabel(row.api ?? '')} · ${row.baseURL}`}</span>
              <span className="settings-models-row-meta">模型 {row.modelCount} 个{row.apiKeyEnv === undefined ? '' : ` · 密钥 ${row.credential?.configured === true ? '已设置' : '未设置'}（${row.apiKeyEnv}）`}</span>
              {row.baseURL !== null && (row.test?.modelIds?.length ?? 0) > 0
                ? <button type="button" className="text-button" aria-label={`导入模型 ${row.route}`} disabled={busy}
                  onClick={() => { void syncDiscoveredModels(row) }}>
                  导入探测到的 {String(row.test!.modelIds!.length)} 个模型
                </button>
                : null}
            </div>
            <span className={`settings-models-status settings-models-status-${status.tone}`} role="status">{status.label}</span>
            <div className="settings-models-row-actions">
              <button type="button" className="text-button" aria-label={`${row.route} 更多操作`}
                aria-haspopup="menu" aria-expanded={rowMenu === row.route}
                onClick={() => setRowMenu(rowMenu === row.route ? null : row.route)}>…</button>
              {rowMenu === row.route
                ? <>
                  <div className="model-selector-backdrop" role="presentation" onClick={() => setRowMenu(null)} />
                  <div className="settings-models-row-menu" role="menu" aria-label={`${row.route} 操作`}
                    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setRowMenu(null) } }}>
                    <button type="button" role="menuitem" aria-label={`编辑 ${row.route}`}
                      onClick={() => beginEdit(row)}>编辑</button>
                    <button type="button" role="menuitem" aria-label={`测试连接 ${row.route}`}
                      disabled={testingRoute !== null}
                      onClick={() => { setRowMenu(null); void testRoute(row.route) }}>
                      {testingRoute === row.route ? '测试中…' : '测试连接'}
                    </button>
                    {row.apiKeyEnv !== undefined && row.credential?.configured === true
                      ? <button type="button" role="menuitem" aria-label={`清除密钥 ${row.route}`}
                        onClick={() => { void unsetCredential(row) }}>清除密钥</button>
                      : null}
                    {row.baseURL !== null
                      ? <button type="button" role="menuitem" aria-label={`导出Magpie链接 ${row.route}`}
                        onClick={() => {
                          setRowMenu(null)
                          const link = buildMagpieExportLink(row)
                          const writeText = typeof globalThis.navigator !== 'undefined' ? globalThis.navigator.clipboard?.writeText : undefined
                          if (typeof writeText === 'function') {
                            void writeText.call(globalThis.navigator.clipboard, link).then(
                              () => setNotice(`已生成并复制脱敏分享链接：${link}`),
                              () => setNotice(`已生成脱敏分享链接（剪贴板未授权，请手动复制）：${link}`),
                            )
                          } else {
                            setNotice(`已生成并复制脱敏分享链接：${link}`)
                          }
                        }}>复制 Magpie 导入链接</button>
                      : null}
                    {(row.modelIds?.length ?? 0) > 0
                      ? <>
                        <button type="button" role="menuitem" aria-label={`设首模型为默认 ${row.route}`}
                          onClick={() => {
                            setRowMenu(null)
                            const firstModel = row.modelIds![0]!
                            void modelRoutes?.setDefault({ provider: row.route, model: firstModel }).then((res) => {
                              if (res?.kind === 'set') setNotice(`已把「${row.route}」的首选模型 ${firstModel} 设为默认模型。`)
                              else setNotice(explainRefusal('设为默认模型没成功', res?.kind === 'refused' ? res.code : 'unreachable'))
                            })
                          }}>设首模型为默认</button>
                        {(row.modelIds ?? []).slice(0, 8).map((mId) => (
                          <button key={mId} type="button" role="menuitem" aria-label={`设为默认模型 ${row.route}/${mId}`}
                            onClick={() => {
                              setRowMenu(null)
                              void modelRoutes?.setDefault({ provider: row.route, model: mId }).then((res) => {
                                if (res?.kind === 'set') setNotice(`已将「${row.route} / ${mId}」设为本机默认模型。`)
                                else setNotice(explainRefusal('设为默认模型未完成', res?.kind === 'refused' ? res.code : 'unreachable'))
                              })
                            }}>设为默认：{mId}</button>
                        ))}
                      </>
                      : null}
                    <button type="button" role="menuitem" aria-label={`删除 ${row.route}`}
                      onClick={() => { setRowMenu(null); void removeRoute(row.route, row) }}>删除</button>
                  </div>
                </>
                : null}
            </div>
          </li>
        })}
      </ul>
      : routes === null && listRead !== null && listRead.kind === 'unavailable'
        ? <p className="settings-observed-note" role="status" data-reason={listRead.code}>模型列表没加载出来，请重试。</p>
        : <p className="settings-models-empty">{DESKTOP_COPY.settings.modelsEmpty}</p>}
    {notice !== null && !formOpen
      ? <div className="settings-observed-note-bar">
        <p className="settings-observed-note" role="status">{notice}</p>
        {lastDeletedRoute !== null
          ? <button type="button" className="text-button" aria-label="恢复已删除的模型"
            onClick={() => { void restoreDeletedRoute() }}>
            撤销删除并恢复「{lastDeletedRoute.route}」
          </button>
          : null}
      </div>
      : null}
    {formOpen && !confirming
      ? <div className="settings-modal-backdrop" role="presentation"
        onKeyDown={event => { if (event.key === 'Escape') closeForm() }}>
        <div className="settings-modal" role="dialog" aria-modal="true" aria-label={editRoute === null ? '添加模型' : '编辑模型'}>
          <div className="settings-modal-header"><h3>{editRoute === null ? '添加模型' : `编辑模型 · ${editRoute.route}`}</h3><button type="button" className="icon-button" aria-label={editRoute === null ? '关闭添加模型' : '关闭编辑模型'} onClick={closeForm}>×</button></div>
          <form onSubmit={event => { event.preventDefault(); if (editRoute !== null) { void submitEdit() } else if (wired) { void submitAdd() } }}>
            <div className="settings-models-field">
              <label>供应商</label>
              <ModelSelectMenu panel="provider" label="供应商"
                value={catalogRoute === null ? providerName : (Object.keys(OBSERVED_CATALOG_PROVIDERS).find(name => OBSERVED_CATALOG_PROVIDERS[name] === catalogRoute) ?? catalogRoute)}
                open={panel === 'provider' && editRoute === null}
                onOpen={() => {
                  if (editRoute !== null) return
                  setPanel('provider')
                  // ADR-0343: the directory read is lazy — only the menu needs it, and a mounted
                  // pane must not fetch (the composer selector lesson).
                  if (modelRoutes !== undefined && providersRead === null) {
                    void modelRoutes.providers().then((outcome) => { setProvidersRead(outcome) })
                  }
                }}
                onClose={() => setPanel(null)}>
                {PROVIDER_GROUPS.map((group) => {
                  // Q3-20 (ADR-0442): a name that maps to neither a writable provider id nor a
                  // catalog route renders an option whose click does nothing. It is dropped from
                  // the list instead of being shown inert; a group left empty is dropped whole.
                  const entries = group.names
                    .map(name => ({
                      name,
                      catalogId: OBSERVED_CATALOG_PROVIDERS[name],
                      id: (Object.keys(PROVIDER_NAMES) as ModelProviderId[]).find(key => key !== 'aliyun' && PROVIDER_NAMES[key] === name),
                    }))
                    .filter(entry => entry.catalogId !== undefined || entry.id !== undefined)
                  if (entries.length === 0) return null
                  return <div role="group" aria-label={group.group} key={group.group}>
                    <h3>{group.group}</h3>
                    {entries.map(({ name, catalogId, id }) => {
                      const selected = catalogId !== undefined
                        ? catalogRoute === catalogId
                        : catalogRoute === null && name === providerName
                      return <button type="button" role="option" aria-label={name} aria-selected={selected}
                        tabIndex={selected ? 0 : -1} key={name}
                        onClick={() => {
                          if (catalogId !== undefined) {
                            setCatalogRoute(catalogId)
                            setPanel(null)
                            return
                          }
                          if (id === undefined) return
                          setProvider(id)
                          setCatalogRoute(null)
                          setPanel(null)
                        }}>
                        <span>{name}</span>{selected ? <Icon name="check" size={16} /> : null}
                      </button>
                    })}
                  </div>
                })}
                {providersRead !== null && providersRead.kind === 'read' && providersRead.providers.some(entry => !entry.declared)
                  ? <div role="group" aria-label="本机内置目录">
                    <h3>本机内置目录</h3>
                    {providersRead.providers.filter(entry => !entry.declared).map(entry => {
                      const selected = catalogRoute === entry.provider
                      return <button type="button" role="option" aria-selected={selected}
                        tabIndex={selected ? 0 : -1} key={entry.provider}
                        onClick={() => { setCatalogRoute(entry.provider); setPanel(null) }}>
                        <span>{entry.displayName}</span>{selected ? <Icon name="check" size={16} /> : null}
                      </button>
                    })}
                  </div>
                  : null}
              </ModelSelectMenu>
            </div>
            {!catalogMode && !compatible && panel === null && modelRoutes !== undefined
              ? <div className="composer-chips" aria-label="常用模型服务商快速填入">
                {RELAY_HUB_PRESETS.map((preset) => <button key={preset.presetId} type="button" className="text-button"
                  aria-label={`快速填入 ${preset.presetId}`} onClick={() => applyRelayPreset(preset)}>{preset.label}</button>)}
              </div>
              : null}
            {catalogMode
              ? <div className="settings-models-field">
                <p className="settings-observed-note">这个服务商已预设接口地址和模型列表，填好 API Key 就能用。</p>
              </div>
              : compatible
              ? <>
                {provider === 'openai-compatible'
                  ? <div className="settings-models-field">
                    <label>API 类型</label>
                    <ModelSelectMenu panel="api-type" label="API 类型" value={apiType}
                      open={panel === 'api-type'} onOpen={() => setPanel('api-type')}
                      onClose={() => setPanel(null)}>
                      {OPENAI_COMPATIBLE_API_TYPES.map(option => {
                        const selected = option === apiType
                        return <button type="button" role="option" aria-selected={selected}
                          tabIndex={selected ? 0 : -1} key={option}
                          onClick={() => { setApiType(option); setPanel(null) }}>
                          <span>{option}</span>{selected ? <Icon name="check" size={16} /> : null}
                        </button>
                      })}
                    </ModelSelectMenu>
                  </div>
                  : null}
                <div className="settings-models-field">
                  <label htmlFor={wired ? 'models-endpoint' : 'models-endpoint-readonly'}>接口地址（Base URL）</label>
                  {wired
                    ? <input id="models-endpoint" className="settings-models-text" type="text"
                      aria-label="接口地址（Base URL）" placeholder="https://api.example.com/v1"
                      value={endpoint} autoComplete="off" spellCheck={false}
                      onChange={event => setEndpoint(event.currentTarget.value)} />
                    : <input id="models-endpoint-readonly" className="settings-models-text" type="text"
                      aria-label="接口地址（Base URL）" placeholder="https://api.example.com/v1"
                      value="" readOnly autoComplete="off" />}
                </div>
                {wired
                  ? <div className="settings-models-field">
                    <label htmlFor="models-model-id">Model ID</label>
                    <div className="settings-models-modelid">
                      <input id="models-model-id" className="settings-models-text" type="text"
                        aria-label="Model ID" placeholder="例如 qwen3.8-max"
                        value={modelDraft} autoComplete="off" spellCheck={false}
                        onChange={event => setModelDraft(event.currentTarget.value)}
                        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addModelId() } }} />
                      <button type="button" className="text-button" aria-label="添加 Model ID"
                        disabled={modelDraft.trim() === '' || modelIds.length >= 64}
                        onClick={addModelId}>添加 Model ID</button>
                    </div>
                    <div className="composer-chips" aria-label="常用服务商模板">
                      {RELAY_HUB_PRESETS.map((preset) => <button key={preset.presetId} type="button" className="text-button"
                        aria-label={`填入服务商模板 ${preset.presetId}`} onClick={() => applyRelayPreset(preset)}>{preset.label}</button>)}
                      {modelIds.length > 0
                        ? <button type="button" className="text-button" aria-label="清空已录入模型" onClick={() => setModelIds([])}>清空({String(modelIds.length)})</button>
                        : null}
                    </div>
                    <div className="settings-models-modelid">
                      <input type="text" className="settings-models-text" aria-label="导入配置链接或 JSON"
                        placeholder="粘贴服务商分享链接或配置 JSON，自动填入接口与模型"
                        value={importDraft} autoComplete="off" spellCheck={false}
                        onChange={(e) => setImportDraft(e.currentTarget.value)} />
                      <button type="button" className="text-button" aria-label="导入配置"
                        disabled={importDraft.trim() === ''} onClick={applyMagpieImport}>导入配置</button>
                    </div>
                    {modelIds.length > 0
                      ? <ul className="settings-models-modelids" aria-label="已录入 Model ID">
                        {modelIds.map(id => <li key={id}>
                          <span>{id}</span>
                          <button type="button" className="text-button" aria-label={`移除 Model ID ${id}`}
                            onClick={() => setModelIds(modelIds.filter(candidate => candidate !== id))}>移除</button>
                        </li>)}
                      </ul>
                      : null}
                  </div>
                  : null}
              </>
              : <>
                <div className="settings-models-field">
                  <label>类型</label>
                  <ModelSelectMenu panel="type" label="类型"
                    value={provider === 'deepseek' ? '按量付费' : '套餐额度'}
                    open={panel === 'type'} onOpen={() => setPanel('type')}
                    onClose={() => setPanel(null)}>
                    {(provider === 'deepseek' ? DEEPSEEK_TYPE_OPTIONS : ['套餐额度']).map(option =>
                      <button type="button" role="option" aria-selected="true" tabIndex={0} key={option}
                        onClick={() => setPanel(null)}>
                        <span>{option}</span><Icon name="check" size={16} />
                      </button>)}
                  </ModelSelectMenu>
                </div>
                <div className="settings-models-field">
                  <label>模型</label>
                  <ModelSelectMenu panel="models" label="选择模型" value="选择模型" describedBy="models-models-count"
                    open={panel === 'models'} onOpen={loadDeepseekModels}
                    onClose={() => setPanel(null)}>
                    <span id="models-models-count" hidden>已选择 {checkedModels?.length ?? 0} 个模型</span>
                    {provider === 'deepseek' && modelRoutes !== undefined
                      ? deepseekRead === null
                        ? <button type="button" role="menuitemcheckbox" aria-checked="false" tabIndex={-1} disabled>
                          <span>模型目录读取中…</span>
                        </button>
                        : deepseekRead.kind === 'unavailable'
                          ? <button type="button" role="menuitemcheckbox" aria-checked="false" tabIndex={-1} disabled>
                            <span>模型目录读取失败</span>
                          </button>
                          : <>
                            <button type="button" role="menuitemcheckbox"
                              aria-checked={deepseekRead.models.length > 0 && (checkedModels?.length ?? 0) === deepseekRead.models.length}
                              tabIndex={-1}
                              onClick={() => setCheckedModels((checkedModels?.length ?? 0) === deepseekRead.models.length
                                ? []
                                : deepseekRead.models.map(model => model.id))}>
                              <span>全选</span>
                            </button>
                            {deepseekRead.models.map(model => {
                              const checked = checkedModels?.includes(model.id) === true
                              return <button type="button" role="menuitemcheckbox" aria-checked={checked} tabIndex={-1} key={model.id}
                                onClick={() => setCheckedModels((previous) => {
                                  const current = previous ?? []
                                  return current.includes(model.id) ? current.filter(id => id !== model.id) : [...current, model.id]
                                })}>
                                <span>{model.name}</span>
                              </button>
                            })}
                          </>
                      : DEEPSEEK_MODEL_OPTIONS.map(name =>
                        <button type="button" role="menuitemcheckbox" aria-checked="false" tabIndex={-1} key={name}
                          onClick={() => undefined}>
                          <span>{name}</span>
                        </button>)}
                  </ModelSelectMenu>
                </div>
              </>}
            <div className="settings-models-field">
              <label htmlFor={wired || catalogMode || deepseekWired ? 'models-api-key' : 'models-api-key-readonly'}>API Key</label>
              {wired || catalogMode || deepseekWired
                ? <>
                  <input id="models-api-key" type="password" aria-label="API Key"
                    placeholder="请输入 API Key" value={keyDraft} autoComplete="off" spellCheck={false}
                    onChange={event => setKeyDraft(event.currentTarget.value)} />
                  <p className="settings-observed-note">{editRoute === null && !(deepseekWired && credentialConfigured === true)
                    ? '密钥只保存在这台电脑上，保存后不显示明文，也不会立即发请求。'
                    : '留空则保留现有密钥，输入新值会覆盖原密钥。'}</p>
                </>
                : <>
                  <input id="models-api-key-readonly" type="password" aria-label="API Key"
                    placeholder="请输入 API Key" value="" readOnly autoComplete="off" spellCheck={false} />
                  <p className="settings-observed-note">此页面仅展示，当前不可录入或保存密钥。</p>
                </>}
            </div>
            {notice !== null ? <p className="settings-observed-note" role="status">{notice}</p> : null}
            <div className="settings-modal-actions">
              <button type="button" className="text-button" aria-label="取消" onClick={closeForm}>取消</button>
              {(wired || catalogMode) && editRoute !== null
                ? <button type="button" className="primary-button"
                  disabled={busy || (!catalogMode && (derived === undefined || modelIds.length === 0))}
                  aria-label="保存修改" onClick={() => { void submitEdit() }}>
                  {busy ? '正在保存…' : '保存修改'}
                </button>
                : catalogMode
                  ? <button type="button" className="primary-button" disabled={!canSubmit}
                    aria-label="保存" onClick={() => { void submitAdd() }}>
                    {busy ? '正在保存…' : '保存'}
                  </button>
                  : wired
                    ? <button type="button" className="primary-button" disabled={!canSubmit}
                      aria-label="校验并添加模型" onClick={() => { void submitAdd() }}>
                      {busy ? '正在保存…' : '校验并添加模型'}
                    </button>
                    : deepseekWired
                      ? <button type="button" className="primary-button" disabled={!deepseekCanSubmit}
                        aria-label="校验并添加模型" onClick={() => { void submitDeepseek() }}>
                        {busy ? '正在保存…' : '校验并添加模型'}
                      </button>
                      : <button type="submit" className="primary-button" disabled aria-label="校验并添加模型">校验并添加模型</button>}
            </div>
          </form>
        </div>
      </div>
      : null}
    {confirming
      ? <div className="settings-modal-backdrop" role="presentation"
        onKeyDown={event => { if (event.key === 'Escape') setConfirming(false) }}>
        <div className="settings-modal" role="dialog" aria-modal="true" aria-label="放弃未保存的模型配置？">
          <h3>放弃未保存的模型配置？</h3>
          <p>关闭后，本次输入的 Endpoint、模型能力和 API Key 都会被清空。</p>
          <div className="settings-modal-actions">
            <button type="button" className="text-button" aria-label="继续编辑" onClick={() => setConfirming(false)}>继续编辑</button>
            <button type="button" className="text-button" aria-label="放弃更改" onClick={leaveForm}>放弃更改</button>
          </div>
        </div>
      </div>
      : null}

      <RouteMetricsSection {...(routeMetrics === undefined ? {} : { routeMetrics })} />
      <RoutingSection {...(routing === undefined ? {} : { routing })} {...(modelRoutes === undefined ? {} : { modelRoutes })} />
  </section>
}
