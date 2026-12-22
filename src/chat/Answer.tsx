import { withoutCitations } from './review.ts'
import { reportChange } from '../ui/tokens/series.ts'
import { createContext, useContext, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { findListing, type Listing } from '../market/catalog.ts'
import { getBars, resources } from '../market/data.ts'
import { useResource } from '../market/useData.ts'
import { change, day, percent, tone, won } from '../market/format.ts'
import { sampleEnd } from '../market/mock.ts'
import { Button, Table, Icon, Trend, download } from '@/ui'
import { openChart } from './chartActions.ts'
import { csv, plotTable } from './export.ts'
import { PlotView } from './Plot.tsx'
import { Citation, CellText, EvidenceView } from './EvidenceView.tsx'
import type { Step, Table as TableData, Block } from './protocol.ts'
import type { ReportState } from './model.ts'
import { describe } from './workspace.ts'
import './answer.css'

type Run = (steps: Step[]) => void
const company = (code: string): Step => ({ type: 'company', code, section: '개요' })
const format = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 5 })
const sort = new Intl.Collator('ko-KR', { numeric: true })

function TableView({ table, run, back }: { table: TableData; run: Run; back?: () => void }) {
  const [column, setColumn] = useState(-1)
  const [descending, setDescending] = useState(false)
  const rows =
    column < 0
      ? table.rows
      : table.rows.toSorted((a, b) => {
          const left = a[column],
            right = b[column]
          if (left == null || right == null) return Number(left == null) - Number(right == null)
          const cmp =
            typeof left === 'number' && typeof right === 'number'
              ? left - right
              : sort.compare(String(left), String(right))
          return (descending ? -1 : 1) * cmp
        })
  const codes = [
    ...new Set(
      rows.flatMap((row) =>
        row.filter((cell): cell is string => typeof cell === 'string' && !!findListing(cell)),
      ),
    ),
  ]
  return (
    <div className="ai-data">
      <div className="row ai-caption">
        <strong>
          <CellText text={table.title} />
        </strong>
        <span className="push" />
        {back && <Button onClick={back}>그래프</Button>}
        <Button
          onClick={() =>
            download(
              new Blob([csv({ ...table, rows })], { type: 'text/csv;charset=utf-8' }),
              'stockdeck-table.csv',
            )
          }
        >
          CSV 저장
        </Button>
      </div>
      <div className="ai-scroll">
        <Table variant="report" aria-label={withoutCitations(table.title)}>
          <thead>
            <tr>
              {table.columns.map((name, i) => (
                <th
                  key={i}
                  aria-sort={column === i ? (descending ? 'descending' : 'ascending') : 'none'}
                >
                  <Button
                    aria-label={name}
                    onClick={() => {
                      setColumn(i)
                      setDescending(column === i && !descending)
                    }}
                  >
                    {name}
                    {column === i ? (descending ? ' ↓' : ' ↑') : ''}
                  </Button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((value, j) => {
                  const stock = findListing(value)
                  return (
                    <td key={j}>
                      {stock ? (
                        <Button
                          className="ai-link"
                          title={stock.name + ' 차트 열기'}
                          onClick={() => run([openChart(stock.code)])}
                        >
                          {stock.code} <Icon name="chart" size={12} />
                        </Button>
                      ) : typeof value === 'number' ? (
                        format.format(value)
                      ) : (
                        <CellText text={value ?? '—'} />
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      {codes.length > 1 && codes.length <= 7 && (
        <div className="ai-actions">
          <Button onClick={() => run([{ ...openChart(codes[0]!), compare: codes.slice(1) }])}>
            <Icon name="compare" size={14} />
            비교 차트
          </Button>
          {codes.length <= 4 && (
            <Button onClick={() => run(codes.map(openChart))}>나란히 보기</Button>
          )}
        </div>
      )}
    </div>
  )
}

function Stock({ stock, run }: { stock: Listing; run: Run }) {
  const source = useResource(resources(stock.code).candles, !!stock.quote)
  const bars = getBars(stock).slice(-30)
  const delta = change(stock)
  return (
    <div className="ai-data">
      <div className="row ai-caption">
        <strong>{stock.name}</strong>
        <small>{stock.code}</small>
        <small className="push">
          {stock.quote ? 'KRX' : '예시'} · {day(stock.quote?.time ?? sampleEnd)}
        </small>
      </div>
      <div className="row ai-price">
        <div>
          <b>{won(stock.price)}</b>
          <div className={tone(delta)}>{percent(delta)}</div>
        </div>
        {bars.length > 1 ? (
          <div className="ai-spark">
            <Trend
              label={stock.name + ' 최근 ' + bars.length + '거래일 종가'}
              lines={[
                {
                  values: bars.map((b) => b.close),
                  color: delta >= 0 ? reportChange.up : reportChange.down,
                },
              ]}
              fill
            />
          </div>
        ) : (
          <small>{source.loading ? '시세 조회 중…' : '시세 이력 없음'}</small>
        )}
      </div>
      <div className="ai-actions">
        <Button onClick={() => run([openChart(stock.code)])}>
          <Icon name="chart" size={14} />
          차트 열기
        </Button>
        <Button onClick={() => run([company(stock.code)])}>회사정보</Button>
      </div>
    </div>
  )
}

function Figure({ plot, run }: { plot: Extract<Block, { type: 'plot' }>; run: Run }) {
  const [table, setTable] = useState(false)
  return table ? (
    <TableView table={plotTable(plot)} run={run} back={() => setTable(false)} />
  ) : (
    <PlotView plot={plot} showTable={() => setTable(true)} />
  )
}

const MarkdownActions = createContext<Run | null>(null)
function Link({ href, children }: { href?: string; children?: ReactNode }) {
  const run = useContext(MarkdownActions)
  const ref = href?.match(/^\/source\/([1-9]\d{0,2})$/)
  if (ref) return <Citation number={Number(ref[1])} />
  const match = href?.match(/^\/(chart|company)\/([A-Z0-9]{6})$/)
  const stock = findListing(match?.[2])
  if (stock && run)
    return (
      <Button
        className="ai-link"
        onClick={() => run([match?.[1] === 'chart' ? openChart(stock.code) : company(stock.code)])}
      >
        {children}
      </Button>
    )
  if (href && /^https:\/\/dart\.fss\.or\.kr\/dsaf001\/main\.do\?rcpNo=\d{14}$/.test(href))
    return (
      <a className="ai-link" href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    )
  return children
}

function MarkdownTable({ children }: { children?: ReactNode }) {
  return (
    <div className="ai-scroll">
      <Table variant="report">{children}</Table>
    </div>
  )
}
const components = { a: Link, table: MarkdownTable }
const allowed = [
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'em',
  'del',
  'br',
  'blockquote',
  'ol',
  'ul',
  'li',
  'pre',
  'code',
  'hr',
  'a',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
]
export default function AnswerView({
  report,
  run,
  compose,
}: {
  report: ReportState
  run: Run
  compose?: (text: string) => void
}) {
  const { markdown, blocks } = report.answer
  return (
    <EvidenceView report={report} run={run}>
      <div className="ai-answer">
        {markdown && (
          <div className="ai-markdown">
            <MarkdownActions.Provider value={run}>
              <Markdown
                remarkPlugins={[remarkGfm]}
                skipHtml
                allowedElements={allowed}
                components={components}
              >
                {markdown}
              </Markdown>
            </MarkdownActions.Provider>
          </div>
        )}
        {blocks.map((block, i) => {
          switch (block.type) {
            case 'table':
              return <TableView key={i} table={block} run={run} />
            case 'plot':
              return <Figure key={i} plot={block} run={run} />
            case 'stock': {
              const stock = findListing(block.code)
              return stock ? (
                <Stock key={i} stock={stock} run={run} />
              ) : (
                <small key={i}>종목을 찾지 못했어요. {block.code}</small>
              )
            }
            case 'action': {
              const steps = compose
                ? block.steps
                : block.steps.filter((step) => step.type !== 'report')
              return (
                steps.length > 0 && (
                  <div className="ai-proposal" key={i}>
                    <Button onClick={() => run(steps)}>
                      <Icon name="forward" size={13} />
                      {block.label}
                    </Button>
                    <small>{steps.map(describe).join(' / ')}</small>
                  </div>
                )
              )
            }
            case 'followUp':
              return (
                compose && (
                  <Button key={i} className="ai-follow" onClick={() => compose(block.question)}>
                    {block.label}
                    <Icon name="forward" size={13} />
                  </Button>
                )
              )
            default:
              return null
          }
        })}
        {compose && (
          <div className="ai-actions">
            <Button onClick={() => run([{ type: 'report' }])}>
              <Icon name="report" size={14} />
              보고서로 열기
            </Button>
          </div>
        )}
      </div>
    </EvidenceView>
  )
}
