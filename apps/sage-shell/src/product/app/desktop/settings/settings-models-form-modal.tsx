import type { ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { Modal } from '../ui/dialog.js'
import type { ModelProvidersOutcome, ModelRouteRead, ModelRoutesController } from './model-routes.js'
import {
  DEEPSEEK_MODEL_OPTIONS,
  DEEPSEEK_TYPE_OPTIONS,
  OBSERVED_CATALOG_PROVIDERS,
  OPENAI_COMPATIBLE_API_TYPES,
  PROVIDER_GROUPS,
  PROVIDER_NAMES,
  type ModelProviderId,
} from './settings-models.js'
import { ModelSelectMenu, type DeepseekModelsRead, type ModelsPanel } from './settings-models-controls.js'

export function ModelsProviderFormModal({
  editRoute,
  closeForm,
  provider,
  providerName,
  setProvider,
  panel,
  setPanel,
  catalogRoute,
  setCatalogRoute,
  catalogMode,
  compatible,
  wired,
  deepseekWired,
  credentialConfigured,
  modelRoutes,
  providersRead,
  setProvidersRead,
  apiType,
  setApiType,
  endpoint,
  setEndpoint,
  deepseekRead,
  checkedModels,
  setCheckedModels,
  onLoadDeepseekModels,
  keyDraft,
  setKeyDraft,
  notice,
  saveBlockedReason,
  busy,
  derived,
  modelIdsCount,
  canSubmit,
  deepseekCanSubmit,
  onSubmitEdit,
  onSubmitAdd,
  onSubmitDeepseek,
  quickPresetSlot,
  compatibleModelIdSlot,
}: {
  readonly editRoute: ModelRouteRead | null
  readonly closeForm: () => void
  readonly provider: ModelProviderId
  readonly providerName: string
  readonly setProvider: (provider: ModelProviderId) => void
  readonly panel: ModelsPanel | null
  readonly setPanel: (panel: ModelsPanel | null) => void
  readonly catalogRoute: string | null
  readonly setCatalogRoute: (route: string | null) => void
  readonly catalogMode: boolean
  readonly compatible: boolean
  readonly wired: boolean
  readonly deepseekWired: boolean
  readonly credentialConfigured: boolean | null
  readonly modelRoutes: ModelRoutesController | undefined
  readonly providersRead: ModelProvidersOutcome | null
  readonly setProvidersRead: (read: ModelProvidersOutcome) => void
  readonly apiType: string
  readonly setApiType: (apiType: string) => void
  readonly endpoint: string
  readonly setEndpoint: (endpoint: string) => void
  readonly deepseekRead: DeepseekModelsRead
  readonly checkedModels: readonly string[] | null
  readonly setCheckedModels: (updater: (previous: readonly string[] | null) => readonly string[] | null) => void
  readonly onLoadDeepseekModels: () => void
  readonly keyDraft: string
  readonly setKeyDraft: (keyDraft: string) => void
  readonly notice: string | null
  readonly saveBlockedReason: string | null
  readonly busy: boolean
  readonly derived: { readonly route: string; readonly apiKeyEnv: string } | undefined
  readonly modelIdsCount: number
  readonly canSubmit: boolean
  readonly deepseekCanSubmit: boolean
  readonly onSubmitEdit: () => void
  readonly onSubmitAdd: () => void
  readonly onSubmitDeepseek: () => void
  readonly quickPresetSlot: ReactNode
  readonly compatibleModelIdSlot: ReactNode
}): ReactNode {
  return <Modal onClose={closeForm} closeOnBackdrop={false}
    label={editRoute === null ? '添加模型' : '编辑模型'}
    className="settings-modal" backdropClassName="settings-modal-backdrop"
    initialFocus="form input, form select, form button, form textarea">
    <div className="settings-modal-header">
      <h3>{editRoute === null ? '添加模型' : `编辑模型 · ${editRoute.route}`}</h3>
      <button type="button" className="icon-button" aria-label={editRoute === null ? '关闭添加模型' : '关闭编辑模型'} onClick={closeForm}><Icon name="close" size={16} /></button>
    </div>
    <form onSubmit={event => { event.preventDefault(); if (editRoute !== null) onSubmitEdit(); else if (wired) onSubmitAdd() }}>
      <div className="settings-models-field">
        <label>供应商</label>
        <ModelSelectMenu panel="provider" label="供应商"
          value={catalogRoute === null ? providerName : (Object.keys(OBSERVED_CATALOG_PROVIDERS).find(name => OBSERVED_CATALOG_PROVIDERS[name] === catalogRoute) ?? catalogRoute)}
          open={panel === 'provider' && editRoute === null}
          onOpen={() => {
            if (editRoute !== null) return
            setPanel('provider')
            if (modelRoutes !== undefined && providersRead === null) {
              void modelRoutes.providers().then((outcome) => { setProvidersRead(outcome) })
            }
          }}
          onClose={() => setPanel(null)}>
          {PROVIDER_GROUPS.map((group) => {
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
      {quickPresetSlot}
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
                aria-label="接口地址（Base URL）" aria-required="true" placeholder="https://api.example.com/v1"
                value={endpoint} autoComplete="off" spellCheck={false}
                onChange={event => setEndpoint(event.currentTarget.value)} />
              : <input id="models-endpoint-readonly" className="settings-models-text" type="text"
                aria-label="接口地址（Base URL）" placeholder="https://api.example.com/v1"
                value="" readOnly autoComplete="off" />}
          </div>
          {compatibleModelIdSlot}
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
              open={panel === 'models'} onOpen={onLoadDeepseekModels}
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
                        onClick={() => setCheckedModels(() => (checkedModels?.length ?? 0) === deepseekRead.models.length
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
                  <button type="button" role="menuitemcheckbox" aria-checked="false" aria-disabled="true" disabled tabIndex={-1} key={name}
                    className="ds1-solid-disabled">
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
              aria-required={editRoute === null && !(deepseekWired && credentialConfigured === true)}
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
        {saveBlockedReason === null ? null : <p className="settings-observed-note" role="status">{saveBlockedReason}</p>}
        <button type="button" className="text-button" aria-label="取消" onClick={closeForm}>取消</button>
        {(wired || catalogMode) && editRoute !== null
          ? <button type="button" className="primary-button"
            disabled={busy || (!catalogMode && (derived === undefined || modelIdsCount === 0))}
            aria-label="保存修改" onClick={onSubmitEdit}>
            {busy ? '正在保存…' : '保存修改'}
          </button>
          : catalogMode
            ? <button type="button" className="primary-button" disabled={!canSubmit}
              aria-label="保存" onClick={onSubmitAdd}>
              {busy ? '正在保存…' : '保存'}
            </button>
            : wired
              ? <button type="button" className="primary-button" disabled={!canSubmit}
                aria-label="校验并添加模型" onClick={onSubmitAdd}>
                {busy ? '正在保存…' : '校验并添加模型'}
              </button>
              : deepseekWired
                ? <button type="button" className="primary-button" disabled={!deepseekCanSubmit}
                  aria-label="校验并添加模型" onClick={onSubmitDeepseek}>
                  {busy ? '正在保存…' : '校验并添加模型'}
                </button>
                : <button type="submit" className="primary-button" disabled aria-label="校验并添加模型">校验并添加模型</button>}
      </div>
    </form>
  </Modal>
}
