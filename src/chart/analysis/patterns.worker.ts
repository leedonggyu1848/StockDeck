import { searchPatterns, type Query } from './patterns.ts'
globalThis.onmessage = (event: MessageEvent<Query>) => {
  globalThis.postMessage(searchPatterns(event.data))
}
