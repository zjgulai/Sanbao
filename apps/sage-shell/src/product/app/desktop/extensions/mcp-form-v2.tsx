import { useState, type ReactNode } from 'react'

import { Button } from '../ui/button.js'
import { ConfirmDialog } from '../ui/dialog.js'
import { FormField } from '../ui/form-field.js'
import { explainRefusal } from '../ui/reason-copy.js'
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
  readonly code?: string
}

export interface McpFormV2Props {
  readonly editingServer?: McpFormV2Draft
  readonly initialServerName?: string
  readonly onClose: () => void
  readonly onProbe: (draft: McpFormV2Draft) => Promise<McpProbeOutcome>
  readonly onSave: (draft: McpFormV2Draft) => Promise<McpSaveV2Outcome>
  readonly onDelete?: (serverName: string) => Promise<{ readonly ok: boolean; readonly code?: string }>
  readonly onRestartHost?: () => Promise<{ readonly ok: boolean; readonly code?: string }>
}

const EMPTY_DRAFT: McpFormV2Draft = {
  serverName: '',
  displayName: '',
  transport: 'stdio',
  command: '',
  args: [],
  cwd: '',
  env: [],
  additionalWritableRoots: [],
  url: '',
  headers: [],
  autoCreateKnowledgeBase: true,
}

