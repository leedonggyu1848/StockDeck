import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Workspace } from '../workspace/state.ts'
import type { TabId } from '../workspace/layout.ts'
import type { EventPeriod, AfterBasis } from './filingPrices.ts'
import type { FilingTopic } from './filingList.ts'
import type { CompanyState } from './model.ts'
import type { Basis as ReportBasis } from './earningsComparison.ts'
import type { CashMetric, CashSpan } from './cashWindows.ts'
import type { PositionField } from './stockPosition.ts'
import type { Basis, Key } from './indicators.ts'

type Settings = {
  scroll: number
  positionOpen: boolean
  companyBriefOpen: boolean
  companyBriefUnit: '총액' | '매출 100원당'
  positionSpan: '60일' | '250일'
  positionField: PositionField
  filing: string
  eventOpen: boolean
  eventBasis: AfterBasis
  eventTime: number
  eventDay: { time: number; column: EventPeriod; offset: number } | null
  eventColumn: EventPeriod
  filingTopic: FilingTopic
  filingShown: Record<string, number>
  query: string
  year: number
  limit: number
  years: number
  basis: Basis
  view: string
  scale: string
  pinned: number | null
  group: string
  comparison: string
  custom: Key[]
  demoMetric: 'sales' | 'profit'
  metric: 'sales' | 'profit' | 'net' | 'margin'
  statement: '연간' | '분기' | '최근 4분기'
  reportSelection: Partial<Record<Settings['statement'], string>>
  reportBasis: ReportBasis
  reportOpen: boolean
  reportView: '실적' | '전년 대비'
  profitOpen: boolean
  profitStep: number
  cashOpen: boolean
  reportPane: '기본' | '이익과 현금' | '분기 누적'
  fiscalView: '개별 분기' | '1분기부터 누적'
  cashMetric: CashMetric
  cashSpan: CashSpan
  cashUnit: '매출 100원당' | '총액'
  period: number
  scope: '종목' | 'KOSPI' | 'KOSDAQ' | '금액 순위'
  detail: boolean
}

function createVisit() {
  const values: Partial<Settings> = {}
  return {
    get: <K extends keyof Settings>(key: K) => values[key],
    set<K extends keyof Settings>(key: K, value: Settings[K]) {
      values[key] = value
    },
  }
}
type Visit = ReturnType<typeof createVisit>
type Visits = Map<TabId, Map<string, Visit>>
const History = createContext<Visits | null>(null)
export const CurrentVisit = createContext<Visit | null>(null)

// 비활성 탭의 데이터 구독은 해제한다. 필터와 검색어는 이 작업 창을 닫을 때까지만 기억한다.
export function CompanyVisits({
  panels,
  children,
}: {
  panels: Workspace['panels']
  children: ReactNode
}) {
  // 탭이 비활성화되어도 같은 Map을 사용한다. 검색·스크롤 중에는 작업 공간을 다시 그리지 않는다.
  // oxlint-disable-next-line react/hook-use-state
  const [visits] = useState<Visits>(() => new Map())
  useEffect(() => {
    for (const id of visits.keys()) if (panels[id]?.kind !== 'company') visits.delete(id)
  }, [panels, visits])
  return <History.Provider value={visits}>{children}</History.Provider>
}

export function useVisitState<K extends keyof Settings>(
  key: K,
  initial: Settings[K] | (() => Settings[K]),
) {
  const visit = useContext(CurrentVisit)
  const [value, setValue] = useState<Settings[K]>(visit?.get(key) ?? initial)
  useLayoutEffect(() => visit?.set(key, value), [visit, key, value])
  return [value, setValue] as const
}

export function useCompanyVisit(id: TabId, code: string, section: CompanyState['section']) {
  const history = useContext(History)
  const key = code + '/' + section
  const visit = useMemo(() => history?.get(id)?.get(key) ?? createVisit(), [history, id, key])
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (history) {
      const tab = history.get(id) ?? new Map<string, Visit>()
      tab.set(key, visit)
      history.set(id, tab)
    }
    const el = scroll.current
    if (!el) return
    // 창 크기와 글자 밀도에 따라 달라지는 고정 탭 높이만큼만 스크롤 공간을 비운다.
    const nav = el.querySelector<HTMLElement>('.company-nav')
    const updateInset = () => {
      if (nav) el.style.scrollPaddingTop = nav.offsetHeight + 'px'
    }
    const navObserver = new ResizeObserver(updateInset)
    if (nav) {
      updateInset()
      navObserver.observe(nav)
    }
    const position = visit.get('scroll') ?? 0
    el.scrollTop = position
    const remember = () => visit.set('scroll', el.scrollTop)
    el.addEventListener('scroll', remember)
    // 내용이 늦게 채워지면 높이가 확보될 때까지 기다린다. 사용자가 움직인 뒤에는 개입하지 않는다.
    const content = el.querySelector('.company-content')
    const observer = new ResizeObserver(() => {
      el.scrollTop = position
      if (el.scrollTop >= position) observer.disconnect()
    })
    if (content && el.scrollTop < position) observer.observe(content)
    const cancel = () => observer.disconnect()
    el.addEventListener('wheel', cancel)
    el.addEventListener('touchstart', cancel)
    el.addEventListener('keydown', cancel)
    return () => {
      observer.disconnect()
      navObserver.disconnect()
      el.removeEventListener('scroll', remember)
      el.removeEventListener('wheel', cancel)
      el.removeEventListener('touchstart', cancel)
      el.removeEventListener('keydown', cancel)
    }
  }, [history, id, key, visit])
  return { scroll, visit }
}
