import { useId, useRef, useState, type ReactNode } from 'react'
import { Floating } from '../Popover.tsx'

type Props = { text: string; children: (descriptionId: string) => ReactNode }

export function Tooltip({ text, children }: Props) {
  const id = useId()
  const anchor = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <span
      ref={anchor}
      className="tooltip-trigger"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children(id)}
      {open && (
        <Floating
          anchor={anchor}
          id={id + '-popup'}
          close={() => setOpen(false)}
          className="tooltip"
        >
          <span role="tooltip" id={id}>
            {text}
          </span>
        </Floating>
      )}
    </span>
  )
}
