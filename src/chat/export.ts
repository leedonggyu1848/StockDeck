import type { Plot, Table } from './protocol.ts'

export function csv(table: Table) {
  function escape(value: Table['rows'][number][number]) {
    if (value === null) return ''
    if (typeof value === 'number') return String(value)
    // Model-generated cells must stay text even when opened in a spreadsheet.
    const text = /^\s*[=+@\-\t\r\n]/.test(value) ? "'" + value : value
    return '"' + text.replaceAll('"', '""') + '"'
  }
  return (
    '\uFEFF' + [table.columns, ...table.rows].map((row) => row.map(escape).join(',')).join('\r\n')
  )
}

export function plotTable(plot: Plot): Table {
  return {
    type: 'table',
    title: plot.title,
    columns: [
      '항목',
      ...plot.series.map((s) => s.name + (plot.unit ? ' (' + plot.unit + ')' : '')),
    ],
    rows: plot.labels.map((label, i) => [label, ...plot.series.map((s) => s.values[i] ?? null)]),
  }
}

export async function png(svg: SVGSVGElement, plot: Plot, colors: string[]) {
  const copy = svg.cloneNode(true) as SVGSVGElement
  const theme = getComputedStyle(svg)
  copy.setAttribute('width', '500')
  copy.setAttribute('height', '210')
  copy.setAttribute('color', theme.color)
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }),
  )
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 1080
    const labels = plot.kind === 'pie' ? plot.labels : plot.series.map((s) => s.name)
    canvas.height = 2 * (276 + Math.ceil(labels.length / 2) * 22)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('이미지를 만들 수 없어요.')
    ctx.scale(2, 2)
    ctx.fillStyle = theme.getPropertyValue('--panel')
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = theme.color
    ctx.font = theme.getPropertyValue('--report-title-font').trim()
    ctx.fillText(plot.title + (plot.unit ? ' · ' + plot.unit : ''), 20, 26, 500)
    ctx.drawImage(image, 20, 40, 500, 210)
    ctx.font = theme.getPropertyValue('--report-legend-font').trim()
    labels.forEach((name, i) => {
      const x = 20 + (i % 2) * 250,
        y = 270 + Math.floor(i / 2) * 22
      ctx.fillStyle = colors[i]!
      ctx.fillRect(x, y - 10, 10, 10)
      ctx.fillStyle = theme.color
      ctx.fillText(name, x + 16, y, 226)
    })
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error('PNG 저장 실패'))))
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}
