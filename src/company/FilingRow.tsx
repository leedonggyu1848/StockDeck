import type { ReactNode } from 'react'
import { Button, Icon } from '@/ui'
import { receiptUrl } from '../market/api.ts'
import { day, number } from '../market/format.ts'
import type { FilingGroup } from './filingList.ts'

type Props = {
  group: FilingGroup
  shown: number
  setShown: (n: number) => void
  children: ReactNode
}
const pageSize = 40

export function FilingRow({ group: { first, items }, shown, setShown, children }: Props) {
  return (
    <div className="filing-row">
      <div className="row">
        {items.length === 1 ? (
          <a
            className="filing"
            href={receiptUrl(first.receipt)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <small>
              {day(first.time)} · {first.filer}
            </small>
            <span>{first.title} ↗</span>
          </a>
        ) : (
          <Button
            className="filing filing-set"
            aria-expanded={shown > 0}
            onClick={() => setShown(shown ? 0 : pageSize)}
          >
            <small>
              {day(first.time)} · 같은 제목 {number(items.length)}건{' '}
              <Icon name="chevron" size={12} />
            </small>
            <span>{first.title}</span>
          </Button>
        )}
        {children}
      </div>
      {items.length > 1 && shown > 0 && (
        <div
          className="filing-links"
          role="group"
          aria-label={day(first.time) + ' ' + first.title + ' 원문 목록'}
        >
          {items.slice(0, shown).map((f) => (
            <a
              key={f.receipt}
              href={receiptUrl(f.receipt)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>{f.filer}</span>
              <small>{f.receipt} ↗</small>
            </a>
          ))}
          {shown < items.length && (
            <Button size="sm" className="more-filings" onClick={() => setShown(shown + pageSize)}>
              원문 더 보기 · {number(items.length - shown)}건 남음
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
