import { useMemo, useState } from 'react'
import { Button, Table } from '@/ui'
import { CsvButton } from './CsvButton.tsx'
import { periodCsv } from './periodExport.ts'
import { day, percent, tone, won } from './format.ts'
import { periodValues, widestGap, type PeriodLine, type PeriodView } from './periodComparison.ts'
import type { Listing } from './catalog.ts'
import { displayRate, PeriodPlot } from './PeriodPlot.tsx'

type Series = { stock: Listing; line: PeriodLine; color: string }
export type PeriodBasis = { code: string; select: (code: string) => void }
type Props = {
  basis: PeriodBasis
  rows: Series[]
  times: number[]
  view: PeriodView
  total: number
}

export function PeriodResults({ rows, times, view, total, basis }: Props) {
  const [cursor, setCursor] = useState<{ index: number | null; pinned: boolean }>({
    index: null,
    pinned: false,
  })
  const index = cursor.index ?? times.length - 1
  const select = (at: number | null, pinned = true) =>
    setCursor((before) =>
      before.index === at && before.pinned === pinned ? before : { index: at, pinned },
    )
  const base = rows.find((r) => r.stock.code === basis.code) ?? rows[0]!
  const lines = useMemo(
    () =>
      rows.map((r) => ({
        ...r,
        id: r.stock.code,
        label: r.stock.name,
        values: periodValues(r.line, view, base.line),
      })),
    [rows, view, base],
  )
  const differences = view === '종목 간 차이'
  const depths = view === '고점 대비'
  const gap = useMemo(() => widestGap(rows.map((r) => r.line)), [rows])
  const active = base.stock
  const worst = base.line.drawdown.worst
  const count = times.length - 1
  const date = day(times[index]!)
  const action = (i: number, name: string) => (
    <Button size="sm" onClick={() => select(i)}>
      {day(times[i]!)} {name}
    </Button>
  )
  return (
    <>
      <div className="row wrap period-subtitle">
        <b>
          {count}거래일 · {rows.length}/{total}종목
        </b>
        <small>
          {depths
            ? '시작일부터 선택일까지의 종가 고점에서 얼마나 내렸는지 보여요. 기준가 변경도 반영해요.'
            : differences
              ? active.name + '의 누적 등락률을 각각 빼요. 종목명을 눌러 기준을 바꿀 수 있어요.'
              : day(times[0]!) + ' 종가에서 출발해요. 종목명을 눌러 기준을 바꿀 수 있어요.'}
        </small>
        <CsvButton
          label="기간 흐름"
          title={
            '그래프의 ' +
            rows.length +
            '종목 전체 거래일을 저장해요. 비교에서 제외한 종목은 빠져요.'
          }
          disabled={false}
          filename={
            'StockDeck-' +
            day(times[count]!) +
            '-' +
            count +
            '일-기간흐름-' +
            rows.length +
            '종목.csv'
          }
          contents={() => periodCsv(rows, active.code)}
        />
      </div>
      <PeriodPlot
        times={times}
        active={active.code}
        title="기간 흐름 날짜"
        lines={lines}
        gap={differences}
        index={index}
        pinned={cursor.pinned}
        select={select}
      />
      <div className="row wrap period-cursor">
        <b>{date}</b>
        <small>{cursor.pinned ? '날짜 고정됨' : '그래프를 누르면 날짜가 고정돼요.'}</small>
        <Button
          size="sm"
          className="push"
          disabled={!cursor.pinned && index === count}
          onClick={() => select(null, false)}
        >
          기준일로
        </Button>
      </div>
      <Table aria-label="거래일별 종목 비교" className="period-table">
        <thead>
          <tr>
            <th scope="col">종목</th>
            <th scope="col" className="period-price">
              종가
            </th>
            <th scope="col" className={!differences && !depths ? 'active' : 'extra'}>
              누적 등락률
            </th>
            <th scope="col" className={differences ? 'active' : 'extra'}>
              기준과 차이
            </th>
            <th scope="col" className={depths ? 'active' : 'extra'}>
              고점 대비
            </th>
            <th scope="col">기간 최대 낙폭</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ stock, color, line }) => {
            const rate = line.changes[index]!
            const diff = rate - base.line.changes[index]!
            const drawdown = line.drawdown.values[index]!
            const price = won(line.bars[index]!.close)
            const episode = line.drawdown.worst
            return (
              <tr key={stock.code}>
                <th scope="row">
                  <Button
                    size="sm"
                    aria-pressed={stock === active}
                    aria-label={stock.name + ' 기준으로 비교'}
                    onClick={() => basis.select(stock.code)}
                    title={stock.name + ' · ' + stock.code}
                  >
                    <i aria-hidden="true" style={{ backgroundColor: color }} />
                    <span>
                      {stock.name}
                      {stock === active && <b>기준</b>}
                      <small>{price}</small>
                    </span>
                  </Button>
                </th>
                <td className="period-price">{price}</td>
                <td className={(!differences && !depths ? 'active ' : 'extra ') + tone(rate)}>
                  {percent(rate)}
                </td>
                <td className={(differences ? 'active ' : 'extra ') + tone(diff)}>
                  {displayRate(diff, true)}
                </td>
                <td className={(depths ? 'active ' : 'extra ') + tone(drawdown)}>
                  {percent(drawdown)}
                </td>
                <td>
                  {episode ? (
                    <Button
                      size="sm"
                      aria-label={
                        stock.name + ' 최대 낙폭 ' + percent(episode.depth) + ' 저점으로 이동'
                      }
                      title={day(times[episode.trough]!) + ' 저점으로 이동'}
                      onClick={() => {
                        basis.select(stock.code)
                        select(episode.trough)
                      }}
                    >
                      {percent(episode.depth)}
                    </Button>
                  ) : (
                    '0.00%'
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </Table>
      <div className="period-story">
        {gap && (
          <div className="row wrap">
            <span>누적 등락률 최대 격차</span>
            <Button size="sm" onClick={() => select(gap.index)}>
              {day(times[gap.index]!)} · {gap.gap.toFixed(2)}%p
            </Button>
            <small>
              {rows[gap.high]!.stock.name} {percent(rows[gap.high]!.line.changes[gap.index]!)} ·{' '}
              {rows[gap.low]!.stock.name} {percent(rows[gap.low]!.line.changes[gap.index]!)}
            </small>
          </div>
        )}
        <div className="row wrap">
          <span>
            {active.name} · {count}일 최대 낙폭 {percent(worst?.depth ?? 0)}
          </span>
          {worst && (
            <>
              {action(worst.peak, '고점')} → {action(worst.trough, '저점')} →{' '}
              {worst.recovered != null ? (
                action(worst.recovered, '회복')
              ) : (
                <small>기준일까지 미회복</small>
              )}
            </>
          )}
        </div>
      </div>
      {rows.some((r) => r.line.rebased.length > 0) && (
        <small>
          등락 기준가 변경 반영 ·{' '}
          {rows
            .filter((r) => r.line.rebased.length > 0)
            .map((r) => r.stock.name + ' ' + r.line.rebased.map((d) => day(d.time)).join(', '))
            .join(' · ')}
        </small>
      )}
    </>
  )
}
