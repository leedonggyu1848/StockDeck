import { Button, CheckItem, Icon, Popover } from '@/ui'
import { useCommands } from './commands.tsx'
import type { TabId } from './layout.ts'
import { colorHex, colors, defaults, properties, type Links } from './links.ts'

type Props = { id: TabId; links: Links; stockOnly: boolean }
export function LinkMenu({ id, links, stockOnly }: Props) {
  const dispatch = useCommands()
  const color = links.members[id]
  const checked = color ? (links.groups[color] ?? defaults) : defaults
  return (
    <Popover
      label="창 연결"
      popupClass="link-menu"
      align="right"
      trigger={
        <span className="link-button" style={{ color: color ? colorHex[color] : undefined }}>
          <Icon name="link" size={16} />
          {color && <i />}
        </span>
      }
    >
      {() => (
        <>
          <div className="menu-label">창 연결 · {color ?? '연결 안 함'}</div>
          <div className="row link-colors">
            <Button
              title="연결 해제"
              aria-label="연결 해제"
              aria-pressed={!color}
              onClick={() => dispatch({ type: 'join', id, color: null })}
            >
              <Icon name="close" />
            </Button>
            {colors.map((c) => (
              <Button
                key={c}
                title={c + ' 그룹'}
                aria-label={c + ' 그룹'}
                aria-pressed={color === c}
                onClick={() => dispatch({ type: 'join', id, color: c })}
              >
                <i style={{ background: colorHex[c] }}>
                  {color === c && <Icon name="check" size={13} />}
                </i>
              </Button>
            ))}
          </div>
          {color && (
            <>
              <hr />
              <div className="menu-label">
                {color} 그룹 동기화 ·{' '}
                {Object.values(links.members).filter((v) => v === color).length}개 탭
              </div>
              {properties
                .filter((item) => !stockOnly || item === '종목')
                .map((item) => (
                  <CheckItem
                    menu
                    key={item}

                    checked={checked.includes(item)}
                    onClick={() => dispatch({ type: 'sync', id, item })}
                  >
                    {item}
                  </CheckItem>
                ))}
            </>
          )}
          <small className="hint">
            {stockOnly
              ? '같은 색 창과 선택한 종목을 공유해요.'
              : '같은 색으로 연결한 모든 탭에 적용돼요. 그룹에 참여하면 연결된 항목을 가져와요.'}
          </small>
        </>
      )}
    </Popover>
  )
}
