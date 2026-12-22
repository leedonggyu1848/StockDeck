import type { ButtonHTMLAttributes } from 'react'

const paths = {
  star: 'M12 3l2.9 5.9 6.6.9-4.8 4.7 1.2 6.5-5.9-3.1L6.1 21l1.2-6.5-4.8-4.7 6.6-.9Z',
  up: 'M12 20V4m-6 6 6-6 6 6',
  redo: 'M15 5l6 6-6 6M21 11H9q-6 0-6 6v2',
  calendar: 'M4 5h16v15H4zM4 9h16M8 3v4m8-4v4m-8 6h1m3 0h1m3 0h1m-9 4h1m3 0h1',
  compare: 'M3 17l6-7 5 4 7-9M3 7l5 4m5 4 6 5M16 5h5v5',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  save: 'M4 3h12l5 5v13H4zM8 3v6h8V3M8 21v-8h9v8',
  book: 'M6 3h12v18l-6-4-6 4Z',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  unlock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0m-4 7v3',
  magnet: 'M4 4h5v10a3 3 0 0 0 6 0V4h5v10a8 8 0 0 1-16 0ZM5 9h4m6 0h4',
  pen: 'm4 15 12-12 5 5-12 12-6 1ZM13 6l5 5',
  range: 'M8 4H4v16h4M16 4h4v16h-4M7 12h10M10 9l-3 3 3 3m4-6 3 3-3 3',
  link: 'M15 8l1-1m-6 7 4-4m-3-3 3-3a4 4 0 0 1 6 6l-3 3M7 11l-3 3a4 4 0 0 0 6 6l3-3',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  chevron: 'm6 9 6 6 6-6',
  forward: 'm9 6 6 6-6 6',
  down: 'M12 4v16m-6-6 6 6 6-6',
  check: 'm4 12 5 5L20 6',
  search: 'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5 5 6',
  chart: 'M6 2v4m0 11v5M3 6h6v11H3zM17 2v8m0 9v3m-3-12h6v9h-6z',
  company:
    'M3 21h18M5 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17m0-12h4v12M8 7h1m3 0h1m-5 4h1m3 0h1m-5 4h1m3 0h1M10 21v-3h1v3',
  report: 'M5 2h10l4 4v16H5zM8 11h8M8 15h8M8 7h3',
  chat: 'M10 4c1 6 2 7 8 8-6 1-7 2-8 8-1-6-2-7-8-8 6-1 7-2 8-8Zm9-2v5m-2.5-2.5h5M19 17v4m-2-2h4',
  layout: 'M4 3h16q1 0 1 1v16q0 1-1 1H4q-1 0-1-1V4q0-1 1-1ZM14 3v18m0-9h7',
  maximize: 'M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6',
  restore: 'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5',
  duplicate: 'M8 8h13v13H8zM4 16H3V3h13v1',
  more: 'M4 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2Zm8 0a1 1 0 1 1 0 2 1 1 0 1 1 0-2Zm8 0a1 1 0 1 1 0 2 1 1 0 1 1 0-2Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  moon: 'M21 14A9.5 9.5 0 0 1 10 3a9.4 9.4 0 1 0 11 11Z',
  reset: 'M4 11a8 8 0 1 1 1 6M4 5v6h6',
  undo: 'M9 5l-6 6 6 6M3 11h12q6 0 6 6v2',
  cursor: 'M12 2v7m0 6v7M2 12h7m6 0h7M20 12a8 8 0 1 0-16 0 8 8 0 1 0 16 0Z',
  trend: 'M6 18 18 6M7 19a2 2 0 1 0-4 0 2 2 0 1 0 4 0Zm14-14a2 2 0 1 0-4 0 2 2 0 1 0 4 0Z',
  horizontal: 'M2 12h8m4 0h8M14 12a2 2 0 1 0-4 0 2 2 0 1 0 4 0Z',
  avwap:
    'M5 4v9m0 5v2M7.5 15.5C11 14 9 8 14 10s6-3 8-5M7.5 15.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  square: 'M5 5h14v14H5zM3 3h4v4H3zm14 14h4v4h-4z',
  eye: 'M2 12q10-16 20 0-10 16-20 0ZM15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0Z',
  hidden: 'M3 3l18 18M5 6.5Q3 9 2 12q6 10 15 6.5M9 5q8-2 13 7l-2 3m-6-1q-5 2-4-4',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  sliders: 'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9M6 4h4v4H6zm8 6h4v4h-4zm-6 6h4v4H8Z',
  indicator: 'M2 12h4l4-9 4 18 4-9h4',
  send: 'M12 20V4m-7 7 7-7 7 7',
  flask: 'M8 3h8m-6 0v7l-6 9q-1 2 2 2h12q3 0 2-2l-6-9V3m-7 12h10',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9 9a3 3 0 1 1 5 2.2C12.5 12 12 12 12 14m0 3h.01',
  layers: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  text: 'M5 7V4h14v3M12 4v16M8 20h8',
  ruler: 'm3 16 13-13 5 5-13 13zM13 6l3 3m-6 0 2 2m-5 1 3 3',
  expand: 'M13 4h7v7M20 4l-8 8M10 6H4v14h14v-6',
}
export type IconName = keyof typeof paths

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
}
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName
  label: string
  size?: number
}
export function IconButton({ icon, label, size, className = '', ...props }: ButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={'icon-btn ' + className}
      {...props}
    >
      <Icon name={icon} size={size} />
    </button>
  )
}
