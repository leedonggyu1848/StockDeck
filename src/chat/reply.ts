import { api } from '../market/api.ts'
import { live } from '../market/mode.ts'

export const greeting = 'hello world'

// AI 연결 전에는 질문 원문도 서버로 보내지 않는다.
export async function reply() {
  if (!live) return greeting
  const response = await api<{ reply: string }>('chat', { method: 'POST' })
  return response.reply
}
