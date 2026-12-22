import test from 'node:test'
import assert from 'node:assert/strict'
import { initialWorkspace } from '../src/workspace/state.ts'
import { restorePanel } from '../src/workspace/storage.ts'
import { samsung } from '../src/market/catalog.ts'
import { project, sourceLabel } from '../src/chat/project.ts'
import { maxExamples, reviewSchema } from '../src/chat/review.ts'
import { verifyAnswer } from '../src/chat/verification.ts'
import { openChart } from '../src/chat/chartActions.ts'

const { query } = project(initialWorkspace(), samsung)
async function load(ref, kind, subject = '005930', count = null, interval = null, until = null) {
  const spec = { kind, subject, count, interval, until }
  return { ref, query: spec, data: await query(spec, AbortSignal.timeout(3000)) }
}
const chart = await load(1, 'candles', '005930', 128, '일')
const quote = await load(2, 'quote')
const other = await load(3, 'quote', '000660')
const valuation = await load(4, 'valuation')
const annual = await load(5, 'financials', '005930', 3)
const quarterly = await load(6, 'quarters', '005930', 5)
const weekly = await load(7, 'candles', '005930', 52, '주')
const funds = await load(8, 'flows', '005930', 5)
function verify(markdown, evidence, blocks = []) {
  const result = verifyAnswer({ markdown, blocks }, evidence)
  if (result) reviewSchema.parse(result)
  return result
}
function statuses(review, match, mismatch, unknown) {
  assert.deepEqual(
    [review.match, review.mismatch, review.unknown],
    [match, mismatch, unknown],
    JSON.stringify(review.checks),
  )
}
const table = (title, columns, ...rows) => ({ type: 'table', title, columns, rows })
test('본문·표·그래프에서 단위와 반올림을 허용하며 실제 지표가 틀린 위치를 근거 번호와 함께 알려 준다', () => {
  const report = verify(
    '삼성전자 종가는 **75,300원**, 거래량 1,425.53만 주입니다. [근거 2](/source/2)\n\n일봉 RSI(14)는 70.63, 20일선은 69,720원입니다. [근거 1](/source/1)',
    [quote, chart],
    [
      table(
        '일봉 지표',
        ['종목', '코드', 'RSI(14)', 'MACD', '종가 (원)'],
        ['삼성전자', '005930', 71.63, 3116.5, 75300],
      ),
      {
        type: 'plot',
        title: '최근 종가',
        kind: 'bar',
        unit: '원',
        labels: ['2026-11-30'],
        series: [{ name: '삼성전자', values: [75301] }],
      },
    ],
  )
  statuses(report, 6, 2, 0)
  const [bad, bar] = report.checks
  assert.match(bad.where, /표 일봉 지표 · 1행 RSI/)
  assert.match(bad.actual, /70.63338/)
  assert.equal(bad.ref, 1)
  assert.match(bar.where, /그래프/)
  assert.match(bar.actual, /75,300원/)
  assert.deepEqual(
    report.sources.map((s) => s.ref),
    [1, 2],
  )
  assert.doesNotMatch(JSON.stringify(report), /volumeProfile|drawings|indicators|confidence/)
})
test('종목이 다르거나 지표 설정·주기·날짜·근거가 모호할 때 우연히 같은 숫자를 근거로 삼지 않는다', () => {
  const e = [chart, weekly, quote, other]
  const answer = [
    'SK하이닉스 종가 75,300원.',
    '삼성전자 종가 184,200원.',
    '종가 75,300원.',
    '삼성전자 RSI 70.63.',
    '일봉 RSI(9)는 70.63입니다.',
    '2026-12-01 삼성전자 종가 75,300원.',
    '종가 75,300원. [근거 3](/source/3)',
    'SK하이닉스 종가 184,200원. [근거 2](/source/2)',
    '외국인 75,300주.',
    '일봉 RSI(14) 70.63 [근거 1](/source/1)',
  ]
  const review = verify(answer.join('\n'), e)
  statuses(review, 1, 3, 6)
  assert.ok(
    review.checks.filter((c) => c.status === 'mismatch').every((c) => [1, 2, 3].includes(c.ref)),
  )
  statuses(
    verify('', e, [
      table(
        '두 종목 종가',
        ['종목', '코드', '종가(원)'],
        ['삼성전자', '005930', 75300],
        ['SK하이닉스', '000660', 184200],
      ),
    ]),
    2,
    0,
    0,
  )
})
test('금액 단위와 회계 기간, 수익성, 매출과 이익을 분리하고 연간 실적과 당시 주가 기준을 구분한다', () => {
  const e = [annual, quarterly, valuation]
  const report = verify(
    '2025년 연간 매출 300조 8,700억 원, 영업이익 32.81조 원, 영업이익률 10.9%. [근거 5](/source/5)\nPER은 14.2배, PBR 1.3배, 시가총액 449.52조 원. [근거 4](/source/4)',
    e,
    [
      table(
        '연간 실적',
        ['연도', '영업이익(억 원)', '매출(조 원)'],
        ['2025', 328100, 300.87],
        ['2024', 352291, 302.247],
      ),
      table('2026년 분기 실적', ['구분', '영업이익(억 원)'], ['3분기', 347068]),
      table('연간 주당 정보', ['지표', '값'], ['EPS', '5,303원'], ['PER', '14.2%']),
    ],
  )
  statuses(report, 12, 1, 0)
  statuses(verify('EPS 5,303원', e), 0, 0, 1)
  assert.match(report.checks[0].claim, /PER 14.2%/)
  const wrong = verify('2025년 연간 매출 32.81조 원. [근거 5](/source/5)', e)
  statuses(wrong, 0, 1, 0)
  assert.match(wrong.checks[0].actual, /3,008,700억 원/)
})
test('수급의 부호·거래일 수·날짜·단위가 일치하는지 확인한다', () => {
  const total = funds.data.result.totals
  const q = funds.query
  const report = verify(
    '최근 5거래일 외국인 순매수 ' +
      total.foreign +
      '억 원, 기관 ' +
      total.institute +
      '억 원.\n2026-11-30 외국인 373억 원 순매도.\n2026-11-30 외국인 -373주.\n20거래일 개인 ' +
      total.retail +
      '억 원.',
    [funds],
  )
  statuses(report, 3, 1, 1)
  const source = sourceLabel(q, funds.data, samsung)
  assert.match(source, /2026-11-24 ~ 2026-11-30 · 5거래일 · 순매수 억 원/)
  assert.match(
    sourceLabel(chart.query, chart.data, samsung),
    /예시 수정주가.*일봉 128개.*~ 2026-11-30/,
  )
  assert.match(sourceLabel(annual.query, annual.data, samsung), /공개일.*2026-03-31 · 3건/)
  assert.match(sourceLabel(valuation.query, valuation.data, samsung), /2026-11-30 · 1거래일/)
  assert.match(sourceLabel(q, { error: 'private' }, samsung), /5건 요청 · 조회 실패/)
  assert.doesNotMatch(sourceLabel(q, { error: 'private' }, samsung), /private/)
})
test('가정과 매개변수를 관측값으로 다루지 않고 빈 결과·실패·없는 번호를 표시한다', () => {
  assert.equal(
    verify('RSI(14)가 70을 넘으면 점검합니다. 종목코드는 005930. 2026년 11월 30일 기준입니다.', []),
    undefined,
  )
  const missing = verify(
    '종가 75,300원. [근거 1](/source/1)\n[근거 2](/source/2) [가짜](/source/99)',
    [
      { ...quote, ref: 1, data: { error: 'private' } },
      { ...annual, ref: 2, data: { result: { rows: [] } } },
    ],
  )
  statuses(missing, 0, 0, 4)
  assert.ok(missing.sources.every((s) => !s.available))
  assert.doesNotMatch(JSON.stringify(missing), /private/)
  statuses(verify('PER 14.20배.', []), 0, 0, 1)
})
test('마크다운 표 및 차트 도형의 가격과 날짜를 대조하며 다른 기준의 봉을 사용하지 않는다', () => {
  const markdown = '| 지표 | 값 |\n| --- | ---: |\n| RSI(14) | 70.63 |\n| 5일선 | 74,121원 |'
  const point = chart.data.result.pivots[0]
  const anchor = { date: point.date, price: point.price }
  const report = verify(
    markdown,
    [chart],
    [
      {
        type: 'action',
        label: '도형',
        steps: [
          {
            ...openChart('005930'),
            interval: '일',
            drawings: [
              { kind: 'horizontal', start: anchor, end: null, text: '지지' },
              {
                kind: 'horizontal',
                start: { date: '2026-12-01', price: anchor.price },
                end: null,
                text: '지지',
              },
            ],
          },
        ],
      },
    ],
  )
  statuses(report, 2, 1, 1)
})
test('대조 결과의 저장 크기를 제한하고 보고서·대화에서 이전 형식과 올바르지 않은 메타데이터를 복원한다', () => {
  const answer = {
    markdown: '종가 75,300원.\n'.repeat(maxExamples + 2) + '종가 40,000원.',
    blocks: [],
  }
  const review = verify(answer.markdown, [quote])
  statuses(review, maxExamples + 2, 1, 0)
  assert.equal(review.checks.length, maxExamples)
  assert.equal(review.checks[0].status, 'mismatch')
  const saved = { stock: '005930', answer, review, sources: ['[2] 일봉 시세'] }
  const panel = restorePanel({ ...saved, kind: 'report', title: '보고서' })
  assert.deepEqual(panel.review, review)
  const chat = restorePanel({
    kind: 'chat',
    stock: '005930',
    draft: '',
    questions: [
      { ...saved, text: '종가' },
      { stock: '005930', text: '과거 답변', answer },
      {
        ...saved,
        review: { ...review, sources: [{ ref: 99, lines: ['https://example.org'] }] },
        text: '오류',
      },
    ],
  })
  assert.deepEqual(chat.questions[0].review, review)
  assert.equal(chat.questions[1].review, undefined)
  assert.equal(chat.questions[2].review, undefined)
  assert.ok(chat.questions[2].answer)
})

