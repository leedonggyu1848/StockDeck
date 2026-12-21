import { Connection } from './market/Connection.tsx'
import { live } from './market/mode.ts'
import './ui/base.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'

const root = document.getElementById('root')
if (!root) throw new Error('워크스페이스를 표시할 요소가 없습니다.')
createRoot(root).render(
  <StrictMode>
    {live ? (
      <Connection>
        <App />
      </Connection>
    ) : (
      <App />
    )}
  </StrictMode>,
)
