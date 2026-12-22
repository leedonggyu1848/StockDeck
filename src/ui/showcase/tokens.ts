import { useEffect, useInsertionEffect, useState } from 'react'

export const densities = { compact: '좁게', normal: '기본', comfortable: '넓게' }
type Density = keyof typeof densities
type Theme = 'dark' | 'light'
type Tokens = Record<string, string>
type Changes = { common: Tokens; dark: Tokens; light: Tokens }
const empty: Changes = { common: {}, dark: {}, light: {} }

// CSS 선언을 그대로 보존해야 내보낸 파일에서도 var() 의존 관계가 유지된다.
function declarations(selector: string) {
  const tokens: Tokens = {}
  for (const sheet of document.styleSheets) {
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSStyleRule) || rule.selectorText !== selector) continue
      for (const key of rule.style) {
        if (key.startsWith('--')) tokens[key] = rule.style.getPropertyValue(key).trim()
      }
    }
  }
  return tokens
}

function readTokens() {
  return {
    base: declarations(':root'),
    light: declarations(':root[data-theme="light"]'),
    sizes: {
      compact: declarations(':root[data-density="compact"]'),
      normal: {},
      comfortable: declarations(':root[data-density="comfortable"]'),
    },
  }
}

function block(selector: string, tokens: Tokens) {
  const lines = Object.entries(tokens).map(([key, value]) => '  ' + key + ': ' + value + ';')
  return [selector + ' {', ...lines, '}', ''].join('\n')
}

export function useTokens() {
  const [tokens, setTokens] = useState(readTokens)
  const { base, light, sizes } = tokens
  const [theme, setTheme] = useState<Theme>('dark')
  const [density, setDensity] = useState<Density>('normal')
  const [changes, setChanges] = useState(empty)
  const values = {
    ...base,
    ...(theme === 'light' ? light : {}),
    ...sizes[density],
    ...changes.common,
    ...changes[theme],
  }
  useEffect(() => {
    const hot = import.meta.hot
    if (!hot) return
    const refresh = () => setTokens(readTokens())
    hot.on('vite:afterUpdate', refresh)
    return () => hot.off('vite:afterUpdate', refresh)
  }, [])
  useInsertionEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.dataset.density = density
    const edits = { ...changes.common, ...changes[theme] }
    for (const [key, value] of Object.entries(edits)) root.style.setProperty(key, value)
    return () => {
      for (const key of Object.keys(edits)) root.style.removeProperty(key)
    }
  }, [theme, density, changes])

  function setToken(key: string, value: string) {
    const scope = key in light ? theme : 'common'
    setChanges((current) => ({ ...current, [scope]: { ...current[scope], [key]: value } }))
  }

  function resize(next: Density) {
    setDensity(next)
    setChanges((current) => {
      const common = { ...current.common }
      delete common['--space-1']
      delete common['--control-height']
      return { ...current, common }
    })
  }

  function reset() {
    setChanges(empty)
    setDensity('normal')
  }

  function css() {
    const defaults = { ...base, ...sizes[density], ...changes.common, ...changes.dark }
    return (
      block(':root', defaults) +
      '\n' +
      block(':root[data-theme="light"]', { ...light, ...changes.light })
    )
  }

  return { values, setToken, theme, setTheme, density, resize, reset, css }
}

export type Editor = ReturnType<typeof useTokens>
