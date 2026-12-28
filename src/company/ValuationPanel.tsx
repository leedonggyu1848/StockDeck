import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Button, Icon } from '@/ui'
import { receiptUrl, type Annual } from '../market/api.ts'
import type { Quote } from '../market/catalog.ts'
import { day } from '../market/format.ts'
import { valuation } from './valuation.ts'
import './valuation.css'

export function ValuationPanel({ annual, quote }: { annual: Annual; quote: Quote }) {
  const [label, setLabel] = useState('')
  const id = useId()
  const detail = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (label) detail.current?.scrollIntoView({ block: 'nearest' })
  }, [label])
  const items = valuation(annual, quote.price)
  const current = items.find((item) => item.label === label)
  return (
    <section className="valuation" aria-label="투자 지표 풀이">
      <div className="valuation-items">
        {items.map((item) => (
          <Button
            key={item.label}
            aria-expanded={item === current}
            aria-controls={id}
            onClick={() => setLabel(item === current ? '' : item.label)}
          >
            <span>
              {item.label}
              <Icon name="chevron" size={12} />
            </span>
            <b>{item.value}</b>
          </Button>
        ))}
      </div>
      <div id={id} aria-live="polite" ref={detail}>
        {current ? (
          <div className="valuation-detail">
            <div>
              <strong>
                <span>{current.name}</span>
                {current.label !== current.name && ' · ' + current.label}
              </strong>
              <strong>{current.value}</strong>
            </div>
            <p>{current.description}</p>
            <b>{current.formula}</b>
            <dl>
              {current.inputs.map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {current.reason && <p>{current.reason}</p>}
            {(label === 'ROE' || label === 'BPS') && !annual.equityBasis && !current.reason && (
              <p>저장된 자료에 계산 내역이 없어요. 아래 공시에서 세부 금액을 확인하세요.</p>
            )}
          </div>
        ) : (
          <small>지표를 누르면 뜻과 계산 근거를 볼 수 있어요.</small>
        )}
      </div>
      <div className="valuation-source">
        <span>{day(quote.time)} 종가</span>
        {/^\d{14}$/.test(annual.receipt) ? (
          <a target="_blank" rel="noopener noreferrer" href={receiptUrl(annual.receipt)}>
            {day(annual.time)} 공시 원문 ↗
          </a>
        ) : (
          <span>{day(annual.time)} 공시</span>
        )}
      </div>
    </section>
  )
}
