import { useState } from 'react'
import { Segmented, Stack, Tabs, Trend } from '@/ui'
import { getBars } from '@/market/mock.ts'
import { samsung } from '@/market/catalog.ts'

const fields = { 종가: 'close', 거래량: 'volume' } as const
const periods = { '5일': 5, '20일': 20, '60일': 60 } as const

export default function Navigation() {
  const [tab, setTab] = useState<keyof typeof fields>('종가')
  const [period, setPeriod] = useState<keyof typeof periods>('20일')
  const values = getBars(samsung)
    .slice(-periods[period])
    .map((bar) => bar[fields[tab]])
  return (
    <Stack gap="lg">
      <Tabs label="시세 항목" options={['종가', '거래량']} value={tab} onChange={setTab}>
        <Stack gap="lg">
          <div className="row wrap">
            <b>
              {samsung.name} · {tab}
            </b>
            <div className="push">
              <Segmented
                label="조회 기간"
                options={['5일', '20일', '60일']}
                value={period}
                onChange={setPeriod}
              />
            </div>
          </div>
          <div style={{ height: 100 }}>
            <Trend fill label={period + ' ' + tab} lines={[{ values, color: 'var(--accent)' }]} />
          </div>
        </Stack>
      </Tabs>
    </Stack>
  )
}
