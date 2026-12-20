import { cpus, totalmem } from 'node:os'
import { defineConfig } from 'vitest/config'

import { ELECTRON_SPECS } from './vitest.electron.config.js'

const UNIT_MAX_WORKERS = process.env.CI === 'true' || process.env.CI === '1'
  ? 2
  : Math.max(1, Math.min(totalmem() <= 18 * 1024 ** 3 ? 3 : 4, Math.floor(cpus().length / 2)))

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.spec.ts', 'test/**/*.spec.tsx'],
    // The real-process specs live in their own segment (`vitest.electron.config.ts`); running them
    // here would put 180 s window launches in the same budget as 2800 unit tests.
    exclude: ['node_modules/**', ...ELECTRON_SPECS],
    maxWorkers: UNIT_MAX_WORKERS,
  },
})
