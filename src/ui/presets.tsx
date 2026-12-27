import { Input } from './components/Fields.tsx'
import { Form, FormStack } from './components/Layout.tsx'
import { Button, MenuItem, IconButton } from './components/Button.tsx'
import { localKey } from '../market/mode.ts'
import { useEffect, useState } from 'react'
import { isRecord } from '../validation.ts'

const changed = 'stockdeck:storage'
function read(key: string) {
  try {
    const encoded = localStorage.getItem(key)
    if (!encoded) return null
    const value: unknown = JSON.parse(encoded)
    return value
  } catch {
    return null
  }
}

// 같은 로컬 창 안에 독립된 탭 여러 개가 열려 있어도 목록을 함께 갱신한다.
export function useLocal<T>(id: string, decode: (data: unknown) => T) {
  const key = localKey(id.replace(/^orbit\./, ''))
  const [value, setValue] = useState(() => decode(read(key)))
  const [error, setError] = useState(false)
  useEffect(() => {
    function refresh(e: Event) {
      if (e instanceof StorageEvent ? e.key === key : e instanceof CustomEvent && e.detail === key)
        setValue(decode(read(key)))
    }
    window.addEventListener(changed, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(changed, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [key, decode])
  function save(next: T) {
    setValue(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setError(false)
      window.dispatchEvent(new CustomEvent(changed, { detail: key }))
    } catch {
      setError(true)
    }
  }
  return { value, save, error }
}

type PresetProps<T> = {
  storageKey: string
  saveDisabled?: boolean
  current: T
  decode: (value: unknown) => T | null
  apply: (v: T) => void
  label: string
  defaults?: readonly { name: string; data: T }[]
}
export function Presets<T>({
  storageKey,
  current,
  decode,
  apply,
  label,
  defaults = [],
  saveDisabled = false,
}: PresetProps<T>) {
  const [name, setName] = useState('')
  const {
    value: list,
    save,
    error,
  } = useLocal(storageKey, (data) => {
    const result: { name: string; data: T }[] = []
    if (Array.isArray(data))
      for (const row of data) {
        if (!isRecord(row) || typeof row.name !== 'string') continue
        const value = decode(row.data)
        if (value !== null) result.push({ name: row.name, data: value })
      }
    return result
  })
  const title = name.trim()
  const duplicate = list.some((v) => v.name === title)
  return (
    <FormStack>
      <Form
        layout="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title || saveDisabled) return
          save([{ name: title, data: current }, ...list.filter((item) => item.name !== title)])
          setName('')
        }}
      >
        <Input
          className="flex-input"
          maxLength={42}
          placeholder={label + ' 이름'}
          aria-label={label + ' 이름'}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button variant="primary" type="submit" disabled={!title || saveDisabled}>
          {duplicate ? '덮어쓰기' : '저장'}
        </Button>
      </Form>
      {error && (
        <small role="alert" className="up">
          브라우저 저장 공간을 확인해 주세요. 목록을 닫으면 변경이 사라져요.
        </small>
      )}
      <div>
        {list.map((entry) => (
          <div key={entry.name} className="row">
            <MenuItem onClick={() => apply(entry.data)}>{entry.name}</MenuItem>
            <IconButton
              icon="trash"
              label={entry.name + ' 삭제'}
              onClick={() => save(list.filter((v) => v !== entry))}
            />
          </div>
        ))}
        {!list.length && <small>현재 {label} 설정을 이름으로 저장해 다시 불러올 수 있어요.</small>}
      </div>
      {defaults.length > 0 && (
        <div>
          <div className="menu-label">기본 제공</div>
          {defaults.map((entry) => (
            <MenuItem key={entry.name} onClick={() => apply(entry.data)}>
              {entry.name}
            </MenuItem>
          ))}
        </div>
      )}
    </FormStack>
  )
}
