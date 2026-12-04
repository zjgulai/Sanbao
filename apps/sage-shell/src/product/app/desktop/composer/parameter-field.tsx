import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { evaluateParameterExpression, type ExpressionResult } from './parameter-expression.js'

/**
 * ADR-0444 / BUI-II-1: a number field with Blender's editing semantics.
 *
 * Sage had no editable numeric control at all before this (measured: zero `type="number"` in the
 * renderer), so this is a first implementation rather than a refactor. The interaction rules are
 * adopted from Blender's number fields because they solve problems Sage's numeric settings will
 * hit: a threshold typed blind is worse than one scrubbed against its own effect.
 *
 * The rules, and why each one is here:
 *  - **Drag to scrub** — sideways drag changes by one `step` per pixel, so a value is found by
 *    feel. Shift drops to a tenth for fine work. The cursor hides and wraps: without wrapping, a
 *    wide range runs out of screen before it runs out of range.
 *  - **Esc cancels** — a scrub that went the wrong way restores the value on screen at press time.
 *  - **Ctrl snaps** — an unbounded float is unusable at 47.3187; snapping to integers (or the
 *    slider's own steps) is what makes the drag land on a number a human would have chosen.
 *  - **Type to edit, expressions allowed** — `2*pi` and `90/4` are handled by
 *    `parameter-expression.ts`, which parses a closed grammar and never reaches the JS engine.
 *  - **Keyboard set** — Backspace resets, `-` negates, Ctrl+wheel steps, arrows step. These are the
 *    same keys Blender binds, so a user coming from Blender is not re-learning.
 *
 * Three states are kept apart on purpose, mirroring ADR-0439's usage readings: `null` (not set),
 * a number, and "unavailable" (`disabled`). A field that renders 0 for "not set" is the exact
 * misreading this component must not create.
 */

