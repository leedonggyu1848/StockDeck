import { Input } from './components/Fields.tsx'
import { Button } from './components/Button.tsx'
import { useId, useRef, useState } from 'react'
import { searchStocks, type Listing } from '../market/catalog.ts'
import { change, number, percent, tone } from '../market/format.ts'
import { Icon } from './Icon.tsx'
import { Floating } from './Popover.tsx'

export function Mark({ stock }: { stock: Listing }) {
  return (
    <span className="stock-mark" aria-hidden="true" style={{ backgroundColor: stock.color }}>
      {stock.mark}
    </span>
  )
}

type Props = { stock: Listing | null; onSelect: (stock: Listing) => void; label: string }
export function StockSearch({ stock, onSelect, label }: Props) {
  const ref = useRef<HTMLInputElement>(null)
  const shell = useRef<HTMLLabelElement>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const id = useId()
  const matches = open ? searchStocks(query) : []
  const results = matches.slice(0, 40)
  function close() {
    setOpen(false)
    setQuery('')
    setIndex(0)
  }
  function choose(s: Listing) {
    onSelect(s)
    close()
    ref.current?.blur()
  }
  function highlight(next: number) {
    if (!results.length) return
    const current = (next + results.length) % results.length
    setIndex(current)
    document.getElementById(id + current)?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <label className="search" ref={shell}>
      <Icon name="search" size={15} />
      <Input
        variant="embedded"
        aria-label={label}
        ref={ref}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && results[index] ? id + index : undefined}
        value={open ? query : (stock?.name ?? '')}
        placeholder="종목명 또는 코드"
        autoComplete="off"
        spellCheck={false}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
          setIndex(0)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            if (!open) setOpen(true)
            else if (results[index]) choose(results[index])
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (open) highlight(index + (e.key === 'ArrowDown' ? 1 : -1))
            else setOpen(true)
          } else if (e.key === 'Escape') ref.current?.blur()
        }}
      />
      {!open && stock && <span>{stock.code}</span>}
      {open && (
        <Floating id={id + '-popup'} anchor={shell} close={close} className="search-results">
          <div className="menu-label">
            {query ? '검색 결과' : '종목 선택'} · {matches.length}
            {matches.length > results.length && ' (상위 40개)'}
          </div>
          <div role="listbox" id={id} aria-label={label}>
            {results.map((s, i) => (
              <Button
                key={s.code}

                role="option"
                tabIndex={-1}
                id={id + i}
                aria-selected={i === index}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation()
                  choose(s)
                }}
              >
                <Mark stock={s} />
                <span>
                  <b>{s.name}</b>
                  <small>
                    {s.code} · {s.market}
                  </small>
                </span>
                <span className="push price">
                  {number(s.price)}
                  <small className={tone(change(s))}>{percent(change(s))}</small>
                </span>
              </Button>
            ))}
          </div>
          {!results.length && <p className="empty-message">일치하는 종목이 없어요.</p>}
        </Floating>
      )}
    </label>
  )
}
