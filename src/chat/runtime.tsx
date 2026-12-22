import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useCommands } from '../workspace/commands.tsx'
import { tabIds, type TabId } from '../workspace/layout.ts'
import { newTab, patchWorkspace, type Workspace } from '../workspace/state.ts'
import { project, sourceLabel } from './project.ts'
import { researchPlan } from './research.ts'
import { reply } from './reply.ts'
import { verifyAnswer } from './verification.ts'
import type { Evidence } from './facts.ts'
import { saveChat } from './history.ts'
import type { ChatState, ReplyUpdate, ReportState } from './model.ts'
import type { Step } from './protocol.ts'
import { plan } from './workspace.ts'
import { Button, IconButton } from '@/ui'

type Pending = { request: string; controller: AbortController }
type Runtime = {
  apply: (id: TabId, steps: Step[], report: ReportState) => Promise<void>
  compose: (id: TabId, text: string) => void
  resume: (id: TabId, state: ChatState) => void
  send: (id: TabId, expected: ChatState, auto: boolean, provider: string) => void
  stop: (id: TabId) => void
}
const RuntimeContext = createContext<Runtime | null>(null)
export const ChartWorkspace = createContext<Workspace | null>(null)
export function useChat() {
  const runtime = useContext(RuntimeContext)
  if (!runtime) throw Error('대화 기능이 준비되지 않았어요.')
  return runtime
}

