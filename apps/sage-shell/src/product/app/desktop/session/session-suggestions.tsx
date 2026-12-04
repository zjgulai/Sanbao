import { useState, type ReactNode } from 'react'

/**
 * CUX-06 (ADR-0585 §6 #12): follow-up suggestion pills (2–3 seller items, <= 24 chars).
 * Silently stays unmounted when disabled, incomplete, errored, or without a select handler
 * (no dead buttons). Clicking fills the composer draft without overwriting a nonempty draft.
 */

export interface SessionSuggestionsProps {
  readonly items: readonly string[]
  readonly visible?: boolean
  readonly disabledByPreference?: boolean
  readonly incomplete?: boolean
  readonly currentDraft?: string
  readonly onSelectSuggestion?: (text: string) => void
  readonly onDraftPreserved?: (suggestion: string) => void
}

const MAX_SUGGESTION_COUNT = 3
const MAX_SUGGESTION_CHARS = 24

function formatSuggestionChip(raw: string): string {
  const cleaned = raw.replace(/\s+/gu, ' ').trim()
  if (cleaned.length <= MAX_SUGGESTION_CHARS) return cleaned
  return `${cleaned.slice(0, MAX_SUGGESTION_CHARS - 1)}…`
}

export function SessionSuggestions({
  items,
  visible = true,
  disabledByPreference = false,
  incomplete = false,
  currentDraft,
  onSelectSuggestion,
  onDraftPreserved,
}: SessionSuggestionsProps): ReactNode {
  const [preservedNotice, setPreservedNotice] = useState(false)
  if (!visible || disabledByPreference || incomplete || onSelectSuggestion === undefined) return null

  const normalized: string[] = []
  const seen = new Set<string>()
  for (const raw of items) {
    const label = formatSuggestionChip(raw)
    if (label === '' || seen.has(label)) continue
    seen.add(label)
    normalized.push(label)
    if (normalized.length >= MAX_SUGGESTION_COUNT) break
  }
  if (normalized.length === 0) return null

  const handleSelect = (item: string) => {
    if (currentDraft !== undefined && currentDraft.trim() !== '') {
      setPreservedNotice(true)
      onDraftPreserved?.(item)
      return
    }
    setPreservedNotice(false)
    onSelectSuggestion(item)
  }

  return <div className="sage-suggestions-block" data-node-kind="suggestions">
    <div className="sage-suggestions-row" role="group" aria-label="下一步建议">
      {normalized.map((item) => <button key={item} type="button"
        className="sage-suggestion-chip"
        onClick={() => handleSelect(item)}>{item}</button>)}
    </div>
    {preservedNotice
      ? <p className="control-note composer-local-note" role="status">输入框已有草稿内容，未覆盖原有输入。</p>
      : null}
  </div>
}
