export type Quote = {
  time: number
  code: string
  name: string
  market: 'KOSPI' | 'KOSDAQ'
  price: number
  previous: number
  rate?: number | null
  division?: string | null
  capRank?: number | null
  amountRank?: number | null
  capitalization: number
  volume: number
  amount: number
  shares: number
}

export type Listing = {
  code: string
  name: string
  alias: string
  market: 'KOSPI' | 'KOSDAQ'
  sector: string
  color: string
  mark: string
  price: number
  previous: number
  // 시가총액, 연간 매출, 영업이익 단위는 억 원
  capitalization: number
  quote?: Quote
  archived?: boolean
}

type SampleListing = Listing & {
  description: string
  sales: number
  profit: number
  per: number
  pbr: number
  dividend: number
}

const demoSamsung: SampleListing = {
  code: '005930',
  name: '삼성전자',
  alias: 'Samsung Electronics',
  market: 'KOSPI',
  sector: '반도체',
  description: '메모리와 시스템 반도체, 스마트폰, TV 및 생활가전을 생산해요.',
  color: '#2856d6',
  mark: 'S',
  price: 75300,
  previous: 74100,
  capitalization: 4495200,
  sales: 3008700,
  profit: 328100,
  per: 14.2,
  pbr: 1.3,
  dividend: 1444,
}

