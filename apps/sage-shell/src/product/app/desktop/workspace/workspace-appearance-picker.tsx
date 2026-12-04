import { useRef, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { WORKSPACE_ICON, WORKSPACE_TONE } from './workspace-appearance.js'

export interface WorkspaceAppearanceDraft {
  readonly icon: string
  readonly color: string
  readonly description: string
}

export interface WorkspaceAppearancePickerProps {
  readonly value: WorkspaceAppearanceDraft
  readonly onChange: (next: WorkspaceAppearanceDraft) => void
  readonly disabled?: boolean
  readonly showDescription?: boolean
}

const MAX_DESCRIPTION_LENGTH = 500

/** WSX-02 (ADR-0587): shared workspace icon, semantic color dot, and full-width description picker. */
export function WorkspaceAppearancePicker({
  value,
  onChange,
  disabled = false,
  showDescription = true,
}: WorkspaceAppearancePickerProps): ReactNode {
  const latestRef = useRef(value)
  latestRef.current = value

  const update = (patch: Partial<WorkspaceAppearanceDraft>): void => {
    const next = { ...latestRef.current, ...patch }
    latestRef.current = next
    onChange(next)
  }

  return (
    <div className="ws-appearance-picker">
      <div className="ws-appearance-options" role="group" aria-label="工作区图标">
        {Object.entries(WORKSPACE_ICON).map(([label, glyph]) => {
          const active = value.icon === label
          return (
            <button
              key={label}
              type="button"
              className="ws-appearance-option"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => update({ icon: latestRef.current.icon === label ? '' : label })}
            >
              <Icon name={glyph} size={16} />
              <span>{label}</span>
            </button>
          )
        })}
      </div>

      <div className="ws-appearance-options" role="group" aria-label="工作区颜色">
        {Object.entries(WORKSPACE_TONE).map(([label, tone]) => {
          const active = value.color === label
          return (
            <button
              key={label}
              type="button"
              className="ws-appearance-option"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => update({ color: latestRef.current.color === label ? '' : label })}
            >
              <span className="ws-color-dot" data-tone={tone} aria-hidden="true" />
              <span>{label}</span>
            </button>
          )
        })}
      </div>

      {!showDescription ? null : (
        <label>
          <span className="page-note">说明（最多 500 字）</span>
          <textarea
            className="ws-appearance-desc"
            aria-label="工作区描述"
            maxLength={MAX_DESCRIPTION_LENGTH}
            rows={3}
            placeholder="写一句目录说明，方便团队区分站点或店铺用途"
            value={value.description}
            disabled={disabled}
            onChange={(event) => update({ description: event.currentTarget.value })}
          />
          <small className="page-note">{`${String(value.description.length)} / ${String(MAX_DESCRIPTION_LENGTH)}`}</small>
        </label>
      )}
    </div>
  )
}