export function McpFormV2({
  editingServer,
  initialServerName,
  onClose,
  onProbe,
  onSave,
  onDelete,
  onRestartHost,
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
  const [transport, setTransport] = useState<'stdio' | 'streamable-http'>(initialDraft.transport)
  const [command, setCommand] = useState(initialDraft.command)
  const [argsText, setArgsText] = useState(initialDraft.args.join(' '))
  const [cwd, setCwd] = useState(initialDraft.cwd)
  const [envRows, setEnvRows] = useState<readonly McpHeaderRowDraft[]>(initialDraft.env)
  const [writableRootsText, setWritableRootsText] = useState(initialDraft.additionalWritableRoots.join('\n'))
  const [url, setUrl] = useState(initialDraft.url)
  const [headerRows, setHeaderRows] = useState<readonly McpHeaderRowDraft[]>(initialDraft.headers)
  const [autoCreateKb, setAutoCreateKb] = useState(initialDraft.autoCreateKnowledgeBase)
  const [jsonInput, setJsonInput] = useState('')
  const [notice, setNotice] = useState('')
  const [noticeReason, setNoticeReason] = useState<string | null>(null)
  const [probeResult, setProbeResult] = useState<McpProbeOutcome | null>(null)
  const [restartPending, setRestartPending] = useState(false)
  const [confirmKind, setConfirmKind] = useState<'discard' | 'restart' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)

  const dirty = serverName !== initialDraft.serverName
    || displayName !== initialDraft.displayName
    || transport !== initialDraft.transport
    || command !== initialDraft.command
    || argsText !== initialDraft.args.join(' ')
    || cwd !== initialDraft.cwd
    || url !== initialDraft.url
    || headerRows !== initialDraft.headers
    || envRows !== initialDraft.env
    || writableRootsText !== initialDraft.additionalWritableRoots.join('\n')

  const buildCurrentDraft = (): McpFormV2Draft => ({
    serverName: serverName.trim(),
    displayName: displayName.trim() || serverName.trim(),
    transport,
    command: command.trim(),
    args: argsText.split(/\s+/u).map((s) => s.trim()).filter(Boolean),
    cwd: cwd.trim(),
    env: envRows.filter((r) => r.name.trim() !== ''),
    additionalWritableRoots: writableRootsText.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 4),
    url: url.trim(),
    headers: headerRows.filter((r) => r.name.trim() !== ''),
    autoCreateKnowledgeBase: autoCreateKb,
  })

  const applyDraft = (draft: McpFormV2Draft): void => {
    setServerName(draft.serverName)
    setDisplayName(draft.displayName)
    setTransport(draft.transport)
    setCommand(draft.command)
    setArgsText(draft.args.join(' '))
    setCwd(draft.cwd)
    setEnvRows(draft.env)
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
        setNotice('已停止支持 SSE 传输方式，请改为本地命令或 HTTP 流式连接。')
      } else if (parsed.reason === 'mcp-json-invalid') {
        setNotice('JSON 语法解析失败；本次修改不会保存或导入。')
      } else {
        setNotice(explainRefusal('JSON 配置解析失败', parsed.reason))
      }
      return
    }
    applyDraft(parsed.draft)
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

  const handleSave = async (): Promise<void> => {
    setNotice('')
    setNoticeReason(null)
    const draft = buildCurrentDraft()
    if (!/^[A-Za-z0-9_-]{1,32}$/u.test(draft.serverName)) {
      setNotice('请填写 1 至 32 位英文、数字、下划线或连字符服务标识。')
      return
    }
    setBusy(true)
    try {
      const outcome = await onSave(draft)
      if (outcome.ok) {
        setRestartPending(outcome.restartRequired !== false)
        setNotice(`已保存连接器 ${draft.displayName || draft.serverName}，重启应用后挂载工具。`)
      } else {
        const code = outcome.code ?? 'mcp-save-failed'
        setNoticeReason(code)
        setNotice(explainRefusal('保存连接器失败', code))
      }
    } finally {
      setBusy(false)
    }
  }

  return <section className="sg-mcp-v2" aria-label="配置外部 MCP 连接器">
    {restartPending
      ? <div className="sg-mcp-banner" role="status">
        <span className="sg-mcp-banner-copy">配置已落盘，需要重启 Sage 以挂载新连接器工具。</span>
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
            setNotice(preset.setupNote)
            setTab('form')
          }}>
          <span className="sg-mcp-preset-title">{preset.displayName}</span>
          <span className="sg-mcp-preset-desc">{preset.summary}</span>
        </button>
      ))}
    </div>

    <div className="sg-segmented" role="tablist">
      <button type="button" role="tab" aria-selected={tab === 'form'}
        className={`sg-segmented-item${tab === 'form' ? ' is-selected' : ''}`}
        onClick={() => setTab('form')}>表单配置</button>
      <button type="button" role="tab" aria-selected={tab === 'json'}
        className={`sg-segmented-item${tab === 'json' ? ' is-selected' : ''}`}
        onClick={() => setTab('json')}>JSON 导入</button>
    </div>

    {tab === 'json'
      ? <div className="sg-mcp-v2">
        <FormField label="粘贴 MCP 服务 JSON">
          <textarea className="sg-field sg-field-multiline" value={jsonInput}
            placeholder="支持完整 mcpServers 配置，将无损保留工作目录与请求头"
            onChange={(e) => setJsonInput(e.target.value)} />
        </FormField>
        <div className="sg-mcp-footer">
          <Button variant="primary" onClick={handleApplyJson}>解析并填入表单</Button>
        </div>
      </div>
      : <div className="sg-mcp-v2">
        <FormField label="业务显示名称">
          <input className="sg-field" value={displayName} placeholder="例如：广告投放知识库"
            onChange={(e) => setDisplayName(e.target.value)} />
        </FormField>
        <FormField label="连接器标识">
          <input className="sg-field" value={serverName} placeholder="例如：kb-agent-qa"
            disabled={editingServer !== undefined}
            onChange={(e) => setServerName(e.target.value)} />
        </FormField>
        <FormField label="连接方式">
          <select className="sg-select" value={transport}
            onChange={(e) => setTransport(e.target.value as 'stdio' | 'streamable-http')}>
            <option value="stdio">本地命令 · STDIO</option>
            <option value="streamable-http">远程流式 HTTP</option>
          </select>
        </FormField>

        {transport === 'stdio'
          ? <>
            <FormField label="可执行命令">
              <input className="sg-field" value={command} placeholder="/path/to/venv/bin/python"
                onChange={(e) => setCommand(e.target.value)} />
            </FormField>
            <FormField label="启动参数 · 空格分隔">
              <input className="sg-field" value={argsText} placeholder="-m kb_ops.mcp"
                onChange={(e) => setArgsText(e.target.value)} />
            </FormField>
            <FormField label="工作目录 · 绝对路径">
              <input className="sg-field" value={cwd} placeholder="/path/to/project/src"
                onChange={(e) => setCwd(e.target.value)} />
            </FormField>
            <details className="sg-mcp-advanced">
              <summary>高级选项：额外可写目录 · 最多 4 项</summary>
              <FormField label="每行一个绝对目录路径">
                <textarea className="sg-field sg-field-multiline" value={writableRootsText}
                  placeholder="/path/to/project/staging"
                  onChange={(e) => setWritableRootsText(e.target.value)} />
              </FormField>
            </details>
          </>
          : <>
            <FormField label="服务端点 URL">
              <input className="sg-field" value={url} placeholder="https://example.com/kb/mcp/"
                onChange={(e) => setUrl(e.target.value)} />
            </FormField>
            <div className="sg-mcp-kv-list">
              <span className="sg-field-label">HTTP 请求头</span>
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
                    ? <span className="sg-mcp-cred-badge">已写入凭据库 {row.credentialRef}</span>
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
          </>}

        <label className="sg-checkbox">
          <input type="checkbox" checked={autoCreateKb} onChange={(e) => setAutoCreateKb(e.target.checked)} />
          <span className="sg-checkbox-box" />
          <span className="sg-checkbox-label">保存后自动登记同名外部知识库并绑定推荐专家</span>
        </label>
      </div>}

    {notice !== ''
      ? <p className="sg-inline-notice-info" data-reason={noticeReason ?? undefined}>{notice}</p>
      : null}

    {probeResult !== null
      ? <div className="sg-mcp-probe-card" data-ok={String(probeResult.ok)}>
        <span className="sg-mcp-probe-meta">
          {probeResult.ok ? '连接成功' : '连接失败'} · {String(probeResult.durationMs)} ms
          {probeResult.stage !== undefined ? ` · 阶段 ${probeResult.stage}` : ''}
        </span>
        {probeResult.message !== undefined ? <p className="sg-dialog-message">{probeResult.message}</p> : null}
        {probeResult.toolNames !== undefined && probeResult.toolNames.length > 0
          ? <div className="sg-mcp-tool-chips">
            {probeResult.toolNames.map((tool) => <span key={tool} className="sg-mcp-tool-chip">{tool}</span>)}
          </div>
          : null}
      </div>
      : null}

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
      ? <ConfirmDialog title="确认删除此 MCP 连接器？" message="删除后对应连接器配置将被移除，关联外部知识库会标记为已断连。"
        confirmLabel="确认删除" cancelLabel="取消" variant="danger"
        onConfirm={() => {
          setConfirmKind(null)
          void onDelete(editingServer.serverName)
        }}
        onCancel={() => setConfirmKind(null)} />
      : null}
  </section>
}
