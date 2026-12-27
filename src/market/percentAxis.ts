// 비교 선 전체를 같은 축에 놓고, 등락이 한 방향뿐이어도 0선을 남긴다.
export function percentAxis(values: readonly number[]) {
  let low = 0
  let high = 0
  for (const v of values) {
    if (!Number.isFinite(v)) continue
    low = Math.min(low, v)
    high = Math.max(high, v)
  }
  if (high === low) {
    high = 1
    low = -1
  }
  const target = (high - low) / 4
  const scale = 10 ** Math.floor(Math.log10(target))
  const step = ([1, 2, 2.5, 5, 10].find((v) => v * scale >= target) ?? 10) * scale
  const start = Math.floor(low / step)
  const end = Math.ceil(high / step)
  const ticks = Array.from({ length: end - start + 1 }, (_, i) =>
    Number(((start + i) * step).toPrecision(8)),
  )
  return { ticks, y: (value: number) => (100 * (end - value / step)) / (end - start) }
}
