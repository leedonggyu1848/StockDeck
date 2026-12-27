export type Episode = { peak: number; trough: number; recovered: number | null; depth: number }

// 지점 0은 구간의 시작 가격이다. 같은 고점을 다시 기록하면 마지막 지점부터 세고,
// 최대 낙폭이 같으면 첫 구간을 택한다. 긴 분봉도 가격 배열을 복제하지 않고 읽는다.
export function drawdownPath(length: number, price: (index: number) => number) {
  const values: number[] = []
  let worst: Episode | null = null
  if (!length) return { values, worst }
  let peak = price(0)
  let index = 0
  values.push(0)
  for (let i = 1; i < length; i++) {
    const current = price(i)
    if (current >= peak) {
      if (worst && worst.recovered == null) worst.recovered = i
      peak = current
      index = i
    }
    const depth = (current / peak - 1) * 100
    values.push(depth)
    if (depth < (worst?.depth ?? 0)) {
      worst = { peak: index, trough: i, recovered: null, depth }
    }
  }
  return { values, worst }
}
