import { useCallback, useRef, useState, type ClipboardEvent, type ReactNode } from 'react'
import { Icon } from '../ui/icons.js'

export const LONG_PASTE_FOLD_THRESHOLD = 1500

export interface FoldedPasteItem {
  readonly id: string
  readonly text: string
  readonly expanded: boolean
}

export function mergeFoldedPastesWithDraft(draft: string, items: readonly FoldedPasteItem[]): string {
  if (items.length === 0) return draft
  const blocks = items.map((item) => item.text).join('\n\n')
  const trimmed = draft.trim()
  return trimmed === '' ? blocks : `${trimmed}\n\n${blocks}`
}

export function useComposerFoldedPastes() {
  const [items, setItems] = useState<readonly FoldedPasteItem[]>([])
  const seqRef = useRef(0)

  const handlePaste = useCallback((event: ClipboardEvent<HTMLTextAreaElement>, adoptFiles: (files: File[]) => void): boolean => {
    const files = [...event.clipboardData.files]
    if (files.length > 0) {
      event.preventDefault()
      adoptFiles(files)
      return true
    }
    const text = event.clipboardData.getData('text/plain')
    if (text.length <= LONG_PASTE_FOLD_THRESHOLD) return false
    event.preventDefault()
    seqRef.current += 1
    const id = `paste-${String(Date.now())}-${String(seqRef.current)}`
    setItems((prev) => [...prev, { id, text, expanded: false }])
    return true
  }, [])

  const toggle = useCallback((id: string) => {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, expanded: !item.expanded } : item)))
  }, [])

  const remove = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const clear = useCallback(() => {
    setItems([])
  }, [])

  return { items, hasItems: items.length > 0, handlePaste, toggle, remove, clear }
}

export function ComposerPasteChips({
  items,
  onToggle,
  onRemove,
}: {
  readonly items: readonly FoldedPasteItem[]
  readonly onToggle: (id: string) => void
  readonly onRemove: (id: string) => void
}): ReactNode {
  if (items.length === 0) return null
  return (
    <div className="composer-paste-strip" aria-label="已折叠粘贴文本">
      {items.map((item) => {
        const countLabel = item.text.length.toLocaleString('en-US')
        const chipLabel = `粘贴文本 · ${countLabel} 字`
        return (
          <div key={item.id} className="composer-paste-item">
            <span className="composer-paste-chip" data-expanded={item.expanded ? 'true' : 'false'}>
              <button
                type="button"
                className="composer-paste-toggle"
                aria-expanded={item.expanded}
                aria-label={`${item.expanded ? '收起' : '展开'}${chipLabel}`}
                onClick={() => onToggle(item.id)}
              >
                <Icon name="file" size={12} />
                <span>{chipLabel}</span>
              </button>
              <button
                type="button"
                className="composer-paste-remove"
                aria-label={`移除${chipLabel}`}
                onClick={() => onRemove(item.id)}
              >
                <Icon name="close" size={12} />
              </button>
            </span>
            {item.expanded ? (
              <pre className="composer-paste-preview" aria-label={`${chipLabel}预览`}>
                {item.text}
              </pre>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

export function ComposerDropOverlay({ active }: { readonly active: boolean }): ReactNode {
  if (!active) return null
  return (
    <div className="composer-drop-overlay" role="status" aria-live="polite">
      释放文件以添加至当前会话
    </div>
  )
}
