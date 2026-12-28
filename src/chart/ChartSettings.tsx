import { hasToss } from '../market/data.ts'
import { live } from '../market/mode.ts'
import { useState } from 'react'
import { day } from '../market/format.ts'
import { isIntraday, resolvePriceBasis, type Bar } from '../market/series.ts'
import {
  Button,
  Checkbox,
  Input,
  Select,
  Form,
  FormActions,
  Segmented,
  Dialog,
  Presets,
} from '@/ui'
import { findListing } from '../market/catalog.ts'
import { isRecord } from '../validation.ts'
import { palette } from './canvas.ts'
import { defaultDisplay, restoreChart, type ChartState } from './model.ts'
import {
  priceOptions,
  selectPricing,
  scales,
  comparisonScaleNote,
  chartTypes,
  type Display,
} from './options.ts'

type SettingsProps = {
  chart: ChartState
  comparing: boolean
  save: (display: Display) => void
  close: () => void
}
export function ChartSettings({ chart, comparing, save, close }: SettingsProps) {
  const [draft, setDraft] = useState(chart.display)
  const p = palette()
  const krx = resolvePriceBasis(chart.interval, draft) === 'krx-raw'
  return (
    <Dialog title="차트 설정" close={close}>
      <Form
        onSubmit={(e) => {
          e.preventDefault()
          save(draft)
          close()
        }}
      >
        <div className="field">
          차트 유형
          <Segmented
            label="차트 유형"
            options={chartTypes}
            value={draft.type}
            onChange={(type) => setDraft({ ...draft, type })}
          />
        </div>
        <div className="field">
          가격 축
          <Segmented
            label="가격 축"
            options={scales}
            value={comparing ? '백분율' : draft.scale}
            disabled={comparing}
            onChange={(scale) => setDraft({ ...draft, scale })}
          />
          {comparing && <small>{comparisonScaleNote(draft.scale)}</small>}
        </div>
        {live && hasToss && (
          <>
            {!isIntraday(chart.interval) && (
              <div className="field">
                시세 출처
                <Segmented
                  label="시세 출처"
                  options={['토스 통합', '공공데이터 KRX'] as const}
                  value={krx ? '공공데이터 KRX' : '토스 통합'}
                  onChange={(next) =>
                    setDraft(
                      selectPricing(
                        draft,
                        next === '공공데이터 KRX'
                          ? 'krx-raw'
                          : draft.adjusted
                            ? 'toss-adjusted'
                            : 'toss-raw',
                      ),
                    )
                  }
                />
              </div>
            )}
            <Select
              label="시세 기준"
              disabled={krx}
              value={draft.adjusted ? 'toss-adjusted' : 'toss-raw'}
              onChange={(e) => {
                const option = priceOptions.find(({ basis }) => basis === e.target.value)
                if (option) setDraft(selectPricing(draft, option.basis))
              }}
            >
              {priceOptions.map(({ basis, label }) => (
                <option key={basis} value={basis}>
                  {label}
                </option>
              ))}
            </Select>
            {isIntraday(chart.interval) && <small>분봉은 토스 통합 시세를 사용해요.</small>}
          </>
        )}
        {live && krx && (
          <small>
            공공데이터포털에서 받은 KRX 원주가예요. 주식 분할 전 가격을 보정하지 않아요. 토스 통합
            시세와 기준일·가격이 다를 수 있어요.
          </small>
        )}
        {!live && (
          <label className="field">
            분할·배당 반영 수정주가
            <Checkbox
              checked={draft.adjusted}
              onChange={(e) => setDraft({ ...draft, adjusted: e.target.checked })}
            />
          </label>
        )}
        <small>
          백분율 축은 보이는 첫 봉의 종가를 기준으로 등락률을 표시해요. 하이킨 아시에서는 합성
          시세와 그에 따른 지표가 표시돼요.
        </small>
        <hr />
        <div className="row wrap">
          {(
            [
              ['background', '배경', p.panel],
              ['rising', '상승', p.red],
              ['falling', '하락', p.blue],
            ] as const
          ).map(([key, title, color]) => (
            <label className="row" key={key}>
              {title}
              <Input
                type="color"
                value={draft[key] || color}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
          <Button
            className="push"
            onClick={() => setDraft({ ...draft, background: '', rising: '', falling: '' })}
          >
            테마 색상
          </Button>
        </div>
        <div className="row wrap">
          {(
            [
              ['grid', '격자'],
              ['axis', '가격·시간 축'],
              ['lastPrice', '마지막 종가선'],
            ] as const
          ).map(([key, title]) => (
            <label className="row" key={key}>
              <Checkbox
                checked={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
              />
              {title}
            </label>
          ))}
        </div>
        <FormActions>
          <Button onClick={() => setDraft({ ...defaultDisplay(chart.stock), unified: undefined })}>
            기본값
          </Button>
          <Button onClick={close}>취소</Button>
          <Button variant="primary" type="submit">
            적용
          </Button>
        </FormActions>
      </Form>
    </Dialog>
  )
}
export const isoDay = (time: number) => day(time).replaceAll('.', '-')
type DateProps = {
  bars: readonly Bar[]
  time: number
  jump: (time: number) => void
  close: () => void
}
export function JumpDate({ bars, time, jump, close }: DateProps) {
  const [value, setValue] = useState(isoDay(time))
  const min = isoDay(bars.at(0)?.time ?? 0),
    max = isoDay(bars.at(-1)?.time ?? 0)
  return (
    <Dialog title="날짜로 이동" close={close}>
      <Form
        onSubmit={(e) => {
          e.preventDefault()
          jump(Date.parse(value))
          close()
        }}
      >
        <Input
          label="이동할 날짜"
          type="date"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          min={min}
          max={max}
          required
        />
        <small>
          {min} ~ {max} 구간에서 선택하세요. 해당 날짜에 봉이 없으면 다음 봉으로 이동해요.
        </small>
        <FormActions>
          <Button variant="primary" type="submit">
            이동
          </Button>
        </FormActions>
      </Form>
    </Dialog>
  )
}

function readChart(data: unknown) {
  if (!isRecord(data) || !isRecord(data.stock)) return null
  const stock = findListing(data.stock.code)
  return stock ? restoreChart(data, stock) : null
}

export function SavedCharts({
  chart,
  load,
  close,
}: {
  chart: ChartState
  load: (s: ChartState) => void
  close: () => void
}) {
  return (
    <Dialog title="저장한 차트" close={close}>
      <Presets
        storageKey="orbit.charts"
        current={chart}
        decode={readChart}
        label="차트"
        apply={(s) => {
          load(s)
          close()
        }}
      />
    </Dialog>
  )
}
