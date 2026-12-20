/**
 * T-W6-02 + Wave M5 (Stitch 2.7 `39b`): edit an already-registered external knowledge base's
 * orthogonal 2A six-layer ownership and 2B controlled range in the shared 640px / 14px modal.
 */
import { useState, type CSSProperties, type ReactNode } from 'react'

import { nonEmpty } from '../../../../base/non-empty.js'
import { createDesktopKnowledgeBase } from '../client/client.js'
import { readDesktopResourceTree, validateDesktopExternalRange } from '../client/external-governance.js'
import type { DesktopKnowledgeBase } from '../client/client-readout-parsers.js'
import type {
  ExternalContainerRef,
  ExternalSourceRange,
  KnowledgeOwnershipScope,
} from '../../../../domain/evo-contracts.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { WideKnowledgeModal } from './knowledge-wide-modal.js'
import { OWNERSHIP_OPTIONS, RANGE_VALIDATION_LABELS } from './knowledge-scope-copy.js'
import { validationBadgeStyle, type ExternalResourceNode, type ExternalResourceTreeRead } from './mcp-kb-create-dialog.js'

const VALIDATION_STATES = ['pending', 'verified', 'inaccessible', 'unsupported', 'stale'] as const

const SECTION_RULE_STYLE: CSSProperties = {
  borderTop: '1px solid var(--sage-border-tertiary)',
  paddingTop: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
}

const RADIO_PILL_ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  border: 0,
  margin: 0,
  padding: 0,
}

function radioPillStyle(active: boolean): CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '5px 10px',
    borderRadius: 999,
    border: active ? '1px solid var(--sage-primary)' : '1px solid var(--sage-border-tertiary)',
    background: active ? 'var(--sage-overlay)' : 'var(--sage-surface)',
    color: active ? 'var(--sage-ink)' : 'var(--sage-muted)',
    fontSize: 'var(--sage-fs-sm)',
    cursor: 'pointer',
  }
}

export type ExternalRangeValidationResult = {
  readonly state: ExternalSourceRange['validationState']
  readonly reason?: string
}

export interface ExternalKbScopeEditProps {
  readonly base: DesktopKnowledgeBase
  readonly onClose: () => void
  readonly onSaved?: () => void
  /** Test/installation seam. Absent = the honest "validation not wired" state. */
  readonly validateRange?: (range: ExternalSourceRange) => Promise<ExternalRangeValidationResult>
  readonly readResourceTree?: (connectionId: string) => Promise<ExternalResourceTreeRead>
}

