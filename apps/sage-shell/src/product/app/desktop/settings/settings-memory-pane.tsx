import { useEffect, useRef, useState, type ReactNode } from 'react'

import {
  MEMORY_CATEGORY_LABELS,
  fetchMemory,
  postMemory,
  type MemoryCategory,
  type MemoryItemEntry,
  type MemoryReadResult,
} from './memory-directory.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { explainRefusal } from '../ui/reason-copy.js'

/** S070 (Figma 设置 › 记忆): the personal-memory pane over `/.sage/memory`.
 *  Every row is a real store record — items grouped by the three Figma categories with
 *  修改/忘掉, the 自动记忆 switch and the 提炼模型 field writing through the same route.
 *  Writes re-read the route afterwards; the write receipt is never painted as the list. */

const CATEGORY_ORDER: readonly MemoryCategory[] = ['about-me', 'recent-projects', 'lessons']

function distillModelLabel(value: string): string {
  return value === 'sage-standard' ? 'Sage 标准' : value
}

function sourceLine(item: MemoryItemEntry): string {
  const date = new Date(item.createdAt)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toDateString() === date.toDateString()
  const when = sameDay ? '今天' : yesterday ? '昨天' : `${String(date.getMonth() + 1)}月${String(date.getDate())}日`
  return `${item.source.label === '' ? item.source.kind : item.source.label} · ${when}`
}

