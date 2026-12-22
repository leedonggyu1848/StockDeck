import { live } from '../../../market/mode.ts'
import { metrics, totals, type Basis } from '../../../company/indicators.ts'
import { defaults, type Plan, type Settings } from './simulate.ts'
import { tokens } from './research.ts'

export function FormulaGuide({
  plan,
  apply,
  basis,
  setBasis,
}: {
  plan: Plan
  apply: (plan: Plan) => void
  basis: Basis
  setBasis: (basis: Basis) => void
}) {
  return (
    <>
      <div className="row wrap">
        <label>
          손익 기준{' '}
          <select value={basis} onChange={(e) => setBasis(e.target.value as Basis)}>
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
    </>
  )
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

export function ExecutionSettings({
  settings,
  setSettings,
  dividends,
  setDividends,
}: {
  settings: Settings
  setSettings: (settings: Settings) => void
  dividends: string
  setDividends: (dividends: string) => void
}) {
  return (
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
              onChange={(e) => setSettings({ ...settings, [k]: e.target.valueAsNumber })}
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
              onChange={(e) => setSettings({ ...settings, [k]: e.target.checked })}
            />
            {['정수 수량', '공매도 허용', '마지막 종가 청산'][i]}
          </label>
        ))}
        <button onClick={() => setSettings(defaults)}>설정 초기화</button>
      </div>
      <small>
        비중은 순자산에 레버리지를 곱한 금액 기준입니다. 손절·익절·추적 손절과 보유 기간은 종가 확인
        후 다음 시가에 청산합니다. 0은 해당 제한을 끕니다. 지정가는 직전 종가에서 매수는 아래,
        매도는 위로 설정하고 다음 봉까지만 유효합니다. 공매도는 미보유 시 매도 신호로 진입합니다.
        거래량 한도는 봉 전체 거래량 기준이며 호가 한도는 주문당 가정값입니다. 차입 비용은 음수
        현금과 공매도 평가액에 각각 적용합니다. 증거금·반대매매·대주 가능 여부는 모의하지 않습니다.
      </small>
      <label className="field">
        주당 현금배당 · 원주가에서 배당락일마다 한 줄
        <textarea
          placeholder="005930 2025-03-28 360"
          value={dividends}
          onChange={(e) => setDividends(e.target.value)}
        />
      </label>
    </details>
  )
}
