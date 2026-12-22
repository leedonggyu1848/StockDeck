import { Button } from '@/ui'
import { Notice } from './Notice.tsx'
import type { FilingArchive } from './data.ts'

export function ArchivePicker({ archives }: { archives: FilingArchive[] }) {
  return (
    <>
      <small>1년보다 오래된 공시는 연도별로 불러올 수 있어요.</small>
      <div className="row wrap">
        {archives.map(({ year, source }) => {
          const { data, loading } = source.read()
          return (
            <Button key={year} disabled={loading || !!data} onClick={source.load}>
              {year}년 공시 {loading ? '조회 중…' : data ? '반영됨' : '불러오기'}
            </Button>
          )
        })}
      </div>
      {archives.map(({ year, source }) => {
        const state = source.read()
        return (
          (state.error || state.data?.warning) && (
            <Notice
              key={year}
              source={'OpenDART ' + year + '년 공시'}
              state={{ ...state, retry: source.refresh }}
            />
          )
        )
      })}
    </>
  )
}
