import { Button, Icon, Stack } from '@/ui'
import type { Editor } from './tokens.ts'

const quickColors = {
  '--solid': '기본 버튼',
  '--accent': '강조 텍스트',
  '--panel': '패널 배경',
  '--red': '상승',
  '--blue': '하락',
}

const dimensions = [
  ['--font-md', '기본 글자', 12, 16, 1],
  ['--space-1', '간격 배율', 0.75, 1.25, 0.025],
  ['--control-height', '아이콘 버튼', 24, 36, 1],
  ['--radius-md', '버튼 모서리', 0, 14, 1],
  ['--radius-field', '입력창 모서리', 0, 14, 1],
] as const

export function hex(value: string) {
  return value.length === 4 ? value.replace(/([\da-f])/gi, '$1$1') : value
}

export function Inspector({ editor }: { editor: Editor }) {
  const { values, setToken, reset } = editor
  return (
    <aside className="ds-inspector" aria-label="스타일 편집">
      <div className="row ds-rail-title">
        <Icon name="sliders" />
        <h2>스타일 편집</h2>
        <Button className="push" size="sm" icon="reset" onClick={reset}>
          초기화
        </Button>
      </div>
      <section>
        <div className="row">
          <h3>테마 색상</h3>
          <a href="#colors" className="push row">
            전체 색상 <Icon name="forward" size={12} />
          </a>
        </div>
        <Stack gap="lg">
          {Object.entries(quickColors).map(([key, label]) => (
            <label className="row" key={key}>
              {label}
              <span className="ds-color-value row push">
                <input
                  type="color"
                  aria-label={label}
                  value={hex(values[key]!)}
                  onChange={(e) => setToken(key, e.currentTarget.value)}
                />
                {values[key]?.toUpperCase()}
              </span>
            </label>
          ))}
        </Stack>
      </section>
      <section>
        <h3>크기와 간격</h3>
        <Stack gap="xl">
          {dimensions.map(([key, label, min, max, step]) => {
            const n = Number.parseFloat(values[key]!)
            return (
              <label key={key} className="ds-slider">
                <span className="row">
                  {label}
                  <span className="push">{key === '--space-1' ? n + '×' : n + 'px'}</span>
                </span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={n}
                  aria-label={label}
                  onChange={(event) => setToken(key, event.currentTarget.value + 'px')}
                />
              </label>
            )
          })}
        </Stack>
      </section>
      <p>
        변경 사항은 이 탭에서만 보입니다. CSS로 내보내면 두 테마와 선택한 밀도가 함께 저장됩니다.
      </p>
    </aside>
  )
}
