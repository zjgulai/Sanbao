import { memo, useState, type ReactNode } from 'react'
import { Icon } from '../ui/icons.js'
import type { SessionStreamReasoningBlock } from './session-transport.js'
import {
  resendDesktopSessionEdit,
  saveDesktopSessionEdit,
  verifyDesktopSessionEdit,
  type DesktopSessionEditRecord,
  type DesktopSessionEditSubmission,
  type DesktopSessionEditVersion,
} from './session-edits.js'
import { explainRefusal, recordRefusal } from '../ui/reason-copy.js'
import { MessageFlagBadge } from './session-message-flag.js'

const SUBMISSION_LABEL: Readonly<Record<DesktopSessionEditSubmission, string>> = {
  unsent: '未发送',
  accepted: '已受理',
  effective: '已生效',
  'not-delivered': '未送达',
  unknown: '结果未知',
}

/** T7: one collapsible 思考过程 block (chat-demo's ReasoningRow interaction, simplified):
 *  collapsed shows the label plus the first content line as the preview; expanding reveals the
 *  full streamed reasoning. Live-only — it never becomes part of the durable transcript. */
export const ReasoningDisclosure = memo(function ReasoningDisclosure({ block, running, expanded: controlledExpanded, onToggle }: {
  readonly block: SessionStreamReasoningBlock
  readonly running: boolean
  readonly expanded?: boolean | undefined
  readonly onToggle?: (() => void) | undefined
}): ReactNode {
  const [localExpanded, setLocalExpanded] = useState(false)
  const expanded = controlledExpanded ?? localExpanded
  const toggle = onToggle ?? (() => setLocalExpanded((value) => !value))
  const firstLine = block.text.split('\n').map((line) => line.trim()).find((line) => line !== '') ?? ''
  return <div className="reasoning-block" data-running={running || undefined} data-expanded={expanded || undefined}>
    <button type="button" className="reasoning-toggle" aria-expanded={expanded}
      aria-label={expanded ? '收起思考过程' : '展开思考过程'}
      onClick={toggle}>
      <span className="reasoning-label">思考过程</span>
      {firstLine !== '' ? <span className="reasoning-summary"> · {firstLine}</span> : null}
      <span className="reasoning-chevron" aria-hidden="true"><Icon name={expanded ? 'down' : 'right'} size={14} /></span>
    </button>
    {expanded ? <div className="reasoning-body">{block.text}</div> : null}
  </div>
})

