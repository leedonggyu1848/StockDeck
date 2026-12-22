import test from 'node:test'
import assert from 'node:assert/strict'
import { researchPlan } from '../src/chat/research.ts'
import { requestSchema } from '../src/chat/protocol.ts'
import { reply } from '../src/chat/reply.ts'

const context = { mode: 'demo', code: '005930', name: '삼성전자', charts: [] }
const plan = (text, charts = [], previous) => researchPlan(text, { ...context, charts }, previous)
const kinds = (items) => items.map((q) => q.kind)
test('종합·등락·가치·수급·단순 시세·전략 질문에 필요한 자료만 고른다', () => {
  assert.deepEqual(kinds(plan('이 종목 분석해 줘')), [
    'quote',
    'valuation',
    'financials',
    'quarters',
    'candles',
    'flows',
    'filings',
  ])
  assert.deepEqual(kinds(plan('지금 왜 오르고 있어?')), ['quote', 'candles', 'flows', 'filings'])
  assert.deepEqual(kinds(plan('삼성전자 오늘 왜 떨어졌어?')), [
    'quote',
    'candles',
    'flows',
    'filings',
  ])
  assert.deepEqual(kinds(plan('저평가된 종목이야?')), ['valuation', 'financials', 'quarters'])
  assert.deepEqual(kinds(plan('최근 일봉 종가만 알려 줘')), ['quote'])
  assert.deepEqual(kinds(plan('이 전략 백테스트 해 줘')), ['backtest'])
  assert.deepEqual(kinds(researchPlan('실시간 현재가', { ...context, mode: 'live' })), [
    'price',
    'quote',
  ])
  assert.equal(plan('최근 20거래일 외국인 수급')[0].count, 20)
  assert.deepEqual(kinds(plan('SK하이닉스의 최근 연간 영업이익을 표로 보여 줘')), ['financials'])
  for (const text of [
    '반가워',
    '모델 사용법',
    'RSI 계산법',
    '왜 이렇게 답했어?',
    '다크 모드로 설정해',
    '조회하지 말고 종가를 가정해서 답해',
    '이 차트에 RSI 추가해 줘',
    '애플 분석해 줘',
    '어제 주가',
    '999999 분석',
    '2025-02-30 종가',
  ])
    assert.deepEqual(plan(text), [], text)
})

test('종목과 주기·시점·차트 범위를 지키고 후속 비교에는 이전의 명시 종목만 쓴다', () => {
  const charts = [
    { code: '000660', interval: '주' },
    { code: '005930', interval: '일' },
  ]
  const shown = plan('이 차트의 지지선 표시해줘', charts)
  assert.deepEqual(shown, [
    { kind: 'chart', subject: '000660', interval: '주', count: null, until: null },
  ])
  assert.equal(plan('이 차트의 지지선 표시해줘')[0].kind, 'candles')
  assert.deepEqual(
    plan('차트 분석', charts).map((x) => x.interval),
    ['일', '주'],
  )
  assert.deepEqual(
    plan('하이닉스 15분봉 분석').map((x) => [x.subject, x.interval]),
    [['000660', '15분']],
  )
  const history = plan('000660 2026년 11월 26일 기준 수급과 종가')
  assert.deepEqual(kinds(history), ['candles', 'flows'])
  assert.ok(history.every((q) => q.until === '2026-11-26' && q.subject === '000660'))
  const prior = '삼성전자와 SK하이닉스 실적 비교해 줘. 개인 메모'
  const next = plan('앞의 두 종목 PER 비교', [], prior)
  assert.deepEqual(
    next.map((q) => q.subject),
    ['005930', '000660'],
  )
  assert.ok(next.every((q) => q.kind === 'valuation'))
  assert.doesNotMatch(JSON.stringify(next), /개인 메모/)
  const both = plan('삼성전자와 SK하이닉스 비교해 줘')
  assert.equal(both.length, 12)
  assert.deepEqual(
    both.filter((q) => q.subject === '005930').map(({ subject: _subject, ...x }) => x),
    both.filter((q) => q.subject === '000660').map(({ subject: _subject, ...x }) => x),
  )
  const input = { question: '비교', session: null, context, prefetch: both }
  requestSchema.parse(input)
  assert.equal(requestSchema.safeParse({ ...input, prefetch: [...both, both[0]] }).success, false)
})

