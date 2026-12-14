/**
 * MKB-09 (ADR-0588): Dialog to create an external MCP-backed knowledge base (`kind: 'mcp-base-create'`)
 * without modifying the 800-line `observed-pages.tsx` file beyond a single mount point.
 */
import { useEffect, useState, type ReactNode } from 'react'

import { createDesktopKnowledgeBase } from '../client/client.js'
import { readDesktopResourceTree, validateDesktopExternalRange } from '../client/external-governance.js'
import type { ExternalSourceRange, KnowledgeOwnershipScope } from '../../../../domain/evo-contracts.js'
import {
  readDesktopMcpServers,
  resolveKnownMcpPresetRef,
  type DesktopMcpServer,
} from '../extensions/mcp-actions.js'
import { Icon } from '../ui/icons.js'
import { Modal } from '../ui/dialog.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { explainRefusal } from '../ui/reason-copy.js'

export interface McpKbWorkspaceOption {
  readonly workspaceId: string
  readonly title: string
}

export type ExternalRangeValidation = {
  readonly state: ExternalSourceRange['validationState']
  readonly reason?: string
}

export interface ExternalResourceNode {
  readonly externalId: string
  readonly label: string
  readonly isDynamicContainer: boolean
}

export type ExternalResourceTreeRead =
  | { readonly state: 'read'; readonly nodes: readonly ExternalResourceNode[] }
  | { readonly state: 'unavailable'; readonly reason: string }

const OWNERSHIP_OPTIONS: readonly { readonly value: KnowledgeOwnershipScope; readonly label: string }[] = [
  { value: 'personal', label: '我的' },
  { value: 'org', label: '组织' },
  { value: 'business_domain', label: '业务域' },
  { value: 'business_scenario', label: '经营场景' },
  { value: 'company', label: '公司' },
  { value: 'sage_pack', label: 'Sage 知识包（只读）' },
]

const VALIDATION_LABELS: Readonly<Record<ExternalSourceRange['validationState'], string>> = {
  pending: '待验证',
  verified: '已验证',
  inaccessible: '无法访问',
  unsupported: '不支持',
  stale: '失效',
}