// The workspace owns streams so switching, moving or temporarily hiding a tab never cancels a turn.
export function ChatRuntime({ state, children }: { state: Workspace; children: ReactNode }) {
  const dispatch = useCommands()
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null)
  const operation = useRef<AbortController | null>(null)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), notice.undo ? 20000 : 8000)
    return () => clearTimeout(timer)
  }, [notice])
  const snapshot = useRef(state)
  // 탭을 전환해도 진행 중인 요청을 같은 Map에서 추적한다. Map 자체는 교체하지 않는다.
  // oxlint-disable-next-line react/hook-use-state
  const [turns] = useState(() => new Map<TabId, Pending>())
  useLayoutEffect(() => {
    snapshot.current = state
    for (const [id, turn] of turns) {
      const panel = state.panels[id]
      if (panel?.kind !== 'chat' || panel.questions.at(-1)?.pending !== turn.request)
        turn.controller.abort()
    }
  }, [state, turns])
  useEffect(
    () => () => {
      operation.current?.abort()
      for (const turn of turns.values()) turn.controller.abort()
    },
    [turns],
  )
  async function apply(id: TabId, steps: Step[], report: ReportState) {
    operation.current?.abort()
    const controller = new AbortController()
    operation.current = controller
    const before = snapshot.current
    setNotice({ text: '화면 변경 준비 중…' })
    try {
      const after = await plan(
        before,
        id,
        steps,
        report,
        AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
      )
      if (controller.signal.aborted) return
      const current = snapshot.current
      if (!patchWorkspace(current, before, after))
        throw Error('작업공간이 변경됐어요. 다시 적용하세요.')
      dispatch({ type: 'patch', from: before, to: after })
      setNotice({
        text: '화면에 적용했어요.',
        undo: () => {
          if (!patchWorkspace(snapshot.current, after, before)) {
            setNotice({ text: '추가로 편집한 내용이 있어 되돌릴 수 없어요.' })
            return
          }
          dispatch({ type: 'patch', from: after, to: before })
          setNotice(null)
        },
      })
    } catch (error) {
      if (!controller.signal.aborted)
        setNotice({ text: error instanceof Error ? error.message : '변경을 적용하지 못했어요.' })
    } finally {
      if (operation.current === controller) operation.current = null
    }
  }
  // 구독자에게 제공하는 명령 객체는 최초 한 번만 만들고 최신 작업공간은 snapshot에서 읽는다.
  // oxlint-disable-next-line react/hook-use-state
  const [runtime] = useState<Runtime>(() => ({
    resume(id, panel) {
      const state = snapshot.current
      const found = tabIds(state.layout).find((tab) => {
        const item = state.panels[tab]
        return item?.kind === 'chat' && item.session === panel.session
      })
      if (found) dispatch({ type: 'select', id: found })
      else dispatch({ type: 'open', anchor: id, id: newTab(), panel })
    },
    compose(id, text) {
      const panel = snapshot.current.panels[id]
      if (panel?.kind === 'chat') dispatch({ type: 'edit', id, panel: { ...panel, draft: text } })
    },
    apply,
    stop: (id) => turns.get(id)?.controller.abort(),
    send(id, expected, auto, provider) {
      const workspace = snapshot.current
      const panel = workspace.panels[id]
      // 연결을 확인하는 동안 초안·종목·모델을 바꿨다면 이전 질문을 보내지 않는다.
      const text = expected.draft.trim()
      if (
        !text ||
        !provider ||
        panel !== expected ||
        turns.has(id) ||
        panel.questions.at(-1)?.pending
      )
        return
      const request = crypto.randomUUID()
      const controller = new AbortController()
      const { stock, session, questions, origin } = panel
      const { id: model, effort } = panel.model?.provider === provider ? panel.model : {}
      const question = { stock, text, model, effort }
      const { context, query } = project(workspace, stock, origin, panel.chartIds)
      turns.set(id, { request, controller })
      dispatch({
        type: 'edit',
        id,
        panel: {
          ...panel,
          draft: '',
          questions: [...questions, { ...question, pending: request }],
        },
      })
      const update = (result: ReplyUpdate['result']) =>
        dispatch({ type: 'reply', id, request, result })
      const sources = new Map<number, string>()
      const evidence: Evidence[] = []
      const prefetch = researchPlan(text, context, questions.at(-1)?.text)
      void reply(
        {
          provider,
          model,
          effort,
          prefetch: prefetch.length ? prefetch : undefined,
          session: session ?? null,
          question: text,
          context,
        },
        query,
        (event) => {
          if (event.type === 'delta') update(event)
          else {
            const source =
              '[' +
              event.ref +
              '] ' +
              (event.auto ? '자동 · ' : '') +
              sourceLabel(event.query, event.data, stock)
            sources.set(event.ref, source)
            evidence.push(event)
            update({ type: 'lookup', source })
          }
        },
        controller.signal,
      )
        .then(
          (response) => {
            if (controller.signal.aborted) return
            const review = verifyAnswer(response.answer, evidence)
            const saved = {
              ...question,
              review,
              answer: response.answer,
              sources: [...sources].sort(([a], [b]) => a - b).map(([, label]) => label),
            }
            void saveChat({
              ...panel,
              session: response.session,
              questions: [...questions, saved],
            }).catch(() =>
              setNotice({ text: '대화 기록을 저장할 수 없어요. 이 탭에서 계속 이용하세요.' }),
            )
            update({ type: 'done', ...response, sources: saved.sources, review })
            if (!auto || controller.signal.aborted) return
            const actions = response.answer.blocks.filter((b) => b.type === 'action')
            if (!actions.length) return
            if (review?.mismatch) {
              setNotice({
                text: '조회값과 다른 수치가 있어요. 수치 대조를 확인한 뒤 직접 적용하세요.',
              })
              return
            }
            const action = actions[0]!
            if (
              actions.length !== 1 ||
              action.steps.some((step) => step.type === 'clearDrawings')
            ) {
              setNotice({ text: '답변에서 적용할 동작을 직접 선택하세요.' })
              return
            }
            const current = snapshot.current.panels[id]
            if (current?.kind === 'chat' && current.stock.code === stock.code)
              void apply(id, action.steps, {
                kind: 'report',
                stock,
                title: text,
                answer: response.answer,
                sources: saved.sources,
                review,
              })
          },
          (error) =>
            update({
              type: 'failed',
              message: controller.signal.aborted
                ? '답변을 중지했어요.'
                : error instanceof TypeError
                  ? '서버에 연결할 수 없어요.'
                  : error instanceof Error && error.name === 'Error'
                    ? error.message
                    : '응답이 지연되거나 형식이 올바르지 않아요.',
            }),
        )
        .finally(() => turns.delete(id))
    },
  }))
  return (
    <RuntimeContext.Provider value={runtime}>
      <ChartWorkspace.Provider value={state}>{children}</ChartWorkspace.Provider>
      {notice && (
        <div className="ai-notice row" role="status">
          <span>{notice.text}</span>
          {notice.undo && <Button onClick={notice.undo}>실행 취소</Button>}
          <IconButton
            label="AI 작업 안내 닫기"
            icon="close"
            onClick={() => {
              operation.current?.abort()
              setNotice(null)
            }}
          />
        </div>
      )}
    </RuntimeContext.Provider>
  )
}
