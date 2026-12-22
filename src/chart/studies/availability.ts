import type { Definition } from './registry.ts'

export type StudyContext = { live: boolean; hasToss: boolean }

export function isStudyAvailable(study: Definition, { live, hasToss }: StudyContext) {
  if (!live) return true
  if (study.key === 'consensus' || study.key === 'shortBalance') return false
  return study.category !== '수급' || study.key === 'amount' || hasToss
}

export function isChatStudy(study: Definition, context: StudyContext) {
  return study.key !== 'custom' && isStudyAvailable(study, context)
}
