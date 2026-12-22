import type { Study } from './config.ts'
import type { FlowKind } from '../../market/api.ts'
import { definition, type Definition } from './registry.ts'

export type StudyContext = { live: boolean; hasToss: boolean }

export function isStudyAvailable(study: Definition, { live, hasToss }: StudyContext) {
  if (!live) return true
  if (study.key === 'consensus' || study.key === 'shortBalance') return false
  return !study.flowKind || hasToss
}

export function isChatStudy(study: Definition, context: StudyContext) {
  return study.key !== 'custom' && isStudyAvailable(study, context)
}

export function requiredFlowKinds(studies: readonly Study[], context: StudyContext) {
  if (!context.live || !context.hasToss) return ''
  const kinds = new Set<FlowKind>()
  for (const study of studies) {
    if (study.hidden) continue
    const def = definition(study.key)
    if (def.flowKind && isStudyAvailable(def, context)) kinds.add(def.flowKind)
  }
  return [...kinds].sort().join(',')
}
