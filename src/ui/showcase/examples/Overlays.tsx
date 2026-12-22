import { useState } from 'react'
import {
  Button,
  CheckItem,
  Dialog,
  Form,
  FormActions,
  Icon,
  Input,
  MenuItem,
  Popover,
  Stack,
} from '@/ui'

export default function Overlays() {
  const [name, setName] = useState('관심 목록')
  const [draft, setDraft] = useState<string | null>(null)
  const [visible, setVisible] = useState(true)

  return (
    <Stack gap="lg">
      <div className="row wrap">
        <Button variant="secondary" icon="pen" onClick={() => setDraft(name)}>
          대화상자 열기
        </Button>
        <Popover
          label="목록 메뉴"
          className=""
          trigger={
            <>
              메뉴 열기 <Icon name="chevron" />
            </>
          }
        >
          {(close) => (
            <>
              <MenuItem
                icon="pen"
                onClick={() => {
                  close()
                  setDraft(name)
                }}
              >
                이름 편집
              </MenuItem>
              <CheckItem menu checked={visible} onClick={() => setVisible(!visible)}>
                이름 표시
              </CheckItem>
            </>
          )}
        </Popover>
      </div>
      <small role="status">{visible ? name : '이름 숨김'}</small>
      {draft !== null && (
        <Dialog title="목록 이름 편집" close={() => setDraft(null)}>
          <Form
            onSubmit={(e) => {
              e.preventDefault()
              if (!draft.trim()) return
              setName(draft.trim())
              setDraft(null)
              setVisible(true)
            }}
          >
            <Input
              label="목록 이름"
              required
              maxLength={20}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <FormActions>
              <Button onClick={() => setDraft(null)}>취소</Button>
              <Button type="submit" variant="primary" disabled={!draft.trim()}>
                적용
              </Button>
            </FormActions>
          </Form>
        </Dialog>
      )}
    </Stack>
  )
}
