import { useState } from 'react'
import { Dialog, Segmented, Select } from '@/ui'
import type { Listing } from './catalog.ts'
import { comparisonScale, exactAmount, measurement, type Measure } from './comparison.ts'
import { measureGuide, measureOrder } from './measureGuide.ts'
import { day, tone } from './format.ts'

type Scale = ReturnType<typeof comparisonScale>
export function MeasureBar({ scale, index }: { scale: Scale; index: number }) {
  const style = scale.bars[index]
  if (!style) return null
  return (
    <span aria-hidden="true" className={scale.centered ? 'measure-bar signed-bar' : 'measure-bar'}>
      <i style={style} />
    </span>
  )
}

type Props = {
  stocks: Listing[]
  rows: Measure[]
  label: string
  initial: number
  showBars: boolean
  close: () => void
  scopes?: string[]
  common?: number[]
}

export function MeasureFocus({
  stocks,
  rows,
  label,
  initial,
  showBars,
  close,
  scopes,
  common,
}: Props) {
  const [index, setIndex] = useState(initial)
  const [order, setOrder] = useState<'담은 순서' | '큰 값부터'>('담은 순서')
  const row = rows[index]!
  const sorted = measureOrder(row.values, showBars && order === '큰 값부터')
  const scale = comparisonScale(row, common)
  const first = stocks[0]!
  const comparable = showBars && row.values.filter(Number.isFinite).length > 1
  const perHundred = row.unit === 'perHundred'
  const mixed = scopes?.includes('연결') && scopes.includes('별도')
  return (
    <Dialog title="항목별 비교" close={close}>
      <div className="measure-focus">
        <small>
          {day(first.quote!.time)} 기준 · {label}
          {perHundred && ' · 매출 100원당'}
        </small>
        <div className="row wrap">
          <Select
            variant="compact"
            aria-label="비교할 항목"
            value={index}
            onChange={(e) => setIndex(+e.target.value)}
          >
            {rows.map((r, i) => (
              <option key={r.name} value={i}>
                {r.name}
              </option>
            ))}
          </Select>
          {showBars && (
            <Segmented
              label="종목 표시 순서"
              options={['담은 순서', '큰 값부터'] as const}
              value={order}
              onChange={setOrder}
            />
          )}
        </div>
        <p>{measureGuide(row, first.name)}</p>
        {common && comparable && <small>매출 100원당 비교표의 모든 항목과 같은 눈금을 써요.</small>}
        {mixed && (
          <small className="mixed-scope">
            연결과 별도 재무제표가 섞여 있어 정렬과 비교 막대를 숨겼어요.
          </small>
        )}
        <div className="row wrap">
          <b>{row.name}</b>
          {row.note && <small>{row.note}</small>}
          {comparable && scale.centered && <small className="push">가운데 선이 0이에요.</small>}
        </div>
        <ol aria-live="polite" aria-label={row.name + ' 비교'}>
          {sorted.map((i) => {
            const stock = stocks[i]!
            const value = row.values[i]!
            const exact = exactAmount(value, row.unit)
            const text = measurement(value, row.unit)
            return (
              <li key={stock.code}>
                <div className="row wrap">
                  <b>{stock.name}</b>
                  <small>
                    {scopes?.[i] ?? stock.market} · {stock.code}
                  </small>
                  {i === 0 && row.unit === 'difference' && <small>기준</small>}
                  <b className={'push ' + (scale.centered ? tone(value) : '')}>{text}</b>
                </div>
                {comparable && (
                  <div className={scale.centered ? tone(value) : ''}>
                    <MeasureBar scale={scale} index={i} />
                  </div>
                )}
                {exact && exact !== text && <small>{exact}</small>}
              </li>
            )
          })}
        </ol>
        {row.values.some((v) => !Number.isFinite(v)) && (
          <small>자료가 없거나 계산할 수 없는 값은 —로 표시해요.</small>
        )}
      </div>
    </Dialog>
  )
}