export function ExternalKbScopeEdit({ base, onClose, onSaved, validateRange, readResourceTree }: ExternalKbScopeEditProps): ReactNode {
  const binding = base.mcpBinding
  const initialRange = binding?.sourceRange
  const [ownershipScope, setOwnershipScope] = useState<KnowledgeOwnershipScope>(binding?.ownershipScope ?? 'personal')
  const [rangeMode, setRangeMode] = useState<ExternalSourceRange['rangeMode']>(initialRange?.rangeMode ?? 'entire_connection')
  const [containerRefs, setContainerRefs] = useState<readonly ExternalContainerRef[]>(initialRange?.containerRefs ?? [])
  const [validationState, setValidationState] = useState<ExternalSourceRange['validationState']>(initialRange?.validationState ?? 'pending')
  const [externalIdDraft, setExternalIdDraft] = useState('')
  const [dynamicDraft, setDynamicDraft] = useState(false)
  const [treeOpen, setTreeOpen] = useState(false)
  const [treeState, setTreeState] = useState<ExternalResourceTreeRead | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [validating, setValidating] = useState(false)

  const effectiveValidation = rangeMode === 'entire_connection' ? 'verified' : validationState
  const nextRange: ExternalSourceRange | undefined = initialRange === undefined
    ? undefined
    : {
        connectionId: initialRange.connectionId,
        rangeMode,
        containerRefs,
        validationState: effectiveValidation,
      }
  const expanded = initialRange === undefined
    ? rangeMode === 'entire_connection' || containerRefs.length > 0
    : (initialRange.rangeMode === 'scoped_containers' && rangeMode === 'entire_connection')
      || (rangeMode === 'scoped_containers' && containerRefs.length > initialRange.containerRefs.length)

  const toggleTreeNode = (node: ExternalResourceNode): void => {
    const exists = containerRefs.some((ref) => ref.externalId === node.externalId)
    setContainerRefs(exists
      ? containerRefs.filter((ref) => ref.externalId !== node.externalId)
      : [...containerRefs, { externalId: node.externalId, label: node.label, isDynamicContainer: node.isDynamicContainer }])
    setValidationState('pending')
    setNote(exists ? `已移除「${node.label}」，请重新校验范围。` : `已加入「${node.label}」；请先校验后再保存。`)
  }

  const openResourceTree = (): void => {
    if (initialRange === undefined) { setNote('该连接尚未生成实例标识，不能读取资源树。'); return }
    setTreeOpen(true)
    setTreeState(null)
    void (readResourceTree ?? readDesktopResourceTree)(initialRange.connectionId)
      .then(setTreeState)
      .catch(() => setTreeState({ state: 'unavailable', reason: 'mcp-resource-tree-unavailable' }))
  }

  const addRef = (): void => {
    const externalId = externalIdDraft.trim()
    if (!nonEmpty(externalId)) { setNote('请填写外部文档或容器 ID。'); return }
    if (containerRefs.some((ref) => ref.externalId === externalId)) { setNote('这个外部 ID 已在范围里。'); return }
    setContainerRefs([...containerRefs, { externalId, isDynamicContainer: dynamicDraft }])
    setExternalIdDraft('')
    setDynamicDraft(false)
    setValidationState('pending')
    setNote('已加入范围；请先校验后再保存为已验证范围。')
  }

  const removeRef = (externalId: string): void => {
    setContainerRefs(containerRefs.filter((ref) => ref.externalId !== externalId))
    setValidationState('pending')
  }

  const runValidation = (): void => {
    if (nextRange === undefined) { setNote('该连接尚未生成实例标识，不能校验范围。'); return }
    setValidating(true)
    const validate = validateRange ?? ((range: ExternalSourceRange) => validateDesktopExternalRange(range, base.baseId))
    void validate(nextRange).then((result) => {
      setValidationState(result.state)
      setNote(result.reason ?? (result.state === 'verified' ? '范围已验证。' : `范围校验结果：${RANGE_VALIDATION_LABELS[result.state]}`))
      setValidating(false)
    }).catch(() => {
      setValidationState('unsupported')
      setNote('范围校验接口不可用；未验证的范围不能按已验证范围查询。')
      setValidating(false)
    })
  }

  const save = (): void => {
    if (busy || binding === undefined) return
    if (rangeMode === 'scoped_containers' && containerRefs.length === 0) {
      setNote('指定文档或容器至少需要一项；否则请选择整个连接。')
      return
    }
    setBusy(true)
    setNote('')
    void createDesktopKnowledgeBase({
      kind: 'mcp-base-update',
      baseId: base.baseId,
      ownershipScope,
      ...(nextRange === undefined ? {} : { sourceRange: nextRange }),
    }).then((outcome) => {
      setBusy(false)
      if (outcome.ok) { onSaved?.(); onClose(); return }
      setNote(explainRefusal('归属与范围保存未生效', outcome.code ?? 'knowledge-store-unavailable'))
    }).catch(() => {
      setBusy(false)
      setNote('归属与范围保存未生效：读取回执失败，未确认成功。')
    })
  }

  return <WideKnowledgeModal onClose={onClose} closeOnBackdrop={false} closeOnEsc={!busy}
    label="编辑归属与范围" initialFocus='input[name="edit-kb-ownership"]'>
    <header className="knowledge-dialog-header">
      <strong>编辑归属与范围</strong>
      <button type="button" className="icon-button" aria-label="关闭" onClick={onClose}>
        <Icon name="close" size={16} />
      </button>
    </header>

    <div style={SECTION_RULE_STYLE}>
      <p className="kb-modal-section-kicker">2A · 资料归属（六层单选 · 权限不向上冒）</p>
      <fieldset role="radiogroup" aria-label="资料归属" style={RADIO_PILL_ROW_STYLE}>
        {OWNERSHIP_OPTIONS.map((option) => {
          const active = ownershipScope === option.value
          return <label key={option.value} style={radioPillStyle(active)} data-ownership-option={option.value}>
            <input type="radio" name="edit-kb-ownership" value={option.value} aria-label={`资料归属 ${option.label}`}
              checked={active} onChange={() => setOwnershipScope(option.value)} />
            <span>{option.label}</span>
          </label>
        })}
      </fieldset>
    </div>

    <div style={SECTION_RULE_STYLE}>
      <p className="kb-modal-section-kicker">2B · 外部资料范围（与归属正交）</p>
      {initialRange === undefined
        ? <p className="page-note" role="status">该连接尚未生成实例标识，暂不能声明资料范围；归属可以单独保存。</p>
        : <fieldset className="knowledge-scope" aria-label="资料范围">
          <label><input type="radio" name="external-kb-range" aria-label="整个连接" checked={rangeMode === 'entire_connection'}
            onChange={() => { setRangeMode('entire_connection'); setNote('') }} />整个连接</label>
          <label><input type="radio" name="external-kb-range" aria-label="指定文档或容器" checked={rangeMode === 'scoped_containers'}
            onChange={() => { setRangeMode('scoped_containers'); setNote('') }} />指定文档或容器</label>
        </fieldset>}
    </div>

    {initialRange !== undefined && rangeMode === 'scoped_containers'
      ? <div aria-label="指定外部范围" style={SECTION_RULE_STYLE}>
        <p className="page-note">动态容器按需查询，不自动同步。范围变化后请重新校验。</p>
        <div data-range-input-mode="tree" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="page-tools">
            <strong style={{ fontSize: 'var(--sage-fs-body-sm)' }}>模式 A · 资源树多选</strong>
            <button type="button" className="text-button" aria-label="从资源树选择" onClick={openResourceTree}>
              {treeOpen ? '刷新资源树' : '从资源树选择'}
            </button>
          </div>
          {treeOpen
            ? treeState === null
              ? <p className="page-note" role="status">正在读取资源树…</p>
              : treeState.state === 'unavailable'
                ? <p className="page-note" data-reason={treeState.reason}>{`${explainRefusal('资源树暂不可用', treeState.reason)} 请改用模式 B 手动填写容器 ID。`}</p>
                : <ul className="settings-list" aria-label="资源树">
                  {treeState.nodes.map((node) => {
                    const checked = containerRefs.some((ref) => ref.externalId === node.externalId)
                    return <li key={node.externalId} className="settings-observed-row">
                      <label className="settings-row-text" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                        <input type="checkbox" aria-label={`选择资源 ${node.label}`} checked={checked}
                          onChange={() => toggleTreeNode(node)} />
                        <span>
                          <strong>{node.label}</strong>
                          <small>{` ${node.externalId}${node.isDynamicContainer ? ' · 动态容器' : ''}`}</small>
                        </span>
                      </label>
                    </li>
                  })}
                </ul>
            : null}
        </div>
        <div data-range-input-mode="manual" style={SECTION_RULE_STYLE}>
          <strong style={{ fontSize: 'var(--sage-fs-body-sm)' }}>模式 B · 手动输入容器 ID</strong>
          <div className="page-tools">
            <input className="sg-field" aria-label="外部文档或容器 ID" placeholder="外部稳定 ID" value={externalIdDraft}
              onChange={(event) => setExternalIdDraft(event.currentTarget.value)} />
            <label className="sg-checkbox">
              <input type="checkbox" aria-label="动态容器" checked={dynamicDraft}
                onChange={(event) => setDynamicDraft(event.currentTarget.checked)} />
              <span className="sg-checkbox-box" /><span className="sg-checkbox-label">动态容器</span>
            </label>
            <button type="button" className="text-button" aria-label="添加外部范围" onClick={addRef}>添加</button>
          </div>
        </div>
        {containerRefs.length > 0
          ? <ul className="settings-list" aria-label="已选外部范围">
            {containerRefs.map((ref) => <li key={ref.externalId} className="settings-observed-row">
              <span className="settings-row-text"><strong>{ref.label ?? ref.externalId}</strong>
                <small>{ref.externalId}{ref.isDynamicContainer ? ' · 动态容器 · 按需查询，不自动同步' : ''}</small></span>
              <button type="button" className="text-button" aria-label={`移除外部范围 ${ref.externalId}`}
                onClick={() => removeRef(ref.externalId)}>移除</button>
            </li>)}
          </ul>
          : null}
        <div className="kb-validation-states" role="group" aria-label="范围五态校验契约" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {VALIDATION_STATES.map((state) => (
            <span key={state} className="kb-validation-pill" data-validation-option={state}
              data-active={effectiveValidation === state ? 'true' : 'false'}
              style={validationBadgeStyle(state, effectiveValidation === state)}>
              {RANGE_VALIDATION_LABELS[state]}
            </span>
          ))}
        </div>
        <div className="page-tools">
          <span className="page-note" data-validation-state={effectiveValidation}>范围校验：{RANGE_VALIDATION_LABELS[effectiveValidation]}</span>
          <button type="button" className="text-button" aria-label="校验范围"
            disabled={validating || containerRefs.length === 0}
            onClick={runValidation}>{validating ? '校验中…' : '校验范围'}</button>
        </div>
      </div>
      : null}

    {expanded
      ? <p className="page-note" role="status" data-scope-expanded="true">范围已扩大：仅对后续新任务生效，不影响进行中任务。</p>
      : null}
    {note !== '' ? <p className="page-note" role="status">{note}</p> : null}

    <footer className="mcp-form-footer">
      <button type="button" className="text-button" disabled={busy} onClick={onClose}>取消</button>
      <button type="button" className="primary-button" disabled={busy} onClick={save}>
        {busy ? '保存中…' : '保存归属与范围'}
      </button>
    </footer>
  </WideKnowledgeModal>
}
