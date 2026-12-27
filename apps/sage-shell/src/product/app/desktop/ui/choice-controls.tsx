import { useRef, type ReactNode } from 'react'

import { handleRovingKeyDown } from './atelier-a11y-hooks.js'
import { Icon } from './icons.js'

export {
  SegmentedControl,
  type SegmentedControlProps,
  type SegmentedOption,
} from './segmented-control.js'
export { ChoiceChip, type ChoiceChipProps } from './field-controls.js'

export interface ChoiceChipOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly disabled?: boolean
}

export interface ChoiceChipsProps<T extends string> {
  readonly options: ReadonlyArray<ChoiceChipOption<T>>
  readonly value: T
  readonly onChange: (value: T) => void
  readonly label: string
  readonly disabled?: boolean
  readonly className?: string
  readonly roleMode?: 'radiogroup' | 'group'
}

/** Wave D8 (ADR-0728): roving-tabindex group wrapper for ChoiceChip options (`ArrowLeft/Right/Home/End`). */
export function ChoiceChips<T extends string>({
  options,
  value,
  onChange,
  label,
  disabled = false,
  className,
  roleMode = 'radiogroup',
}: ChoiceChipsProps<T>): ReactNode {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const activeIdx = options.findIndex((option) => option.value === value && !option.disabled)
  const fallbackIdx = options.findIndex((option) => !option.disabled)
  const focusableIdx = activeIdx >= 0 ? activeIdx : fallbackIdx
  const itemRole = roleMode === 'radiogroup' ? 'radio' : 'button'

  return (
    <div role={roleMode} aria-label={label} className={className}>
      {options.map((option, index) => {
        const selected = option.value === value
        const itemDisabled = disabled || option.disabled === true
        return (
          <button
            key={option.value}
            ref={(node) => { itemRefs.current[index] = node }}
            type="button"
            role={itemRole}
            {...(roleMode === 'radiogroup' ? { 'aria-checked': selected } : { 'aria-pressed': selected })}
            disabled={itemDisabled}
            aria-disabled={itemDisabled || undefined}
            tabIndex={index === focusableIdx ? 0 : -1}
            className={`sg-choice-chip${selected ? ' is-selected' : ''}${itemDisabled ? ' ds1-solid-disabled' : ''}`}
            onClick={() => { if (!itemDisabled) onChange(option.value) }}
            onKeyDown={(event) => {
              if (itemDisabled) return
              handleRovingKeyDown(event, index, options.length, (nextIndex) => {
                let candidate = nextIndex
                const step = event.key === 'ArrowLeft' || event.key === 'End' ? -1 : 1
                for (let tries = 0; tries < options.length; tries += 1) {
                  const opt = options[candidate]
                  if (opt !== undefined && opt.disabled !== true) {
                    onChange(opt.value)
                    itemRefs.current[candidate]?.focus()
                    return
                  }
                  candidate = (candidate + step + options.length) % options.length
                }
              }, 'horizontal')
            }}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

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
