import { newStockList } from '../market/stockList.ts'
import { selectPricing } from '../chart/options.ts'
import { live } from '../market/mode.ts'
import { chartState, defaultStudy, type ChartState } from '../chart/model.ts'
import { definition, type StudyId } from '../chart/studies/registry.ts'
import { findListing, samsung, type Listing } from '../market/catalog.ts'
import { group, type Axis, type Layout, type TabId } from './layout.ts'
import { defaults, type Links } from './links.ts'
import { initialWorkspace, type Theme, type Workspace } from './state.ts'

function split(axis: Axis, first: Layout, second: Layout, ratio = 0.5): Layout {
  return { kind: 'split', axis, ratio, first, second }
}
const panelsForTime = ['tab-five', 'tab-hour', 'tab-day', 'tab-week'] as const
function studyList(...keys: StudyId[]) {
  return keys.map((k) => defaultStudy(definition(k)))
}
function join(ids: readonly TabId[], fields = defaults): Links {
  const members: Links['members'] = {}
  for (const id of ids) members[id] = '파랑'
  return { members, groups: { 파랑: fields } }
}
function fourCharts(stock: Listing, theme: Theme): Workspace {
  const [five, hour, day, week] = panelsForTime
  const panels: Workspace['panels'] = {}
  const periods = live
    ? (['일', '월', '일', '주'] as const)
    : (['5분', '1시간', '일', '주'] as const)
  panelsForTime.forEach((id, i) => {
    panels[id] = {
      ...chartState(stock),
      interval: periods[i] ?? '일',
      ...(live && i === 0 ? { count: 30 } : {}),
      studies: studyList('ma', 'vol'),
    }
  })
  return {
    theme,
    panels,
    current: day,
    maximized: false,
    links: join(panelsForTime),
    layout: split(
      'column',
      split('row', group(five), group(hour)),
      split('row', group(day), group(week)),
    ),
  }
}
function chips(theme: Theme): Workspace {
  const first = chartState(samsung)
  const second = chartState(findListing('000660') ?? samsung)
  const setup = (chart: ChartState): ChartState => ({
    ...chart,
    compare: {
      codes: live ? [chart === first ? second.stock.code : first.stock.code] : ['KOSPI', 'sector'],
      anchor: null,
    },
    studies: studyList('ma', 'vol', 'relative'),
  })
  return {
    theme,
    current: 'tab-samsung',
    maximized: false,
    panels: { 'tab-samsung': setup(first), 'tab-sk': setup(second) },
    layout: split('row', group('tab-samsung'), group('tab-sk')),
    links: join(['tab-samsung', 'tab-sk'], ['십자선', '날짜', '확대', '봉 주기', '지표']),
  }
}
function financial(stock: Listing, theme: Theme): Workspace {
  return {
    theme,
    current: 'tab-finance',
    maximized: false,
    layout: split('row', group('tab-finance'), group('tab-data'), 0.62),
    panels: {
      'tab-finance': {
        ...chartState(stock),
        interval: '주',
        count: 200,
        studies: studyList('perBand', 'sales', 'profit', 'roe'),
      },
      'tab-data': { kind: 'company', stock, section: '재무' },
    },
    links: join(['tab-finance', 'tab-data']),
  }
}
export function stockBrowser(stock: Listing, theme: Theme): Workspace {
  const list = 'tab-market',
    price = 'tab-chart',
    company = 'tab-company'
  const chart = chartState(stock)
  return {
    theme,
    current: list,
    maximized: false,
    layout: split('row', group(list), split('row', group(price), group(company), 0.65), 0.25),
    panels: {
      [list]: newStockList(stock),
      [price]: { ...chart, display: selectPricing(chart.display, 'krx-raw') },
      [company]: { kind: 'company', stock, section: '개요' },
    },
    links: join([list, price, company], ['종목']),
  }
}

export function workspacePresets(stock: Listing, theme: Theme) {
  return [
    { name: '기본 · 차트와 회사정보, 채팅', state: { ...initialWorkspace(), theme } },
    ...(live
      ? [{ name: '시장 탐색 · 종목 목록과 차트, 회사정보', state: stockBrowser(stock, theme) }]
      : []),
    {
      name: live ? '4분할 · 최근 30봉 · 월 · 일 · 주' : '4분할 · 5분 · 1시간 · 일 · 주',
      state: fourCharts(stock, theme),
    },
    { name: '반도체 비교 · 삼성전자와 SK하이닉스', state: chips(theme) },
    { name: '재무 분석 · 실적과 밸류에이션', state: financial(stock, theme) },
  ]
}
