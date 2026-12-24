import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  envDir: false,
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [
    {
      name: 'stockdeck-design',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use((request, _response, next) => {
          request.url = request.url?.replace(/^\/design\/?(?=\?|$)/, '/design.html')
          next()
        })
      },
    },
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'zod', test: /node_modules[\\/]zod[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    cors: false,
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,password,dump,db,log}',
        '*.sqlite*',
        '*.db-*',
        '*.sql.gz',
        'postgres.url',
        '.npmrc',
        '.pgpass',
        '**/.git/**',
        '**/data/**',
        '**/.stockdeck-ai/**',
        '**/backend/**',
      ],
    },
    watch: { ignored: ['**/data/**', '**/.stockdeck-ai/**', '**/backend/target/**'] },
  },
})
