import { samsung } from '@/market/catalog.ts'
import { won } from '@/market/format.ts'
import { Stack } from '@/ui'
import {
  anchorColors,
  comparisonColors,
  drawingColors,
  eventColors,
  ruleColors,
  strokeColors,
  studyColors,
} from '../tokens/chart.ts'
import { linkColors, markColors, stockMarks } from '../tokens/marks.ts'
import { indicatorColors, reportColors } from '../tokens/series.ts'
import { ColorInput } from './ColorInput.tsx'
import type { Editor } from './tokens.ts'

const palettes = {
  보고서: reportColors,
  '기업 지표': indicatorColors,
  '차트 지표': studyColors,
  보조선: Object.values(strokeColors).flat(),
  '비교 종목': comparisonColors,
  '차트 이벤트': eventColors,
  '강조 조건': ruleColors,
  도형: drawingColors,
  AVWAP: anchorColors,
  '창 연결': linkColors,
  '종목 마크': markColors,
  '개별 종목': Object.fromEntries(
    Object.entries(stockMarks).map(([name, { color }]) => [name, color]),
  ),
}

export function Colors({ editor }: { editor: Editor }) {
  const colors = Object.entries(editor.values).filter(([, value]) => value.startsWith('#'))
  return (
    <section id="colors" className="ds-section">
      <div className="row ds-section-title">
        <h2>색상</h2>
        <small>견본을 누르거나 색상 코드를 입력하세요.</small>
      </div>
      <Stack className="ds-card" gap="xl">
        <div className="ds-swatches">
          {colors.map(([key]) => (
            <ColorInput key={key} name={key} editor={editor} />
          ))}
        </div>
        <hr />
        <h3>차트와 종목의 기본 색상</h3>
        <small>아래 색상은 src/ui/tokens의 TypeScript 파일에서 변경할 수 있습니다.</small>
        {Object.entries(palettes).map(([title, palette]) => (
          <div className="ds-series row wrap" key={title}>
            <b>{title}</b>
            {Object.entries(palette).map(([name, color]) => (
              <i key={name} style={{ background: color }} title={name + ' · ' + color} />
            ))}
          </div>
        ))}
      </Stack>
    </section>
  )
}

export function Typography({ editor: { values } }: { editor: Editor }) {
  const typeSizes = Object.keys(values).filter(
    (key) =>
      key.startsWith('--font-') &&
      !['--font-family', '--font-numeric', '--font-mono'].includes(key),
  )
  return (
    <section id="typography" className="ds-section">
      <div className="row ds-section-title">
        <h2>글꼴과 크기</h2>
      </div>
      <Stack gap="lg" className="ds-card">
        {typeSizes.map((key) => (
          <div className="ds-type-row" key={key}>
            <code title={values[key]}>{key}</code>
            <span style={{ fontSize: 'var(' + key + ')' }}>
              {samsung.name} {won(samsung.price)}
            </span>
          </div>
        ))}
        <div className="row wrap">
          {Object.keys(values)
            .filter((key) => key.startsWith('--weight-'))
            .map((weight) => (
              <span key={weight} style={{ fontWeight: 'var(' + weight + ')' }}>
                {weight.slice('--weight-'.length)}
              </span>
            ))}
        </div>
      </Stack>
    </section>
  )
}

export function Spacing({ editor: { values } }: { editor: Editor }) {
  return (
    <section id="spacing" className="ds-section">
      <div className="row ds-section-title">
        <h2>간격과 모서리</h2>
      </div>
      <Stack gap="xl" className="ds-card">
        <div className="ds-sizes">
          {Object.keys(values)
            .filter((key) => key.startsWith('--space-'))
            .map((key) => (
              <div key={key}>
                <i style={{ width: 'var(' + key + ')' }} />
                <code>{key}</code>
              </div>
            ))}
        </div>
        <hr />
        <div className="ds-sizes ds-radii">
          {Object.keys(values)
            .filter((key) => key.startsWith('--radius-'))
            .map((key) => (
              <div key={key}>
                <i style={{ borderRadius: 'var(' + key + ')' }} />
                <code>{key}</code>
              </div>
            ))}
        </div>
        <hr />
        <div className="ds-sizes ds-shadows">
          {Object.keys(values)
            .filter((key) => key.startsWith('--shadow'))
            .map((key) => (
              <div key={key}>
                <i style={{ boxShadow: 'var(' + key + ')' }} />
                <code>{key}</code>
              </div>
            ))}
        </div>
      </Stack>
    </section>
  )
}
