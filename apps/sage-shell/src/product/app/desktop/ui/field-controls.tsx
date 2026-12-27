import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'

import { handleRovingKeyDown } from './atelier-a11y-hooks.js'

interface FieldBase {
  readonly value: string
  readonly onValueChange: (value: string) => void
  readonly invalid?: boolean
}

export type TextFieldProps = FieldBase & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>

/** BR-04: one text input shell. Native input keeps focus, IME, autofill and form semantics. */
export function TextField({ value, onValueChange, invalid = false, className, disabled, ...rest }: TextFieldProps): ReactNode {
  return <input {...rest} value={value} disabled={disabled} aria-disabled={disabled || undefined} aria-invalid={invalid || undefined}
    className={`sg-field${invalid ? ' is-invalid' : ''}${disabled === true ? ' ds1-solid-disabled' : ''}${className === undefined ? '' : ` ${className}`}`}
    onChange={(event) => onValueChange(event.target.value)} />
}

export type TextAreaProps = FieldBase & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>

/** BR-04: the multiline member of the same field family; `rows` is the only size knob. */
export function TextArea({ value, onValueChange, invalid = false, rows = 3, className, disabled, ...rest }: TextAreaProps): ReactNode {
  return <textarea {...rest} rows={rows} value={value} disabled={disabled} aria-disabled={disabled || undefined} aria-invalid={invalid || undefined}
    className={`sg-field sg-field-multiline${invalid ? ' is-invalid' : ''}${disabled === true ? ' ds1-solid-disabled' : ''}${className === undefined ? '' : ` ${className}`}`}
    onChange={(event) => onValueChange(event.target.value)} />
}

export interface SelectOption {
  readonly value: string
  readonly label: string
}

export type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange' | 'children'> & {
  readonly value: string
  readonly onValueChange: (value: string) => void
  readonly options: ReadonlyArray<SelectOption>
  readonly placeholder?: string
  /** Accessible name for the closed control; a visible label can reference the same text. */
  readonly label?: string
}

/** BR-04: a styled native select. The browser owns the menu, keyboard model and screen-reader
 *  announcement; only the closed control is themed. */
export function Select({ value, onValueChange, options, placeholder, label, className, disabled, ...rest }: SelectProps): ReactNode {
  return <select {...rest} {...(label === undefined ? {} : { 'aria-label': label })} value={value} disabled={disabled} aria-disabled={disabled || undefined}
    onChange={(event) => onValueChange(event.target.value)}
    className={`sg-select${disabled === true ? ' ds1-solid-disabled' : ''}${className === undefined ? '' : ` ${className}`}`}>
    {placeholder === undefined ? null : <option value="" disabled>{placeholder}</option>}
    {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>
}

export interface SwitchProps {
  readonly checked: boolean
  readonly onChange?: (checked: boolean) => void
  readonly disabled?: boolean
  /** Accessible name when no visible label is associated. */
  readonly label?: string
}

/** BR-04: a two-state control with switch semantics. Click toggles; the knob only shows state. */
export function Switch({ checked, onChange, disabled = false, label }: SwitchProps): ReactNode {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} aria-disabled={disabled || undefined}
    className={`sg-switch${checked ? ' is-on' : ''}`} onClick={() => onChange?.(!checked)}>
    <span className="sg-switch-knob" aria-hidden="true" />
  </button>
}

export interface ChoiceChipProps {
  readonly label: string
  readonly selected: boolean
  readonly onToggle?: () => void
  readonly role?: 'radio' | 'checkbox'
  readonly disabled?: boolean
  readonly tabIndex?: number
}

/** BR-04: a single-choice or multi-choice chip. The caller states the role; the chip states
 *  the selected value and supports ArrowLeft/ArrowRight/Home/End across enabled sibling chips. */
export function ChoiceChip({ label, selected, onToggle, role = 'checkbox', disabled = false, tabIndex }: ChoiceChipProps): ReactNode {
  return <button type="button" role={role} aria-checked={selected} disabled={disabled} aria-disabled={disabled || undefined}
    {...(tabIndex === undefined ? {} : { tabIndex })}
    className={`sg-choice-chip${selected ? ' is-selected' : ''}${disabled ? ' ds1-solid-disabled' : ''}`}
    onClick={onToggle}
    onKeyDown={(event) => {
      if (disabled) return
      const parent = event.currentTarget.parentElement
      if (parent === null) return
      const siblings = Array.from(parent.querySelectorAll<HTMLButtonElement>('.sg-choice-chip:not(:disabled)'))
      const currentIdx = siblings.indexOf(event.currentTarget)
      if (currentIdx === -1 || siblings.length <= 1) return
      handleRovingKeyDown(event, currentIdx, siblings.length, (nextIdx) => {
        const next = siblings[nextIdx]
        if (next === undefined) return
        next.focus()
        if (role === 'radio') next.click()
      }, 'horizontal')
    }}>{label}</button>
}
