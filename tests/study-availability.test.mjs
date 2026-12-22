import {
  isStudyAvailable,
  isChatStudy,
  requiredFlowKinds,
} from '../src/chart/studies/availability.ts'
import { definition } from '../src/chart/studies/registry.ts'
import { studyTemplates } from '../src/chart/studies/templates.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installCatalog, findListing } from '../src/market/catalog.ts'
import { initializeMarket } from '../src/market/data.ts'
import { project } from '../src/chat/project.ts'
import { configureChart, openChart } from '../src/chat/chartActions.ts'
import { initialWorkspace } from '../src/workspace/state.ts'

test('연결별 AI 지표 목록과 차트 실행이 같은 제한을 적용한다', async () => {
  const code = '000123'
  installCatalog([
    {
      code,
      name: '테스트',
      market: 'KOSDAQ',
      price: 200,
      previous: 100,
      capitalization: 3,
      shares: 500,
      amount: 43,
      volume: 5,
    },
  ])
  const stock = findListing(code)
  const signal = new AbortController().signal
  for (const hasToss of [false, true]) {
    initializeMarket({ period: { oldest: 0, latest: 86400000 }, hasToss })
    const { query } = project(initialWorkspace(), stock)
    const rows = await query({ kind: 'studies', subject: '' }, signal)
    const expected = {
      amount: true,
      foreigner: hasToss,
      shortBalance: false,
      consensus: false,
      custom: false,
    }
    for (const [key, available] of Object.entries(expected)) {
      assert.equal(
        rows.some(([id]) => id === key),
        available,
        key,
      )
      const step = { ...openChart(code), studies: [{ key, periods: [] }] }
      const result = configureChart(step, undefined, signal)
      if (available) assert.ok((await result).studies.some((s) => s.key === key))
      else await assert.rejects(result, /지원하지 않는 지표/)
    }
  }
})

test('기본 템플릿은 연결 가능한 지표만 포함하고 예시 및 사용자 수식은 유지한다', () => {
  for (const context of [
    { live: false, hasToss: false },
    { live: true, hasToss: false },
    { live: true, hasToss: true },
  ]) {
    for (const { data } of studyTemplates(context)) {
      for (const { key } of data) assert.ok(isStudyAvailable(definition(key), context), key)
    }
    assert.ok(isStudyAvailable(definition('custom'), context))
    assert.ok(!isChatStudy(definition('custom'), context))
    assert.equal(isChatStudy(definition('consensus'), context), !context.live)
  }
})

test('수급 출처를 중복 없이 조회하고 숨김, 거래대금, 예시 전용 지표는 제외한다', () => {
  const context = { live: true, hasToss: true }
  const studies = ['foreigner', 'institutes', 'loan', 'creditRate', 'program', 'shortVolume'].map(
    (key) => ({ key }),
  )
  assert.equal(requiredFlowKinds(studies, context), 'credit,investor,lending,program,short')
  assert.equal(
    requiredFlowKinds(
      [{ key: 'shortBalance' }, { key: 'amount' }, { key: 'credit', hidden: true }],
      context,
    ),
    '',
  )
  assert.equal(requiredFlowKinds(studies, { live: true, hasToss: false }), '')
  assert.equal(requiredFlowKinds(studies, { live: false, hasToss: true }), '')
})
