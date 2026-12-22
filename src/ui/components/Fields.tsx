import type { ComponentProps, ReactNode } from 'react'

type Label = { label?: string }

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

export function Input({ label, className = '', ...props }: ComponentProps<'input'> & Label) {
  return (
    <Field label={label}>
      <input className={('input ' + className).trim()} {...props} />
    </Field>
  )
}

export function Select({ label, className = '', ...props }: ComponentProps<'select'> & Label) {
  return (
    <Field label={label}>
      <select className={('input ' + className).trim()} {...props} />
    </Field>
  )
}

export function Textarea({ label, className = '', ...props }: ComponentProps<'textarea'> & Label) {
  return (
    <Field label={label}>
      <textarea className={('input ' + className).trim()} {...props} />
    </Field>
  )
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
