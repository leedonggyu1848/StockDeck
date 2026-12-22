import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { modelId, reasoningEffort } from '../../src/chat/protocol.ts'
import {
  ChatError,
  modelUnavailable,
  instructions,
  lookup,
  outputSchema,
  prompt,
  markdownStream,
} from './provider.mjs'

function effortsFor(item) {
  return reasoningEffort.options.filter((level) =>
    item.supportedReasoningEfforts?.some((option) => option.reasoningEffort === level),
  )
}

const disabled = [
  'apps',
  'plugins',
  'shell_tool',
  'unified_exec',
  'multi_agent',
  'multi_agent_v2',
  'hooks',
  'js_repl',
  'image_generation',
  'browser_use',
  'computer_use',
  'memories',
  'remote_plugin',
  'skill_mcp_dependency_install',
  'shell_snapshot',
  'code_mode',
  'in_app_browser',
]
const options = [
  'app-server',
  '--listen',
  'stdio://',
  '-c',
  'mcp_servers={}',
  '-c',
  'web_search="disabled"',
  '-c',
  'project_doc_max_bytes=0',
  '-c',
  'model_provider="openai"',
  ...disabled.flatMap((key) => ['--disable', key]),
]
const unavailable = 'Codex CLI를 시작할 수 없어요. 호스트의 설치와 버전을 확인하세요.'
const failed = 'Codex 응답을 받지 못했어요. 로그인과 사용 한도를 확인하세요.'

