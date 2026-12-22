import { Button, Checkbox, Input, FormStack } from '@/ui'
import { useMemo, useEffect, useRef, useState } from 'react'
import { live, localKey } from '../../../market/mode.ts'
import { listings, findListing, searchStocks } from '../../../market/catalog.ts'
import { currentPeriod } from '../../../market/data.ts'
import type { Basis } from '../../../company/indicators.ts'
import { message } from '../../../market/api.ts'
import type { Props } from '../Backtest.tsx'
import type { OrderRules } from '../backtest.ts'
import { selection } from '../selection.ts'
import { defaults, validate, type Plan } from './simulate.ts'
import { type Job, type Output, type ResearchMessage, type Task } from './research.ts'
import { FormulaGuide, ExecutionSettings } from './LabSettings.tsx'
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
  const [task, setTask] = useState<Task>('단일 종목')
  const [settings, setSettings] = useState(defaults)
  const [basis, setBasis] = useState<Basis>('TTM')
  const [plans, setPlans] = useState(read)
  const [name, setName] = useState('')
  const [codes, setCodes] = useState([code])
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const [train, setTrain] = useState(70)
  const [parameters, setParameters] = useState('20, 25, 30, 35, 40')
  const [dividends, setDividends] = useState('')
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
      setPlans(next)
    } catch {
      notify('브라우저에서 전략을 저장하지 못했습니다.')
    }
  }
  function load(p: Plan) {
    apply(p)
    setSettings(p.settings)
    setName(p.name)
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
          <Button
            key={t}
            aria-pressed={task === t}
            onClick={() => {
              setTask(t)
              setAll(t === '일괄 검사')
            }}
          >
            {t}
          </Button>
        ))}
      </div>
      <FormulaGuide plan={plan} apply={apply} basis={basis} setBasis={setBasis} />
      <ExecutionSettings
        settings={settings}
        setSettings={setSettings}
        dividends={dividends}
        setDividends={setDividends}
      />
      <details open={task === '전략 비교'}>
        <summary>전략 저장과 불러오기 · {plans.length}개</summary>
        <div className="row wrap">
          <Input
            aria-label="전략 이름"
            value={name}
            placeholder="전략 이름"
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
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
          </Button>
        </div>
        {plans.map((p) => (
          <div key={p.name} className="row wrap">
            <b>{p.name}</b>
            <Button className="push" onClick={() => load(p)}>
              불러오기
            </Button>
            <Button onClick={() => update(plans.filter((x) => x !== p))}>삭제</Button>
          </div>
        ))}
        <small>
          조건식, 비용, 자금·체결 설정을 이 브라우저에 저장합니다. 비교 시 손익 기준과 배당 입력은
          공통입니다.
        </small>
      </details>
      {many && (
        <FormStack>
          <label>
            <Checkbox checked={all} onChange={(e) => setAll(e.target.checked)} /> 전체 종목 (
            {listings.length})
          </label>
          {!all && (
            <>
              <div className="row wrap">
                {codes.map((c) => (
                  <Button key={c} onClick={() => setCodes(codes.filter((x) => x !== c))}>
                    {findListing(c)?.name} ×
                  </Button>
                ))}
              </div>
              <div className="row wrap">
                <Input
                  value={query}
                  placeholder="종목명 또는 코드"
                  aria-label="추가 종목"
                  onChange={(e) => setQuery(e.target.value)}
                />
                {searchStocks(query)
                  .filter((x) => !codes.includes(x.code))
                  .slice(0, 4)
                  .map((s) => (
                    <Button
                      key={s.code}
                      onClick={() => {
                        setCodes([...codes, s.code])
                        setQuery('')
                      }}
                    >
                      ＋ {s.name}
                    </Button>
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
        </FormStack>
      )}
      {task === '최적화' && (
        <FormStack>
          <Button onClick={() => apply({ ...plan, buy: 'RSI(14) < PARAM', sell: 'RSI(14) > 70' })}>
            PARAM 예시 적용
          </Button>
          <label className="row">
            PARAM 후보
            <Input
              className="flex-input"
              value={parameters}
              onChange={(e) => setParameters(e.target.value)}
            />
          </label>
          <label className="row">
            학습 비율 (%)
            <Input
              type="number"
              min="1"
              max="99"
              value={train}
              onChange={(e) => setTrain(+e.target.value)}
            />
          </label>
          <small>
            조건식의 PARAM을 후보별로 치환합니다. 앞 구간 수익률 1위만 뒤 구간에서 새 자금으로
            검증합니다. 동률이면 낙폭이 작은 전략을 선택합니다.
          </small>
        </FormStack>
      )}
      <div className="row wrap">
        {busy ? (
          <>
            <span role="status">{busy}</span>
            <Button onClick={cancel}>실행 중단</Button>
          </>
        ) : (
          <Button variant="primary" onClick={run}>
            {task} 실행
          </Button>
        )}
        {notice && <span role="alert">{notice}</span>}
      </div>
      {output && <Results output={output} task={task} code={code} apply={load} mark={mark} />}
    </section>
  )
}
