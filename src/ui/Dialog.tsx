import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from './components/Button.tsx'

type Props = { title: string; close: () => void; children: ReactNode; wide?: boolean }

export function Dialog({ title, close, children, wide }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const element = ref.current
    element?.showModal()
    return () => {
      element?.close()
      // 교체·중첩된 창까지 닫힌 뒤에만 알린다. unmount된 dialog의 close는 document로 전파되지 않는다.
      queueMicrotask(() => {
        if (!document.querySelector('dialog[open]'))
          document.dispatchEvent(new Event('stockdeck:dialogsclosed'))
      })
    }
  }, [])
  return createPortal(
    // 키보드는 dialog의 기본 Escape 취소와 닫기 버튼으로 처리한다. 클릭은 바깥 영역만 검사한다.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={'dialog' + (wide ? ' wide' : '')}
      onCancel={(e) => {
        // 포털이 중첩돼도 React의 취소 이벤트는 부모 창까지 전달된다.
        e.stopPropagation()
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          close()
      }}
    >
      <div className="row dialog-heading">
        <h2 id={id}>{title}</h2>
        <IconButton className="push" icon="close" label={title + ' 닫기'} onClick={close} />
      </div>
      <div className="dialog-content">{children}</div>
    </dialog>,
    document.fullscreenElement ?? document.body,
  )
}
