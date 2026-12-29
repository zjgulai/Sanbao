import { DefaultModelSection, InstanceCredentialCard, ModelRouteRow, routeApiFor, routeSaveNotice, type DeepseekModelsRead, type ModelsPanel } from './settings-models-controls.js'
import { ModelsProviderFormModal } from './settings-models-form-modal.js'
import { loadDeepseekCatalogModels, submitAddedModelRoute, submitDeepseekProviderModels, submitEditedModelRoute } from './settings-models-route-mutations.js'
import { EmbeddingConfigCard } from './settings-embedding-card.js'
import { useEffect, useState, type ReactNode } from 'react'
import { RouteMetricsSection } from './settings-route-metrics.js'; import { RoutingSection } from './settings-routing-pane.js'
import { ModelStrategySection } from './settings-model-strategy-section.js'
import type { SettingsController } from './settings-controller.js'
import { parseBatchModelInput, parseMagpieImportPayload, RELAY_HUB_PRESETS, type RelayHubPreset, recordRelayFailure } from '../../../models/relay-hub-engine.js'

import { ConfirmDialog } from '../ui/dialog.js'
import { type InstanceCredentialController } from './instance-credential.js'
import {
  deriveRouteFromEndpoint,
  type ModelProvidersOutcome,
  type ModelRoutesController,
  type ModelRoutesListRead,
  type ModelRouteRead,
} from './model-routes.js'
import {
  PROVIDER_NAMES,
  type ModelProviderId,
} from './settings-models.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { explainRefusal } from '../ui/reason-copy.js'

