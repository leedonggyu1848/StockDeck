import type { KeyboardEvent } from 'react'

// 한 그래프의 점이나 막대를 이루는 형제 단추에 적용한다.
export function movePoint(
  e: KeyboardEvent<HTMLButtonElement>,
  index: number,
  select: (next: number) => void,
  direction: 'plot' | 'list' = 'plot',
) {
  const buttons = e.currentTarget.parentElement?.querySelectorAll('button')
  if (!buttons) return
  let next: number
  if (e.key === 'ArrowLeft' || e.key === (direction === 'plot' ? 'ArrowDown' : 'ArrowUp'))
    next = index - 1
  else if (e.key === 'ArrowRight' || e.key === (direction === 'plot' ? 'ArrowUp' : 'ArrowDown'))
    next = index + 1
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = buttons.length - 1
  else return
  e.preventDefault()
  const target = buttons[next]
  if (!target) return
  select(next)
  target.focus({ preventScroll: direction === 'plot' })
}
