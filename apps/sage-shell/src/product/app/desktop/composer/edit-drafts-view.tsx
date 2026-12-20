import { useState, type ReactNode } from 'react'
import { sanitizeListingCompliance, scanListingCompliance } from '../../../commerce/overseas-commerce-engine.js'

import {
  prepareDesktopWriteback,
  readDesktopEditDraftDiff,
  undoDesktopEditDraftWriteback,
  updateDesktopEditDraft,
  writebackDesktopEditDraft,
  type DesktopEditDraft,
  type DesktopEditDraftDiff,
  type DesktopEditDraftSlot,
  type DesktopWritebackCard,
} from './edit-drafts.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import type { DesktopCopyCatalog } from '../ui/copy-catalog-en.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { explainRefusal } from '../ui/reason-copy.js'

function draftReplaceActionLabel(copy: DesktopCopyCatalog = DESKTOP_COPY): string {
  return copy.composer.draftReplaceAction ?? DESKTOP_COPY.composer.draftReplaceAction
}

/**
 * The matter edit-draft shelf: one draft, its diff, and the writeback card.
 *
 * The three facts this block exists to keep straight — all of them are the difference between
 * "the file changed" and "Sage says the file changed":
 *
 *   1. A draft is generated *from* a source version. Generating reads and never writes, so a
 *      draft existing never means the shared file moved.
 *   2. A diff is computed by Sage from the two versions it names. It is not Git, and it is
 *      labelled with both versions precisely so it cannot be mistaken for the current file.
 *   3. Writeback is a named action behind its own confirmation. The card says
 *      `effect:'not-yet-happened'`, and until the write port is wired nothing is written at all —
 *      so no button here may say "已回写".
 *
 * `sourceState` on the draft is main's freshness reading against `basedVersion`. `changed` means
 * the source moved on and the prepared card is dead; this block reports that rather than
 * re-reading the new bytes as if they were the old ones.
 */
