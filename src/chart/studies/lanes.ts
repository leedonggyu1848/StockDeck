import type { StudyValues } from '../indicators.ts'
import type { Study } from './config.ts'

export function studyGroups<T extends Study>(studies: readonly T[]) {
  const map = new Map<string, T[]>()
  for (const study of studies) {
    if (study.hidden || study.lane === 'price') continue
    const previous = map.get(study.lane)
    if (previous) previous.push(study)
    else map.set(study.lane, [study])
  }
  return map
}

export function studyLayout(studies: StudyValues[], height: number, focus?: string) {
  const groups = studyGroups(studies)
  const maximized = focus && (focus === 'price' || groups.has(focus)) ? focus : null
  const size = Math.min(0.2, 0.49 / Math.max(1, groups.size))
  const lanes = [...groups]
    .filter(([id]) => !maximized || maximized === id)
    .map(([lane, items]) => ({
      lane,
      items,
      share: items[0]?.height || size,
    }))
  const total = lanes.reduce((s, item) => s + item.share, 0)
  const upperBound = Math.min(0.84, Math.max(0.5, 1 - 105 / height))
  const factor = Math.min(1, upperBound / (total || 1))
  const priceBottom =
    maximized && maximized !== 'price' ? 0 : Math.round(height * (1 - total * factor))
  let y = priceBottom
  const bands = lanes.map(({ lane, items, share }, i) => {
    const top = y
    y = i === lanes.length - 1 ? height : y + Math.floor(height * share * factor)
    return { lane, items, top, height: y - top }
  })
  return { maximized, priceBottom, bands }
}

// 경계선을 위로 끌면 아래 지표 창이 커지고 인접한 창만 같은 양만큼 줄어든다.
export function resizeStudies(
  studies: readonly Study[],
  bands: ReturnType<typeof studyLayout>['bands'],
  total: number,
  index: number,
  delta: number,
) {
  const current = bands[index]
  const previous = bands[index - 1]
  if (!current || total <= 0) return studies
  const minHeight = Math.min(42, total / (bands.length + 3))
  const available = previous
    ? previous.height - minHeight
    : current.top - Math.max(105, total * 0.16)
  const change = Math.min(current.height - minHeight, Math.max(-Math.max(0, available), delta))
  const sizes = new Map(bands.map((b) => [b.lane, b.height]))
  sizes.set(current.lane, current.height - change)
  if (previous) sizes.set(previous.lane, previous.height + change)
  return studies.map((s) => {
    const height = sizes.get(s.lane)
    return height === undefined ? s : { ...s, height: height / total }
  })
}
