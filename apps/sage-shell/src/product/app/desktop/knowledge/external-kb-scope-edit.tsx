/**
 * T-W6-02: edit an already-registered external knowledge base's ownership and controlled range.
 *
 * This is the leaf component Batch 2B deferred: it reuses the existing `mcp-base-update` write and
 * the same five-state range machine as the create dialog, without copying that dialog's connection
 * picker or crossing the 800-line budget of `observed-pages.tsx`. The connection id is never
 * re-minted here — it comes from the registered binding, and a binding without one honestly cannot
 * declare a range at all.
 */
import { useState, type ReactNode } from 'react'

import { createDesktopKnowledgeBase } from '../client/client.js'
import { validateDesktopExternalRange } from '../client/external-governance.js'
import type { DesktopKnowledgeBase } from '../client/client-readout-parsers.js'
import type {
  ExternalContainerRef,
  ExternalSourceRange,
  KnowledgeOwnershipScope,
} from '../../../../domain/evo-contracts.js'
import { Icon } from '../ui/icons.js'
import { Modal } from '../ui/dialog.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { OWNERSHIP_OPTIONS, RANGE_VALIDATION_LABELS } from './knowledge-scope-copy.js'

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
}

export function ExternalKbScopeEdit({ base, onClose, onSaved, validateRange }: ExternalKbScopeEditProps): ReactNode {
  const binding = base.mcpBinding
  const initialRange = binding?.sourceRange
  const [ownershipScope, setOwnershipScope] = useState<KnowledgeOwnershipScope>(binding?.ownershipScope ?? 'personal')
  const [rangeMode, setRangeMode] = useState<ExternalSourceRange['rangeMode']>(initialRange?.rangeMode ?? 'entire_connection')
  const [containerRefs, setContainerRefs] = useState<readonly ExternalContainerRef[]>(initialRange?.containerRefs ?? [])
  const [validationState, setValidationState] = useState<ExternalSourceRange['validationState']>(initialRange?.validationState ?? 'pending')
  const [externalIdDraft, setExternalIdDraft] = useState('')
  const [dynamicDraft, setDynamicDraft] = useState(false)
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
  // Widening means: an unstated range becomes declared, a scoped range becomes the whole
  // connection, or the container list grows. A narrowing change never shows this notice.
  const expanded = initialRange === undefined
    ? rangeMode === 'entire_connection' || containerRefs.length > 0
    : (initialRange.rangeMode === 'scoped_containers' && rangeMode === 'entire_connection')
      || (rangeMode === 'scoped_containers' && containerRefs.length > initialRange.containerRefs.length)

  const addRef = (): void => {
    const externalId = externalIdDraft.trim()
    if (externalId === '') { setNote('请填写外部文档或容器 ID。'); return }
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

  return <Modal onClose={onClose} closeOnBackdrop={false} closeOnEsc={!busy}
    label="编辑归属与范围" className="knowledge-dialog" backdropClassName="settings-modal-backdrop"
    initialFocus='select[aria-label="资料归属"]'>
    <header className="knowledge-dialog-header">
      <strong>编辑归属与范围</strong>
      <button type="button" className="icon-button" aria-label="关闭" onClick={onClose}>
        <Icon name="close" size={16} />
      </button>
    </header>

    <label className="mcp-field">资料归属
      <select className="sg-select" aria-label="资料归属" value={ownershipScope}
        onChange={(event) => setOwnershipScope(event.target.value as KnowledgeOwnershipScope)}>
        {OWNERSHIP_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>

    {initialRange === undefined
      ? <p className="page-note" role="status">该连接尚未生成实例标识，暂不能声明资料范围；归属可以单独保存。</p>
      : <fieldset className="knowledge-scope" aria-label="资料范围">
        <label><input type="radio" name="external-kb-range" aria-label="整个连接" checked={rangeMode === 'entire_connection'}
          onChange={() => { setRangeMode('entire_connection'); setNote('') }} />整个连接</label>
        <label><input type="radio" name="external-kb-range" aria-label="指定文档或容器" checked={rangeMode === 'scoped_containers'}
          onChange={() => { setRangeMode('scoped_containers'); setNote('') }} />指定文档或容器</label>
      </fieldset>}

    {initialRange !== undefined && rangeMode === 'scoped_containers'
      ? <div className="usage-card" aria-label="指定外部范围">
        <p className="page-note">动态容器按需查询，不自动同步。范围变化后请重新校验。</p>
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
        <div className="page-tools">
          <span className="page-note" data-validation-state={effectiveValidation}>范围校验：{RANGE_VALIDATION_LABELS[effectiveValidation]}</span>
          <button type="button" className="text-button" aria-label="校验范围"
            disabled={validating || containerRefs.length === 0 || validateRange === undefined}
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
  </Modal>
}
