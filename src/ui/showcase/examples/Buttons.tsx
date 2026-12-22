import { useState } from 'react'
import { Button, IconButton, Stack, Tooltip } from '@/ui'

export default function Buttons() {
  const [saved, setSaved] = useState(false)
  const [favorite, setFavorite] = useState(true)
  const [size, setSize] = useState<'sm' | 'md' | 'lg'>('md')
  return (
    <Stack gap="xl">
      <div className="row wrap">
        <Button
          size={size}
          variant="primary"
          icon={saved ? 'check' : 'save'}
          onClick={() => setSaved(true)}
        >
          {saved ? '저장됨' : '저장'}
        </Button>
        <Button size={size} variant="secondary" onClick={() => setSaved(false)}>
          취소
        </Button>
        <Button size={size} icon="plus" onClick={() => setFavorite(true)}>
          추가
        </Button>
        <Button size={size} variant="danger" icon="trash" onClick={() => setFavorite(false)}>
          삭제
        </Button>
        <Button size={size} disabled>
          비활성
        </Button>
      </div>
      <div className="row wrap">
        <Button size="sm" aria-pressed={size === 'sm'} onClick={() => setSize('sm')}>
          작게
        </Button>
        <Button aria-pressed={size === 'md'} onClick={() => setSize('md')}>
          기본
        </Button>
        <Button size="lg" aria-pressed={size === 'lg'} onClick={() => setSize('lg')}>
          크게
        </Button>
        <span className="divider" />
        <Tooltip text="관심 종목을 추가하거나 해제합니다">
          {(id) => (
            <IconButton
              icon="star"
              label="관심 종목"
              title=""
              aria-describedby={id}
              aria-pressed={favorite}
              onClick={() => setFavorite(!favorite)}
            />
          )}
        </Tooltip>
        <IconButton
          icon="reset"
          label="버튼 초기화"
          onClick={() => {
            setFavorite(true)
            setSaved(false)
            setSize('md')
          }}
        />
      </div>
    </Stack>
  )
}
