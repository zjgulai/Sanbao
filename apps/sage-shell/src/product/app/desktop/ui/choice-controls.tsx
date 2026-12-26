import type { ReactNode } from 'react'

import { Icon } from './icons.js'

export {
  SegmentedControl,
  type SegmentedControlProps,
  type SegmentedOption,
} from './segmented-control.js'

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
