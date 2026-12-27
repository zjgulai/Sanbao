import { useEffect, useRef, useState, type ReactNode } from 'react'
import { buildMagpieExportLink } from '../../../models/relay-hub-engine.js'
import { INSTANCE_CREDENTIAL_NAME, type InstanceCredentialController, type InstanceCredentialRead, type InstanceCredentialSaveOutcome } from './instance-credential.js'
import type { ModelRouteDraftProfile, ModelRouteRead, ModelRoutesController } from './model-routes.js'
import type { ModelProviderId } from './settings-models.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { Icon } from '../ui/icons.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { explainRefusal } from '../ui/reason-copy.js'

export type ModelsPanel = 'provider' | 'type' | 'models' | 'api-type'

/** ADR-0344: the live model checklist of the official DeepSeek provider, read lazily. */
export type DeepseekModelsRead =
  | null
  | { readonly kind: 'read', readonly models: readonly { readonly id: string, readonly name: string }[] }
  | { readonly kind: 'unavailable' }

export function ModelSelectMenu({ panel, label, value, open, onOpen, onClose, children, describedBy }: {
  readonly panel: ModelsPanel
  readonly label: string
  readonly value: string
  readonly open: boolean
  readonly onOpen: () => void
  readonly onClose: () => void
  readonly children: ReactNode
  readonly describedBy?: string
}): ReactNode {
  const menuId = `models-${panel}-options`
  return <div className="settings-models-select" data-models-select={panel}>
    <button type="button" role="combobox" aria-label={label} aria-expanded={open}
      aria-describedby={describedBy} aria-haspopup={panel === 'models' ? 'menu' : 'listbox'}
      aria-controls={open ? menuId : undefined}
      onClick={() => (open ? onClose() : onOpen())}
      onKeyDown={event => { if (open && event.key === 'Escape') { event.stopPropagation(); onClose() } }}>
      <span className="settings-models-select-value">{value}</span>
    </button>
    {open
      ? <div id={menuId} className={`settings-models-options settings-models-options-${panel}`}
        role={panel === 'models' ? 'menu' : 'listbox'} aria-label={label}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }}>
        {children}
      </div>
      : null}
  </div>
}

function credentialReadLabel(read: InstanceCredentialRead): string {
  if (read.kind === 'loading') return '正在读取密钥状态…'
  if (read.kind === 'unavailable') {
    return read.code === 'credential-identity-unavailable'
      ? '未登录：登录后可查看与保存。'
      : explainRefusal('密钥状态没读到', read.code)
  }
  if (!read.configured) return '未设置：填入 API Key 后才能调用模型。'
  if (read.source === 'env') return '已设置（来自系统环境变量；需在终端修改）。'
  if (read.source === 'file') return '已设置（保存在本机）。'
  return '已设置。'
}

function credentialSaveLabel(outcome: InstanceCredentialSaveOutcome): string {
  if (outcome.kind === 'saved') return '已保存，新密钥下次对话生效，界面不显示明文。'
  if (outcome.kind === 'unreachable') return '暂时连不上密钥服务，没保存成功。'
  switch (outcome.code) {
    case 'credential-identity-unavailable': return '请先登录，登录后再保存 API Key。'
    case 'credentials-unavailable': return '密钥服务暂不可用，没保存成功。'
    case 'bridge-credential-readonly-source': return '当前密钥来自系统环境变量，请先从环境变量移除后再保存。'
    case 'bridge-credential-value-refused': return '密钥格式不对：需 8–512 个字符，不能有首尾空格。'
    case 'safe-storage-unavailable': return '系统钥匙串安全存储不可用，已阻止明文保存密钥。'
    case 'bridge-provider-unavailable': return '密钥服务暂不可用，没保存成功。'
    default: return explainRefusal('保存没完成', outcome.code)
  }
}

/** ADR-0334: the instance API Key card — the one place the product writes DEEPSEEK_API_KEY.
 *  The input never echoes a stored value (the read half cannot carry one); after a save the
 *  draft clears and the status line re-reads. */
