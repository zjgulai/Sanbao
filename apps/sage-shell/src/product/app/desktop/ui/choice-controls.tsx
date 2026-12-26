import type { KeyboardEvent, ReactNode } from 'react'

import { Icon } from './icons.js'

export interface CheckboxProps {
  readonly checked: boolean
  readonly onChange?: (checked: boolean) => void
  readonly disabled?: boolean
  readonly label?: ReactNode
  readonly name?: string
}

/** BR-04: a native checkbox under one visual shell. The input keeps the label wiring and
 *  keyboard behaviour; the box only draws the checked tick. */
export function Checkbox({ checked, onChange, disabled = false, label, name }: CheckboxProps): ReactNode {
  return <label className={`sg-checkbox${disabled ? ' is-disabled' : ''}`}>
    <input type="checkbox" name={name} checked={checked} disabled={disabled}
      onChange={(event) => onChange?.(event.target.checked)} />
    <span className="sg-checkbox-box" aria-hidden="true">{checked ? <Icon name="check" size={16} /> : null}</span>
    {label === undefined ? null : <span className="sg-checkbox-label">{label}</span>}
  </label>
}

export interface SegmentedOption<T extends string> {
  readonly value: T
  readonly label: string
}

export interface SegmentedControlProps<T extends string> {
  readonly options: ReadonlyArray<SegmentedOption<T>>
  readonly value: T
  readonly onChange: (value: T) => void
  readonly label: string
  readonly disabled?: boolean
}

/** BR-04: a single-choice segmented control. Radiogroup semantics with roving tabindex and
 *  arrow-key selection; it is not a tab panel. */
export function SegmentedControl<T extends string>({ options, value, onChange, label, disabled = false }: SegmentedControlProps<T>): ReactNode {
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (disabled) return
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const nextIndex = (index + step + options.length) % options.length
    const next = options[nextIndex]
    if (next !== undefined) {
      onChange(next.value)
      const radios = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
      radios?.[nextIndex]?.focus()
    }
  }
  return <div className="sg-segmented" role="radiogroup" aria-label={label} aria-disabled={disabled || undefined}>
    {options.map((option, index) => {
      const selected = option.value === value
      return <button key={option.value} type="button" role="radio" aria-checked={selected}
        disabled={disabled} aria-disabled={disabled || undefined}
        tabIndex={selected ? 0 : -1} className={`sg-segmented-item${selected ? ' is-selected' : ''}${disabled ? ' ds1-solid-disabled' : ''}`}
        onClick={() => { if (!disabled) onChange(option.value) }} onKeyDown={(event) => move(event, index)}>{option.label}</button>
    })}
  </div>
}
