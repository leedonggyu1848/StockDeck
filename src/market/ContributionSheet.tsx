import { useMemo, useState } from 'react'
import { Button, Segmented } from '@/ui'
import type { Listing } from './catalog.ts'
import { day, number, tone } from './format.ts'
import {
  contributionFields,
  leaveOut,
  type Contributions,
  type ContributionField,
} from './contributions.ts'
import { averageText, describeWeight, impactText, weightText } from './impactReading.ts'
import { ContributionList } from './ContributionList.tsx'
import { CsvButton } from './CsvButton.tsx'
import { contributionCsv } from './contributionExport.ts'
import './contributions.css'

function Concentration({ data, field }: { data: Contributions; field: ContributionField }) {
  const count = data.rows.length
  const [top, setTop] = useState(5)
  const choices = [1, 5, 10, 30].filter((n) => n < count)
  const limit = choices.includes(top) ? top : 1
  const { weight, removed, remaining } = useMemo(
    () => leaveOut(data, (r) => r.order <= limit),
    [data, limit],
  )
  if (!choices.length) return null
  const next = remaining[field]
  return (
    <section className="weight-test" aria-label="상위 종목 제외 비교">
      <div className="row wrap">
        <b>시총 상위</b>
        <div className="row" role="group" aria-label="제외할 종목 수">
          {choices.map((n) => (
            <Button key={n} aria-pressed={limit === n} size="sm" onClick={() => setTop(n)}>
              {n}개
            </Button>
          ))}
        </div>
        <b>제외 후 {field === '시총 가중' ? '시총 가중 평균' : field}</b>
        <strong className={tone(next)}>{averageText(next, field)}</strong>
      </div>
      <div className="weight-strip" aria-hidden="true">
        <i style={{ width: weight * 100 + '%' }} />
      </div>
      <div className="row wrap">
        <span>
          상위 {limit}개 시총 비중 <b>{weightText(weight)}</b> · 기여도{' '}
          <b className={tone(removed[field])}>{impactText(removed[field])}</b>
        </span>
        <small className="push">
          나머지 {number(count - limit)}종목으로{' '}
          {field === '단순 평균' ? '평균을' : field === '차이' ? '두 평균의 차이를' : '시총 비중을'}{' '}
          다시 계산
        </small>
      </div>
      <details>
        <summary>제외한 종목 보기</summary>
        {data.rows.slice(0, limit).map((r) => (
          <div className="row" key={r.stock.code}>
            <small>{r.order}</small>
            <span>{r.stock.name}</span>
            <span className="push">{weightText(r.weight)}</span>
            <b className={tone(r.impact[field])}>{impactText(r.impact[field])}</b>
          </div>
        ))}
      </details>
    </section>
  )
}

function Coverage({ data }: { data: Contributions }) {
  const reasons = new Map<string, number>()
  for (const { reason } of data.excluded) reasons.set(reason, (reasons.get(reason) ?? 0) + 1)
  return (
    <>
      {!!reasons.size && (
        <details className="weight-omissions">
          <summary>
            계산에서 제외한 {number(data.excluded.length)}종목 ·{' '}
            {[...reasons].map(([reason, count]) => reason + ' ' + number(count)).join(' · ')}
          </summary>
          {data.excluded.map(({ stock, reason }) => (
            <div key={stock.code} className="row wrap">
              <span>
                {stock.name} · {stock.code}
              </span>
              <small className="push">{reason}</small>
            </div>
          ))}
        </details>
      )}
      <small>
        금융위 KRX · StockDeck 자체 계산값으로 공식 지수와 다를 수 있어요. 등락률은 종가와 당일 등락
        기준가로 계산해 반올림 전 값을 써요. 전 거래일 시가총액이 같으면 종목코드 순으로 정렬해요.
      </small>
    </>
  )
}

export default function ContributionSheet({
  data,
  chart,
}: {
  data: Contributions
  chart: (stock: Listing) => void
}) {
  const [field, setField] = useState<ContributionField>('시총 가중')
  const count = data.rows.length
  return (
    <div className="impact">
      <div className="row wrap">
        <b>
          {data.market} · {day(data.time)}
        </b>
        <small>전일 시총 {day(data.base)}</small>
        <span className="push">대상 {number(count)}종목</span>
        <span className="up">상승 {number(data.up)}</span>
        <span>보합 {number(count - data.up - data.down)}</span>
        <span className="down">하락 {number(data.down)}</span>
        <CsvButton
          label="종목별 기여도"
          title="검색과 관계없이 선택한 시장의 모든 기여도와 계산 제외 사유를 저장해요."
          disabled={false}
          filename={'StockDeck-' + data.market + '-기여도-' + day(data.time) + '.csv'}
          contents={() => contributionCsv(data)}
        />
      </div>
      <h3>{describeWeight(data)}</h3>
      <Segmented
        label="기여도 기준"
        options={contributionFields}
        value={field}
        onChange={setField}
        renderLabel={(key) => (
          <>
            <span>{key}</span>
            <strong className={tone(data.totals[key])}>{averageText(data.totals[key], key)}</strong>
          </>
        )}
      />
      <Concentration data={data} field={field} />
      <ContributionList data={data} field={field} chart={chart} />
      <Coverage data={data} />
    </div>
  )
}
