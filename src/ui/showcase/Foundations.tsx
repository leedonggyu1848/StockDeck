import { Stack } from '@/ui'
import { indicatorColors, reportColors } from '../tokens/series.ts'
import { hex } from './Inspector.tsx'
import type { Editor } from './tokens.ts'

export function Colors({ editor: { values, setToken } }: { editor: Editor }) {
  const colors = Object.entries(values).filter(([, value]) => value.startsWith('#'))
  return (
    <section id="colors" className="ds-section">
      <div className="row ds-section-title">
        <h2>색상</h2>
        <small>색상 견본을 눌러 수정하세요.</small>
      </div>
      <Stack className="ds-card" gap="xl">
        <div className="ds-swatches">
          {colors.map(([key, value]) => (
            <label key={key}>
              <input
                type="color"
                aria-label={key}
                value={hex(value).slice(0, 7)}
                onChange={(e) => setToken(key, e.currentTarget.value + value.slice(7))}
              />
              <code>{key}</code>
              <small>{value.toUpperCase()}</small>
            </label>
          ))}
        </div>
        <div className="ds-series row wrap">
          <h3>보고서</h3>
          {reportColors.map((color) => (
            <i key={color} style={{ background: color }} title={color} />
          ))}
        </div>
        <div className="ds-series row wrap">
          <h3>기업 지표</h3>
          {indicatorColors.map((color) => (
            <i key={color} style={{ background: color }} title={color} />
          ))}
        </div>
      </Stack>
    </section>
  )
}

const typeSizes = [
  '2xs',
  'xs',
  'data',
  'sm',
  'md',
  'lg',
  'xl',
  'title',
  'heading',
  'stat',
  'brand',
  'mark',
  'price',
  'display',
]

export function Typography() {
  return (
    <section id="typography" className="ds-section">
      <div className="row ds-section-title">
        <h2>글꼴과 크기</h2>
      </div>
      <Stack gap="lg" className="ds-card">
        {typeSizes.map((key) => (
          <div className="ds-type-row" key={key}>
            <code>--font-{key}</code>
            <span style={{ fontSize: 'var(--font-' + key + ')' }}>삼성전자 75,300원</span>
          </div>
        ))}
        <div className="row wrap">
          {['regular', 'medium', 'semibold', 'emphasis', 'bold'].map((weight) => (
            <span key={weight} style={{ fontWeight: 'var(--weight-' + weight + ')' }}>
              {weight}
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
