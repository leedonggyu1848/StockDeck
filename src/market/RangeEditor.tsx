import { useMemo, useState } from 'react'
import { Button, IconButton, Input, Select } from '@/ui'
import { oneOf } from '../validation.ts'
import { comparisons } from './activity.ts'
import type { Listing } from './catalog.ts'
import type { MarketContext } from './context.ts'
import { day, number } from './format.ts'
import { measureGuide } from './measureGuide.ts'
import { HistoryGap, Notice } from './Notice.tsx'
import {
  applyRanges,
  dailyFields,
  limitText,
  needsHistory,
  numericUnit,
  rangeText,
  readLimits,
  type NumericField,
  type NumericRange,
} from './numericFilters.ts'
import { rangeDistribution } from './rangeDistribution.ts'
import { RangePresets } from './RangePresets.tsx'
import { RangeHistogram } from './RangeHistogram.tsx'
import type { Market } from './rankings.ts'
import type { Resource } from './resource.ts'
import { listRows, type ListOptions } from './stockList.ts'
import { useResource } from './useData.ts'
import './rangeEditor.css'

export type RangeEditorProps = {
  time: number
  market: Market
  stocks: readonly Listing[]
  options: ListOptions
  codes: ReadonlySet<string>
  source: Resource<MarketContext>
  apply: (ranges: NumericRange[]) => void
  close: () => void
}

type Draft = { field: NumericField; lower: string; upper: string; exclusive: boolean }
const draftOf = (range: NumericRange): Draft => ({
  field: range.field,
  lower: limitText(range.min),
  upper: limitText(range.max),
  exclusive: range.exclusive,
})
function guide(field: NumericField) {
  const unit = field.endsWith('등락률') ? 'change' : field.endsWith('배수') ? 'multiple' : 'amount'
  return measureGuide({ name: field, unit }, '')
}
function format(n: number) {
  if (!Number.isFinite(n)) return '—'
  if (n !== 0 && Math.abs(n) < 0.005)
    return n.toLocaleString('ko-KR', { maximumSignificantDigits: 2 })
  return n.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
}

