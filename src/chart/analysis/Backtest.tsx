import { live } from '../../market/mode.ts'
import type { Bounds } from '../../market/api.ts'
import { selection } from './selection.ts'
import { useAnalysis } from './useAnalysis.ts'
import { useMemo, useState, type ChangeEvent } from 'react'
import { clock, day, percent, tone, won } from '../../market/format.ts'
import { isIntraday, type Bar, type Interval, type Pricing } from '../../market/series.ts'
import { Button, Input, FormStack, Trend } from '@/ui'
import { FormulaHelp } from '../studies/StudyForm.tsx'
import { formulaError, parseFormula } from '../studies/formula.ts'
import { backtest, strategies, type Fill } from './backtest.ts'
import type { Period } from './stats.ts'
import { Metrics } from './Metrics.tsx'

import { Lab } from './simulation/Lab.tsx'

export type Props = {
  code: string
  pricing: Pricing
  minutePeriod?: Bounds
  active: boolean
  bars: readonly Bar[]
  range: Period
  interval: Interval
  mark: (fills: Fill[]) => void
}
export function Backtest({
  code,
  pricing: { adjusted, unified },
  minutePeriod,
  active,
  bars,
  range,
  interval,
  mark,
}: Props) {
  const [advanced, setAdvanced] = useState(false)
  const [shown, setShown] = useState(0)
  const [rules, setRules] = useState(strategies.RSI)
  const [cost, setCost] = useState('0')
  const error = advanced
    ? ''
    : formulaError(rules.buy) ||
      formulaError(rules.sell) ||
      (!cost || !Number.isFinite(Number(cost)) || Number(cost) < 0 || Number(cost) >= 100
        ? '거래 비용을 0% 이상 100% 미만으로 지정하세요.'
        : '')
  const payload = useMemo(
    () =>
      live && active && !advanced && !error
        ? {
            selection: selection(code, interval, range, { adjusted, unified }, minutePeriod, bars),
            costPercent: Number(cost),
            preview: true,
            buy: parseFormula(rules.buy),
            sell: parseFormula(rules.sell),
          }
        : null,
    [
      active,
      advanced,
      error,
      range,
      code,
      interval,
      cost,
      rules,
      adjusted,
      unified,
      minutePeriod,
      bars,
    ],
  )
  const response = useAnalysis<NonNullable<ReturnType<typeof backtest>>>('backtest', payload)
  const result = useMemo(
    () =>
      advanced
        ? null
        : live
          ? response?.data
          : error || !active
            ? null
            : backtest(bars, range, rules, Number(cost)),
    [active, advanced, response, error, bars, range, rules, cost],
  )
  return (
    <FormStack>
      <div className="row wrap">
        <Button aria-pressed={!advanced} onClick={() => setAdvanced(false)}>
          빠른 계산
        </Button>
        <Button aria-pressed={advanced} onClick={() => setAdvanced(true)}>
          전략 실험실
        </Button>
        <small>자금 관리 · 재무와 수급 · 다종목 · 최적화</small>
      </div>
      <div className="row wrap">
        <b>매매 조건</b>
        {(['RSI', '이동평균'] as const).map((id) => (
          <Button
            key={id}
            aria-pressed={rules === strategies[id]}
            onClick={() => setRules(strategies[id])}
          >
            {id} 예시
          </Button>
        ))}
        <label className="row push">
          편도 비용 (%)
          <Input
            type="number"
            min="0"
            max="99.9999"
            step=".01"
            value={cost}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setCost(e.target.value)}
          />
        </label>
      </div>
      {(['buy', 'sell'] as const).map((side) => (
        <label className="row" key={side}>
          {side === 'buy' ? '매수' : '매도'} 조건
          <Input
            className="flex-input"
            maxLength={300}
            value={rules[side]}
            onChange={(e: ChangeEvent<HTMLInputElement>) =>
              setRules({ ...rules, [side]: e.target.value })
            }
          />
        </label>
      ))}
      <FormulaHelp />
      <div hidden={!advanced}>
        <Lab
          active={advanced && active}
          code={code}
          interval={interval}
          range={range}
          bars={bars}
          minutePeriod={minutePeriod}
          pricing={{ adjusted, unified }}
          mark={mark}
          rules={rules}
          cost={cost}
          apply={(p) => {
            setRules({ buy: p.buy, sell: p.sell })
            setCost(String(p.cost))
          }}
        />
      </div>
      {error && (
        <small role="alert" className="up">
          {error}
        </small>
      )}
      {payload && !response && <small role="status">전략 계산 중…</small>}
      {response?.error && (
        <small role="alert" className="up">
          {response.error}
        </small>
      )}
      {result && (
        <>
          <Metrics
            rows={[
              ['전략 수익률', percent(result.active.profit), tone(result.active.profit)],
              ['단순 보유', percent(result.hold.profit), tone(result.hold.profit)],
              ['전략 최대 낙폭', percent(result.active.drawdown), 'down'],
              ['단순 보유 낙폭', percent(result.hold.drawdown), 'down'],
            ]}
          />
          <div className="analysis-trend">
            <Trend
              label="구간 전략과 단순 보유 비교"
              lines={[
                {
                  values: result.hold.curve,
                  positions: result.hold.positions,
                  color: 'var(--muted)',
                },
                {
                  values: result.active.curve,
                  positions: result.active.positions,
                  color: 'var(--accent)',
                },
              ]}
            />
          </div>
          <div className="row">
            <span style={{ color: 'var(--accent)' }}>전략</span>
            <small>단순 보유</small>
            <Button
              variant="primary"
              className="push"
              disabled={!result.fills.length}
              onClick={() => mark(result.fills)}
            >
              체결 {result.fills.length}건 차트에 표시
            </Button>
          </div>
          <details className="hint" onToggle={(e) => setShown(e.currentTarget.open ? 100 : 0)}>
            <summary>모의 거래 내역 · {result.fills.length}건</summary>
            <div className="fill-list">
              {result.fills.slice(0, shown).map((fill) => (
                <div className="row" key={fill.time}>
                  {day(fill.time)} {isIntraday(interval) && clock(fill.time)}
                  <b className={fill.side === 'buy' ? 'up' : 'down'}>
                    {fill.side === 'buy' ? '매수' : '매도'}
                  </b>
                  <span className="push">{won(fill.price)}</span>
                </div>
              ))}
            </div>
            {shown > 0 && shown < result.fills.length && (
              <Button onClick={() => setShown(shown + 100)}>100건 더 보기</Button>
            )}
          </details>
        </>
      )}
      {!advanced && (
        <small>
          직전 봉 신호에 따라 다음 시가에 전액 매매해요. 두 조건이 동시에 참이면 대기해요. 단순
          보유는 첫 시가에 매수하고 둘 다 마지막 종가로 평가해요. 소수점 수량을 허용하며 입력한 비용
          외 세금·슬리피지는 제외해요.
        </small>
      )}
    </FormStack>
  )
}
