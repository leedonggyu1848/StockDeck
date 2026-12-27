import { useMemo, useState } from 'react'
import { Button, Segmented } from '@/ui'
import { PeriodPlot } from '../../market/PeriodPlot.tsx'
import { CsvButton } from '../../market/CsvButton.tsx'
import type { Listing } from '../../market/catalog.ts'
import { day, percent, won } from '../../market/format.ts'
import { impactText } from '../../market/impactReading.ts'
import {
  basisCsv,
  basisPoints,
  basisViews,
  type BasisPath,
  type BasisView,
  type BasisPoint,
} from './basisPath.ts'
import './basisChart.css'

type Props = {
  stock: Listing
  path: BasisPath
  focus?: number
  jump: (time: number) => void
}

const caption: Record<BasisView, string> = {
  '누적 등락률': '첫 시가부터 선택한 날의 종가까지',
  '하루 등락률': '직전 종가와 등락 기준가에서 각각 계산해요. 첫날은 둘 다 시가부터 계산해요.',
  '고점 대비': '첫 시가와 이후 일별 종가로 각 경로의 최고점을 따로 계산해요.',
}

function BasisReadout({ point }: { point: BasisPoint }) {
  const [raw, linked] = point['하루 등락률']
  return (
    <div className="row wrap basis-prices">
      <span>
        종가 <b>{won(point.close)}</b>
      </span>
      {point.previous == null ? (
        <span>
          첫 시가 {won(point.open)} 대비 {percent(raw)}
        </span>
      ) : (
        <>
          <span>
            직전 종가 {won(point.previous)} 대비 <b>{percent(raw)}</b>
          </span>
          {point.changed && (
            <span className="basis-alert">
              등락 기준가 {won(point.reference!)} 대비 <b>{percent(linked)}</b>
            </span>
          )}
        </>
      )}
    </div>
  )
}

export default function BasisChart({ stock, path, focus, jump }: Props) {
  const [view, setView] = useState<BasisView>('누적 등락률')
  const [cursor, setCursor] = useState<{ index: number; pinned: boolean } | null>(null)
  const points = useMemo(() => basisPoints(path), [path])
  const { times, markers } = useMemo(
    () => ({
      times: points.map((p) => p.time),
      markers: points.flatMap((r, i) => (r.changed ? [i] : [])),
    }),
    [points],
  )
  const lines = useMemo(
    () => [
      {
        id: 'linked',
        label: '기준가 연결',
        color: 'var(--accent)',
        values: points.map((p) => p[view][1]),
      },
      {
        id: 'raw',
        label: '원주가',
        color: 'var(--mint)',
        dashed: true,
        values: points.map((p) => p[view][0]),
      },
    ],
    [points, view],
  )
  const initial = markers.find((i) => times[i] === focus) ?? markers.at(-1) ?? times.length - 1
  const index = cursor?.index ?? initial
  const point = points[index]!
  const [raw, linked] = point[view]
  const earlier = markers.findLast((i) => i < index)
  const later = markers.find((i) => i > index)
  const select = (i: number | null, pinned = true) =>
    setCursor(i == null ? null : { index: i, pinned })
  const pinned = cursor?.pinned ?? false
  return (
    <section className="basis-chart" aria-label="기준가 비교 그래프">
      <div className="row wrap">
        <Segmented label="기준가 비교 항목" options={basisViews} value={view} onChange={setView} />
        <div className="row push">
          <CsvButton
            label="기준가 비교"
            title="모든 거래일의 두 기준별 등락률과 고점 대비, 차이 저장"
            disabled={false}
            filename={
              stock.code + '_기준가비교_' + day(times[0]!) + '_' + day(times.at(-1)!) + '.csv'
            }
            contents={() => basisCsv(stock, points)}
          />
        </div>
      </div>
      <small>{caption[view]}</small>
      <div aria-live="polite" className="row wrap basis-readout">
        <b>{day(point.time)}</b>
        {lines.map(({ id, label, values }) => (
          <span key={id}>
            <i className={id} aria-hidden="true" />
            {label} <b>{percent(values[index]!)}</b>
          </span>
        ))}
        <span title="기준가 연결에서 원주가를 뺀 차이">
          차이 <b>{impactText(linked - raw, '%p', 2)}</b>
        </span>
      </div>
      <PeriodPlot
        title="기준가 비교 날짜"
        times={times}
        lines={lines}
        markers={markers}
        index={index}
        gap={false}
        pinned={pinned}
        select={select}
      />
      <BasisReadout point={point} />
      <div className="row wrap">
        <small className="basis-marker-key">세로 점선은 기준가가 다른 날</small>
        {pinned ? (
          <Button size="sm" onClick={() => select(null)}>
            고정 해제
          </Button>
        ) : (
          <small>그래프를 눌러 날짜 고정</small>
        )}
        <div className="row wrap push">
          {markers.length > 1 && (
            <>
              <Button size="sm" disabled={earlier == null} onClick={() => select(earlier!)}>
                이전 차이
              </Button>
              <Button size="sm" disabled={later == null} onClick={() => select(later!)}>
                다음 차이
              </Button>
            </>
          )}
          {point.changed ? (
            <Button size="sm" variant="secondary" icon="chart" onClick={() => jump(point.time)}>
              차트로 이동
            </Button>
          ) : (
            <Button size="sm" onClick={() => select(initial)}>
              기준가 차이 보기
            </Button>
          )}
        </div>
      </div>
      <small>차이는 기준가 연결에서 원주가를 뺀 값이에요. 반올림 전 수치로 계산해요.</small>
    </section>
  )
}