test('축약 날짜 범위와 직전 고저점의 관측일을 구분하고 MACD 두 값·전년 대비 변화율을 각각 대조한다', () => {
  const report = verify(
    '최근 60거래일(2026-09-08~11-30) 11월 30일 종가 75,300원, RSI는 70을 다시 넘었습니다. 마지막 거래량 1,425만 주.',
    [chart, annual],
    [
      table(
        '일봉 (2026-11-30 기준)',
        ['항목', '값'],
        ['MACD선 / 시그널', '3,116.50 / 2,828.20'],
        ['지지 후보', '71,700원'],
        ['저항 후보', '77,100원'],
      ),
      table(
        '연간 비교',
        ['종목', '2025년 영업이익 (억 원)', '전년 대비 영업이익'],
        ['삼성전자 (005930)', 328100, '−6.87%'],
      ),
      table('연간 실적', ['연도', '영업이익(억 원)'], [2024, 352291]),
    ],
  )
  statuses(report, 9, 0, 0)
  const wrong = verify(
    '거래량 1,424만 주.',
    [chart, annual],
    [
      table('연간 실적', ['연도', '영업이익(억 원)'], [2025, 352291]),
      table('일봉', ['항목', '값'], ['MACD선 / 시그널', '2,828.20 / 3,116.50']),
    ],
  )
  statuses(wrong, 0, 4, 0)
})