export function InstanceCredentialCard({ controller }: { readonly controller: InstanceCredentialController }): ReactNode {
  const copy = useDesktopCopy()
  const [read, setRead] = useState<InstanceCredentialRead>({ kind: 'loading' })
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const keyInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    keyInputRef.current?.focus({ preventScroll: true })
  }, [])
  const refresh = async (): Promise<void> => {
    setRead(await controller.read())
  }
  useEffect(() => {
    let active = true
    void controller.read().then((next) => { if (active) setRead(next) })
    return () => { active = false }
  }, [controller])
  const save = async (): Promise<void> => {
    if (busy || draft === '') return
    setBusy(true)
    setNotice(null)
    const outcome = await controller.save(draft)
    setBusy(false)
    setNotice(credentialSaveLabel(outcome))
    if (outcome.kind === 'saved') {
      setDraft('')
      await refresh()
    }
  }
  const verify = async (): Promise<void> => {
    if (busy || verifying || controller.verifyConnection === undefined) return
    setVerifying(true)
    setNotice(null)
    const outcome = await controller.verifyConnection()
    setVerifying(false)
    if (outcome.kind === 'tested') {
      const verdict = routeTestLabel(outcome.test, true)
      setNotice(verdict.label)
      return
    }
    setNotice(explainRefusal('连接验证没完成', outcome.kind === 'refused' ? outcome.code : 'unreachable'))
  }
  const saveDisabled = busy || verifying || draft === ''
  const verifyDisabled = busy || verifying || (read.kind === 'read' && !read.configured)
  return <section className="settings-models-credential" aria-label="实例 API Key">
    <div className="models-section-head">
      <h3>实例 API Key</h3>
      <span role="status" className="settings-observed-note">{credentialReadLabel(read)}</span>
    </div>
    <p>内置 DeepSeek 模型使用此密钥，保存在本机且不回显明文。</p>
    <div className="models-cred-inline">
      <label className="sg-sr-only" htmlFor="models-instance-key">API Key（{INSTANCE_CREDENTIAL_NAME}）</label>
      <input ref={keyInputRef} id="models-instance-key" type="password" aria-label="实例 API Key 输入"
        placeholder={`粘贴 ${INSTANCE_CREDENTIAL_NAME}`} value={draft} autoComplete="off" spellCheck={false}
        onChange={event => setDraft(event.currentTarget.value)} />
      <button type="button" className="primary-button" aria-label="保存实例 API Key"
        disabled={saveDisabled} onClick={() => { void save() }}>
        {busy ? copy.common.saving : copy.common.save}
      </button>
      {controller.verifyConnection !== undefined ? (
        <button type="button" className="text-button" aria-label={copy.common.verifyConnection}
          disabled={verifyDisabled} onClick={() => { void verify() }}>
          {verifying ? copy.common.verifying : copy.common.verifyConnection}
        </button>
      ) : null}
    </div>
    <p className="usage-kpi-sub">{`环境变量名：${INSTANCE_CREDENTIAL_NAME}`}</p>
    {notice !== null ? <p role="status" className="settings-observed-note">{notice}</p> : null}
  </section>
}

export function DefaultModelSection({ routes, activeKey, busy, onSelect }: {
  readonly routes: readonly ModelRouteRead[]
  readonly activeKey: string | null
  readonly busy: boolean
  readonly onSelect: (provider: string, model: string) => void
}): ReactNode {
  const candidates = routes.flatMap((row) =>
    (row.modelIds ?? []).slice(0, 4).map((modelId) => ({
      key: `${row.route}/${modelId}`,
      provider: row.route,
      providerLabel: row.displayName ?? row.route,
      model: modelId,
      configured: row.credential?.configured ?? true,
    })),
  ).slice(0, 8)
  if (candidates.length === 0) return null
  return <section className="settings-observed-group settings-observed-card" aria-label="默认模型">
    <div className="models-section-head">
      <h3>默认模型</h3>
      <span className="usage-kpi-sub">新任务与自动路由的默认选择</span>
    </div>
    <ul className="models-default-list">
      {candidates.map((item) => {
        const isDefault = activeKey === item.key
        return <li className="models-default-item" key={item.key}>
          <div className="models-default-info">
            <strong>{item.model}</strong>
            <small>{`${item.providerLabel}${item.configured ? '' : ' · 未填密钥'}`}</small>
          </div>
          {isDefault
            ? <span className="settings-saved-pill" role="status">✓ 当前默认</span>
            : <button type="button" className="text-button" disabled={busy}
              aria-label={`切换默认模型 ${item.key}`}
              onClick={() => onSelect(item.provider, item.model)}>设为默认</button>}
        </li>
      })}
    </ul>
  </section>
}

export function routeApiFor(provider: ModelProviderId, apiType: string): ModelRouteDraftProfile['api'] {
  if (provider === 'anthropic-compatible') return 'anthropic-messages'
  return apiType === 'Responses API' ? 'openai-responses' : 'openai-completions'
}

export function routeKindLabel(api: string): string {
  if (api === 'anthropic-messages') return 'Anthropic Compatible'
  if (api === 'openai-responses') return 'OpenAI Compatible · Responses API'
  return 'OpenAI Compatible · Chat Completions API'
}