const samples: readonly SampleListing[] = [
  demoSamsung,
  {
    code: '000660',
    name: 'SK하이닉스',
    alias: '에스케이하이닉스 SK hynix',
    market: 'KOSPI',
    sector: '반도체',
    description: '서버와 모바일 기기에 쓰이는 DRAM과 NAND 플래시 등 메모리 반도체를 생산해요.',
    color: '#d44532',
    mark: 'SK',
    price: 184200,
    previous: 180000,
    capitalization: 1341000,
    sales: 661930,
    profit: 234670,
    per: 10.8,
    pbr: 1.86,
    dividend: 2200,
  },
  {
    code: '005380',
    name: '현대차',
    alias: '현대자동차 Hyundai',
    market: 'KOSPI',
    sector: '자동차',
    description: '승용차와 상용차, 전기차를 개발하고 생산하며 차량 관련 금융 서비스도 제공해요.',
    color: '#275b97',
    mark: 'H',
    price: 247500,
    previous: 250500,
    capitalization: 518220,
    sales: 1752310,
    profit: 142400,
    per: 5.2,
    pbr: 0.62,
    dividend: 11000,
  },
  {
    code: '035420',
    name: 'NAVER',
    alias: '네이버',
    market: 'KOSPI',
    sector: '인터넷',
    description: '검색과 온라인 쇼핑, 광고, 콘텐츠 및 클라우드 서비스를 운영해요.',
    color: '#04944f',
    mark: 'N',
    price: 181000,
    previous: 180000,
    capitalization: 290400,
    sales: 107380,
    profit: 19790,
    per: 19.8,
    pbr: 1.22,
    dividend: 1130,
  },
  {
    code: '035720',
    name: '카카오',
    alias: 'Kakao',
    market: 'KOSPI',
    sector: '인터넷',
    description: '메신저를 기반으로 광고와 커머스, 결제, 모빌리티, 콘텐츠 서비스를 운영해요.',
    color: '#cf9516',
    mark: 'K',
    price: 42100,
    previous: 42500,
    capitalization: 187100,
    sales: 78740,
    profit: 4910,
    per: 45.2,
    pbr: 1.7,
    dividend: 68,
  },
  {
    code: '068270',
    name: '셀트리온',
    alias: 'Celltrion',
    market: 'KOSPI',
    sector: '바이오',
    description: '항체 치료제와 바이오시밀러를 개발하고 생산해 세계 시장에 판매해요.',
    color: '#099574',
    mark: 'CT',
    price: 193500,
    previous: 191000,
    capitalization: 421700,
    sales: 35570,
    profit: 4920,
    per: 67.4,
    pbr: 2.35,
    dividend: 750,
  },
  {
    code: '373220',
    name: 'LG에너지솔루션',
    alias: '엘지에너지솔루션 LG Energy Solution',
    market: 'KOSPI',
    sector: '이차전지',
    description: '전기차와 에너지 저장 장치에 쓰이는 배터리 셀과 모듈을 제조해요.',
    color: '#ae275a',
    mark: 'LG',
    price: 387000,
    previous: 395500,
    capitalization: 905580,
    sales: 256200,
    profit: 5750,
    per: 90.5,
    pbr: 3.3,
    dividend: 0,
  },
  {
    code: '000270',
    name: '기아',
    alias: 'Kia 기아자동차',
    market: 'KOSPI',
    sector: '자동차',
    description: '승용차와 다목적 차량, 전기차를 생산하고 판매해요.',
    color: '#55617c',
    mark: 'K',
    price: 109200,
    previous: 108000,
    capitalization: 432500,
    sales: 1074480,
    profit: 126670,
    per: 4.6,
    pbr: 0.79,
    dividend: 6500,
  },
  {
    code: '105560',
    name: 'KB금융',
    alias: '케이비금융 KB',
    market: 'KOSPI',
    sector: '금융',
    description: '은행과 증권, 보험, 자산운용 등 금융 계열사를 관리하는 지주회사예요.',
    color: '#b9821a',
    mark: 'KB',
    price: 90200,
    previous: 89900,
    capitalization: 351600,
    sales: 815300,
    profit: 82110,
    per: 6.7,
    pbr: 0.6,
    dividend: 3174,
  },
  {
    code: '207940',
    name: '삼성바이오로직스',
    alias: 'Samsung Biologics',
    market: 'KOSPI',
    sector: '바이오',
    description: '바이오 의약품의 개발과 생산을 위탁받아 지원해요.',
    color: '#3153b6',
    mark: 'SB',
    price: 1025000,
    previous: 1030000,
    capitalization: 729500,
    sales: 45470,
    profit: 13200,
    per: 63.9,
    pbr: 6.8,
    dividend: 0,
  },
  {
    code: '086520',
    name: '에코프로',
    alias: 'Ecopro',
    market: 'KOSDAQ',
    sector: '이차전지',
    description: '양극재와 배터리 재활용, 대기 환경 기술 관련 계열사를 관리해요.',
    color: '#3178bd',
    mark: 'E',
    price: 92800,
    previous: 95200,
    capitalization: 123550,
    sales: 31500,
    profit: 1820,
    per: 55.2,
    pbr: 4.7,
    dividend: 100,
  },
  {
    code: '247540',
    name: '에코프로비엠',
    alias: 'Ecopro BM',
    market: 'KOSDAQ',
    sector: '이차전지',
    description: '전기차와 전동 공구용 고니켈 양극재를 개발하고 생산해요.',
    color: '#305ea2',
    mark: 'BM',
    price: 146700,
    previous: 142500,
    capitalization: 143470,
    sales: 27600,
    profit: 1440,
    per: 83.2,
    pbr: 6.5,
    dividend: 0,
  },
  {
    code: '196170',
    name: '알테오젠',
    alias: 'Alteogen',
    market: 'KOSDAQ',
    sector: '바이오',
    description: '바이오 의약품의 투여 방법을 개선하는 기술을 개발하고 기술 이전 사업을 진행해요.',
    color: '#0c9189',
    mark: 'A',
    price: 365000,
    previous: 361000,
    capitalization: 194300,
    sales: 1100,
    profit: 460,
    per: 192.4,
    pbr: 19.2,
    dividend: 0,
  },
  {
    code: '028300',
    name: 'HLB',
    alias: '에이치엘비',
    market: 'KOSDAQ',
    sector: '바이오',
    description: '항암제 후보 물질의 임상 개발과 헬스케어 사업을 진행해요.',
    color: '#c44f60',
    mark: 'H',
    price: 62400,
    previous: 64200,
    capitalization: 82000,
    sales: 880,
    profit: -610,
    per: 0,
    pbr: 5.2,
    dividend: 0,
  },
  {
    code: '041510',
    name: '에스엠',
    alias: 'SM Entertainment',
    market: 'KOSDAQ',
    sector: '엔터테인먼트',
    description: '아티스트 매니지먼트, 음반 제작, 공연과 팬 콘텐츠 사업을 운영해요.',
    color: '#b560a4',
    mark: 'SM',
    price: 122500,
    previous: 121000,
    capitalization: 28600,
    sales: 9860,
    profit: 870,
    per: 25.2,
    pbr: 2.93,
    dividend: 400,
  },
  {
    code: '035900',
    name: 'JYP Ent.',
    alias: '제이와이피 엔터테인먼트',
    market: 'KOSDAQ',
    sector: '엔터테인먼트',
    description: '가수를 발굴하고 음원과 음반을 제작하며 공연, 라이선스 사업을 운영해요.',
    color: '#2384ab',
    mark: 'J',
    price: 73500,
    previous: 74600,
    capitalization: 26120,
    sales: 6020,
    profit: 1280,
    per: 21.6,
    pbr: 5.3,
    dividend: 580,
  },
]

