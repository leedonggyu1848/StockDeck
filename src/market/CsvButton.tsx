import { useState } from 'react'
import { Button, download } from '@/ui'

type Props = {
  label: string
  title: string
  disabled: boolean
  filename: string
  contents: () => string
}

export function CsvButton({ label, title, disabled, filename, contents }: Props) {
  const [failed, setFailed] = useState(false)
  function save() {
    try {
      const data = contents()
      download(new Blob([data], { type: 'text/csv;charset=utf-8' }), filename)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      <Button
        size="sm"
        icon="download"
        disabled={disabled}
        title={title}
        aria-label={label + ' CSV 저장'}
        onClick={save}
      >
        CSV
      </Button>
      {failed && (
        <small role="alert">{label} 저장에 실패했어요. 기준일을 확인하고 다시 시도하세요.</small>
      )}
    </>
  )
}