export function stripInjectedUserContext(raw: string): {
  readonly displayUserText: string
  readonly ecHash: string | null
  readonly ecSources: readonly string[]
} {
  // A18 / U1: strip all injected <sage_output_guideline> and <sage_context_bar> blocks anywhere
  // in the message (guideline may follow context bar), while preserving backward compatibility
  // with historical sessions whose EffectiveContext header lived at the start of the message.
  let working = raw
  let hadInjectedTag = false
  let tailEc: RegExpMatchArray | null = null
  working = working.replace(/\n?<sage_output_guideline>[\s\S]*?<\/sage_output_guideline>/giu, () => {
    hadInjectedTag = true
    return ''
  })
  working = working.replace(/\n?<sage_context_bar>([\s\S]*?)<\/sage_context_bar>/giu, (_full, inner: string) => {
    hadInjectedTag = true
    if (tailEc === null) {
      tailEc = inner.trim().match(/^【EffectiveContext sha256:([a-f0-9]{12}) · sources:([^|】]*)(?: \| omitted:[^】]*)?】/u)
    }
    return ''
  })
  working = working.replace(/\n?<sage_([a-z0-9_]+)(?:\s[^>]*)?>[\s\S]*?<\/sage_\1>/giu, () => {
    hadInjectedTag = true
    return ''
  })
  // D95-R3-01: strip truncated/unclosed <sage_*> tail blocks and dangling tag prefixes.
  working = working.replace(/\n?<sage_([a-z0-9_]+)(?:\s[^>]*)?>[\s\S]*$/giu, () => {
    hadInjectedTag = true
    return ''
  })
  working = working.replace(/\n?<sage_[a-z0-9_]*(?:\s[^>]*)?$/giu, () => {
    hadInjectedTag = true
    return ''
  })
  working = working.replace(/<\/?sage_[a-z0-9_]+(?:\s[^>]*)?>/giu, () => {
    hadInjectedTag = true
    return ''
  })
  // D95-R3-01: strip truncated/unclosed 【EffectiveContext... fragments (preserve closed legacy head headers).
  working = working.replace(/\n?【EffectiveContext(?![^】]*】)[\s\S]*$/u, () => {
    hadInjectedTag = true
    return ''
  })
  if (hadInjectedTag) working = working.replace(/\s+$/u, '')
  const current = working.replace(/^(?:\[@preset:[^\]]+\]\s*|\[\/(?:skill|plugin):[^\]]+\]\s*)+/u, '')
  const ecMatch = current.match(/^【EffectiveContext sha256:([a-f0-9]{12}) · sources:([^|】]*)(?: \| omitted:[^】]*)?】\n?/u)
  const afterEc = ecMatch !== null ? current.slice(ecMatch[0].length) : current
  const strippedLines = ecMatch !== null
    ? afterEc.split('\n').filter((line) => !/^【(?:EffectiveContext|已启用扩展技能|岗位专家 Preset|已挂载|工作区规则 |记忆召回|Listing v1\.1 返工归因账本实况|Sage 跨境|Sage 头程|Sage 欧美站点|Sage 1688|Sage Outcome|Sage 五维可靠性自检|Sage Better Harness|Sage Ultra Review|Sage 三视角评审|Sage Dreams|Sage 记忆|Sage Goal|Sage WakerFlow|Sage 七要素业务流|Sage Insights|Sage Magpie|Sage 本地用量|Sage 跨中转站|知识库「)/u.test(line.trim()))
    : []
  const displayUserText = ecMatch === null
    ? (hadInjectedTag ? current : (current !== '' ? current : raw))
    : (strippedLines.join('\n').trim() !== '' ? strippedLines.join('\n').trim() : afterEc.trim())
  const resolvedEc = tailEc ?? ecMatch
  const ecHash = resolvedEc !== null ? resolvedEc[1]! : null
  const ecSources = resolvedEc !== null && resolvedEc[2]!.trim() !== ''
    ? resolvedEc[2]!.trim().split(',').map((item) => item.trim()).filter(Boolean)
    : []
  return { displayUserText, ecHash, ecSources }
}

/** D95-R3-01: sanitize queued follow-up / pending preview text so injected tags never leak. */
export function sanitizeQueuedPreviewText(raw: string): string {
  const cleaned = stripInjectedUserContext(raw).displayUserText
    .replace(/【EffectiveContext[\s\S]*$/u, '')
    .replace(/\s+/gu, ' ')
    .trim()
  return cleaned !== '' ? cleaned : '（排队补充指令）'
}

