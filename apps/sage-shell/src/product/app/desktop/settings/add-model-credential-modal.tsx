import { useEffect, useRef, useState, type ReactNode } from 'react'

import { StatusDot, type StatusDotTone } from '../ui/atelier-primitives.js'
import { Modal } from '../ui/dialog.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'
import type { ModelProvidersOutcome, ModelRouteRead, ModelRoutesController } from './model-routes.js'
import {
  BUILTIN_DEEPSEEK_FALLBACK_MODELS,
  DEEPSEEK_MODEL_OPTIONS,
  DEEPSEEK_TYPE_OPTIONS,
  OBSERVED_CATALOG_PROVIDERS,
  OPENAI_COMPATIBLE_API_TYPES,
  PROVIDER_GROUPS,
  PROVIDER_NAMES,
  type ModelProviderId,
} from './settings-models.js'
import { ModelSelectMenu, type DeepseekModelsRead, type ModelsPanel } from './settings-models-controls.js'

function PadlockGlyph(): ReactNode {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

type TestReceipt =
  | null
  | { readonly state: 'pending' | 'ok' | 'ready' | 'error'; readonly tone: StatusDotTone; readonly text: string }

const QUICK_PROVIDERS = [
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'custom', label: '自定义' },
] as const

export interface AddModelCredentialModalProps {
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
  readonly onPrefetchDeepseekModels?: () => void
  readonly onDeepseekModelsResolved?: (models: readonly { readonly id: string; readonly name: string }[]) => void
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
}

/** Wave D7 (ADR-0727 / 70b): 520px S4 centered modal with quick provider bar, frameless S3 wells,
 *  system keychain lock badge, and honest connection test receipt. */
