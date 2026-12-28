type Cell = string | number | null | undefined
export function csv(table: { columns: readonly string[]; rows: readonly (readonly Cell[])[] }) {
  function escape(value: Cell) {
    if (value == null) return ''
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
    // 외부 응답의 문자가 스프레드시트에서 수식으로 해석되지 않게 한다.
    const text = /^\s*[=+@\-\t\r\n]/.test(value) ? "'" + value : value
    return '"' + text.replaceAll('"', '""') + '"'
  }
  return (
    '\uFEFF' + [table.columns, ...table.rows].map((row) => row.map(escape).join(',')).join('\r\n')
  )
}
