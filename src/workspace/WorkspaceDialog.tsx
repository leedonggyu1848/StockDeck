import { useMemo, useState } from 'react'
import { originals } from './recovery.ts'
import { exportOriginal } from './WorkspaceRecovery.tsx'
import { samsung } from '../market/catalog.ts'
import { MenuItem, FormStack, Dialog, Presets, useLocal } from '@/ui'
import { useCommands } from './commands.tsx'
import { workspacePresets } from './presets.ts'
import type { Workspace } from './state.ts'
import { deserialize, serialize } from './storage.ts'

function readSnapshot(value: unknown) {
  return typeof value === 'string' && deserialize(value) ? value : null
}

export function WorkspaceDialog({ state, close }: { state: Workspace; close: () => void }) {
  const dispatch = useCommands()
  const backups = useMemo(() => originals(), [])
  const [failed, setFailed] = useState(false)
  const current = state.current ? state.panels[state.current] : null
  const templates = workspacePresets(current?.stock ?? samsung, state.theme).map((row) => ({
    name: row.name,
    data: serialize(row.state),
  }))
  const last = useLocal('orbit.previous', readSnapshot)
  const snapshot = serialize(state)
  function apply(data: string) {
    const next = deserialize(data)
    if (!next) return
    last.save(snapshot)
    dispatch({ type: 'restore', state: next })
    close()
  }
  return (
    <Dialog title="작업공간 저장 · 불러오기" close={close}>
      <FormStack>
        <small>
          탭, 종목, 창 배치, 연결 그룹, 지표와 도형을 함께 저장해요. 다른 작업공간을 열면 현재
          상태는 직전 작업공간으로 남아요.
        </small>
        {backups.map((key, i) => (
          <MenuItem
            key={key}
            onClick={() => {
              try {
                const source = localStorage.getItem(key)
                if (source !== null) {
                  exportOriginal(source)
                  setFailed(false)
                  return
                }
              } catch {
                // 브라우저가 저장소 접근을 차단했을 수 있다.
              }
              setFailed(true)
            }}
          >
            복구 원본 {i + 1} 내보내기
          </MenuItem>
        ))}
        {failed && <small role="alert">복구 원본을 읽을 수 없어요.</small>}
        {last.value && (
          <MenuItem
            onClick={() => {
              if (last.value) apply(last.value)
            }}
          >
            직전 작업공간 복원
          </MenuItem>
        )}
        <Presets<string>
          label="작업공간"
          storageKey="orbit.workspaces"
          current={snapshot}
          decode={readSnapshot}
          defaults={templates}
          apply={apply}
        />
      </FormStack>
    </Dialog>
  )
}
