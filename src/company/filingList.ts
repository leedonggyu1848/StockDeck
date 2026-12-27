import { receiptUrl, type Filing } from '../market/api.ts'
import { day } from '../market/format.ts'
import { csv } from '../ui/csv.ts'

// OpenDART의 공식 유형 대신 화면에 공개하는 공시명 키워드다. 한 공시가 여러 주제에 속할 수 있다.
export const filingTopics = [
  {
    name: '실적·정기보고',
    words: [
      '사업보고서',
      '분기보고서',
      '반기보고서',
      '잠정실적',
      '영업실적',
      '매출액또는손익',
      '감사보고서제출',
    ],
  },
  { name: '배당·자사주', words: ['배당', '자기주식', '자사주', '주식소각'] },
  { name: '계약·투자', words: ['계약', '투자', '출자', '영업양수', '영업양도', '타법인주식'] },
  { name: '증자·감자·사채', words: ['증자', '감자', '사채', '신주인수권', '자본감소'] },
  {
    name: '지분 변동',
    words: ['보유상황', '소유상황', '소유주식변동', '최대주주변경', '특정증권등거래계획'],
  },
  { name: '주총·기업설명회', words: ['주주총회', '기업설명회', '의결권대리행사'] },
  { name: '정정·취소', words: ['정정', '취소', '철회'] },
] as const

export type FilingTopic = (typeof filingTopics)[number]['name'] | '전체'
export type FilingGroup = { first: Filing; items: Filing[] }
const simplify = (text: string) =>
  text
    .replaceAll('ㆍ', '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

export function indexFilings(records: readonly Filing[]) {
  return records.map((entry) => {
    const title = simplify(entry.title)
    const topics = filingTopics
      .filter((t) => t.words.some((word) => title.includes(word)))
      .map((t) => t.name)
    return { entry, topics, search: title + ' ' + simplify(entry.filer) }
  })
}

export function filingList(
  index: ReturnType<typeof indexFilings>,
  query: string,
  topic: FilingTopic,
) {
  const terms = query.trim().split(/\s+/).map(simplify).filter(Boolean)
  const counts = new Map<FilingTopic, number>()
  const groups = new Map<string, FilingGroup>()
  const rows: Filing[] = []
  let matches = 0
  for (const { entry, topics, search } of index) {
    if (!terms.every((term) => search.includes(term))) continue
    matches++
    for (const name of topics) counts.set(name, (counts.get(name) ?? 0) + 1)
    if (topic !== '전체' && !topics.includes(topic)) continue
    rows.push(entry)
    const key = entry.time + ' ' + entry.title
    const group = groups.get(key)
    if (group) group.items.push(entry)
    else groups.set(key, { first: entry, items: [entry] })
  }
  return { rows, groups: [...groups.values()], counts, matches }
}

export function filingsCsv(code: string, rows: readonly Filing[]) {
  return csv({
    columns: ['종목코드', '접수일(KST)', '공시명', '제출인', '접수번호', '원문', '출처'],
    rows: rows.map((r) => [
      code,
      day(r.time).replaceAll('.', '-'),
      r.title,
      r.filer,
      r.receipt,
      receiptUrl(r.receipt),
      'OpenDART',
    ]),
  })
}