export function EditDraftsSection({ slot, onChanged, matterSelected = true }: {
  /** False when no matter is selected: the slot is then unavailable by design, which is an
   *  instruction to the user (pick a matter), not a failed read. */
  readonly matterSelected?: boolean
  readonly slot?: DesktopEditDraftSlot
  /** Background refresh — a save or diff answer must not unmount this section. */
  readonly onChanged?: () => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // The working copy lives here while the user types: saving sends it, and a refused save must
  // leave the typed text alone rather than silently reverting to main's copy.
  const [draftText, setDraftText] = useState<Record<string, string>>({})
  const [diff, setDiff] = useState<DesktopEditDraftDiff | null>(null)
  const [card, setCard] = useState<DesktopWritebackCard | null>(null)

  if (slot === undefined) {
    return <section className="edit-drafts-section" aria-label="文件修改草稿">
      <h2>文件修改草稿</h2>
      <p className="workspace-note" role="status">修改草稿尚未读取。这不代表没有草稿。</p>
    </section>
  }
  if (slot.state !== 'read') {
    return <section className="edit-drafts-section" aria-label="文件修改草稿">
      <h2>文件修改草稿</h2>
      <p className="workspace-note" role="status">{matterSelected ? copy.common.unavailableFallback : copy.composer.draftEmptyNoSelection}</p>
    </section>
  }

  const selected = slot.drafts.find((entry) => entry.draftId === selectedId) ?? null

  const save = async (draft: DesktopEditDraft) => {
    if (busy !== null) return
    const text = draftText[draft.draftId] ?? draft.proposedText
    setBusy(`save:${draft.draftId}`); setNote('')
    try {
      const outcome = await updateDesktopEditDraft(draft.draftId, text)
      if (outcome.kind === 'updated') {
        setNote('草稿已保存，原文件还没改动。')
        // Any prepared card belonged to the old bytes.
        setCard(null); setDiff(null)
        onChanged?.()
      } else if (outcome.kind === 'unknown') {
        setNote('保存超时了，先刷新核对再试，不要重复点。')
      } else {
        setNote(explainRefusal('保存草稿没成功', outcome.code, '草稿内容保持原样。'))
      }
    } finally { setBusy(null) }
  }

  const showDiff = async (draft: DesktopEditDraft) => {
    if (busy !== null) return
    setBusy(`diff:${draft.draftId}`); setNote('')
    try {
      const outcome = await readDesktopEditDraftDiff(draft.draftId)
      if (outcome.kind === 'read') {
        setDiff(outcome.diff)
        setNote(outcome.diff.sourceChanged
          ? '原文件又有了新变化，下面的对比仍是按生成草稿时的旧版本算的。'
          : '')
      } else if (outcome.kind === 'unknown') {
        setNote('对比超时了，没有生成对比结果。')
      } else {
        setNote(explainRefusal('读取对比没成功', outcome.code, '暂时无法对比差异。'))
        setDiff(null)
      }
    } finally { setBusy(null) }
  }

  const confirmWriteback = async (draftId: string, confirmationId: string) => {
    if (busy !== null) return
    setBusy(`wb:${draftId}`); setNote('')
    try {
      const outcome = await writebackDesktopEditDraft(draftId, confirmationId)
      if (outcome.kind === 'written') {
        setCard(null)
        setNote(`已写回原文件（记录 ${outcome.receiptRef}）。`)
        onChanged?.()
      } else if (outcome.kind === 'not-ready') {
        setNote(explainRefusal('暂时写不回原文件', outcome.code, '原文件没有改动。'))
      } else if (outcome.kind === 'unknown') {
        setNote('写回超时了，请先刷新查看原文件是否已更新。')
      } else if (outcome.kind === 'refused') {
        setCard(null)
        setNote(writebackRefusalNote(outcome.code, copy))
      }
    } finally { setBusy(null) }
  }

  const undoWriteback = async (draft: DesktopEditDraft) => {
    if (busy !== null) return
    setBusy(`undo:${draft.draftId}`); setNote('')
    try {
      const outcome = await undoDesktopEditDraftWriteback(draft.draftId)
      if (outcome.kind === 'undone') {
        setCard(null)
        setNote(`已撤销写回并恢复备份（记录 ${outcome.receiptRef}）。`)
        onChanged?.()
      } else if (outcome.kind === 'not-ready') {
        setNote(explainRefusal('暂时无法撤销写回', outcome.code, '原文件保持当前状态。'))
      } else if (outcome.kind === 'unknown') {
        setNote('撤销写回超时了，请先刷新核对原文件状态。')
      } else if (outcome.kind === 'refused') {
        setNote(explainRefusal('撤销写回没成功', outcome.code, '原文件没有改动。'))
      }
    } finally { setBusy(null) }
  }

  const prepare = async (draft: DesktopEditDraft) => {
    if (busy !== null) return
    setBusy(`prepare:${draft.draftId}`); setNote('')
    try {
      const outcome = await prepareDesktopWriteback(draft.draftId)
      if (outcome.kind === 'prepared') {
        setCard(outcome.card)
        setNote('已备好写回确认卡，点确认后才会真正修改原文件。')
      } else if (outcome.kind === 'unknown') {
        setNote('准备写回超时了，请重试。')
      } else {
        setNote(explainRefusal('准备写回没成功', outcome.code, '没有生成确认卡。'))
        setCard(null)
      }
    } finally { setBusy(null) }
  }

  return <section className="edit-drafts-section" aria-label="文件修改草稿">
    <h2>文件修改草稿</h2>
    <p className="workspace-note">{copy.composer.draftIntro}</p>
    {slot.drafts.length === 0
      ? <p className="workspace-note" role="status">还没有修改草稿。先从输入区「资料 › 文件夹文件」里引用文件再生成。</p>
      : <ul className="edit-drafts-list" aria-label="修改稿列表">
        {slot.drafts.map((draft) => <li key={draft.draftId} className="edit-draft-row" data-source-state={draft.sourceState}>
          <button type="button" className="text-button" aria-label={`展开修改稿 ${draft.name}`}
            onClick={() => { setSelectedId(draft.draftId === selectedId ? null : draft.draftId); setDiff(null); setCard(null) }}>
            {draft.name}
          </button>
          {draft.path !== draft.name ? <span className="edit-draft-path">{draft.path}</span> : null}
          <span className="edit-draft-state">{draft.sourceState === 'unchanged' ? '源未变更'
            : draft.sourceState === 'changed' ? '源已变更（确认卡将失效）'
              : draft.sourceState === 'not-readable' ? '源读不到'
                : '源状态未核对'}</span>
          {draft.writeback.state === 'written'
            ? <>
                <span className="edit-draft-writeback">已回写</span>
                <span className="edit-draft-snapshot-badge">已留存写前备份</span>
                <button type="button" className="text-button" aria-label={`撤销写回 ${draft.name}`}
                  disabled={busy !== null}
                  onClick={() => { void undoWriteback(draft) }}>
                  {busy === `undo:${draft.draftId}` ? '撤销中…' : '撤销写回'}
                </button>
              </>
            : draft.writeback.state === 'undone'
              ? <span className="edit-draft-writeback">已撤销写回</span>
              : draft.writeback.state === 'prepared'
                ? <span className="edit-draft-writeback">已备卡（未回写）</span>
                : null}
        </li>)}
      </ul>}

    {selected !== null
      ? <div className="edit-draft-detail" aria-label="草稿详情">
        <p className="workspace-note">依据版本 <code>{selected.basedVersion.slice(0, 12)}</code></p>
        <label className="edit-draft-field">草稿内容
          <textarea aria-label="修改稿内容" rows={8}
            value={draftText[selected.draftId] ?? selected.proposedText}
            disabled={busy !== null}
            onChange={(event) => setDraftText((previous) => ({ ...previous, [selected.draftId]: event.target.value }))} />
        </label>
        <div className="edit-draft-actions">
          <button type="button" className="text-button" aria-label="保存修改稿" disabled={busy !== null}
            onClick={() => { void save(selected) }}>
            {busy === `save:${selected.draftId}` ? '保存中…' : '保存草稿'}
          </button>
          <button type="button" className="text-button" aria-label="查看对比" disabled={busy !== null}
            onClick={() => { void showDiff(selected) }}>
            {busy === `diff:${selected.draftId}` ? '对比中…' : '查看改动对比'}
          </button>
          <button type="button" className="text-button" aria-label="准备写回" disabled={busy !== null}
            onClick={() => { void prepare(selected) }}>
            {busy === `prepare:${selected.draftId}` ? '准备中…' : '准备写回'}
          </button>
        </div>
        <div className="edit-draft-compliance-slot">
        {(() => {
          const curText = draftText[selected.draftId] ?? selected.proposedText
          const scan = scanListingCompliance(curText)
          return (scan.riskLevel === 'high' || scan.riskLevel === 'medium')
            ? <div className="workspace-note compliance-warning" data-risk={scan.riskLevel} aria-label="修改稿合规红线预警">
              <span>合规风险提醒：{scan.summary}</span>
              <button type="button" className="text-button" aria-label={draftReplaceActionLabel(copy)}
                onClick={() => {
                  const cleaned = sanitizeListingCompliance(curText)
                  setDraftText((prev) => ({ ...prev, [selected.draftId]: cleaned.sanitizedText }))
                  setNote(`已替换 ${String(cleaned.replacedCount)} 处违规词，当前风险等级：${cleaned.afterRiskLevel.toUpperCase()}。`)
                }}>{draftReplaceActionLabel(copy)}</button>
            </div>
            : null
        })()}
        </div>
      </div>
      : null}

    {diff !== null
      ? <div className="edit-draft-diff" aria-label="Diff 结果">
        <p className="workspace-note">
          依据版本 <code>{diff.basedVersion.slice(0, 12)}</code>
          {' → '}
          {diff.currentVersion === null ? '当前版本读不到' : <code>{diff.currentVersion.slice(0, 12)}</code>}
          {`　+${String(diff.addedLines)} / −${String(diff.removedLines)}`}
          {diff.sourceChanged ? '　（源已变更）' : ''}
        </p>
        <pre className="edit-draft-diff-body">{diff.lines.map((line) => `${line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '} ${line.text}`).join('\n')}
          {diff.truncated ? '\n…（已截断）' : ''}</pre>
      </div>
      : null}

    {card !== null
      ? <div className="edit-draft-writeback-card" aria-label="回写确认卡">
        <strong>回写确认卡</strong>
        <p className="workspace-note">目标：{card.target.matterRef} · {card.target.path}</p>
        <p className="workspace-note">动作：改动共享文件（{card.action}）</p>
        <p className="workspace-note">准备时目标版本 <code>{card.targetVersion.slice(0, 12)}</code>{card.currentVersion === null ? '；当前版本读不到' : ` · 当前版本 ${card.currentVersion.slice(0, 12)}`}</p>
        <p className="workspace-note">影响：+{String(card.impact.addedLines ?? 0)} / −{String(card.impact.removedLines ?? 0)} 行</p>
        <p className="workspace-note">费用影响：{card.costEstimate.state === 'estimated' ? card.costEstimate.label : '无法预估'}</p>
        {/* The card's own word: it exists, the write has not happened. And the port is unwired,
            so there is deliberately no confirm button — a button that can only answer
            `writeback-unavailable` would dress a missing action as a present one. */}
        <p className="workspace-note" role="status">此卡只表示「尚未发生」。点击下方「确认回写源文件」后才执行原子写回。</p>
        <div className="edit-draft-actions">
          <button type="button" className="text-button" aria-label="确认回写源文件" disabled={busy !== null}
            onClick={() => { void confirmWriteback(card.target.draftId, card.confirmationId) }}>
            {busy === `wb:${card.target.draftId}` ? '回写中…' : '确认回写源文件'}
          </button>
          <button type="button" className="text-button" aria-label="取消回写确认卡" disabled={busy !== null}
            onClick={() => setCard(null)}>取消确认</button>
        </div>
      </div>
      : null}

    {note !== '' ? <p className="workspace-note" role="status">{note}</p> : null}
  </section>
}

export function writebackRefusalNote(code: string, copy: DesktopCopyCatalog = DESKTOP_COPY): string {
  if (code === 'listing-compliance-blocked') {
    return copy.composer.draftComplianceBlocked
  }
  return explainRefusal('写回原文件没成功', code, '原文件没有改动。')
}
