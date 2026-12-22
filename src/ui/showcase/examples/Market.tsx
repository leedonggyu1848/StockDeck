import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { palette } from '@/chart/canvas.ts'
import { geometry } from '@/chart/geometry.ts'
import { calculate } from '@/chart/indicators.ts'
import { standard, type Display } from '@/chart/options.ts'
import { paintChart } from '@/chart/paint.ts'
import { definition } from '@/chart/studies/registry.ts'
import { defaultStudy } from '@/chart/studies/config.ts'
import { listings, samsung, type Listing } from '@/market/catalog.ts'
import { change, number, won } from '@/market/format.ts'
import { getBars } from '@/market/mock.ts'
import type { Interval } from '@/market/series.ts'
import {
  Button,
  Icon,
  IconButton,
  Mark,
  MenuItem,
  Popover,
  PriceChange,
  StockToolbar,
  Table,
  Timeframes,
  Trend,
  useSize,
} from '@/ui'
import '@/ui/showcase/examples/market.css'

const options = ['일', '주', '월'] as const
const chartTypes = ['캔들', '선', '영역'] as const
const ma = defaultStudy(definition('ma'))

function Chart({ stock, select }: { stock: Listing; select: (stock: Listing) => void }) {
  const [interval, setInterval] = useState<Interval>('일')
  const [display, setDisplay] = useState<Display>(standard)
  const bars = getBars(stock, interval)
  const studies = useMemo(() => calculate(bars, [ma], stock, interval), [bars, stock, interval])
  const plot = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const size = useSize(plot)
  // 새 토큰은 DOM에 반영된 뒤에 읽는다. 화면 크기가 그대로여도 색상이 바뀔 수 있다.
  useLayoutEffect(() => {
    if (!canvas.current || !size.width) return
    const count = Math.min(68, Math.max(22, Math.floor((size.width - 70) / 7)))
    const g = geometry(size, bars, studies, { count, offset: 0 }, { interval, display })
    paintChart(canvas.current, g, interval, palette(display))
  })
  const bar = bars.at(-1)!
  const previous = bars.at(-2)!.close
  return (
    <div className="ds-chart">
      <StockToolbar label="예시 종목 검색" stock={stock} onSelect={select}>
        <Timeframes options={options} value={interval} onChange={setInterval} />
        <Popover
          label="차트 유형"
          align="right"
          className="row ds-type push"
          trigger={
            <>
              <Icon name="chart" size={15} />
              {display.type}
              <Icon name="chevron" size={12} />
            </>
          }
        >
          {(close) =>
            chartTypes.map((type) => (
              <MenuItem
                key={type}
                aria-pressed={display.type === type}
                onClick={() => {
                  setDisplay({ ...display, type })
                  close()
                }}
              >
                {type} {display.type === type && <Icon name="check" size={14} />}
              </MenuItem>
            ))
          }
        </Popover>
        <IconButton
          label="차트 격자"
          icon="layout"
          aria-pressed={display.grid}
          onClick={() => setDisplay({ ...display, grid: !display.grid })}
        />
      </StockToolbar>
      <div ref={plot} className="ds-plot">
        <canvas
          ref={canvas}
          role="img"
          aria-label={stock.name + ' ' + interval + '봉 ' + display.type + ' 차트'}
        />
        <div className="ds-quote">
          <div className="row">
            <Mark stock={stock} />
            <b>{stock.name}</b>
            <small>{stock.code}</small>
          </div>
          <div className="row">
            <strong>{won(bar.close)}</strong>
            <PriceChange rate={(bar.close / previous - 1) * 100} />
          </div>
        </div>
      </div>
    </div>
  )
}

const watchlist = listings.slice(0, 5).map((stock) => ({
  stock,
  values: getBars(stock)
    .slice(-30)
    .map((bar) => bar.close),
}))

export default function MarketPreview() {
  const [stock, setStock] = useState(samsung)
  return (
    <div className="ds-market">
      <div className="ds-market-layout">
        <Chart stock={stock} select={setStock} />
        <div className="ds-watchlist">
          <h3 className="row">
            <Icon name="star" size={15} /> 관심 종목
          </h3>
          <Table aria-label="관심 종목">
            <thead>
              <tr>
                <th>종목명</th>
                <th>30일 추이</th>
                <th>현재가</th>
              </tr>
            </thead>
            <tbody>
              {watchlist.map(({ stock: item, values }) => (
                <tr key={item.code}>
                  <td>
                    <Button aria-pressed={stock === item} onClick={() => setStock(item)}>
                      {item.name}
                    </Button>
                  </td>
                  <td>
                    <div className="ds-spark">
                      <Trend
                        label={item.name + ' 최근 30거래일'}
                        lines={[
                          { values, color: values[0]! > item.price ? 'var(--blue)' : 'var(--red)' },
                        ]}
                      />
                    </div>
                  </td>
                  <td>
                    <b>{number(item.price)}</b>
                    <PriceChange rate={change(item)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </div>
    </div>
  )
}
