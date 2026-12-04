import { useEffect, useState, type ReactNode } from 'react'
import { INSTANCE_CREDENTIAL_NAME, type InstanceCredentialController, type InstanceCredentialRead, type InstanceCredentialSaveOutcome } from './instance-credential.js'
import type { ModelRouteDraftProfile, ModelRouteRead } from './model-routes.js'
import type { ModelProviderId } from './settings-models.js'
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
    case 'bridge-provider-unavailable': return '密钥服务暂不可用，没保存成功。'
    default: return explainRefusal('保存没完成', outcome.code)
  }
}

/** ADR-0334: the instance API Key card — the one place the product writes DEEPSEEK_API_KEY.
 *  The input never echoes a stored value (the read half cannot carry one); after a save the
 *  draft clears and the status line re-reads. */
export function InstanceCredentialCard({ controller }: { readonly controller: InstanceCredentialController }): ReactNode {
  const [read, setRead] = useState<InstanceCredentialRead>({ kind: 'loading' })
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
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
  const saveDisabled = busy || draft === ''
  return <section className="settings-models-credential" aria-label="实例 API Key">
    <h3>实例 API Key</h3>
    <p>内置模型（DeepSeek）使用它工作。保存后立即生效；值不会回显。</p>
    <p role="status" className="settings-observed-note">{credentialReadLabel(read)}</p>
    <div className="settings-models-field">
      <label htmlFor="models-instance-key">API Key（{INSTANCE_CREDENTIAL_NAME}）</label>
      <input id="models-instance-key" type="password" aria-label="实例 API Key 输入"
        placeholder="粘贴 API Key" value={draft} autoComplete="off" spellCheck={false} autoFocus
        onChange={event => setDraft(event.currentTarget.value)} />
    </div>
    <div className="settings-modal-actions">
      <button type="button" className="primary-button" aria-label="保存实例 API Key"
        disabled={saveDisabled} onClick={() => { void save() }}>
        {busy ? '正在保存…' : '保存'}
      </button>
    </div>
    {notice !== null ? <p role="status" className="settings-observed-note">{notice}</p> : null}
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
    case 'failed': return { label: '连接失败：服务商未接受请求', tone: 'bad' }
    case 'unknown': return { label: '连接超时，没拿到结果', tone: 'warn' }
    case 'credential-missing': return { label: '连接失败：缺少密钥', tone: 'bad' }
    case 'unsupported': return { label: '该接口暂不查模型列表', tone: 'warn' }
    case 'builtin': {
      const core = `内置目录${test.modelIds === undefined ? '' : `（${test.modelIds.length} 个模型）`} · 未测试网络`
      return test.current ? { label: core, tone: 'warn' } : { label: '上次测试已过期（配置已改）', tone: 'warn' }
    }
    default: return { label: '已保存、未测试', tone: 'warn' }
  }
}