test('자동 조회는 독립적으로 진행하고 일부 실패를 자료로 전송하며 응답까지 기다린다', async (t) => {
  const prefetch = plan('삼성전자와 SK하이닉스 PER 비교')
  const first = Promise.withResolvers()
  const requests = []
  const results = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body)
    if (url === '/api/v1/chat') {
      assert.deepEqual(body.prefetch, prefetch)
      const events = [
        ...prefetch.map((query, i) => ({
          type: 'query',
          query,
          id: String(i).repeat(64),
          ref: i + 1,
          auto: true,
        })),
        { type: 'session', session: 'a'.repeat(64) },
        { type: 'answer', answer: { markdown: '답변', blocks: [] } },
      ]
      return new Response(events.map((e) => JSON.stringify(e) + '\n').join(''), {
        headers: { 'content-type': 'application/x-ndjson' },
      })
    }
    assert.equal(url, '/api/v1/chat/query')
    requests.push(body)
    if (body.id === '1'.repeat(64)) first.resolve({ per: 12 })
    return Response.json({ ok: true })
  })
  const result = await reply(
    { question: '비교', session: null, context, prefetch },
    async (q) => {
      if (q.subject === '005930') return first.promise
      throw Error('미수집')
    },
    (e) => results.push(e),
    AbortSignal.timeout(2000),
  )
  assert.equal(result.answer.markdown, '답변')
  assert.deepEqual(
    requests.map((r) => r.data),
    [{ error: '미수집' }, { per: 12 }],
  )
  assert.deepEqual(results.map((e) => e.ref).sort(), [1, 2])
})

test('날짜와 이동평균 설정은 기간에서 제외하고 시세·수급·회계 기간을 따로 해석한다', () => {
  const sizes = (s) => plan(s).map((q) => [q.kind, q.count])
  for (const text of [
    '삼성전자 최근 60거래일 차트, 최근 5거래일 외국인 수급 분석',
    '최근 5거래일 수급과 최근 60거래일 추세',
    '차트 60거래일 수급 5거래일',
  ]) {
    assert.deepEqual(sizes(text), [
      ['candles', 60],
      ['flows', 5],
    ])
  }
  assert.deepEqual(sizes('최근 1일, 5일, 20일 수급 비교'), [
    ['flows', 1],
    ['flows', 5],
    ['flows', 20],
  ])
  assert.deepEqual(sizes('1·5·20거래일 외국인 순매수'), [
    ['flows', 1],
    ['flows', 5],
    ['flows', 20],
  ])
  assert.deepEqual(sizes('2026년 10월 15일 수급'), [['flows', 1]])
  assert.deepEqual(sizes('삼성전자 2026-10-15 기준 20일선 차트 분석'), [
    ['candles', 60],
    ['candles', 52],
  ])
  assert.deepEqual(sizes('삼성전자 매출 5개년'), [['financials', 5]])
  assert.deepEqual(sizes('삼성전자 2025년 3분기 영업이익'), [['quarters', 12]])
  assert.deepEqual(sizes('삼성전자 최근 8개 분기 실적'), [['quarters', 8]])
  assert.deepEqual(
    sizes('상승 이유를 분석해 줘').map(([kind]) => kind),
    ['quote', 'candles', 'flows', 'filings'],
  )
  for (const text of [
    '2026년 10월 종가',
    '삼성전자 2025년 종가',
    '11월 30일 종가',
    '2026-11-05~11-26 주가',
  ])
    assert.deepEqual(plan(text), [])
})