export default function RangeEditor({
  time,
  market,
  stocks,
  options,
  codes,
  source,
  apply,
  close,
}: RangeEditorProps) {
  const history = useResource(source, true)
  const [drafts, setDrafts] = useState(() => options.ranges.map(draftOf))
  const [field, setField] = useState<NumericField>(options.ranges[0]?.field ?? '거래대금')
  const unit = numericUnit(field)
  const current = drafts.find((d) => d.field === field) ?? {
    field,
    lower: '',
    upper: '',
    exclusive: false,
  }
  const parsed = drafts.map((d) => ({
    ...readLimits(d.field, d.lower, d.upper, d.exclusive),
    field: d.field,
  }))
  const invalid = parsed.find((p) => p.issue)
  const rules = parsed.flatMap((p) => (p.range ? [p.range] : []))
  const active = rules.find((r) => r.field === field) ?? null
  const base = useMemo(
    () => listRows(stocks, market, { ...options, ranges: [] }, codes, history.data),
    [stocks, market, options, codes, history.data],
  )
  const { rows, stages } = applyRanges(base, rules, history.data)
  const others = applyRanges(
    base,
    rules.filter((r) => r.field !== field),
    history.data,
  ).rows
  const distribution = rangeDistribution(others, field, active, history.data)
  const needHistory = options.table === '기간 비교' || needsHistory(rules)
  const unavailable = needHistory && !history.data
  const loading = unavailable || (oneOf(field, comparisons) && !history.data)
  function remove(key: NumericField) {
    setDrafts(drafts.filter((d) => d.field !== key))
  }
  function edit(next: Partial<Draft>) {
    const value = { ...current, ...next }
    if (!value.lower && !value.upper && !value.exclusive) return remove(field)
    const index = drafts.findIndex((d) => d.field === field)
    setDrafts(index < 0 ? [...drafts, value] : drafts.with(index, value))
  }
  function submit() {
    if (unavailable || invalid) return
    apply(rules)
    close()
  }
  return (
    <div className="numeric-editor">
      <div className="row wrap">
        <b>
          {day(time)} · {market}
        </b>
        <small>현재 목록 조건에서 시작 · {number(base.length)}종목</small>
        <strong className="push" role="status">
          {invalid
            ? '입력 확인'
            : unavailable
              ? '자료 확인 필요'
              : number(rows.length) + '종목 일치'}
        </strong>
      </div>
      <RangePresets
        ranges={rules}
        invalid={!!invalid}
        load={(next) => {
          setField(next[0]!.field)
          setDrafts(next.map(draftOf))
        }}
      />
      <div className="numeric-fields" role="group" aria-label="수치 조건 지표">
        {[dailyFields, comparisons].map((fields, i) => (
          <div key={i} className="row wrap">
            <small>{i ? '기간' : '당일'}</small>
            {fields.map((key) => {
              const applied = drafts.some((d) => d.field === key && (d.upper || d.lower))
              return (
                <Button
                  key={key}
                  size="sm"
                  aria-label={key + (applied ? ' · 조건 있음' : '')}
                  aria-pressed={field === key}
                  onClick={() => setField(key)}
                >
                  {key}
                  {applied && <i aria-hidden="true" />}
                </Button>
              )
            })}
          </div>
        ))}
      </div>
      <section aria-label={field + ' 범위 설정'} className="numeric-choice">
        <div className="row wrap">
          <b>
            {field} ({unit})
          </b>
          {!loading && (
            <small>
              중앙값 {format(distribution.median)} · 값 있음 {number(distribution.valid)} · 자료
              부족 {number(distribution.missing)}종목
            </small>
          )}
        </div>
        <small>{guide(field)}</small>
        {loading ? (
          <Notice source="기간 시세" state={history} />
        ) : (
          <>
            <RangeHistogram
              bins={distribution.bins}
              active={active}
              select={(r) => (r ? edit(draftOf(r)) : remove(field))}
            />
            <small>
              {number(others.length)}종목 중 값을 아는 종목의 분포예요. 막대를 누르면 시작값 이상,
              끝값 미만으로 설정돼요. {active && '강조한 부분이 범위 안이에요.'}
            </small>
          </>
        )}
        <div className="numeric-inputs">
          <Input
            aria-label={field + ' 하한'}
            placeholder="하한 없음"
            inputMode={field.endsWith('등락률') ? 'text' : 'decimal'}
            value={current.lower}
            onChange={(e) => edit({ lower: e.target.value })}
          />
          <span>이상</span>
          <Input
            aria-label={field + ' 상한'}
            placeholder="상한 없음"
            inputMode={field.endsWith('등락률') ? 'text' : 'decimal'}
            value={current.upper}
            onChange={(e) => edit({ upper: e.target.value })}
          />
          <Select
            aria-label="상한 포함 여부"
            value={current.exclusive ? '미만' : '이하'}
            onChange={(e) => edit({ exclusive: e.target.value === '미만' })}
          >
            <option>이하</option>
            <option>미만</option>
          </Select>
          <Button
            size="sm"
            disabled={!current.upper && !current.lower}
            onClick={() => remove(field)}
          >
            범위 지우기
          </Button>
        </div>
        {invalid && (
          <div className="row wrap" role="alert">
            <Button onClick={() => setField(invalid.field)} size="sm">
              {invalid.field}
            </Button>
            {invalid.issue}
          </div>
        )}
      </section>
      <HistoryGap data={history.data} />
      {stages.length > 0 && !invalid && !unavailable && (
        <div className="numeric-stages" role="group" aria-label="조건별 통과 종목 수">
          {stages.map(({ range: r, start, missing, kept }) => (
            <div className="numeric-stage" key={r.field}>
              <Button aria-pressed={field === r.field} onClick={() => setField(r.field)}>
                {rangeText(r)}
              </Button>
              {missing > 0 && <small>자료 부족 {number(missing)}</small>}
              <span>
                {number(start)} → <b>{number(kept)}종목</b>
              </span>
              <IconButton
                icon="close"
                size={14}
                label={r.field + ' 조건 삭제'}
                onClick={() => remove(r.field)}
              />
            </div>
          ))}
        </div>
      )}
      {!unavailable && !invalid && (
        <small>
          {!rows.length
            ? '일치하는 종목이 없어요. 범위나 기존 필터를 확인하세요.'
            : rules.length
              ? '일치 예시 · ' +
                rows
                  .slice(0, 4)
                  .map((s) => s.name)
                  .join(' · ')
              : '여러 지표의 범위를 정하면 모든 조건을 만족하는 종목만 남아요.'}
        </small>
      )}
      <div className="row wrap numeric-actions">
        <Button size="sm" onClick={() => setDrafts([])} disabled={!drafts.length}>
          수치 조건 초기화
        </Button>
        <Button className="push" onClick={close}>
          취소
        </Button>
        <Button
          variant="primary"
          aria-label="목록에 적용"
          onClick={submit}
          disabled={!!invalid || unavailable}
        >
          {invalid || unavailable ? '목록에 적용' : number(rows.length) + '종목 적용'}
        </Button>
      </div>
    </div>
  )
}
