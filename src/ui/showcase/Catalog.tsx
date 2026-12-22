import { useEffect, useId, useState, type ComponentType } from 'react'
import { Button, Icon, iconNames, Input, Segmented, Stack, type IconName } from '@/ui'

type Example = { id: string; title: string; icon: IconName; file: string }

export const examples: Example[] = [
  { id: 'market', title: '시세 미리보기', icon: 'chart', file: 'Market' },
  { id: 'buttons', title: '버튼', icon: 'cursor', file: 'Buttons' },
  { id: 'fields', title: '입력과 선택', icon: 'pen', file: 'Fields' },
  { id: 'tabs', title: '탭과 구간 선택', icon: 'layout', file: 'Tabs' },
  { id: 'overlays', title: '대화상자와 메뉴', icon: 'layers', file: 'Overlays' },
  { id: 'tables', title: '데이터 표', icon: 'report', file: 'Tables' },
]

const views = import.meta.glob<ComponentType>('./examples/*.tsx', {
  eager: true,
  import: 'default',
})
const sources = import.meta.glob<string>('./examples/*.{tsx,css}', {
  eager: true,
  query: '?raw',
  import: 'default',
})

function useCopy() {
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 2500)
    return () => clearTimeout(timer)
  }, [message])

  async function copy(content: string) {
    try {
      await navigator.clipboard.writeText(content)
      setMessage('복사했습니다')
    } catch {
      setMessage('코드를 직접 선택해서 복사하세요')
    }
  }
  return { message, copy }
}

function ExampleSource({ id, title, file }: Example) {
  const entries = [file + '.tsx', id + '.css'].filter((name) =>
    Object.hasOwn(sources, './examples/' + name),
  )
  const [entry, setEntry] = useState(file + '.tsx')
  const code = sources['./examples/' + entry]!
  const { message, copy } = useCopy()
  return (
    <div className="ds-code">
      <div className="row">
        {entries.length > 1 ? (
          <Segmented label={title + ' 파일'} options={entries} value={entry} onChange={setEntry} />
        ) : (
          <code>{entry}</code>
        )}
        <span className="push" role="status">
          {message}
        </span>
        <Button size="sm" icon="duplicate" onClick={() => void copy(code)}>
          코드 복사
        </Button>
      </div>
      <pre key={entry}>{code}</pre>
    </div>
  )
}

export function ExampleCard({ example }: { example: Example }) {
  const { id, title, file } = example
  const [open, setOpen] = useState(false)
  const View = views['./examples/' + file + '.tsx']!
  const market = id === 'market'
  return (
    <section className="ds-section" id={id} aria-labelledby={id + '-title'}>
      <div className="row ds-section-title">
        {market ? <h1 id={id + '-title'}>{title}</h1> : <h2 id={id + '-title'}>{title}</h2>}
        {market && (
          <small className="row">
            <i />
            예시 데이터
          </small>
        )}
        <Button
          size="sm"
          className="push"
          aria-label={title + (open ? ' 코드 닫기' : ' 코드 보기')}
          aria-expanded={open}
          aria-controls={id + '-code'}
          onClick={() => setOpen(!open)}
        >
          <Icon name="code" size={15} /> 코드 {open ? '닫기' : '보기'}
        </Button>
      </div>
      <div className={market ? 'ds-preview' : 'ds-card'}>
        <View />
      </div>
      <div hidden={!open} id={id + '-code'}>
        {open && <ExampleSource {...example} />}
      </div>
    </section>
  )
}

export function IconGallery() {
  const [query, setQuery] = useState('')
  const [code, setCode] = useState('')
  const { message, copy } = useCopy()
  const id = useId()
  const matches = iconNames.filter((name) => name.includes(query.toLowerCase().trim()))
  return (
    <section id="icons" className="ds-section" aria-labelledby={id}>
      <div className="row ds-section-title">
        <h2 id={id}>아이콘</h2>
        <small>{matches.length}개</small>
        <Input
          type="search"
          className="push"
          placeholder="아이콘 이름 검색"
          aria-label="아이콘 이름 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <Stack gap="lg" className="ds-card">
        <div className="row wrap">
          <code>{code || '아이콘을 선택하면 JSX 코드가 복사됩니다.'}</code>
          <small className="push" role="status">
            {message}
          </small>
        </div>
        <div className="ds-icons">
          {matches.map((name) => (
            <Button
              key={name}
              onClick={() => {
                const text = '<Icon name="' + name + '" />'
                setCode(text)
                void copy(text)
              }}
            >
              <Icon name={name} size={19} />
              <span>{name}</span>
            </Button>
          ))}
        </div>
        {!matches.length && <p className="empty-message">일치하는 아이콘이 없습니다.</p>}
      </Stack>
    </section>
  )
}
