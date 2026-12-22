import { useMemo, useEffect, useRef, useState } from 'react'
import { live, localKey } from '../../../market/mode.ts'
import { listings, findListing, searchStocks } from '../../../market/catalog.ts'
import { currentPeriod } from '../../../market/data.ts'
import { metrics, totals, type Basis } from '../../../company/indicators.ts'
import { message } from '../../../market/api.ts'
import type { Props } from '../Backtest.tsx'
import type { OrderRules } from '../backtest.ts'
import { selection } from '../selection.ts'
import { defaults, validate, type Plan, type Settings } from './simulate.ts'
import { tokens, type Job, type Output, type ResearchMessage, type Task } from './research.ts'
import { Results } from './Results.tsx'
import './lab.css'

const store = localKey('backtest.plans')
function read() {
  try {
    const data = JSON.parse(localStorage.getItem(store) ?? '[]') as Plan[]
    return data.filter((p) => {
      validate(p)
      return [p.name, p.buy, p.sell].every((v) => typeof v === 'string')
    })
  } catch {
    return []
  }
}
const fields: Partial<Record<keyof Settings, string>> = {
  capital: '초기 자금 (원)',
  weight: '회당 진입 (%)',
  exit: '보유분 청산 (%)',
  entries: '최대 진입 횟수',
  leverage: '레버리지 (배)',
  holding: '최대 보유 봉 수',
  stop: '손절 (%)',
  take: '익절 (%)',
  trail: '추적 손절 (%)',
  limit: '지정가 간격 (%)',
  slip: '슬리피지 (%)',
  tax: '매도세 (%)',
  participation: '거래량 한도 (%)',
  depth: '호가 잔량 한도 (주)',
  finance: '연 차입 비용 (%)',
}
type Input = Props & { rules: OrderRules; cost: string; apply: (p: Plan) => void }
export function Lab({
  rules,
  cost,
  apply,
  active,
  code,
  bars,
  pricing,
  minutePeriod,
  range,
  interval,
  mark,
}: Input) {
  const [task, mode] = useState<Task>('단일 종목')
  const [settings, set] = useState(defaults)
  const [basis, choose] = useState<Basis>('TTM')
  const [plans, save] = useState(read)
  const [name, rename] = useState('')
  const [codes, pick] = useState([code])
  const [query, search] = useState('')
  const [all, universe] = useState(false)
  const [train, split] = useState(70)
  const [parameters, grid] = useState('20, 25, 30, 35, 40')
  const [dividends, dividend] = useState('')
  const worker = useRef<Worker | null>(null)
  const many = task === '일괄 검사' || task === '포트폴리오'
  const plan: Plan = {
    ...rules,
    settings,
    name: name.trim() || '현재 조건',
    cost: cost === '' ? Number.NaN : Number(cost),
  }
  const key = JSON.stringify([
    plan,
    task,
    code,
    pricing,
    interval,
    range,
    basis,
    train,
    parameters,
    dividends,
    codes,
    all,
    plans,
  ])
  // 동일 조건으로 되돌아가도 이전 작업의 결과나 진행 상태를 다시 표시하지 않는다.
  const inputs = useMemo(() => ({ key, bars, active }), [key, bars, active])
  const [result, setResult] = useState<{
    inputs: typeof inputs
    notice?: string
    busy?: string
    output?: Output
  }>()
  const { notice, busy, output } = result?.inputs === inputs ? result : {}
  function notify(notice: string) {
    setResult((previous) =>
      previous?.inputs === inputs ? { ...previous, notice } : { inputs, notice },
    )
  }
  function cancel() {
    worker.current?.terminate()
    worker.current = null
    setResult(undefined)
  }
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = null
    },
    [inputs],
  )
  function update(next: Plan[]) {
    try {
      localStorage.setItem(store, JSON.stringify(next))
      save(next)
    } catch {
      notify('브라우저에서 전략을 저장하지 못했습니다.')
    }
  }
  function load(p: Plan) {
    apply(p)
    set(p.settings)
    rename(p.name)
  }
  function run() {
    cancel()
    try {
      if (many && !all && !codes.length) throw Error('종목을 선택하세요.')
      if (task === '전략 비교' && !plans.length) throw Error('비교할 전략을 먼저 저장하세요.')
      const job: Job = {
        code,
        bars,
        pricing,
        interval,
        range,
        task,
        plans: task === '전략 비교' ? [{ ...plan, name: '현재 조건' }, ...plans] : [plan],
        basis,
        parameters,
        train,
        dividends,
        codes: many ? (all ? listings.map((s) => s.code) : codes) : [code],
        bounds: live ? currentPeriod() : undefined,
        selection: live ? selection(code, interval, range, pricing, minutePeriod, bars) : undefined,
      }
      const w = new Worker(new URL('./research.worker.ts', import.meta.url), { type: 'module' })
      worker.current = w
      setResult({ inputs, busy: '전략 계산 중…' })
      w.onmessage = (e: MessageEvent<ResearchMessage>) => {
        if (worker.current !== w) return
        if ('progress' in e.data) {
          setResult({ inputs, busy: e.data.progress })
          return
        }
        cancel()
        if ('error' in e.data) notify(e.data.error)
        else setResult({ inputs, output: e.data.output })
      }
      w.onerror = (e) => {
        if (worker.current === w) {
          cancel()
          notify(e.message || '계산을 완료하지 못했습니다.')
        }
      }
      w.postMessage(job)
    } catch (e) {
      cancel()
      notify(message(e))
    }
  }
  return (
    <section className="lab form-stack">
      <div className="row wrap">
        {(['단일 종목', '전략 비교', '일괄 검사', '포트폴리오', '최적화'] as const).map((t) => (
          <button
            key={t}
            aria-pressed={task === t}
            onClick={() => {
              mode(t)
              universe(t === '일괄 검사')
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="row wrap">
        <label>
          손익 기준{' '}
          <select value={basis} onChange={(e) => choose(e.target.value as Basis)}>
            <option value="TTM">최근 4분기</option>
            {live && <option>분기</option>}
            <option>연간</option>
          </select>
        </label>
        <button
          onClick={() =>
            apply({
              ...plan,
              buy: 'PER < 15 AND ROE > 10 AND SALES_GROWTH > 0',
              sell: 'C < SMA(C, 20)',
            })
          }
        >
          재무 예시
        </button>
        <button
          onClick={() =>
            apply({
              ...plan,
              buy: 'FOREIGN_RATE > LAG(FOREIGN_RATE, 20) AND C > WEEK(SMA(C, 10))',
              sell: 'C < SMA(C, 20)',
            })
          }
        >
          수급·주봉 예시
        </button>
      </div>
      <details>
        <summary>재무·수급 수식과 상위 주기</summary>
        <p>
          DAY(C), WEEK(SMA(C, 10)), MONTH(RSI(14))는 직전 완료 주기의 값입니다. 현재보다 긴 주기에
          OHLCV 수식을 넣으세요. 재무 지표는 공시일 이후, 분봉에서는 전 거래일까지의 일별 자료를
          사용합니다. LAG의 단위는 현재 봉입니다.
        </p>
        <div className="lab-fields">
          {[...tokens].map(([token, k]) => (
            <span key={k}>
              {metrics[k][0]} · {!live && totals.some((t) => t === k) ? '억' : metrics[k][1]}
              <code>{token}</code>
            </span>
          ))}
        </div>
        <small>
          PRICE는 KRX 일봉 종가, C는 선택한 차트 종가입니다. 누적 수급은 제공 이력 시작부터
          합산합니다. 누락된 값에는 신호가 없습니다. 정정 전 원문이 없으면 당시 값을 완전히 복원할
          수 없습니다.
        </small>
      </details>
      <details>
        <summary>
          자금 관리와 체결 설정 · {settings.capital.toLocaleString('ko-KR')}원 · 회당{' '}
          {settings.weight}%
        </summary>
        <div className="lab-fields">
          {Object.entries(fields).map(([k, label]) => (
            <label key={k}>
              {label}
              <input
                type="number"
                min="0"
                step="any"
                value={
                  Number.isNaN(settings[k as keyof Settings])
                    ? ''
                    : Number(settings[k as keyof Settings])
                }
                onChange={(e) => set({ ...settings, [k]: e.target.valueAsNumber })}
              />
            </label>
          ))}
        </div>
        <div className="row wrap">
          {(['integer', 'short', 'liquidate'] as const).map((k, i) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={settings[k]}
                onChange={(e) => set({ ...settings, [k]: e.target.checked })}
              />
              {['정수 수량', '공매도 허용', '마지막 종가 청산'][i]}
            </label>
          ))}
          <button onClick={() => set(defaults)}>설정 초기화</button>
        </div>
        <small>
          비중은 순자산에 레버리지를 곱한 금액 기준입니다. 손절·익절·추적 손절과 보유 기간은 종가
          확인 후 다음 시가에 청산합니다. 0은 해당 제한을 끕니다. 지정가는 직전 종가에서 매수는
          아래, 매도는 위로 설정하고 다음 봉까지만 유효합니다. 공매도는 미보유 시 매도 신호로
          진입합니다. 거래량 한도는 봉 전체 거래량 기준이며 호가 한도는 주문당 가정값입니다. 차입
          비용은 음수 현금과 공매도 평가액에 각각 적용합니다. 증거금·반대매매·대주 가능 여부는
          모의하지 않습니다.
        </small>
        <label className="field">
          주당 현금배당 · 원주가에서 배당락일마다 한 줄
          <textarea
            placeholder="005930 2025-03-28 360"
            value={dividends}
            onChange={(e) => dividend(e.target.value)}
          />
        </label>
      </details>
      <details open={task === '전략 비교'}>
        <summary>전략 저장과 불러오기 · {plans.length}개</summary>
        <div className="row wrap">
          <input
            aria-label="전략 이름"
            value={name}
            placeholder="전략 이름"
            maxLength={60}
            onChange={(e) => rename(e.target.value)}
          />
          <button
            disabled={!name.trim()}
            onClick={() => {
              try {
                validate(plan)
                update([...plans.filter((p) => p.name !== plan.name), plan])
              } catch (e) {
                notify(message(e))
              }
            }}
          >
            {plans.some((p) => p.name === plan.name) ? '전략 덮어쓰기' : '전략 저장'}
          </button>
        </div>
        {plans.map((p) => (
          <div key={p.name} className="row wrap">
            <b>{p.name}</b>
            <button className="push" onClick={() => load(p)}>
              불러오기
            </button>
            <button onClick={() => update(plans.filter((x) => x !== p))}>삭제</button>
          </div>
        ))}
        <small>
          조건식, 비용, 자금·체결 설정을 이 브라우저에 저장합니다. 비교 시 손익 기준과 배당 입력은
          공통입니다.
        </small>
      </details>
      {many && (
        <div className="form-stack">
          <label>
            <input type="checkbox" checked={all} onChange={(e) => universe(e.target.checked)} />{' '}
            전체 종목 ({listings.length})
          </label>
          {!all && (
            <>
              <div className="row wrap">
                {codes.map((c) => (
                  <button key={c} onClick={() => pick(codes.filter((x) => x !== c))}>
                    {findListing(c)?.name} ×
                  </button>
                ))}
              </div>
              <div className="row wrap">
                <input
                  value={query}
                  placeholder="종목명 또는 코드"
                  aria-label="추가 종목"
                  onChange={(e) => search(e.target.value)}
                />
                {searchStocks(query)
                  .filter((x) => !codes.includes(x.code))
                  .slice(0, 4)
                  .map((s) => (
                    <button
                      key={s.code}
                      onClick={() => {
                        pick([...codes, s.code])
                        search('')
                      }}
                    >
                      ＋ {s.name}
                    </button>
                  ))}
              </div>
            </>
          )}
          <small>
            {task === '일괄 검사'
              ? '종목마다 초기 자금으로 독립 실행합니다.'
              : '한 계좌에서 동시에 진입하는 종목에 남은 한도를 균등 배분합니다.'}{' '}
            현재 상장 목록 기준으로 생존 편향이 있을 수 있습니다. 전체 실행은 종목별 데이터 조회가
            발생합니다.
          </small>
        </div>
      )}
      {task === '최적화' && (
        <div className="form-stack">
          <button onClick={() => apply({ ...plan, buy: 'RSI(14) < PARAM', sell: 'RSI(14) > 70' })}>
            PARAM 예시 적용
          </button>
          <label className="row">
            PARAM 후보
            <input
              className="flex-input"
              value={parameters}
              onChange={(e) => grid(e.target.value)}
            />
          </label>
          <label className="row">
            학습 비율 (%)
            <input
              type="number"
              min="1"
              max="99"
              value={train}
              onChange={(e) => split(+e.target.value)}
            />
          </label>
          <small>
            조건식의 PARAM을 후보별로 치환합니다. 앞 구간 수익률 1위만 뒤 구간에서 새 자금으로
            검증합니다. 동률이면 낙폭이 작은 전략을 선택합니다.
          </small>
        </div>
      )}
      <div className="row wrap">
        {busy ? (
          <>
            <span role="status">{busy}</span>
            <button onClick={cancel}>실행 중단</button>
          </>
        ) : (
          <button className="primary" onClick={run}>
            {task} 실행
          </button>
        )}
        {notice && <span role="alert">{notice}</span>}
      </div>
      {output && <Results output={output} task={task} code={code} apply={load} mark={mark} />}
    </section>
  )
}
