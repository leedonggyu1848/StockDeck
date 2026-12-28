import { useState } from 'react'
import { Button, Segmented, Table } from '@/ui'
import { directions, directionShare, type DirectionChanges } from './directionChanges.ts'
import { day, number, signed, tone } from './format.ts'

type Cell = DirectionChanges['cells'][number]
const endText = (d: Cell['to']) =>
  d === '보합' ? '보합으로 마쳤어요.' : d === '상승' ? '올랐어요.' : '내렸어요.'
const bases = ['행', '열'] as const

function Totals({ data }: { data: DirectionChanges }) {
  const delta = data.entered - data.left
  return (
    <div className="direction-summary">
      <div>
        <b>상승 종목 수</b>
        <strong>
          {number(data.before.상승)} → {number(data.after.상승)}종목
        </strong>
        <b className={tone(delta)}>{signed(delta)}종목</b>
      </div>
      <div>
        <span>
          보합·하락 → 상승 <b className={tone(data.entered)}>{signed(data.entered)}</b>
        </span>
        <span>
          상승 → 보합·하락{' '}
          <b className={tone(-data.left)}>{data.left ? '−' + number(data.left) : '0'}</b>
        </span>
      </div>
    </div>
  )
}

type Props = { data: DirectionChanges; active: Cell; select: (c: Cell) => void }
export function DirectionMatrix({ data, active, select }: Props) {
  const [basis, setBasis] = useState<(typeof bases)[number]>('행')
  const row = basis === '행'
  const first = day(data.base).slice(5),
    last = day(data.time).slice(5)
  const ratio = (c: Cell) => (row ? data.before[c.from] : data.after[c.to])
  const label = (c: Cell) => directionShare(c.count, ratio(c))
  return (
    <>
      <Totals data={data} />
      <div className="row wrap">
        <Segmented
          label="이틀 비교 비율의 분모"
          options={bases}
          renderLabel={(v) => (v === '행' ? first + ' 행 기준' : last + ' 열 기준')}
          value={basis}
          onChange={setBasis}
        />
        <small className="push">
          {row ? '행 합계' : '열 합계'} 대비 비율이에요. 칸을 눌러 종목을 보세요.
        </small>
      </div>
      <Table className="direction-grid" aria-label="전일과 기준일 등락 방향별 종목 수">
        <thead>
          <tr>
            <th scope="col">
              {first}
              <small>전일</small>
            </th>
            {directions.map((to) => (
              <th scope="col" key={to} data-basis={!row && active.to === to}>
                <small>{last}</small>
                {to}
              </th>
            ))}
            <th scope="col">합계</th>
          </tr>
        </thead>
        <tbody>
          {directions.map((from) => (
            <tr key={from}>
              <th scope="row" data-basis={row && from === active.from}>
                {from}
              </th>
              {data.cells
                .filter((c) => c.from === from)
                .map((c) => (
                  <td key={c.to}>
                    <Button
                      aria-label={
                        from + '에서 ' + c.to + ' · ' + number(c.count) + '종목 · ' + label(c)
                      }
                      className={c.to === '상승' ? 'up' : c.to === '하락' ? 'down' : ''}
                      disabled={!c.count}
                      aria-pressed={c === active}
                      onClick={() => select(c)}
                    >
                      <i
                        aria-hidden="true"
                        style={{ opacity: ratio(c) ? (c.count / ratio(c)) * 0.42 : 0 }}
                      />
                      <b>{number(c.count)}</b>
                      <small>{label(c)}</small>
                    </Button>
                  </td>
                ))}
              <td data-basis={row && active.from === from}>{number(data.before[from])}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">합계</th>
            {directions.map((to) => (
              <td data-basis={!row && active.to === to} key={to}>
                {number(data.after[to])}
              </td>
            ))}
            <td>{number(data.rows.length)}</td>
          </tr>
        </tfoot>
      </Table>
      <div role="status" className="direction-reading">
        {row ? first + ' ' + active.from : last + ' ' + active.to} {number(ratio(active))}종목 중{' '}
        <b>
          {number(active.count)}종목({label(active)})
        </b>
        이 {row ? last + '에 ' + endText(active.to) : first + '에 ' + endText(active.from)}
      </div>
    </>
  )
}
