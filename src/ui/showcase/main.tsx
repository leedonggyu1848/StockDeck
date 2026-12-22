import '../base.css'
import './showcase.css'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button, Icon, IconButton, Segmented, type IconName } from '@/ui'
import { download } from '../../chart/export.ts'
import { ExampleCard, examples, IconGallery } from './Catalog.tsx'
import { Colors, Spacing, Typography } from './Foundations.tsx'
import { Inspector } from './Inspector.tsx'
import { densities, useTokens } from './tokens.ts'

const groups = [
  { title: 'StockDeck', links: examples.slice(0, 1) },
  {
    title: '컴포넌트',
    links: [...examples.slice(1), { id: 'icons', title: '아이콘', icon: 'grid' }],
  },
  {
    title: '디자인 토큰',
    links: [
      { id: 'colors', title: '색상', icon: 'palette' },
      { id: 'typography', title: '글꼴과 크기', icon: 'text' },
      { id: 'spacing', title: '간격과 모서리', icon: 'ruler' },
    ],
  },
] satisfies { title: string; links: { id: string; title: string; icon: IconName }[] }[]

function Navigation() {
  const [active, setActive] = useState('market')
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    const main = document.querySelector('main')!
    const sections = [...main.querySelectorAll('section[id]')]
    function update() {
      const top = main.getBoundingClientRect().top + 50
      const last = main.scrollTop + main.clientHeight >= main.scrollHeight - 1
      const current = last
        ? sections.at(-1)
        : sections.findLast((s) => s.getBoundingClientRect().top <= top)
      setActive(current?.id ?? 'market')
    }
    main.addEventListener('scroll', update)
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
    update()
    return () => main.removeEventListener('scroll', update)
  }, [])
  useEffect(() => {
    nav.current
      ?.querySelector('[aria-current]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  return (
    <nav ref={nav} aria-label="디자인 시스템 목차">
      {groups.map(({ title, links }) => (
        <div key={title}>
          <h2>{title}</h2>
          {links.map((link) => (
            <a
              key={link.id}
              className="row"
              href={'#' + link.id}
              aria-current={link.id === active ? 'location' : undefined}
            >
              <Icon name={link.icon} size={16} /> {link.title}
            </a>
          ))}
        </div>
      ))}
    </nav>
  )
}

function DesignSystem() {
  const editor = useTokens()
  const [editing, setEditing] = useState(false)
  const dark = editor.theme === 'dark'
  return (
    <div className="ds-shell" data-editing={editing}>
      <header className="row ds-top">
        <div className="row ds-brand">
          <img alt="" src="/stockdeck.svg" width={28} height={28} /> StockDeck
        </div>
        <span className="divider" />
        <b>디자인 시스템</b>
        <div className="push row ds-actions">
          <div className="row ds-density">
            <small>화면 밀도</small>
            <Segmented
              label="화면 밀도"
              options={['compact', 'normal', 'comfortable']}
              value={editor.density}
              renderLabel={(density) => densities[density]}
              onChange={editor.resize}
            />
          </div>
          <span className="divider" />
          <IconButton
            icon={dark ? 'sun' : 'moon'}
            label={dark ? '라이트 모드' : '다크 모드'}
            size={18}
            onClick={() => editor.setTheme(dark ? 'light' : 'dark')}
          />
          <IconButton
            icon="sliders"
            label="스타일 편집"
            className="ds-edit"
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          />
          <Button
            variant="primary"
            icon="download"
            aria-label="CSS 내보내기"
            title="CSS 내보내기"
            onClick={() =>
              download(new Blob([editor.css()], { type: 'text/css' }), 'stockdeck-tokens.css')
            }
          >
            <span>CSS 내보내기</span>
          </Button>
        </div>
      </header>
      <Navigation />
      <main>
        <div className="ds-content">
          {examples.map((example) => (
            <ExampleCard key={example.id} example={example} />
          ))}
          <IconGallery />
          <Colors editor={editor} />
          <Typography editor={editor} />
          <Spacing editor={editor} />
        </div>
      </main>
      <Inspector editor={editor} />
    </div>
  )
}

const root = document.getElementById('root')
if (!root) throw Error('디자인 시스템을 표시할 요소가 없습니다.')
createRoot(root).render(
  <StrictMode>
    <DesignSystem />
  </StrictMode>,
)
