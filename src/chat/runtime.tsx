import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react'
import { useCommands } from '../workspace/commands.tsx'
import type { TabId } from '../workspace/layout.ts'
import type { Workspace } from '../workspace/state.ts'
import { project, queryNames } from './project.ts'
import { reply } from './reply.ts'
import type { ReplyUpdate } from './model.ts'

type Pending = { request: string; controller: AbortController }
type Runtime = {
  snapshot: () => Workspace
  send: (id: TabId, text: string) => void
  stop: (id: TabId) => void
}
const RuntimeContext = createContext<Runtime | null>(null)
export function useChat() {
  const runtime = useContext(RuntimeContext)
  if (!runtime) throw Error('대화 기능이 준비되지 않았어요.')
  return runtime
}

// The workspace owns streams so switching, moving or temporarily hiding a tab never cancels a turn.
export function ChatRuntime({ state, children }: { state: Workspace; children: ReactNode }) {
  const dispatch = useCommands()
  const snapshot = useRef(state)
  const turns = useRef(new Map<TabId, Pending>()).current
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
      for (const turn of turns.values()) turn.controller.abort()
    },
    [turns],
  )
  const runtime = useRef<Runtime>({
    snapshot: () => snapshot.current,
    stop: (id) => turns.get(id)?.controller.abort(),
    send(id, raw) {
      const workspace = snapshot.current
      const panel = workspace.panels[id]
      const text = raw.trim()
      if (!text || turns.has(id) || panel?.kind !== 'chat' || panel.questions.at(-1)?.pending)
        return
      const request = crypto.randomUUID()
      const controller = new AbortController()
      const { stock, session, questions, origin } = panel
      const { context, query } = project(workspace, stock, origin)
      turns.set(id, { request, controller })
      dispatch({
        type: 'edit',
        id,
        panel: {
          ...panel,
          draft: '',
          questions: [...questions, { stock, text, pending: request }],
        },
      })
      const update = (result: ReplyUpdate['result']) =>
        dispatch({ type: 'reply', id, request, result })
      void reply(
        { session: session ?? null, question: text, context },
        query,
        (event) => {
          if (event.type === 'delta') update(event)
          else
            update({
              type: 'lookup',
              source: (event.query.subject || stock.name) + ' · ' + queryNames[event.query.kind],
            })
        },
        controller.signal,
      )
        .then(
          (response) => update({ type: 'done', ...response }),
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
  })
  return <RuntimeContext.Provider value={runtime.current}>{children}</RuntimeContext.Provider>
}
