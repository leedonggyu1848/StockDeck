export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
export function oneOf<T extends string>(value: unknown, values: readonly T[]): value is T {
  return values.some((item) => value === item)
}
