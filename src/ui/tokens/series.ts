// 보고서 SVG와 PNG 내보내기에서 같은 계열 색을 사용한다.
export const reportChange = { up: '#ef627a', down: '#5499f5' } as const
export const reportColors = [
  '#9171f7',
  '#18b9a7',
  '#e9a43a',
  reportChange.up,
  reportChange.down,
  '#cb76d4',
  '#79b846',
  '#e58447',
] as const
export const reportColor = (i: number) =>
  reportColors[i] ?? 'hsl(' + ((i * 137) % 360) + ' 60% 53%)'
export const indicatorColors = [
  'var(--accent)',
  '#de9344',
  '#1bad95',
  '#9a75df',
  '#db6288',
  '#588de4',
] as const

// 화면과 내보내기에서 같은 SVG 좌표계(500 × 210)를 사용한다.
export const reportTypography = {
  family: 'sans-serif',
  axis: 14,
  pieValue: 25,
  weight: 'bold',
} as const
