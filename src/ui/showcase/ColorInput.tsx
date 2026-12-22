import { Input } from '@/ui'
import { useState } from 'react'
import type { Editor } from './tokens.ts'

function expand(color: string) {
  const digits = color.replace(/^#/, '')
  return '#' + (digits.length <= 4 ? digits.replace(/./g, '$&$&') : digits).toLowerCase()
}

type Props = { name: string; label?: string; editor: Editor }

export function ColorInput({ name, label, editor }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const color = expand(editor.values[name]!)
  const alpha = color.slice(7)
  const valid = alpha ? /^#?([\da-f]{4}|[\da-f]{8})$/i : /^#?([\da-f]{3}|[\da-f]{6})$/i
  const invalid = draft !== null && !valid.test(draft)
  return (
    <div className={label ? 'ds-color-value row push' : 'ds-swatch'}>
      <Input
        variant="embedded"
        type="color"
        aria-label={label ?? name}
        value={color.slice(0, 7)}
        onChange={(e) => editor.setToken(name, e.currentTarget.value + alpha)}
      />
      {!label && <code>{name}</code>}
      <Input
        variant="embedded"
        type="text"
        className="ds-hex"
        aria-label={(label ?? name) + ' 색상 코드'}
        aria-invalid={invalid}
        title={(alpha ? '#RGBA 또는 #RRGGBBAA' : '#RGB 또는 #RRGGBB') + ' · Enter 적용 · Esc 취소'}
        spellCheck={false}
        value={draft ?? color.toUpperCase()}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => {
          if (draft !== null && !invalid) editor.setToken(name, expand(draft))
          setDraft(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setDraft(null)
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
    </div>
  )
}
