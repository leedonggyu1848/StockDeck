import { CompanyPanel } from '../company/CompanyPanel.tsx'
import { memo } from 'react'
import { ChartPanel } from '../chart/ChartPanel.tsx'
import { StockSearch } from '../ui/StockSearch.tsx'
import { useCommands } from './commands.tsx'
import type { TabId } from './layout.ts'
import { labels, newTab, type Panel, type Theme } from './state.ts'

type Props = { id: TabId; panel: Panel; theme: Theme }
export const PanelView = memo(function PanelView({ id, panel, theme }: Props) {
  const dispatch = useCommands()
  const update = (next: Panel) => dispatch({ type: 'edit', id, panel: next })
  const open = (next: Panel) =>
    dispatch({ type: 'open', id: newTab(), anchor: id, where: 'center', panel: next })
  if (panel.kind === 'company') return <CompanyPanel state={panel} update={update} open={open} />
  if (panel.kind === 'chart')
    return (
      <ChartPanel
        key={panel.stock.code + panel.interval}
        state={panel}
        update={update}
        open={open}
        theme={theme}
      />
    )
  return (
    <div>
      <StockSearch
        label={labels[panel.kind] + ' 종목 검색'}
        stock={panel.stock}
        onSelect={(stock) => update({ ...panel, stock })}
      />
    </div>
  )
})