export const UserMessageItem = memo(function UserMessageItem({
  text,
  messageRef,
  initialRecord = null,
  workspacePath,
  onChanged,
  onViewPositionChange,
  flagged = false,
  flagPending = false,
  onToggleFlag,
}: {
  readonly text: string
  readonly messageRef: string | null
  readonly initialRecord?: DesktopSessionEditRecord | null
  readonly workspacePath?: string
  readonly onChanged?: () => void
  readonly onViewPositionChange?: (messageRef: string, position: number) => void
  /** A2-5: the matter's flag projection says this row is marked; the toggle rides the real write. */
  readonly flagged?: boolean
  readonly flagPending?: boolean
  readonly onToggleFlag?: () => Promise<string>
}): ReactNode {
  const [editing, setEditing] = useState(false)
  const [multilineEdit, setMultilineEdit] = useState(false)
  const [draft, setDraft] = useState(() => stripInjectedUserContext(text).displayUserText)
  const [busy, setBusy] = useState(false)
  const [record, setRecord] = useState<DesktopSessionEditRecord | null>(initialRecord)
  const [latestVersion, setLatestVersion] = useState<DesktopSessionEditVersion | null>(() =>
    initialRecord === null
      ? null
      : initialRecord.versions.find((x) => x.version === initialRecord.activeVersion) ?? initialRecord.versions[initialRecord.versions.length - 1] ?? null)
  // T7: version switching — a projection-only position over the stored history
  // (0 = the durable message, k = edit ledger version k). No kernel branching; the resend/verify
  // acts below still address the ledger's active version.
  const [viewPos, setViewPos] = useState(0)
  const [note, setNote] = useState<{ readonly text: string; readonly receiptId?: string } | null>(null)
  const showNote = (nextText: string, receiptId?: string) => setNote(receiptId === undefined ? { text: nextText } : { text: nextText, receiptId })

  const runSave = async () => {
    if (busy || messageRef === null) return
    const trimmed = draft.trim()
    if (trimmed === '') {
      showNote('编辑内容不能为空。')
      return
    }
    setBusy(true)
    try {
      const outcome = await saveDesktopSessionEdit(messageRef, trimmed)
      if (outcome.kind === 'saved') {
        setRecord(outcome.record)
        const v = outcome.record.versions.find((x) => x.version === outcome.record.activeVersion) ?? outcome.record.versions[outcome.record.versions.length - 1] ?? null
        setLatestVersion(v)
        setEditing(false)
        showNote(`已保存编辑版本 v${String(outcome.record.activeVersion)}（原消息保持不变）。`)
        onChanged?.()
      } else if (outcome.kind === 'unknown') {
        showNote('保存编辑版本未完成（网络或超时）。')
      } else {
        showNote(explainRefusal('保存编辑版本被拒绝', outcome.code))
      }
    } finally {
      setBusy(false)
    }
  }

  const runSaveAndResend = async () => {
    if (busy || messageRef === null) return
    const trimmed = draft.trim()
    if (trimmed === '') {
      showNote('编辑内容不能为空。')
      return
    }
    setBusy(true)
    try {
      const saved = await saveDesktopSessionEdit(messageRef, trimmed)
      if (saved.kind !== 'saved') {
        showNote(saved.kind === 'unknown' ? '保存编辑版本未完成（网络或超时）。' : explainRefusal('保存编辑版本被拒绝', saved.code))
        return
      }
      setRecord(saved.record)
      setEditing(false)
      const resent = await resendDesktopSessionEdit(saved.record.editId, workspacePath)
      if (resent.kind === 'recorded') {
        setLatestVersion(resent.version)
        if (resent.version.submission === 'accepted' || resent.version.submission === 'effective') {
          showNote(`编辑版本 v${String(resent.version.version)} 已保存并重发`, resent.version.requestId)
        } else if (resent.version.submission === 'unknown') {
          recordRefusal('编辑版本重发结果未知', resent.version.code)
          showNote(`编辑版本 v${String(resent.version.version)} 重发结果未知——请先点击「核对重发状态」，切勿直接重发。`)
        } else {
          showNote(`编辑版本 v${String(resent.version.version)} 状态：${SUBMISSION_LABEL[resent.version.submission]}。`)
        }
      } else {
        const v = saved.record.versions.find((x) => x.version === saved.record.activeVersion) ?? saved.record.versions[saved.record.versions.length - 1] ?? null
        setLatestVersion(v)
        showNote(resent.kind === 'unknown' ? '已保存版本，但重发请求结果未知——请先点击「核对重发状态」。' : explainRefusal('重发编辑版本被拒绝', resent.code))
      }
      onChanged?.()
    } finally {
      setBusy(false)
    }
  }

  const runResend = async () => {
    if (busy || record === null) return
    setBusy(true)
    try {
      const outcome = await resendDesktopSessionEdit(record.editId, workspacePath)
      if (outcome.kind === 'recorded') {
        setLatestVersion(outcome.version)
        if (outcome.version.submission === 'accepted' || outcome.version.submission === 'effective') {
          showNote(`编辑版本 v${String(outcome.version.version)} 已重发`, outcome.version.requestId)
        } else if (outcome.version.submission === 'unknown') {
          recordRefusal('编辑版本重发结果未知', outcome.version.code)
          showNote(`编辑版本 v${String(outcome.version.version)} 重发结果未知——请先点击「核对重发状态」，切勿直接重发。`)
        } else {
          showNote(`编辑版本 v${String(outcome.version.version)} 状态：${SUBMISSION_LABEL[outcome.version.submission]}。`)
        }
        onChanged?.()
      } else if (outcome.kind === 'unknown') {
        showNote('重发请求结果未知（网络或超时）——请先点击「核对重发状态」。')
      } else {
        showNote(explainRefusal('重发编辑版本被拒绝', outcome.code))
      }
    } finally {
      setBusy(false)
    }
  }

  const runVerify = async () => {
    if (busy || record === null) return
    setBusy(true)
    try {
      const outcome = await verifyDesktopSessionEdit(record.editId)
      if (outcome.kind === 'checked') {
        setLatestVersion(outcome.version)
        if (outcome.code !== null) recordRefusal('核对编辑版本', outcome.code)
        showNote(`核对完成：版本 v${String(outcome.version.version)} 状态为${SUBMISSION_LABEL[outcome.version.submission]}。`)
        onChanged?.()
      } else if (outcome.kind === 'unknown') {
        showNote('核对未完成（网络或超时）。')
      } else {
        showNote(explainRefusal('核对被拒绝', outcome.code))
      }
    } finally {
      setBusy(false)
    }
  }

  const { displayUserText, ecHash, ecSources } = stripInjectedUserContext(text)
  const memoryRecallCount = ecSources.filter((source) => source.startsWith('memory:') && source !== 'memory:unavailable').length
  const memoryRecallFailed = ecSources.includes('memory:unavailable')

  // F-008 (2026-11-10 audit): accessible names carry a short excerpt of the message, never the request id.
  const excerpt = displayUserText.length > 12 ? `${displayUserText.slice(0, 12)}…` : displayUserText
  // Position 0 is the durable message text; position k shows ledger version k-1. Clamped so a
  // record that shrank (never should, but the projection is not trusted to grow) cannot dangle.
  const versionCount = record === null ? 0 : record.versions.length + 1
  const position = versionCount === 0 ? 0 : Math.min(viewPos, versionCount - 1)
  const viewingVersion = position === 0 || record === null ? null : record.versions[position - 1] ?? null
  const bubbleText = viewingVersion === null ? displayUserText : stripInjectedUserContext(viewingVersion.text).displayUserText
  return <div className="user-message msg-user-pillow" {...(messageRef === null ? {} : { 'data-message-ref': messageRef })}>
    <span>{bubbleText}</span>
    {record !== null && versionCount > 1
      ? <div className="user-message-version-nav" aria-label={`历史版本「${excerpt}」`} data-solid-controls="true">
        <button type="button" className="text-button" aria-label={`上一个版本「${excerpt}」`} disabled={busy || position === 0}
          onClick={() => {
            const nextPos = position - 1
            setViewPos(nextPos)
            if (messageRef !== null) onViewPositionChange?.(messageRef, nextPos)
          }}><Icon name="back" size={14} /></button>
        <span className="control-item-badge">{position === 0 ? '原文' : `v${String(viewingVersion?.version ?? '')}`} {String(position + 1)}/{String(versionCount)}</span>
        <button type="button" className="text-button" aria-label={`下一个版本「${excerpt}」`} disabled={busy || position >= versionCount - 1}
          onClick={() => {
            const nextPos = position + 1
            setViewPos(nextPos)
            if (messageRef !== null) onViewPositionChange?.(messageRef, nextPos)
          }}><Icon name="right" size={14} /></button>
      </div>
      : null}
    {ecHash !== null
      ? <details className="effective-context-chip sage-tech-detail" aria-label="本次参考范围详情" data-context-hash={ecHash}>
        <summary>已载入参考范围（{String(ecSources.length)} 项）</summary>
        <span className="sage-tech-inline" data-tech-detail="true">
          {`有效上下文指纹 ${ecHash}${ecSources.length > 0 ? ` · ${ecSources.slice(0, 3).join(', ')}${ecSources.length > 3 ? '…' : ''}` : ''}`}
        </span>
      </details>
      : null}
    {memoryRecallCount > 0 || memoryRecallFailed
      ? <div className="effective-context-chip" data-memory-recall={memoryRecallFailed ? 'failed' : String(memoryRecallCount)}>
        {memoryRecallFailed ? '记忆召回失败：本机索引不可用' : `本次召回记忆 ${String(memoryRecallCount)} 条`}
      </div>
      : null}
    {(messageRef !== null && (!editing || onToggleFlag !== undefined)) || flagged ? <div className="user-message-actions" data-solid-controls="true">
      {messageRef !== null && !editing
        ? <button type="button" className="text-button" aria-label={`编辑消息「${excerpt}」`} disabled={busy} onClick={() => {
          const initial = stripInjectedUserContext(latestVersion?.text ?? text).displayUserText
          setDraft(initial)
          setMultilineEdit(initial.includes('\n') || initial.length > 80)
          setEditing(true)
        }}>编辑</button>
        : null}
      {messageRef !== null && onToggleFlag !== undefined
        ? <button type="button" className="text-button" data-message-flag={flagged ? 'on' : 'off'}
          data-pending={flagPending ? 'true' : undefined}
          aria-busy={flagPending || undefined}
          aria-label={flagged ? `取消标记消息「${excerpt}」` : `标记消息「${excerpt}」为重要`}
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void onToggleFlag().then((message) => { showNote(message); setBusy(false) }, () => { showNote('标记结果未知——请核对后重试。'); setBusy(false) })
          }}>{flagged ? '取消重要' : '标为重要'}</button>
        : null}
      {flagged ? <MessageFlagBadge pending={flagPending} /> : null}
    </div> : null}
    {editing
      ? <div className="user-message-edit" aria-label={`编辑消息面板「${excerpt}」`} data-multiline-edit={multilineEdit ? 'true' : undefined}>
        {multilineEdit
          ? <textarea
              rows={4}
              aria-label={`编辑消息输入「${excerpt}」`}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          : <input
              type="text"
              aria-label={`编辑消息输入「${excerpt}」`}
              value={draft}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && event.shiftKey) {
                  event.preventDefault()
                  setDraft((cur) => `${cur}\n`)
                  setMultilineEdit(true)
                }
              }}
              onChange={(event) => setDraft(event.target.value)}
            />}
        <button type="button" className="text-button" aria-label="切换多行编辑" aria-pressed={multilineEdit} disabled={busy}
          onClick={() => setMultilineEdit((prev) => !prev)}>{multilineEdit ? '单行' : '多行编辑'}</button>
        <button type="button" className="text-button" aria-label={`保存消息编辑「${excerpt}」`} disabled={busy} onClick={() => { void runSave() }}>保存版本</button>
        <button type="button" className="text-button" aria-label={`保存并重发消息编辑「${excerpt}」`} disabled={busy} onClick={() => { void runSaveAndResend() }}>保存并重发</button>
        <button type="button" className="text-button" aria-label={`取消消息编辑「${excerpt}」`} disabled={busy} onClick={() => setEditing(false)}>取消</button>
      </div>
      : null}
    {record !== null
      ? <div className="user-message-versions" aria-label={`消息编辑版本 ${record.editId}`}>
        <span className="control-item-badge">版本 v{String(latestVersion?.version ?? record.activeVersion)} · {SUBMISSION_LABEL[latestVersion?.submission ?? 'unsent']}</span>
        {latestVersion?.submission !== 'unknown'
          ? <button type="button" className="text-button" aria-label={`重发编辑版本 v${String(record.activeVersion)}`} data-edit-id={record.editId} disabled={busy} onClick={() => { void runResend() }}>重发此版本</button>
          : null}
        <button type="button" className="text-button" aria-label={`核对编辑版本 ${record.editId}`} disabled={busy} onClick={() => { void runVerify() }}>核对重发状态</button>
      </div>
      : null}
    {note !== null
      ? <p className="control-note" role="status">
        {note.text}
        {note.receiptId !== undefined ? <><span className="sage-tech-inline" data-tech-detail="true">{`（回执 ${note.receiptId}）`}</span>。</> : null}
      </p>
      : null}
  </div>
})