export function ModelsPane({ credential, modelRoutes, routeMetrics, routing, settings, runtimeCapabilities, onNavigatePage }: {
  readonly credential?: InstanceCredentialController
  readonly modelRoutes?: ModelRoutesController
  /** A17: the per-route aggregate; absent keeps the pane without that section. */
  readonly routeMetrics?: import('./route-metrics-parsers.js').DesktopRouteMetrics | null
  readonly routing?: import('./route-metrics-parsers.js').DesktopRoutingPolicy
  readonly settings?: SettingsController
  readonly runtimeCapabilities?: import('../client/client.js').DesktopRuntimeCapabilities
  /** Reuses the settings shell's existing cross-page navigation (no new route). */
  readonly onNavigatePage?: (page: '扩展' | '工作区') => void
}): ReactNode {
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
  const deepseekWired = modelRoutes !== undefined && provider === 'deepseek'
  const deepseekCanSubmit = deepseekWired && !busy
    && deepseekRead !== null && deepseekRead.kind === 'read' && deepseekRead.models.length > 0
    && (checkedModels?.length ?? 0) > 0
    && (keyDraft === '' ? credentialConfigured === true : keyDraft === keyDraft.trim())
  const syncDefaultFromCatalog = async (): Promise<void> => {
    if (modelRoutes === undefined || typeof modelRoutes.catalog !== 'function') return
    try {
      const cat = await modelRoutes.catalog()
      if (cat.kind === 'read' && cat.catalog.default !== null) {
        setActiveDefaultModel(`${cat.catalog.default.provider}/${cat.catalog.default.model}`)
      }
    } catch {
      // Catalog default is best-effort enrichment; routes list stays authoritative.
    }
  }
  const refresh = async (): Promise<void> => {
    if (modelRoutes === undefined) return
    setListRead(await modelRoutes.list())
    void syncDefaultFromCatalog()
  }
  useEffect(() => {
    let active = true
    if (modelRoutes === undefined) return () => { active = false }
    void modelRoutes.list().then((next) => { if (active) setListRead(next) })
    if (typeof modelRoutes.catalog === 'function') {
      void modelRoutes.catalog().then((cat) => {
        if (active && cat.kind === 'read' && cat.catalog.default !== null) {
          setActiveDefaultModel((prev) => prev ?? `${cat.catalog.default!.provider}/${cat.catalog.default!.model}`)
        }
      }).catch(() => undefined)
    }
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
  const saveBlockedReason = busy || catalogMode ? null
    : wired ? (derived === undefined ? '填入有效的接口地址后才能保存。' : modelIds.length === 0 ? '至少添加一个 Model ID 后才能保存。' : editRoute === null && keyDraft.trim() === '' ? '填入 API Key 后才能保存。' : null)
    : deepseekWired ? ((checkedModels?.length ?? 0) === 0 ? '至少选择一个模型后才能保存。' : keyDraft.trim() === '' && credentialConfigured !== true ? '填入 API Key 后才能保存。' : null)
    : null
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
    await submitEditedModelRoute({
      modelRoutes, editRoute, expectedRevision: editRevision(), provider, apiType, endpoint, modelIds, keyDraft, derived,
      setBusy, setNotice, leaveForm, clearEditRoute: () => setEditRoute(null), refresh,
    })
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
    await submitAddedModelRoute({
      modelRoutes, catalogMode, catalogRoute, canSubmit, derived, provider, apiType, endpoint, modelIds, keyDraft,
      setBusy, setNotice, leaveForm, refresh,
    })
  }
  const prefetchDeepseekModels = (): void => {
    loadDeepseekCatalogModels(modelRoutes, setDeepseekRead, setCheckedModels, { allowFallback: true })
  }
  const loadDeepseekModels = (): void => {
    setPanel('models')
    prefetchDeepseekModels()
  }
  const handleDeepseekModelsResolved = (models: readonly { readonly id: string; readonly name: string }[]): void => {
    setDeepseekRead({ kind: 'read', models })
    setCheckedModels((previous) => (previous === null || previous.length === 0 ? models.map((model) => model.id) : previous))
  }
  const submitDeepseek = async (): Promise<void> => {
    if (busy || modelRoutes === undefined || provider !== 'deepseek' || !deepseekCanSubmit) return
    await submitDeepseekProviderModels({ modelRoutes, checkedModels, keyDraft, setBusy, setNotice, leaveForm })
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
  const [activeDefaultModel, setActiveDefaultModel] = useState<string | null>(null)
  const applyDefaultModel = (providerId: string, modelId: string): void => {
    if (modelRoutes === undefined) return
    void modelRoutes.setDefault({ provider: providerId, model: modelId }).then((res) => {
      if (res.kind === 'set') {
        setActiveDefaultModel(`${providerId}/${modelId}`)
        setNotice(`已将「${providerId} / ${modelId}」设为本机默认模型。`)
      } else {
        setNotice(explainRefusal('设为默认模型未完成', res.kind === 'refused' ? res.code : 'unreachable'))
      }
    })
  }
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
  const copy = useDesktopCopy()
  const quickPresetSlot = !catalogMode && !compatible && panel === null && modelRoutes !== undefined
    ? <div className="composer-chips" aria-label="常用模型服务商快速填入">
      {RELAY_HUB_PRESETS.map((preset) => <button key={preset.presetId} type="button" className="text-button"
        aria-label={`快速填入 ${preset.presetId}`} onClick={() => applyRelayPreset(preset)}>{preset.label}</button>)}
    </div>
    : null
  const compatibleModelIdSlot = wired
    ? <div className="settings-models-field">
      <label htmlFor="models-model-id">Model ID</label>
      <div className="settings-models-modelid">
        <input id="models-model-id" className="settings-models-text" type="text"
          aria-label="Model ID" aria-required={modelIds.length === 0} placeholder="例如 qwen3.8-max"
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
    : null
  return <section className="settings-observed settings-models" aria-label={copy.settings.modelsTitle}>
    <header className="settings-models-heading">
      <div>
        <div className="settings-pane-head">
          <h2>{copy.settings.modelsTitle}</h2>
          {notice !== null && !formOpen && notice.includes('已') ? <span className="settings-saved-pill">✓ 已更新</span> : null}
        </div>
        <p>{copy.settings.modelsSubtitle}</p>
        <p className="page-note" data-egress-disclosure="true">仅当前对话必要文本会发往所选模型服务商；本地文件与钥匙串凭证始终留在本机</p>
      </div>
      {onNavigatePage === undefined
        ? null
        : <button type="button" className="text-button" aria-label="前往扩展"
            onClick={() => onNavigatePage('扩展')}>前往扩展</button>}
      <button type="button" className="primary-button d7-btn" aria-label="添加模型"
        onClick={() => { setProvider(defaultProvider); setPanel(null); setNotice(null); setFormOpen(true) }}>+ 添加模型</button>
    </header>
    <ModelStrategySection {...(settings === undefined ? {} : { settings })} routes={routes} />
    {routes !== null && routes.length > 0 && modelRoutes !== undefined
      ? <DefaultModelSection routes={routes} activeKey={activeDefaultModel} busy={busy} onSelect={applyDefaultModel} />
      : null}
    {routes !== null && routes.length > 0
      ? <ul className="settings-models-list d7-card" aria-label="已配置模型">
        {routes.map(row => <ModelRouteRow
          key={row.route}
          row={row}
          busy={busy}
          testing={testingRoute === row.route}
          testingAny={testingRoute !== null}
          menuOpen={rowMenu === row.route}
          modelRoutes={modelRoutes}
          onToggleMenu={() => setRowMenu(rowMenu === row.route ? null : row.route)}
          onCloseMenu={() => setRowMenu(null)}
          onEdit={() => beginEdit(row)}
          onTest={() => { void testRoute(row.route) }}
          onSyncModels={() => { void syncDiscoveredModels(row) }}
          onUnsetCredential={() => { void unsetCredential(row) }}
          onRemove={() => { void removeRoute(row.route, row) }}
          onNotice={setNotice}
          onSetDefaultSuccess={setActiveDefaultModel}
        />)}
      </ul>
      : routes === null && listRead !== null && listRead.kind === 'unavailable'
        ? <p className="settings-observed-note" role="status" data-reason={listRead.code}>模型列表没加载出来，请重试。</p>
        : <p className="settings-models-empty">{copy.settings.modelsEmpty}</p>}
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
    <RoutingSection {...(routing === undefined ? {} : { routing })} {...(modelRoutes === undefined ? {} : { modelRoutes })} />
    {credential !== undefined ? <InstanceCredentialCard controller={credential} /> : null}
    <EmbeddingConfigCard initialConfig={runtimeCapabilities?.state === 'read' ? runtimeCapabilities.embeddingConfig : undefined} />
    <RouteMetricsSection {...(routeMetrics === undefined ? {} : { routeMetrics })} />
    {formOpen && !confirming
      ? <ModelsProviderFormModal
          editRoute={editRoute} closeForm={closeForm} provider={provider} providerName={providerName} setProvider={setProvider}
          panel={panel} setPanel={setPanel} catalogRoute={catalogRoute} setCatalogRoute={setCatalogRoute}
          catalogMode={catalogMode} compatible={compatible} wired={wired} deepseekWired={deepseekWired}
          credentialConfigured={credentialConfigured} modelRoutes={modelRoutes} providersRead={providersRead}
          setProvidersRead={setProvidersRead} apiType={apiType} setApiType={setApiType} endpoint={endpoint}
          setEndpoint={setEndpoint} deepseekRead={deepseekRead} checkedModels={checkedModels}
          setCheckedModels={setCheckedModels} onLoadDeepseekModels={loadDeepseekModels} onPrefetchDeepseekModels={prefetchDeepseekModels} onDeepseekModelsResolved={handleDeepseekModelsResolved} keyDraft={keyDraft}
          setKeyDraft={setKeyDraft} notice={notice} saveBlockedReason={saveBlockedReason} busy={busy}
          derived={derived} modelIdsCount={modelIds.length} canSubmit={canSubmit} deepseekCanSubmit={deepseekCanSubmit}
          onSubmitEdit={() => { void submitEdit() }} onSubmitAdd={() => { void submitAdd() }}
          onSubmitDeepseek={() => { void submitDeepseek() }} quickPresetSlot={quickPresetSlot}
          compatibleModelIdSlot={compatibleModelIdSlot}
        />
      : null}
    {confirming
      ? <ConfirmDialog title="放弃未保存的模型配置？"
        message="关闭后，本次输入的 Endpoint、模型能力和 API Key 都会被清空。"
        confirmLabel="放弃更改" cancelLabel="继续编辑"
        onConfirm={leaveForm} onCancel={() => setConfirming(false)}
        variant="danger" busy={busy}
        className="settings-modal" backdropClassName="settings-modal-backdrop" />
      : null}
  </section>
}
