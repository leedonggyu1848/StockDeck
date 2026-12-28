import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import './cursorTable.css'

// 양옆은 읽는 순서로, 위아래와 Home·End는 같은 열에서 빈 칸을 건너뛴다.
// 선택한 단추가 고정된 열이나 표 머리글 뒤에 가리지 않게 표시한다.
export function useTableCursor<T extends object>(
  rows: readonly (readonly (T | null)[])[],
  key: string,
  select: (cell: T) => void,
) {
  const grid = useRef<HTMLDivElement>(null)
  const moving = useRef(false)
  useLayoutEffect(() => {
    const element = grid.current
    const button = element?.querySelector<HTMLElement>('tbody button[aria-pressed=true]')
    if (!element || !button) return
    // 연속된 방향키도 갱신된 칸에서 받도록 그리기 전에 초점을 옮긴다.
    if (moving.current) {
      moving.current = false
      button.focus({ preventScroll: true })
    }
    const reveal = () => {
      const box = element.getBoundingClientRect()
      const cell = button.getBoundingClientRect()
      const head = element.querySelector('thead')?.clientHeight ?? 0
      const title = element.querySelector('tbody th')?.clientWidth ?? 0
      if (cell.top < box.top + head) element.scrollTop += cell.top - box.top - head
      else if (cell.bottom > box.bottom) element.scrollTop += cell.bottom - box.bottom
      if (cell.left < box.left + title) element.scrollLeft += cell.left - box.left - title
      else if (cell.right > box.right) element.scrollLeft += cell.right - box.right
    }
    // 첫 렌더에서는 부모 dialog가 아직 닫혀 있어 크기가 0이다.
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(element)
    return () => observer.disconnect()
  }, [key])

  function move(e: KeyboardEvent<HTMLButtonElement>, cell: T, i: number, j: number) {
    let next: T | null | undefined
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const slots = rows.flat().filter((c): c is T => c !== null)
      next = slots[slots.indexOf(cell) + (e.key === 'ArrowLeft' ? -1 : 1)]
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const step = e.key === 'ArrowUp' ? -1 : 1
      for (let k = i + step; rows[k]; k += step) {
        next = rows[k]?.[j]
        if (next) break
      }
    } else if (e.key === 'Home' || e.key === 'End') {
      const axis = e.key === 'Home' ? rows : rows.toReversed()
      next = axis.find((row) => row[j])?.[j]
    } else return
    e.preventDefault()
    if (!next) return
    moving.current = true
    select(next)
  }
  return { grid, move }
}
