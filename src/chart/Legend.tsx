import { LegendStrip } from './studies/LegendStrip.tsx'
import { useRef, type PointerEvent } from 'react'
import { barEnd, candleChange, type Bar, type Interval } from '../market/series.ts'
import type { Listing } from '../market/catalog.ts'
import { dateTime, day, number, tone, won } from '../market/format.ts'
import { sourceLabel } from '../market/data.ts'
import { Button, IconButton, Mark, Popover, PriceChange, SeriesLabel } from '@/ui'
import { resizeStudies } from './studies/lanes.ts'
import { label } from './studies/paintStudies.ts'
import { studyCaption, type Study } from './studies/config.ts'
import type { StudyValues } from './indicators.ts'
import type { Geometry } from './geometry.ts'
import { anchorCaption } from './drawings/avwap.ts'
import type { Drawing } from './drawings/model.ts'

export type StudyActions = {
  change: (studies: readonly Study[]) => void
  edit: (study: Study) => void
  focus: (lane: string) => void
  studies: readonly Study[]
}
type Props = {
  g: Geometry
  stock: Listing
  bars: readonly Bar[]
  raw: readonly Bar[]
  index: number
  interval: Interval
  actions: StudyActions
  editDrawing: (d: Drawing) => void
}
function StudyLabel({
  item,
  actions,
  index,
}: {
  item: StudyValues
  actions: StudyActions
  index: number
}) {
  const study = actions.studies.find((s) => s.id === item.id)
  if (!study) return null
  const title = item.key === 'vol' && item.name === 'VOL' ? '거래량' : studyCaption(item)
  return (
    <span className="study-label row">
      <Button
        className="study-title"
        title={item.def.name + ' · 설정'}
        onClick={() => actions.edit(study)}
      >
        {title}
      </Button>
      {item.key !== 'profile' &&
        item.lines.map((line, i) => (
          <b
            key={i}
            style={{ color: item.strokes[i]?.color }}
            title={(item.def.lines[i] ?? '') + ' ' + label(line[index], item.def.unit)}
          >
            {label(line[index], item.def.unit)}
          </b>
        ))}
      <span className="study-quick row">
        <IconButton
          icon="eye"
          size={13}
          label={title + ' 차트에서 숨기기'}
          onClick={() =>
            actions.change(
              actions.studies.map((s) => (s.id === item.id ? { ...s, hidden: true } : s)),
            )
          }
        />
        <IconButton
          icon="sliders"
          size={13}
          label={title + ' 빠른 설정'}
          onClick={() => actions.edit(study)}
        />
        <IconButton
          icon="close"
          size={13}
          label={title + ' 차트에서 삭제'}
          onClick={() => actions.change(actions.studies.filter((s) => s.id !== item.id))}
        />
      </span>
    </span>
  )
}
function BandDivider({ g, i, actions }: { g: Geometry; i: number; actions: StudyActions }) {
  const drag = useRef<{ start: number; layout: Geometry }>(null)
  const band = g.bands[i]
  if (!band || g.maximized) return null
  function move(e: PointerEvent) {
    const d = drag.current
    if (!d) return
    actions.change(
      resizeStudies(actions.studies, d.layout.bands, d.layout.plotHeight, i, e.clientY - d.start),
    )
  }
  return (
    <div
      className="study-resize"
      style={{ top: band.top - 4 }}
      role="separator"
      aria-label={i + 1 + '번 보조지표 높이'}
      aria-orientation="horizontal"
      tabIndex={0}
      aria-valuenow={Math.round((band.height / g.plotHeight) * 100)}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { start: e.clientY, layout: g }
      }}
      onPointerMove={move}
      onLostPointerCapture={() => {
        drag.current = null
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          actions.change(
            resizeStudies(
              actions.studies,
              g.bands,
              g.plotHeight,
              i,
              e.key === 'ArrowDown' ? 10 : -10,
            ),
          )
        }
      }}
      onDoubleClick={() => actions.change(actions.studies.map((s) => ({ ...s, height: 0 })))}
    />
  )
}

