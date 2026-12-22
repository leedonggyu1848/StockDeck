import type { ComponentProps } from 'react'

type BoxProps = ComponentProps<'div'>

export function Stack({
  gap = 'md',
  className = '',
  ...props
}: BoxProps & {
  gap?: 'sm' | 'md' | 'lg' | 'xl'
}) {
  return <div className={('stack ' + className).trim()} data-gap={gap} {...props} />
}

export function Form({ className = '', ...props }: ComponentProps<'form'>) {
  return <form className={('form-stack ' + className).trim()} {...props} />
}

export function FormStack({ className = '', ...props }: BoxProps) {
  return <div className={('form-stack ' + className).trim()} {...props} />
}

export function FormActions({ className = '', ...props }: BoxProps) {
  return <div className={('form-actions ' + className).trim()} {...props} />
}