export let samsung: Listing = demoSamsung
export let listings: readonly Listing[] = samples
let byCode = new Map(listings.map((stock) => [stock.code, stock]))

export function sampleDetails(stock: Listing) {
  const sample = samples.find((item) => item.code === stock.code)
  if (!sample || stock.quote) throw Error('예시 종목에서만 사용할 수 있어요.')
  return sample
}

export function installCatalog(quotes: Quote[], archive: Quote[] = []) {
  if (!quotes.length) throw Error('저장된 KRX 시세가 없어요.')
  const palette = ['#4961cd', '#278391', '#b05370', '#9762cc', '#298763', '#cf7434']
  const all = [...quotes, ...archive].map((quote, i) => {
    const logo = samples.find((s) => s.code === quote.code)
    return {
      ...quote,
      quote,
      archived: i >= quotes.length,
      alias: logo?.alias ?? '',
      mark: logo?.mark ?? quote.name.charAt(0),
      color: logo?.color ?? palette[i % palette.length] ?? '#4961cd',
      sector: '',
    }
  })
  // 검색과 전체 종목 분석은 최신 거래일 기준, 과거 시세는 저장한 탭의 복원에만 사용한다.
  listings = all.slice(0, quotes.length)
  byCode = new Map(all.map((stock) => [stock.code, stock]))
  samsung = listings.find((s) => s.code === '005930') ?? listings[0]!
  index = makeIndex()
}

export function findListing(code: unknown) {
  return typeof code === 'string' ? byCode.get(code) : undefined
}

const normalize = (text: string) => text.toLowerCase().replace(/[\s.]/g, '')
const initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
function initialSound(text: string) {
  return text.replace(/[가-힣]/g, (c) =>
    initials.charAt(Math.floor((c.charCodeAt(0) - 44032) / 588)),
  )
}

function makeIndex() {
  return listings.map((stock) => {
    const { code, name, alias, market } = stock
    return {
      stock,
      terms: [code, name, alias, market, initialSound(name), initialSound(alias)].map(normalize),
    }
  })
}
let index = makeIndex()
export function searchStocks(text: string) {
  const query = normalize(text)
  if (!query) return listings
  const exact: Listing[] = [],
    prefix: Listing[] = [],
    other: Listing[] = []
  for (const { stock, terms } of index) {
    if (terms.includes(query)) exact.push(stock)
    else if (terms.some((v) => v.startsWith(query))) prefix.push(stock)
    else if (terms.some((v) => v.includes(query))) other.push(stock)
  }
  return [...exact, ...prefix, ...other]
}