export function MemoryPane(): ReactNode {
  const copy = useDesktopCopy()
  const [snapshot, setSnapshot] = useState<MemoryReadResult | 'loading'>('loading')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [creatingCategory, setCreatingCategory] = useState<MemoryCategory | null>(null)
  const [createDraft, setCreateDraft] = useState('')
  const [modelDraft, setModelDraft] = useState<string | null>(null)
  const [quickCategory, setQuickCategory] = useState<MemoryCategory>('about-me')
  const [quickContent, setQuickContent] = useState('')
  // A16: one regression-evidence input per draft proposal, keyed by proposal id.
  const [evidenceRefs, setEvidenceRefs] = useState<Record<string, string>>({})
  // W5 (ADR-0510): irreversible ledger writes arm first, execute on the second click.
  // One pending confirm at a time; the key names which row is armed.
  const [armed, setArmed] = useState<string | null>(null)
  const clearAllTriggerRef = useRef<HTMLButtonElement | null>(null)
  const restoreClearAllFocusRef = useRef(false)
  const busyRef = useRef(busy)
  busyRef.current = busy

  useEffect(() => {
    if (armed !== 'clear-all') {
      if (restoreClearAllFocusRef.current) {
        restoreClearAllFocusRef.current = false
        clearAllTriggerRef.current?.focus()
      }
      return undefined
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event) || busyRef.current) return
      event.preventDefault()
      event.stopPropagation()
      restoreClearAllFocusRef.current = true
      setArmed(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [armed])

  const reload = () => {
    void fetchMemory().then(setSnapshot)
  }
  useEffect(reload, [])

  const write = async (body: Record<string, unknown>) => {
    setBusy(true)
    setNotice(null)
    try {
      const result = await postMemory(body)
      if (result.state === 'saved') {
        reload()
      } else {
        setNotice(result.message ?? explainRefusal('写入未保存', result.code ?? result.state))
      }
    } finally {
      setBusy(false)
    }
  }

  if (snapshot === 'loading') {
    return <section className="settings-observed settings-memory" aria-label="记忆">
      <header><h2>记忆</h2></header>
      <p className="settings-observed-note">正在读取本机记忆…</p>
    </section>
  }
  if (snapshot.state !== 'read') {
    return <section className="settings-observed settings-memory" aria-label={copy.settings.memoryTitle}>
      <header><h2>{copy.settings.memoryTitle}</h2></header>
      <p className="settings-observed-note" data-reason={snapshot.code ?? snapshot.state}>{copy.common.unavailableFallback}</p>
    </section>
  }

  const { items, settings } = snapshot
  const groups = CATEGORY_ORDER.map((category) => ({
    category,
    label: MEMORY_CATEGORY_LABELS[category],
    rows: items.filter((item) => item.category === category),
  }))

  return <section className="settings-observed settings-memory" aria-label="记忆">
    <header>
      <div className="settings-pane-head">
        <h2>记忆</h2>
        <span className="settings-saved-pill">✓ 已保存</span>
        {items.length > 0 && armed !== 'clear-all'
          ? <button
              ref={clearAllTriggerRef}
              type="button"
              className="text-button danger-button"
              disabled={busy}
              aria-label="清空全部记忆"
              onClick={() => setArmed('clear-all')}
            >
              清空全部记忆
            </button>
          : null}
      </div>
      {armed === 'clear-all'
        ? <div className="settings-observed-group settings-observed-card" role="alertdialog" aria-label="确认清空全部记忆">
          <p className="settings-observed-note">确认清空全部长期记忆？清空后专家将不再自动参考以下业务偏好。</p>
          <div className="sg-row-actions">
            <button type="button" className="text-button" disabled={busy} aria-label="取消清空全部记忆" onClick={() => setArmed(null)}>取消</button>
            <button
              type="button"
              className="text-button danger-button"
              disabled={busy}
              aria-label="确认清空全部记忆"
              onClick={() => {
                setArmed(null)
                void write({ action: 'items-clear-all' })
              }}
            >
              确认清空
            </button>
          </div>
        </div>
        : null}
    </header>

    <section className="settings-memory-quick-bar" aria-label="快速添加固定偏好">
      <h3 className="settings-group-eyebrow">快速添加固定偏好</h3>
      <div className="settings-inline-input settings-memory-edit settings-memory-quick-add">
        <select
          aria-label="快速添加记忆分类"
          value={quickCategory}
          disabled={busy}
          onChange={(event) => setQuickCategory(event.currentTarget.value as MemoryCategory)}
        >
          {CATEGORY_ORDER.map((category) => (
            <option key={category} value={category}>{MEMORY_CATEGORY_LABELS[category]}</option>
          ))}
        </select>
        <input
          type="text"
          value={quickContent}
          aria-label="快速添加固定偏好内容"
          placeholder="输入要长期记住的业务背景或输出要求…"
          disabled={busy}
          onChange={(event) => setQuickContent(event.currentTarget.value)}
        />
        <button
          type="button"
          className="primary-button"
          aria-label="快速添加记忆"
          disabled={busy || quickContent.trim() === ''}
          onClick={() => {
            void write({ action: 'item-create', category: quickCategory, content: quickContent.trim() }).then(() => {
              setQuickContent('')
            })
          }}
        >
          添加记忆
        </button>
      </div>
    </section>

    <div className="settings-group-block">
      <h3 className="settings-group-eyebrow">记忆偏好</h3>
      <div className="settings-grouped-card">
        <section className="settings-grouped-row" aria-label="自动记忆">
          <span className="settings-row-text">
            <strong>自动记忆</strong>
            <small>{copy.settings.memoryAutoNote}</small>
          </span>
          <button type="button" role="switch"
            className={`switch-pill${settings.autoMemory ? ' active' : ''}`}
            aria-label="切换 自动记忆"
            aria-checked={settings.autoMemory}
            disabled={busy}
            onClick={() => { void write({ action: 'settings-update', autoMemory: !settings.autoMemory }) }} />
        </section>

        <section className="settings-grouped-row" aria-label="对话时召回记忆">
          <span className="settings-row-text">
            <strong>对话时参考记忆</strong>
            <small>{copy.settings.memoryRecallNote}</small>
          </span>
          <button type="button" role="switch"
            className={`switch-pill${settings.recallEnabled ? ' active' : ''}`}
            aria-label="切换 对话时召回记忆"
            aria-checked={settings.recallEnabled}
            disabled={busy}
            onClick={() => { void write({ action: 'settings-update', recallEnabled: !settings.recallEnabled }) }} />
        </section>

        <section className="settings-grouped-row" aria-label="新增记忆时在会话中提示">
          <span className="settings-row-text">
            <strong>新增记忆时在会话中提示</strong>
            <small>当系统提炼出新的长期偏好时，直接在对话内显示确认或撤回入口。</small>
          </span>
          <button type="button" role="switch"
            className={`switch-pill${settings.promptOnNewMemory !== false ? ' active' : ''}`}
            aria-label="切换 新增记忆时在会话中提示"
            aria-checked={settings.promptOnNewMemory !== false}
            disabled={busy}
            onClick={() => { void write({ action: 'settings-update', promptOnNewMemory: !(settings.promptOnNewMemory !== false) }) }} />
        </section>

        <section className="settings-grouped-row" aria-label="记忆提炼模型">
          <span className="settings-row-text">
            <strong>记忆提炼使用的模型</strong>
            <small>建议用响应快、成本低的模型</small>
          </span>
          {modelDraft === null
            ? <button type="button" className="text-button settings-memory-action-btn" disabled={busy}
              aria-label="修改 记忆提炼使用的模型"
              onClick={() => setModelDraft(settings.distillModel)}>
              {distillModelLabel(settings.distillModel)}
            </button>
            : <label className="settings-inline-input">
              <select aria-label="快捷选择记忆提炼模型" value="" disabled={busy}
                onChange={(event) => {
                  if (event.currentTarget.value !== '') setModelDraft(event.currentTarget.value)
                }}>
                <option value="">快速选用预设模型…</option>
                <option value="sage-standard">Sage 标准（默认）</option>
                <option value="deepseek-chat">deepseek-chat</option>
                <option value="gpt-5.4-mini">gpt-5.4-mini</option>
                <option value="claude-3-5-haiku">claude-3-5-haiku</option>
              </select>
              <input type="text" list="sage-distill-model-presets" value={modelDraft} aria-label="记忆提炼模型"
                onChange={(event) => setModelDraft(event.currentTarget.value)} />
              <datalist id="sage-distill-model-presets">
                <option value="sage-standard">Sage 标准</option>
                <option value="deepseek-chat" />
                <option value="gpt-5.4-mini" />
                <option value="claude-3-5-haiku" />
              </datalist>
              <button type="button" className="text-button" disabled={busy || modelDraft.trim() === ''}
                aria-label="保存记忆提炼模型"
                onClick={() => {
                  const value = modelDraft.trim() === 'Sage 标准' ? 'sage-standard' : modelDraft.trim()
                  void write({ action: 'settings-update', distillModel: value }).then(() => setModelDraft(null))
                }}>
                保存
              </button>
              <button type="button" className="text-button" disabled={busy}
                aria-label="取消修改记忆提炼模型" onClick={() => setModelDraft(null)}>
                取消
              </button>
            </label>}
        </section>
      </div>
    </div>

    {snapshot.candidates === undefined ? null : <section className="settings-group-block" aria-label="待确认自动记忆">
      <h3 className="settings-group-eyebrow">{`待确认自动记忆${Array.isArray(snapshot.candidates) ? ` · ${String(snapshot.candidates.length)}` : ''}`}</h3>
      <div className="settings-grouped-card">
        <div className="settings-grouped-row">
          <span className="settings-row-text">
            <small>采纳前不会参与对话召回；若与既有记忆重叠，采纳时会自动合并更新原条目</small>
          </span>
        </div>
        {snapshot.candidates === null
          ? <p className="settings-observed-note" role="status">待确认记忆列表暂时读不出来。</p>
          : snapshot.candidates.length === 0
            ? <p className="settings-observed-note">当前没有待确认的自动记忆候选。</p>
            : <div className="settings-memory-list">
              {snapshot.candidates.map((cand) => <div className="settings-memory-item" key={cand.candidateId}>
                <p className="settings-memory-content">{cand.content}</p>
                <div className="settings-observed-row settings-memory-actions">
                  <small>
                    {`${MEMORY_CATEGORY_LABELS[cand.category]} · ${cand.source.label}`}
                    {cand.conflictMemoryId === null ? '' : ` · 合并更新 ${cand.conflictMemoryId}`}
                  </small>
                  <button type="button" className="text-button settings-memory-action-btn" disabled={busy}
                    aria-label={`采纳候选记忆 ${cand.candidateId}`}
                    onClick={() => { void write({ action: 'candidate-accept', candidateId: cand.candidateId }) }}>
                    {cand.conflictMemoryId === null ? '采纳' : '合并采纳'}
                  </button>
                  <button type="button" className="text-button danger-button settings-memory-action-btn" disabled={busy}
                    aria-label={`丢弃候选记忆 ${cand.candidateId}`}
                    onClick={() => { void write({ action: 'candidate-discard', candidateId: cand.candidateId }) }}>
                    丢弃
                  </button>
                </div>
              </div>)}
            </div>}
      </div>
    </section>}

    {groups.map((group) => <section className="settings-group-block settings-memory-group" key={group.category}
      aria-label={group.label}>
      <div className="settings-observed-row">
        <h3 className="settings-group-eyebrow">{group.label} · {group.rows.length}</h3>
        {creatingCategory === group.category
          ? null
          : <button type="button" className="text-button settings-memory-action-btn" disabled={busy}
            aria-label={`添加记忆 ${group.label}`}
            onClick={() => { setCreatingCategory(group.category); setCreateDraft('') }}>
            + 添加记忆
          </button>}
      </div>
      <div className="settings-grouped-card">
        {creatingCategory === group.category
          ? <div className="settings-grouped-row">
            <label className="settings-inline-input settings-memory-edit">
              <input type="text" value={createDraft} placeholder="输入要记住的事实或偏好…" aria-label={`新建记忆内容 ${group.label}`}
                onChange={(event) => setCreateDraft(event.currentTarget.value)} />
              <button type="button" className="text-button" disabled={busy || createDraft.trim() === ''}
                aria-label={`保存新建记忆 ${group.label}`}
                onClick={() => {
                  void write({ action: 'item-create', category: group.category, content: createDraft.trim() }).then(() => {
                    setCreatingCategory(null)
                    setCreateDraft('')
                  })
                }}>
                保存
              </button>
              <button type="button" className="text-button" disabled={busy}
                aria-label="取消新建记忆" onClick={() => { setCreatingCategory(null); setCreateDraft('') }}>
                取消
              </button>
            </label>
          </div>
          : null}
        {group.rows.length === 0
          ? <p className="settings-observed-note">这一组还没有记忆。</p>
          : <div className="settings-memory-list">
            {group.rows.map((item) => <div className="settings-memory-item" key={item.memoryId}>
              {editingId === item.memoryId
                ? <label className="settings-inline-input settings-memory-edit">
                  <input type="text" value={editDraft} aria-label={`修改记忆 ${item.memoryId}`}
                    onChange={(event) => setEditDraft(event.currentTarget.value)} />
                  <button type="button" className="text-button" disabled={busy || editDraft.trim() === ''}
                    aria-label="保存记忆修改"
                    onClick={() => { void write({ action: 'item-update', memoryId: item.memoryId, content: editDraft.trim() }).then(() => { setEditingId(null); setEditDraft('') }) }}>
                    保存
                  </button>
                  <button type="button" className="text-button" disabled={busy}
                    aria-label="取消记忆修改" onClick={() => { setEditingId(null); setEditDraft('') }}>
                    取消
                  </button>
                </label>
                : <>
                  <p className="settings-memory-content">{item.content}</p>
                  <div className="settings-observed-row settings-memory-actions">
                    <small>{sourceLine(item)}</small>
                    <button type="button" className="text-button settings-memory-action-btn" disabled={busy}
                      aria-label={`修改记忆 ${item.memoryId}`}
                      onClick={() => { setEditingId(item.memoryId); setEditDraft(item.content) }}>
                      修改
                    </button>
                    {armed === `forget:${item.memoryId}`
                      ? <>
                        <button type="button" className="text-button danger-button settings-memory-action-btn" disabled={busy}
                          aria-label={`确认忘掉记忆 ${item.memoryId}`}
                          onClick={() => { setArmed(null); void write({ action: 'item-remove', memoryId: item.memoryId }) }}>
                          确认忘掉
                        </button>
                        <button type="button" className="text-button settings-memory-action-btn" disabled={busy}
                          aria-label={`取消忘掉记忆 ${item.memoryId}`}
                          onClick={() => setArmed(null)}>
                          取消
                        </button>
                      </>
                      : <button type="button" className="text-button danger-button settings-memory-action-btn" disabled={busy}
                        aria-label={`忘掉记忆 ${item.memoryId}`}
                        onClick={() => setArmed(`forget:${item.memoryId}`)}>
                        忘掉
                      </button>}
                  </div>
                </>}
            </div>)}
          </div>}
      </div>
    </section>)}

    {snapshot.proposals === undefined ? null : <section className="settings-group-block" aria-label="经验建议">
      <h3 className="settings-group-eyebrow">经验建议</h3>
      <div className="settings-grouped-card">
        <div className="settings-grouped-row">
          <span className="settings-row-text">
            <small>从失败步骤总结的改进建议，确认并补充验证记录后可加入长期记忆。</small>
          </span>
        </div>
        {snapshot.proposals === null
          ? <p className="settings-observed-note" role="status">建议列表暂时没加载出来，请稍后重试。</p>
          : snapshot.proposals.length === 0
            ? <p className="settings-observed-note">还没有提案。</p>
            : <div className="settings-memory-list">
              {snapshot.proposals.map((proposal) => <div className="settings-memory-item" key={proposal.proposalId}>
                <p className="settings-memory-content">{proposal.content}</p>
                <div className="settings-observed-row settings-memory-actions">
                  <small>
                    {proposal.status === 'draft' ? '草案' : proposal.status === 'promoted' ? `已晋级${proposal.promotedMemoryId === null ? '' : ` → ${proposal.promotedMemoryId}`}` : '已丢弃'}
                    {` · ${proposal.clusterKey}`}
                    {proposal.regressionEvidenceRef === null ? '' : ` · 回归证据 ${proposal.regressionEvidenceRef}`}
                  </small>
                </div>
                {proposal.status !== 'draft' ? null : <label className="settings-inline-input settings-memory-edit">
                  <input type="text" placeholder="docs/eval/runs/<run>.json" aria-label={`回归证据 ${proposal.proposalId}`}
                    value={evidenceRefs[proposal.proposalId] ?? ''}
                    onChange={(event) => setEvidenceRefs({ ...evidenceRefs, [proposal.proposalId]: event.currentTarget.value })} />
                  <button type="button" className="text-button settings-memory-action-btn" disabled={busy || (evidenceRefs[proposal.proposalId] ?? '').trim() === ''}
                    aria-label={`批准晋级 ${proposal.proposalId}`}
                    onClick={() => { void write({ action: 'proposal-promote', proposalId: proposal.proposalId, regressionEvidenceRef: (evidenceRefs[proposal.proposalId] ?? '').trim() }) }}>
                    批准晋级
                  </button>
                  {armed === `discard:${proposal.proposalId}`
                    ? <>
                      <button type="button" className="text-button danger-button settings-memory-action-btn" disabled={busy}
                        aria-label={`确认丢弃提案 ${proposal.proposalId}`}
                        onClick={() => { setArmed(null); void write({ action: 'proposal-discard', proposalId: proposal.proposalId }) }}>
                        确认丢弃
                      </button>
                      <button type="button" className="text-button settings-memory-action-btn" disabled={busy}
                        aria-label={`取消丢弃提案 ${proposal.proposalId}`}
                        onClick={() => setArmed(null)}>
                        取消
                      </button>
                    </>
                    : <button type="button" className="text-button danger-button settings-memory-action-btn" disabled={busy}
                      aria-label={`丢弃提案 ${proposal.proposalId}`}
                      onClick={() => setArmed(`discard:${proposal.proposalId}`)}>
                      丢弃
                    </button>}
                </label>}
              </div>)}
            </div>}
      </div>
    </section>}

    {notice !== null ? <p className="settings-observed-note" role="alert">{notice}</p> : null}
    <p className="settings-observed-note">每个工作区单独的规则请写在工作区设置里，个人记忆只有你自己可见。</p>
  </section>
}
