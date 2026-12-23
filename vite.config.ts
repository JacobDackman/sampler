import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Amplify injects these when it builds. Neither is a secret: the publishable key
// only opens the functions that migrations/ grants to everyone.
const pass = (name: string) => JSON.stringify(process.env[name] ?? '')

// The runtime is 15 MB and hosts rarely compress files that large, so it is packed here and unpacked in the browser.
writeFileSync(
  'public/player/runtime.gz',
  gzipSync(readFileSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'), { level: 9 }),
)
// Sizes of the player's files, so the page can show how much has arrived.
const sizes = ['shape', 'vocos', 'runtime'].map((f) => statSync(`public/player/${f}.gz`).size)

export default defineConfig({
  plugins: [react()],
  define: {
    __PLAYER_BYTES__: JSON.stringify(sizes),
    'import.meta.env.AMPLIFY_BACKEND_URL': pass('AMPLIFY_BACKEND_URL'),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': pass('AMPLIFY_BACKEND_PUBLISHABLE_KEY'),
  },
  worker: { format: 'es' },
  test: { include: ['test/**/*.test.ts'], testTimeout: 30_000 },
})
