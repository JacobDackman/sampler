import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Amplify injects these when it builds. Neither is a secret: the publishable key
// only opens the functions that migrations/ grants to everyone.
const pass = (name: string) => JSON.stringify(process.env[name] ?? '')

export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.AMPLIFY_BACKEND_URL': pass('AMPLIFY_BACKEND_URL'),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': pass('AMPLIFY_BACKEND_PUBLISHABLE_KEY'),
  },
  worker: { format: 'es' },
  test: { include: ['test/**/*.test.ts'], testTimeout: 30_000 },
})
