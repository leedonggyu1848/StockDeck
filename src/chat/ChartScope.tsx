import { useContext, useState } from 'react'
import { Button, Checkbox, Dialog, FormStack, Icon } from '@/ui'
import { groups } from '../workspace/layout.ts'
import { useCompactDesk } from '../workspace/useCompactDesk.ts'
import { definitions } from '../chart/model.ts'
import type { ViewProps } from '../workspace/commands.tsx'
import type { ChatState } from './model.ts'
import { ChartWorkspace } from './runtime.tsx'
import { chartSummary } from './chartData.ts'
import { chatCharts, maxChatCharts } from './project.ts'

function stamp(value: string) {
  return value.slice(0, 16).replace('T', ' ').replaceAll('-', '.')
}
function studyLabel(study: string) {
  const key = study.split(' ')[0]
  const name = definitions.find((d) => d.key === key)?.name
  return name ? name + ' (' + study + ')' : study
}

export function ChartScope({ state, update }: Pick<ViewProps<ChatState>, 'state' | 'update'>) {
  const workspace = useContext(ChartWorkspace)
  const compact = useCompactDesk(workspace?.layout ?? null)
  const [open, setOpen] = useState(false)
  if (!workspace) return null
  const { options, selected } = chatCharts(workspace, state.origin, state.chartIds)
  const ids = selected.map(({ id }) => id)
  const active = new Set(
    compact || workspace.maximized
      ? [workspace.current]
      : groups(workspace.layout).map((g) => g.active),
  )
  const background = selected.filter(({ id }) => !active.has(id)).length
  return (
    <>
      <Button
        className="chat-scope"
        title="질문에 포함할 차트 선택"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Icon name="chart" size={13} />
        <span>{state.stock.name}</span>· 차트 {ids.length}개
        {background > 0 && ' (배경 ' + background + '개)'}
        <Icon name="chevron" size={12} />
      </Button>
      {open && (
        <Dialog title="질문에 포함할 차트" close={() => setOpen(false)}>
          <FormStack className="scope-details">
            <b>
              {state.stock.name} · 선택한 차트 {ids.length} / {maxChatCharts}개
            </b>
            <small>
              선택한 탭의 종목 코드·주기·시세 기준·기간·지표를 요약해 보내요. 선택은 이 대화 탭에서
              유지돼요. 답변에 필요한 종목 시세와 회사 정보는 별도로 조회할 수 있어요.
            </small>
            {!!options.length && (
              <div className="row wrap">
                <Button size="sm" onClick={() => update({ ...state, chartIds: undefined })}>
                  기본 선택
                </Button>
                <Button
                  size="sm"
                  onClick={() =>
                    update({
                      ...state,
                      chartIds: options
                        .filter((x) => x.chart.stock.code === state.stock.code)
                        .slice(0, maxChatCharts)
                        .map((x) => x.id),
                    })
                  }
                >
                  현재 종목만
                </Button>
                <Button size="sm" onClick={() => update({ ...state, chartIds: [] })}>
                  모두 제외
                </Button>
              </div>
            )}
            {options.length ? (
              options.map(({ id, chart }) => {
                const summary = chartSummary(chart)
                const checked = ids.includes(id)
                const range =
                  summary.from && summary.to
                    ? stamp(summary.from) + ' – ' + stamp(summary.to) + ' · ' + summary.count + '봉'
                    : '기간 정보 없음 · 0봉'
                return (
                  <label className="scope-chart" key={id}>
                    <Checkbox
                      checked={checked}
                      disabled={!checked && ids.length >= maxChatCharts}
                      onChange={(e) =>
                        update({
                          ...state,
                          chartIds: e.target.checked ? [...ids, id] : ids.filter((v) => v !== id),
                        })
                      }
                    />
                    <span>
                      <b>
                        {chart.stock.name} · {chart.interval}봉
                      </b>{' '}
                      {summary.code} · {active.has(id) ? '활성 탭' : '배경 탭'}
                      <small>{summary.source}</small>
                      <small>{range}</small>
                      <small>지표 {summary.studies.map(studyLabel).join(' · ') || '없음'}</small>
                    </span>
                  </label>
                )
              })
            ) : (
              <p>열린 차트가 없어요.</p>
            )}
            <Button variant="primary" onClick={() => setOpen(false)}>
              확인
            </Button>
          </FormStack>
        </Dialog>
      )}
    </>
  )
}
