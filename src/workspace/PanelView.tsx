import { memo } from 'react'
import { StockSearch } from '../ui/StockSearch.tsx'
import { useCommands } from './commands.tsx'
import type { TabId } from './layout.ts'
import { labels, type Panel, type Theme } from './state.ts'

type Props = { id: TabId; panel: Panel; theme: Theme }
export const PanelView = memo(function PanelView({ id, panel }: Props) {
  const dispatch = useCommands()
  const update = (next: Panel) => dispatch({ type: 'edit', id, panel: next })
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
