import { oneOf } from '../validation.ts'
import { useVisitState } from './visits.tsx'
import { localKey } from '../market/mode.ts'
import { groups, presets, metrics, type Key } from './indicators.ts'

const all = Object.keys(metrics) as Key[]
const storage = localKey('company.indicators')
const initial = groups['핵심 지표']!
function saved(): Key[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(storage) ?? 'null')
    if (Array.isArray(list) && list.length && list.every((k: unknown): k is Key => oneOf(k, all)))
      return [...new Set(list)]
  } catch {
    /* 브라우저 저장소가 차단돼도 현재 창에서 편집할 수 있다. */
  }
  return initial
}

export function useIndicatorPreferences(compareMode: boolean) {
  const [custom, setCustom] = useVisitState('custom', saved)
  const [group, setGroup] = useVisitState('group', custom === initial ? '핵심 지표' : '직접 선택')
  const [comparison, setComparison] = useVisitState('comparison', '주가와 실적')
  const keys = (compareMode ? presets[comparison] : groups[group]) ?? custom
  function edit(next: Key[]) {
    if (!next.length) return
    setCustom(next)
    if (compareMode) setComparison('직접 선택')
    else setGroup('직접 선택')
    try {
      localStorage.setItem(storage, JSON.stringify(next))
    } catch {
      /* 현재 세션만 유지 */
    }
  }
  function move(k: Key, delta: number) {
    const next = keys.slice(),
      pos = keys.indexOf(k)
    next.splice(pos, 1)
    next.splice(pos + delta, 0, k)
    edit(next)
  }

  return {
    keys,
    all,
    initial,
    edit,
    move,
    selection: compareMode ? comparison : group,
    setSelection: compareMode ? setComparison : setGroup,
  }
}
