import { Button, FormStack, Icon, Input, Popover, Select } from '@/ui'
import { comparisons, conditions, type Condition } from './activity.ts'
import { limits } from './breadth.ts'
import { rankingKeys, type Market } from './rankings.ts'
import { capGroups, type CapGroup } from './size.ts'
import { listDefaults, markets, type ListOptions } from './stockList.ts'

type Props = {
  options: ListOptions
  market: Market
  count: number
  change: (next: Partial<ListOptions>, market?: Market) => void
}

export function ListControls({ options, market, count, change }: Props) {
  const { query, onlyStars, table, order, sort, ascending, filter, size, band } = options
  const period = table === '기간 비교'
  const filters = [
    size,
    band != null ? limits[band] : null,
    period && filter !== '모든 종목' ? filter : null,
  ].filter(Boolean)
  function select(key: string) {
    const current = rankingKeys.find((k) => k === key)
    if (current) return change({ table: '당일 시세', order: current, filter: '모든 종목' })
    const history = comparisons.find((k) => k === key)
    if (history) change({ table: '기간 비교', sort: history })
  }
  return (
    <div className="list-controls">
      <div className="row">
        <Input
          type="search"
          aria-label="종목 목록 검색"
          placeholder="종목명 · 초성 · 코드"
          value={query}
          onChange={(e) => change({ query: e.target.value })}
        />
        <Button
          icon="star"
          size="sm"
          aria-label="목록에 관심 종목만 표시"
          aria-pressed={onlyStars}
          onClick={() => change({ onlyStars: !onlyStars })}
        >
          관심 {count}
        </Button>
      </div>
      <div className="row">
        <Select
          aria-label="목록 시장"
          variant="compact"
          value={market}
          onChange={(e) => change({}, e.target.value as Market)}
        >
          {markets.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </Select>
        <Select
          aria-label="목록 정렬"
          variant="compact"
          value={period ? sort : order}
          onChange={(e) => select(e.target.value)}
        >
          <optgroup label="당일 시세">
            {rankingKeys.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </optgroup>
          <optgroup label="기간 비교">
            {comparisons.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </optgroup>
        </Select>
        {period && (
          <Button
            aria-label={ascending ? '목록 오름차순' : '목록 내림차순'}
            title="정렬 방향 변경"
            onClick={() => change({ ascending: !ascending })}
          >
            <Icon name={ascending ? 'up' : 'down'} size={15} />
          </Button>
        )}
        <Popover
          label="종목 목록 세부 조건"
          align="right"
          trigger={<Icon name="sliders" size={15} />}
          popupClass="list-conditions"
        >
          {(close) => (
            <FormStack>
              <Select
                label="시가총액 구간"
                value={size ?? ''}
                onChange={(e) =>
                  change({ size: e.target.value ? (e.target.value as CapGroup) : null })
                }
              >
                <option value="">전체</option>
                {capGroups.map((group) => (
                  <option key={group}>{group}</option>
                ))}
              </Select>
              <Select
                label="당일 등락률 구간"
                value={band ?? ''}
                onChange={(e) => change({ band: e.target.value ? +e.target.value : null })}
              >
                <option value="">전체</option>
                {limits.map((text, i) => (
                  <option value={i} key={text}>
                    {text}
                  </option>
                ))}
              </Select>
              <Select
                label="기간 비교 조건"
                value={period ? filter : '모든 종목'}
                onChange={(e) =>
                  change({ table: '기간 비교', filter: e.target.value as Condition })
                }
              >
                {conditions.map((condition) => (
                  <option key={condition}>{condition}</option>
                ))}
              </Select>
              <small>비교 조건은 기간 비교로 정렬할 때만 적용돼요.</small>
              <div className="row">
                <Button onClick={() => change(listDefaults, '전체')}>모두 초기화</Button>
                <Button variant="primary" className="push" onClick={close}>
                  완료
                </Button>
              </div>
            </FormStack>
          )}
        </Popover>
      </div>
      {!!filters.length && (
        <Button
          className="list-clear"
          aria-label="목록 세부 조건 해제"
          icon="close"
          onClick={() => change({ size: null, band: null, filter: '모든 종목' })}
        >
          {filters.join(' · ')}
        </Button>
      )}
    </div>
  )
}