function start(cwd) {
  // No API keys, project .env, hooks or connector environment in the child.
  const { HOME, PATH, CODEX_HOME, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env
  return spawn('codex', options, {
    cwd,
    env: { HOME, PATH, CODEX_HOME, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS },
    stdio: ['pipe', 'pipe', 'ignore'],
  })
}

/** @returns {import('./provider.mjs').Provider<string>} */
export function codexProvider(cwd, launch = start) {
  async function exchange({
    thread,
    input,
    model,
    effort: requested,
    signal,
    query,
    delta,
    listOnly = false,
  }) {
    signal.throwIfAborted()
    const child = launch(cwd)
    const kill = () => child.kill('SIGKILL')
    const close = () => {
      child.stdin.end()
      setTimeout(kill, 1500).unref()
    }
    signal.addEventListener('abort', kill, { once: true })
    child.on('error', () => child.stdout.destroy())
    child.stdin.on('error', kill)
    const write = (data) => {
      if (!child.stdin.destroyed) child.stdin.write(JSON.stringify(data) + '\n')
    }
    const call = (id, method, params = {}) => write({ id, method, params })
    const config = {
      cwd,
      model,
      approvalPolicy: 'never',
      sandbox: 'read-only',
      modelProvider: 'openai',
      baseInstructions: instructions,
    }
    function openThread() {
      if (thread) call(3, 'thread/resume', { ...config, threadId: thread, excludeTurns: true })
      else call(3, 'thread/start', { ...config, environments: [], dynamicTools: [lookup] })
    }
    const models = new Map()
    const list = (cursor) =>
      call(6, 'model/list', { modelProvider: 'openai', includeHidden: false, limit: 128, cursor })
    let effort = 'low'
    let id = thread
    let turnId, finalText
    let started = false
    const messages = new Map()
    call(1, 'initialize', {
      clientInfo: { name: 'stockdeck', title: 'StockDeck', version: '1.0' },
      capabilities: { experimentalApi: true },
    })
    try {
      for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
        signal.throwIfAborted()
        const event = JSON.parse(line)
        const { method, params, result } = event
        if (event.error) {
          if (event.id === 3 && thread)
            throw new ChatError('저장한 대화를 불러올 수 없어요. 새 대화를 시작하세요.')
          throw new ChatError(started ? failed : unavailable)
        }
        if (method && event.id != null) {
          if (
            method !== 'item/tool/call' ||
            !input ||
            !id ||
            params.threadId !== id ||
            params.tool !== lookup.name ||
            (turnId && turnId !== params.turnId)
          ) {
            write({ id: event.id, error: { code: -32601, message: 'Unavailable' } })
            continue
          }
          // More than one lookup may be in flight. The browser answers each by a one-time token.
          query(params.arguments).then(
            (text) =>
              write({
                id: event.id,
                result: { success: true, contentItems: [{ type: 'inputText', text }] },
              }),
            () =>
              write({
                id: event.id,
                result: {
                  success: false,
                  contentItems: [{ type: 'inputText', text: '조회 실패 또는 한도 초과' }],
                },
              }),
          )
        } else if (event.id === 1) {
          started = true
          call(undefined, 'initialized')
          call(2, 'account/read', { refreshToken: false })
        } else if (event.id === 2) {
          if (result.account?.type !== 'chatgpt')
            throw new ChatError('호스트에서 codex login으로 ChatGPT에 로그인하세요.')
          if (listOnly || model) list()
          else if (!input) call(5, 'thread/delete', { threadId: thread })
          else openThread()
        } else if (event.id === 6) {
          // Validate again on the authenticated connection that will run this turn.
          for (const item of result.data) {
            if (item.hidden || (item.inputModalities && !item.inputModalities.includes('text')))
              continue
            if (modelId.safeParse(item.model).success) models.set(item.model, item)
            if (models.size >= 128) break
          }
          if (result.nextCursor && models.size < 128) {
            list(result.nextCursor)
            continue
          }
          if (listOnly)
            return Array.from(models, ([id, item]) => ({
              id,
              name: item.displayName || id,
              efforts: effortsFor(item),
              ...(item.isDefault && { isDefault: true }),
            }))
          const choice = models.get(model)
          if (!choice) throw new ChatError(modelUnavailable)
          const supported = effortsFor(choice)
          if (requested && !supported.includes(requested))
            throw new ChatError(
              '선택한 모델에서 지원하지 않는 추론 강도예요. 강도를 다시 선택하세요.',
            )
          effort = requested ?? (supported.includes('low') ? 'low' : choice.defaultReasoningEffort)
          openThread()
        } else if (event.id === 3) {
          id = result.thread.id
          if (
            !id ||
            (thread && id !== thread) ||
            result.sandbox?.type !== 'readOnly' ||
            result.sandbox.networkAccess ||
            result.approvalPolicy !== 'never' ||
            result.modelProvider !== 'openai'
          )
            throw new ChatError('제한된 Codex 세션을 만들 수 없어요.')
          if (model && result.model !== model) throw new ChatError(modelUnavailable)
          call(4, 'turn/start', {
            threadId: id,
            model,
            environments: [],
            effort,
            outputSchema,
            input: [{ type: 'text', text: prompt(input), text_elements: [] }],
          })
        } else if (event.id === 4) {
          turnId = result.turn.id
        } else if (event.id === 5) {
          return
        } else if (
          id &&
          params?.threadId === id &&
          (!params.turnId || !turnId || params.turnId === turnId)
        ) {
          if (method === 'item/agentMessage/delta') {
            const feed = messages.get(params.itemId) ?? markdownStream(delta)
            feed(params.delta)
            messages.set(params.itemId, feed)
          } else if (
            method === 'item/completed' &&
            params.item.type === 'agentMessage' &&
            params.item.phase !== 'commentary'
          ) {
            finalText = params.item.text
          } else if (method === 'turn/completed' && (!turnId || params.turn.id === turnId)) {
            if (params.turn.status !== 'completed' || !finalText) throw new ChatError(failed)
            try {
              return { thread: id, answer: JSON.parse(finalText) }
            } catch {
              throw new ChatError('답변 형식이 올바르지 않아요. 다시 시도하세요.')
            }
          }
        }
      }
      throw new ChatError(started ? failed : unavailable)
    } finally {
      signal.removeEventListener('abort', kill)
      close()
    }
  }
  return {
    name: 'codex',
    models: (signal) => exchange({ signal, listOnly: true }),
    run: exchange,
    forget: (thread, signal) => exchange({ thread, signal }),
  }
}