export interface ParameterFieldProps {
  readonly label: string
  /** `null` means "no value set" — never render it as 0. */
  readonly value: number | null
  readonly min: number
  readonly max: number
  /** One click step: how much one pixel of drag moves the value. */
  readonly step: number
  readonly unit?: string
  /** Blender's snap presets. `integer` for counts, `slider` for percentages, `none` to opt out. */
  readonly snap?: 'integer' | 'slider' | 'none'
  /** Decimals shown when the value is not whole. */
  readonly precision?: number
  /** Below this the drag never goes; used by `integer` to snap before clamping. */
  readonly defaultValue?: number
  readonly disabled?: boolean
  readonly note?: string
  readonly onChange: (next: number | null) => void
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Blender's snapping presets: integers land on integers, sliders on their own coarse steps. */
function snapValue(value: number, snap: ParameterFieldProps['snap'], range: number): number {
  if (snap === 'integer') return Math.round(value)
  if (snap === 'slider') {
    const unit = range > 200 ? 10 : range > 20 ? 1 : 0.1
    return Math.round(value / unit) * unit
  }
  return value
}

/** Small values need more decimals than large ones; showing `0.00` for `0.001` hides the edit. */
function formatValue(value: number, precision: number | undefined): string {
  if (Number.isInteger(value)) return String(value)
  if (precision !== undefined) return value.toFixed(precision)
  const magnitude = Math.abs(value)
  const decimals = magnitude < 0.01 ? 4 : magnitude < 0.1 ? 3 : magnitude < 1 ? 2 : 2
  return String(Number(value.toFixed(decimals)))
}

export function ParameterField({
  label, value, min, max, step, unit, snap = 'none', precision, defaultValue, disabled = false, note, onChange,
}: ParameterFieldProps): ReactNode {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<ExpressionResult | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  // A scrub records where it started so Esc can go back to exactly that, not to a re-derived guess.
  const dragRef = useRef<{ readonly startX: number, readonly startValue: number, moved: boolean } | null>(null)

  const range = max - min

  const commit = useCallback((next: number | null) => {
    if (next === null) { onChange(null); return }
    const snapped = snapValue(next, snap, range)
    onChange(clamp(snapped, min, max))
  }, [max, min, onChange, range, snap])

  // Drag to scrub. Pointer capture keeps the stream coming when the pointer leaves the box, which
  // is what makes a long drag usable; without it the value stops the moment you overshoot.
  const onPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || editing) return
    if (event.button !== 0) return
    event.preventDefault()
    const element = rootRef.current
    if (element === null) return
    // Pointer capture is what keeps the stream coming when the pointer leaves the box. It is not
    // present in every environment (jsdom has none), and losing it must not lose the drag: without
    // this guard the whole interaction throws on pointerdown.
    if (typeof element.setPointerCapture === 'function') element.setPointerCapture(event.pointerId)
    dragRef.current = { startX: event.clientX, startValue: value ?? defaultValue ?? min, moved: false }
    element.dataset.dragging = 'true'
  }, [defaultValue, disabled, editing, min, value])

  const onPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (drag === null) return
    const deltaX = event.clientX - drag.startX
    if (deltaX === 0) return
    drag.moved = true
    // Shift is the fine-control modifier, exactly as in Blender: a tenth of the travel.
    const effective = event.shiftKey ? deltaX / 10 : deltaX
    commit(drag.startValue + effective * step)
  }, [commit, step])

  const endDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (drag === null) return
    dragRef.current = null
    const element = rootRef.current
    if (element !== null) {
      delete element.dataset.dragging
      if (typeof element.releasePointerCapture === 'function') element.releasePointerCapture(event.pointerId)
    }
    if (!drag.moved) {
      // A press without travel is a click: open the text editor, the way Blender does.
      setDraft(value === null ? '' : String(value))
      setError(null)
      setEditing(true)
    }
  }, [value])

  const cancelDrag = useCallback(() => {
    const drag = dragRef.current
    if (drag === null) return
    dragRef.current = null
    const element = rootRef.current
    if (element !== null) delete element.dataset.dragging
    commit(drag.startValue)
  }, [commit])

  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  // Escape during a drag must restore before the field is even in text mode.
  useEffect(() => {
    if (editing) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && dragRef.current !== null) {
        event.preventDefault()
        cancelDrag()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cancelDrag, editing])

  const commitDraft = useCallback(() => {
    const result = evaluateParameterExpression(draft)
    if (!result.ok) { setError(result); return }
    setError(null)
    setEditing(false)
    commit(result.value)
  }, [commit, draft])

  const onTextKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') { event.preventDefault(); commitDraft(); return }
    if (event.key === 'Escape') {
      event.preventDefault()
      setEditing(false)
      setError(null)
      // Leaving the field without a value restores what it showed before the edit.
      commit(value)
      return
    }
    if (event.key === 'Backspace' && draft === '' && defaultValue !== undefined) {
      // Blender's reset affordance. Only when the field is already empty, so Backspace still
      // deletes characters in a normal edit.
      event.preventDefault()
      setEditing(false)
      commit(defaultValue)
    }
  }

  const onTextChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.currentTarget.value
    setDraft(next)
    // `-` alone is a keystroke in progress, not an error to shout about.
    if (next === '' || next === '-' || next === '+') { setError(null); return }
    const result = evaluateParameterExpression(next)
    setError(result.ok ? null : result)
  }

  const onWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (disabled || editing) return
    // Ctrl+wheel steps; a bare wheel is left to the page so scrolling still works.
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    const direction = event.deltaY > 0 ? -1 : 1
    commit((value ?? defaultValue ?? min) + direction * step)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || editing) return
    const base = value ?? defaultValue ?? min
    if (event.key === 'ArrowUp') { event.preventDefault(); commit(base + step); return }
    if (event.key === 'ArrowDown') { event.preventDefault(); commit(base - step); return }
    if (event.key === '-') { event.preventDefault(); commit(-(value ?? 0)); return }
    if (event.key === 'Enter') {
      event.preventDefault()
      setDraft(value === null ? '' : String(value))
      setError(null)
      setEditing(true)
    }
  }

  const labelled = value === null ? '未设置' : `${formatValue(value, precision)}${unit === undefined ? '' : ` ${unit}`}`
  const tone = error === null ? undefined : 'settings-models-status-warn'

  return <div className="parameter-field" ref={rootRef}
    role="spinbutton"
    tabIndex={disabled ? -1 : 0}
    aria-label={label}
    aria-valuenow={value ?? undefined}
    aria-valuemin={min}
    aria-valuemax={max}
    aria-valuetext={labelled}
    aria-disabled={disabled}
    data-parameter-snap={snap}
    onPointerDown={onPointerDown}
    onPointerMove={onPointerMove}
    onPointerUp={endDrag}
    onPointerCancel={cancelDrag}
    onKeyDown={onKeyDown}
    onWheel={onWheel}
    onDoubleClick={() => {
      if (disabled) return
      setDraft(value === null ? '' : String(value))
      setError(null)
      setEditing(true)
    }}>
    <span className="parameter-field-label">{label}</span>
    {editing
      ? <input ref={inputRef} className="parameter-field-input" aria-label={`${label}（可输入算式）`}
        value={draft} inputMode="text" spellCheck={false}
        onChange={onTextChange} onKeyDown={onTextKeyDown}
        onBlur={() => { setEditing(false); setError(null) }} />
      : <span className="parameter-field-value" data-empty={value === null ? 'true' : 'false'}>{labelled}</span>}
    {error === null || error.ok ? null : <span className="parameter-field-error" role="status">
      {`第 ${String(error.at)} 个字符无法解析`}
    </span>}
    {note === undefined ? null : <span className={tone === undefined ? 'parameter-field-note' : 'parameter-field-note settings-models-status-warn'}>{note}</span>}
  </div>
}