export function routeSaveNotice(what: string, outcome: { readonly kind: string, readonly code?: string }): string {
  if (outcome.kind === 'saved') return `${what}已保存。`
  if (outcome.kind === 'unreachable') return `暂时连不上服务，${what}没保存成功。`
  switch (outcome.code) {
    case 'bridge-settings-conflict': return `${what}刚在其他地方改过，请刷新后再试。`
    case 'bridge-model-profile-invalid': return `${what}格式不对，请检查接口地址和模型名。`
    case 'bridge-model-route-invalid': return '服务商名称格式不对，没保存成功。'
    case 'bridge-credential-value-refused': return '密钥格式不对：需 8–512 个字符，不能有首尾空格。'
    case 'bridge-credential-name-refused': return '密钥名称未登记，没保存成功。'
    case 'bridge-model-catalog-unknown': return `${what}没保存：内置目录里没有这个服务商。`
    case 'bridge-model-provider-unknown': return `${what}没保存：暂不认识这个服务商。`
    case 'bridge-model-entry-unresolved': return `${what}没保存：找不到选中的模型。`
    case 'credential-identity-unavailable':
    case 'model-config-identity-unavailable': return '请先登录，登录后再保存模型和密钥。'
    case 'model-config-unavailable': return '模型设置服务暂不可用，没保存成功。'
    case 'credentials-unavailable': return '密钥服务暂不可用，密钥没保存成功。'
    default: return explainRefusal(`${what}没保存成功`, outcome.code ?? 'unrecognised')
  }
}

/** 测试结果行：成功只说本次所测能力；绑定不再成立的成功降为「仅历史」。 */
export function routeTestLabel(test: ModelRouteRead['test'], configured: boolean): { readonly label: string, readonly tone: string } {
  if (!configured) return { label: '未填密钥', tone: 'warn' }
  if (test === null) return { label: '已保存、未测试', tone: 'warn' }
  switch (test.state) {
    case 'ok':
      return test.current
        ? { label: `连接正常 · ${String(test.latencyMs ?? '?')}ms · ${test.host ?? ''}`, tone: 'ok' }
        : { label: '上次测试已过期（配置已改）', tone: 'warn' }
    case 'auth_failed': return { label: '鉴权失败：API Key 无效或无权限，请核对密钥', tone: 'bad' }
    case 'failed': return { label: '连接失败：服务商未接受请求', tone: 'bad' }
    case 'unknown': return { label: '连接超时（8 秒未响应），请检查网络后重试', tone: 'warn' }
    case 'unreachable': return { label: '网络不可达：无法连接模型服务商，可稍后重试', tone: 'warn' }
    case 'credential-missing': return { label: '连接失败：缺少密钥', tone: 'bad' }
    case 'unsupported': return { label: '该接口暂不查模型列表', tone: 'warn' }
    case 'builtin': {
      const core = `内置目录${test.modelIds === undefined ? '' : `（${test.modelIds.length} 个模型）`} · 未测试网络`
      return test.current ? { label: core, tone: 'warn' } : { label: '上次测试已过期（配置已改）', tone: 'warn' }
    }
    default: return { label: '已保存、未测试', tone: 'warn' }
  }
}

