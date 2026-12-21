import { createContext, useContext, type Dispatch } from 'react'
import type { Action, Panel } from './state.ts'

export const Commands = createContext<Dispatch<Action> | null>(null)
export function useCommands() {
  const dispatch = useContext(Commands)
  if (!dispatch) throw new Error('워크스페이스 바깥에서 창을 조작할 수 없습니다.')
  return dispatch
}

export type ViewProps<T extends Panel> = {
  state: T
  update: (panel: T) => void
  open: (panel: Panel) => void
}
