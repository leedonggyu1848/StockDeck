import type { ComponentProps } from 'react'

type TableProps = ComponentProps<'table'> & {
  variant?: 'default' | 'compact' | 'sticky' | 'report'
}

export function Table({ variant = 'default', className = '', ...props }: TableProps) {
  return <table className={('data-table ' + className).trim()} data-variant={variant} {...props} />
}