export function ModelRouteRow({
  row,
  busy,
  testing,
  testingAny,
  menuOpen,
  modelRoutes,
  onToggleMenu,
  onCloseMenu,
  onEdit,
  onTest,
  onSyncModels,
  onUnsetCredential,
  onRemove,
  onNotice,
  onSetDefaultSuccess,
}: {
  readonly row: ModelRouteRead
  readonly busy: boolean
  readonly testing: boolean
  readonly testingAny: boolean
  readonly menuOpen: boolean
  readonly modelRoutes: ModelRoutesController | undefined
  readonly onToggleMenu: () => void
  readonly onCloseMenu: () => void
  readonly onEdit: () => void
  readonly onTest: () => void
  readonly onSyncModels: () => void
  readonly onUnsetCredential: () => void
  readonly onRemove: () => void
  readonly onNotice: (message: string) => void
  readonly onSetDefaultSuccess: (key: string) => void
}): ReactNode {
  const status = routeTestLabel(row.test, row.credential?.configured ?? true)
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null)
  const closeMenuRef = useRef(onCloseMenu)
  closeMenuRef.current = onCloseMenu
  useEffect(() => {
    if (!menuOpen) return undefined
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : moreTriggerRef.current
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event)) return
      event.preventDefault()
      event.stopPropagation()
      closeMenuRef.current()
      if (opener?.isConnected === true) opener.focus()
      else moreTriggerRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menuOpen])
  return <li className="settings-models-row" data-model-route={row.route}>
    <div className="settings-models-row-main">
      <strong>{row.displayName ?? row.route}</strong>
      <span className="settings-models-row-sub">{row.catalog === true || row.baseURL === null
        ? '内置目录 · 预设地址与模型'
        : `${routeKindLabel(row.api ?? '')} · ${row.baseURL}`}</span>
      <span className="settings-models-row-meta">模型 {row.modelCount} 个{row.apiKeyEnv === undefined ? '' : ` · 密钥 ${row.credential?.configured === true ? '已设置' : '未设置'}（${row.apiKeyEnv}）`}</span>
      {row.baseURL !== null && (row.test?.modelIds?.length ?? 0) > 0
        ? <button type="button" className="text-button" aria-label={`导入模型 ${row.route}`} disabled={busy}
          onClick={onSyncModels}>
          导入探测到的 {String(row.test!.modelIds!.length)} 个模型
        </button>
        : null}
    </div>
    <span className={`settings-models-status settings-models-status-${status.tone}`} role="status">
      <StatusDot tone={status.tone === 'ok' ? 'success' : status.tone === 'bad' ? 'danger' : 'warning'} label={status.label} />
    </span>
    <div className="settings-models-row-actions">
      <button type="button" className="text-button" aria-label={`快捷测试连接 ${row.route}`}
        disabled={testingAny} onClick={onTest}>
        {testing ? '测试中…' : '测试连接'}
      </button>
      <button type="button" className="text-button" aria-label={`快捷编辑 ${row.route}`}
        onClick={onEdit}>编辑</button>
      <button ref={moreTriggerRef} type="button" className="text-button" aria-label={`${row.route} 更多操作`}
        aria-haspopup="menu" aria-expanded={menuOpen} onClick={onToggleMenu}><Icon name="more" size={16} /></button>
      {menuOpen
        ? <>
          <div className="model-selector-backdrop" role="presentation" onClick={onCloseMenu} />
          <div className="settings-models-row-menu" role="menu" aria-label={`${row.route} 操作`}
            onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onCloseMenu() } }}>
            <button type="button" role="menuitem" aria-label={`编辑 ${row.route}`} onClick={onEdit}>编辑</button>
            <button type="button" role="menuitem" aria-label={`测试连接 ${row.route}`}
              disabled={testingAny} onClick={() => { onCloseMenu(); onTest() }}>
              {testing ? '测试中…' : '测试连接'}
            </button>
            {row.apiKeyEnv !== undefined && row.credential?.configured === true
              ? <button type="button" role="menuitem" aria-label={`清除密钥 ${row.route}`}
                onClick={onUnsetCredential}>清除密钥</button>
              : null}
            {row.baseURL !== null
              ? <button type="button" role="menuitem" aria-label={`导出脱敏导入链接 ${row.route}`}
                onClick={() => {
                  onCloseMenu()
                  const link = buildMagpieExportLink(row)
                  const writeText = typeof globalThis.navigator !== 'undefined' ? globalThis.navigator.clipboard?.writeText : undefined
                  if (typeof writeText === 'function') {
                    void writeText.call(globalThis.navigator.clipboard, link).then(
                      () => onNotice(`已生成并复制脱敏分享链接：${link}`),
                      () => onNotice(`已生成脱敏分享链接（剪贴板未授权，请手动复制）：${link}`),
                    )
                  } else {
                    onNotice(`已生成脱敏分享链接（剪贴板不可用，请手动复制）：${link}`)
                  }
                }}>复制脱敏导入链接</button>
              : null}
            {(row.modelIds?.length ?? 0) > 0
              ? <>
                <button type="button" role="menuitem" aria-label={`设首模型为默认 ${row.route}`}
                  onClick={() => {
                    onCloseMenu()
                    const firstModel = row.modelIds![0]!
                    void modelRoutes?.setDefault({ provider: row.route, model: firstModel }).then((res) => {
                      if (res?.kind === 'set') {
                        onSetDefaultSuccess(`${row.route}/${firstModel}`)
                        onNotice(`已把「${row.route}」的首选模型 ${firstModel} 设为默认模型。`)
                      } else {
                        onNotice(explainRefusal('设为默认模型没成功', res?.kind === 'refused' ? res.code : 'unreachable'))
                      }
                    })
                  }}>设首模型为默认</button>
                {(row.modelIds ?? []).slice(0, 8).map((mId) => (
                  <button key={mId} type="button" role="menuitem" aria-label={`设为默认模型 ${row.route}/${mId}`}
                    onClick={() => {
                      onCloseMenu()
                      void modelRoutes?.setDefault({ provider: row.route, model: mId }).then((res) => {
                        if (res?.kind === 'set') {
                          onSetDefaultSuccess(`${row.route}/${mId}`)
                          onNotice(`已将「${row.route} / ${mId}」设为本机默认模型。`)
                        } else {
                          onNotice(explainRefusal('设为默认模型未完成', res?.kind === 'refused' ? res.code : 'unreachable'))
                        }
                      })
                    }}>设为默认：{mId}</button>
                ))}
              </>
              : null}
            <button type="button" role="menuitem" aria-label={`删除 ${row.route}`}
              onClick={() => { onCloseMenu(); onRemove() }}>删除</button>
          </div>
        </>
        : null}
    </div>
  </li>
}

