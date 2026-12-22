import { codexProvider } from './codex.mjs'

// Only the host chooses the provider. A key in the environment never opts into API billing.
export async function selectProvider(cwd, env = process.env) {
  switch (env.STOCKDECK_AI_PROVIDER ?? 'codex') {
    case 'codex':
      return codexProvider(cwd)
    case 'openai': {
      const { openaiProvider } = await import('./openai.mjs')
      return openaiProvider({
        apiKey: env.OPENAI_API_KEY,
        model: env.STOCKDECK_AI_MODEL,
        models: env.STOCKDECK_AI_MODELS,
      })
    }
    default:
      throw Error('STOCKDECK_AI_PROVIDER는 codex 또는 openai로 설정하세요.')
  }
}
