import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'

import { Button } from '../ui/button.js'
import { ConfirmDialog } from '../ui/dialog.js'
import { FormField } from '../ui/form-field.js'
import { SegmentedControl } from '../ui/choice-controls.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { hasDirtyFormChanged } from './dirty-form-guard.js'
import { authorizeDesktopMcpOAuth, type DesktopMcpWriteOutcome } from './mcp-actions.js'
import {
  ConnectorStepFeedback,
  type ConnectorOAuthStepState,
  type ConnectorSaveStepState,
} from './connector-step-feedback.js'
import {
  MCP_PRESET_TEMPLATES,
  isSensitiveHeaderKey,
  nextDraftRowId,
  parseMcpDraftJson,
  type McpFormV2Draft,
  type McpHeaderRowDraft,
} from './mcp-preset-templates.js'

export interface McpProbeOutcome {
  readonly ok: boolean
  readonly stage?: 'connect' | 'list'
  readonly message?: string
  readonly toolNames?: readonly string[]
  readonly truncated?: boolean
  readonly durationMs: number
}

export interface McpSaveV2Outcome {
  readonly ok: boolean
  readonly serverName?: string
  readonly restartRequired?: boolean
  readonly recoveredAfterTimeout?: boolean
  readonly code?: string
}

export interface McpFormV2Props {
  readonly editingServer?: McpFormV2Draft
  readonly editingImpact?: {
    readonly expertIds?: readonly string[]
    readonly workflowSlugs?: readonly string[]
    readonly boundKbIds?: readonly string[]
  }
  readonly initialServerName?: string
  readonly onClose: () => void
  readonly requestCloseRef?: MutableRefObject<() => void>
  readonly onProbe: (draft: McpFormV2Draft) => Promise<McpProbeOutcome>
  readonly onSave: (draft: McpFormV2Draft) => Promise<McpSaveV2Outcome>
  readonly onCheckSaved?: (draft: McpFormV2Draft) => Promise<{ readonly settled: boolean; readonly message: string; readonly restartRequired?: boolean }>
  readonly onDelete?: (serverName: string) => Promise<{ readonly ok: boolean; readonly code?: string }>
  readonly onRestartHost?: () => Promise<{ readonly ok: boolean; readonly code?: string }>
  readonly onOAuthAuthorize?: (input: { readonly serverName: string; readonly url: string; readonly clientId?: string; readonly scope?: string }) => Promise<DesktopMcpWriteOutcome>
}

const EMPTY_DRAFT: McpFormV2Draft = {
  serverName: '',
  displayName: '',
  transport: 'stdio',
  command: '',
  args: [],
  cwd: '',
  env: [],
  envMode: 'preserve',
  additionalWritableRoots: [],
  url: '',
  headers: [],
  autoCreateKnowledgeBase: true,
}

