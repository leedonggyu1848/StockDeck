import type { ComponentProps } from 'react'
import { Icon, type IconName } from '../Icon.tsx'

type NativeButton = ComponentProps<'button'>
export type ButtonProps = NativeButton & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  icon?: IconName
}

export function Button({
  variant = 'ghost',
  size = 'md',
  icon,
  type = 'button',
  className,
  children,
  ...props
}: ButtonProps) {
  const classes = [variant !== 'ghost' && variant, size !== 'md' && 'button-' + size, className]
    .filter(Boolean)
    .join(' ')
  return (
    <button type={type} className={classes || undefined} {...props}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  )
}

type IconButtonProps = Omit<NativeButton, 'children'> & {
  icon: IconName
  label: string
  size?: number
  variant?: ButtonProps['variant']
}

export function IconButton({ icon, label, size, className = '', ...props }: IconButtonProps) {
  return (
    <Button
      aria-label={label}
      title={label}
      className={('icon-btn ' + className).trim()}
      {...props}
    >
      <Icon name={icon} size={size} />
    </Button>
  )
}

export function MenuItem({ className = '', ...props }: ButtonProps) {
  return <Button className={('menu-item ' + className).trim()} {...props} />
}

type CheckItemProps = NativeButton & { checked: boolean; menu?: boolean }

export function CheckItem({ checked, menu, children, ...props }: CheckItemProps) {
  const Item = menu ? MenuItem : Button
  return (
    <Item {...props} role="checkbox" aria-checked={checked}>
      <span className="tick">{checked && <Icon name="check" size={13} />}</span>
      {children}
    </Item>
  )
}
