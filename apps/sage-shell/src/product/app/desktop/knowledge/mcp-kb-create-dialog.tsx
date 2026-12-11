/**
 * MKB-09 (ADR-0588): Dialog to create an external MCP-backed knowledge base (`kind: 'mcp-base-create'`)
 * without modifying the 800-line `observed-pages.tsx` file beyond a single mount point.
 */
import { useEffect, useState, type ReactNode } from 'react'

import { createDesktopKnowledgeBase } from '../client/client.js'
import {
  readDesktopMcpServers,
  resolveKnownMcpPresetRef,
  type DesktopMcpServer,
} from '../extensions/mcp-actions.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import { Icon } from '../ui/icons.js'
import { Modal } from '../ui/dialog.js'
import { explainRefusal } from '../ui/reason-copy.js'

export interface McpKbWorkspaceOption {
  readonly workspaceId: string
  readonly title: string
}

export function CreateMcpKnowledgeDialog({
  workspaces,
  mcpServers,
  onClose,
  onCreated,
  onOpenConnectors,
}: {
  readonly workspaces: readonly McpKbWorkspaceOption[]
  readonly mcpServers?: readonly DesktopMcpServer[]
  readonly onClose: () => void
  readonly onCreated?: () => void
  readonly onOpenConnectors?: () => void
}): ReactNode {
  const [servers, setServers] = useState<readonly DesktopMcpServer[]>(mcpServers ?? [])
  const [loadingServers, setLoadingServers] = useState(mcpServers === undefined)
  const [selectedServer, setSelectedServer] = useState(mcpServers?.[0]?.serverName ?? '')
  const [name, setName] = useState(() => {
    const first = mcpServers?.[0]
    return first === undefined ? '' : (first.displayName ?? first.serverName)
  })
  const [nameEdited, setNameEdited] = useState(false)
  const [scope, setScope] = useState<'user' | 'workspace'>('user')
  const [selectedWorkspaces, setSelectedWorkspaces] = useState<readonly string[]>([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [usageProtocol, setUsageProtocol] = useState('')
  const [fallbackText, setFallbackText] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (mcpServers !== undefined) return
    let active = true
    void readDesktopMcpServers().then((catalog) => {
      if (!active) return
      setLoadingServers(false)
      if (catalog.state === 'read') {
        setServers(catalog.servers)
        const first = catalog.servers[0]
        if (first !== undefined) {
          setSelectedServer((cur) => (cur === '' ? first.serverName : cur))
          if (!nameEdited) setName((cur) => (cur === '' ? (first.displayName ?? first.serverName) : cur))
        }
      } else {
        setNotice(explainRefusal('读取连接器列表失败', catalog.code))
      }
    })
    return () => { active = false }
  }, [mcpServers, nameEdited])

  const blocked = busy
    ? '正在创建，请等待本次结果。'
    : loadingServers
      ? '正在读取已保存的 MCP 连接器…'
      : selectedServer.trim() === ''
        ? '请先配置并选择一个 MCP 连接器。'
        : scope === 'workspace' && selectedWorkspaces.length === 0
          ? '至少选择一个可以使用此知识库的工作区。'
          : name.trim() === ''
            ? '填写外部知识库名称后可创建。'
            : null

  const submit = (): void => {
    if (blocked !== null) return
    setBusy(true)
    setNotice('')
    const presetRef = resolveKnownMcpPresetRef(selectedServer)
    void createDesktopKnowledgeBase({
      kind: 'mcp-base-create',
      name: name.trim(),
      mcpServerName: selectedServer.trim(),
      scope,
      workspaceRefs: scope === 'user' ? [] : selectedWorkspaces,
      ...(usageProtocol.trim() === '' ? {} : { usageProtocol: usageProtocol.trim() }),
      ...(fallbackText.trim() === '' ? {} : { unavailableFallbackText: fallbackText.trim() }),
      ...(presetRef === undefined ? {} : { recommendedPresetRef: presetRef }),
    }).then((outcome) => {
      setBusy(false)
      if (outcome.ok) {
        onCreated?.()
        onClose()
        return
      }
      setNotice(explainRefusal('外部知识库创建未生效', outcome.code ?? 'knowledge-store-unavailable'))
    })
  }

  return <Modal onClose={onClose} closeOnBackdrop={false} closeOnEsc={!busy}
    label={DESKTOP_COPY.knowledge.createMcpButton} className="knowledge-dialog"
    backdropClassName="settings-modal-backdrop"
    initialFocus='input[aria-label="外部知识库名称"]'>
    <header className="knowledge-dialog-header">
      <strong>{DESKTOP_COPY.knowledge.createMcpButton}</strong>
      <button type="button" className="icon-button" aria-label="关闭" onClick={onClose}>
        <Icon name="close" size={16} />
      </button>
    </header>

    {!loadingServers && servers.length === 0
      ? <div className="empty-card">
        <p className="page-note">还没有已保存的连接，请先在「扩展 › 连接器」添加连接。</p>
        {onOpenConnectors !== undefined
          ? <button type="button" className="text-button" onClick={() => { onClose(); onOpenConnectors() }}>前往连接器配置</button>
          : null}
      </div>
      : <label className="mcp-field">绑定 MCP 连接器
        <select className="sg-select" aria-label="选择连接" value={selectedServer}
          onChange={(event) => {
            const nextServer = event.target.value
            setSelectedServer(nextServer)
            if (!nameEdited) {
              const matched = servers.find((s) => s.serverName === nextServer)
              if (matched !== undefined) setName(matched.displayName ?? matched.serverName)
            }
          }}>
          {servers.map((srv) => (
            <option key={srv.id} value={srv.serverName}>
              {srv.displayName ?? srv.serverName}（{srv.serverName}）
            </option>
          ))}
        </select>
      </label>}

    <label className="mcp-field">名称
      <input aria-label="外部知识库名称" placeholder="例如：广告投放知识库" maxLength={64} value={name}
        onChange={(event) => { setNameEdited(true); setName(event.target.value) }} />
    </label>

    <fieldset className="knowledge-scope" aria-label="外部知识库生效范围">
      <label><input type="radio" name="mcp-kb-scope" aria-label="用户" checked={scope === 'user'}
        onChange={() => setScope('user')} />用户</label>
      <label><input type="radio" name="mcp-kb-scope" aria-label="工作区" checked={scope === 'workspace'}
        onChange={() => setScope('workspace')} />工作区</label>
    </fieldset>

    {scope === 'workspace'
      ? <div className="knowledge-workspace-scope">
        <button type="button" className="text-button" aria-label="选择工作区" aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}>选择工作区</button>
        {menuOpen
          ? <div className="small-menu knowledge-workspace-menu" role="menu" aria-label="工作区列表">
            {workspaces.length === 0
              ? <p className="page-note">暂无工作区</p>
              : workspaces.map((ws) => (
                <button key={ws.workspaceId} type="button" role="menuitemcheckbox"
                  aria-checked={selectedWorkspaces.includes(ws.workspaceId)}
                  onClick={() => setSelectedWorkspaces(selectedWorkspaces.includes(ws.workspaceId)
                    ? selectedWorkspaces.filter((id) => id !== ws.workspaceId)
                    : [...selectedWorkspaces, ws.workspaceId])}>{ws.title}</button>
              ))}
          </div>
          : null}
      </div>
      : null}

    <label className="mcp-field">检索使用规程（可选）
      <textarea className="sg-field sg-field-multiline" aria-label="检索使用规程" rows={3} value={usageProtocol}
        placeholder="留空将使用对应连接器的默认检索规程"
        onChange={(event) => setUsageProtocol(event.target.value)} />
    </label>

    <label className="mcp-field">不可用降级提示（可选）
      <input aria-label="不可用降级提示" placeholder="例如：外部知识库暂不可用，请仅基于可验证上下文作答。" value={fallbackText}
        onChange={(event) => setFallbackText(event.target.value)} />
    </label>

    {notice !== '' ? <p className="page-note knowledge-dialog-notice" role="status">{notice}</p> : null}
    {blocked !== null ? <p className="page-note" role="note">{blocked}</p> : null}

    <footer className="mcp-form-footer">
      <button type="button" className="text-button" aria-label="取消" onClick={onClose}>取消</button>
      <button type="button" className="primary-button" aria-label="确认创建外部知识库" disabled={blocked !== null}
        title={blocked ?? undefined} onClick={submit}>创建外部知识库</button>
    </footer>
  </Modal>
}
