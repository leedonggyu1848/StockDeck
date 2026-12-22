import { api, type Bounds, type FlowHistory, type FlowKind, type StockFlow } from './api.ts'
import { dayMs } from './series.ts'

// 서버 제한은 양 끝 날짜를 포함해 3,660일이다. 최신 구간부터 읽어 최근 투자자 표를 보존한다.
export async function fetchFlows(
  code: string,
  { oldest, latest }: Bounds,
  kinds = '',
  progress?: (label: string) => void,
): Promise<FlowHistory> {
  const records = new Map<number, StockFlow>()
  const warnings = new Set<string>()
  const failedKinds = new Set<FlowKind>()
  const pages = Math.floor((latest - oldest) / (3660 * dayMs)) + 1
  let investors: FlowHistory['investors'] | undefined
  for (let page = 0; page < pages; page++) {
    if (pages > 1) progress?.(page + 1 + ' / ' + pages + ' 구간')
    const end = latest - page * 3660 * dayMs
    const start = Math.max(oldest, end - 3659 * dayMs)
    const data = await api<FlowHistory>(
      'stocks/' +
        code +
        '/flows?oldest=' +
        start +
        '&latest=' +
        end +
        (kinds ? '&kinds=' + kinds : ''),
    )
    investors ??= data.investors
    for (const row of data.records)
      if (row.time >= start && row.time <= end) records.set(row.time, row)
    for (const warning of data.warnings) warnings.add(warning)
    for (const kind of data.failedKinds ?? []) failedKinds.add(kind)
  }
  if (!investors) throw Error('수급 조회 기간을 확인하세요.')
  return {
    investors,
    records: [...records.values()].sort((a, b) => a.time - b.time),
    warnings: [...warnings],
    failedKinds: [...failedKinds],
  }
}
