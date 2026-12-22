import { useId, type ReactNode } from 'react'
import { Button } from './Button.tsx'

type Options<T extends string> = {
  label: string
  options: readonly T[]
  value: T
  onChange: (option: T) => void
  renderLabel?: (option: T) => ReactNode
  children?: ReactNode
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  renderLabel,
  disabled,
  children,
}: Options<T> & { disabled?: boolean }) {
  return (
    <div className="dialog-tabs" role="group" aria-label={label}>
      {options.map((option) => (
        <Button
          key={option}
          disabled={disabled}
          aria-pressed={option === value}
          onClick={() => onChange(option)}
        >
          {renderLabel?.(option) ?? option}
        </Button>
      ))}
      {children}
    </div>
  )
}

type TabProps<T extends string> = Options<T> & { className?: string; panelClassName?: string }

export function Tabs<T extends string>({
  label,
  options,
  value,
  onChange,
  renderLabel,
  className = '',
  panelClassName,
  children,
}: TabProps<T>) {
  const id = useId()
  return (
    <>
      <div role="tablist" className={('tab-list ' + className).trim()} aria-label={label}>
        {options.map((option, i) => (
          <Button
            key={option}
            role="tab"
            id={id + '-' + i}
            tabIndex={value === option ? 0 : -1}
            aria-selected={value === option}
            aria-controls={id}
            onClick={() => onChange(option)}
            onKeyDown={(event) => {
              const moves: Record<string, number> = {
                ArrowRight: (i + 1) % options.length,
                ArrowLeft: (i + options.length - 1) % options.length,
                Home: 0,
                End: options.length - 1,
              }
              const next = moves[event.key]
              if (next === undefined || options[next] === undefined) return
              event.preventDefault()
              document.getElementById(id + '-' + next)?.focus()
              onChange(options[next])
            }}
          >
            <span>{renderLabel?.(option) ?? option}</span>
          </Button>
        ))}
      </div>
      <div
        id={id}
        role="tabpanel"
        aria-labelledby={id + '-' + options.indexOf(value)}
        className={panelClassName}
      >
        {children}
      </div>
    </>
  )
}
