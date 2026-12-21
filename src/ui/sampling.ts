// Preserve endpoints and the order of both extremes within each screen column.
export function sampleIndices(values: readonly number[], width: number) {
  const indices: number[] = []
  if (values.length <= 2 * width) return values.map((_, i) => i)
  indices.push(0)
  for (let i = 1; i < values.length - 1;) {
    const end = Math.min(
      values.length - 1,
      Math.ceil(((Math.floor((i * width) / values.length) + 1) * values.length) / width),
    )
    let min = i,
      max = i
    for (; i < end; i++) {
      if (values[i]! < values[min]!) min = i
      if (values[i]! > values[max]!) max = i
    }
    indices.push(Math.min(min, max))
    if (min !== max) indices.push(Math.max(min, max))
  }
  indices.push(values.length - 1)
  return indices
}
