import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**', '**/backend/**'],
    },
    watch: { ignored: ['**/data/**', '**/backend/target/**'] },
  },
})
