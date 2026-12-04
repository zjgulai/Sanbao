import { useEffect, useRef, useState, type ReactNode } from 'react'

import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { Icon } from '../ui/icons.js'

/**
 * X-C14 (ADR-0546 B3): the session header's editable title — click to edit, Enter saves,
 * Esc cancels, 1–60 visible chars. The commit posts `POST /.sage/session/title`; the base's
 * own `session/title` durable event is the single title fact, so the sidebar's matter title
 * (goal) and this session title keep their documented precedence (session.ts:
 * `sessionTitle ?? goal`) without either surface writing the other's home.
 */

/** The one named write — thin wrapper, refusal codes pass through, never invented. */
export async function commitSessionTitle(matterRef: string, title: string): Promise<{ readonly ok: boolean, readonly code: string | null }> {
  try {
    const response = await fetch('/.sage/session/title', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef, title }),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return { ok: false, code: 'session-title-failed' }
    const result: unknown = await response.json()
    if (result === null || typeof result !== 'object' || Array.isArray(result)) return { ok: false, code: 'session-title-failed' }
    const code = typeof (result as Record<string, unknown>).code === 'string' ? (result as Record<string, unknown>).code as string : null
    return { ok: (result as Record<string, unknown>).state === 'renamed', code }
  } catch {
    return { ok: false, code: 'session-title-failed' }
  }
}

export interface SessionTitleEditProps {
  readonly title: string
  readonly matterRef?: string
  readonly onCommit?: (title: string) => Promise<{ readonly ok: boolean, readonly code: string | null }>
  readonly onNote?: (text: string) => void
}

const TITLE_MAX = 60

export function SessionTitleEdit({ title, matterRef, onCommit, onNote }: SessionTitleEditProps): ReactNode {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(title)
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (editing) inputRef.current?.select()
  }, [editing])

  const begin = (): void => {
    if (matterRef === undefined || onCommit === undefined || saving) return
    setDraft(title)
    setEditing(true)
  }

  const cancel = (): void => {
    setDraft(title)
    setEditing(false)
  }

  const commit = async (): Promise<void> => {
    if (matterRef === undefined || onCommit === undefined || saving) return
    const next = draft.trim()
    if (next.length < 1) {
      onNote?.('标题不能为空——没有改动。')
      return
    }
    if (next.length > TITLE_MAX) {
      onNote?.(`标题最长 ${String(TITLE_MAX)} 个字——请缩短后再保存。`)
      return
    }
    if (next === title) {
      setEditing(false)
      return
    }
    setSaving(true)
    const outcome = await onCommit(next)
    setSaving(false)
    if (outcome.ok) {
      setEditing(false)
      onNote?.('标题已保存——侧栏与会话页将随下一次状态读取同步。')
    } else {
      onNote?.(outcome.code === 'session/title-invalid'
        ? '这个标题没有受理（1–60 字，去掉首尾空白后再试）。'
        : '标题保存没有完成——结果未知时请核对后再试，勿重复提交。')
    }
  }

  if (!editing) {
    // No port ⇒ the plain header title, not a dead control (the honest-absence rule).
    if (matterRef === undefined || onCommit === undefined) return <strong>{title}</strong>
    return <button type="button" className="session-title-edit" data-title-editable="true"
      aria-label={`编辑会话标题：${title}`}
      onClick={begin}
      disabled={saving}>
      <strong>{title}</strong>
      <Icon name="settings" size={16} />
    </button>
  }

  return <span className="session-title-editing">
    <input ref={inputRef} type="text" className="session-title-input" value={draft} maxLength={TITLE_MAX + 20}
      aria-label="会话标题"
      onChange={(event) => { setDraft(event.currentTarget.value) }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') { event.preventDefault(); void commit() }
        if (event.key === 'Escape') { event.preventDefault(); cancel() }
      }} />
    <span className="session-title-edit-meta">{String(draft.trim().length)}/{String(TITLE_MAX)}</span>
    <button type="button" className="text-button" aria-label="保存标题" disabled={saving}
      onClick={() => { void commit() }}>保存</button>
    <button type="button" className="text-button" aria-label="取消编辑标题" onClick={cancel}>取消</button>
  </span>
}
