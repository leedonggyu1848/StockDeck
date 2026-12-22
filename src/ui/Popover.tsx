import { Button, type ButtonProps } from './components/Button.tsx'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'

type FloatingProps = {
  anchor: RefObject<HTMLElement | null>
  id: string
  align?: 'left' | 'right'
  children: ReactNode
  className?: string
  close: () => void
  focus?: boolean
}

export function Floating({
  anchor,
  id,
  align = 'left',
  className = '',
  children,
  close,
  focus = false,
}: FloatingProps) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const trigger = anchor.current,
      panel = ref.current
    if (!trigger || !panel) return
    function place() {
      if (!trigger || !panel) return
      const rect = trigger.getBoundingClientRect()
      const x = align === 'left' ? rect.left : rect.right - panel.offsetWidth
      const under = innerHeight - rect.bottom - 10
      const up = under < Math.min(260, panel.scrollHeight) && rect.top > under
      panel.style.maxHeight = Math.max(100, up ? rect.top - 10 : under) + 'px'
      panel.style.left = Math.max(6, Math.min(x, innerWidth - panel.offsetWidth - 6)) + 'px'
      panel.style.top = (up ? rect.top - panel.offsetHeight - 5 : rect.bottom + 5) + 'px'
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(trigger)
    observer.observe(panel)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    if (focus)
      panel
        .querySelector<HTMLElement>('button:not(:disabled),input')
        ?.focus({ preventScroll: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [anchor, align, focus])

  useEffect(() => {
    const dismiss = (e: Event) => {
      if (
        e.target instanceof Node &&
        !anchor.current?.contains(e.target) &&
        !ref.current?.contains(e.target)
      )
        close()
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault()
        close()
        if (focus) anchor.current?.focus()
      }
    }
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('focusin', dismiss, true)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('focusin', dismiss, true)
      document.removeEventListener('keydown', escape)
    }
  }, [anchor, close, focus])
  return createPortal(
    <div className={'popup ' + className} id={id} ref={ref}>
      {children}
    </div>,
    document.fullscreenElement ?? document.body,
  )
}

type PopoverProps = {
  label: string
  disabled?: boolean
  variant?: ButtonProps['variant']
  trigger: ReactNode
  children: (close: () => void) => ReactNode
  align?: FloatingProps['align']
  className?: string
  popupClass?: string
}

export function Popover({
  label,
  disabled,
  variant,
  trigger,
  children,
  align,
  className = 'icon-btn',
  popupClass = '',
}: PopoverProps) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const id = useId()
  const close = () => setOpen(false)
  return (
    <>
      <Button
        variant={variant}
        disabled={disabled}
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className={className}
        ref={anchor}
        onClick={() => setOpen(!open)}
      >
        {trigger}
      </Button>
      {open && (
        <Floating anchor={anchor} id={id} align={align} close={close} className={popupClass} focus>
          {children(close)}
        </Floating>
      )}
    </>
  )
}