test('시장과 업종의 비교 기준일, 순매도·실적 감소의 부호, 거래일별 고저가를 구별한다', () => {
  const e = [chart, funds, annual, quarterly]
  const result = verify(
    [
      '최근 5거래일 수급을 확인했어요. 주가는 11월 23일 종가 대비 같은 기간 KOSPI 동일가중 수익률 1.33%를 웃돌았습니다. 업종 동일가중 수익률 2.01%입니다.',
      '마지막 거래일 외국인 373억 원 순매도, 기관 523억 원 순매수.',
      '2026년 3분기 매출은 전년 동기 대비 1.61%, 영업이익 11.84% 감소했습니다.',
      '2025년 연간 매출은 전년보다 0.46% 감소했습니다.',
      '11월 23일 고가 77,100원, 11월 26일 저가 71,700원.',
      '종가는 5·20·60일선을 웃돕니다.',
    ].join('\n'),
    e,
  )
  statuses(result, 9, 0, 0)
  const wrong = verify(
    '5거래일 KOSPI 동일가중 수익률 2.01%.\n5거래일 코스닥 수익률 1.33%.\n2026년 3분기 전년 동기 대비 영업이익 11.84% 증가했습니다.\n마지막 거래일 외국인 373억 원 순매수.',
    e,
  )
  statuses(wrong, 0, 3, 1)
})

test('표 제목의 근거를 값과 연결하고 순번을 가격으로 해석하지 않는다', () => {
  const reviewed = verify(
    '지지·저항은 1차 지지 11월 26일 저점 71,700원과 11월 23일 고점 77,100원입니다.',
    [chart],
    [
      table('최근 일봉 [근거 1](/source/1)', ['지표', '직전 20봉 평균 대비'], ['거래량', '1.11배']),
      table('예시 [근거 16](/source/16)', ['항목', '값'], ['종가', '75,300원']),
    ],
  )
  statuses(reviewed, 3, 0, 2)
  assert.doesNotMatch(JSON.stringify(reviewed.checks), /\/source\/|저항 1차?"/)
})
test('단일 거래일과 누적 수급이 함께 있는 답변에서 축약 날짜·하루·합계를 분리한다', () => {
  const result = verify(
    [
      '최근 5거래일(2026-11-24~11-30)에는 외국인 2,183억 원 순매수였습니다. 다만 11-30 하루만 보면 외국인은 373억 원 순매도였습니다. [근거 8](/source/8)',
      '11/30 외국인 -373억 원.',
      '최근 5거래일(11월 24~30일) 외국인 2,183억 원 순매수.',
      '최근 5거래일(2026년 11월 24~30일) 기관 163억 원 순매수.',
      '하루 외국인 순매도 373억 원.',
      '기간 합계 외국인 +2,183억 원.',
      '외국인 373억 원 순매도.',
      '11-30 외국인 2,183억 원.',
    ].join('\n'),
    [funds],
  )
  statuses(result, 7, 1, 1)
  assert.match(result.checks[0].actual, /1거래일.*-373억 원/)
})
