import { useState } from 'react'
import { firstMinuteDay, recentMinutes, today } from '../market/data.ts'
import { dayMs } from '../market/series.ts'
import type { Bounds } from '../market/api.ts'
import { Dialog } from '../ui/Dialog.tsx'
import { isoDay } from './ChartSettings.tsx'

type Props = { period?: Bounds; select: (period: Bounds | undefined) => void }

export function MinutePeriod({ period, select }: Props) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const days = Math.floor((Date.parse(to) - Date.parse(from)) / dayMs) + 1
  return (
    <>
      <button
        aria-label="분봉 조회 기간"
        title="분봉 조회 기간"
        className="minute-period"
        onClick={() => {
          setFrom(isoDay((period ?? recentMinutes).oldest))
          setTo(isoDay((period ?? recentMinutes).latest))
          setOpen(true)
        }}
      >
        기간
      </button>
      {open && (
        <Dialog title="분봉 조회 기간" close={() => setOpen(false)}>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault()
              const oldest = Date.parse(from),
                latest = Date.parse(to)
              if (oldest >= firstMinuteDay && latest <= today && oldest <= latest) {
                select(
                  oldest === recentMinutes.oldest && latest === today
                    ? undefined
                    : { oldest, latest },
                )
                setOpen(false)
              }
            }}
          >
            <div className="dialog-tabs">
              {[7, 30, 90, 365].map((n) => (
                <button
                  type="button"
                  key={n}
                  aria-pressed={days === n && to === isoDay(today)}
                  onClick={() => {
                    setFrom(isoDay(today - (n - 1) * dayMs))
                    setTo(isoDay(today))
                  }}
                >
                  최근 {n}일
                </button>
              ))}
            </div>
            <label className="field">
              시작일
              <input
                type="date"
                required
                min={isoDay(firstMinuteDay)}
                max={to || isoDay(today)}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label className="field">
              종료일
              <input
                type="date"
                required
                min={from || isoDay(firstMinuteDay)}
                max={isoDay(today)}
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            <small>
              토스증권의 국내 1분봉으로 계산해요. NXT 장전·장후 체결을 포함하고 거래량이 0인 봉은
              제외해요. 긴 기간은 처음 조회할 때 시간이 걸려요.
            </small>
            <div className="form-actions">
              <button type="button" onClick={() => setOpen(false)}>
                취소
              </button>
              <button type="submit" className="primary">
                분봉 불러오기
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  )
}
