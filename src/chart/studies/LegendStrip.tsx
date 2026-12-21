import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { IconButton } from '../../ui/Icon.tsx'

type Props = { children: ReactNode; className: string; top?: number; maxWidth?: number }
export function LegendStrip({ children, className, top, maxWidth }: Props) {
  const outer = useRef<HTMLDivElement>(null)
  const container = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  useLayoutEffect(() => {
    const area = outer.current,
      content = inner.current
    if (!area || !content) return
    const measure = () => setOverflow(content.scrollWidth > area.clientWidth + 2)
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(content)
    measure()
    return () => observer.disconnect()
  }, [])
  function scroll(direction: number) {
    const track = container.current
    track?.scrollBy({ left: direction * track.clientWidth * 0.82, behavior: 'smooth' })
  }
  return (
    <div className={className + ' legend-strip'} ref={outer} style={{ top, maxWidth }}>
      {overflow && (
        <IconButton
          className="previous-label"
          label="이전 범례"
          size={13}
          icon="forward"
          onClick={() => scroll(-1)}
        />
      )}
      <div className="legend-scroll" ref={container}>
        <div className="row legend-content" ref={inner}>
          {children}
        </div>
      </div>
      {overflow && (
        <IconButton label="다음 범례" size={13} icon="forward" onClick={() => scroll(1)} />
      )}
    </div>
  )
}
