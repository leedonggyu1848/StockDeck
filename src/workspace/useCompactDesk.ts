import { useMemo, useSyncExternalStore } from 'react'
import { minimum, type Layout } from './layout.ts'

// 여러 열이 필요한 배치도 가로로 잘리지 않게 한 묶음으로 보여 준다.
// 저장된 배치는 유지해 넓은 화면에서 원래 분할과 선택한 탭을 복원한다.
export function useCompactDesk(layout: Layout | null) {
  const width = Math.max(761, layout ? minimum(layout, 'row') : 0)
  const { subscribe, read } = useMemo(() => {
    const media = matchMedia('(width < ' + width + 'px)')
    return {
      subscribe: (listener: () => void) => {
        media.addEventListener('change', listener)
        return () => media.removeEventListener('change', listener)
      },
      read: () => media.matches,
    }
  }, [width])
  return useSyncExternalStore(subscribe, read)
}
