import { useState } from 'react'
import { PriceChange, Segmented, Stack, Table } from '@/ui'
import { listings } from '@/market/catalog.ts'
import { change, number } from '@/market/format.ts'

const variants = {
  기본: 'default',
  비교: 'compact',
  '헤더 고정': 'sticky',
  보고서: 'report',
} as const

export default function Tables() {
  const [variant, setVariant] = useState<keyof typeof variants>('기본')
  return (
    <Stack gap="md">
      <Segmented
        label="표 유형"
        options={['기본', '비교', '헤더 고정', '보고서']}
        value={variant}
        onChange={setVariant}
      />
      <div style={{ overflow: 'auto', maxHeight: 210 }}>
        <Table aria-label="종목별 등락률" variant={variants[variant]}>
          <thead>
            <tr>
              <th>종목</th>
              <th>전일가</th>
              <th>현재가</th>
              <th>등락률</th>
            </tr>
          </thead>
          <tbody>
            {listings.map((stock) => (
              <tr key={stock.code}>
                <td>{stock.name}</td>
                <td>{number(stock.previous)}</td>
                <td>{number(stock.price)}</td>
                <td>
                  <PriceChange rate={change(stock)} />
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </Stack>
  )
}
