import { Result } from '../chat/Results.tsx'
import type { Color } from './links.ts'
import { StockListPanel } from '../market/StockListPanel.tsx'
import { CompanyPanel } from '../company/CompanyPanel.tsx'
import { memo } from 'react'
import { ChartPanel } from '../chart/ChartPanel.tsx'
import { ChatPanel } from '../chat/ChatPanel.tsx'
import { useCommands } from './commands.tsx'
import type { TabId } from './layout.ts'
import { newTab, type Panel, type Theme } from './state.ts'

type Props = {
  linked: boolean
  canMaximize: boolean
  crosshair?: Color
  id: TabId
  panel: Panel
  theme: Theme
}
export const PanelView = memo(function PanelView({
  id,
  panel,
  theme,
  crosshair,
  canMaximize,
  linked,
}: Props) {
  const dispatch = useCommands()
  const update = (next: Panel) => dispatch({ type: 'edit', id, panel: next })
  const open = (next: Panel) => dispatch({ type: 'open', id: newTab(), anchor: id, panel: next })
  if (panel.kind === 'market')
    return <StockListPanel state={panel} open={open} update={update} linked={linked} />
  if (panel.kind === 'company')
    return (
      <CompanyPanel
        id={id}
        maximize={canMaximize ? () => dispatch({ type: 'maximize', id }) : undefined}
        state={panel}
        update={update}
        open={open}
      />
    )
  if (panel.kind === 'chart')
    return (
      <ChartPanel crosshair={crosshair} state={panel} update={update} open={open} theme={theme} />
    )
  if (panel.kind === 'report') return <Result id={id} item={panel} />
  return <ChatPanel id={id} state={panel} update={update} open={open} />
})