export function AddModelCredentialModal(props: AddModelCredentialModalProps): ReactNode {
  const {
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
    onPrefetchDeepseekModels,
    onDeepseekModelsResolved,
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
  } = props

  const [connectionName, setConnectionName] = useState(editRoute?.displayName ?? '')
  const [testingConn, setTestingConn] = useState(false)
  const [testReceipt, setTestReceipt] = useState<TestReceipt>(null)
  const deepseekPrefetchAttemptedRef = useRef(false)
  useEffect(() => {
    if (provider !== 'deepseek' || modelRoutes === undefined) {
      deepseekPrefetchAttemptedRef.current = false
      return
    }
    if (deepseekRead !== null || deepseekPrefetchAttemptedRef.current) return
    deepseekPrefetchAttemptedRef.current = true
    if (onPrefetchDeepseekModels !== undefined) onPrefetchDeepseekModels()
    else onLoadDeepseekModels()
  }, [provider, deepseekRead, modelRoutes, onPrefetchDeepseekModels, onLoadDeepseekModels])

  const activeQuickId: (typeof QUICK_PROVIDERS)[number]['id'] | null =
    catalogRoute === 'openai'
      ? 'openai'
      : catalogRoute !== null
        ? null
        : provider === 'deepseek'
          ? 'deepseek'
          : provider === 'anthropic-compatible'
            ? 'anthropic'
            : provider === 'openai-compatible'
              ? 'custom'
              : null

  const applyQuickProvider = (id: (typeof QUICK_PROVIDERS)[number]['id']): void => {
    if (editRoute !== null) return
    setTestReceipt(null)
    if (id === 'deepseek') {
      setProvider('deepseek')
      setCatalogRoute(null)
    } else if (id === 'anthropic') {
      setProvider('anthropic-compatible')
      setCatalogRoute(null)
    } else if (id === 'openai') {
      setCatalogRoute('openai')
    } else {
      setProvider('openai-compatible')
      setCatalogRoute(null)
    }
    setPanel(null)
  }

  const runTestConnection = async (): Promise<void> => {
    if (testingConn) return
    if (editRoute !== null && modelRoutes !== undefined) {
      setTestingConn(true)
      setTestReceipt({ state: 'pending', tone: 'neutral', text: '正在测试连接…' })
      try {
        const outcome = await modelRoutes.testConnection(editRoute.route)
        if (outcome.kind === 'tested' && outcome.test.state === 'ok') {
          setTestReceipt({
            state: 'ok',
            tone: 'success',
            text: `连接正常 · ${String(outcome.test.latencyMs ?? '?')}ms`,
          })
        } else if (outcome.kind === 'tested') {
          setTestReceipt({
            state: 'error',
            tone: 'danger',
            text: outcome.test.state === 'auth_failed' ? '鉴权失败，请核对密钥' : '服务商未通过连接验证',
          })
        } else {
          setTestReceipt({
            state: 'error',
            tone: 'danger',
            text: explainRefusal('测试未能发起', outcome.kind === 'refused' ? outcome.code : 'unreachable'),
          })
        }
      } finally {
        setTestingConn(false)
      }
      return
    }
    if (!(wired || catalogMode || deepseekWired)) {
      setTestReceipt({ state: 'error', tone: 'warning', text: '当前仅展示，暂不可发起连接测试' })
      return
    }
    if (wired && endpoint.trim() === '') {
      setTestReceipt({ state: 'error', tone: 'warning', text: '请先填入接口地址' })
      return
    }
    if (wired && derived === undefined) {
      setTestReceipt({ state: 'error', tone: 'warning', text: '接口地址格式无效' })
      return
    }
    if (keyDraft.trim() === '' && !(deepseekWired && credentialConfigured === true)) {
      setTestReceipt({ state: 'error', tone: 'warning', text: '请先填入 API Key' })
      return
    }
    if (modelRoutes?.testDraftConnection === undefined) {
      setTestReceipt({ state: 'error', tone: 'warning', text: '当前未接入主进程连通测试通道' })
      return
    }
    setTestingConn(true)
    setTestReceipt({ state: 'pending', tone: 'neutral', text: '正在测试连接…' })
    try {
      const targetRoute = catalogRoute ?? (deepseekWired ? 'deepseek-official' : derived?.route)
      const draftApi = apiType === 'openai-responses' || apiType === 'anthropic-messages' ? apiType : 'openai-completions'
      const outcome = await modelRoutes.testDraftConnection({
        ...(targetRoute === undefined ? {} : { route: targetRoute }),
        provider: catalogRoute ?? provider,
        ...(wired ? { api: draftApi, baseURL: endpoint.trim() } : {}),
        ...(keyDraft.trim() === '' ? {} : { apiKey: keyDraft.trim() }),
      })
      if (outcome.kind === 'tested' && outcome.test.state === 'ok') {
        if (deepseekWired && onDeepseekModelsResolved !== undefined) {
          const resolvedModels = outcome.test.modelIds !== undefined && outcome.test.modelIds.length > 0
            ? outcome.test.modelIds.map((id) => ({ id, name: id }))
            : BUILTIN_DEEPSEEK_FALLBACK_MODELS.map((model) => ({ id: model.id, name: model.name }))
          onDeepseekModelsResolved(resolvedModels)
        }
        setTestReceipt({
          state: 'ok',
          tone: 'success',
          text: `连接正常 · ${String(outcome.test.latencyMs ?? '?')}ms`,
        })
      } else if (outcome.kind === 'tested') {
        setTestReceipt({
          state: 'error',
          tone: 'danger',
          text: outcome.test.state === 'auth_failed'
            ? '鉴权失败，请核对密钥'
            : outcome.test.state === 'credential-missing'
              ? '请先填入 API Key'
              : '服务商未通过连接验证',
        })
      } else {
        setTestReceipt({
          state: 'error',
          tone: 'danger',
          text: explainRefusal('测试未能发起', outcome.kind === 'refused' ? outcome.code : 'unreachable'),
        })
      }
    } finally {
      setTestingConn(false)
    }
  }

  const keyEditable = wired || catalogMode || deepseekWired
  const allDeepseekChecked = deepseekRead !== null && deepseekRead.kind === 'read' && deepseekRead.models.length > 0 && deepseekRead.models.every((model) => checkedModels?.includes(model.id) === true)

  return (
    <Modal
      onClose={closeForm}
      closeOnBackdrop={false}
      label={editRoute === null ? '添加模型' : '编辑模型'}
      className="settings-modal d7-m70"
      backdropClassName="settings-modal-backdrop d7-mb"
      initialFocus="form input, form select, form button, form textarea"
    >
      <div className="d7-m70b" data-modal-70b="true">
        <div className="settings-modal-header">
          <h3>{editRoute === null ? '添加模型' : `编辑模型 · ${editRoute.route}`}</h3>
          <button
            type="button"
            className="icon-button"
            aria-label={editRoute === null ? '关闭添加模型' : '关闭编辑模型'}
            title={editRoute === null ? '关闭添加模型' : '关闭编辑模型'}
            onClick={closeForm}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        <form onSubmit={(event) => { event.preventDefault(); if (editRoute !== null) onSubmitEdit(); else if (wired) onSubmitAdd() }}>
          <div className="d7-qbar" aria-label="快捷选择供应商">
            {QUICK_PROVIDERS.map((item) => {
              const selected = activeQuickId === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  data-provider-quick={item.id}
                  aria-pressed={selected}
                  disabled={editRoute !== null}
                  className={`d7-qbtn${selected ? ' is-selected' : ''}${editRoute !== null ? ' ds1-solid-disabled' : ''}`}
                  onClick={() => applyQuickProvider(item.id)}
                >
                  {item.label}
                </button>
              )
            })}
          </div>
          <div className="settings-models-field">
            <label>供应商</label>
            <ModelSelectMenu
              panel="provider"
              label="供应商"
              value={catalogRoute === null
                ? providerName
                : (Object.keys(OBSERVED_CATALOG_PROVIDERS).find((name) => OBSERVED_CATALOG_PROVIDERS[name] === catalogRoute) ?? catalogRoute)}
              open={panel === 'provider' && editRoute === null}
              onOpen={() => {
                if (editRoute !== null) return
                setPanel('provider')
                if (modelRoutes !== undefined && providersRead === null) {
                  void modelRoutes.providers().then((outcome) => { setProvidersRead(outcome) })
                }
              }}
              onClose={() => setPanel(null)}
            >
              {PROVIDER_GROUPS.map((group) => {
                const entries = group.names
                  .map((name) => ({
                    name,
                    catalogId: OBSERVED_CATALOG_PROVIDERS[name],
                    id: (Object.keys(PROVIDER_NAMES) as ModelProviderId[]).find((key) => key !== 'aliyun' && PROVIDER_NAMES[key] === name),
                  }))
                  .filter((entry) => entry.catalogId !== undefined || entry.id !== undefined)
                if (entries.length === 0) return null
                return (
                  <div role="group" aria-label={group.group} key={group.group}>
                    <h3>{group.group}</h3>
                    {entries.map(({ name, catalogId, id }) => {
                      const selected = catalogId !== undefined
                        ? catalogRoute === catalogId
                        : catalogRoute === null && name === providerName
                      return (
                        <button
                          type="button"
                          role="option"
                          aria-label={name}
                          aria-selected={selected}
                          tabIndex={selected ? 0 : -1}
                          key={name}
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
                          }}
                        >
                          <span>{name}</span>{selected ? <Icon name="check" size={16} /> : null}
                        </button>
                      )
                    })}
                  </div>
                )
              })}
              {providersRead !== null && providersRead.kind === 'read' && providersRead.providers.some((entry) => !entry.declared)
                ? (
                  <div role="group" aria-label="本机内置目录">
                    <h3>本机内置目录</h3>
                    {providersRead.providers.filter((entry) => !entry.declared).map((entry) => {
                      const selected = catalogRoute === entry.provider
                      return (
                        <button
                          type="button"
                          role="option"
                          aria-selected={selected}
                          tabIndex={selected ? 0 : -1}
                          key={entry.provider}
                          onClick={() => { setCatalogRoute(entry.provider); setPanel(null) }}
                        >
                          <span>{entry.displayName}</span>{selected ? <Icon name="check" size={16} /> : null}
                        </button>
                      )
                    })}
                  </div>
                )
                : null}
            </ModelSelectMenu>
          </div>
          {quickPresetSlot}
          <div className="settings-models-field">
            <label htmlFor="models-connection-name">连接名称（可选）</label>
            <input
              id="models-connection-name"
              className="settings-models-text d7-in"
              type="text"
              aria-label="连接名称"
              placeholder="例如：主力推理密钥"
              value={connectionName}
              autoComplete="off"
              onChange={(event) => setConnectionName(event.currentTarget.value)}
            />
          </div>
          {catalogMode
            ? (
              <div className="settings-models-field">
                <p className="settings-observed-note">这个服务商已预设接口地址和模型列表，填好 API Key 就能用。</p>
              </div>
            )
            : compatible
              ? (
                <>
                  {provider === 'openai-compatible'
                    ? (
                      <div className="settings-models-field">
                        <label>API 类型</label>
                        <ModelSelectMenu
                          panel="api-type"
                          label="API 类型"
                          value={apiType}
                          open={panel === 'api-type'}
                          onOpen={() => setPanel('api-type')}
                          onClose={() => setPanel(null)}
                        >
                          {OPENAI_COMPATIBLE_API_TYPES.map((option) => {
                            const selected = option === apiType
                            return (
                              <button
                                type="button"
                                role="option"
                                aria-selected={selected}
                                tabIndex={selected ? 0 : -1}
                                key={option}
                                onClick={() => { setApiType(option); setPanel(null) }}
                              >
                                <span>{option}</span>{selected ? <Icon name="check" size={16} /> : null}
                              </button>
                            )
                          })}
                        </ModelSelectMenu>
                      </div>
                    )
                    : null}
                  <div className="settings-models-field">
                    <label htmlFor={wired ? 'models-endpoint' : 'models-endpoint-readonly'}>接口地址（Base URL）</label>
                    {wired
                      ? (
                        <input
                          id="models-endpoint"
                          className="settings-models-text d7-in"
                          type="text"
                          aria-label="接口地址（Base URL）"
                          aria-required="true"
                          placeholder="https://api.example.com/v1"
                          value={endpoint}
                          autoComplete="off"
                          spellCheck={false}
                          onChange={(event) => setEndpoint(event.currentTarget.value)}
                        />
                      )
                      : (
                        <input
                          id="models-endpoint-readonly"
                          className="settings-models-text d7-in"
                          type="text"
                          aria-label="接口地址（Base URL）"
                          placeholder="https://api.example.com/v1"
                          value=""
                          readOnly
                          autoComplete="off"
                        />
                      )}
                  </div>
                  {compatibleModelIdSlot}
                </>
              )
              : (
                <>
                  <div className="settings-models-field">
                    <label>类型</label>
                    <ModelSelectMenu
                      panel="type"
                      label="类型"
                      value={provider === 'deepseek' ? '按量付费' : '套餐额度'}
                      open={panel === 'type'}
                      onOpen={() => setPanel('type')}
                      onClose={() => setPanel(null)}
                    >
                      {(provider === 'deepseek' ? DEEPSEEK_TYPE_OPTIONS : ['套餐额度']).map((option) => (
                        <button
                          type="button"
                          role="option"
                          aria-selected="true"
                          tabIndex={0}
                          key={option}
                          onClick={() => setPanel(null)}
                        >
                          <span>{option}</span><Icon name="check" size={16} />
                        </button>
                      ))}
                    </ModelSelectMenu>
                  </div>
                  <div className="settings-models-field">
                    <label>模型</label>
                    <ModelSelectMenu
                      panel="models"
                      label="选择模型"
                      value={(checkedModels?.length ?? 0) > 0 ? `已选择 ${String(checkedModels!.length)} 个模型` : '选择模型'}
                      describedBy="models-models-count"
                      open={panel === 'models'}
                      onOpen={onLoadDeepseekModels}
                      onClose={() => setPanel(null)}
                    >
                      <span id="models-models-count" hidden>已选择 {checkedModels?.length ?? 0} 个模型</span>
                      {provider === 'deepseek' && modelRoutes !== undefined
                        ? deepseekRead === null
                          ? (
                            <button type="button" role="menuitemcheckbox" aria-checked="false" tabIndex={-1} disabled>
                              <span>模型目录读取中…</span>
                            </button>
                          )
                          : deepseekRead.kind === 'unavailable'
                            ? (
                              <button type="button" role="menuitemcheckbox" aria-checked="false" tabIndex={-1} disabled>
                                <span>模型目录读取失败</span>
                              </button>
                            )
                            : (
                              <>
                                <button
                                  type="button"
                                  role="menuitemcheckbox"
                                  aria-checked={allDeepseekChecked}
                                  tabIndex={-1}
                                  onClick={() => setCheckedModels(() => allDeepseekChecked
                                    ? []
                                    : deepseekRead.models.map((model) => model.id))}
                                >
                                  <span>全选</span>{allDeepseekChecked ? <Icon name="check" size={16} /> : null}
                                </button>
                                {deepseekRead.models.map((model) => {
                                  const checked = checkedModels?.includes(model.id) === true
                                  return (
                                    <button
                                      type="button"
                                      role="menuitemcheckbox"
                                      aria-checked={checked}
                                      tabIndex={-1}
                                      key={model.id}
                                      onClick={() => setCheckedModels((previous) => {
                                        const current = previous ?? []
                                        return current.includes(model.id)
                                          ? current.filter((id) => id !== model.id)
                                          : [...current, model.id]
                                      })}
                                    >
                                      <span>{model.name}</span>{checked ? <Icon name="check" size={16} /> : null}
                                    </button>
                                  )
                                })}
                              </>
                            )
                        : DEEPSEEK_MODEL_OPTIONS.map((name) => (
                          <button
                            type="button"
                            role="menuitemcheckbox"
                            aria-checked="false"
                            aria-disabled="true"
                            disabled
                            tabIndex={-1}
                            key={name}
                            className="ds1-solid-disabled"
                          >
                            <span>{name}</span>
                          </button>
                        ))}
                    </ModelSelectMenu>
                  </div>
                </>
              )}
          <div className="settings-models-field">
            <div className="d7-lr">
              <label htmlFor={keyEditable ? 'models-api-key' : 'models-api-key-readonly'}>API Key</label>
              <span className="d7-kb" data-keychain-badge="true">
                <PadlockGlyph />
                <span>仅存于本机系统钥匙串</span>
              </span>
            </div>
            {keyEditable
              ? (
                <>
                  <input
                    id="models-api-key"
                    className="d7-in"
                    type="password"
                    aria-label="API Key"
                    aria-required={editRoute === null && !(deepseekWired && credentialConfigured === true)}
                    placeholder="请输入 API Key"
                    value={keyDraft}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => setKeyDraft(event.currentTarget.value)}
                  />
                  <p className="settings-observed-note">
                    {editRoute === null && !(deepseekWired && credentialConfigured === true)
                      ? '密钥只保存在这台电脑上，保存后不显示明文，也不会立即发请求。'
                      : '留空则保留现有密钥，输入新值会覆盖原密钥。'}
                  </p>
                </>
              )
              : (
                <>
                  <input
                    id="models-api-key-readonly"
                    className="d7-in"
                    type="password"
                    aria-label="API Key"
                    placeholder="请输入 API Key"
                    value=""
                    readOnly
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <p className="settings-observed-note">此页面仅展示，当前不可录入或保存密钥。</p>
                </>
              )}
          </div>
          {notice !== null ? <p className="settings-observed-note" role="status">{notice}</p> : null}
          {saveBlockedReason === null ? null : <p className="settings-observed-note" role="status">{saveBlockedReason}</p>}
          <p className="settings-observed-note" data-egress-disclosure="true">仅当前对话必要文本会发往所选模型服务商；本地文件与钥匙串凭证始终留在本机</p>
          <div className="settings-modal-actions d7-mf">
            <div className="d7-mt">
              <button
                type="button"
                className="text-button d7-tc"
                aria-label="测试连接"
                disabled={testingConn}
                onClick={() => { void runTestConnection() }}
              >
                {testingConn ? '测试中…' : '测试连接'}
              </button>
              {testReceipt !== null ? (
                <span data-test-receipt={testReceipt.state} role="status">
                  <StatusDot tone={testReceipt.tone} label={testReceipt.text} />
                </span>
              ) : null}
            </div>
            <div className="d7-ma">
              <button type="button" className="text-button" aria-label="取消" onClick={closeForm}>取消</button>
              {(wired || catalogMode) && editRoute !== null
                ? (
                  <button
                    type="button"
                    className="primary-button d7-btn"
                    disabled={busy || (!catalogMode && (derived === undefined || modelIdsCount === 0))}
                    aria-label="保存修改"
                    onClick={onSubmitEdit}
                  >
                    {busy ? '正在保存…' : '保存模型'}
                  </button>
                )
                : catalogMode
                  ? (
                    <button
                      type="button"
                      className="primary-button d7-btn"
                      disabled={!canSubmit}
                      aria-label="保存"
                      onClick={onSubmitAdd}
                    >
                      {busy ? '正在保存…' : '保存模型'}
                    </button>
                  )
                  : wired
                    ? (
                      <button
                        type="button"
                        className="primary-button d7-btn"
                        disabled={!canSubmit}
                        aria-label="校验并添加模型"
                        onClick={onSubmitAdd}
                      >
                        {busy ? '正在保存…' : '保存模型'}
                      </button>
                    )
                    : deepseekWired
                      ? (
                        <button
                          type="button"
                          className="primary-button d7-btn"
                          disabled={!deepseekCanSubmit}
                          aria-label="校验并添加模型"
                          onClick={onSubmitDeepseek}
                        >
                          {busy ? '正在保存…' : '保存模型'}
                        </button>
                      )
                      : (
                        <button
                          type="submit"
                          className="primary-button d7-btn"
                          disabled
                          aria-label="校验并添加模型"
                        >
                          保存模型
                        </button>
                      )}
            </div>
          </div>
        </form>
      </div>
    </Modal>
  )
}
