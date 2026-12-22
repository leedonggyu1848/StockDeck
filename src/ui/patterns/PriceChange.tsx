import { percent, signed, tone } from '../../market/format.ts'

export function PriceChange({ rate, amount }: { rate: number; amount?: number }) {
  if (amount === undefined) return <span className={tone(rate)}>{percent(rate)}</span>
  return (
    <span className={tone(amount)}>
      {signed(amount)}원 ({percent(rate)})
    </span>
  )
}
