import { useEffect, useState, type ChangeEvent } from 'react'
import { MenuItem, Input, FormStack, Dialog, Icon } from '@/ui'
import { historyList, loadChat } from './history.ts'
import { useChat } from './runtime.tsx'
import type { TabId } from '../workspace/layout.ts'

const date = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'short', timeStyle: 'short' })
export function History({ id, close }: { id: TabId; close: () => void }) {
  const runtime = useChat()
  const [list, setList] = useState<Awaited<ReturnType<typeof historyList>>>()
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  useEffect(() => {
    void historyList().then(setList, () => setError('이 브라우저에서 대화 기록을 열 수 없어요.'))
  }, [])
  const items = list?.filter((row) =>
    [row.title, row.code, row.name].join(' ').toLowerCase().includes(filter.trim().toLowerCase()),
  )
  async function open(session: string) {
    const chat = await loadChat(session).catch(() => null)
    if (!chat) {
      setError('종목이나 대화를 찾을 수 없어요.')
      return
    }
    runtime.resume(id, chat)
    close()
  }
  return (
    <Dialog title="대화 기록" close={close}>
      <FormStack>
        <Input
          autoFocus
          type="search"
          aria-label="대화 기록 검색"
          placeholder="종목명, 코드, 첫 질문 검색"
          value={filter}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setFilter(e.target.value)}
        />
        <small>
          이 브라우저에 저장한 대화예요. 대화를 열면 이어서 질문하거나 삭제할 수 있어요.
        </small>
        {error && <p role="alert">{error}</p>}
        {items?.length === 0 && (
          <div className="empty-message">
            {filter ? '검색 결과가 없어요.' : '저장된 대화가 없어요.'}
          </div>
        )}
        <div>
          {items?.map((item) => (
            <MenuItem
              key={item.session}
              className="chat-history-item"
              onClick={() => void open(item.session)}
            >
              <Icon name="chat" />
              <span>
                {item.title}
                <small>
                  {item.name} · {item.count}개 질문 · {date.format(item.updated)}
                </small>
              </span>
            </MenuItem>
          ))}
        </div>
      </FormStack>
    </Dialog>
  )
}
