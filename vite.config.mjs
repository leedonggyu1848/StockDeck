import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/data/**',
        '**/.stockdeck-ai/**',
        '**/backend/**',
      ],
    },
    watch: { ignored: ['**/data/**', '**/.stockdeck-ai/**', '**/backend/target/**'] },
  },
})
