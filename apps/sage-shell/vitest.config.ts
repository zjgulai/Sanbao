import { readFileSync } from 'node:fs'
import { cpus, totalmem } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

import { ELECTRON_SPECS } from './vitest.electron.config.js'

function readProductVersion(): string {
  const configPath = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'packaging-sage', 'product.json')
  const parsed = JSON.parse(readFileSync(configPath, 'utf8')) as { readonly version?: unknown }
  const version = typeof parsed.version === 'string' ? parsed.version.trim() : ''
  if (!/^\d+\.\d+\.\d+$/u.test(version)) {
    throw new Error(`packaging-sage/product.json version must match SemVer (got ${JSON.stringify(parsed.version)})`)
  }
  return version
}

const UNIT_MAX_WORKERS = process.env.CI === 'true' || process.env.CI === '1'
  ? 1
  : Math.max(1, Math.min(totalmem() <= 18 * 1024 ** 3 ? 3 : 4, Math.floor(cpus().length / 2)))

export default defineConfig({
  plugins: [
    {
      name: 'sage-externalize-node-sqlite',
      enforce: 'pre',
      resolveId(id) {
        if (id === 'node:sqlite') return { id, external: true }
        return null
      },
    },
  ],
  define: { __SAGE_PRODUCT_VERSION__: JSON.stringify(readProductVersion()) },
  test: {
    environment: 'node',
    include: ['test/**/*.spec.ts', 'test/**/*.spec.tsx'],
    // The real-process specs live in their own segment (`vitest.electron.config.ts`); running them
    // here would put 180 s window launches in the same budget as 2800 unit tests.
    exclude: ['node_modules/**', ...ELECTRON_SPECS],
    maxWorkers: UNIT_MAX_WORKERS,
  },
})
