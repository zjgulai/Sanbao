import { useEffect, useRef, useState, type ReactNode } from 'react'

import type { DesktopWorkspaceEntry } from '../client/client.js'
import { Button, IconButton } from '../ui/button.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { Icon } from '../ui/icons.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { workspaceGlyph, workspaceTone } from './workspace-appearance.js'

export interface WorkspaceCardProps {
  readonly entry: DesktopWorkspaceEntry
  readonly taskCount?: number
  readonly ruleCount?: number
  readonly canMoveUp?: boolean
  readonly canMoveDown?: boolean
  readonly busy?: boolean
  readonly onEnter: (workspaceId: string) => void
  readonly onManageRules: (workspaceId: string) => void
  readonly onEdit: (entry: DesktopWorkspaceEntry) => void
  readonly onRemove: (entry: DesktopWorkspaceEntry) => void
  readonly onMoveUp?: (workspaceId: string) => void
  readonly onMoveDown?: (workspaceId: string) => void
}

/** WSX-02 (ADR-0587): non-interactive three-section workspace card without nested interactive violations. */
export function WorkspaceCard({
  entry,
  taskCount,
  ruleCount,
  canMoveUp = false,
  canMoveDown = false,
  busy = false,
  onEnter,
  onManageRules,
  onEdit,
  onRemove,
  onMoveUp,
  onMoveDown,
}: WorkspaceCardProps): ReactNode {
  const copy = useDesktopCopy()
  const [menuOpen, setMenuOpen] = useState(false)
  const cardRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!menuOpen) return undefined
    const onPointerDown = (event: PointerEvent): void => {
      if (cardRef.current !== null && !cardRef.current.contains(event.target as Node | null)) {
        setMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isImeComposing(event) && event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const tone = workspaceTone(entry.color)
  const desc = entry.description?.trim() ?? ''
  const shownTaskCount = taskCount ?? entry.sessionCount

  return (
    <article ref={cardRef} className="ws-card" data-workspace-id={entry.workspaceId}>
      <div className="ws-card-head">
        <span
          className="ws-card-badge"
          aria-hidden="true"
          {...(tone === undefined ? {} : { 'data-tone': tone })}
        >
          <Icon name={workspaceGlyph(entry.icon)} size={18} />
        </span>
        <div className="ws-card-identity">
          <strong>{entry.title}</strong>
          <span className="ws-card-path" title={entry.path}>{entry.path}</span>
        </div>
      </div>

      <p className={desc === '' ? 'ws-card-desc is-empty' : 'ws-card-desc'}>
        {desc === '' ? '暂无描述' : desc}
      </p>

      <div className="ws-card-metrics-tnum">
        <span className="tnum">
          {`任务 ${String(shownTaskCount)} 个${ruleCount === undefined ? '' : ` · 规则 ${String(ruleCount)} 条`} · 快照 ${String(entry.sessionCount > 0 ? 1 : 0)}`}
        </span>
        <span className="ws-card-seals" aria-hidden="true">
          <ExpertPortrait expertId="AGT-016" alias="知量" size={20} />
          <ExpertPortrait expertId="AGT-043" alias="律衡" size={20} />
        </span>
      </div>

      <div className="ws-card-actions">
        <Button
          variant="secondary"
          disabled={busy}
          aria-label={`进入工作区 ${entry.title}`}
          onClick={() => onEnter(entry.workspaceId)}
        >
          {copy.workspace.enterWorkspaceButton}
        </Button>
        <IconButton
          icon="more"
          label={`更多操作 ${entry.title}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          disabled={busy}
          onClick={() => setMenuOpen((current) => !current)}
        />
      </div>

      {!menuOpen ? null : (
        <div className="ws-card-menu" role="menu" aria-label={`工作区操作 ${entry.title}`}>
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => { setMenuOpen(false); onEdit(entry) }}
          >
            编辑名称与外观
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => { setMenuOpen(false); onManageRules(entry.workspaceId) }}
          >
            管理规则
          </button>
          {canMoveUp && onMoveUp !== undefined ? (
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => { setMenuOpen(false); onMoveUp(entry.workspaceId) }}
            >
              上移
            </button>
          ) : null}
          {canMoveDown && onMoveDown !== undefined ? (
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => { setMenuOpen(false); onMoveDown(entry.workspaceId) }}
            >
              下移
            </button>
          ) : null}
          <div className="sg-menu-divider" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="is-danger"
            disabled={busy}
            onClick={() => { setMenuOpen(false); onRemove(entry) }}
          >
            移出工作区
          </button>
        </div>
      )}
    </article>
  )
}
