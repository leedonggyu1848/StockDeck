import { api } from './api.ts'
import { currentPeriod, resource, type Resource } from './data.ts'

type Sector = { sectorId: string; name: string; depth: number; parentSectorId: string | null }
type SectorLine = { name: string; symbols: string[]; points: { time: number; close: number }[] }
export const isSector = (key: unknown): key is `sector:${string}` =>
  typeof key === 'string' && /^sector:[a-zA-Z0-9_-]{1,40}$/.test(key)

export const sectorList = resource(async () => {
  const rows = await api<Sector[]>('sectors')
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'ko'))
})

const lines = new Map<string, Resource<SectorLine>>()
export function sectorLine(key: `sector:${string}`) {
  const { oldest, latest } = currentPeriod()
  const cacheKey = [key, oldest, latest].join('.')
  let value = lines.get(cacheKey)
  if (!value) {
    const path =
      'sectors/' +
      encodeURIComponent(key.slice(7)) +
      '/benchmark?oldest=' +
      oldest +
      '&latest=' +
      latest
    value = resource(() => api<SectorLine>(path))
    lines.set(cacheKey, value)
  }
  return value
}
