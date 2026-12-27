import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

export interface SegmentedOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly id?: string
  readonly ariaControls?: string
  readonly ariaLabel?: string
}

export interface SegmentedControlProps<T extends string> {
  readonly options: ReadonlyArray<SegmentedOption<T>>
  readonly value: T
  readonly onChange: (value: T) => void
  readonly label: string
  readonly disabled?: boolean
  readonly className?: string
  readonly roleMode?: 'radiogroup' | 'tablist'
}

/** Wave D2 (ADR-0722): physical Sliding Pill segmented control (`r7px` thumb inside `r10px p3px` S3 well).
 *  Measures active option offsetLeft/offsetWidth via useLayoutEffect + ResizeObserver; when unmeasured
 *  (e.g. jsdom width===0), omits `data-sliding-ready` so `.is-selected` falls back cleanly. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  disabled = false,
  className,
  roleMode = 'radiogroup',
}: SegmentedControlProps<T>): ReactNode {
  const groupRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [thumb, setThumb] = useState<{ readonly left: number; readonly width: number }>({ left: 0, width: 0 })

  useLayoutEffect(() => {
    const measure = (): void => {
      const idx = options.findIndex((option) => option.value === value)
      const activeEl = idx >= 0 ? itemRefs.current[idx] : null
      if (activeEl !== null && activeEl !== undefined && activeEl.offsetWidth > 0) {
        const nextLeft = activeEl.offsetLeft
        const nextWidth = activeEl.offsetWidth
        setThumb((prev) => (prev.left === nextLeft && prev.width === nextWidth ? prev : { left: nextLeft, width: nextWidth }))
      } else {
        setThumb((prev) => (prev.width === 0 ? prev : { left: 0, width: 0 }))
      }
    }
    measure()
    if (typeof ResizeObserver === 'undefined' || groupRef.current === null) return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(groupRef.current)
    const idx = options.findIndex((option) => option.value === value)
    const activeEl = idx >= 0 ? itemRefs.current[idx] : null
    if (activeEl !== null && activeEl !== undefined) observer.observe(activeEl)
    return () => observer.disconnect()
  }, [options, value])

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
      itemRefs.current[nextIndex]?.focus()
    }
  }

  const ready = thumb.width > 0
  const itemRole = roleMode === 'tablist' ? 'tab' : 'radio'

  return (
    <div
      ref={groupRef}
      className={className === undefined ? 'sg-segmented' : `sg-segmented ${className}`}
      role={roleMode}
      aria-label={label}
      aria-disabled={disabled || undefined}
      data-sliding-ready={ready ? 'true' : undefined}
    >
      <span
        className="sg-segmented-thumb"
        aria-hidden="true"
        style={ready ? { transform: `translateX(${String(thumb.left)}px)`, width: `${String(thumb.width)}px` } : { width: 0 }}
      />
      {options.map((option, index) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            ref={(node) => { itemRefs.current[index] = node }}
            type="button"
            role={itemRole}
            {...(option.id === undefined ? {} : { id: option.id })}
            {...(option.ariaControls === undefined ? {} : { 'aria-controls': option.ariaControls })}
            {...(option.ariaLabel === undefined ? {} : { 'aria-label': option.ariaLabel })}
            {...(roleMode === 'tablist' ? { 'aria-selected': selected } : { 'aria-checked': selected })}
            disabled={disabled}
            aria-disabled={disabled || undefined}
            tabIndex={selected ? 0 : -1}
            className={`sg-segmented-item${selected ? ' is-selected' : ''}${disabled ? ' ds1-solid-disabled' : ''}`}
            onClick={() => { if (!disabled) onChange(option.value) }}
            onKeyDown={(event) => move(event, index)}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