export function CreateMcpKnowledgeDialog({
  workspaces,
  mcpServers,
  onClose,
  onCreated,
  onOpenConnectors,
  validateRange,
  readResourceTree,
}: {
  readonly workspaces: readonly McpKbWorkspaceOption[]
  readonly mcpServers?: readonly DesktopMcpServer[]
  readonly onClose: () => void
  readonly onCreated?: () => void
  readonly onOpenConnectors?: () => void
  readonly validateRange?: (range: ExternalSourceRange) => Promise<ExternalRangeValidation>
  readonly readResourceTree?: (connectionId: string) => Promise<ExternalResourceTreeRead>
}): ReactNode {
  const copy = useDesktopCopy()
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
  const [ownershipScope, setOwnershipScope] = useState<KnowledgeOwnershipScope>('personal')
  const [rangeMode, setRangeMode] = useState<ExternalSourceRange['rangeMode']>('entire_connection')
  const [containerRefs, setContainerRefs] = useState<readonly ExternalSourceRange['containerRefs'][number][]>([])
  const [validationState, setValidationState] = useState<ExternalSourceRange['validationState']>('pending')
  const [rangeNotice, setRangeNotice] = useState('')
  const [rangeReason, setRangeReason] = useState<string | null>(null)
  const [externalIdDraft, setExternalIdDraft] = useState('')
  const [dynamicDraft, setDynamicDraft] = useState(false)
  const [treeOpen, setTreeOpen] = useState(false)
  const [treeState, setTreeState] = useState<ExternalResourceTreeRead | null>(null)
  const [validating, setValidating] = useState(false)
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

  const selected = servers.find((server) => server.serverName === selectedServer)
  const selectedConnectionId = selected?.connectionId
  const sourceRange: ExternalSourceRange | undefined = selectedConnectionId === undefined
    ? undefined
    : {
      connectionId: selectedConnectionId,
      rangeMode,
      containerRefs,
      validationState: rangeMode === 'entire_connection' ? 'verified' : validationState,
    }

  const blocked = busy
    ? '正在创建，请等待本次结果。'
    : loadingServers
      ? '正在读取已保存的外部连接器…'
      : selectedServer.trim() === ''
        ? '请先配置并选择一个外部连接器。'
        : scope === 'workspace' && selectedWorkspaces.length === 0
          ? '至少选择一个可以使用此知识库的工作区。'
          : name.trim() === ''
            ? '填写外部知识库名称后可创建。'
            : rangeMode === 'scoped_containers' && selectedConnectionId === undefined
              ? '该连接尚未生成实例标识，暂不能声明指定范围。'
              : rangeMode === 'scoped_containers' && containerRefs.length === 0
                ? '至少填写一个外部文档或容器 ID。'
                : rangeMode === 'scoped_containers' && validationState !== 'verified'
                  ? '指定范围尚未通过服务端校验；请先校验或改用整个连接。'
                  : null

  const addExternalRef = (): void => {
    const externalId = externalIdDraft.trim()
    if (externalId === '') { setRangeNotice('请填写外部文档或容器 ID。'); return }
    if (containerRefs.some((ref) => ref.externalId === externalId)) { setRangeNotice('这个外部 ID 已在范围里。'); return }
    setContainerRefs([...containerRefs, { externalId, isDynamicContainer: dynamicDraft }])
    setExternalIdDraft('')
    setDynamicDraft(false)
    setValidationState('pending')
    setRangeReason(null)
    setRangeNotice('已加入范围；请点「校验范围」由服务端确认。')
  }

  const runValidation = (): void => {
    if (sourceRange === undefined) { setRangeNotice('连接实例标识尚未生成，不能校验范围。'); return }
    setValidating(true)
    void (validateRange ?? ((range: ExternalSourceRange) => validateDesktopExternalRange(range)))(sourceRange)
      .then((result) => {
        setValidationState(result.state)
        setRangeReason(result.state === 'verified' ? null : (result.reason ?? null))
        setRangeNotice(result.state === 'verified'
          ? (result.reason ?? '范围已验证。')
          : (result.reason !== undefined
            ? explainRefusal('范围校验未通过', result.reason)
            : `范围校验结果：${VALIDATION_LABELS[result.state]}`))
        setValidating(false)
      })
      .catch(() => {
        setValidationState('unsupported')
        setRangeReason('range-validation-unavailable')
        setRangeNotice('范围校验接口不可用；未验证的范围不能创建。')
        setValidating(false)
      })
  }

  const cloudValidationUnavailable = rangeReason === 'cloud-not-configured'
    || rangeReason === 'range-validation-unavailable'
    || (treeOpen && treeState?.state === 'unavailable'
      && (treeState.reason === 'cloud-not-configured'
        || treeState.reason === 'resource-tree-unavailable'
        || treeState.reason === 'mcp-resource-tree-unavailable'))

  const openResourceTree = (): void => {
    if (selectedConnectionId === undefined) { setRangeNotice('连接实例标识尚未生成，不能读取资源树。'); return }
    setTreeOpen(true)
    setTreeState(null)
    void (readResourceTree ?? readDesktopResourceTree)(selectedConnectionId)
      .then(setTreeState)
      .catch(() => setTreeState({ state: 'unavailable', reason: 'mcp-resource-tree-unavailable' }))
  }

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
      ownershipScope,
      ...(sourceRange === undefined ? {} : { sourceRange }),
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
    label={copy.knowledge.createMcpButton} className="knowledge-dialog"
    backdropClassName="settings-modal-backdrop"
    initialFocus='input[aria-label="外部知识库名称"]'>
    <header className="knowledge-dialog-header">
      <strong>{copy.knowledge.createMcpButton}</strong>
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
      : <label className="mcp-field">绑定外部连接器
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

    <p className="kb-modal-section-kicker">2A · 资料归属（六层单选 · 权限不向上冒）</p>
    <label className="mcp-field">资料归属
      <select className="sg-select" aria-label="资料归属" value={ownershipScope}
        onChange={(event) => setOwnershipScope(event.target.value as KnowledgeOwnershipScope)}>
        {OWNERSHIP_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>

    <p className="kb-modal-section-kicker">2B · 外部资料范围（与归属正交）</p>
    <fieldset className="knowledge-scope" aria-label="资料范围">
      <label><input type="radio" name="mcp-kb-range" aria-label="整个连接" checked={rangeMode === 'entire_connection'}
        onChange={() => { setRangeMode('entire_connection'); setRangeReason(null); setRangeNotice('') }} />整个连接</label>
      <label><input type="radio" name="mcp-kb-range" aria-label="指定文档或容器" checked={rangeMode === 'scoped_containers'}
        onChange={() => { setRangeMode('scoped_containers'); setRangeReason(null); setRangeNotice('') }} />指定文档或容器</label>
    </fieldset>

    {rangeMode === 'scoped_containers'
      ? <div className="usage-card" aria-label="指定外部范围">
        <p className="page-note">从资源树选择，或手动填写稳定的外部文档/容器 ID。动态容器按需查询，不自动同步。</p>
        <div className="page-tools">
          <button type="button" className="text-button" aria-label="从资源树选择" onClick={openResourceTree}>从资源树选择</button>
          <input className="sg-field" aria-label="外部文档或容器 ID" placeholder="外部稳定 ID" value={externalIdDraft}
            onChange={(event) => setExternalIdDraft(event.currentTarget.value)} />
          <label className="sg-checkbox">
            <input type="checkbox" aria-label="动态容器" checked={dynamicDraft}
              onChange={(event) => setDynamicDraft(event.currentTarget.checked)} />
            <span className="sg-checkbox-box" /><span className="sg-checkbox-label">动态容器</span>
          </label>
          <button type="button" className="text-button" aria-label="添加外部范围" onClick={addExternalRef}>添加</button>
        </div>
        {treeOpen
          ? treeState === null
            ? <p className="page-note" role="status">正在读取资源树…</p>
            : treeState.state === 'unavailable'
              ? <p className="page-note" data-reason={treeState.reason}>
                {`${explainRefusal('资源树暂不可用', treeState.reason)} 可继续手动填写外部 ID，或改用「整个连接」。`}
              </p>
              : <ul className="settings-list" aria-label="资源树">
                {treeState.nodes.map((node) => <li key={node.externalId} className="settings-observed-row">
                  <span className="settings-row-text"><strong>{node.label}</strong><small>{node.externalId}{node.isDynamicContainer ? ' · 动态容器' : ''}</small></span>
                  <button type="button" className="text-button" aria-label={`选择资源 ${node.label}`}
                    onClick={() => {
                      setContainerRefs([...containerRefs.filter((ref) => ref.externalId !== node.externalId), {
                        externalId: node.externalId, label: node.label, isDynamicContainer: node.isDynamicContainer,
                      }])
                      setValidationState('pending')
                      setTreeOpen(false)
                    }}>选择</button>
                </li>)}
              </ul>
          : null}
        {containerRefs.length > 0
          ? <ul className="settings-list" aria-label="已选外部范围">
            {containerRefs.map((ref) => <li key={ref.externalId} className="settings-observed-row">
              <span className="settings-row-text"><strong>{ref.label ?? ref.externalId}</strong><small>{ref.externalId}{ref.isDynamicContainer ? ' · 动态容器 · 按需查询，不自动同步' : ''}</small></span>
              <button type="button" className="text-button" aria-label={`移除外部范围 ${ref.externalId}`}
                onClick={() => { setContainerRefs(containerRefs.filter((item) => item.externalId !== ref.externalId)); setValidationState('pending'); setRangeReason(null) }}>移除</button>
            </li>)}
          </ul>
          : null}
        <div className="kb-validation-states" role="group" aria-label="范围五态校验契约">
          {(['pending', 'verified', 'inaccessible', 'unsupported', 'stale'] as const).map((state) => (
            <span key={state} className="kb-validation-pill" data-validation-option={state} data-active={validationState === state ? 'true' : 'false'}>
              {VALIDATION_LABELS[state]}
            </span>
          ))}
        </div>
        <div className="page-tools">
          <span className="page-note" data-validation-state={validationState}>范围校验：{VALIDATION_LABELS[validationState]}</span>
          <button type="button" className="text-button" aria-label="校验范围" disabled={validating || containerRefs.length === 0}
            onClick={runValidation}>{validating ? '校验中…' : '校验范围'}</button>
        </div>
        {rangeNotice !== '' ? <p className="page-note" role="status" {...(rangeReason === null ? {} : { 'data-reason': rangeReason })}>{rangeNotice}</p> : null}
        {cloudValidationUnavailable
          ? <div className="sg-inline-notice" role="region" aria-label="本地模式范围回退建议" data-local-range-fallback="true">
            <span>当前未连接云端范围校验服务，指定子范围无法完成服务端校验；可改用「整个连接」直接创建本地外部知识库。</span>
            <button type="button" className="sg-inline-notice-action" aria-label="改用整个连接创建"
              onClick={() => {
                setRangeMode('entire_connection')
                setRangeReason(null)
                setRangeNotice('已切换为「整个连接」，可直接创建外部知识库。')
              }}>改用「整个连接」</button>
          </div>
          : null}
        <p className="page-note">扩大范围不影响进行中任务；仅对后续新发起的检索生效。</p>
      </div>
      : null}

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
