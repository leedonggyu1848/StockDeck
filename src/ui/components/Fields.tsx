import type { ComponentProps, ReactNode } from 'react'

type Label = { label?: string }
type FieldVariant = 'default' | 'embedded' | 'compact'
type FieldProps = Label & { variant?: Exclude<FieldVariant, 'compact'> }

// 검색창과 채팅 입력기처럼 바깥 요소가 테두리와 여백을 담당할 때 embedded를 쓴다.
function fieldClass(variant: FieldVariant = 'default', className = '') {
  if (variant === 'embedded') return className || undefined
  return ((variant === 'compact' ? 'input-compact ' : 'input ') + className).trim()
}

function Field({ label, children }: Label & { children: ReactNode }) {
  return label ? (
    <label className="field">
      {label}
      {children}
    </label>
  ) : (
    children
  )
}

export function Input({
  label,
  variant,
  className,
  ...props
}: ComponentProps<'input'> & FieldProps) {
  return (
    <Field label={label}>
      <input className={fieldClass(variant, className)} {...props} />
    </Field>
  )
}

export function Select({
  label,
  variant,
  className,
  ...props
}: ComponentProps<'select'> & Label & { variant?: FieldVariant }) {
  return (
    <Field label={label}>
      <select className={fieldClass(variant, className)} {...props} />
    </Field>
  )
}

export function Textarea({
  label,
  variant,
  className,
  ...props
}: ComponentProps<'textarea'> & FieldProps) {
  return (
    <Field label={label}>
      <textarea className={fieldClass(variant, className)} {...props} />
    </Field>
  )
}

export function Slider(props: Omit<ComponentProps<'input'>, 'type'> & Label) {
  return <Input {...props} type="range" variant="embedded" />
}

export function Checkbox({ label, ...props }: Omit<ComponentProps<'input'>, 'type'> & Label) {
  const input = <input {...props} type="checkbox" />
  return label ? (
    <label className="row">
      {input}
      {label}
    </label>
  ) : (
    input
  )
}
