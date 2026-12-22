import type { Listing } from '../market/catalog.ts'

export const sections = [
  '개요',
  '지표 추이',
  '기업정보',
  '재무',
  '수급',
  '호가',
  '뉴스·공시',
] as const
export type CompanyState = { kind: 'company'; stock: Listing; section: (typeof sections)[number] }
