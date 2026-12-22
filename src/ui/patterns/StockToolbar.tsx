import { Select } from '../components/Fields.tsx'
import type { ComponentProps, ReactNode } from 'react'
import type { Interval } from '../../market/series.ts'
import { Button } from '../components/Button.tsx'
import { StockSearch } from '../StockSearch.tsx'

type ToolbarProps = ComponentProps<typeof StockSearch> & {
  className?: string
  children?: ReactNode
}

export function StockToolbar({ className = '', children, ...search }: ToolbarProps) {
  return (
    <div className={('stock-toolbar row ' + className).trim()}>
      <StockSearch {...search} />
      {children}
    </div>
  )
}

type PeriodProps = {
  options: readonly Interval[]
  value: Interval
  onChange: (interval: Interval) => void
}

export function Timeframes({ options, value, onChange }: PeriodProps) {
  return (
    <>
      <div className="timeframes row" role="group" aria-label="봉 주기">
        {options.map((interval) => (
          <Button
            key={interval}
            title={interval + '봉'}
            aria-pressed={interval === value}
            onClick={() => onChange(interval)}
          >
            {interval}
          </Button>
        ))}
      </div>
      <Select
        variant="embedded"
        className="interval-picker"
        aria-label="봉 주기"
        value={value}
        onChange={(event) => {
          const choice = options.find((item) => item === event.target.value)
          if (choice) onChange(choice)
        }}
      >
        {options.map((item) => (
          <option key={item} value={item}>
            {item}봉
          </option>
        ))}
      </Select>
    </>
  )
}