export function Legend({ g, stock, bars, raw, index, interval, actions, editDrawing }: Props) {
  const bar = bars[index]
  if (!bar) return null
  const base = raw[index]
  const synthetic = g.display.type === '하이킨 아시'
  const source = sourceLabel(interval, g.display, stock)
  const prior = bars[index - 1]
  const { delta, rate, changed } = candleChange(bar, prior, synthetic)
  return (
    <>
      {g.priceBottom > 0 && (
        <div className="chart-legend" style={{ maxWidth: Math.max(100, g.plotWidth - 16) }}>
          <div className="row legend-price">
            <Mark stock={stock} />
            <strong title={stock.name}>{stock.name}</strong>
            <small>
              {interval}봉 · {stock.market}
              {stock.archived && stock.quote && ' · ' + day(stock.quote.time) + '까지'}
              {' · ' + source}
            </small>
            {synthetic && base && (
              <Popover
                label="하이킨 아시 합성 종가와 변환 전 시세"
                className="ha-badge"
                popupClass="ha-detail"
                trigger="HA 합성"
              >
                {() => (
                  <>
                    <strong>
                      {stock.name} · {interval}봉
                    </strong>
                    <span>
                      {dateTime(barEnd(base), interval)} · {source}
                    </span>
                    <span>
                      하이킨 아시 합성 종가 <b>{won(bar.close)}</b>
                    </span>
                    <span>
                      변환 전 종가 <b>{won(base.close)}</b>
                    </span>
                    <small>구간 분석과 CSV는 변환 전 시세를 써요.</small>
                  </>
                )}
              </Popover>
            )}
            <b>{won(bar.close)}</b>
            <PriceChange rate={rate} />
            {synthetic && base && <span className="ha-original">변환 전 {won(base.close)}</span>}
          </div>
          <div className="row ohlc">
            {(['open', 'high', 'low', 'close'] as const).map((key, i) => (
              <span key={key}>
                {['시', '고', '저', '종'][i]} <b className={tone(delta)}>{number(bar[key])}</b>
              </span>
            ))}
          </div>
          {changed && prior && bar.reference && (
            <div className="basis-alert">
              직전 봉 {won(prior.close)} · 등락 기준가 {won(bar.reference)}
            </div>
          )}
          <LegendStrip className="overlay-labels">
            {[...g.avwaps].map(([d, line]) => (
              <span key={d.id} className="study-label row avwap-label">
                <Button
                  className="study-title"
                  title={anchorCaption(d) + (d.locked ? ' · 잠김' : ' · 기준 봉 및 스타일 편집')}
                  disabled={d.locked}
                  onClick={() => editDrawing(d)}
                >
                  {anchorCaption(d)}
                </Button>
                <b style={{ color: d.color }}>{label(line.values[index], '')}</b>
              </span>
            ))}
            {g.signals?.get(index)?.map((rule) => (
              <span key={rule.id} style={{ color: rule.color }}>
                ◆ {rule.name}
              </span>
            ))}
            {g.overlays.map((s) => (
              <StudyLabel key={s.id} index={index} item={s} actions={actions} />
            ))}
          </LegendStrip>
          {!!g.comparisons.length && (
            <LegendStrip className="compare-legend">
              {g.comparisons.map((s) => (
                <SeriesLabel key={s.code} color={s.color}>
                  {s.name} {g.formatComparison(s, index)}
                </SeriesLabel>
              ))}
            </LegendStrip>
          )}
        </div>
      )}
      {g.priceBottom > 0 && (g.bands.length > 0 || g.maximized === 'price') && (
        <IconButton
          className="band-focus"
          style={{ top: 5 }}
          size={13}
          label={g.maximized ? '가격 창 복원' : '가격 창 최대화'}
          icon={g.maximized ? 'restore' : 'maximize'}
          onClick={() => actions.focus(g.maximized ? '' : 'price')}
        />
      )}
      {g.bands.map(({ lane, top, height, items }, i) => (
        <div key={lane}>
          <BandDivider g={g} i={i} actions={actions} />
          <LegendStrip
            className="band-label"
            top={top + (height < 70 ? 3 : 6)}
            maxWidth={Math.max(100, g.plotWidth - (g.display.axis ? 18 : 52))}
          >
            {items.map((s) => (
              <StudyLabel key={s.id} index={index} item={s} actions={actions} />
            ))}
          </LegendStrip>
          <IconButton
            className="band-focus"
            style={{ top: top + 5 }}
            size={13}
            icon={g.maximized ? 'restore' : 'maximize'}
            label={(items[0]?.name ?? '지표') + (g.maximized ? ' 창 복원' : ' 창 최대화')}
            onClick={() => actions.focus(g.maximized ? '' : lane)}
          />
        </div>
      ))}
    </>
  )
}