export function McpFormV2({
  editingServer,
  editingImpact,
  initialServerName,
  onClose,
  requestCloseRef,
  onProbe,
  onSave,
  onCheckSaved,
  onDelete,
  onRestartHost,
  onOAuthAuthorize,
}: McpFormV2Props): ReactNode {
  const initialDraft: McpFormV2Draft = editingServer ?? {
    ...EMPTY_DRAFT,
    ...(initialServerName !== undefined && initialServerName !== ''
      ? { serverName: initialServerName }
      : {}),
  }
  const [tab, setTab] = useState<'form' | 'json'>('form')
  const [activePresetId, setActivePresetId] = useState<string | null>(null)
  const [serverName, setServerName] = useState(initialDraft.serverName)
  const [displayName, setDisplayName] = useState(initialDraft.displayName)
  const [connectorType, setConnectorType] = useState(initialDraft.connectorType ?? '')
  const [accountId, setAccountId] = useState(initialDraft.accountId ?? '')
  const [permissionTier, setPermissionTier] = useState<'read_only' | 'draft_write'>(initialDraft.permissionTier ?? 'read_only')
  const [transport, setTransport] = useState<'stdio' | 'streamable-http'>(initialDraft.transport)
  const [command, setCommand] = useState(initialDraft.command)
  const [argumentRows, setArgumentRows] = useState(() => initialDraft.args.map((value) => ({ id: nextDraftRowId(), value })))
  const [cwd, setCwd] = useState(initialDraft.cwd)
  const [envRows, setEnvRows] = useState<readonly McpHeaderRowDraft[]>(initialDraft.env)
  const [envMode, setEnvMode] = useState(initialDraft.envMode)
  const [writableRootsText, setWritableRootsText] = useState(initialDraft.additionalWritableRoots.join('\n'))
  const [url, setUrl] = useState(initialDraft.url)
  const [oauthClientId, setOauthClientId] = useState('')
  const [headerRows, setHeaderRows] = useState<readonly McpHeaderRowDraft[]>(initialDraft.headers)
  const [autoCreateKb, setAutoCreateKb] = useState(initialDraft.autoCreateKnowledgeBase)
  const [jsonInput, setJsonInput] = useState('')
  const [notice, setNotice] = useState('')
  const [noticeReason, setNoticeReason] = useState<string | null>(null)
  const [probeResult, setProbeResult] = useState<McpProbeOutcome | null>(null)
  const [oauthState, setOauthState] = useState<ConnectorOAuthStepState>({ status: 'idle' })
  const [saveState, setSaveState] = useState<ConnectorSaveStepState>({ status: 'idle' })
  const [customAdvancedOpen, setCustomAdvancedOpen] = useState(editingServer !== undefined)
  const [restartPending, setRestartPending] = useState(false)
  const [confirmKind, setConfirmKind] = useState<'discard' | 'restart' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)

  const dirty = hasDirtyFormChanged(
    {
      serverName: initialDraft.serverName, displayName: initialDraft.displayName,
      connectorType: initialDraft.connectorType ?? '', accountId: initialDraft.accountId ?? '',
      permissionTier: initialDraft.permissionTier ?? 'read_only', transport: initialDraft.transport,
      command: initialDraft.command, args: initialDraft.args, cwd: initialDraft.cwd,
      url: initialDraft.url, headers: initialDraft.headers, env: initialDraft.env,
      envMode: initialDraft.envMode, additionalWritableRoots: initialDraft.additionalWritableRoots,
    },
    {
      serverName, displayName, connectorType, accountId, permissionTier, transport,
      command, args: argumentRows.map((row) => row.value), cwd, url,
      headers: headerRows, env: envRows, envMode,
      additionalWritableRoots: writableRootsText.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 4),
    },
  )

  const escStateRef = useRef({ dirty, busy, confirmKind, onClose })
  escStateRef.current = { dirty, busy, confirmKind, onClose }
  if (requestCloseRef !== undefined) {
    requestCloseRef.current = () => {
      const current = escStateRef.current
      if (current.confirmKind !== null || current.busy) return
      if (current.dirty) setConfirmKind('discard')
      else current.onClose()
    }
  }

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event)) return
      const current = escStateRef.current
      if (current.confirmKind !== null || current.busy) return
      event.preventDefault()
      event.stopPropagation()
      if (current.dirty) setConfirmKind('discard')
      else current.onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener?.isConnected === true) opener.focus()
    }
  }, [])

  const buildCurrentDraft = (): McpFormV2Draft => ({
    serverName: serverName.trim(),
    displayName: displayName.trim() || serverName.trim(),
    transport,
    command: command.trim(),
    args: argumentRows.map((row) => row.value),
    cwd: cwd.trim(),
    env: envRows.filter((r) => r.name.trim() !== ''),
    envMode,
    additionalWritableRoots: writableRootsText.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 4),
    url: url.trim(),
    headers: headerRows.filter((r) => r.name.trim() !== ''),
    autoCreateKnowledgeBase: autoCreateKb,
    ...(connectorType.trim() === '' ? {} : { connectorType: connectorType.trim() }),
    ...(accountId.trim() === '' ? {} : { accountId: accountId.trim() }),
    permissionTier,
  })

  const applyDraft = (draft: McpFormV2Draft): void => {
    setServerName(draft.serverName)
    setDisplayName(draft.displayName)
    setConnectorType(draft.connectorType ?? '')
    setAccountId(draft.accountId ?? '')
    setPermissionTier(draft.permissionTier ?? 'read_only')
    setTransport(draft.transport)
    setCommand(draft.command)
    setArgumentRows(draft.args.map((value) => ({ id: nextDraftRowId(), value })))
    setCwd(draft.cwd)
    setEnvRows(draft.env)
    setEnvMode(draft.envMode)
    setWritableRootsText(draft.additionalWritableRoots.join('\n'))
    setUrl(draft.url)
    setHeaderRows(draft.headers)
    setAutoCreateKb(draft.autoCreateKnowledgeBase)
  }

  const handleApplyJson = (): void => {
    setNotice('')
    setNoticeReason(null)
    const parsed = parseMcpDraftJson(jsonInput)
    if (!parsed.ok) {
      setNoticeReason(parsed.reason)
      if (parsed.reason === 'mcp-transport-sse-retired') {
        setNotice('旧版连接方式已停用，请改用本地程序或远程服务连接。')
      } else if (parsed.reason === 'mcp-json-invalid') {
        setNotice('粘贴内容格式无法识别；本次修改不会保存或导入。')
      } else {
        setNotice(explainRefusal('连接配置解析失败', parsed.reason))
      }
      return
    }
    applyDraft(parsed.draft)
    setCustomAdvancedOpen(true)
    setActivePresetId(null)
    setTab('form')
  }

  const handleProbe = async (): Promise<void> => {
    setNotice('')
    setNoticeReason(null)
    setBusy(true)
    try {
      const outcome = await onProbe(buildCurrentDraft())
      setProbeResult(outcome)
    } finally {
      setBusy(false)
    }
  }

  const handleOAuthAuthorize = async (): Promise<void> => {
    setNotice('')
    setNoticeReason(null)
    const cleanName = serverName.trim()
    const cleanUrl = url.trim()
    if (!/^[A-Za-z0-9_-]{1,32}$/u.test(cleanName)) {
      setNoticeReason('mcp-name-invalid')
      setNotice('请先填写 1 至 32 位连接器标识，再发起浏览器安全登录授权。')
      return
    }
    if (cleanUrl === '') {
      setNoticeReason('mcp-oauth-url-invalid')
      setNotice('请先填写远程服务地址。')
      return
    }
    setBusy(true)
    try {
      const outcome = await (onOAuthAuthorize ?? authorizeDesktopMcpOAuth)({
        serverName: cleanName,
        url: cleanUrl,
        ...(oauthClientId.trim() === '' ? {} : { clientId: oauthClientId.trim() }),
      })
      if (outcome.kind === 'oauth-authorized') {
        const authRow: McpHeaderRowDraft = {
          id: nextDraftRowId(),
          name: 'Authorization',
          value: '',
          credentialRef: outcome.credentialRef,
          configured: true,
        }
        setHeaderRows((rows) => {
          const existingIndex = rows.findIndex((r) => r.name.trim().toLowerCase() === 'authorization')
          return existingIndex >= 0
            ? rows.map((r, idx) => (idx === existingIndex ? { ...authRow, id: r.id } : r))
            : [...rows, authRow]
        })
        setOauthState({ status: 'ok', ref: outcome.credentialRef })
        setNotice('已完成浏览器安全登录授权并安全保存。')
      } else if (outcome.kind === 'refused' || outcome.kind === 'unavailable') {
        setOauthState({ status: 'failed', detail: explainRefusal('授权未通过', outcome.code) })
        setNoticeReason(outcome.code)
        setNotice(explainRefusal('浏览器安全登录授权失败', outcome.code))
      } else {
        setOauthState({ status: 'failed' })
        setNoticeReason('mcp-oauth-failed')
        setNotice(explainRefusal('浏览器安全登录授权失败', 'mcp-oauth-failed'))
      }
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async (): Promise<void> => {
    setNotice('')
    setNoticeReason(null)
    const draft = buildCurrentDraft()
    if (!/^[A-Za-z0-9_-]{1,32}$/u.test(draft.serverName)) {
      setNoticeReason('mcp-name-invalid')
      setNotice('请填写 1 至 32 位英文、数字、下划线或连字符连接器标识。')
      return
    }
    setBusy(true)
    try {
      const outcome = await onSave(draft)
      if (outcome.ok) {
        setRestartPending(outcome.restartRequired !== false)
        setSaveState({ status: 'saved', restartRequired: outcome.restartRequired !== false })
        setNotice(
          outcome.recoveredAfterTimeout === true
            ? `保存响应超时，但已核实连接 ${draft.displayName || draft.serverName} 已保存，重启 Sage 后生效。`
            : `已保存连接 ${draft.displayName || draft.serverName}，重启 Sage 后生效。`,
        )
      } else {
        const code = outcome.code ?? 'mcp-save-failed'
        setNoticeReason(code)
        if (code === 'mcp-save-timeout') {
          setSaveState({ status: 'timeout' })
          setNotice('结果待核对：保存响应超时，配置可能尚未保存。请先核对连接列表再决定是否重试；不要重复创建。')
          return
        }
        setSaveState({ status: 'failed', detail: code })
        setNotice(explainRefusal('保存连接器失败', code))
      }
    } finally {
      setBusy(false)
    }
  }

  const handleCheckSaveResult = async (): Promise<void> => {
    if (onCheckSaved === undefined) {
      setNotice('请返回连接列表刷新以核对保存状态，勿重复创建连接。')
      return
    }
    setBusy(true)
    try {
      const check = await onCheckSaved(buildCurrentDraft())
      setNoticeReason(null)
      setNotice(check.message)
      if (check.settled) {
        setRestartPending(check.restartRequired !== false)
        setSaveState({ status: 'saved', restartRequired: check.restartRequired !== false })
      }
    } finally {
      setBusy(false)
    }
  }

  return <section className="sg-mcp-v2" aria-label="配置外部连接">
    <div className="sg-mcp-scroll-body">
    {restartPending
      ? <div className="sg-mcp-banner" role="status">
        <span className="sg-mcp-banner-copy">配置已保存，需要重启 Sage 后新连接才会生效。</span>
        {onRestartHost !== undefined
          ? <Button variant="primary" onClick={() => setConfirmKind('restart')} disabled={busy}>立即重启 Sage</Button>
          : null}
      </div>
      : null}

    <div className="sg-mcp-preset-strip">
      {MCP_PRESET_TEMPLATES.map((preset) => (
        <button key={preset.id} type="button"
          className={`sg-mcp-preset-card${activePresetId === preset.id ? ' is-active' : ''}`}
          onClick={() => {
            setActivePresetId(preset.id)
            applyDraft(preset.draft)
            setNoticeReason(null)
            setNotice(preset.setupNote)
            setTab('form')
          }}>
          <span className="sg-mcp-preset-title">{preset.displayName}</span>
          <span className="sg-mcp-preset-desc">{preset.summary}</span>
        </button>
      ))}
    </div>

    <SegmentedControl
      options={[{ value: 'form', label: '表单配置' }, { value: 'json', label: '粘贴导入' }] as const}
      value={tab}
      onChange={setTab}
      label="配置方式" />

    {tab === 'json'
      ? <div className="sg-mcp-v2">
        <FormField label="粘贴连接配置文本">
          <textarea className="sg-field sg-field-multiline" value={jsonInput}
            placeholder="支持粘贴完整的连接配置，将保留工作目录与请求头设置"
            aria-describedby={noticeReason === 'mcp-json-invalid' || noticeReason === 'mcp-transport-sse-retired' || noticeReason === 'mcp-json-empty' ? 'mcp-form-v2-notice' : undefined}
            onChange={(e) => setJsonInput(e.target.value)} />
        </FormField>

    <div className="sg-mcp-footer">
          <Button variant="primary" onClick={handleApplyJson}>解析并填入表单</Button>
        </div>
      </div>
      : <div className="sg-mcp-v2">
        <div className="mcp-a18b-head">
          <strong>1. 基本信息与目标服务</strong>
          <span className="market-badge" data-badge="info">显示名称与连接标识可分别填写</span>
        </div>
        {editingServer !== undefined ? (
          <p className="mcp-a18b-rebind-warn" role="note">
            变更目标服务或授权账号会影响已关联的外部知识库；如需新建实例请关闭后点「添加连接」。
          </p>
        ) : null}
        <FormField label="显示名称（仅界面展示）">
          <input className="sg-field" value={displayName} placeholder="例如：广告投放知识库"
            onChange={(e) => setDisplayName(e.target.value)} />
        </FormField>
        <FormField label="执行目标（连接标识，保存后不可改）">
          <input className="sg-field" value={serverName} placeholder="例如：cross-border-sop-kb"
            disabled={editingServer !== undefined}
            aria-describedby={noticeReason === 'mcp-name-invalid' || noticeReason === 'mcp-name-taken' ? 'mcp-form-v2-notice' : undefined}
            onChange={(e) => setServerName(e.target.value)} />
        </FormField>
        <FormField label="连接方式">
          <select className="sg-select" value={transport}
            onChange={(e) => setTransport(e.target.value as 'stdio' | 'streamable-http')}>
            <option value="stdio">本地程序接入</option>
            <option value="streamable-http">远程服务接入</option>
          </select>
        </FormField>
        <details className="sg-mcp-advanced" open={editingServer !== undefined || connectorType !== '' || accountId !== ''}>
          <summary>多店铺身份与权限（可选）</summary>
          <FormField label="连接器类型">
            <input className="sg-field" aria-label="连接器类型" value={connectorType}
              placeholder="例如：amazon-seller / shopify"
              onChange={(e) => setConnectorType(e.target.value)} />
          </FormField>
          <FormField label="账号标识">
            <input className="sg-field" aria-label="账号标识" value={accountId}
              placeholder="例如：store-a；同类型下区分不同店铺"
              onChange={(e) => setAccountId(e.target.value)} />
          </FormField>
          <FormField label="权限档位">
            <select className="sg-select" aria-label="权限档位" value={permissionTier}
              onChange={(e) => setPermissionTier(e.target.value as 'read_only' | 'draft_write')}>
              <option value="read_only">只读</option>
              <option value="draft_write">写草稿</option>
            </select>
          </FormField>
        </details>

        {transport === 'stdio'
          ? <>
            <FormField label="可执行命令">
              <input className="sg-field" value={command} placeholder="/path/to/venv/bin/python"
                onChange={(e) => setCommand(e.target.value)} />
            </FormField>
            <details className="sg-mcp-advanced" open={customAdvancedOpen}
              onToggle={(e) => setCustomAdvancedOpen(e.currentTarget.open)}>
              <summary>高级：自定义连接参数（启动参数 / 环境变量 / 工作目录）</summary>
              <div className="sg-mcp-kv-list">
                <span className="sg-field-label">启动参数 · 每项一个参数，原样保留空格</span>
                {argumentRows.map((row, index) => (
                  <FormField key={row.id} label={`参数 ${index + 1}`}>
                    <textarea className="sg-field" rows={1} aria-label={`参数 ${index + 1}`} value={row.value}
                      onChange={(e) => setArgumentRows(argumentRows.map((item) => item.id === row.id ? { ...item, value: e.target.value } : item))} />
                    <Button variant="ghost" onClick={() => setArgumentRows(argumentRows.filter((item) => item.id !== row.id))}>移除参数 {index + 1}</Button>
                  </FormField>
                ))}
                <div><Button variant="secondary" disabled={argumentRows.length >= 64}
                  onClick={() => setArgumentRows([...argumentRows, { id: nextDraftRowId(), value: '' }])}>添加参数</Button></div>
              </div>
              <div className="sg-mcp-kv-list">
                <div className="sg-row-actions">
                  <span className="sg-field-label">环境变量</span>
                  {envMode === 'preserve'
                    ? <Button variant="secondary" onClick={() => { setEnvMode('replace'); if (envRows.length === 0) setEnvRows([{ id: nextDraftRowId(), name: '', value: '' }]) }}>编辑或重设环境变量</Button>
                    : <Button variant="ghost" onClick={() => { setEnvMode('preserve'); setEnvRows(initialDraft.env) }}>改回保留已有配置</Button>}
                </div>
                <p className="sg-mcp-probe-meta">{envMode === 'preserve'
                  ? '未提供环境变量：保留已有配置，不回显原值。新连接使用空配置。'
                  : envRows.length === 0 ? '本次将清空环境变量。' : `本次将替换 ${envRows.length} 项环境变量。`}</p>
                {envMode === 'replace' ? <>
                  {envRows.map((row) => (
                    <div key={row.id} className="sg-mcp-kv-row">
                      <input className="sg-field" aria-label="环境变量名称" placeholder="例如：服务密钥名称" value={row.name}
                        onChange={(e) => setEnvRows(envRows.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r)))} />
                      <input className="sg-field" aria-label="环境变量取值"
                        type={/KEY|TOKEN|SECRET|PASS|PWD/iu.test(row.name) ? 'password' : 'text'}
                        value={row.value}
                        placeholder={row.configured === true ? '已加密保存 · 留空保持不变' : '填写取值'}
                        onChange={(e) => setEnvRows(envRows.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)))} />
                      <Button variant="ghost" onClick={() => setEnvRows(envRows.filter((r) => r.id !== row.id))}>移除</Button>
                    </div>
                  ))}
                  <div>
                    <Button variant="secondary" onClick={() => setEnvRows([...envRows, { id: nextDraftRowId(), name: '', value: '' }])}>
                      添加环境变量
                    </Button>
                  </div>
                </> : null}
              </div>
              <FormField label="工作目录 · 绝对路径">
                <input className="sg-field" value={cwd} placeholder="/path/to/project/src"
                  onChange={(e) => setCwd(e.target.value)} />
              </FormField>
              <FormField label="额外可写目录 · 最多 4 项（每行一个绝对路径）">
                <textarea className="sg-field sg-field-multiline" value={writableRootsText}
                  placeholder="/path/to/project/staging"
                  onChange={(e) => setWritableRootsText(e.target.value)} />
              </FormField>
            </details>
          </>
          : <>
            <FormField label="服务端点 URL">
              <input className="sg-field" value={url} placeholder="https://example.com/kb/connect"
                onChange={(e) => setUrl(e.target.value)} />
            </FormField>
            <div className="sg-mcp-kv-row">
              <span className="sg-mcp-preset-desc">支持浏览器安全登录授权</span>
              <Button variant="secondary" disabled={busy || url.trim() === ''}
                onClick={() => { void handleOAuthAuthorize() }}>
                浏览器安全登录授权
              </Button>
            </div>
            <details className="sg-mcp-advanced" open={editingServer !== undefined || oauthClientId !== '' || headerRows.length > 0}>
              <summary>高级连接参数：登录授权与自定义请求头</summary>
              <FormField label="授权应用编号（可选）">
                <input className="sg-field" aria-label="授权应用编号（可选）" value={oauthClientId}
                  placeholder="留空时自动尝试登记应用"
                  onChange={(e) => setOauthClientId(e.target.value)} />
              </FormField>
              <details className="sg-mcp-advanced" data-tech-detail="true">
                <summary>查看连接协议说明</summary>
                <span className="sage-tech-inline">协议标准：OAuth 2.1 · PKCE S256 · RFC 8707</span>
              </details>
              <div className="sg-mcp-kv-list">
                <span className="sg-field-label">自定义请求头</span>
                {headerRows.map((row) => (
                  <div key={row.id} className="sg-mcp-kv-row">
                    <input className="sg-field" aria-label="请求头名称" value={row.name}
                      onChange={(e) => setHeaderRows(headerRows.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r)))} />
                    <input className="sg-field" aria-label="请求头取值"
                      type={isSensitiveHeaderKey(row.name) ? 'password' : 'text'}
                      value={row.value}
                      placeholder={row.configured === true ? '已加密保存 · 留空保持不变' : '填写请求头取值'}
                      onChange={(e) => setHeaderRows(headerRows.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)))} />
                    {row.configured === true && row.credentialRef != null
                      ? <span className="sg-mcp-cred-badge">已安全保存到本机</span>
                      : <Button variant="ghost" onClick={() => setHeaderRows(headerRows.filter((r) => r.id !== row.id))}>移除</Button>}
                  </div>
                ))}
                <div>
                  <Button variant="secondary"
                    onClick={() => setHeaderRows([...headerRows, { id: nextDraftRowId(), name: '', value: '' }])}>
                    添加请求头
                  </Button>
                </div>
              </div>
            </details>
          </>}

        <label className="sg-checkbox">
          <input type="checkbox" checked={autoCreateKb} onChange={(e) => setAutoCreateKb(e.target.checked)} />
          <span className="sg-checkbox-box" />
          <span className="sg-checkbox-label">同时登记为外部知识库并绑定推荐专家</span>
        </label>
      </div>}

    {notice !== ''
      ? <p id="mcp-form-v2-notice" className="sg-inline-notice-info" role={noticeReason === null ? 'status' : 'alert'} data-reason={noticeReason ?? undefined}>{notice}</p>
      : null}

    {probeResult !== null
      ? <div className="sg-mcp-probe-card" data-ok={String(probeResult.ok)}>
        <span className="sg-mcp-probe-meta">
          {probeResult.ok ? '连接成功' : '连接失败'} · {String(probeResult.durationMs)} ms
          {probeResult.stage !== undefined ? ` · ${probeResult.stage === 'connect' ? '连接检查' : '工具列表检查'}` : ''}
        </span>
        {probeResult.message !== undefined ? <p className="sg-dialog-message">{probeResult.message}</p> : null}
        {probeResult.toolNames !== undefined && probeResult.toolNames.length > 0
          ? <div className="sg-mcp-tool-chips">
            {probeResult.toolNames.map((tool) => <span key={tool} className="sg-mcp-tool-chip">{tool}</span>)}
          </div>
          : null}
      </div>
      : null}

    <ConnectorStepFeedback
      probeResult={probeResult}
      oauthState={oauthState}
      saveState={saveState}
      busy={busy}
      onCheckList={() => { void handleCheckSaveResult() }}
      onRetrySave={() => { void handleSave() }}
    />
    </div>

    <div className="sg-mcp-footer">
      {editingServer !== undefined && onDelete !== undefined
        ? <Button variant="danger" onClick={() => setConfirmKind('delete')} disabled={busy}>删除连接器</Button>
        : null}
      <Button variant="ghost" onClick={() => { if (dirty) setConfirmKind('discard'); else onClose() }} disabled={busy}>关闭</Button>
      <Button variant="secondary" onClick={() => { void handleProbe() }} busy={busy}>测试连接</Button>
      <Button variant="primary" onClick={() => { void handleSave() }} busy={busy}>保存连接器</Button>
    </div>

    {confirmKind === 'discard'
      ? <ConfirmDialog title="放弃未保存的连接器修改？" message="关闭后当前编辑的字段不会自动保存。"
        confirmLabel="放弃并关闭" cancelLabel="继续编辑" variant="danger"
        onConfirm={() => { setConfirmKind(null); onClose() }}
        onCancel={() => setConfirmKind(null)} />
      : null}

    {confirmKind === 'restart' && onRestartHost !== undefined
      ? <ConfirmDialog title="确认重启 Sage 应用？" message="重启后将加载已保存的连接器与工具列表；请确认当前没有正在写入文件的会话。"
        confirmLabel="立即重启" cancelLabel="稍后手动重启"
        onConfirm={() => {
          setConfirmKind(null)
          void onRestartHost()
        }}
        onCancel={() => setConfirmKind(null)} />
      : null}

    {confirmKind === 'delete' && editingServer !== undefined && onDelete !== undefined
      ? <ConfirmDialog title="确认删除此连接？"
        message={`删除后对应连接器配置将被移除，关联外部知识库会标记为已断连。受影响专家：${editingImpact?.expertIds?.length ? editingImpact.expertIds.join('、') : '无'}；受影响工作流：${editingImpact?.workflowSlugs?.length ? editingImpact.workflowSlugs.join('、') : '无'}；关联知识库：${editingImpact?.boundKbIds?.length ? editingImpact.boundKbIds.join('、') : '无'}。`}
        confirmLabel="确认删除" cancelLabel="取消" variant="danger"
        onConfirm={() => {
          setConfirmKind(null)
          void onDelete(editingServer.serverName)
        }}
        onCancel={() => setConfirmKind(null)} />
      : null}
  </section>
}
